# FocusFlow

![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=flat-square&logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=flat-square&logo=css3&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-ES6%2B-F7DF1E?style=flat-square&logo=javascript&logoColor=black)

**FocusFlow** is a calm, high-craft Pomodoro timer and personal productivity dashboard built without frameworks, build steps, APIs, or external databases. Every interaction runs directly in the browser and persists locally via `localStorage`.

Designed with deep charcoal surfaces (`#09090B`), thin borders (`#272733`), restrained violet/indigo accents, and smooth SVG motion inspired by Linear, Raycast, Vercel, and modern macOS tools.

---

## Short Description

A zero-dependency, dark-mode Pomodoro timer and local-first productivity dashboard featuring a timestamp-accurate countdown engine, task linking, real-time SVG analytics, synthesized Web Audio alerts, and full keyboard control.

---

## Features

| Category | Highlights |
| --- | --- |
| **Pomodoro Timer** | Focus (`25m`), Short Break (`5m`), and Long Break (`15m`) defaults, customizable durations, configurable long-break interval (`2–10` rounds), Start / Pause / Resume / Reset / Skip, optional auto-transitions, dynamic tab title, and round tracker dots. |
| **Drift-Free Accuracy** | Tracks `targetEndTime` (`Date.now() + remainingMs`) instead of naive `setInterval` decrementing, resyncs on `visibilitychange`, survives page refreshes mid-session, and guards against duplicate session logging. |
| **Signature SVG Dial** | Animated circular progress ring with linear gradient strokes, soft SVG glow filter, 60 subtle dial ticks, pulsing active-focus halo, and mode-reactive ambient lighting. |
| **Task Management** | Create, complete, delete, and filter tasks (`All` / `Active` / `Completed`), assign priority (`Low` / `Medium` / `High`), optional Pomodoro estimates, completion progress bar, and direct task-to-timer linking. |
| **Statistics & Charts** | Real KPIs computed strictly from stored sessions: total focus time, completed Pomodoros, daily streak & best streak, tasks completed, average daily focus, interactive 7-day SVG bar chart, weekday distribution bars, and mode breakdown donut. Honest empty states for new users. |
| **Audio & Notifications** | Synthesized harmonic chimes and optional UI micro-ticks powered by the Web Audio API (zero audio files), master sound toggle, volume control, test chime button, and Browser Notification API integration with graceful fallback when permission is denied. |
| **Polished UX** | Keyboard shortcuts + help modal, confirmation modals for destructive actions, toast notifications, rotating focus quotes, responsive mobile bottom dock, accessible focus outlines, and `prefers-reduced-motion` support. |

---

## Cosmos interface

`cosmos.css` and `cosmos.js` add a procedural WebGL galaxy, a clickable stopwatch (crown or face: start/pause, side button: reset), a dot cursor and particle effects. Remove their two tags in `index.html` to get the plain UI back.

---

## Technology Stack

- **HTML5** — semantic landmarks, ARIA attributes, dialog roles
- **CSS3** — custom property design tokens, responsive Grid/Flexbox, ambient radial gradients, keyframes, reduced-motion media queries
- **Vanilla JavaScript (ES6+)** — encapsulated IIFE, event delegation, `requestAnimationFrame` + interval sync, schema validation
- **SVG** — custom app favicon, UI icons, circular timer visualization, bar charts, and breakdown donut
- **Web APIs** — `localStorage`, Web Audio API, Notifications API, Page Visibility API

Zero npm packages, zero build tools, zero backend, zero API keys.

---

## Project Architecture

```text
FocusFlow/
├── index.html          # Semantic layout, 4 views (Dashboard, Sessions, Statistics, Settings), modals & toasts
├── style.css           # Design tokens, dark surfaces, SVG ring styles, charts, animations & responsive rules
├── script.js           # Timer engine, storage sanitizer, tasks, stats/SVG renderers, Web Audio & shortcuts
├── README.md           # Project documentation
└── assets/
    └── favicon.svg     # Geometric vector app icon matching the brand mark
```

---

## Installation & Running Locally

### Option 1 — Open Directly
1. Clone or download the `FocusFlow/` folder.
2. Double-click `index.html` to launch FocusFlow in your browser.

### Option 2 — Local Static Server (Recommended for Notifications)
Some browsers restrict desktop notifications on `file://` URLs. Serve the folder over `http://localhost`:

```powershell
# Using Python 3
cd FocusFlow
python -m http.server 5500
```

Then open `http://localhost:5500` in your browser. (Alternatively, use the VS Code **Live Server** extension.)

---

## GitHub Pages Deployment

1. Create a public repository on GitHub (for example, `FocusFlow`).
2. Push all files keeping `index.html` at the repository root.
3. Open **Settings → Pages**.
4. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
5. Select branch **`main`** and folder **`/ (root)`**, then click **Save**.
6. Wait 1–2 minutes and open `https://<your-username>.github.io/<repo-name>/`.

Because every asset path (`style.css`, `script.js`, `assets/favicon.svg`) is relative, FocusFlow works out of the box on both root and project sub-path GitHub Pages URLs.

---

## How the Pomodoro Timer Works

1. When you press **Start**, FocusFlow records `sessionId`, `sessionStartTime`, `durationMs`, and computes `targetEndTime = Date.now() + remainingMs`.
2. While running, `tickTimer()` computes `remainingMs = targetEndTime - Date.now()` on every `requestAnimationFrame` (smooth SVG ring) and on a `250ms` fallback interval.
3. If your browser throttles a background tab or you switch tabs and return, the `visibilitychange` listener immediately recalculates the exact remaining time—eliminating countdown drift.
4. When a session reaches `00:00`:
   - An `isCompletingSession` lock and a unique `sessionId` check guarantee the session is **never logged twice**.
   - Active identifiers (`targetEndTime`, `sessionId`, `sessionStartTime`) are cleared before updating history and UI.
   - Completed focus sessions increment the cycle counter (`focusCycleCount`) and the linked task’s Pomodoro count.
   - After `longBreakInterval` focus rounds, FocusFlow transitions to a **Long Break**; otherwise it transitions to a **Short Break**.
5. If you refresh the page mid-session, FocusFlow resumes from the stored `targetEndTime`. If the timer expired while the page was closed, it logs that session once, displays a welcome-back toast, and stages the next interval cleanly without silently burning extra cycles.
6. **Skip** moves to the next mode without logging a completed session, preserving accurate statistics.

---

## LocalStorage Persistence

All state is saved under a single key: **`focusflow_state_v1`**.

| Slice | Contents |
| --- | --- |
| `settings` | Durations, long break interval, daily goal, auto-start flags, sound/UI ticks, volume, notification preference. |
| `timer` | Mode, status (`idle`/`running`/`paused`), `durationMs`, `remainingMs`, `targetEndTime`, `sessionId`, `sessionStartTime`, `focusCycleCount`, `activeTaskId`. |
| `tasks` | Array of `{ id, title, priority, completed, estimatedPomodoros, completedPomodoros, createdAt }`. |
| `sessions` | Array of `{ id, mode, durationMinutes, startedAt, completedAt, dateKey, taskId, taskTitle }`. |
| `ui` | Active view, task filter, history filter, and current quote index. |

On startup, `sanitizeState()` parses JSON inside a `try/catch`, validates every field, clamps numbers to safe ranges, strips malformed entries, deduplicates IDs, and falls back to clean defaults if storage is corrupted.

---

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Space` | Start, pause, or resume the timer |
| `R` | Reset the current session |
| `S` | Skip to the next session mode |
| `?` | Toggle the keyboard shortcuts modal |
| `Esc` | Close the active modal |

*Shortcuts are automatically suspended while typing inside input fields or while a modal dialog is open (except `Esc` and `?`).*

---

## Configuration & Customization

- **Via the UI (`Settings` view):** Adjust Focus (`1–120m`), Short Break (`1–60m`), Long Break (`1–60m`), Long Break Interval (`2–10` rounds), Daily Focus Goal (`1–24` sessions), auto-start preferences, sound volume, and desktop notifications.
- **Via Design Tokens (`style.css`):** All palette colors, radii, fonts, and mode accents live inside `:root` and `body[data-mode="..."]`. Swap `--accent-violet` or `--accent-blue` to re-theme the entire app consistently.
- **Via Constants (`script.js`):** Edit `QUOTES` to add custom motivational prompts or `DEFAULT_SETTINGS` to change initial factory values.

---

## Future Improvements

- Optional JSON export and import for backing up or transferring local history.
- Inline editing for existing task titles, priorities, and Pomodoro estimates.
- Ambient background soundscapes (rain, café, white noise) synthesized via Web Audio noise buffers.
- Optional light theme toggle alongside the default dark palette.
- Monthly calendar heatmap view for long-term streak visualization.

---

## Contributing

Contributions, bug reports, and UI polish suggestions are welcome:

1. Fork this repository.
2. Create a feature branch: `git checkout -b feat/your-feature`.
3. Keep the project zero-dependency (pure HTML, CSS, and Vanilla JS).
4. Test timer accuracy, task linking, LocalStorage persistence, mobile layout, and keyboard shortcuts.
5. Open a pull request describing what changed and why.