(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(pointer: fine)').matches;
  const make = (tag, id) => { const e = document.createElement(tag); e.id = id; return document.body.appendChild(e); };
  const bg = make('canvas', 'cosmos'), fx = make('canvas', 'fx');
  document.body.prepend(bg);
  const ctx = fx.getContext('2d');
  const wrap = $('timer-ring-wrap');
  const mouse = { x: innerWidth / 2, y: innerHeight / 2 };
  let running = false, energy = 0, flow = 0, last = 0, sparks = [], comets = [];

  /* ---------- Stopwatch ---------- */
  const ticks = Array.from({ length: 40 }, (_, i) =>
    `<path d="M160 96v17" transform="rotate(${i * 9} 160 190)"/>`).join('');
  wrap.insertAdjacentHTML('afterbegin', `
  <svg class="watch" viewBox="0 0 320 350">
    <g class="w-orbit"><circle cx="160" cy="190" r="152" fill="none" stroke="#4da3ff" stroke-opacity=".25" stroke-dasharray="2 10"/><circle cx="312" cy="190" r="5" fill="#fff"/><circle cx="8" cy="190" r="2.5" fill="#7cc4ff"/></g>
    <g class="w-all">
      <g transform="rotate(42 160 190)"><g class="w-side" role="button" tabindex="0" aria-label="Reset timer"><rect x="147" y="38" width="26" height="24" rx="6" fill="#ffd400"/><rect x="153" y="55" width="14" height="14" fill="#f5a300"/></g></g>
      <g class="w-crown" role="button" tabindex="0" aria-label="Start or pause timer"><rect x="132" y="16" width="56" height="28" rx="9" fill="#ffd400"/><path d="M160 16h19q9 0 9 9v10q0 9-9 9h-19z" fill="#f5a300"/><path d="M147 20v20M160 20v20M173 20v20" stroke="#c97f00" stroke-width="3"/></g>
      <rect x="144" y="44" width="32" height="20" fill="#f5a300"/>
      <circle cx="160" cy="190" r="133" fill="#ffd400"/><path d="M160 57a133 133 0 0 1 0 266z" fill="#ffa800"/>
      <g class="w-face" role="button" aria-label="Start or pause timer">
        <circle cx="160" cy="190" r="109" fill="#fff"/><path d="M160 81a109 109 0 0 1 0 218z" fill="#dfe3ea"/>
        <g stroke="#858b98" stroke-width="5">${ticks}</g>
        <circle class="w-arc" cx="160" cy="190" r="86" fill="none" stroke="#c9303a" stroke-width="18" stroke-linecap="round" pathLength="100" stroke-dasharray="0 100" transform="rotate(-90 160 190)" opacity="0"/>
        <g class="w-hand"><path d="M152 192L157 116q3-7 6 0l5 76z" fill="#ffc400"/></g>
        <circle cx="160" cy="190" r="15" fill="#ffc400"/><circle cx="160" cy="190" r="5" fill="#fff"/>
      </g>
    </g>
  </svg>`);
  const watch = wrap.querySelector('.watch'), q = (s) => watch.querySelector(s);
  const arc = q('.w-arc'), hand = q('.w-hand'), ring = $('timer-progress-ring');

  function sync() {
    const total = parseFloat(ring.style.strokeDasharray) || 1;
    const left = parseFloat(ring.style.strokeDashoffset);
    const p = Math.min(1, Math.max(0, 1 - (Number.isNaN(left) ? total : left) / total));
    arc.setAttribute('stroke-dasharray', `${p * 100} 100`);
    arc.setAttribute('opacity', p > 0.001 ? 1 : 0);
    hand.setAttribute('transform', `rotate(${p * 360} 160 190)`);
  }
  new MutationObserver(sync).observe(ring, { attributes: true });
  sync();

  function boom(x, y, n = 70, power = 9) {
    if (calm) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, v = 2 + Math.random() * power;
      sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1 });
    }
  }
  function press(sel) {
    const b = q(sel);
    b.classList.add('down');
    setTimeout(() => b.classList.remove('down'), 140);
  }
  // Watch parts drive the existing buttons, so timer logic stays in script.js
  [['.w-crown', 'btn-toggle'], ['.w-face', 'btn-toggle'], ['.w-side', 'btn-reset']].forEach(([sel, id]) => {
    const el = q(sel);
    el.addEventListener('click', () => { if (id === 'btn-toggle') press('.w-crown'); $(id).click(); });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.code !== 'Space') return;
      e.preventDefault(); e.stopPropagation(); el.dispatchEvent(new MouseEvent('click'));
    });
  });
  $('btn-reset').addEventListener('click', () => press('.w-side'));
  new MutationObserver(() => {
    const now = wrap.classList.contains('is-running');
    if (now !== running) { running = now; press('.w-crown'); }
  }).observe(wrap, { attributes: true, attributeFilter: ['class'] });
  running = wrap.classList.contains('is-running');
  const party = $('celebration-overlay');
  new MutationObserver(() => {
    if (party.classList.length < 2) return;
    [0, 250, 550].forEach((d) => setTimeout(() => boom(Math.random() * innerWidth, Math.random() * innerHeight * 0.7, 60, 7), d));
  }).observe(party, { attributes: true, attributeFilter: ['class'] });

  /* ---------- Procedural galaxy (WebGL) ---------- */
  const gl = bg.getContext('webgl', { antialias: false });
  let u = null;
  if (gl) {
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, `
precision mediump float;
uniform vec2 res,mouse;uniform float t,energy;uniform vec3 tint;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return v;}
void main(){
 vec2 uv=(gl_FragCoord.xy-.5*res)/res.y;
 vec2 m=uv-mouse;uv-=m*.05*exp(-dot(m,m)*14.);
 vec2 q=vec2(fbm(uv*1.6+t*.04),fbm(uv*1.6-t*.03+4.));
 float f=fbm(uv*2.+q*2.2);
 float band=exp(-pow((uv.y-.18*sin(uv.x*2.+t*.15)-(q.x-.5)*.7)*3.2,2.));
 vec3 c=tint*pow(f,3.)*band*2.4;
 c+=vec3(.4,.75,1.)*pow(max(0.,1.-abs(f-.52)*9.),3.)*band*.5;
 for(int i=0;i<3;i++){
  float k=float(i);vec2 p=uv*(18.+k*17.)+mouse*(k+1.)*.6;
  p.y+=t*(.12+k*.09);vec2 id=floor(p),g=fract(p)-.5;float r=h(id+k*7.);
  g-=(vec2(h(id+1.7),h(id+9.2))-.5)*.7;
  c+=step(.86,r)*smoothstep(.09,0.,length(g))*(.45+.55*sin(t*3.+r*90.))*mix(vec3(.6,.8,1.),vec3(1),r);
 }
 c*=1.+energy*.18*sin(t*.6);
 gl_FragColor=vec4(c,1.);
}`));
    gl.linkProgram(pr);
    if (gl.getProgramParameter(pr, gl.LINK_STATUS)) {
      gl.useProgram(pr);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      u = Object.fromEntries(['res', 'mouse', 't', 'energy', 'tint'].map((k) => [k, gl.getUniformLocation(pr, k)]));
    }
  }
  const tints = { focus: [0.08, 0.36, 1], shortBreak: [0, 0.75, 0.7], longBreak: [0.42, 0.24, 1] };
  const norm = (x, y) => [(x - innerWidth / 2) / innerHeight, (innerHeight / 2 - y) / innerHeight];
  function resize() {
    bg.width = innerWidth * 0.8; bg.height = innerHeight * 0.8;
    fx.width = innerWidth; fx.height = innerHeight;
    if (gl) gl.viewport(0, 0, bg.width, bg.height);
    if (calm) requestAnimationFrame(frame);
  }

  /* ---------- Frame loop ---------- */
  const dot = make('div', 'dot');
  function frame(ms) {
    const t = ms / 1000, dt = Math.min(0.05, t - last); last = t;
    energy += ((running ? 1 : 0) - energy) * 0.03;
    flow += dt;
    if (u) {
      gl.uniform2f(u.res, bg.width, bg.height);
      gl.uniform2f(u.mouse, ...norm(mouse.x, mouse.y));
      gl.uniform1f(u.t, flow % 600);
      gl.uniform1f(u.energy, energy);
      gl.uniform3fv(u.tint, tints[document.body.dataset.mode] || tints.focus);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    ctx.clearRect(0, 0, fx.width, fx.height);
    if (calm) return;
    if (Math.random() < 0.003) comets.push({ x: Math.random() * fx.width * 1.3, y: -20, vx: -9, vy: 5, life: 1 });
    ctx.lineCap = 'round';
    [[sparks, 3, 0.022, '190,225,255'], [comets, 12, 0.012, '120,190,255']].forEach(([list, tail, fade, rgb]) => {
      list.forEach((s) => {
        s.x += s.vx; s.y += s.vy; s.life -= fade;
        if (list === sparks) { s.vx *= 0.96; s.vy *= 0.96; }
        ctx.strokeStyle = `rgba(${rgb},${Math.max(0, s.life)})`; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * tail, s.y - s.vy * tail); ctx.stroke();
      });
    });
    sparks = sparks.filter((s) => s.life > 0); comets = comets.filter((s) => s.life > 0);
    requestAnimationFrame(frame);
  }
  addEventListener('resize', resize);
  resize();
  if (!calm) requestAnimationFrame(frame);

  /* ---------- Cursor, spotlight, tilt, magnetism ---------- */
  if (fine) document.documentElement.classList.add('dot');
  let pulled = null;
  addEventListener('pointermove', (e) => {
    mouse.x = e.clientX; mouse.y = e.clientY;
    if (!fine) return;
    dot.style.opacity = 1;
    dot.style.transform = `translate(${e.clientX}px,${e.clientY}px)`;
    const el = e.target;
    const card = el.closest('.card');
    if (card) {
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - r.left}px`);
      card.style.setProperty('--my', `${e.clientY - r.top}px`);
    }
    if (calm) return;
    const mag = el.closest('.ctrl-btn,.nav-item,.icon-btn');
    if (pulled && pulled !== mag) pulled.style.translate = '';
    pulled = mag;
    if (mag) {
      const r = mag.getBoundingClientRect();
      mag.style.translate = `${(e.clientX - r.left - r.width / 2) * 0.22}px ${(e.clientY - r.top - r.height / 2) * 0.3}px`;
    }
    document.querySelectorAll('.kpi-card').forEach((c) => {
      const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      c.style.transform = c === card ? `perspective(600px) rotateX(${-y * 14}deg) rotateY(${x * 14}deg)` : '';
    });
  });
  addEventListener('pointerdown', (e) => {
    if (!e.target.closest('button,input,select,label,[role=button]')) boom(e.clientX, e.clientY, 10, 3);
  });
  document.documentElement.addEventListener('pointerleave', () => { dot.style.opacity = 0; });
})();
