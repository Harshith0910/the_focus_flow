'use strict';

(() => {
  /* =========================================================
     Constants & Default Schema
     ========================================================= */
  const STORAGE_KEY = 'focusflow_state_v1';
  const RING_RADIUS = 136;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
  const VALID_VIEWS = ['dashboard', 'sessions', 'statistics', 'settings'];
  const VALID_MODES = ['focus', 'shortBreak', 'longBreak'];
  const VALID_PRIORITIES = ['low', 'medium', 'high'];
  const WEEKDAYS_MON = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const QUOTE_ROTATE_MS = 45000;

  const MODE_META = {
    focus: {
      tabLabel: 'Focus',
      ringLabel: 'Deep Focus',
      buttonLabel: 'Start Focus',
      pauseLabel: 'Pause Focus',
      resumeLabel: 'Resume Focus',
      color: '#8B5CF6',
      gradId: 'url(#grad-focus)',
      index: 0,
    },
    shortBreak: {
      tabLabel: 'Short Break',
      ringLabel: 'Short Break',
      buttonLabel: 'Start Break',
      pauseLabel: 'Pause Break',
      resumeLabel: 'Resume Break',
      color: '#34D399',
      gradId: 'url(#grad-shortBreak)',
      index: 1,
    },
    longBreak: {
      tabLabel: 'Long Break',
      ringLabel: 'Long Break',
      buttonLabel: 'Start Break',
      pauseLabel: 'Pause Break',
      resumeLabel: 'Resume Break',
      color: '#60A5FA',
      gradId: 'url(#grad-longBreak)',
      index: 2,
    },
  };

  const VIEW_TITLES = {
    dashboard: 'Dashboard',
    sessions: 'Focus Sessions',
    statistics: 'Statistics',
    settings: 'Settings',
  };

  const QUOTES = [
    { text: 'Clarity comes from engagement, not thought.', author: 'Marie Forleo' },
    { text: 'Focus is a matter of deciding what things you are not going to do.', author: 'John Carmack' },
    { text: 'Do fewer things, then obsess over them.', author: 'Cal Newport' },
    { text: 'Small, consistent blocks of attention compound into extraordinary work.', author: 'FocusFlow' },
    { text: 'Simplicity is about subtracting the obvious and adding the meaningful.', author: 'John Maeda' },
    { text: 'Amateurs sit and wait for inspiration; the rest of us just get up and go to work.', author: 'Stephen King' },
    { text: 'Your calendar reflects your priorities more honestly than your to-do list.', author: 'FocusFlow' },
    { text: 'Protect the first hour of deep work like your best idea depends on it.', author: 'FocusFlow' },
    { text: 'Rest is not a reward for finishing; it is fuel for staying sharp.', author: 'FocusFlow' },
    { text: 'Progress requires momentum, and momentum starts with one quiet interval.', author: 'FocusFlow' },
  ];

  const DEFAULT_SETTINGS = {
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    longBreakInterval: 4,
    dailyGoal: 8,
    autoStartBreaks: false,
    autoStartFocus: false,
    soundEnabled: true,
    uiSoundsEnabled: true,
    volume: 0.7,
    notificationsEnabled: false,
  };

  function createDefaultTimer(settings = DEFAULT_SETTINGS) {
    const durationMs = settings.focusMinutes * 60 * 1000;
    return {
      mode: 'focus',
      status: 'idle', // 'idle' | 'running' | 'paused'
      durationMs,
      remainingMs: durationMs,
      targetEndTime: null,
      sessionId: null,
      sessionStartTime: null,
      focusCycleCount: 0,
      activeTaskId: null,
    };
  }

  function createDefaultState() {
    return {
      settings: { ...DEFAULT_SETTINGS },
      timer: createDefaultTimer(DEFAULT_SETTINGS),
      tasks: [],
      sessions: [],
      ui: {
        activeView: 'dashboard',
        taskFilter: 'all',
        historyFilter: 'all',
        quoteIndex: 0,
      },
    };
  }

  /* =========================================================
     Runtime State (Encapsulated inside IIFE)
     ========================================================= */
  let state = createDefaultState();
  let tickIntervalId = null;
  let rafId = null;
  let quoteIntervalId = null;
  let midnightIntervalId = null;
  let lastRenderedDateKey = '';
  let isCompletingSession = false;
  let confirmCallback = null;
  let audioCtx = null;

  const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (id) => document.getElementById(id);

  /* =========================================================
     Utility Helpers
     ========================================================= */
  function uid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return `ff-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function clamp(num, min, max) {
    return Math.min(max, Math.max(min, num));
  }

  function safeInt(val, fallback, min, max) {
    const n = Number.parseInt(val, 10);
    if (!Number.isFinite(n)) return fallback;
    return clamp(n, min, max);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatMMSS(ms) {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  function formatMinutesHuman(totalMinutes) {
    const mins = Math.max(0, Math.round(totalMinutes));
    if (mins < 60) return `${mins}m`;
    const hours = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem === 0 ? `${hours}h` : `${hours}h ${rem}m`;
  }

  function getDateKey(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function parseDateKey(key) {
    const parts = String(key).split('-').map(Number);
    if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function addDays(date, offset) {
    const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    copy.setDate(copy.getDate() + offset);
    return copy;
  }

  function getLast7DateKeys() {
    const today = new Date();
    const keys = [];
    for (let i = 6; i >= 0; i -= 1) {
      keys.push(getDateKey(addDays(today, -i)));
    }
    return keys;
  }

  function getShortDayLabel(dateKey) {
    const d = parseDateKey(dateKey);
    if (!d) return '';
    return d.toLocaleDateString(undefined, { weekday: 'short' });
  }

  function formatFriendlyDate(date = new Date()) {
    return date.toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  }

  function formatTimeShort(ts) {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }

  function getGreeting(date = new Date()) {
    const h = date.getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  }

  function getModeDurationMs(mode) {
    if (mode === 'shortBreak') return state.settings.shortBreakMinutes * 60 * 1000;
    if (mode === 'longBreak') return state.settings.longBreakMinutes * 60 * 1000;
    return state.settings.focusMinutes * 60 * 1000;
  }

  /* =========================================================
     LocalStorage Persistence (Validated & Fault-Tolerant)
     ========================================================= */
  function sanitizeState(raw) {
    const fallback = createDefaultState();
    if (!raw || typeof raw !== 'object') return fallback;

    const rs = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
    const settings = {
      focusMinutes: safeInt(rs.focusMinutes, DEFAULT_SETTINGS.focusMinutes, 1, 120),
      shortBreakMinutes: safeInt(rs.shortBreakMinutes, DEFAULT_SETTINGS.shortBreakMinutes, 1, 60),
      longBreakMinutes: safeInt(rs.longBreakMinutes, DEFAULT_SETTINGS.longBreakMinutes, 1, 60),
      longBreakInterval: safeInt(rs.longBreakInterval, DEFAULT_SETTINGS.longBreakInterval, 2, 10),
      dailyGoal: safeInt(rs.dailyGoal, DEFAULT_SETTINGS.dailyGoal, 1, 24),
      autoStartBreaks: Boolean(rs.autoStartBreaks),
      autoStartFocus: Boolean(rs.autoStartFocus),
      soundEnabled: typeof rs.soundEnabled === 'boolean' ? rs.soundEnabled : DEFAULT_SETTINGS.soundEnabled,
      uiSoundsEnabled: typeof rs.uiSoundsEnabled === 'boolean' ? rs.uiSoundsEnabled : DEFAULT_SETTINGS.uiSoundsEnabled,
      volume: Number.isFinite(Number(rs.volume)) ? clamp(Number(rs.volume), 0, 1) : DEFAULT_SETTINGS.volume,
      notificationsEnabled: Boolean(rs.notificationsEnabled),
    };

    const tasks = [];
    const seenTaskIds = new Set();
    if (Array.isArray(raw.tasks)) {
      for (const item of raw.tasks) {
        if (!item || typeof item !== 'object') continue;
        const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : uid();
        if (seenTaskIds.has(id)) continue;
        seenTaskIds.add(id);
        const title = String(item.title || '').trim().slice(0, 120);
        if (!title) continue;
        const priority = VALID_PRIORITIES.includes(item.priority) ? item.priority : 'medium';
        const estRaw = item.estimatedPomodoros;
        const estimatedPomodoros =
          estRaw === null || estRaw === undefined || estRaw === ''
            ? null
            : safeInt(estRaw, 1, 1, 20);
        tasks.push({
          id,
          title,
          priority,
          completed: Boolean(item.completed),
          estimatedPomodoros,
          completedPomodoros: safeInt(item.completedPomodoros, 0, 0, 999),
          createdAt: Number.isFinite(Number(item.createdAt)) ? Number(item.createdAt) : Date.now(),
        });
      }
    }

    const sessions = [];
    const seenSessionIds = new Set();
    if (Array.isArray(raw.sessions)) {
      for (const s of raw.sessions) {
        if (!s || typeof s !== 'object') continue;
        const id = typeof s.id === 'string' && s.id.trim() ? s.id.trim() : uid();
        if (seenSessionIds.has(id)) continue;
        seenSessionIds.add(id);
        const mode = VALID_MODES.includes(s.mode) ? s.mode : 'focus';
        const completedAt = Number.isFinite(Number(s.completedAt)) ? Number(s.completedAt) : Date.now();
        const durationMinutes = Number.isFinite(Number(s.durationMinutes))
          ? clamp(Number(s.durationMinutes), 1, 240)
          : DEFAULT_SETTINGS.focusMinutes;
        const dateKey =
          typeof s.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.dateKey)
            ? s.dateKey
            : getDateKey(new Date(completedAt));
        sessions.push({
          id,
          mode,
          durationMinutes,
          startedAt: Number.isFinite(Number(s.startedAt)) ? Number(s.startedAt) : completedAt - durationMinutes * 60000,
          completedAt,
          dateKey,
          taskId: typeof s.taskId === 'string' ? s.taskId : null,
          taskTitle: typeof s.taskTitle === 'string' ? s.taskTitle.slice(0, 120) : '',
        });
      }
    }
    sessions.sort((a, b) => b.completedAt - a.completedAt);

    const rt = raw.timer && typeof raw.timer === 'object' ? raw.timer : {};
    const mode = VALID_MODES.includes(rt.mode) ? rt.mode : 'focus';
    const expectedMs =
      mode === 'shortBreak'
        ? settings.shortBreakMinutes * 60000
        : mode === 'longBreak'
          ? settings.longBreakMinutes * 60000
          : settings.focusMinutes * 60000;
    const durationMs = Number.isFinite(Number(rt.durationMs)) && Number(rt.durationMs) >= 60000
      ? Number(rt.durationMs)
      : expectedMs;
    const remainingMs = Number.isFinite(Number(rt.remainingMs))
      ? clamp(Number(rt.remainingMs), 0, durationMs)
      : expectedMs;
    const status = ['idle', 'running', 'paused'].includes(rt.status) ? rt.status : 'idle';
    const targetEndTime =
      status === 'running' && Number.isFinite(Number(rt.targetEndTime)) ? Number(rt.targetEndTime) : null;
    const activeTaskId =
      typeof rt.activeTaskId === 'string' && seenTaskIds.has(rt.activeTaskId) ? rt.activeTaskId : null;

    const ru = raw.ui && typeof raw.ui === 'object' ? raw.ui : {};
    const ui = {
      activeView: VALID_VIEWS.includes(ru.activeView) ? ru.activeView : 'dashboard',
      taskFilter: ['all', 'active', 'completed'].includes(ru.taskFilter) ? ru.taskFilter : 'all',
      historyFilter: ['all', ...VALID_MODES].includes(ru.historyFilter) ? ru.historyFilter : 'all',
      quoteIndex: safeInt(ru.quoteIndex, 0, 0, QUOTES.length - 1),
    };

    return {
      settings,
      timer: {
        mode,
        status: status === 'running' && !targetEndTime ? 'idle' : status,
        durationMs: status === 'idle' ? expectedMs : durationMs,
        remainingMs: status === 'idle' ? expectedMs : remainingMs,
        targetEndTime,
        sessionId: typeof rt.sessionId === 'string' ? rt.sessionId : null,
        sessionStartTime: Number.isFinite(Number(rt.sessionStartTime)) ? Number(rt.sessionStartTime) : null,
        focusCycleCount: safeInt(rt.focusCycleCount, 0, 0, 10000),
        activeTaskId,
      },
      tasks,
      sessions,
      ui,
    };
  }

  function loadState() {
    try {
      const rawText = window.localStorage.getItem(STORAGE_KEY);
      if (!rawText) return createDefaultState();
      const parsed = JSON.parse(rawText);
      return sanitizeState(parsed);
    } catch {
      return createDefaultState();
    }
  }

  function saveState() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      showToast('Unable to save changes — browser storage may be full or blocked.', 'warning');
    }
  }

  /* =========================================================
     Web Audio API Synthesizer (Zero External Files)
     ========================================================= */
  function ensureAudioContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!audioCtx) {
      audioCtx = new AudioCtx();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone({ freq, type = 'sine', duration = 0.25, gain = 0.14, delay = 0, slideTo = null }) {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }
    const peak = Math.max(0.0001, gain * state.settings.volume);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(env);
    env.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.04);
  }

  function playUiSound(kind = 'tap') {
    if (!state.settings.soundEnabled || !state.settings.uiSoundsEnabled || state.settings.volume <= 0) return;
    if (kind === 'start') {
      playTone({ freq: 392, type: 'sine', duration: 0.11, gain: 0.09 });
      playTone({ freq: 523.25, type: 'sine', duration: 0.16, gain: 0.09, delay: 0.06 });
    } else if (kind === 'pause') {
      playTone({ freq: 440, type: 'sine', duration: 0.12, gain: 0.07, slideTo: 330 });
    } else if (kind === 'reset') {
      playTone({ freq: 310, type: 'triangle', duration: 0.1, gain: 0.06 });
    } else {
      playTone({ freq: 520, type: 'sine', duration: 0.055, gain: 0.04 });
    }
  }

  function playCompletionChime(mode = 'focus', force = false) {
    if (!force && (!state.settings.soundEnabled || state.settings.volume <= 0)) return;
    if (mode === 'focus') {
      // Warm ascending major-7th chime for completing deep work
      playTone({ freq: 523.25, type: 'sine', duration: 0.65, gain: 0.16, delay: 0 });
      playTone({ freq: 659.25, type: 'sine', duration: 0.72, gain: 0.14, delay: 0.11 });
      playTone({ freq: 783.99, type: 'triangle', duration: 0.85, gain: 0.11, delay: 0.22 });
      playTone({ freq: 987.77, type: 'sine', duration: 0.95, gain: 0.08, delay: 0.34 });
    } else {
      // Soft two-note bell inviting focus again
      playTone({ freq: 587.33, type: 'sine', duration: 0.55, gain: 0.14, delay: 0 });
      playTone({ freq: 880.0, type: 'sine', duration: 0.75, gain: 0.11, delay: 0.14 });
    }
  }

  /* =========================================================
     Browser Notifications
     ========================================================= */
  function getNotificationPermission() {
    if (!('Notification' in window)) return 'unsupported';
    return window.Notification.permission; // 'granted' | 'denied' | 'default'
  }

  async function requestNotificationPermission() {
    const status = getNotificationPermission();
    if (status === 'unsupported') {
      showToast('Browser notifications are not supported in this browser.', 'warning');
      renderNotificationSettings();
      return;
    }
    if (status === 'denied') {
      showToast('Notifications are blocked in your browser site settings.', 'warning');
      renderNotificationSettings();
      return;
    }
    try {
      const result = await window.Notification.requestPermission();
      if (result === 'granted') {
        state.settings.notificationsEnabled = true;
        saveState();
        showToast('Browser notifications enabled.', 'success');
      } else {
        state.settings.notificationsEnabled = false;
        saveState();
        showToast('Notification permission declined. In-app alerts will be used instead.', 'info');
      }
    } catch {
      showToast('Could not request notification permission.', 'warning');
    }
    renderNotificationSettings();
  }

  function sendNotification(title, body) {
    if (!state.settings.notificationsEnabled) return;
    if (getNotificationPermission() !== 'granted') return;
    try {
      const n = new window.Notification(title, {
        body,
        icon: 'assets/favicon.svg',
        tag: 'focusflow-session',
      });
      n.onclick = () => {
        window.focus();
        n.close();
      };
    } catch {
      // Silently rely on in-app toast + sound
    }
  }

  /* =========================================================
     Statistics & Streak Engine (Strictly Real Data)
     ========================================================= */
  function getFocusSessions() {
    return state.sessions.filter((s) => s.mode === 'focus');
  }

  function getTodayMetrics() {
    const todayKey = getDateKey();
    const todaySessions = state.sessions.filter((s) => s.dateKey === todayKey);
    const todayFocus = todaySessions.filter((s) => s.mode === 'focus');
    const focusMinutes = todayFocus.reduce((acc, s) => acc + s.durationMinutes, 0);
    return {
      todayKey,
      allToday: todaySessions,
      focusCount: todayFocus.length,
      focusMinutes,
    };
  }

  function computeStreaks() {
    const daySet = new Set(getFocusSessions().map((s) => s.dateKey));
    if (daySet.size === 0) return { current: 0, best: 0 };

    // Current streak stays alive if today OR yesterday has a completed focus session
    const today = new Date();
    const todayKey = getDateKey(today);
    const yesterdayKey = getDateKey(addDays(today, -1));
    let current = 0;
    let cursor = null;
    if (daySet.has(todayKey)) {
      cursor = today;
    } else if (daySet.has(yesterdayKey)) {
      cursor = addDays(today, -1);
    }
    while (cursor && daySet.has(getDateKey(cursor))) {
      current += 1;
      cursor = addDays(cursor, -1);
    }

    // Best consecutive streak across all recorded dates
    const sortedKeys = Array.from(daySet).sort();
    let best = 0;
    let run = 0;
    let prevDate = null;
    for (const key of sortedKeys) {
      const d = parseDateKey(key);
      if (!d) continue;
      if (prevDate) {
        const diffDays = Math.round((d - prevDate) / 86400000);
        run = diffDays === 1 ? run + 1 : 1;
      } else {
        run = 1;
      }
      if (run > best) best = run;
      prevDate = d;
    }

    return { current, best };
  }

  function computeOverallStats() {
    const focusSessions = getFocusSessions();
    const totalFocusMinutes = focusSessions.reduce((sum, s) => sum + s.durationMinutes, 0);
    const totalSessions = focusSessions.length;

    const byDayKey = new Map();
    for (const s of focusSessions) {
      byDayKey.set(s.dateKey, (byDayKey.get(s.dateKey) || 0) + s.durationMinutes);
    }
    const activeDays = byDayKey.size;
    const avgDailyMinutes = activeDays > 0 ? Math.round(totalFocusMinutes / activeDays) : 0;

    let bestDay = null;
    for (const [key, mins] of byDayKey.entries()) {
      if (!bestDay || mins > bestDay.minutes) {
        bestDay = { key, minutes: mins };
      }
    }

    const totalTasks = state.tasks.length;
    const completedTasks = state.tasks.filter((t) => t.completed).length;
    const taskRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
    const streaks = computeStreaks();

    const modeMinutes = { focus: 0, shortBreak: 0, longBreak: 0 };
    for (const s of state.sessions) {
      if (modeMinutes[s.mode] !== undefined) {
        modeMinutes[s.mode] += s.durationMinutes;
      }
    }

    return {
      totalFocusMinutes,
      totalSessions,
      activeDays,
      avgDailyMinutes,
      bestDay,
      totalTasks,
      completedTasks,
      taskRate,
      currentStreak: streaks.current,
      bestStreak: streaks.best,
      modeMinutes,
    };
  }

  function computeWeeklyData() {
    const keys = getLast7DateKeys();
    const map = new Map(keys.map((k) => [k, { key: k, label: getShortDayLabel(k), minutes: 0, sessions: 0 }]));
    for (const s of getFocusSessions()) {
      const bucket = map.get(s.dateKey);
      if (bucket) {
        bucket.minutes += s.durationMinutes;
        bucket.sessions += 1;
      }
    }
    return Array.from(map.values());
  }

  function computeWeekdayDistribution() {
    // Index 0 = Mon ... 6 = Sun
    const buckets = WEEKDAYS_MON.map((day) => ({ day, minutes: 0, sessions: 0 }));
    for (const s of getFocusSessions()) {
      const d = parseDateKey(s.dateKey);
      if (!d) continue;
      const monIdx = (d.getDay() + 6) % 7;
      buckets[monIdx].minutes += s.durationMinutes;
      buckets[monIdx].sessions += 1;
    }
    return buckets;
  }

  /* =========================================================
     Animated Numeric Counter
     ========================================================= */
  function setAnimatedText(el, targetNum, formatter) {
    if (!el) return;
    const prevRaw = el.dataset.animVal;
    const prevNum = prevRaw !== undefined ? Number(prevRaw) : null;
    el.dataset.animVal = String(targetNum);

    if (prefersReducedMotion || prevNum === null || prevNum === targetNum) {
      el.textContent = formatter(targetNum);
      return;
    }

    const start = performance.now();
    const duration = 380;
    const diff = targetNum - prevNum;
    const step = (now) => {
      const t = clamp((now - start) / duration, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = formatter(Math.round(prevNum + diff * eased));
      if (t < 1) requestAnimationFrame(step);
      else el.textContent = formatter(targetNum);
    };
    requestAnimationFrame(step);
  }

  /* =========================================================
     Timer Engine (Timestamp-Accurate + Double-Record Guard)
     ========================================================= */
  function stopTickLoops() {
    if (tickIntervalId) {
      clearInterval(tickIntervalId);
      tickIntervalId = null;
    }
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function startTickLoops() {
    stopTickLoops();
    // Reliable fallback interval even when tab is backgrounded/throttled
    tickIntervalId = window.setInterval(tickTimer, 250);
    // Smooth ring updates when tab is visible
    const rafStep = () => {
      if (state.timer.status !== 'running') return;
      tickTimer();
      rafId = requestAnimationFrame(rafStep);
    };
    rafId = requestAnimationFrame(rafStep);
  }

  function tickTimer() {
    if (state.timer.status !== 'running' || !state.timer.targetEndTime) return;
    const rem = state.timer.targetEndTime - Date.now();
    if (rem <= 0) {
      state.timer.remainingMs = 0;
      renderTimerVisuals();
      completeCurrentSession({ isCatchup: false });
      return;
    }
    state.timer.remainingMs = rem;
    renderTimerVisuals();
  }

  function startOrResumeTimer() {
    if (state.timer.status === 'running') return;
    const isResuming = state.timer.status === 'paused';
    const baseMs = isResuming && state.timer.remainingMs > 0
      ? state.timer.remainingMs
      : getModeDurationMs(state.timer.mode);

    if (!isResuming || !state.timer.sessionId) {
      state.timer.durationMs = baseMs;
      state.timer.sessionId = uid();
      state.timer.sessionStartTime = Date.now();
    }

    state.timer.remainingMs = baseMs;
    state.timer.targetEndTime = Date.now() + baseMs;
    state.timer.status = 'running';
    saveState();
    playUiSound('start');
    startTickLoops();
    renderTimerVisuals();
    renderActiveTaskStrip();
  }

  function pauseTimer() {
    if (state.timer.status !== 'running') return;
    const rem = state.timer.targetEndTime ? Math.max(0, state.timer.targetEndTime - Date.now()) : state.timer.remainingMs;
    state.timer.remainingMs = rem;
    state.timer.targetEndTime = null;
    state.timer.status = 'paused';
    stopTickLoops();
    saveState();
    playUiSound('pause');
    renderTimerVisuals();
  }

  function toggleTimer() {
    if (state.timer.status === 'running') pauseTimer();
    else startOrResumeTimer();
  }

  function resetTimer({ silent = false } = {}) {
    stopTickLoops();
    const durationMs = getModeDurationMs(state.timer.mode);
    state.timer.status = 'idle';
    state.timer.durationMs = durationMs;
    state.timer.remainingMs = durationMs;
    state.timer.targetEndTime = null;
    state.timer.sessionId = null;
    state.timer.sessionStartTime = null;
    saveState();
    if (!silent) {
      playUiSound('reset');
      showToast(`${MODE_META[state.timer.mode].tabLabel} timer reset.`, 'info');
    }
    renderTimerVisuals();
    renderActiveTaskStrip();
  }

  function getNextModeAfter(completedMode, cycleCount) {
    if (completedMode === 'focus') {
      return cycleCount > 0 && cycleCount % state.settings.longBreakInterval === 0
        ? 'longBreak'
        : 'shortBreak';
    }
    return 'focus';
  }

  function switchMode(mode, { silent = false, autoStart = false } = {}) {
    if (!VALID_MODES.includes(mode)) return;
    stopTickLoops();
    const durationMs = getModeDurationMs(mode);
    state.timer.mode = mode;
    state.timer.durationMs = durationMs;
    state.timer.remainingMs = durationMs;
    state.timer.targetEndTime = null;
    state.timer.sessionId = null;
    state.timer.sessionStartTime = null;
    state.timer.status = 'idle';
    saveState();

    renderModeUI();
    renderTimerVisuals();
    renderActiveTaskStrip();

    if (!silent) playUiSound('tap');
    if (autoStart) {
      startOrResumeTimer();
    }
  }

  function skipSession() {
    const current = state.timer.mode;
    const nextMode = current === 'focus'
      ? ((state.timer.focusCycleCount + 1) % state.settings.longBreakInterval === 0 ? 'longBreak' : 'shortBreak')
      : 'focus';
    switchMode(nextMode, { silent: false, autoStart: false });
    showToast(`Skipped to ${MODE_META[nextMode].tabLabel}.`, 'info');
  }

  function completeCurrentSession({ isCatchup = false } = {}) {
    if (isCompletingSession) return;
    isCompletingSession = true;
    stopTickLoops();

    const completedMode = state.timer.mode;
    const completedSessionId = state.timer.sessionId || uid();
    const completedDurationMin = Math.max(1, Math.round(state.timer.durationMs / 60000));
    const startedAt = state.timer.sessionStartTime || (Date.now() - state.timer.durationMs);
    const completedAt = state.timer.targetEndTime && isCatchup ? state.timer.targetEndTime : Date.now();
    const linkedTask = state.timer.activeTaskId
      ? state.tasks.find((t) => t.id === state.timer.activeTaskId)
      : null;

    // Immediately clear active timer identifiers so refresh or re-entry can never duplicate
    state.timer.status = 'idle';
    state.timer.targetEndTime = null;
    state.timer.sessionId = null;
    state.timer.sessionStartTime = null;

    const alreadyRecorded = state.sessions.some((s) => s.id === completedSessionId);
    if (!alreadyRecorded) {
      state.sessions.unshift({
        id: completedSessionId,
        mode: completedMode,
        durationMinutes: completedDurationMin,
        startedAt,
        completedAt,
        dateKey: getDateKey(new Date(completedAt)),
        taskId: completedMode === 'focus' && linkedTask ? linkedTask.id : null,
        taskTitle: completedMode === 'focus' && linkedTask ? linkedTask.title : '',
      });

      if (completedMode === 'focus') {
        state.timer.focusCycleCount += 1;
        if (linkedTask) {
          linkedTask.completedPomodoros = (linkedTask.completedPomodoros || 0) + 1;
        }
      }
    }

    const nextMode = getNextModeAfter(completedMode, state.timer.focusCycleCount);
    const nextDurationMs = getModeDurationMs(nextMode);
    state.timer.mode = nextMode;
    state.timer.durationMs = nextDurationMs;
    state.timer.remainingMs = nextDurationMs;
    saveState();

    // Feedback
    playCompletionChime(completedMode);
    const msgTitle = completedMode === 'focus' ? 'Focus session complete' : 'Break finished';
    const msgBody = completedMode === 'focus'
      ? `Great work! Up next: ${MODE_META[nextMode].tabLabel} (${state.settings[nextMode === 'longBreak' ? 'longBreakMinutes' : 'shortBreakMinutes']}m).`
      : `Ready for another deep focus round (${state.settings.focusMinutes}m)?`;

    if (isCatchup) {
      showToast(`${msgTitle} while you were away. ${MODE_META[nextMode].tabLabel} is staged.`, 'success');
    } else {
      triggerCelebration(msgTitle);
      showToast(msgBody, 'success');
      sendNotification(`FocusFlow — ${msgTitle}`, msgBody);
    }

    renderAll();

    // Auto-start next mode only on live completion, never during stale reload catchup
    const shouldAutoStart = !isCatchup && (
      (completedMode === 'focus' && state.settings.autoStartBreaks) ||
      (completedMode !== 'focus' && state.settings.autoStartFocus)
    );

    isCompletingSession = false;
    if (shouldAutoStart) {
      startOrResumeTimer();
    }
  }

  function triggerCelebration(label) {
    if (prefersReducedMotion) return;
    const overlay = $('celebration-overlay');
    const text = $('celebration-text');
    if (!overlay || !text) return;
    text.textContent = label;
    overlay.classList.remove('is-active');
    void overlay.offsetWidth; // Reflow to restart animation cleanly
    overlay.classList.add('is-active');
  }

  /* =========================================================
     Task Operations
     ========================================================= */
  function addTask(title, priority, estimateRaw) {
    const cleanTitle = String(title || '').trim().slice(0, 120);
    if (!cleanTitle) {
      showToast('Please enter a task title.', 'warning');
      return false;
    }
    const cleanPriority = VALID_PRIORITIES.includes(priority) ? priority : 'medium';
    let estimatedPomodoros = null;
    if (estimateRaw !== '' && estimateRaw !== null && estimateRaw !== undefined) {
      const parsed = Number.parseInt(estimateRaw, 10);
      if (!Number.isFinite(parsed) || parsed < 1 || parsed > 20) {
        showToast('Estimated Pomodoros must be between 1 and 20.', 'warning');
        return false;
      }
      estimatedPomodoros = parsed;
    }

    const newTask = {
      id: uid(),
      title: cleanTitle,
      priority: cleanPriority,
      completed: false,
      estimatedPomodoros,
      completedPomodoros: 0,
      createdAt: Date.now(),
    };
    state.tasks.unshift(newTask);
    saveState();
    playUiSound('tap');
    showToast('Task added.', 'success');
    renderTasks();
    renderOverviewKPIs();
    renderStatistics();
    return true;
  }

  function toggleTaskComplete(id) {
    const task = state.tasks.find((t) => t.id === id);
    if (!task) return;
    task.completed = !task.completed;
    if (task.completed && state.timer.activeTaskId === task.id) {
      state.timer.activeTaskId = null;
    }
    saveState();
    playUiSound('tap');
    renderActiveTaskStrip();
    renderTasks();
    renderOverviewKPIs();
    renderStatistics();
  }

  function deleteTask(id) {
    const idx = state.tasks.findIndex((t) => t.id === id);
    if (idx === -1) return;
    state.tasks.splice(idx, 1);
    if (state.timer.activeTaskId === id) {
      state.timer.activeTaskId = null;
    }
    saveState();
    playUiSound('tap');
    showToast('Task deleted.', 'info');
    renderActiveTaskStrip();
    renderTasks();
    renderOverviewKPIs();
    renderStatistics();
  }

  function selectActiveTask(id) {
    const task = state.tasks.find((t) => t.id === id);
    if (!task || task.completed) return;
    state.timer.activeTaskId = state.timer.activeTaskId === id ? null : id;
    saveState();
    playUiSound('tap');
    renderActiveTaskStrip();
    renderTasks();
    if (state.timer.activeTaskId) {
      showToast(`Linked to timer: ${task.title}`, 'info');
    } else {
      showToast('Unlinked task from timer.', 'info');
    }
  }

  /* =========================================================
     Rendering: Navigation, Header, Greeting, Quotes
     ========================================================= */
  function setView(viewName, { silent = false } = {}) {
    if (!VALID_VIEWS.includes(viewName)) return;
    state.ui.activeView = viewName;
    saveState();

    document.querySelectorAll('[data-nav]').forEach((btn) => {
      if (!btn.classList.contains('nav-item')) return;
      const isMatch = btn.dataset.nav === viewName;
      btn.classList.toggle('is-active', isMatch);
      btn.setAttribute('aria-selected', String(isMatch));
    });

    document.querySelectorAll('.view').forEach((panel) => {
      const active = panel.id === `view-${viewName}`;
      panel.hidden = !active;
      panel.classList.toggle('is-active', active);
    });

    $('page-title').textContent = VIEW_TITLES[viewName];

    if (viewName === 'statistics') renderStatistics();
    if (viewName === 'sessions') {
      renderTasks();
      renderSessionHistory();
      renderActiveTaskStrip();
    }
    if (viewName === 'settings') renderSettings();
    if (!silent) playUiSound('tap');
  }

  function renderHeaderAndGreeting() {
    const now = new Date();
    lastRenderedDateKey = getDateKey(now);
    $('greeting-text').textContent = getGreeting(now);
    $('current-date').textContent = formatFriendlyDate(now);

    const { current } = computeStreaks();
    $('header-streak').textContent = `${current}d streak`;

    const soundOn = state.settings.soundEnabled;
    $('icon-sound-on').hidden = !soundOn;
    $('icon-sound-off').hidden = soundOn;
    $('btn-header-sound').setAttribute('aria-pressed', String(soundOn));
    $('btn-header-sound').title = soundOn ? 'Mute sounds' : 'Unmute sounds';
  }

  function renderQuote(animate = false) {
    const q = QUOTES[state.ui.quoteIndex % QUOTES.length];
    const textEl = $('quote-text');
    const authorEl = $('quote-author');
    if (!textEl || !authorEl) return;

    if (animate && !prefersReducedMotion) {
      textEl.classList.add('quote-is-fading');
      authorEl.classList.add('quote-is-fading');
      window.setTimeout(() => {
        textEl.textContent = `“${q.text}”`;
        authorEl.textContent = `— ${q.author}`;
        textEl.classList.remove('quote-is-fading');
        authorEl.classList.remove('quote-is-fading');
      }, 240);
    } else {
      textEl.textContent = `“${q.text}”`;
      authorEl.textContent = `— ${q.author}`;
    }
  }

  function nextQuote() {
    state.ui.quoteIndex = (state.ui.quoteIndex + 1) % QUOTES.length;
    saveState();
    renderQuote(true);
  }

  /* =========================================================
     Rendering: Timer, Mode & Active Task
     ========================================================= */
  function buildTimerDialTicks() {
    const group = $('timer-ticks');
    if (!group || group.childElementCount > 0) return;
    const svgNS = 'http://www.w3.org/2000/svg';
    for (let i = 0; i < 60; i += 1) {
      const angle = (i * 6 - 90) * (Math.PI / 180);
      const isMajor = i % 5 === 0;
      const rOuter = 123;
      const rInner = isMajor ? 116.5 : 119.5;
      const line = document.createElementNS(svgNS, 'line');
      line.setAttribute('x1', (160 + rInner * Math.cos(angle)).toFixed(2));
      line.setAttribute('y1', (160 + rInner * Math.sin(angle)).toFixed(2));
      line.setAttribute('x2', (160 + rOuter * Math.cos(angle)).toFixed(2));
      line.setAttribute('y2', (160 + rOuter * Math.sin(angle)).toFixed(2));
      if (isMajor) line.setAttribute('class', 'tick-major');
      group.appendChild(line);
    }
  }

  function renderModeUI() {
    const mode = state.timer.mode;
    const meta = MODE_META[mode];
    document.body.setAttribute('data-mode', mode);

    const indicator = $('mode-indicator');
    if (indicator) {
      indicator.style.transform = `translateX(${meta.index * 100}%)`;
    }

    document.querySelectorAll('.mode-tab').forEach((btn) => {
      const active = btn.dataset.modeBtn === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    const ring = $('timer-progress-ring');
    if (ring) {
      ring.setAttribute('stroke', meta.gradId);
      ring.style.strokeDasharray = String(RING_CIRCUMFERENCE);
    }
    $('timer-mode-label').textContent = meta.ringLabel;
  }

  function renderTimerVisuals() {
    const { mode, status, durationMs, remainingMs } = state.timer;
    const meta = MODE_META[mode];
    const timeStr = formatMMSS(remainingMs);
    const ratio = durationMs > 0 ? clamp(1 - remainingMs / durationMs, 0, 1) : 0;
    const offset = RING_CIRCUMFERENCE * (1 - ratio);

    $('timer-display').textContent = timeStr;
    const ring = $('timer-progress-ring');
    if (ring) {
      ring.style.strokeDasharray = String(RING_CIRCUMFERENCE);
      ring.style.strokeDashoffset = String(offset);
    }

    const wrap = $('timer-ring-wrap');
    wrap.classList.toggle('is-running', status === 'running');

    const hint = $('timer-status-hint');
    if (status === 'running') {
      hint.textContent = mode === 'focus' ? 'In deep focus' : 'Recharging';
    } else if (status === 'paused') {
      hint.textContent = 'Paused';
    } else {
      hint.textContent = mode === 'focus' ? 'Ready to begin' : 'Ready for a break';
    }

    const isRunning = status === 'running';
    $('icon-play').hidden = isRunning;
    $('icon-pause').hidden = !isRunning;
    const toggleLabel = isRunning
      ? meta.pauseLabel
      : status === 'paused'
        ? meta.resumeLabel
        : meta.buttonLabel;
    $('btn-toggle-label').textContent = toggleLabel;
    $('btn-toggle').setAttribute('aria-label', toggleLabel);

    $('sessions-timer-peek').textContent = `${meta.tabLabel} · ${timeStr}`;

    // Dynamic Browser Tab Title
    if (status === 'running') {
      document.title = `${timeStr} • ${meta.tabLabel} — FocusFlow`;
    } else if (status === 'paused') {
      document.title = `Paused (${timeStr}) — FocusFlow`;
    } else {
      document.title = 'FocusFlow — Focus Timer & Productivity Dashboard';
    }

    renderCycleDots();
  }

  function renderCycleDots() {
    const interval = state.settings.longBreakInterval;
    const filled = state.timer.focusCycleCount % interval;
    const inLongBreak = state.timer.mode === 'longBreak';
    const dotsWrap = $('cycle-dots');
    dotsWrap.innerHTML = '';

    for (let i = 0; i < interval; i += 1) {
      const dot = document.createElement('span');
      dot.className = 'cycle-dot';
      if (inLongBreak || i < filled) {
        dot.classList.add('is-filled');
      } else if (i === filled && state.timer.mode === 'focus') {
        dot.classList.add('is-current');
      }
      dotsWrap.appendChild(dot);
    }

    const nextRound = inLongBreak ? interval : filled + 1;
    $('cycle-label').textContent = inLongBreak
      ? `Long break earned (${interval}/${interval} rounds)`
      : `Round ${nextRound} of ${interval} before long break`;
  }

  function renderActiveTaskStrip() {
    const task = state.timer.activeTaskId
      ? state.tasks.find((t) => t.id === state.timer.activeTaskId && !t.completed)
      : null;
    if (state.timer.activeTaskId && !task) {
      state.timer.activeTaskId = null;
    }

    const banner = $('active-task-banner');
    banner.classList.toggle('has-task', Boolean(task));
    if (task) {
      const est = task.estimatedPomodoros ? `${task.completedPomodoros}/${task.estimatedPomodoros}` : `${task.completedPomodoros} done`;
      $('active-task-label').textContent = task.title;
      $('active-task-meta').textContent = est;
      $('sessions-active-task').textContent = `${task.title} (${est} pomodoros)`;
    } else {
      $('active-task-label').textContent = 'No task linked — click to select one';
      $('active-task-meta').textContent = '';
      $('sessions-active-task').textContent = 'No task linked';
    }
  }

  /* =========================================================
     Rendering: Overview KPIs
     ========================================================= */
  function renderOverviewKPIs() {
    const today = getTodayMetrics();
    const goal = state.settings.dailyGoal;
    const goalPct = clamp(Math.round((today.focusCount / goal) * 100), 0, 100);
    const totalTasks = state.tasks.length;
    const doneTasks = state.tasks.filter((t) => t.completed).length;
    const taskPct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

    setAnimatedText($('dash-focus-today'), today.focusMinutes, formatMinutesHuman);
    $('dash-focus-sub').textContent =
      today.focusCount === 0
        ? 'No sessions completed yet today'
        : `Across ${today.focusCount} focus ${today.focusCount === 1 ? 'session' : 'sessions'}`;

    setAnimatedText($('dash-sessions-today'), today.focusCount, (n) => String(n));
    $('dash-sessions-sub').textContent =
      today.focusCount >= goal ? 'Daily target reached' : `${Math.max(0, goal - today.focusCount)} remaining to hit goal`;

    setAnimatedText($('dash-goal-pct'), goalPct, (n) => `${n}%`);
    $('dash-goal-bar').style.width = `${goalPct}%`;
    $('dash-goal-sub').textContent = `${today.focusCount} of ${goal} focus sessions`;

    setAnimatedText($('dash-tasks-done'), doneTasks, (n) => String(n));
    $('dash-tasks-sub').textContent = totalTasks === 0 ? 'Add tasks below to track output' : `${taskPct}% of ${totalTasks} tasks complete`;

    // Sidebar + Hero goal indicators
    $('sidebar-goal-value').textContent = `${today.focusCount} / ${goal}`;
    $('sidebar-goal-bar').style.width = `${goalPct}%`;
    $('daily-goal-chip').textContent = `Daily goal: ${today.focusCount} of ${goal} sessions`;

    // Task progress bar in Dashboard card
    $('dash-task-progress-text').textContent = `${doneTasks} of ${totalTasks} completed`;
    $('dash-task-progress-bar').style.width = `${taskPct}%`;

    const { current } = computeStreaks();
    $('header-streak').textContent = `${current}d streak`;
  }

  /* =========================================================
     Rendering: Tasks (Synced Across Dashboard & Sessions)
     ========================================================= */
  function buildEmptyStateHtml(title, sub, iconPath) {
    return `
      <li class="empty-state">
        <span class="empty-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${iconPath}</svg>
        </span>
        <p class="empty-title">${escapeHtml(title)}</p>
        <p class="empty-sub">${escapeHtml(sub)}</p>
      </li>
    `;
  }

  function renderTasks() {
    const filter = state.ui.taskFilter;
    document.querySelectorAll('[data-task-filter]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.taskFilter === filter);
    });

    const filtered = state.tasks.filter((t) => {
      if (filter === 'active') return !t.completed;
      if (filter === 'completed') return t.completed;
      return true;
    });

    let html = '';
    if (filtered.length === 0) {
      const emptyMsg =
        filter === 'active'
          ? ['All caught up', 'No active tasks left in your queue.']
          : filter === 'completed'
            ? ['Nothing completed yet', 'Complete a task to see it archived here.']
            : ['No tasks yet', 'Add a task above and click it to link with your focus timer.'];
      html = buildEmptyStateHtml(
        emptyMsg[0],
        emptyMsg[1],
        '<polyline points="9 11 12 14 22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />'
      );
    } else {
      html = filtered
        .map((task) => {
          const isSelected = state.timer.activeTaskId === task.id && !task.completed;
          const pomoText = task.estimatedPomodoros
            ? `${task.completedPomodoros}/${task.estimatedPomodoros} pomodoros`
            : `${task.completedPomodoros} logged`;
          return `
            <li class="task-item ${task.completed ? 'is-done' : ''} ${isSelected ? 'is-selected' : ''}" data-task-id="${escapeHtml(task.id)}" data-action="select-task" title="${task.completed ? 'Completed task' : 'Click to link with timer'}">
              <button type="button" class="task-check" data-action="toggle-task" aria-label="${task.completed ? 'Mark task active' : 'Mark task complete'}">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </button>
              <div class="task-body">
                <span class="task-title">${escapeHtml(task.title)}</span>
                <div class="task-meta">
                  <span class="priority-badge priority-${task.priority}">${task.priority}</span>
                  <span class="task-pomo">${escapeHtml(pomoText)}</span>
                  ${isSelected ? '<span class="task-linked-tag">Linked</span>' : ''}
                </div>
              </div>
              <button type="button" class="task-delete" data-action="delete-task" aria-label="Delete task" title="Delete task">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                  <path d="M10 11v6M14 11v6" />
                </svg>
              </button>
            </li>
          `;
        })
        .join('');
    }

    const dashList = $('task-list-dashboard');
    const sessList = $('task-list-sessions');
    if (dashList) dashList.innerHTML = html;
    if (sessList) sessList.innerHTML = html;
  }

  /* =========================================================
     Rendering: Session History Lists
     ========================================================= */
  function formatSessionRowHtml(s) {
    const label = s.mode === 'focus' && s.taskTitle
      ? s.taskTitle
      : MODE_META[s.mode].tabLabel;
    const sub = s.mode === 'focus' && s.taskTitle
      ? `Focus · ${formatTimeShort(s.completedAt)}`
      : `${s.dateKey === getDateKey() ? 'Today' : s.dateKey} · ${formatTimeShort(s.completedAt)}`;
    return `
      <li class="session-item">
        <div class="session-left">
          <span class="session-dot dot-${s.mode}" aria-hidden="true"></span>
          <div class="session-info">
            <div class="session-title">${escapeHtml(label)}</div>
            <div class="session-meta">${escapeHtml(sub)}</div>
          </div>
        </div>
        <span class="session-dur">${s.durationMinutes}m</span>
      </li>
    `;
  }

  function renderSessionHistory() {
    const { allToday } = getTodayMetrics();
    $('today-sessions-badge').textContent = String(allToday.length);
    const todayEl = $('today-sessions-list');
    if (allToday.length === 0) {
      todayEl.innerHTML = buildEmptyStateHtml(
        'No sessions yet today',
        'Complete a focus round or break to start your log.',
        '<circle cx="12" cy="12" r="9" /><polyline points="12 7 12 12 15.5 14" />'
      );
    } else {
      todayEl.innerHTML = allToday.slice(0, 8).map(formatSessionRowHtml).join('');
    }

    const hFilter = state.ui.historyFilter;
    document.querySelectorAll('[data-history-filter]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.historyFilter === hFilter);
    });

    const filtered = hFilter === 'all'
      ? state.sessions
      : state.sessions.filter((s) => s.mode === hFilter);
    $('history-summary').textContent = `${filtered.length} recorded ${filtered.length === 1 ? 'session' : 'sessions'}`;

    const historyEl = $('history-list');
    if (filtered.length === 0) {
      historyEl.innerHTML = buildEmptyStateHtml(
        'No recorded sessions',
        'Your finished Pomodoro rounds and breaks will appear here automatically.',
        '<circle cx="12" cy="12" r="9" /><polyline points="12 7 12 12 15.5 14" />'
      );
    } else {
      historyEl.innerHTML = filtered.slice(0, 60).map(formatSessionRowHtml).join('');
    }
  }

  /* =========================================================
     Rendering: Statistics & Pure SVG Charts
     ========================================================= */
  function renderWeeklyBarChart(containerId, weeklyData, { height = 220, compact = false } = {}) {
    const container = $(containerId);
    if (!container) return;

    const totalMins = weeklyData.reduce((acc, d) => acc + d.minutes, 0);
    if (totalMins === 0) {
      container.innerHTML = `
        <div class="empty-state" style="min-height:${compact ? 156 : 230}px">
          <span class="empty-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
              <line x1="6" y1="20" x2="6" y2="14" />
              <line x1="12" y1="20" x2="12" y2="6" />
              <line x1="18" y1="20" x2="18" y2="11" />
            </svg>
          </span>
          <p class="empty-title">No focus data yet</p>
          <p class="empty-sub">Finish your first focus session to plot your real 7-day curve.</p>
        </div>
      `;
      return;
    }

    const width = 460;
    const padTop = compact ? 16 : 22;
    const padBottom = 30;
    const padLeft = compact ? 12 : 34;
    const padRight = 12;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;
    const maxVal = Math.max(...weeklyData.map((d) => d.minutes), 30);
    const niceMax = Math.ceil(maxVal / 15) * 15;
    const todayKey = getDateKey();
    const gradId = `barGrad-${containerId}`;

    let gridSvg = '';
    const steps = compact ? 2 : 3;
    for (let i = 0; i <= steps; i += 1) {
      const y = padTop + (plotH * i) / steps;
      const val = Math.round(niceMax - (niceMax * i) / steps);
      gridSvg += `<line class="chart-gridline" x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" />`;
      if (!compact) {
        gridSvg += `<text class="chart-axis-label" x="${padLeft - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end">${val}m</text>`;
      }
    }

    const slotW = plotW / weeklyData.length;
    const barW = Math.min(compact ? 30 : 38, slotW * 0.56);

    const barsSvg = weeklyData
      .map((d, idx) => {
        const barH = d.minutes > 0 ? Math.max(6, (d.minutes / niceMax) * plotH) : 3;
        const x = padLeft + idx * slotW + (slotW - barW) / 2;
        const y = padTop + plotH - barH;
        const isToday = d.key === todayKey;
        const fill = d.minutes > 0 ? `url(#${gradId})` : 'rgba(255,255,255,0.06)';
        const tipTitle = isToday ? `${d.label} (Today)` : d.label;
        const tipDetail = `${d.minutes}m · ${d.sessions} ${d.sessions === 1 ? 'session' : 'sessions'}`;
        return `
          <g>
            <rect
              class="chart-bar"
              x="${x.toFixed(1)}"
              y="${y.toFixed(1)}"
              width="${barW.toFixed(1)}"
              height="${barH.toFixed(1)}"
              rx="6"
              fill="${fill}"
              style="animation-delay:${idx * 45}ms"
              data-tip-title="${escapeHtml(tipTitle)}"
              data-tip-detail="${escapeHtml(tipDetail)}"
            />
            ${d.minutes > 0 ? `<text class="chart-value-label" x="${(x + barW / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle">${d.minutes}m</text>` : ''}
            <text class="chart-axis-label" x="${(x + barW / 2).toFixed(1)}" y="${height - 10}" text-anchor="middle" style="${isToday ? 'fill:#F4F4F5;font-weight:600' : ''}">${escapeHtml(d.label)}</text>
          </g>
        `;
      })
      .join('');

    container.innerHTML = `
      <svg class="svg-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Weekly focus minutes bar chart">
        <defs>
          <linearGradient id="${gradId}" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#A78BFA" />
            <stop offset="100%" stop-color="#6366F1" />
          </linearGradient>
        </defs>
        ${gridSvg}
        ${barsSvg}
      </svg>
    `;
  }

  function renderStatistics() {
    const overall = computeOverallStats();
    const weekly = computeWeeklyData();
    const weeklyTotal = weekly.reduce((acc, d) => acc + d.minutes, 0);
    const dist = computeWeekdayDistribution();
    const maxDist = Math.max(...dist.map((d) => d.minutes), 0);
    const today = getTodayMetrics();
    const goal = state.settings.dailyGoal;
    const goalPct = clamp(Math.round((today.focusCount / goal) * 100), 0, 100);

    // Dashboard compact chart
    renderWeeklyBarChart('dash-weekly-chart', weekly, { height: 170, compact: true });

    // Full Statistics KPIs
    setAnimatedText($('stat-total-time'), overall.totalFocusMinutes, formatMinutesHuman);
    $('stat-total-time-sub').textContent = `Across ${overall.activeDays} active ${overall.activeDays === 1 ? 'day' : 'days'}`;
    setAnimatedText($('stat-total-sessions'), overall.totalSessions, (n) => String(n));
    setAnimatedText($('stat-streak'), overall.currentStreak, (n) => `${n}d`);
    $('stat-best-streak').textContent = `Best streak: ${overall.bestStreak}d`;
    setAnimatedText($('stat-tasks-completed'), overall.completedTasks, (n) => String(n));
    $('stat-tasks-rate').textContent = `${overall.taskRate}% completion rate`;
    setAnimatedText($('stat-avg-daily'), overall.avgDailyMinutes, formatMinutesHuman);
    $('stats-best-day-chip').textContent = overall.bestDay
      ? `Best day: ${overall.bestDay.key} (${formatMinutesHuman(overall.bestDay.minutes)})`
      : 'Best day: —';
    $('weekly-total-badge').textContent = formatMinutesHuman(weeklyTotal);

    // Full Weekly Chart
    renderWeeklyBarChart('stats-weekly-chart', weekly, { height: 240, compact: false });

    // Weekday Distribution Bars
    const distWrap = $('stats-day-distribution');
    if (maxDist === 0) {
      distWrap.innerHTML = `
        <div class="empty-state" style="min-height:220px">
          <p class="empty-title">No weekday distribution yet</p>
          <p class="empty-sub">Complete focus sessions across days to see when you are most consistent.</p>
        </div>
      `;
    } else {
      distWrap.innerHTML = dist
        .map((d) => {
          const pct = Math.round((d.minutes / maxDist) * 100);
          const isTop = d.minutes === maxDist && d.minutes > 0;
          return `
            <div class="dist-row">
              <span class="dist-day">${d.day}</span>
              <div class="dist-track">
                <div class="dist-fill ${isTop ? 'is-top' : ''}" style="width:${pct}%"></div>
              </div>
              <span class="dist-val">${d.minutes}m</span>
            </div>
          `;
        })
        .join('');
    }

    // Mode Breakdown Donut SVG
    const modeWrap = $('stats-mode-breakdown');
    const totalAllModes =
      overall.modeMinutes.focus + overall.modeMinutes.shortBreak + overall.modeMinutes.longBreak;
    const r = 50;
    const c = 2 * Math.PI * r;
    const items = [
      { key: 'focus', label: 'Focus', color: '#8B5CF6', mins: overall.modeMinutes.focus },
      { key: 'shortBreak', label: 'Short Break', color: '#34D399', mins: overall.modeMinutes.shortBreak },
      { key: 'longBreak', label: 'Long Break', color: '#60A5FA', mins: overall.modeMinutes.longBreak },
    ];
    let offset = 0;
    const arcs = totalAllModes > 0
      ? items
          .filter((it) => it.mins > 0)
          .map((it) => {
            const len = (it.mins / totalAllModes) * c;
            const seg = `<circle cx="66" cy="66" r="${r}" fill="none" stroke="${it.color}" stroke-width="13" stroke-dasharray="${len.toFixed(2)} ${(c - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 66 66)" />`;
            offset += len;
            return seg;
          })
          .join('')
      : '';

    modeWrap.innerHTML = `
      <div class="donut-svg-wrap">
        <svg viewBox="0 0 132 132" width="132" height="132" aria-label="Session time breakdown">
          <circle cx="66" cy="66" r="${r}" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="13" />
          ${arcs}
        </svg>
        <div class="donut-center">
          <strong>${escapeHtml(formatMinutesHuman(totalAllModes))}</strong>
          <span>logged</span>
        </div>
      </div>
      <div class="donut-legend">
        ${items
          .map(
            (it) => `
            <div class="legend-item">
              <span class="legend-name"><span class="session-dot" style="background:${it.color}"></span>${it.label}</span>
              <span class="legend-val">${formatMinutesHuman(it.mins)}</span>
            </div>
          `
          )
          .join('')}
      </div>
    `;

    // Goal Snapshot
    $('stats-goal-summary').innerHTML = `
      <div class="goal-snap-top">
        <div class="goal-snap-big">${today.focusCount} <span>/ ${goal} sessions</span></div>
        <span class="status-badge ${goalPct >= 100 ? 'status-granted' : 'status-neutral'}">${goalPct}%</span>
      </div>
      <div class="mini-progress-track goal-snap-track">
        <div class="mini-progress-fill ${goalPct >= 100 ? 'fill-success' : ''}" style="width:${goalPct}%"></div>
      </div>
      <p class="panel-sub">${
        goalPct >= 100
          ? 'You reached today’s target. Keep momentum steady or take a longer rest.'
          : `Complete ${Math.max(0, goal - today.focusCount)} more focus ${goal - today.focusCount === 1 ? 'session' : 'sessions'} today to hit your goal.`
      }</p>
    `;
  }

  /* =========================================================
     Rendering: Settings
     ========================================================= */
  function renderNotificationSettings() {
    const perm = getNotificationPermission();
    const badge = $('notif-status-badge');
    const help = $('notif-help-text');
    const reqBtn = $('btn-request-notif');
    const toggle = $('set-notifications');

    toggle.checked = state.settings.notificationsEnabled && perm === 'granted';
    badge.className = 'status-badge';
    if (perm === 'granted') {
      badge.classList.add('status-granted');
      badge.textContent = 'Granted';
      help.textContent = 'Desktop notifications are permitted and ready for session alerts.';
      reqBtn.textContent = 'Permission Granted';
      reqBtn.disabled = true;
    } else if (perm === 'denied') {
      badge.classList.add('status-denied');
      badge.textContent = 'Denied';
      help.textContent = 'Blocked by browser settings. In-app toast and sound alerts remain active.';
      reqBtn.textContent = 'Blocked in Browser';
      reqBtn.disabled = true;
    } else if (perm === 'unsupported') {
      badge.classList.add('status-neutral');
      badge.textContent = 'Unsupported';
      help.textContent = 'This browser does not support desktop notifications. In-app alerts are active.';
      reqBtn.disabled = true;
    } else {
      badge.classList.add('status-neutral');
      badge.textContent = 'Not set';
      help.textContent = 'Enable to trigger native notifications when a timer finishes.';
      reqBtn.textContent = 'Request Permission';
      reqBtn.disabled = false;
    }
  }

  function renderSettings() {
    const s = state.settings;
    $('set-focus-min').value = s.focusMinutes;
    $('set-short-min').value = s.shortBreakMinutes;
    $('set-long-min').value = s.longBreakMinutes;
    $('set-interval').value = s.longBreakInterval;
    $('set-daily-goal').value = s.dailyGoal;
    $('set-auto-breaks').checked = s.autoStartBreaks;
    $('set-auto-focus').checked = s.autoStartFocus;
    $('set-sound-enabled').checked = s.soundEnabled;
    $('set-ui-sounds').checked = s.uiSoundsEnabled;
    const volPct = Math.round(s.volume * 100);
    $('set-volume').value = volPct;
    $('set-volume-label').textContent = `${volPct}%`;
    renderNotificationSettings();
  }

  /* =========================================================
     Modals & Toasts
     ========================================================= */
  function showToast(message, type = 'info') {
    const container = $('toast-container');
    if (!container) return;

    while (container.childElementCount >= 4) {
      container.firstElementChild.remove();
    }

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `<span class="toast-dot" aria-hidden="true"></span><span>${escapeHtml(message)}</span>`;
    container.appendChild(toast);

    window.setTimeout(() => {
      toast.classList.add('is-leaving');
      window.setTimeout(() => toast.remove(), 260);
    }, 3400);
  }

  function openModal(id) {
    closeAllModals();
    const el = $(id);
    if (el) el.hidden = false;
  }

  function closeAllModals() {
    document.querySelectorAll('.modal-backdrop').forEach((m) => {
      m.hidden = true;
    });
    confirmCallback = null;
  }

  function openConfirmModal({ title, body, confirmLabel = 'Confirm', onConfirm }) {
    $('confirm-modal-title').textContent = title;
    $('confirm-modal-body').textContent = body;
    $('confirm-modal-action').textContent = confirmLabel;
    confirmCallback = onConfirm;
    openModal('modal-confirm');
  }

  /* =========================================================
     Full Render Orchestrator
     ========================================================= */
  function renderAll() {
    renderHeaderAndGreeting();
    renderModeUI();
    renderTimerVisuals();
    renderActiveTaskStrip();
    renderOverviewKPIs();
    renderTasks();
    renderSessionHistory();
    renderStatistics();
    renderSettings();
    renderQuote(false);
  }

  /* =========================================================
     Event Binding (Single-Pass + Delegation)
     ========================================================= */
  function bindEvents() {
    // Navigation buttons (sidebar, header gear, quick links)
    document.addEventListener('click', (e) => {
      const navTarget = e.target.closest('[data-nav]');
      if (navTarget) {
        setView(navTarget.dataset.nav);
        return;
      }

      const modeBtn = e.target.closest('[data-mode-btn]');
      if (modeBtn) {
        const nextMode = modeBtn.dataset.modeBtn;
        if (nextMode !== state.timer.mode) {
          switchMode(nextMode);
        }
        return;
      }

      const taskFilterBtn = e.target.closest('[data-task-filter]');
      if (taskFilterBtn) {
        state.ui.taskFilter = taskFilterBtn.dataset.taskFilter;
        saveState();
        playUiSound('tap');
        renderTasks();
        return;
      }

      const historyFilterBtn = e.target.closest('[data-history-filter]');
      if (historyFilterBtn) {
        state.ui.historyFilter = historyFilterBtn.dataset.historyFilter;
        saveState();
        playUiSound('tap');
        renderSessionHistory();
        return;
      }

      // Task list item delegation
      const taskItem = e.target.closest('[data-task-id]');
      if (taskItem) {
        const taskId = taskItem.dataset.taskId;
        const actionEl = e.target.closest('[data-action]');
        const action = actionEl ? actionEl.dataset.action : 'select-task';
        if (action === 'toggle-task') {
          toggleTaskComplete(taskId);
        } else if (action === 'delete-task') {
          deleteTask(taskId);
        } else {
          selectActiveTask(taskId);
        }
        return;
      }

      // Modal close actions
      if (e.target.closest('[data-close-modal]') || e.target.classList.contains('modal-backdrop')) {
        closeAllModals();
      }
    });

    // Core timer buttons
    $('btn-toggle').addEventListener('click', toggleTimer);
    $('btn-reset').addEventListener('click', () => resetTimer());
    $('btn-skip').addEventListener('click', skipSession);

    // Header actions
    $('btn-shortcuts').addEventListener('click', () => openModal('modal-shortcuts'));
    $('btn-header-sound').addEventListener('click', () => {
      state.settings.soundEnabled = !state.settings.soundEnabled;
      saveState();
      renderHeaderAndGreeting();
      renderSettings();
      if (state.settings.soundEnabled) playUiSound('tap');
      showToast(state.settings.soundEnabled ? 'Sound enabled.' : 'Sound muted.', 'info');
    });

    $('btn-next-quote').addEventListener('click', () => {
      playUiSound('tap');
      nextQuote();
    });

    // Task creation forms (both Dashboard and Sessions views)
    document.querySelectorAll('[data-task-form]').forEach((form) => {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const titleInput = form.elements.title;
        const priorityInput = form.elements.priority;
        const estInput = form.elements.estimate;
        const ok = addTask(titleInput.value, priorityInput.value, estInput.value);
        if (ok) {
          form.reset();
          priorityInput.value = 'medium';
          titleInput.focus();
        }
      });
    });

    // Settings: Timer Durations validation & save
    $('settings-timer-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const fVal = Number.parseInt($('set-focus-min').value, 10);
      const sVal = Number.parseInt($('set-short-min').value, 10);
      const lVal = Number.parseInt($('set-long-min').value, 10);
      const iVal = Number.parseInt($('set-interval').value, 10);
      const gVal = Number.parseInt($('set-daily-goal').value, 10);

      if (!Number.isFinite(fVal) || fVal < 1 || fVal > 120) {
        return showToast('Focus duration must be between 1 and 120 minutes.', 'warning');
      }
      if (!Number.isFinite(sVal) || sVal < 1 || sVal > 60) {
        return showToast('Short break must be between 1 and 60 minutes.', 'warning');
      }
      if (!Number.isFinite(lVal) || lVal < 1 || lVal > 60) {
        return showToast('Long break must be between 1 and 60 minutes.', 'warning');
      }
      if (!Number.isFinite(iVal) || iVal < 2 || iVal > 10) {
        return showToast('Long break interval must be between 2 and 10 rounds.', 'warning');
      }
      if (!Number.isFinite(gVal) || gVal < 1 || gVal > 24) {
        return showToast('Daily goal must be between 1 and 24 sessions.', 'warning');
      }

      state.settings.focusMinutes = fVal;
      state.settings.shortBreakMinutes = sVal;
      state.settings.longBreakMinutes = lVal;
      state.settings.longBreakInterval = iVal;
      state.settings.dailyGoal = gVal;

      const wasIdle = state.timer.status === 'idle';
      if (wasIdle) {
        const ms = getModeDurationMs(state.timer.mode);
        state.timer.durationMs = ms;
        state.timer.remainingMs = ms;
      }

      saveState();
      renderTimerVisuals();
      renderOverviewKPIs();
      renderStatistics();
      playUiSound('tap');
      showToast(
        wasIdle ? 'Timer durations saved.' : 'Saved — applies to your next session or after reset.',
        'success'
      );
    });

    $('btn-restore-defaults').addEventListener('click', () => {
      state.settings = { ...DEFAULT_SETTINGS, notificationsEnabled: state.settings.notificationsEnabled };
      if (state.timer.status === 'idle') {
        const ms = getModeDurationMs(state.timer.mode);
        state.timer.durationMs = ms;
        state.timer.remainingMs = ms;
      }
      saveState();
      renderSettings();
      renderTimerVisuals();
      renderOverviewKPIs();
      renderStatistics();
      showToast('Default timer & audio settings restored.', 'info');
    });

    // Settings toggles
    $('set-auto-breaks').addEventListener('change', (e) => {
      state.settings.autoStartBreaks = e.target.checked;
      saveState();
    });
    $('set-auto-focus').addEventListener('change', (e) => {
      state.settings.autoStartFocus = e.target.checked;
      saveState();
    });
    $('set-sound-enabled').addEventListener('change', (e) => {
      state.settings.soundEnabled = e.target.checked;
      saveState();
      renderHeaderAndGreeting();
    });
    $('set-ui-sounds').addEventListener('change', (e) => {
      state.settings.uiSoundsEnabled = e.target.checked;
      saveState();
    });
    $('set-volume').addEventListener('input', (e) => {
      const pct = clamp(Number.parseInt(e.target.value, 10) || 0, 0, 100);
      state.settings.volume = pct / 100;
      $('set-volume-label').textContent = `${pct}%`;
      saveState();
    });
    $('btn-test-sound').addEventListener('click', () => {
      playCompletionChime('focus', true);
    });
    $('set-notifications').addEventListener('change', async (e) => {
      if (e.target.checked) {
        const perm = getNotificationPermission();
        if (perm === 'granted') {
          state.settings.notificationsEnabled = true;
          saveState();
          showToast('Browser notifications enabled.', 'success');
        } else {
          e.target.checked = false;
          await requestNotificationPermission();
        }
      } else {
        state.settings.notificationsEnabled = false;
        saveState();
        showToast('Browser notifications turned off.', 'info');
      }
    });
    $('btn-request-notif').addEventListener('click', requestNotificationPermission);

    // Destructive actions with confirmation dialog
    const confirmClearHistory = () => {
      openConfirmModal({
        title: 'Clear Session History',
        body: 'This will permanently delete all recorded focus and break logs and reset your productivity charts. Your tasks and settings will stay intact.',
        confirmLabel: 'Clear History',
        onConfirm: () => {
          state.sessions = [];
          state.timer.focusCycleCount = 0;
          saveState();
          renderAll();
          showToast('Session history cleared.', 'info');
        },
      });
    };
    $('btn-clear-history').addEventListener('click', confirmClearHistory);
    $('btn-settings-clear-history').addEventListener('click', confirmClearHistory);

    $('btn-reset-all').addEventListener('click', () => {
      openConfirmModal({
        title: 'Reset All FocusFlow Data',
        body: 'This will erase every task, completed session, streak, statistic, and custom preference stored in your browser. This action cannot be undone.',
        confirmLabel: 'Reset Everything',
        onConfirm: () => {
          stopTickLoops();
          try {
            window.localStorage.removeItem(STORAGE_KEY);
          } catch {
            // ignore storage errors
          }
          state = createDefaultState();
          saveState();
          setView('dashboard', { silent: true });
          renderAll();
          showToast('FocusFlow reset to defaults.', 'info');
        },
      });
    });

    $('confirm-modal-action').addEventListener('click', () => {
      const fn = confirmCallback;
      closeAllModals();
      if (typeof fn === 'function') fn();
    });

    // SVG Chart Hover Tooltip (Event Delegation)
    const tooltip = $('chart-tooltip');
    document.addEventListener('pointerover', (e) => {
      const bar = e.target.closest('.chart-bar');
      if (!bar || !tooltip) return;
      tooltip.innerHTML = `<strong>${escapeHtml(bar.dataset.tipTitle || '')}</strong><span>${escapeHtml(bar.dataset.tipDetail || '')}</span>`;
      tooltip.hidden = false;
    });
    document.addEventListener('pointermove', (e) => {
      if (!tooltip || tooltip.hidden) return;
      const bar = e.target.closest('.chart-bar');
      if (!bar) {
        tooltip.hidden = true;
        return;
      }
      const x = Math.min(window.innerWidth - 170, e.clientX + 14);
      const y = Math.max(12, e.clientY - 54);
      tooltip.style.left = `${x}px`;
      tooltip.style.top = `${y}px`;
    });
    document.addEventListener('pointerout', (e) => {
      if (e.target.closest('.chart-bar') && tooltip) {
        tooltip.hidden = true;
      }
    });

    // Keyboard Shortcuts
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeAllModals();
        return;
      }

      const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target && e.target.isContentEditable);
      if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        const modal = $('modal-shortcuts');
        if (modal.hidden) openModal('modal-shortcuts');
        else closeAllModals();
        return;
      }

      // Pause timer shortcuts if a modal is open
      const anyModalOpen = Array.from(document.querySelectorAll('.modal-backdrop')).some((m) => !m.hidden);
      if (anyModalOpen) return;

      if (e.code === 'Space') {
        e.preventDefault();
        toggleTimer();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        resetTimer();
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        skipSession();
      }
    });

    // Resync accurate remaining time immediately when returning to tab
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && state.timer.status === 'running') {
        tickTimer();
      }
    });
  }

  /* =========================================================
     Bootstrap
     ========================================================= */
  function init() {
    state = loadState();
    buildTimerDialTicks();
    bindEvents();

    // Restore active session cleanly if browser was refreshed
    if (state.timer.status === 'running' && state.timer.targetEndTime) {
      const rem = state.timer.targetEndTime - Date.now();
      setView(state.ui.activeView, { silent: true });
      if (rem <= 0) {
        renderAll();
        completeCurrentSession({ isCatchup: true });
      } else {
        state.timer.remainingMs = rem;
        renderAll();
        startTickLoops();
      }
    } else {
      setView(state.ui.activeView, { silent: true });
      renderAll();
    }

    // Rotate motivational quote periodically
    quoteIntervalId = window.setInterval(nextQuote, QUOTE_ROTATE_MS);

    // Refresh greeting/date/today metrics if tab stays open across midnight
    midnightIntervalId = window.setInterval(() => {
      if (getDateKey() !== lastRenderedDateKey) {
        renderHeaderAndGreeting();
        renderOverviewKPIs();
        renderSessionHistory();
        renderStatistics();
      }
    }, 30000);

    // Clean timer references if needed on unload
    window.addEventListener('pagehide', () => {
      if (quoteIntervalId) clearInterval(quoteIntervalId);
      if (midnightIntervalId) clearInterval(midnightIntervalId);
      stopTickLoops();
      saveState();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
