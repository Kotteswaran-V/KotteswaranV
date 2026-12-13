(() => {
  'use strict';

  /* =========================================================
     Utilities
     ========================================================= */
  const PF = window.PF;
  const root = document.documentElement;
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const routeIds = PF.routes.map((r) => r.id);
  const projByKey = Object.fromEntries(PF.projects.map((p) => [p.key, p]));

  $('#year').textContent = new Date().getFullYear();

  const toastEl = $('#toast');
  let toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
  }

  async function copyEmail() {
    try { await navigator.clipboard.writeText(PF.email); toast('✓ Email copied to clipboard'); }
    catch { location.href = 'mailto:' + PF.email; }
  }

  /* Text scramble ("decoding") effect */
  const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<>/{}[]#$%&*+=';
  function scramble(el, text, duration = 750) {
    if (text == null) { if (!el.dataset.text) el.dataset.text = el.textContent; text = el.dataset.text; }
    if (reduceMotion) { el.textContent = text; return; }
    const token = (el._scr = (el._scr || 0) + 1);
    const t0 = performance.now();
    (function frame(now) {
      if (token !== el._scr) return;
      const p = Math.max(0, Math.min(1, (now - t0) / duration));
      let out = '';
      for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === ' ' || p >= (i + 1) / text.length) out += c;
        else if (p > i / text.length - 0.3) out += GLYPHS[(Math.random() * GLYPHS.length) | 0];
        else out += ' ';
      }
      el.textContent = out;
      if (p < 1) requestAnimationFrame(frame); else el.textContent = text;
    })(t0);
  }

  /* =========================================================
     Static renders (nav, dots, marquee, explore, next links…)
     ========================================================= */
  const navLinks = $('#navLinks');
  PF.routes.filter((r) => r.id !== 'home').forEach((r) => {
    const a = document.createElement('a');
    a.href = '#/' + r.id; a.dataset.route = r.id; a.textContent = r.label;
    navLinks.appendChild(a);
  });
  $('#dots').innerHTML = PF.routes.map((r, i) =>
    `<a href="#/${r.id}" data-route="${r.id}" aria-label="${r.label}"><span>0${i} ${r.label}</span></a>`).join('');

  const marqueeWords = ['LangGraph', 'LangChain', 'RAG', 'Multi-Agent Systems', 'MCP', 'Deepgram', 'ElevenLabs', 'Twilio', 'FastAPI', 'React', 'PyTorch', 'HIPAA', 'EHR', 'Speech-to-Text'];
  const mHtml = marqueeWords.map((w) => `<span>${w}</span><i>✦</i>`).join('');
  $('#marquee').innerHTML = mHtml + mHtml;

  $('#explore').innerHTML = PF.routes.filter((r) => r.id !== 'home').map((r, i) => `
    <a class="ex card spot reveal" data-anim="flip" href="#/${r.id}">
      <div class="ex-top"><span class="ex-ic">${r.icon}</span><span class="ex-n mono">0${i + 1}</span></div>
      <h3>${r.label}</h3><p>${r.desc}</p><span class="go">↗</span>
    </a>`).join('');

  // "Next page" block at the end of each page
  $$('.page').forEach((page) => {
    const i = routeIds.indexOf(page.dataset.page);
    const next = PF.routes[(i + 1) % PF.routes.length];
    const a = document.createElement('a');
    a.className = 'next-page reveal';
    a.href = '#/' + next.id;
    a.innerHTML = `<div><span class="muted mono small">${next.id === 'home' ? 'back to start ›' : 'next route ›'}</span><strong>${next.label}</strong><span class="muted small">${next.desc}</span></div><span class="arrow">→</span>`;
    page.appendChild(a);
  });

  // Stagger delays
  $$('[data-stagger]').forEach((wrap) => {
    [...wrap.children].forEach((c, i) => c.style.setProperty('--d', i * 90 + 'ms'));
  });

  /* =========================================================
     Theme
     ========================================================= */
  function setTheme(t) {
    root.setAttribute('data-theme', t);
    localStorage.setItem('theme', t);
    readCanvasColors();
  }
  function toggleTheme(e) {
    const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    if (!document.startViewTransition || reduceMotion) return setTheme(next);
    const b = $('#themeToggle').getBoundingClientRect();
    const x = (e && e.clientX) || b.left + b.width / 2;
    const y = (e && e.clientY) || b.top + b.height / 2;
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.classList.add('theme-switching');
    const vt = document.startViewTransition(() => setTheme(next));
    vt.ready.then(() => root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
      { duration: 750, easing: 'cubic-bezier(.22,1,.36,1)', pseudoElement: '::view-transition-new(root)' }
    ));
    vt.finished.finally(() => root.classList.remove('theme-switching'));
  }
  $('#themeToggle').addEventListener('click', toggleTheme);

  /* =========================================================
     Neural canvas: one particle field that morphs per page
     ========================================================= */
  const canvas = $('#neural');
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, parts = [], mode = 'network', T = 0;
  const colors = {};
  const mouse = { x: -9999, y: -9999 };

  function readCanvasColors() {
    const cs = getComputedStyle(root);
    colors.node = cs.getPropertyValue('--node-rgb').trim();
    colors.line = cs.getPropertyValue('--line-rgb').trim();
  }
  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.max(50, Math.min(120, (W * H) / 13000)));
    while (parts.length < n) parts.push({ x: Math.random() * W, y: Math.random() * H, vx: 0, vy: 0, r: Math.random() * 1.8 + 0.8, s: Math.random() });
    parts.length = n;
    parts.forEach(randomVel);
  }
  function randomVel(p) { p.vx = (Math.random() - 0.5) * 0.4; p.vy = (Math.random() - 0.5) * 0.4; }
  function setMode(m) {
    if (m === mode) return;
    mode = m;
    if (m === 'network') parts.forEach(randomVel);
    if (reduceMotion) { for (let k = 0; k < 120; k++) step(); draw(); }
  }

  function target(p, i, n) {
    const t = T, m = Math.min(W, H);
    switch (mode) {
      case 'helix': {
        const x = (i / n) * W * 1.1 - W * 0.05;
        const y = H / 2 + Math.sin(x * 0.011 + t * 0.9 + (i % 2) * Math.PI) * Math.min(170, H * 0.24);
        return [x, y];
      }
      case 'orbit': {
        const ring = i % 4, dir = ring % 2 ? -1 : 1;
        const R = m * (0.14 + ring * 0.09);
        const a = p.s * Math.PI * 2 + t * (0.3 - ring * 0.05) * dir;
        return [W / 2 + Math.cos(a) * R * 1.35, H / 2 + Math.sin(a) * R];
      }
      case 'wave': {
        const lane = i % 3, per = Math.ceil(n / 3);
        const x = (Math.floor(i / 3) / (per - 1)) * W;
        const amp = (40 + lane * 30) * (0.6 + 0.4 * Math.sin(t * 0.8 + lane));
        return [x, H * 0.55 + Math.sin(x * 0.009 + t * 2.2 + lane * 1.4) * amp];
      }
      case 'grid': {
        const cols = Math.ceil(Math.sqrt((n * W) / H)), rows = Math.ceil(n / cols);
        const cx = ((i % cols) + 0.5) * (W / cols), cy = (Math.floor(i / cols) + 0.5) * (H / rows);
        return [cx + Math.sin(t + i) * 3, cy + Math.cos(t * 1.3 + i) * 3];
      }
      case 'rings': {
        const ring = i % 3;
        const a = (i / n) * Math.PI * 6 + t * 0.25 * (ring % 2 ? -1 : 1);
        const R = m * 0.13 * (ring + 1) * (1 + 0.07 * Math.sin(t * 2 - ring));
        return [W / 2 + Math.cos(a) * R * 1.2, H / 2 + Math.sin(a) * R];
      }
    }
    return [p.x, p.y];
  }
  function linkDist() {
    switch (mode) {
      case 'helix': return 95;
      case 'orbit': return 85;
      case 'stream': return 90;
      case 'wave': return 70;
      case 'grid': { const cols = Math.ceil(Math.sqrt((parts.length * W) / H)); return (W / cols) * 1.05; }
      case 'rings': return 75;
      default: return 130;
    }
  }
  function step() {
    T += 1 / 60;
    const n = parts.length;
    parts.forEach((p, i) => {
      if (mode === 'network') {
        p.x += p.vx; p.y += p.vy;
        if (p.x < 0 || p.x > W) p.vx *= -1;
        if (p.y < 0 || p.y > H) p.vy *= -1;
      } else if (mode === 'stream') {
        p.x += 0.6 + p.s * 2;
        p.y += Math.sin(T * 1.5 + p.s * 10) * 0.4;
        if (p.x > W + 10) { p.x = -10; p.y = Math.random() * H; }
      } else {
        const [tx, ty] = target(p, i, n);
        p.x += (tx - p.x) * 0.045; p.y += (ty - p.y) * 0.045;
      }
      const dx = p.x - mouse.x, dy = p.y - mouse.y, d = Math.hypot(dx, dy);
      if (d < 140 && d > 0) { const f = (140 - d) / 140; p.x += (dx / d) * f * 3; p.y += (dy / d) * f * 3; }
    });
  }
  function draw() {
    ctx.clearRect(0, 0, W, H);
    const L = linkDist();
    ctx.lineWidth = 1;
    for (let i = 0; i < parts.length; i++) {
      const a = parts[i];
      for (let j = i + 1; j < parts.length; j++) {
        const b = parts[j], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < L) {
          ctx.strokeStyle = `rgba(${colors.line},${(1 - d / L) * 0.3})`;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      }
      if (mode === 'network') {
        const md = Math.hypot(a.x - mouse.x, a.y - mouse.y);
        if (md < 220) {
          ctx.strokeStyle = `rgba(${colors.node},${(1 - md / 220) * 0.55})`;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(mouse.x, mouse.y); ctx.stroke();
        }
      }
      if (mode === 'stream') {
        ctx.strokeStyle = `rgba(${colors.node},0.35)`;
        ctx.beginPath(); ctx.moveTo(a.x - 14 - a.s * 20, a.y); ctx.lineTo(a.x, a.y); ctx.stroke();
      }
      ctx.fillStyle = `rgba(${colors.node},0.85)`;
      ctx.beginPath(); ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2); ctx.fill();
    }
  }
  function loop() { step(); draw(); requestAnimationFrame(loop); }
  readCanvasColors();
  resizeCanvas();
  if (reduceMotion) draw(); else requestAnimationFrame(loop);
  addEventListener('resize', () => { resizeCanvas(); if (reduceMotion) draw(); moveNavInd(); });
  addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
  document.addEventListener('pointerleave', () => { mouse.x = mouse.y = -9999; });

  /* =========================================================
     Pointer FX: cursor ring, glow, magnetic, spotlight, tilt
     ========================================================= */
  const cursor = $('#cursor'), glow = $('#cursorGlow');
  let magEl = null, tiltEl = null;
  if (finePointer) {
    let cx = -100, cy = -100, gx = -600, gy = -600, tx = -100, ty = -100;
    addEventListener('pointermove', (e) => { tx = e.clientX; ty = e.clientY; cursor.classList.add('on'); });
    addEventListener('pointerdown', () => cursor.classList.add('down'));
    addEventListener('pointerup', () => cursor.classList.remove('down'));
    document.addEventListener('pointerleave', () => cursor.classList.remove('on'));
    (function follow() {
      cx += (tx - cx) * 0.25; cy += (ty - cy) * 0.25;
      gx += (tx - gx) * 0.08; gy += (ty - gy) * 0.08;
      cursor.style.transform = `translate(${cx}px, ${cy}px)`;
      glow.style.left = gx + 'px'; glow.style.top = gy + 'px';
      requestAnimationFrame(follow);
    })();

    document.addEventListener('pointermove', (e) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t) return;
      cursor.classList.toggle('hover', !!t.closest('a, button, input, textarea, label, .agent, .sg-skill, .sg-hub, .j-step'));

      const spot = t.closest('.spot, .project');
      if (spot) {
        const r = spot.getBoundingClientRect();
        spot.style.setProperty('--mx', e.clientX - r.left + 'px');
        spot.style.setProperty('--my', e.clientY - r.top + 'px');
      }
      if (reduceMotion) return;

      const m = t.closest('.magnetic');
      if (magEl && magEl !== m) magEl.style.transform = '';
      magEl = m;
      if (m) {
        const r = m.getBoundingClientRect();
        m.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * 0.22}px, ${(e.clientY - r.top - r.height / 2) * 0.3}px)`;
      }

      const tl = t.closest('.project');
      if (tiltEl && tiltEl !== tl) tiltEl.style.transform = '';
      tiltEl = tl;
      if (tl) {
        const r = tl.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
        tl.style.transform = `perspective(900px) rotateX(${(0.5 - py) * 9}deg) rotateY(${(px - 0.5) * 9}deg) translateY(-4px)`;
      }
    });
  }

  /* =========================================================
     Scroll progress + nav
     ========================================================= */
  const progress = $('#progress'), nav = $('#nav');
  addEventListener('scroll', () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    progress.style.transform = `scaleX(${max > 0 ? scrollY / max : 0})`;
    nav.classList.toggle('scrolled', scrollY > 30);
  }, { passive: true });

  const navInd = $('#navInd');
  function moveNavInd() {
    const a = $('.nav-links a.active');
    navInd.style.opacity = a ? '1' : '0';
    if (!a) return;
    navInd.style.left = a.offsetLeft + 'px';
    navInd.style.width = a.offsetWidth + 'px';
  }
  if (document.fonts) document.fonts.ready.then(moveNavInd);

  const menuBtn = $('#menuBtn');
  menuBtn.addEventListener('click', () => { menuBtn.classList.toggle('open'); navLinks.classList.toggle('open'); });

  /* =========================================================
     Reveal + counters + scramble
     ========================================================= */
  const revealObs = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      const el = e.target;
      el.classList.add('visible');
      // once revealed, drop the stagger delay so hover effects respond instantly
      clearTimeout(el._doneT);
      el._doneT = setTimeout(() => el.classList.add('done'), 1000 + (parseFloat(getComputedStyle(el).getPropertyValue('--d')) || 0));
      $$('[data-count]', el).forEach(countUp);
      $$('[data-scramble]', el).forEach((s) => scramble(s));
      revealObs.unobserve(el);
    });
  }, { threshold: 0.12 });

  function countUp(el) {
    const target = parseFloat(el.dataset.count), dec = +(el.dataset.decimals || 0);
    if (reduceMotion) { el.textContent = target.toFixed(dec); return; }
    const t0 = performance.now(), dur = 1500;
    (function f(now) {
      const p = Math.max(0, Math.min(1, (now - t0) / dur));
      el.textContent = (target * (1 - Math.pow(1 - p, 4))).toFixed(dec);
      if (p < 1) requestAnimationFrame(f);
    })(t0);
  }
  function armReveals(page) {
    $$('.reveal', page).forEach((el) => {
      clearTimeout(el._doneT);
      el.classList.remove('visible', 'done');
      $$('[data-count]', el).forEach((c) => (c.textContent = '0'));
      revealObs.observe(el);
    });
  }

  /* =========================================================
     Router with transition
     ========================================================= */
  const fx = $('#routeFx'), rfCols = $('#rfCols'), rfPath = $('#rfPath');
  const COLS = 8;
  rfCols.innerHTML = Array.from({ length: COLS }, (_, i) => `<span style="--i:${i}"></span>`).join('');
  let current = null, busy = false, pending = null;
  const pageEnter = {}, pageLeave = {};

  const parseRoute = () => {
    const h = location.hash.replace(/^#\/?/, '');
    return routeIds.includes(h) ? h : 'home';
  };
  const navigate = (id) => { if (location.hash !== '#/' + id) location.hash = '#/' + id; else go(id); };

  function showPage(id) {
    if (current && pageLeave[current]) pageLeave[current]();
    $$('.page').forEach((p) => p.classList.toggle('active', p.dataset.page === id));
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.body.dataset.route = id;
    const r = PF.routes.find((x) => x.id === id);
    document.title = id === 'home' ? 'Kotteswaran V — AI Engineer' : `${r.label} · Kotteswaran V`;
    $$('.nav-links a').forEach((a) => a.classList.toggle('active', a.dataset.route === id));
    $$('.dots a').forEach((a) => a.classList.toggle('active', a.dataset.route === id));
    moveNavInd();
    menuBtn.classList.remove('open'); navLinks.classList.remove('open');
    setMode(r.mode);
    current = id;
    const page = $(`.page[data-page="${id}"]`);
    armReveals(page);
    if (pageEnter[id]) pageEnter[id](page);
  }

  async function go(id) {
    if (id === current) return;
    if (busy) { pending = id; return; }
    if (!current || reduceMotion) { showPage(id); return; }
    busy = true;
    fx.classList.remove('reveal');
    fx.classList.add('active');
    void fx.offsetWidth;
    fx.classList.add('cover');
    scramble(rfPath, '/' + id, 600);
    await sleep(500 + COLS * 45);
    showPage(id);
    await sleep(280);
    fx.classList.remove('cover');
    fx.classList.add('reveal');
    await sleep(500 + COLS * 45);
    fx.classList.remove('active', 'reveal');
    busy = false;
    if (pending && pending !== current) { const p = pending; pending = null; go(p); }
    pending = null;
  }
  addEventListener('hashchange', () => go(parseRoute()));

  /* =========================================================
     HOME
     ========================================================= */
  const nameEl = $('#heroName');
  (function splitName() {
    const text = nameEl.textContent.trim();
    nameEl.setAttribute('aria-label', text);
    nameEl.innerHTML = [...text].map((c, i) => c === ' ' ? '<span class="sp"></span>'
      : `<span class="ch" aria-hidden="true" style="transition-delay:${i * 45}ms">${c}</span>`).join('');
  })();
  pageEnter.home = () => {
    nameEl.classList.remove('in');
    void nameEl.offsetWidth;
    requestAnimationFrame(() => nameEl.classList.add('in'));
  };

  (async function typeLoop() {
    const el = $('#typed');
    if (reduceMotion) { el.textContent = PF.roles[0]; return; }
    for (let i = 0; ; i++) {
      const w = PF.roles[i % PF.roles.length];
      for (let k = 1; k <= w.length; k++) { el.textContent = w.slice(0, k); await sleep(55); }
      await sleep(1700);
      for (let k = w.length; k >= 0; k--) { el.textContent = w.slice(0, k); await sleep(26); }
      await sleep(250);
    }
  })();

  /* =========================================================
     ABOUT: typed JSON, principles, journey
     ========================================================= */
  const profile = {
    name: 'Kotteswaran V',
    role: 'AI Engineer',
    experience: '2+ years',
    current: 'ML and DS Engineer @ S10 Healthcare',
    agents_in_production: '~28',
    focus: ['Multi-agent voice assistants', 'Speech pipelines', 'HIPAA-compliant healthcare AI', 'EHR integration'],
    stack: ['Python', 'LangGraph', 'FastAPI', 'React', 'Node.js'],
    education: { degree: 'B.E. CSE', college: 'University College, Panruti', cgpa: 8.4 },
    certified: 'PCAP, Python Institute (2023)',
  };
  function jsonSegments(v, ind = 0) {
    const pad = '  '.repeat(ind), segs = [];
    const push = (cls, text) => segs.push([cls, text]);
    if (Array.isArray(v)) {
      push('p', '[\n');
      v.forEach((x, i) => { push('', pad + '  '); segs.push(...jsonSegments(x, ind + 1)); push('p', i < v.length - 1 ? ',\n' : '\n'); });
      push('p', pad + ']');
    } else if (v && typeof v === 'object') {
      push('p', '{\n');
      const keys = Object.keys(v);
      keys.forEach((k, i) => {
        push('', pad + '  '); push('k', `"${k}"`); push('p', ': ');
        segs.push(...jsonSegments(v[k], ind + 1));
        push('p', i < keys.length - 1 ? ',\n' : '\n');
      });
      push('p', pad + '}');
    } else if (typeof v === 'number') push('n', String(v));
    else push('s', `"${v}"`);
    return segs;
  }
  const jsonSegs = jsonSegments(profile);
  let jsonToken = 0;
  async function typeJson() {
    const out = $('#profileJson'), token = ++jsonToken;
    if (reduceMotion) { out.innerHTML = jsonSegs.map(([c, t]) => `<span class="${c}">${esc(t)}</span>`).join(''); return; }
    out.innerHTML = '';
    const cur = document.createElement('span'); cur.className = 'cur';
    await sleep(500);
    for (const [cls, text] of jsonSegs) {
      const span = document.createElement('span'); span.className = cls;
      out.appendChild(span); out.appendChild(cur);
      for (let i = 0; i < text.length; i += 3) {
        if (token !== jsonToken) return;
        span.textContent = text.slice(0, i + 3);
        await sleep(12);
      }
    }
  }

  $('#principles').innerHTML = PF.principles.map((p, i) => `
    <article class="pr card spot reveal" data-anim="flip" style="--d:${i * 100}ms">
      <div class="pr-ic" style="--d:${i * 300}ms">${p.i}</div><h3>${p.t}</h3><p>${p.d}</p>
    </article>`).join('');

  const jSteps = $('#jSteps'), jDetail = $('#jDetail'), jFill = $('#jFill');
  jSteps.innerHTML = PF.journey.map((j, i) => `
    <button class="j-step" data-i="${i}"><span class="j-dot">${String(i + 1).padStart(2, '0')}</span><b>${j.y}</b><span>${j.t}</span></button>`).join('');
  function setJourney(i) {
    $$('.j-step', jSteps).forEach((s, k) => { s.classList.toggle('active', k === i); s.classList.toggle('past', k < i); });
    jFill.style.width = (i / (PF.journey.length - 1)) * 100 + '%';
    const j = PF.journey[i];
    jDetail.innerHTML = `<span class="eyebrow mono">${j.y}</span><h4>${j.t}</h4><p>${j.d}</p>`;
    jDetail.classList.remove('swap'); void jDetail.offsetWidth; jDetail.classList.add('swap');
  }
  let journeyToken = 0;
  jSteps.addEventListener('click', (e) => {
    const b = e.target.closest('.j-step'); if (!b) return;
    journeyToken++; setJourney(+b.dataset.i);
  });
  async function autoJourney() {
    const token = ++journeyToken;
    setJourney(0);
    // wait until the journey is on screen, then walk through it
    await new Promise((res) => {
      const o = new IntersectionObserver(([en]) => { if (en.isIntersecting) { o.disconnect(); res(); } }, { threshold: 0.4 });
      o.observe($('#journey'));
    });
    for (let i = 1; i < PF.journey.length; i++) {
      await sleep(900);
      if (token !== journeyToken) return;
      setJourney(i);
    }
  }
  pageEnter.about = () => { typeJson(); autoJourney(); };
  pageLeave.about = () => { jsonToken++; journeyToken++; };

  /* =========================================================
     SKILLS: radial neural graph
     ========================================================= */
  const svg = $('#skillGraph');
  const catKeys = Object.keys(PF.skillCats);
  const catColor = (c) => `var(--c-${c})`;
  const C = 500, R_HUB = 150, R_SKILL = 285;
  const skillEls = [];
  (function buildGraph() {
    const slots = PF.skills.length + catKeys.length;
    const per = (Math.PI * 2) / slots;
    let slot = 0;
    const pos = {};
    const ordered = [];
    catKeys.forEach((c) => {
      slot += 0.5;
      const start = slot;
      PF.skills.filter((s) => s.c === c).forEach((s) => { pos[s.n] = -Math.PI / 2 + (slot + 0.5) * per; slot++; ordered.push(s); });
      pos['hub:' + c] = -Math.PI / 2 + ((start + slot) / 2) * per;
      slot += 0.5;
    });

    let html = `<defs><radialGradient id="coreGrad"><stop offset="0%" style="stop-color:var(--accent-2)"/><stop offset="100%" style="stop-color:var(--accent)"/></radialGradient></defs>`;
    let links = '', nodes = '', pulses = '';
    catKeys.forEach((c, ci) => {
      const a = pos['hub:' + c], hx = C + Math.cos(a) * R_HUB, hy = C + Math.sin(a) * R_HUB;
      links += `<path id="lc-${c}" class="sg-link core-link" data-c="${c}" pathLength="1" style="--cc:${catColor(c)};--d:${ci * 80}ms" d="M${C} ${C} L${hx.toFixed(1)} ${hy.toFixed(1)}"/>`;
      pulses += `<circle r="3.5" class="pulse"><animateMotion dur="${2 + ci * 0.35}s" repeatCount="indefinite"><mpath href="#lc-${c}"/></animateMotion></circle>`;
    });
    ordered.forEach((s, i) => {
      const a = pos[s.n], ha = pos['hub:' + s.c];
      const hx = C + Math.cos(ha) * R_HUB, hy = C + Math.sin(ha) * R_HUB;
      const sx = C + Math.cos(a) * R_SKILL, sy = C + Math.sin(a) * R_SKILL;
      const qx = C + Math.cos(a) * 215, qy = C + Math.sin(a) * 215;
      const deg = (a * 180) / Math.PI;
      const flip = Math.cos(a) < 0;
      const tx = C + Math.cos(a) * (R_SKILL + 14), ty = C + Math.sin(a) * (R_SKILL + 14);
      const d = 400 + i * 22;
      links += `<path id="ls-${i}" class="sg-link" data-i="${i}" pathLength="1" style="--cc:${catColor(s.c)};--d:${d}ms" d="M${hx.toFixed(1)} ${hy.toFixed(1)} Q${qx.toFixed(1)} ${qy.toFixed(1)} ${sx.toFixed(1)} ${sy.toFixed(1)}"/>`;
      nodes += `<g class="sg-node sg-skill" data-i="${i}" style="--cc:${catColor(s.c)};--d:${d}ms" tabindex="0">
        <circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="5"/>
        <text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" dominant-baseline="middle" text-anchor="${flip ? 'end' : 'start'}" transform="rotate(${(flip ? deg + 180 : deg).toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)})">${esc(s.n)}</text>
      </g>`;
      if (i % 5 === 0) pulses += `<circle r="2.5" class="pulse"><animateMotion dur="${2.4 + (i % 7) * 0.3}s" repeatCount="indefinite"><mpath href="#ls-${i}"/></animateMotion></circle>`;
      skillEls[i] = s;
    });
    catKeys.forEach((c, ci) => {
      const a = pos['hub:' + c], hx = C + Math.cos(a) * R_HUB, hy = C + Math.sin(a) * R_HUB;
      nodes += `<g class="sg-node sg-hub" data-c="${c}" style="--cc:${catColor(c)};--d:${150 + ci * 80}ms" tabindex="0">
        <circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="30"/>
        <text x="${hx.toFixed(1)}" y="${(hy + 52).toFixed(1)}" text-anchor="middle">${PF.skillCats[c].label}</text>
      </g>`;
    });
    nodes += `<g class="sg-node sg-core" style="--d:0ms"><circle class="c2" cx="${C}" cy="${C}" r="66"/><circle class="c1" cx="${C}" cy="${C}" r="52"/><text x="${C}" y="${C + 6}" text-anchor="middle">AI ENG</text></g>`;
    svg.innerHTML = html + `<g>${links}</g><g>${pulses}</g><g>${nodes}</g>`;
  })();

  const skillInfo = $('#skillInfo');
  const relLabel = (k) => k === 's10' ? `🏥 ${PF.experience.role} @ ${PF.experience.company}` : `${projByKey[k].icon} ${projByKey[k].title}`;
  function infoDefault() {
    const counts = catKeys.map((c) => `<button data-cat="${c}" style="--cc:${catColor(c)}">${PF.skillCats[c].label} · ${PF.skills.filter((s) => s.c === c).length}</button>`).join('');
    skillInfo.innerHTML = `<span class="si-cat" style="--cc:var(--accent)"><i></i>overview</span><h3>${PF.skills.length} skills</h3>
      <p>Hover a skill to see what it connects to, or pick a cluster.</p><h4>Clusters</h4><div class="rel">${counts}</div>`;
    swapInfo();
  }
  function infoSkill(s) {
    const rel = s.rel.length
      ? `<h4>Related work</h4><div class="rel">${s.rel.map((k) => `<button data-rel="${k}">${relLabel(k)}</button>`).join('')}</div>`
      : '';
    skillInfo.innerHTML = `<span class="si-cat" style="--cc:${catColor(s.c)}"><i></i>${PF.skillCats[s.c].label}</span><h3>${esc(s.n)}</h3><p>${PF.skillCats[s.c].note}</p>${rel}`;
    swapInfo();
  }
  function infoCat(c) {
    const list = PF.skills.filter((s) => s.c === c);
    skillInfo.innerHTML = `<span class="si-cat" style="--cc:${catColor(c)}"><i></i>cluster</span><h3>${PF.skillCats[c].label}</h3><p>${PF.skillCats[c].note}</p>
      <h4>${list.length} skills</h4><div class="chips">${list.map((s) => `<span class="chip" style="--cc:${catColor(c)}">${esc(s.n)}</span>`).join('')}</div>`;
    swapInfo();
  }
  function swapInfo() { skillInfo.classList.remove('swap'); void skillInfo.offsetWidth; skillInfo.classList.add('swap'); }
  function highlight(pred) {
    let any = false;
    $$('.sg-skill', svg).forEach((g) => { const on = pred(skillEls[+g.dataset.i]); g.classList.toggle('hl', on); any = any || on; });
    $$('.sg-link', svg).forEach((l) => {
      const on = l.dataset.i != null ? pred(skillEls[+l.dataset.i]) : PF.skills.some((s) => s.c === l.dataset.c && pred(s));
      l.classList.toggle('hl', on);
    });
    svg.classList.toggle('dim', any);
    return any;
  }
  let lockedCat = null;
  function clearHL() { if (lockedCat) { highlight((s) => s.c === lockedCat); return; } highlight(() => false); }

  svg.addEventListener('pointerover', (e) => {
    const sk = e.target.closest('.sg-skill'), hub = e.target.closest('.sg-hub');
    if (sk) { const s = skillEls[+sk.dataset.i]; highlight((x) => x === s); infoSkill(s); }
    else if (hub) { highlight((x) => x.c === hub.dataset.c); infoCat(hub.dataset.c); }
  });
  svg.addEventListener('pointerleave', () => { if (!$('#skillSearch').value) clearHL(); });
  svg.addEventListener('click', (e) => {
    const hub = e.target.closest('.sg-hub');
    if (hub) setCat(lockedCat === hub.dataset.c ? null : hub.dataset.c);
  });
  svg.addEventListener('focusin', (e) => {
    const sk = e.target.closest('.sg-skill');
    if (sk) { const s = skillEls[+sk.dataset.i]; highlight((x) => x === s); infoSkill(s); }
  });
  skillInfo.addEventListener('click', (e) => {
    const r = e.target.closest('[data-rel]'), c = e.target.closest('[data-cat]');
    if (r) { r.dataset.rel === 's10' ? navigate('experience') : openProjectFromAnywhere(r.dataset.rel); }
    if (c) setCat(c.dataset.cat);
  });

  const legend = $('#legend');
  legend.innerHTML = catKeys.map((c) => `<button class="lg" data-c="${c}" style="--cc:${catColor(c)}"><i></i>${PF.skillCats[c].label}</button>`).join('');
  legend.addEventListener('click', (e) => { const b = e.target.closest('.lg'); if (b) setCat(lockedCat === b.dataset.c ? null : b.dataset.c); });
  function setCat(c) {
    lockedCat = c;
    $$('.lg', legend).forEach((b) => b.classList.toggle('active', b.dataset.c === c));
    $('#skillSearch').value = '';
    $$('.chip', $('#skillList')).forEach((ch) => ch.classList.remove('match'));
    if (c) { highlight((s) => s.c === c); infoCat(c); } else { highlight(() => false); infoDefault(); }
  }

  const skillList = $('#skillList');
  skillList.innerHTML = catKeys.map((c) => `
    <div style="--cc:${catColor(c)}"><h3><i></i>${PF.skillCats[c].label}</h3>
    <div class="chips">${PF.skills.filter((s) => s.c === c).map((s, i) => `<span class="chip" data-n="${esc(s.n)}" style="animation-delay:${i * 35}ms">${esc(s.n)}</span>`).join('')}</div></div>`).join('');

  $('#skillSearch').addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    lockedCat = null; $$('.lg', legend).forEach((b) => b.classList.remove('active'));
    if (!q) { highlight(() => false); infoDefault(); $$('.chip', skillList).forEach((c) => c.classList.remove('match')); return; }
    const match = (s) => s.n.toLowerCase().includes(q) || PF.skillCats[s.c].label.toLowerCase().includes(q);
    highlight(match);
    $$('.chip', skillList).forEach((c) => c.classList.toggle('match', c.dataset.n.toLowerCase().includes(q)));
    const found = PF.skills.filter(match);
    if (found.length === 1) infoSkill(found[0]);
    else skillInfo.innerHTML = `<span class="si-cat" style="--cc:var(--accent)"><i></i>search</span><h3>${found.length} match${found.length === 1 ? '' : 'es'}</h3>
      <div class="chips">${found.map((s) => `<span class="chip" style="--cc:${catColor(s.c)}">${esc(s.n)}</span>`).join('') || '<p>Nothing on the graph for that. Try “voice” or “React”.</p>'}</div>`;
  });

  function setSkillView(v) {
    $$('#skillView button').forEach((b) => b.classList.toggle('active', b.dataset.v === v));
    $('#skillStage').hidden = v !== 'graph';
    skillList.hidden = v !== 'list';
    if (v === 'list') $$('.chip', skillList).forEach((c) => { c.style.animation = 'none'; void c.offsetWidth; c.style.animation = ''; });
  }
  $('#skillView').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setSkillView(b.dataset.v); });

  pageEnter.skills = () => {
    setSkillView(innerWidth < 700 ? 'list' : 'graph');
    setCat(null);
    svg.classList.remove('in');
    void svg.getBoundingClientRect();
    setTimeout(() => svg.classList.add('in'), 250);
  };

  /* =========================================================
     EXPERIENCE: role + agent fleet
     ========================================================= */
  const ex = PF.experience;
  $('#roleTitle').textContent = ex.role;
  $('#roleCompany').textContent = ex.company;
  $('#rolePeriod').textContent = ex.period;
  $('#roleList').innerHTML = ex.points.map((p, i) => `<li style="--d:${300 + i * 110}ms"><span>${p.i}</span><div>${p.t}</div></li>`).join('');

  const FLEET = 28;
  const fleetGrid = $('#fleetGrid'), fleetLog = $('#fleetLog'), fOnline = $('#fOnline'), fFall = $('#fFall');
  fleetGrid.innerHTML = Array.from({ length: FLEET }, (_, i) => `<button class="agent" data-i="${i}" aria-label="Agent ${i + 1}">A${String(i + 1).padStart(2, '0')}</button>`).join('');
  const agents = $$('.agent', fleetGrid);
  const failures = ['primary provider timeout', 'STT stream dropped', 'LLM rate limit hit', 'telephony webhook failed', 'TTS latency spike', 'EHR API returned 503'];
  const fallbacks = ['switched to backup provider', 'retried on secondary model', 'rerouted to backup service', 'restored stream from checkpoint'];
  let fleetToken = 0, fallCount = 0, chaosTimer = null;
  function flog(cls, text) {
    const d = document.createElement('div'); d.className = cls; d.textContent = text;
    fleetLog.appendChild(d);
    while (fleetLog.children.length > 40) fleetLog.firstChild.remove();
    fleetLog.scrollTop = fleetLog.scrollHeight;
  }
  const onlineCount = () => agents.filter((a) => a.classList.contains('on') && !a.classList.contains('fail')).length;
  async function bootFleet() {
    const token = ++fleetToken;
    agents.forEach((a) => a.className = 'agent');
    fleetLog.innerHTML = ''; fallCount = 0; fFall.textContent = '0'; fOnline.textContent = '0';
    await sleep(500);
    flog('', '› booting agent fleet…');
    for (const a of agents) {
      if (token !== fleetToken) return;
      a.classList.add('on');
      fOnline.textContent = onlineCount();
      await sleep(reduceMotion ? 0 : 45);
    }
    flog('ok', `✓ ${FLEET}/${FLEET} agents online · auto-fallback armed`);
  }
  async function failAgent(a) {
    if (!a.classList.contains('on') || a.classList.contains('fail') || a.classList.contains('fallback')) return;
    const token = fleetToken, id = a.textContent;
    a.classList.add('fail');
    fOnline.textContent = onlineCount();
    flog('bad', `✗ ${id} › ${failures[(Math.random() * failures.length) | 0]}`);
    await sleep(900);
    if (token !== fleetToken) return;
    a.classList.remove('fail'); a.classList.add('fallback');
    flog('warn', `↻ ${id} › ${fallbacks[(Math.random() * fallbacks.length) | 0]}`);
    await sleep(900);
    if (token !== fleetToken) return;
    a.classList.remove('fallback');
    fFall.textContent = ++fallCount;
    fOnline.textContent = onlineCount();
    flog('ok', `✓ ${id} › recovered, no manual intervention`);
  }
  fleetGrid.addEventListener('click', (e) => { const a = e.target.closest('.agent'); if (a) failAgent(a); });
  $('#chaos').addEventListener('change', (e) => {
    clearInterval(chaosTimer);
    if (e.target.checked) {
      flog('warn', '⚠ chaos mode on: random failures incoming');
      chaosTimer = setInterval(() => failAgent(agents[(Math.random() * FLEET) | 0]), 1300);
    } else flog('', '› chaos mode off');
  });
  pageEnter.experience = bootFleet;
  pageLeave.experience = () => { fleetToken++; clearInterval(chaosTimer); $('#chaos').checked = false; };

  /* =========================================================
     LAB: voice agent + clinical notes
     ========================================================= */
  function setLab(name) {
    $$('#labTabs button').forEach((b) => b.classList.toggle('active', b.dataset.lab === name));
    ['voice', 'notes'].forEach((k) => {
      const el = $('#lab-' + k);
      el.hidden = k !== name;
      if (k === name) { el.classList.remove('visible'); el.classList.add('reveal'); el.dataset.anim = 'scale'; requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('visible'))); }
    });
    voiceToken++; notesToken++;
    resetVoice(); resetNotes();
  }
  $('#labTabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setLab(b.dataset.lab); });

  // --- waveform bars
  const waveBar = $('#waveBar');
  waveBar.innerHTML = '<i></i>'.repeat(56);
  const bars = $$('i', waveBar);
  let speaking = false;
  setInterval(() => {
    if (current !== 'lab') return;
    bars.forEach((b, i) => {
      const h = speaking ? 6 + Math.abs(Math.sin(Date.now() / 140 + i * 0.5)) * 30 * Math.random() + Math.random() * 8 : 3 + Math.abs(Math.sin(Date.now() / 600 + i * 0.3)) * 4;
      b.style.height = h + 'px';
    });
  }, 90);

  // --- voice
  const scenarios = {
    book: [
      ['caller', [['caller', 'Caller: "Hi, I\'d like to book an appointment with Dr. Rao next week."']]],
      ['tel', [['sys', 'telephony › inbound call connected']]],
      ['stt', [['sys', 'stt › streaming transcript, partial results arriving']]],
      ['router', [['sys', 'router › intent = book_appointment → Booking agent']]],
      ['book', [['sys', 'booking › tool_call ehr.get_slots(provider="Dr. Rao")'], ['sys', 'booking › 2 open slots found']]],
      ['tts', [['ai', 'AI: "I have Tuesday at 10:30 AM or Thursday at 3 PM. Which works for you?"']]],
      ['caller', [['sys', '✓ reply streamed to caller']]],
    ],
    follow: [
      ['caller', [['sys', 'scheduler › outbound follow-up triggered']]],
      ['tel', [['sys', 'telephony › outbound call answered']]],
      ['stt', [['caller', 'Patient: "The medication is helping, but I still feel a bit dizzy."']]],
      ['router', [['sys', 'router › intent = post_visit_followup → Follow-up agent']]],
      ['follow', [['sys', 'follow-up › memory: loaded visit summary + prescriptions'], ['sys', 'follow-up › flagged "dizziness" for clinician review']]],
      ['tts', [['ai', 'AI: "Thanks for telling me. I\'ve let your doctor know, and the care team will call you today."']]],
      ['caller', [['sys', '✓ follow-up logged']]],
    ],
    enquiry: [
      ['caller', [['caller', 'Caller: "Do you accept my insurance, and are you open on Saturdays?"']]],
      ['tel', [['sys', 'telephony › inbound call connected']]],
      ['stt', [['sys', 'stt › transcript finalized']]],
      ['router', [['sys', 'router › intent = general_enquiry → Enquiry agent']]],
      ['enquiry', [['sys', 'enquiry › RAG retrieve: clinic policies, opening hours'], ['sys', 'enquiry › answer grounded in retrieved sources']]],
      ['tts', [['ai', 'AI: "Yes, we accept that plan. On Saturdays we\'re open from 9 AM to 1 PM."']]],
      ['caller', [['sys', '✓ enquiry resolved']]],
    ],
    human: [
      ['caller', [['caller', 'Caller: "I need to talk to someone about a billing dispute."']]],
      ['tel', [['sys', 'telephony › inbound call connected']]],
      ['stt', [['sys', 'stt › transcript finalized · caller sounds frustrated']]],
      ['router', [['sys', 'router › escalation rule matched → warm transfer']]],
      ['human', [['sys', 'softphone › call transferred to front desk'], ['sys', 'softphone › live transcript + context handed to human agent'], ['ai', 'Agent: "Hi, I can see your billing question. Let me help."']]],
    ],
  };
  const agentKeys = ['book', 'follow', 'enquiry', 'human'];
  let scenario = 'book', voiceToken = 0;
  const runCall = $('#runCall'), logEl = $('#log');
  function resetVoice() {
    $$('.fnode').forEach((n) => n.classList.remove('active', 'done', 'dim'));
    $$('.fcol').forEach((c) => c.classList.remove('lit'));
    speaking = false;
    runCall.disabled = false; runCall.textContent = '▶ Run call';
    logEl.innerHTML = '<div class="muted">// press “Run call” to start</div>';
  }
  $('#scenarios').addEventListener('click', (e) => {
    const b = e.target.closest('.chipbtn'); if (!b) return;
    $$('#scenarios .chipbtn').forEach((s) => s.classList.toggle('active', s === b));
    scenario = b.dataset.s; voiceToken++; resetVoice();
  });
  function addLog(el, who, text) {
    const d = document.createElement('div'); d.className = 'who-' + who; d.textContent = text;
    el.appendChild(d); el.scrollTop = el.scrollHeight;
  }
  async function runVoice() {
    const token = ++voiceToken, steps = scenarios[scenario];
    resetVoice(); logEl.innerHTML = '';
    runCall.disabled = true; runCall.textContent = '● Live…';
    agentKeys.filter((k) => k !== steps[4][0]).forEach((k) => $(`.fnode[data-n="${k}"]`).classList.add('dim'));
    let prev = null;
    for (const [key, lines] of steps) {
      if (token !== voiceToken) return;
      const node = $(`.fnode[data-n="${key}"]`);
      if (prev) {
        prev.classList.remove('active'); prev.classList.add('done');
        if (key !== 'caller') prev.closest('.fcol').classList.add('lit');
      }
      node.classList.remove('done'); node.classList.add('active');
      speaking = ['caller', 'stt', 'tts', 'human'].includes(key);
      for (const [who, text] of lines) {
        await sleep(reduceMotion ? 50 : 650);
        if (token !== voiceToken) return;
        addLog(logEl, who, text);
      }
      await sleep(reduceMotion ? 50 : 450);
      prev = node;
    }
    if (token !== voiceToken) return;
    speaking = false;
    runCall.disabled = false; runCall.textContent = '↻ Run again';
  }
  runCall.addEventListener('click', runVoice);

  // --- notes
  const notesSteps = projByKey.notes.pipeline;
  const notesPipe = $('#notesPipe'), transcript = $('#transcript'), noteEl = $('#note'), runNotesBtn = $('#runNotes');
  notesPipe.innerHTML = notesSteps.map((s, i) => `${i ? '<span class="arr">→</span>' : ''}<span class="ps" data-i="${i}">${s}</span>`).join('');
  const visit = [
    ['dr', 'Doctor', 'What brings you in today?'],
    ['pt', 'Patient', 'I\'ve had a sore throat and a mild fever for three days.'],
    ['dr', 'Doctor', 'Any cough or trouble swallowing?'],
    ['pt', 'Patient', 'A little cough, and swallowing hurts.'],
    ['dr', 'Doctor', 'Your throat looks red, no white patches. Temperature is 100.4.'],
  ];
  const soap = [
    ['Subjective', 'Sore throat and mild fever for 3 days. Mild cough, painful swallowing.'],
    ['Objective', 'Temp 100.4°F. Pharynx erythematous, no exudate.'],
    ['Assessment', 'Likely viral pharyngitis.'],
    ['Plan', 'Supportive care and fluids. Return if symptoms worsen.'],
  ];
  let notesToken = 0;
  function resetNotes() {
    $$('.ps', notesPipe).forEach((p) => p.classList.remove('active', 'done'));
    transcript.innerHTML = '<div class="muted">// press “Run visit” to start</div>';
    transcript.parentElement.classList.remove('recording');
    noteEl.innerHTML = '';
    runNotesBtn.disabled = false; runNotesBtn.textContent = '▶ Run visit';
  }
  function pipeStep(i) { $$('.ps', notesPipe).forEach((p, k) => { p.classList.toggle('active', k === i); p.classList.toggle('done', k < i); }); }
  async function runNotes() {
    const token = ++notesToken, alive = () => token === notesToken;
    const wait = (ms) => sleep(reduceMotion ? 20 : ms);
    resetNotes(); transcript.innerHTML = '';
    runNotesBtn.disabled = true; runNotesBtn.textContent = '● Recording…';
    pipeStep(0);
    addLog(transcript, 'sys', 'EHR › appointment loaded · sample patient · 10:30 AM');
    transcript.lastChild.className = 'muted mono tiny';
    await wait(900); if (!alive()) return;
    pipeStep(1); transcript.parentElement.classList.add('recording'); speaking = true;
    await wait(600); if (!alive()) return;
    pipeStep(2);
    for (const [cls, who, text] of visit) {
      const d = document.createElement('div');
      d.innerHTML = `<b class="${cls}">${who}</b><span></span>`;
      transcript.appendChild(d);
      const span = d.lastChild, words = text.split(' ');
      for (let w = 1; w <= words.length; w++) {
        if (!alive()) return;
        span.textContent = words.slice(0, w).join(' ');
        transcript.scrollTop = transcript.scrollHeight;
        await wait(70);
      }
      await wait(250);
    }
    transcript.parentElement.classList.remove('recording'); speaking = false;
    pipeStep(3); runNotesBtn.textContent = '✦ Generating…';
    noteEl.innerHTML = '<div class="muted mono tiny">model A › drafting note…</div>';
    await wait(800); if (!alive()) return;
    noteEl.innerHTML += '<div class="muted mono tiny">model B › reviewing and merging…</div>';
    await wait(800); if (!alive()) return;
    noteEl.innerHTML = '';
    for (const [h, body] of soap) {
      const h5 = document.createElement('h5'); h5.textContent = h; noteEl.appendChild(h5);
      const p = document.createElement('p'); noteEl.appendChild(p);
      for (let c = 1; c <= body.length; c += 2) {
        if (!alive()) return;
        p.textContent = body.slice(0, c + 1);
        await wait(14);
      }
      noteEl.scrollTop = noteEl.scrollHeight;
    }
    pipeStep(4); runNotesBtn.textContent = '⇪ Posting…';
    await wait(900); if (!alive()) return;
    pipeStep(5);
    noteEl.insertAdjacentHTML('beforeend', '<div class="posted">✓ Encounter note posted to EHR</div>');
    noteEl.scrollTop = noteEl.scrollHeight;
    runNotesBtn.disabled = false; runNotesBtn.textContent = '↻ Run again';
  }
  runNotesBtn.addEventListener('click', runNotes);
  pageLeave.lab = () => { voiceToken++; notesToken++; resetVoice(); resetNotes(); };

  /* =========================================================
     PROJECTS + modal
     ========================================================= */
  const grid = $('#projectGrid');
  let projFilter = 'all';
  function renderProjects() {
    const list = PF.projects.filter((p) => projFilter === 'all' || p.cats.includes(projFilter));
    grid.innerHTML = list.map((p, k) => `
      <button class="project card ${p.feature && projFilter === 'all' ? 'feature' : ''}" data-key="${p.key}" style="--d:${k * 90}ms">
        <div class="p-top"><div class="p-icon">${p.icon}</div><span class="p-num">${String(PF.projects.indexOf(p) + 1).padStart(2, '0')}</span></div>
        <h3>${p.title}</h3><p>${p.short}</p>
        <div class="p-tags">${p.tags.map((t) => `<span>${t}</span>`).join('')}</div>
        <span class="p-more">Open pipeline <i>→</i></span>
      </button>`).join('');
  }
  $('#filters').addEventListener('click', (e) => {
    const b = e.target.closest('.chipbtn'); if (!b) return;
    $$('#filters .chipbtn').forEach((f) => f.classList.toggle('active', f === b));
    projFilter = b.dataset.f; renderProjects();
  });
  grid.addEventListener('click', (e) => { const c = e.target.closest('.project'); if (c) openModal(projByKey[c.dataset.key]); });
  pageEnter.projects = renderProjects;

  const modal = $('#modal');
  let lastFocus = null;
  function openModal(p) {
    lastFocus = document.activeElement;
    $('#modalIcon').textContent = p.icon;
    $('#modalTitle').textContent = p.title;
    $('#modalPipe').innerHTML = p.pipeline.map((s, i) => `${i ? '<span class="arr">→</span>' : ''}<span class="ps" style="--d:${i * 0.6}s">${s}</span>`).join('');
    $('#modalBody').innerHTML = '<ul>' + p.points.map((x, i) => `<li style="--d:${200 + i * 90}ms">${x}</li>`).join('') + '</ul>';
    $('#modalTags').innerHTML = p.tags.map((t) => `<span>${t}</span>`).join('');
    $('#modalAction').innerHTML = p.demo ? `<button class="btn btn-primary" data-demo="${p.demo}">⚗ Run the live demo</button>` : '';
    modal.classList.add('open'); modal.setAttribute('aria-hidden', 'false');
    $('.modal-close', modal).focus();
  }
  function closeModal() {
    if (!modal.classList.contains('open')) return;
    modal.classList.remove('open'); modal.setAttribute('aria-hidden', 'true');
    if (lastFocus) lastFocus.focus();
  }
  modal.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) closeModal();
    const d = e.target.closest('[data-demo]');
    if (d) { closeModal(); runDemo(d.dataset.demo); }
  });
  function openProjectFromAnywhere(key) {
    if (current !== 'projects') { navigate('projects'); setTimeout(() => openModal(projByKey[key]), 1400); }
    else openModal(projByKey[key]);
  }
  function runDemo(which) {
    const delay = current === 'lab' ? 100 : 1500;
    navigate('lab');
    setTimeout(() => { setLab(which); setTimeout(() => (which === 'voice' ? runVoice() : runNotes()), 400); }, delay);
  }

  /* =========================================================
     CONTACT
     ========================================================= */
  $$('.copy').forEach((b) => b.addEventListener('click', copyEmail));
  $('#compose').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const subject = f.get('subject') || `Hello from ${f.get('name')}`;
    const body = `Hi Kotteswaran,\n\n${f.get('message')}\n\n— ${f.get('name')}`;
    toast('➤ Opening your email app…');
    location.href = `mailto:${PF.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  });

  /* =========================================================
     Ask my AI (scripted, answers from the resume)
     ========================================================= */
  const intents = [
    { id: 'greet', kw: ['hi', 'hello', 'hey', 'yo', 'hola'], a: 'Hi! 👋 I\'m a small scripted agent that answers from Kotteswaran\'s resume. Ask about his experience, skills, projects, or how to reach him.' },
    { id: 'agents', kw: ['28', 'agent', 'fleet', 'fallback', 'production', 'manual'], a: 'He\'s deployed <b>about 28 AI agents</b> to production. They run without manual intervention and fall back automatically when something fails. You can break one on purpose in the agent fleet.', act: ['Open the agent fleet', () => navigate('experience')] },
    { id: 'experience', kw: ['experience', 'work', 'job', 's10', 'company', 'years', 'current', 'role'], a: 'Since <b>Sep 2024</b> he\'s been an <b>ML and DS Engineer at S10 Healthcare</b>: about 28 agents in production, multi-agent systems with dynamic routing, tool calling and RAG, an internal workflow framework on LangChain + LangGraph, and STT/TTS pipelines.', act: ['See experience', () => navigate('experience')] },
    { id: 'langgraph', kw: ['langgraph', 'langchain', 'framework', 'workflow', 'orchestration', 'rag', 'tool'], a: 'He built an <b>internal workflow-creation framework</b> for agentic AI on LangChain and LangGraph, and uses them for multi-agent systems with dynamic routing, tool calling, RAG pipelines and workflow orchestration.' },
    { id: 'voice', kw: ['voice', 'call', 'phone', 'telephony', 'twilio', 'telnyx', 'plivo', 'speech', 'stt', 'tts', 'softphone', 'deepgram', 'elevenlabs'], a: 'Voice is a big part of his work: <b>STT/TTS pipelines</b>, telephony on Twilio, Telnyx and Plivo, and a <b>multi-agent voice assistant</b> for booking, follow-ups, enquiries and front-office work. Plus a softphone with live transcripts, call transfer and AI-to-human handoff.', act: ['▶ Run the voice demo', () => runDemo('voice')] },
    { id: 'health', kw: ['health', 'hipaa', 'ehr', 'medical', 'clinical', 'notes', 'patient', 'modmed', 'athena', 'ecw', 'doctor'], a: 'In healthcare he built a pipeline that <b>records visits, transcribes live, writes encounter notes with multiple LLMs and posts them to the EHR</b>, fully HIPAA-compliant. His integrations include ModMed, eCW and Athena. He also built a HIPAA-compliant patient chat.', act: ['▶ Run the notes demo', () => runDemo('notes')] },
    { id: 'campaign', kw: ['campaign', 'social', 'whatsapp', 'sms', 'marketing', 'linkedin', 'youtube', 'twitter', 'dm'], a: 'His <b>AI campaign environment</b> plans weekly WhatsApp, SMS and email campaigns, and runs social media content creation, scheduling, posting and replies to comments and DMs, all without human intervention.', act: ['Open project', () => openProjectFromAnywhere('campaign')] },
    { id: 'fax', kw: ['fax'], a: 'The voice platform includes an <b>AI fax service</b> that reads, analyzes and escalates incoming faxes and sends outgoing ones.' },
    { id: 'projects', kw: ['project', 'built', 'build', 'portfolio', 'products', 'made'], a: 'Seven AI products: <b>Medical Notes with EHR integration</b>, a <b>Voice Assistant & Telephony platform</b>, <b>Campaign & Social Media Automation</b>, <b>HIPAA-compliant Patient Chat</b>, an <b>Insurance Assistant</b>, an <b>AI Website Builder</b> and an <b>AI Form Builder</b>.', act: ['Browse projects', () => navigate('projects')] },
    { id: 'web', kw: ['react', 'frontend', 'full stack', 'fullstack', 'node', 'fastapi', 'backend', 'web', 'reactflow', 'redux', 'mern'], a: 'On the full-stack side: <b>Python, FastAPI, React, Node.js</b>, MERN, Redux, Zustand, ReactFlow and SQL. He used ReactFlow for configurable call flows. These skills let him take an AI product from model to working interface.' },
    { id: 'skills', kw: ['skill', 'stack', 'tech', 'know', 'tools', 'language', 'python', 'llm', 'ml', 'mcp', 'pytorch'], a: '<b>AI/ML:</b> Python, LLMs, RAG, agentic AI, multi-agent systems, MCP. <b>Frameworks:</b> LangChain, LangGraph, PyTorch, TensorFlow, OpenCV, FastAPI. <b>Speech:</b> Deepgram, AssemblyAI, ElevenLabs, OpenAI, Sarvam AI.', act: ['Explore the skill graph', () => navigate('skills')] },
    { id: 'education', kw: ['education', 'degree', 'college', 'cgpa', 'study', 'university', 'graduate'], a: '<b>B.E. Computer Science Engineering</b>, University College, Panruti (2018–2022), CGPA 8.4. He also completed a Python full stack development course.' },
    { id: 'cert', kw: ['cert', 'pcap', 'certificate', 'certified'], a: '<b>PCAP – Certified Associate in Python Programming</b>, Python Institute, August 2023.' },
    { id: 'contact', kw: ['contact', 'email', 'hire', 'reach', 'mail', 'number', 'available', 'talk'], a: `Email <b>${PF.email}</b> or call <b>${PF.phone}</b>. There's also a message form on the Contact page.`, act: ['Go to contact', () => navigate('contact')] },
    { id: 'about', kw: ['who', 'about', 'yourself', 'summary', 'kotteswaran', 'introduce', 'what do you do'], a: 'Kotteswaran is an <b>AI Engineer with 2+ years</b> of experience deploying production AI for healthcare and other industries: multi-agent voice assistants, speech pipelines, and HIPAA-compliant apps with EHR integration.', act: ['Read more', () => navigate('about')] },
  ];
  // Short keywords must match a whole word ("hi" ≠ "his"); longer ones match as a prefix ("skill" → "skills")
  const kwRe = Object.fromEntries(intents.map((it) => [it.id, it.kw.map((k) => {
    const e = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp('\\b' + e + (k.length <= 2 ? '\\b' : ''), 'i');
  })]));
  // On a tie, the more specific topic wins
  const PRIORITY = ['agents', 'voice', 'health', 'campaign', 'fax', 'langgraph', 'web', 'education', 'cert', 'contact', 'experience', 'projects', 'skills', 'about', 'greet'];
  const byPriority = PRIORITY.map((id) => intents.find((it) => it.id === id));
  function classify(text) {
    let best = null, bestScore = 0;
    byPriority.forEach((it) => {
      const s = kwRe[it.id].reduce((n, re) => n + (re.test(text) ? 1 : 0), 0);
      if (s > bestScore) { best = it; bestScore = s; }
    });
    return best;
  }
  const chat = $('#chat'), chatBody = $('#chatBody'), chatFab = $('#chatFab'), chatInput = $('#chatInput');
  const suggestions = ['What do you do?', 'Tell me about the 28 agents', 'Voice AI experience?', 'Healthcare & HIPAA', 'Show projects', 'Skills', 'Education', 'How to contact you?'];
  $('#chatSugg').innerHTML = suggestions.map((s) => `<button>${s}</button>`).join('');
  let chatStarted = false, chatBusy = false;
  function addMsg(who, html, intent, act) {
    const d = document.createElement('div');
    d.className = 'msg ' + who;
    d.innerHTML = (intent ? `<span class="intent">router › intent = ${intent}</span>` : '') + html;
    if (act) {
      const b = document.createElement('button');
      b.className = 'act'; b.textContent = act[0] + ' →';
      b.addEventListener('click', () => { act[1](); if (innerWidth < 760) toggleChat(false); });
      d.appendChild(document.createElement('br')); d.appendChild(b);
    }
    chatBody.appendChild(d);
    chatBody.scrollTop = chatBody.scrollHeight;
  }
  async function botReply(text) {
    chatBusy = true;
    const it = classify(text);
    const typing = document.createElement('div');
    typing.className = 'msg bot typing'; typing.innerHTML = '<i></i><i></i><i></i>';
    chatBody.appendChild(typing); chatBody.scrollTop = chatBody.scrollHeight;
    await sleep(reduceMotion ? 100 : 600 + Math.random() * 500);
    typing.remove();
    if (it) addMsg('bot', it.a, it.id, it.act);
    else addMsg('bot', 'I only know what\'s on the resume, so that one\'s outside my context window 😅. Try asking about <b>agents</b>, <b>voice AI</b>, <b>healthcare</b>, <b>projects</b>, <b>skills</b> or <b>contact</b>.', 'fallback');
    chatBusy = false;
  }
  function ask(text) {
    if (!text.trim() || chatBusy) return;
    addMsg('me', esc(text));
    botReply(text);
  }
  function toggleChat(open) {
    const willOpen = open ?? !chat.classList.contains('open');
    chat.classList.toggle('open', willOpen);
    chat.setAttribute('aria-hidden', String(!willOpen));
    chatFab.classList.toggle('hide', willOpen);
    if (willOpen) {
      if (!chatStarted) { chatStarted = true; botReply('hello'); }
      setTimeout(() => chatInput.focus(), 300);
    }
  }
  chatFab.addEventListener('click', () => toggleChat(true));
  $('#chatClose').addEventListener('click', () => toggleChat(false));
  $('#chatSugg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) ask(b.textContent); });
  $('#chatForm').addEventListener('submit', (e) => { e.preventDefault(); ask(chatInput.value); chatInput.value = ''; });

  /* =========================================================
     Command palette
     ========================================================= */
  const palette = $('#palette'), pInput = $('#paletteInput'), pList = $('#paletteList');
  const commands = [
    ...PF.routes.map((r, i) => ({ icon: r.icon, label: `Go to ${r.label}`, hint: `0${i}`, run: () => navigate(r.id) })),
    { icon: '◐', label: 'Toggle dark / light theme', hint: 'theme', run: () => toggleTheme() },
    { icon: '✉', label: 'Copy email address', hint: 'contact', run: copyEmail },
    { icon: '✦', label: 'Ask my AI assistant', hint: 'chat', run: () => toggleChat(true) },
    { icon: '📞', label: 'Run the voice agent demo', hint: 'lab', run: () => runDemo('voice') },
    { icon: '🩺', label: 'Run the clinical notes demo', hint: 'lab', run: () => runDemo('notes') },
    { icon: '⚠', label: 'Break an agent (fleet demo)', hint: 'experience', run: () => { navigate('experience'); setTimeout(() => failAgent(agents[(Math.random() * FLEET) | 0]), current === 'experience' ? 50 : 3200); } },
    ...PF.projects.map((p) => ({ icon: p.icon, label: `Project: ${p.title}`, hint: 'project', run: () => openProjectFromAnywhere(p.key) })),
  ];
  let pFiltered = commands, pSel = 0;
  function renderPalette() {
    const q = pInput.value.trim().toLowerCase();
    pFiltered = commands.filter((c) => c.label.toLowerCase().includes(q) || c.hint.includes(q));
    pSel = Math.min(pSel, Math.max(0, pFiltered.length - 1));
    pList.innerHTML = pFiltered.length
      ? pFiltered.map((c, i) => `<li role="option" data-i="${i}" class="${i === pSel ? 'sel' : ''}"><span class="pi">${c.icon}</span>${esc(c.label)}<small>${c.hint}</small></li>`).join('')
      : '<li class="empty">No matching command</li>';
    const sel = $('.sel', pList); if (sel) sel.scrollIntoView({ block: 'nearest' });
  }
  function openPalette() {
    palette.classList.add('open'); palette.setAttribute('aria-hidden', 'false');
    pInput.value = ''; pSel = 0; renderPalette();
    setTimeout(() => pInput.focus(), 50);
  }
  function closePalette() { palette.classList.remove('open'); palette.setAttribute('aria-hidden', 'true'); }
  function runCmd(i) { const c = pFiltered[i]; if (!c) return; closePalette(); c.run(); }
  $('#paletteBtn').addEventListener('click', openPalette);
  palette.addEventListener('click', (e) => {
    if (e.target.closest('[data-pclose]')) closePalette();
    const li = e.target.closest('li[data-i]'); if (li) runCmd(+li.dataset.i);
  });
  pInput.addEventListener('input', () => { pSel = 0; renderPalette(); });
  pInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); pSel = (pSel + 1) % Math.max(1, pFiltered.length); renderPalette(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); pSel = (pSel - 1 + pFiltered.length) % Math.max(1, pFiltered.length); renderPalette(); }
    else if (e.key === 'Enter') { e.preventDefault(); runCmd(pSel); }
  });

  /* =========================================================
     Keyboard shortcuts
     ========================================================= */
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      palette.classList.contains('open') ? closePalette() : openPalette();
      return;
    }
    if (e.key === 'Escape') { closePalette(); closeModal(); toggleChat(false); return; }
    const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName);
    const overlay = palette.classList.contains('open') || modal.classList.contains('open');
    if (typing || overlay || e.altKey || e.ctrlKey || e.metaKey) return;
    const i = routeIds.indexOf(current);
    if (e.key === 'ArrowRight') navigate(routeIds[(i + 1) % routeIds.length]);
    if (e.key === 'ArrowLeft') navigate(routeIds[(i - 1 + routeIds.length) % routeIds.length]);
  });

  /* =========================================================
     Boot
     ========================================================= */
  (async function boot() {
    const loader = $('#loader');
    const lines = ['› loading LangGraph runtime', '› warming up speech pipeline', '› connecting EHR adapters', '› spinning up 28 agents', '<span class="ok">✓ all systems ready</span>'];
    if (!reduceMotion) {
      const log = $('#loaderLog'), bar = $('#loaderBar'), pct = $('#loaderPct');
      let p = 0, shown = 0;
      while (p < 100) {
        p = Math.min(100, p + Math.random() * 9 + 3);
        bar.style.width = p + '%'; pct.textContent = Math.floor(p) + '%';
        while (shown < Math.floor((p / 100) * lines.length)) {
          const d = document.createElement('div'); d.innerHTML = lines[shown++]; log.appendChild(d);
        }
        await sleep(55);
      }
      await sleep(300);
      loader.classList.add('done');
      setTimeout(() => loader.remove(), 1100);
      await sleep(350);
    } else loader.remove();
    document.body.classList.remove('loading');
    showPage(parseRoute());
  })();
})();
