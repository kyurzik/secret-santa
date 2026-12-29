// Shared scenery for every page:
//  - Neon Tubes: a sagging string of glowing bulbs across the top
//  - Paper-cut Lightbox: layered paper silhouettes of hills, pines and a lit village at the bottom
//  - Firefly Pointillism: soft glowing snow dots drifting on a canvas
(() => {
  const NS = 'http://www.w3.org/2000/svg';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const el = (tag, attrs = {}, parent) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };

  // ---------- string lights ----------
  const lights = document.createElement('div');
  lights.className = 'lights';
  lights.setAttribute('aria-hidden', 'true');
  const svg = el('svg', { viewBox: '0 0 1200 110', preserveAspectRatio: 'none' }, lights);
  const swags = 4; const w = 1200 / swags;
  let d = 'M -10 8';
  for (let i = 0; i < swags; i++) d += ` Q ${i * w + w / 2} 78 ${(i + 1) * w} 8`;
  d += ' L 1210 8';
  const wire = el('path', { d, class: 'wire' }, svg);
  const colors = ['#ff3b4e', '#ffd34d', '#3dff8b', '#5ac8ff', '#ff7ad9'];
  const len = wire.getTotalLength();
  const count = Math.round(len / 46);
  for (let i = 1; i < count; i++) {
    const pt = wire.getPointAtLength((i / count) * len);
    const c = colors[i % colors.length];
    const g = el('g', { transform: `translate(${pt.x} ${pt.y})` }, svg);
    el('rect', { x: -3.5, y: -1, width: 7, height: 7, rx: 1.5, class: 'cap' }, g);
    const b = el('ellipse', { cx: 0, cy: 14, rx: 6, ry: 10, fill: c, class: 'bulb' }, g);
    b.style.setProperty('--c', c);
    b.style.animationDelay = `${(rnd() * 3).toFixed(2)}s`;
    b.style.animationDuration = `${(2.2 + rnd() * 2.5).toFixed(2)}s`;
  }
  document.body.prepend(lights);

  // ---------- paper-cut village ----------
  const village = document.createElement('div');
  village.className = 'village';
  village.setAttribute('aria-hidden', 'true');
  const W = 1600; const H = 300;
  const layer = (cls) => el('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMidYMax slice', class: `paper ${cls}` }, village);
  const hill = (amp, base, waves, phase) => {
    let p = `M 0 ${H} L 0 ${base}`;
    for (let x = 0; x <= W; x += 20) p += ` L ${x} ${(base - amp * (Math.sin(x / W * Math.PI * waves + phase) * 0.6 + Math.sin(x / W * Math.PI * waves * 2.3 + phase) * 0.4)).toFixed(1)}`;
    return p + ` L ${W} ${H} Z`;
  };
  const pine = (x, y, h) => {
    const wdt = h * 0.42; let p = '';
    for (let t = 0; t < 3; t++) {
      const top = y - h + t * h * 0.24; const bot = y - h * 0.18 - (2 - t) * h * 0.2;
      const ww = wdt * (0.55 + t * 0.25);
      p += `M ${x} ${top} L ${x - ww} ${bot} L ${x + ww} ${bot} Z `;
    }
    return p + `M ${x - h * 0.05} ${y - h * 0.2} h ${h * 0.1} v ${h * 0.2} h ${-h * 0.1} Z`;
  };

  const far = layer('far');
  el('path', { d: hill(40, 150, 2.2, 1), class: 'fill' }, far);
  let pf = ''; for (let x = 10; x < W; x += 34 + rnd() * 40) pf += pine(x, 150 + rnd() * 30, 40 + rnd() * 40);
  el('path', { d: pf, class: 'fill' }, far);

  const mid = layer('mid');
  el('path', { d: hill(30, 205, 3.1, 2), class: 'fill' }, mid);
  let pm = ''; for (let x = 0; x < W; x += 50 + rnd() * 70) pm += pine(x, 210 + rnd() * 20, 70 + rnd() * 60);
  el('path', { d: pm, class: 'fill' }, mid);

  const town = layer('town');
  el('path', { d: hill(16, 250, 1.6, 0.4), class: 'fill' }, town);
  const houses = [[120, 70, 60], [300, 90, 78], [520, 64, 56], [980, 96, 74], [1180, 72, 62], [1400, 86, 70]];
  for (const [x, hw, hh] of houses) {
    const base = 254;
    el('path', { d: `M ${x} ${base} V ${base - hh} L ${x + hw / 2} ${base - hh - hw * 0.45} L ${x + hw} ${base - hh} V ${base} Z M ${x + hw * 0.7} ${base - hh - hw * 0.2} v -${hw * 0.3} h ${hw * 0.12} v ${hw * 0.42} Z`, class: 'fill' }, town);
    const rows = hh > 65 ? 2 : 1;
    for (let r = 0; r < rows; r++) for (let c = 0; c < 2; c++) {
      if (rnd() < 0.2) continue;
      const win = el('rect', { x: x + hw * (0.2 + c * 0.4), y: base - hh + 12 + r * 28, width: hw * 0.2, height: 14, rx: 2, class: 'window' }, town);
      win.style.animationDelay = `${(rnd() * 6).toFixed(1)}s`;
    }
  }
  let pt = ''; for (const x of [40, 230, 430, 640, 700, 760, 880, 1110, 1310, 1530]) pt += pine(x, 258, 90 + rnd() * 60);
  el('path', { d: pt, class: 'fill' }, town);
  // the big lit tree in the middle
  const tree = el('g', { class: 'bigtree' }, town);
  el('path', { d: pine(820, 262, 210), class: 'fill' }, tree);
  el('path', { d: 'M 820 40 l 6 14 15 1 -12 9 5 15 -14 -9 -14 9 5 -15 -12 -9 15 -1 Z', class: 'star' }, tree);
  for (let i = 0; i < 26; i++) {
    const yy = 80 + rnd() * 150; const spread = (yy - 55) * 0.4;
    const o = el('circle', { cx: 820 + (rnd() * 2 - 1) * spread, cy: yy, r: 3.2, fill: colors[i % colors.length], class: 'orn' }, tree);
    o.style.setProperty('--c', colors[i % colors.length]);
    o.style.animationDelay = `${(rnd() * 3).toFixed(2)}s`;
  }

  const snow = layer('snowbank');
  el('path', { d: hill(14, 278, 2.6, 3), class: 'fill' }, snow);
  document.body.appendChild(village);


  // ---------- holly in each card corner ----------
  const holly = '<svg viewBox="0 0 64 64"><path d="M30 30C26 20 14 14 4 16c4 3 3 7 7 8-3 2-3 5-1 7 4-1 6 2 8 5 3-4 8-5 12-6z" fill="#1f6b3f" stroke="#0e3a21" stroke-width="1.2"/><path d="M30 30c-2-10 2-22 12-27-1 5 3 7 1 11 3-1 6 1 6 4-3 2-2 6-3 9-5-1-11 0-16 3z" fill="#2a8250" stroke="#0e3a21" stroke-width="1.2"/><path d="M14 21l12 7M36 10l-5 17" stroke="#0e3a21" stroke-width="1" opacity=".6"/><circle cx="31" cy="32" r="5" fill="#c41e3a"/><circle cx="38" cy="36" r="4.5" fill="#a3142b"/><circle cx="30" cy="40" r="4" fill="#d72a45"/><circle cx="29.5" cy="30.5" r="1.4" fill="#fff" opacity=".7"/><circle cx="36.8" cy="34.6" r="1.2" fill="#fff" opacity=".6"/></svg>';
  for (const c of document.querySelectorAll('.card')) for (const pos of ['tl', 'tr', 'bl', 'br']) {
    const h = document.createElement('div'); h.className = 'holly ' + pos; h.setAttribute('aria-hidden', 'true'); h.innerHTML = holly; c.appendChild(h);
  }

  // ---------- glowing snow ----------
  const cv = document.createElement('canvas');
  cv.className = 'snow';
  cv.setAttribute('aria-hidden', 'true');
  document.body.prepend(cv);
  const ctx = cv.getContext('2d');
  let flakes = []; let dpr = 1;
  function resize() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
    const n = Math.min(160, Math.round(innerWidth * innerHeight / 9000));
    flakes = Array.from({ length: n }, () => ({ x: Math.random() * innerWidth, y: Math.random() * innerHeight, r: 0.6 + Math.random() * 2.4, s: 0.2 + Math.random() * 0.8, p: Math.random() * 6.3, warm: Math.random() < 0.12 }));
  }
  function draw(t) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const f of flakes) {
      if (!reduce) {
        f.y += f.s; f.x += Math.sin(t / 2000 + f.p) * 0.35;
        if (f.y > innerHeight + 5) { f.y = -5; f.x = Math.random() * innerWidth; }
      }
      const glow = f.r * 4;
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, glow);
      const col = f.warm ? '255,214,140' : '220,236,255';
      const a = 0.55 + 0.35 * Math.sin(t / 700 + f.p * 3);
      g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(0.25, `rgba(${col},${a * 0.5})`); g.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, glow, 0, 6.3); ctx.fill();
    }
    if (!reduce) requestAnimationFrame(draw);
  }
  addEventListener('resize', resize);
  resize(); requestAnimationFrame(draw);
})();
