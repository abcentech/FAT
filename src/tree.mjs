/** The family tree of light. It grows on the opening page, and grows to full size when the family is opened. It knows no names. */
const seeded = n => () => ((n = Math.imul(n ^ n >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0) >>> 0) / 4294967296;
const ease = x => 1 - (1 - x) ** 3, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

/** One tree in a box one unit tall, with its foot at 0,0 and up as minus y. */
function plant(seed = 7) {
  const r = seeded(seed), limbs = [], leaves = [];
  (function grow(x, y, angle, length, width, start, depth) {
    const bend = (r() - .5) * .5, x2 = x + Math.cos(angle + bend * .5) * length, y2 = y + Math.sin(angle + bend * .5) * length;
    const cx = x + Math.cos(angle - bend) * length * .55, cy = y + Math.sin(angle - bend) * length * .55, time = .10 + length * .55;
    limbs.push({x, y, cx, cy, x2, y2, width, start, time, depth});
    if (depth >= 3) for (let i = 0; i < (depth > 5 ? 5 : 2); i++) { const at = .35 + r() * .7; leaves.push({x: x + (x2 - x) * at + (r() - .5) * .05, y: y + (y2 - y) * at + (r() - .5) * .05, size: .006 + r() * .009, turn: r() * 6.28, hue: r(), start: start + time * at + .12 + r() * .35}); }
    if (depth > 6) return;
    const n = depth === 0 ? 4 : r() > .72 ? 3 : 2, spread = depth === 0 ? 2.05 : 1.05;
    for (let i = 0; i < n; i++) {
      const a = angle + (n === 1 ? 0 : (i / (n - 1) - .5) * spread) + (r() - .5) * .24, up = a + (-Math.PI / 2 - a) * .10;
      grow(x2, y2, up, length * (depth === 0 ? .56 : .76) * (.86 + r() * .24), width * (depth === 0 ? .52 : .66), start + time * .88, depth + 1);
    }
  })(0, 0, -Math.PI / 2, .30, .034, 0, 0);
  const end = Math.max(...leaves.map(l => l.start)) + .5;
  for (const list of [limbs, leaves]) { for (const o of list) { o.start /= end; if (o.time) o.time /= end; } list.sort((a, b) => a.start - b.start); }
  return {limbs, leaves};
}
const GOLD = ['255 214 130', '255 186 104', '255 236 190', '255 158 120', '190 232 168'];

export function createTree(canvas) {
  const g = canvas.getContext('2d'); if (!g) return null;
  const done = document.createElement('canvas'), d = done.getContext('2d'), tree = plant();
  let W = 1, H = 1, px = 1, foot = [0, 0], tall = 0, began = 0, span = 3, raf = 0, still = false, limbAt = 0, leafAt = 0, alive = false, glow = 0, sparks = [];
  function size() {
    W = innerWidth; H = innerHeight; px = Math.min(devicePixelRatio || 1, 1.75);
    for (const c of [canvas, done]) { c.width = Math.round(W * px); c.height = Math.round(H * px); }
    limbAt = leafAt = 0;
    if (!sparks.length) sparks = Array.from({length: 34}, () => ({x: Math.random(), y: Math.random(), s: .6 + Math.random() * 1.7, v: .008 + Math.random() * .022, p: Math.random() * 6.28}));
  }
  const at = (x, y) => [(foot[0] + x * tall) * px, (foot[1] + y * tall) * px];
  function limb(c, l, t) {
    const [x, y] = at(l.x, l.y), [cx, cy] = at(l.cx, l.cy), [ex, ey] = at(l.x2, l.y2), mx = x + (cx - x) * t, my = y + (cy - y) * t, nx = cx + (ex - cx) * t, ny = cy + (ey - cy) * t;
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(mx, my, mx + (nx - mx) * t, my + (ny - my) * t);
    c.lineCap = 'round'; const w = Math.max(.8, l.width * tall) * px;
    c.strokeStyle = 'rgb(255 176 96 / .10)'; c.lineWidth = w * 2.8; c.stroke();
    c.strokeStyle = l.depth < 3 ? '#b9783f' : '#d99a55'; c.lineWidth = w; c.stroke();
    c.strokeStyle = 'rgb(255 226 170 / .75)'; c.lineWidth = Math.max(.6, w * .26); c.stroke();
    return [mx + (nx - mx) * t, my + (ny - my) * t];
  }
  function leaf(c, l, t) {
    const [x, y] = at(l.x, l.y), s = l.size * tall * px * t, col = GOLD[Math.floor(l.hue * GOLD.length)];
    c.save(); c.translate(x, y); c.rotate(l.turn); c.fillStyle = `rgb(${col} / .16)`; c.beginPath(); c.arc(0, 0, s * 2.3, 0, 6.3); c.fill();
    c.fillStyle = `rgb(${col} / .94)`; c.beginPath(); c.moveTo(-s, 0); c.quadraticCurveTo(0, -s * .95, s, 0); c.quadraticCurveTo(0, s * .95, -s, 0); c.fill(); c.restore();
  }
  function frame(now) {
    if (!alive) return; if (!still) raf = requestAnimationFrame(frame);
    const t = clamp((now - began) / 1000 / span), time = now / 1000;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height);
    // What has finished growing is drawn once, so a slow phone keeps up.
    while (limbAt < tree.limbs.length && t >= tree.limbs[limbAt].start + tree.limbs[limbAt].time) limb(d, tree.limbs[limbAt++], 1);
    const [fx, fy] = at(0, 0), halo = g.createRadialGradient(fx, fy - tall * px * .62, 0, fx, fy - tall * px * .62, tall * px * .75), breath = .17 + Math.sin(time * .9) * .035 + glow * .2;
    halo.addColorStop(0, `rgb(255 190 110 / ${breath * t})`); halo.addColorStop(1, 'rgb(255 160 90 / 0)'); g.fillStyle = halo; g.fillRect(0, 0, canvas.width, canvas.height);
    const sway = Math.sin(time * .8) * .0032; g.setTransform(1, 0, sway, 1, -sway * fy, 0); g.drawImage(done, 0, 0);
    for (let i = limbAt; i < tree.limbs.length; i++) { const l = tree.limbs[i]; if (l.start > t) break; const p = limb(g, l, ease(clamp((t - l.start) / l.time))); if (l.depth < 5) { g.fillStyle = 'rgb(255 244 214 / .9)'; g.beginPath(); g.arc(p[0], p[1], Math.max(1.4, l.width * tall * .5) * px, 0, 6.3); g.fill(); } }
    while (leafAt < tree.leaves.length && t >= tree.leaves[leafAt].start + .06) leaf(d, tree.leaves[leafAt++], 1);
    for (let i = leafAt; i < tree.leaves.length; i++) { const l = tree.leaves[i]; if (l.start > t) break; leaf(g, l, clamp((t - l.start) / .06)); }
    g.setTransform(1, 0, 0, 1, 0, 0);
    for (const s of sparks) { const y = (s.y - time * s.v) % 1, a = (.35 + .45 * Math.sin(time * 1.7 + s.p)) ; if (a <= 0) continue; g.fillStyle = `rgb(255 222 150 / ${a})`; g.beginPath(); g.arc((s.x + Math.sin(time * .4 + s.p) * .03) * canvas.width, (y < 0 ? y + 1 : y) * canvas.height, s.s * px, 0, 6.3); g.fill(); }
    glow *= .96;
  }
  const redraw = () => { d.setTransform(1, 0, 0, 1, 0, 0); d.clearRect(0, 0, done.width, done.height); limbAt = leafAt = 0; };
  size();
  addEventListener('resize', () => { const again = place; size(); if (again) { [foot, tall] = again(); redraw(); if (still) frame(performance.now()); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && alive) { cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); } });
  let place = null;
  return {
    /** Grows the tree. `where` gives its foot and height in screen pixels, and is asked again when the screen turns. */
    grow(where, seconds, stand = false) { still = stand; place = where; [foot, tall] = where(); span = seconds; began = performance.now() - (stand ? 1e6 : 0); redraw(); cancelAnimationFrame(raf); alive = true; canvas.hidden = false; raf = requestAnimationFrame(frame); },
    move() { if (!place || !alive) return; const [f, h] = place(); if (Math.abs(h - tall) + Math.abs(f[0] - foot[0]) + Math.abs(f[1] - foot[1]) < 2) return; foot = f; tall = h; redraw(); if (still) frame(performance.now()); },
    pulse() { glow = 1; },
    stop() { alive = false; place = null; cancelAnimationFrame(raf); canvas.hidden = true; },
  };
}
