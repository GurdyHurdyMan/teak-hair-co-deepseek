(() => {
  'use strict';

  /* ---------- menu sheet ---------- */
  const sheet = document.querySelector('dialog.sheet');
  const openBtn = document.querySelector('.menu-btn');
  const closeBtn = sheet.querySelector('.close');
  const links = [...sheet.querySelectorAll('a')];
  openBtn.addEventListener('click', () => { sheet.showModal(); openBtn.setAttribute('aria-expanded', 'true'); });
  sheet.addEventListener('close', () => openBtn.setAttribute('aria-expanded', 'false'));
  sheet.addEventListener('click', e => { if (e.target.closest('a')) sheet.close(); });
  closeBtn.addEventListener('click', () => sheet.close());
  sheet.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const first = closeBtn, last = links[links.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  /* ---------- opening hours ---------- */
  const rows = [...document.querySelectorAll('tbody tr')];
  const days = rows.map(tr => {
    const times = [...tr.querySelectorAll('time')].map(t => t.textContent.trim());
    return { tr, name: tr.cells[0].textContent.replace(/·\s*today/i, '').trim(), open: times[0] || null, close: times[1] || null };
  });
  const tz = { timeZone: 'Europe/London' };
  const fmtDay = new Intl.DateTimeFormat('en-GB', { ...tz, weekday: 'long' });
  const fmtClock = new Intl.DateTimeFormat('en-GB', { ...tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const statusEl = document.getElementById('status');

  function refreshStatus() {
    const now = new Date();
    const time = fmtClock.format(now);
    const today = days.findIndex(d => d.name === fmtDay.format(now));
    const d = days[today];
    let open = false, text;
    if (d && d.open) open = time >= d.open && time < d.close;
    if (open) text = `Open now · until ${d.close}`;
    else {
      let next = null;
      for (let k = 0; k < 8 && !next; k++) {
        const cand = days[(today + k + 8) % 7];
        if (!cand || !cand.open) continue;
        if (k === 0 && time >= cand.close) continue;
        next = cand;
      }
      text = next ? `Closed · opens ${next.name} ${next.open}` : 'Closed';
    }
    statusEl.textContent = text;
    statusEl.classList.toggle('open', open);
    rows.forEach((tr, i) => tr.classList.toggle('today', i === today));
  }
  refreshStatus();
  setInterval(refreshStatus, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshStatus(); });

  /* ---------- stamp ---------- */
  const stamp = document.querySelector('.stamp');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(entries => {
      for (const e of entries) if (e.isIntersecting) { stamp.classList.add('on'); io.disconnect(); }
    }, { threshold: 0.35 });
    io.observe(stamp);
  } else stamp.classList.add('on');

  /* ---------- the hair canvas ---------- */
  const canvas = document.querySelector('.stage canvas');
  const cover = document.querySelector('.cover');
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const N = 8;                       // nodes per strand
  const SHADES = 7;
  const TONES = ['#F6B47C', '#EE9558', '#E17E43', '#CF6A33', '#B55426', '#943F1C', '#743014'];

  let W = 0, H = 0, dpr = 1, strands = [], groups, running = false, raf = 0, visible = true;
  let ptr = null, lastT = 0, trim = 1, trimTarget = 1, built = false;

  const snipBtn = document.querySelector('.snip');
  const rand = (() => { let s = 1337; return () => (s = s * 48271 % 2147483647) / 2147483647; })();

  function measure() {
    return { w: canvas.clientWidth, h: canvas.clientHeight };
  }

  function build() {
    const { w, h } = measure();
    if (!w || !h) return false;
    W = w; H = h;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    /* type mask */
    const mask = document.createElement('canvas');
    mask.width = Math.ceil(W); mask.height = Math.ceil(H);
    const m = mask.getContext('2d', { willReadFrequently: true });
    const family = document.fonts.check('100px "Bebas Neue"') ? '"Bebas Neue", sans-serif' : '900 100px Arial, sans-serif';
    m.font = `100px ${family}`;
    const mt = m.measureText('TEAK');
    const gw = mt.actualBoundingBoxLeft + mt.actualBoundingBoxRight;
    const gh = mt.actualBoundingBoxAscent + mt.actualBoundingBoxDescent;
    const s = Math.min(W * 0.98 / gw, H * 0.94 / gh);
    m.setTransform(s, 0, 0, s, 0, 0);
    m.fillStyle = '#000';
    m.fillText('TEAK', (W / s - gw) / 2 + mt.actualBoundingBoxLeft, (H / s - gh) / 2 + mt.actualBoundingBoxAscent);
    const px = m.getImageData(0, 0, mask.width, mask.height).data;

    /* columns of ink → strands */
    const runs = [];
    for (let x = 0; x < mask.width; x++) {
      let top = -1;
      for (let y = 0; y <= mask.height; y++) {
        const a = y < mask.height ? px[(y * mask.width + x) * 4 + 3] : 0;
        if (a > 128) { if (top < 0) top = y; }
        else if (top >= 0) { runs.push([x, top, y]); top = -1; }
      }
    }
    if (!runs.length) return false;

    const want = W < 760 ? 620 : 1500;
    const count = Math.min(runs.length, want);
    const step = runs.length / count;
    strands = [];
    groups = Array.from({ length: SHADES }, () => []);
    for (let i = 0; i < count; i++) {
      const [rx, top, bottom] = runs[Math.floor(i * step)];
      const jitter = (rand() - 0.5) * step * 0.8;
      const x = rx + jitter;
      const tail = H * (0.015 + Math.pow(rand(), 3) * (bottom > H * 0.8 ? 0.09 : 0.045));
      const len = (bottom - top) + tail;
      const shade = Math.min(SHADES - 1, Math.floor((0.55 + 0.45 * Math.sin(x / W * 11 + rand() * 2)) * SHADES * 0.62 + rand() * 1.4));
      const st = {
        x, top, len, phase: rand() * 6.283, shade,
        off: new Float32Array(N + 1), vel: new Float32Array(N + 1)
      };
      (groups[shade] || groups[SHADES - 1]).push(st);
      strands.push(st);
    }
    built = true;
    return true;
  }

  function draw(now) {
    const dt = Math.min(2.5, Math.max(0.2, (now - lastT) / 16.667 || 1));
    lastT = now;
    const target = trimTarget;
    trim += (target - trim) * Math.min(1, 0.12 * dt);
    if (Math.abs(target - trim) < 0.002) trim = target;

    ctx.clearRect(0, 0, W, H);
    const still = reduce.matches;
    const t = still ? 0 : now * 0.0011;

    for (let g = 0; g < SHADES; g++) {
      const list = groups[g];
      if (!list.length) continue;
      const path = new Path2D();
      for (let k = 0; k < list.length; k++) {
        const st = list[k];
        const len = st.len * trim;
        const seg = len / N;
        let px0 = 0, py0 = 0;
        const xs = draw._xs || (draw._xs = new Float32Array(N + 1));
        for (let n = 0; n <= N; n++) {
          const u = n / N;
          if (!still) {
            st.vel[n] += (-0.022 * st.off[n]) * dt * 0.5;
            st.vel[n] *= Math.pow(0.80, dt);
            st.off[n] += st.vel[n] * dt;
          }
          const sway = still ? 0 : Math.sin(t + st.phase + u * 2.6) * seg * 0.34 * u * u;
          const curve = Math.sin(st.phase + u * 3.4) * len * 0.018 * u;
          xs[n] = st.x + st.off[n] + sway + curve;
        }
        const y0 = st.top;
        /* one node in, then smooth quadratic splines through the midpoints */
        path.moveTo(xs[0], y0);
        path.lineTo(xs[1], y0 + seg);
        for (let n = 2; n <= N; n++) {
          path.quadraticCurveTo(xs[n - 1], y0 + seg * (n - 1), (xs[n - 1] + xs[n]) / 2, y0 + seg * (n - 0.5));
          if (n === N) path.quadraticCurveTo(xs[N], y0 + seg * N, xs[N], y0 + seg * N);
        }
      }
      ctx.lineWidth = 0.85 + (SHADES - g) * 0.045;
      ctx.strokeStyle = TONES[g];
      ctx.lineCap = 'round';
      ctx.stroke(path);
    }
    /* sheen: a thin lighter pass for the two lightest shades */
    ctx.globalAlpha = 0.45;
    const xs = draw._xs;
    for (let g = 0; g < 2; g++) {
      const list = groups[g];
      if (!list.length) continue;
      const path = new Path2D();
      for (const st of list) {
        const len = st.len * trim, seg = len / N;
        for (let n = 0; n <= N; n++) {
          const u = n / N;
          const sway = still ? 0 : Math.sin(t + st.phase + u * 2.6) * seg * 0.34 * u * u;
          xs[n] = st.x + st.off[n] + sway + Math.sin(st.phase + u * 3.4) * len * 0.018 * u;
        }
        path.moveTo(xs[0], st.top);
        path.lineTo(xs[1], st.top + seg);
        for (let n = 2; n <= N; n++) {
          path.quadraticCurveTo(xs[n - 1], st.top + seg * (n - 1), (xs[n - 1] + xs[n]) / 2, st.top + seg * (n - 0.5));
          if (n === N) path.lineTo(xs[N], st.top + seg * N);
        }
      }
      ctx.lineWidth = 0.45;
      ctx.strokeStyle = '#FFD9B8';
      ctx.stroke(path);
    }
    ctx.globalAlpha = 1;
  }

  function frame(now) {
    draw(now);
    raf = requestAnimationFrame(frame);
  }
  function play() {
    if (running || !built || reduce.matches || !visible) return;
    running = true; lastT = 0; raf = requestAnimationFrame(frame);
  }
  function pause() {
    running = false; cancelAnimationFrame(raf);
  }

  function comb(e) {
    if (reduce.matches || !strands.length) return;
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const prev = ptr;
    ptr = { x, y, t: e.timeStamp };
    if (!prev) return;
    const dtms = Math.max(6, e.timeStamp - prev.t);
    const dx = x - prev.x, dy = y - prev.y;
    const speed = Math.min(1.6, Math.hypot(dx, dy) / dtms * 3.2);
    const rx = Math.max(46, W * 0.075), ry = Math.max(38, H * 0.34);
    for (let k = 0; k < strands.length; k++) {
      const st = strands[k];
      if (Math.abs(st.x - x) > rx) continue;
      const len = st.len * (trim || 1), seg = len / N;
      for (let n = 1; n <= N; n++) {
        const ny = st.top + seg * n;
        const fy = 1 - Math.abs(ny - y) / ry;
        if (fy <= 0) continue;
        const fx = 1 - Math.abs(st.x + st.off[n] - x) / rx;
        const w = Math.max(0, Math.min(fx, fy));
        const push = (dx * 0.9 + Math.sign(dx || 1) * speed * 10) * w * Math.min(1, n * 0.28);
        st.vel[n] = st.vel[n] * 0.55 + push * 0.55;
      }
    }
  }
  canvas.addEventListener('pointermove', comb);
  canvas.addEventListener('pointerdown', e => { ptr = null; comb(e); canvas.setPointerCapture?.(e.pointerId); });
  canvas.addEventListener('pointerup', () => { ptr = null; });
  canvas.addEventListener('pointercancel', () => { ptr = null; });
  canvas.addEventListener('pointerleave', () => { ptr = null; });

  if (snipBtn) snipBtn.addEventListener('click', () => {
    trimTarget = trimTarget === 1 ? 0.42 : 1;
    snipBtn.setAttribute('aria-pressed', String(trimTarget !== 1));
    snipBtn.textContent = trimTarget !== 1 ? '↺ Grow' : '✂ Snip';
    if (reduce.matches) { trim = trimTarget; draw(performance.now()); }
  });

  /* layout: retry until measurable, rebuild on width change only */
  let lastW = 0;
  function ensure() {
    let tries = 0;
    (function attempt() {
      const { w, h } = measure();
      if (w && h) {
        if (w !== lastW || !built) {
          lastW = w;
          if (build()) {
            cover.classList.add('ready');
            draw(performance.now());
            play();
          }
        }
        return;
      }
      if (tries++ < 120) requestAnimationFrame(attempt);
    })();
  }
  window.addEventListener('resize', () => {
    if (canvas.clientWidth !== lastW) ensure();
  }, { passive: true });
  window.addEventListener('orientationchange', ensure);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      visible ? play() : pause();
    }, { threshold: 0.05 }).observe(canvas);
  }
  reduce.addEventListener?.('change', () => { draw(performance.now()); reduce.matches ? pause() : play(); });
  if (document.fonts && document.fonts.load) {
    document.fonts.load('100px "Bebas Neue"').then(() => { built = false; lastW = 0; ensure(); }).catch(() => {});
  }
  ensure();
})();
