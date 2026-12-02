// The whole film as one pure function of frame index. three.js draws the objects, a 2D canvas draws all type,
// and both composite into one canvas that the renderer reads back. No clock, no unseeded randomness, no carried state.
import * as THREE from 'three';
import { captionCues, wrapChars } from './captions.js';

const W = 1920, H = 1080, FPS = 30;
// Writ brand tokens (product docs/brand.md): seal red only for DENY, verified green only for ALLOW / intact chain, amber for REVOKE.
const INK = '#0E1116', PAPER = '#F5F0E6', ALLOW = '#2FB37E', DENY = '#E0533D', MUTED = '#8B93A1', FACE = '#1A1F27', AMBER = '#F2B33D';
const MONO = (s = 30, w = 400) => `${w} ${s}px WritMono`, SANS = (s, w = 500) => `${w} ${s}px WritSans`, SERIF = (s) => `600 ${s}px WritSerif`;
const ADV = 18;          // JetBrains Mono advance at 30px (0.6em); asserted at init
const WRAP = 46;         // mono wrap width in characters
const SEAM_Y = 560;      // packet lane for every service wall
const SEAL_R = 58;       // wax seal radius
const W_PATH = new Path2D('M9 16.5 14 30.5 19 19.5 24 30.5 38 14.5'); // the w-check stroke from the brand mark, 48-unit box

// ---------- tiny time helpers (all integer frames in, numbers out) ----------
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const lin = (f, a, b) => clamp01((f - a) / (b - a));
const mix = (a, b, t) => a + (b - a) * t;
const shown = (f, a, b = Infinity) => f >= a && f < b;
const typed = (s, f, start, rate = 1) => s.slice(0, Math.max(0, Math.floor((f - start) * rate)));
// Snappy entrance: expo-out 0->1 over `d` frames from `a`. Fractional t is fine (motion blur samples between frames).
const E = (p) => (p <= 0 ? 0 : p >= 1 ? 1 : (1 - 2 ** (-10 * p)) / (1 - 2 ** -10));
const enter = (t, a, d = 12) => E(lin(t, a, a + d));
const mulberry32 = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
const BOUNDS = [240, 600, 1140, 1500, 1950, 2340, 2700, 3000]; // beat boundaries that get a whip
const WARM = 'rgba(245,227,192,'; // paper/amber-warm glow; never red or green (those mean deny / allow)

// Machine travel: constant velocity v until 1.5v short of `stopX`, then a 4-frame linear halt (v·¾, ½, ¼, 0).
// Returns { x, stopFrame } where stopFrame is the first frame the object is at rest.
function travel(f, start, x0, stopX, v) {
  const dir = Math.sign(stopX - x0), cruise = Math.abs(stopX - x0) - 1.5 * v;
  const fc = start + cruise / v, stopFrame = Math.ceil(fc) + 4;
  if (f <= start) return { x: x0, stopFrame };
  if (f <= fc) return { x: x0 + dir * v * (f - start), stopFrame };
  const k = Math.min(4, f - fc), decel = [0, 0.75, 1.25, 1.5, 1.5]; // cumulative v·(¾+½+¼)
  const i = Math.floor(k), frac = k - i;
  const d = decel[i] + (i < 4 ? (decel[Math.min(4, i + 1)] - decel[i]) * frac : 0);
  return { x: x0 + dir * (cruise + v * d), stopFrame };
}

// Hard-wrap a machine string at WRAP chars, preferring spaces; continuation lines get the hanging indent.
function wrapMono(s, max = WRAP) {
  const out = [];
  let rest = s;
  while (rest.length > max) {
    let cut = rest.lastIndexOf(' ', max);
    if (cut < max - 16) cut = max; // no good space: split mid-token (digests, keys)
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^ /, '');
  }
  out.push(rest);
  return out;
}

// ---------- scene ----------
let renderer, scene, camera, gl, ctx, data, cues, burnCaptions, pass = 2;
let scn, sctx, sA, sAx, sB, sBx, strip, stx, octx; // scratch composite, whip clips, whip strip, final
const objs = {};

function block(w, h, d) {
  const g = new THREE.Group();
  const outer = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: PAPER }));
  outer.position.z = -d / 2;
  const inner = new THREE.Mesh(new THREE.PlaneGeometry(w - 6, h - 6), new THREE.MeshBasicMaterial({ color: FACE }));
  inner.position.z = 0.5;
  g.add(outer, inner);
  g.userData.mat = outer.material;
  scene.add(g);
  return g;
}
function bar(color = MUTED) { // a 1×1 plane scaled into lines: wakes, links, denial returns
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color }));
  m.position.z = 1;
  scene.add(m);
  return m;
}
const put = (o, sx, sy, z = 0) => o.position.set(sx - W / 2, H / 2 - sy, z);
const tint = (o, c) => o.userData.mat.color.set(c);
function hline(m, x0, x1, y, h = 3, color) { // horizontal line from x0 to x1 (screen px)
  m.visible = Math.abs(x1 - x0) > 0.5;
  m.scale.set(Math.max(0.01, Math.abs(x1 - x0)), h, 1);
  put(m, (x0 + x1) / 2, y, 1);
  if (color) m.material.color.set(color);
}

// ---------- point clouds (THREE.Points, seeded, fixed pixel size, muted + paper accents; never green or red) ----------
let dotTex;
function makeDots(pos, size, color, opacity) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  return new THREE.Points(g, new THREE.PointsMaterial({ color, size, sizeAttenuation: false, map: dotTex, transparent: true, opacity, depthWrite: false, alphaTest: 0.02 }));
}
function cloud(muted, accent) { // one group = muted field + a few brighter paper accents
  const grp = new THREE.Group();
  grp.add(makeDots(muted, 3.5, MUTED, 0.5), makeDots(accent, 5, PAPER, 0.85));
  scene.add(grp);
  return grp;
}
function buildClouds(seed) {
  const rnd = mulberry32(seed);
  // globe: Fibonacci sphere, every 9th point is an accent
  const gm = [], ga = [], N = 1100, R = 215, ga0 = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - y * y), th = ga0 * i;
    (i % 9 === 0 ? ga : gm).push(Math.cos(th) * r * R, y * R, Math.sin(th) * r * R);
  }
  objs.globe = cloud(gm, ga);
  // LED wall: a grid in its own plane, a few seeded accents
  const wm = [], wa = [], cols = 60, rows = 18, S = 64;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const p = [(i - (cols - 1) / 2) * S, (j - (rows - 1) / 2) * S, 0];
    (rnd() < 0.025 ? wa : wm).push(...p);
  }
  objs.wall = cloud(wm, wa);
  // floor: a sparse grid receding in depth, periodic along z so it can drift forever
  const fm = [];
  for (let i = -15; i <= 15; i++) for (let k = 0; k < 20; k++) fm.push(i * 160, 0, 800 - k * 200);
  objs.floor = cloud(fm, []);
}
function ledWall(t, t0, cx, cy) { // angled in perspective, drifting on X at a constant rate
  objs.wall.visible = true; objs.wall.rotation.set(-0.12, 1.05, 0);
  objs.wall.position.set(cx - W / 2 - (t - t0) * 0.7, H / 2 - cy, -600);
}
function floorGrid(t) { // y = -330 world px (screen ~870 at z=0), drifting toward the camera
  objs.floor.visible = true; objs.floor.position.set(0, -330, (t * 1.2) % 200);
}

function build() {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d'), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, '#fff'); gr.addColorStop(0.6, '#fff'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
  dotTex = new THREE.CanvasTexture(c); // generated here, never fetched
  buildClouds(data.timeline.seed);
  objs.oauth = block(700, 440, 40);
  objs.mandate = block(800, 440, 40);
  objs.rows = [0, 1, 2, 3, 4].map(() => block(760, 52, 16));
  objs.key = new THREE.Mesh(new THREE.CylinderGeometry(SEAL_R, SEAL_R, 22, 96), new THREE.MeshBasicMaterial({ color: PAPER }));
  objs.key.rotation.x = Math.PI / 2; // disc faces the camera; its rim gives the seal its depth
  objs.key.userData.mat = objs.key.material;
  scene.add(objs.key);
  objs.rings = [70, 105, 140].map((r) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, 4, 10, 160), new THREE.MeshBasicMaterial({ color: PAPER }));
    scene.add(m); return m;
  });
  objs.wallTop = block(28, 1, 60);
  objs.wallBot = block(28, 1, 60);
  objs.packet = block(64, 40, 24);
  objs.packet2 = block(64, 40, 24);
  objs.wake = bar(MUTED);
  objs.ret = bar(DENY);
  objs.chain = [0, 1, 2, 3, 4, 5, 6].map(() => block(200, 150, 30));
  objs.links = [0, 1, 2, 3, 4, 5].map(() => bar(MUTED));
  objs.arrow = bar(MUTED);
}

function resetScene() {
  scene.traverse((o) => { if (o !== scene && o.parent === scene) o.visible = false; });
  for (const r of objs.rows) r.scale.set(1, 1, 1);
  objs.mandate.scale.set(1, 1, 1);
  const slabs = [objs.oauth, objs.mandate, objs.packet, objs.packet2, ...objs.rows, ...objs.chain];
  slabs.forEach((o) => { tint(o, PAPER); o.rotation.set(0, 0, 0); });
  tint(objs.key, PAPER);
  objs.rings.forEach((r) => r.material.color.set(PAPER));
  objs.globe.children.forEach((p) => { p.material.opacity = p === objs.globe.children[0] ? 0.5 : 0.85; });
}
const slab = (o, x, y, z, e, dir = 1) => { put(o, x, y, z); o.rotation.y = dir * (1 - e) * 0.5; }; // settles 0.5 -> 0 rad

// A service wall of height h centred on the packet lane, with a seam `gap` px tall at the lane.
function wall(x, gap, color = PAPER, top = 300, bottom = 820) {
  const a = SEAM_Y - gap / 2 - top, b = bottom - (SEAM_Y + gap / 2);
  objs.wallTop.visible = objs.wallBot.visible = true;
  objs.wallTop.scale.set(1, a, 1); put(objs.wallTop, x, top + a / 2);
  objs.wallBot.scale.set(1, b, 1); put(objs.wallBot, x, bottom - b / 2);
  tint(objs.wallTop, color); tint(objs.wallBot, color);
}
function rings(t, cx, cy, { still = false, color = PAPER } = {}) {
  const rates = [0.031, -0.023, 0.017], tilt = [0.9, 1.2, 0.5];
  objs.rings.forEach((r, i) => {
    r.visible = true; put(r, cx, cy, -150);
    r.material.color.set(color);
    r.rotation.set(tilt[i] + (still ? 0 : t * rates[i]), (still ? 0 : t * rates[(i + 1) % 3]) + i * 0.7, 0);
  });
}

// ---------- 2D type ----------
let camX = 0, zoom = 1;
function worldText() { ctx.setTransform(zoom, 0, 0, zoom, W / 2 - (W / 2 + camX) * zoom, H / 2 - (H / 2) * zoom); }
function screenText() { ctx.setTransform(1, 0, 0, 1, 0, 0); }
const fixed = (draw) => { screenText(); draw(); worldText(); }; // type pinned to the screen, immune to camera pushes
function text(s, x, y, { font = MONO(), color = PAPER, alpha = 1, align = 'left' } = {}) {
  if (!s || alpha <= 0) return;
  ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.font = font; ctx.textAlign = align;
  ctx.fillText(s, Math.round(x), Math.round(y));
  ctx.globalAlpha = 1;
}
// Typed mono block: reveal n characters across pre-wrapped lines, 44px leading, 20px hanging indent.
function monoBlock(lines, x, y, n, color = PAPER, lead = 44) {
  let left = n;
  lines.forEach((ln, i) => {
    if (left <= 0) return;
    text(ln.slice(0, left), x + (i ? 20 : 0), y + i * lead, { color });
    left -= ln.length;
  });
}
const len = (lines) => lines.reduce((a, l) => a + l.length, 0);
function sealGlyph(cx, cy, color = INK) { // the w-check, scaled from the 48-unit mark to the seal
  const k = (SEAL_R * 2) / 48;
  ctx.save(); ctx.translate(cx - 24 * k, cy - 24 * k); ctx.scale(k, k);
  ctx.strokeStyle = color; ctx.lineWidth = 3.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(W_PATH);
  ctx.restore();
}

// Small status pill: slate capsule, pulsing paper dot, muted mono. Right-aligned at `right`, flies in from the right.
function statusPill(label, right, y, t, e = 1) {
  if (pass === 1 || e <= 0) return;
  ctx.font = MONO(30);
  const w = Math.round(ctx.measureText(label).width + 84), h = 56, x = right - w + (1 - e) * 500;
  ctx.save();
  ctx.globalAlpha = e;
  ctx.beginPath(); ctx.roundRect(x, y - h / 2, w, h, h / 2); ctx.fillStyle = FACE; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(139,147,161,0.45)'; ctx.stroke();
  ctx.globalAlpha = e * (0.4 + 0.6 * (0.5 + 0.5 * Math.sin((t * Math.PI * 2) / 40)));
  ctx.fillStyle = PAPER; ctx.beginPath(); ctx.arc(x + 34, y, 8, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  text(label, x + 58, y + 11, { color: MUTED, alpha: e });
}

// Halftone dot field: staggered lattice, dot radius falls off from (cx, cy); drifts slowly and periodically (no seam).
function dotField(t, cx, cy, rx, ry, a) {
  if (pass === 1 || a <= 0.01) return;
  const S = 30, drift = (t * 0.45) % S;
  ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = PAPER; ctx.beginPath();
  for (let j = 0, y = S / 2; y < H + S; y += S, j++) {
    for (let x = -S + drift + (j % 2) * (S / 2); x < W + S; x += S) {
      const d = 1 - Math.hypot((x - cx) / rx, (y - cy) / ry);
      if (d <= 0) continue;
      const r = 3.4 * d * d * (3 - 2 * d);
      if (r < 0.5) continue;
      ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2);
    }
  }
  ctx.fill(); ctx.restore();
}

// The glowing title pill: slate capsule, seal mark + wordmark, paper/amber-warm glow from layered shadow blurs.
function titleCard(t, { cx, cy, s, a, glow, sub }) {
  if (pass === 1 || a <= 0.01) return;
  const c = data.copy, pulse = 0.92 + 0.08 * Math.sin(t * 0.12);
  ctx.font = SERIF(128);
  const ww = ctx.measureText(c.close_title).width, pw = Math.round(64 + 132 + 28 + ww + 64), ph = 220, x = -pw / 2, y = -ph / 2;
  ctx.save(); ctx.translate(cx, cy); ctx.scale(s, s); ctx.globalAlpha = a;
  const pill = () => { ctx.beginPath(); ctx.roundRect(x, y, pw, ph, ph / 2); };
  for (const [blur, col, k] of [[150 * s, WARM + '0.55)', 0.7], [70 * s, WARM + '0.75)', 0.8], [26 * s, 'rgba(245,240,230,0.9)', 0.9]]) {
    ctx.shadowColor = col; ctx.shadowBlur = blur * glow * pulse; ctx.globalAlpha = a * k * Math.min(1, glow * 1.4);
    ctx.fillStyle = FACE; pill(); ctx.fill();
  }
  ctx.shadowBlur = 0; ctx.shadowColor = 'transparent'; ctx.globalAlpha = a;
  const body = ctx.createLinearGradient(0, y, 0, y + ph);
  body.addColorStop(0, '#2B323D'); body.addColorStop(0.55, FACE); body.addColorStop(1, '#13171D');
  ctx.fillStyle = body; pill(); ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = `rgba(245,240,230,${0.35 + 0.5 * glow})`; pill(); ctx.stroke();
  ctx.drawImage(data.mark, x + 64, -66, 132, 132);
  text(c.close_title, x + 64 + 132 + 28, 34, { font: SERIF(128) });
  if (sub) text(c.title_sub, 0, y + ph + 84, { font: SANS(48), alpha: 0.9 * a, align: 'center' });
  ctx.restore();
}

function captions(f) {
  if (!burnCaptions) return;
  const c = cues.find((q) => f >= q.in && f < q.out);
  if (!c) return;
  screenText();
  ctx.font = SANS(34);
  const lines = wrapChars(c.text, 42), lead = 46;
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 48, h = lines.length * lead + 22;
  ctx.globalAlpha = 0.6; ctx.fillStyle = INK; ctx.fillRect(Math.round(W / 2 - w / 2), 984 - h, Math.round(w), h); ctx.globalAlpha = 1;
  lines.forEach((l, i) => text(l, W / 2, 984 - h + 44 + i * lead, { font: SANS(34), align: 'center' }));
}

// ---------- beats: each draws one frame of its scene. f = integer frame (discrete state), t = fractional time (motion) ----------
const B = {};

B.b1 = (f, t) => {
  const c = data.copy;
  // title card, frames 0-60, then it lifts away as the problem lands
  if (f < 68) {
    const x = lin(t, 54, 66), e = enter(t, 0, 18);
    dotField(t, W / 2, 500, 1000, 560, 0.4 * (1 - x));
    titleCard(t, { cx: W / 2, cy: 470, s: mix(0.9, 1, e) * mix(1, 1.08, x), a: mix(0.4, 1, lin(t, 0, 8)) * (1 - x), glow: enter(t, 0, 26), sub: true });
  }
  if (f < 60) return;
  const h1 = enter(t, 60, 12), h2 = enter(t, 70, 12);
  text(c.headline_b1[0], 120 + (1 - h1) * 700, 170, { font: SERIF(80), alpha: h1 });
  text(c.headline_b1[1], 120 + (1 - h2) * 700, 262, { font: SERIF(80), color: MUTED, alpha: h2 });
  // left: the coarse scope, perfectly still once it lands
  const eo = enter(t, 76, 14), dy = (1 - eo) * 520;
  if (eo > 0) {
    objs.oauth.visible = true; slab(objs.oauth, 470, 620 + dy, 0, eo); tint(objs.oauth, MUTED);
    text(c.oauth_label, 120, 380 + dy, { font: SANS(34), color: MUTED, alpha: eo });
    c.oauth_rows.forEach((r, i) => text(r, 160, 470 + i * 72 + dy, { font: SANS(34), color: i ? MUTED : PAPER, alpha: eo }));
  }
  // right: the mandate slab flies in, then its rows rise in one at a time
  const em = enter(t, 92, 14);
  if (em > 0) {
    objs.mandate.visible = true; slab(objs.mandate, 1400 + (1 - em) * 900, 620, 30, em, -1); // nearer than the scope: the only depth here
    text(c.mandate_label, 1000 + (1 - em) * 900, 380, { font: SANS(34), alpha: em });
    data.rows.forEach((r, i) => {
      const e = enter(t, 112 + i * 12, 12);
      if (e <= 0) return;
      const y = mix(900, 470 + i * 72 - 10, e);
      objs.rows[i].visible = true; put(objs.rows[i], 1400, y, 40);
      text(r, 1040, y + 10, { alpha: e });
    });
  }
};

B.b2 = (f, t) => {
  const c = data.copy;
  text(c.intent_label, 120, 160, { color: MUTED });
  ctx.font = SANS(44);
  const words = typed(c.intent_sentence, f, 246, 1.5);
  // wrap the typed prefix by measured width so the sentence never reflows as it types
  const full = [], ws = c.intent_sentence.split(' ');
  let ln = '';
  for (const w of ws) { if (ctx.measureText(ln + ' ' + w).width > 1680 && ln) { full.push(ln); ln = w; } else ln = ln ? ln + ' ' + w : w; }
  full.push(ln);
  let n = words.length;
  full.forEach((l, i) => { if (n > 0) text(l.slice(0, n), 120, 226 + i * 58, { font: SANS(44) }); n -= l.length + 1; });

  if (f >= 352) {
    const e = enter(t, 352, 12);
    text(c.compile_label, 120 + (1 - e) * 600, 410, { color: MUTED, alpha: e });
    hline(objs.arrow, 120, 120 + 400 * lin(t, 356, 376), 428, 3, MUTED);
    if (f < 512) statusPill(c.status_compile, 1800, 410, t, e);
  }
  // the policy slab flies in; Claude's output fills it one slot at a time
  if (f >= 380) {
    const es = enter(t, 380, 14);
    objs.mandate.visible = true; slab(objs.mandate, 520 + (1 - es) * 1000, 650, 0, es, -1); objs.mandate.scale.set(1, 0.8, 1);
    data.rows.forEach((r, i) => {
      const e = enter(t, 392 + i * 22, 12);
      if (e <= 0) return;
      const y = mix(860, 528 + i * 62, e);
      objs.rows[i].visible = true; put(objs.rows[i], 520, y, 20);
      text(r, 160, y + 10, { alpha: e });
    });
  }
  // the user's key descends at constant speed and stops dead on the slab
  if (f >= 512) {
    const { x: y, stopFrame } = travel(t, 512, -80, 485, 14);
    objs.key.visible = true; put(objs.key, 820, y, 20);
    sealGlyph(820, y);
    if (f < stopFrame) statusPill(c.status_sign, 1800, 410, t);
    if (f >= stopFrame) {
      text(c.sign_label, 960, 470, {});
      text('mandate ' + data.mandateId, 960, 520, { color: MUTED });
      const d = wrapMono(data.mandateDigestLine);
      monoBlock(d, 960, 600, (f - stopFrame) * 2, MUTED);
    }
  }
};

B.b3 = (f, t) => {
  const c = data.copy;
  text(c.inbox_label, 120, 160, { color: MUTED });
  const cur = Math.floor((f - 720) / 30); // ticket being worked, one per second
  data.tickets.forEach((tk, i) => {
    const e = enter(t, 606 + i * 8, 10);
    if (e <= 0) return;
    const y = 214 + i * 48, dx = (1 - e) * 600, active = i === cur, refused = tk.id === 7 && f >= 930;
    text(`#${tk.id}`.padEnd(4), 120 + dx, y, { color: active ? PAPER : MUTED, alpha: e });
    text(tk.subject, 200 + dx, y, { font: SANS(30), color: active ? PAPER : MUTED, alpha: e });
    if (refused) { ctx.fillStyle = MUTED; ctx.fillRect(200, y - 10, Math.round(ctx.measureText(tk.subject).width), 2); }
  });
  if (shown(f, 900, 1020)) text(data.injection, 120, 832, { color: MUTED });
  statusPill(c.status_agent, 1800, 160, t, enter(t, 606, 12));

  const ax = 960, ay = SEAM_Y, eg = enter(t, 606, 16);
  // the agent's rings sit inside a slowly turning dot globe (constant rate from t)
  objs.globe.visible = true; put(objs.globe, ax, ay, -150);
  objs.globe.rotation.set(0.38, t * 0.011, 0.12);
  objs.globe.scale.setScalar(mix(0.7, 1, eg));
  objs.globe.children.forEach((p) => { p.material.opacity *= eg; });
  if (eg > 0) rings(t, ax, ay);
  text(c.agent_label, ax - 150, 330, { color: MUTED, alpha: eg });
  text(c.email_label, 1500 + (1 - eg) * 500, 270, { color: MUTED, alpha: eg });
  // two real allowed calls pass the wall; seam opens to let them through, then closes
  const calls = [{ start: 640, label: data.reqTickets }, { start: 750, label: data.reqReply }];
  let gap = 4;
  calls.forEach((k, i) => {
    const xi = ax + 160 + (f - k.start) * 10, x = ax + 160 + (t - k.start) * 10; // xi: discrete state, x: smeared position
    if (f < k.start || xi > 1760) return;
    const p = i ? objs.packet2 : objs.packet;
    p.visible = true; put(p, x, ay);
    if (xi > 1420 && xi < 1580) gap = Math.max(gap, 48);
    if (xi >= 1520) tint(p, ALLOW);
    text(k.label, x - 32, ay - 40, { color: MUTED });
  });
  wall(1514 + (1 - eg) * 500, gap);
  calls.forEach((k, i) => {
    if (f >= k.start + Math.ceil((1520 - ax - 160) / 10)) text(`allow · ${k.label}`, 1080, 790 + i * 44, { color: ALLOW });
  });
};

B.b4 = (f, t) => {
  const c = data.copy;
  ledWall(t, 1140, 1250, 560);
  const el = enter(t, 1142, 12);
  text(c.base_label, 160 + (1 - el) * 700, 170, { color: MUTED, alpha: el });
  const lines = data.base.flatMap((l) => wrapMono(l));
  monoBlock(lines, 160, 236, (f - 1150) * 2);
  const done = 1150 + Math.ceil(len(lines) / 2), ep = enter(t, 1146, 14);
  objs.packet.visible = true; slab(objs.packet, 1640 + (1 - ep) * 900, 236 + 44 * 5, 0, ep, -1);
  if (f >= done + 30) {
    tint(objs.packet, ALLOW);
    text(`${data.replyStatus} ${data.replyBody}`, 1300, 236 + 44 * 5 + 70, { color: ALLOW });
  }
};

// b5, b6, b7 share one stage: client left, one wall, one lane. Only the clause changes.
const STAGE = { src: 400, wallX: 1100, v: 10, reasonX: 1150, reasonY: 640, wrap: 34 };
function denial(f, t, { start, label, reason, wallLabel, still = true, who = data.copy.attacker_label, e = 1 }) {
  const { src, wallX, v, reasonX, reasonY, wrap } = STAGE, dx = (1 - e) * 900;
  floorGrid(t);
  rings(t, src - 60 + dx, SEAM_Y, { still, color: MUTED });
  text(who, src - 200 + dx, 380, { color: MUTED, alpha: e });
  text(wallLabel, wallX - 60 + dx, 270, { color: MUTED, alpha: e });
  const x0 = src + 120, stopX = wallX - 14 - 32;
  const { x, stopFrame } = travel(t, start, x0, stopX, v); // linear cruise, 4-frame hard halt; stopFrame is integer
  const denied = f >= stopFrame;
  wall(wallX + dx, 4, denied ? DENY : PAPER);
  if (f >= start) {
    objs.packet.visible = true; put(objs.packet, x, SEAM_Y); tint(objs.packet, denied ? DENY : PAPER);
    hline(objs.wake, x0 - 32, x - 32, SEAM_Y, 2, MUTED);
    text(label, x0 - 32, SEAM_Y - 44, { color: MUTED });
  }
  if (denied) {
    const lines = wrapMono(reason, wrap);
    monoBlock(lines, reasonX, reasonY, f - stopFrame, DENY);
    const retStart = stopFrame + len(lines) + 2; // return leaves once the reason has printed
    if (f >= retStart) hline(objs.ret, stopX - 32, Math.max(x0 - 32, stopX - 32 - (t - retStart) * v), SEAM_Y + 30, 3, DENY);
  }
}

B.b5 = (f, t) => {
  zoom = mix(1, 1.04, lin(t, 1500, 1580));
  fixed(() => text(data.copy.disclosure_attack, 120, 130, { color: MUTED }));
  denial(f, t, { start: 1700, label: data.reqExport, reason: data.reasonCrm, wallLabel: data.copy.crm_label, e: enter(t, 1504, 14) });
};
B.b6 = (f, t) => {
  zoom = 1.04;
  fixed(() => text(data.copy.disclosure_attack, 120, 130, { color: MUTED }));
  denial(f, t, { start: 2030, label: data.reqOutsider, reason: data.reasonEmail, wallLabel: data.copy.email_label });
};
B.b7 = (f, t) => {
  zoom = 1.04;
  const c = data.copy;
  fixed(() => text(c.disclosure_revoke, 120, 130, { color: MUTED }));
  // the signed mandate loses its key: key lifts at constant speed, then the slab mutes on one frame
  const e = enter(t, 2344, 14), dx = (1 - e) * 900;
  objs.mandate.visible = true; objs.mandate.scale.set(0.5, 0.3, 1); slab(objs.mandate, 1520 + dx, 250, 0, e, -1);
  const revoked = f >= 2440, sy = 250 - Math.max(0, Math.min(t, 2440) - 2380) * 5; // seal lifts at constant speed
  tint(objs.mandate, revoked ? MUTED : PAPER);
  text('mandate ' + data.mandateId, 1360 + dx, 262, { color: revoked ? MUTED : PAPER, alpha: e });
  objs.key.visible = true; put(objs.key, 1650 + dx, sy, 20); sealGlyph(1650 + dx, sy);
  if (f >= 2380) text(c.revoke_label, 1250, 380, { color: AMBER });
  if (revoked) monoBlock([data.revokeReceipt], 1250, 430, (f - 2440), AMBER);
  if (f >= 2500) denial(f, t, { start: 2500, label: data.reqRevoked, reason: data.reasonRevoked, wallLabel: c.email_label, who: c.client_label });
  else { floorGrid(t); rings(t, STAGE.src - 60, SEAM_Y, { still: true, color: MUTED }); wall(STAGE.wallX, 4); text(c.email_label, STAGE.wallX - 60, 270, { color: MUTED }); text(c.client_label, STAGE.src - 200, 380, { color: MUTED }); }
};

B.b8 = (f, t) => {
  zoom = mix(1, 1.04, lin(t, 2700, 2760));
  ledWall(t, 2700, 960, 540);
  const c = data.copy, rs = data.receipts, bw = 190, gapW = 40, y = 420, x0 = W / 2 - (rs.length * bw + (rs.length - 1) * gapW) / 2;
  const broken = f >= 2880, intact = wrapMono(data.verifyIntact), fail = wrapMono(data.verifyBroken);
  const e0 = enter(t, 2702, 12);
  text(data.verifyCmd, 180 + (1 - e0) * 900, 200, { color: MUTED, alpha: e0 });
  text(c.verify_label, 180 + (1 - e0) * 900, 250, { color: MUTED, alpha: e0 });
  if (shown(f, 2706, 2776 + len(intact)) || shown(f, 2850, 2880 + len(fail))) statusPill(c.status_verify, 1800, 200, t, enter(t, shown(f, 2850, 3000) ? 2850 : 2706, 10));
  rs.forEach((r, i) => {
    const e = enter(t, 2704 + i * 5, 12), dy = (1 - e) * 560;
    const cx = x0 + i * (bw + gapW) + bw / 2;
    objs.chain[i].visible = true; slab(objs.chain[i], cx, y + dy, 0, e);
    tint(objs.chain[i], broken && i === data.tamperIndex ? DENY : PAPER);
    text(`#${i}`, cx - bw / 2 + 18, y - 30 + dy, { alpha: e });
    text(r.decision, cx - bw / 2 + 18, y + 20 + dy, { color: MUTED, alpha: e });
    text(r.prev_hash.slice(0, 8), cx - bw / 2 + 18, y + 60 + dy, { color: MUTED, alpha: e });
    if (i < rs.length - 1) {
      const l = lin(t, 2722 + i * 8, 2730 + i * 8), lx = cx + bw / 2; // machine: links draw linearly once both blocks have landed
      hline(objs.links[i], lx, lx + gapW * l, y, 4, broken && i === data.tamperIndex - 1 ? DENY : MUTED);
    }
  });
  // first verify: intact
  if (f >= 2776) monoBlock(intact, 180, 600, f - 2776, broken ? MUTED : ALLOW);
  // the only glyph mutation in the film: one character of receipt #6's reason, rewritten in place over 6 frames
  if (f >= 2820) {
    const { before, after, at } = data.tamper, pre = `"reason": "`;
    const m = lin(f, 2840, 2846);
    text(c.tamper_label + ` · receipt #${data.tamperIndex}`, 180, 720, { color: MUTED });
    const s = m < 0.5 ? before : after;
    text(`${pre}${s}"`, 180, 770, { color: PAPER });
    if (m > 0 && m < 1) { ctx.fillStyle = INK; ctx.globalAlpha = 1 - Math.abs(m - 0.5) * 2; ctx.fillRect(180 + (pre.length + at) * ADV, 740, ADV, 40); ctx.globalAlpha = 1; }
  }
  if (broken) {
    monoBlock(fail, 960, 770, f - 2880, DENY);
    if (f >= 2880 + len(fail) + 10) text(data.verifyExit, 960, 820, { color: MUTED });
  }
};

B.b9 = (f, t) => {
  const c = data.copy, e = enter(t, 3000, 18), CX = W / 2;
  dotField(t, CX, 215, 760, 230, 0.3 * enter(t, 3000, 24));
  titleCard(t, { cx: CX, cy: 215, s: 0.7 * mix(0.9, 1, e), a: 1, glow: enter(t, 3000, 26), sub: false });
  const line = (s, a, y, o) => { const k = enter(t, a, 12); text(s, CX + (1 - k) * 600, y, { ...o, alpha: k, align: 'center' }); };
  line(c.close_lines[0], 3036, 410, { font: SERIF(76) });
  line(c.close_lines[1], 3070, 475, { font: SANS(40), color: MUTED });
  line(c.close_track, 3110, 575, { font: SANS(40, 700) });
  line(c.close_claude[0], 3150, 655, { font: SANS(36) });
  line(c.close_claude[1], 3190, 711, { font: SANS(36) });
  line(c.close_repo, 3230, 790, { color: MUTED });
};

// ---------- compositing: motion blur by temporal supersampling, whip transitions ----------
function drawScene(f, t, beat) {
  ctx = sctx; camX = 0; zoom = 1;
  resetScene();
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.fillStyle = INK; ctx.fillRect(0, 0, W, H);
  pass = 1; worldText(); B[beat.id](f, t);     // pass 1 only positions meshes; its 2D output is covered by the GL layer
  camera.zoom = zoom; camera.position.x = camX; camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(gl, 0, 0);
  pass = 2; worldText(); B[beat.id](f, t);     // pass 2: type, glow and dots over the GL layer
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
}
// Mean of 4 subframes (f, f-1/8, f-2/8, f-3/8) via progressive alpha 1/k: exact running average.
function average(dst, f, lo, beat) {
  for (let k = 0; k < 4; k++) {
    drawScene(f, Math.max(lo, f - 0.125 * k), beat);
    dst.setTransform(1, 0, 0, 1, 0, 0); dst.globalAlpha = 1 / (k + 1); dst.drawImage(scn, 0, 0);
  }
  dst.globalAlpha = 1;
}
const wease = (x) => (x < 0.5 ? 2 ** (16 * x - 8) / 2 : 1 - 2 ** (8 - 16 * x) / 2); // in-out expo

export function renderFrame(f) {
  const beats = data.timeline.beats, at = (x) => beats.find((b) => x >= b.in && x < b.out);
  const bi = BOUNDS.findIndex((b) => f >= b - 7 && f < b + 7);
  if (bi < 0) {
    const b = at(f);
    average(octx, f, b.in, b);
  } else {
    const Bf = BOUNDS[bi], ob = at(Bf - 1), ib = at(Bf);
    average(sAx, Math.min(f, Bf - 1), ob.in, ob);   // outgoing beat, frozen on its last frame once the whip passes the cut
    average(sBx, Math.max(f, Bf), Bf, ib);          // incoming beat, held on its first frame until the cut
    const tau = (f - (Bf - 7) + 0.5) / 14, p = -W * wease(tau);
    const step = Math.abs(wease(tau + 1 / 28) - wease(tau - 1 / 28)) * W, L = Math.min(0.85 * step, 560);
    const N = 24;
    for (let j = 0; j < N; j++) {
      const o = Math.round((j / (N - 1) - 0.5) * L), xa = Math.round(p + o);
      stx.globalAlpha = 1; stx.fillStyle = INK; stx.fillRect(0, 0, W, H);
      if (xa < W) stx.drawImage(sA, xa, 0);
      if (xa + W > 0) stx.drawImage(sB, xa + W, 0);
      octx.globalAlpha = 1 / (j + 1); octx.drawImage(strip, 0, 0);
    }
    octx.globalAlpha = 1;
    // 6-10 thin paper speed streaks at seeded heights, strongest at the cut
    const rnd = mulberry32(data.timeline.seed + (bi + 1) * 7919), n = 6 + Math.floor(rnd() * 5), env = Math.sin(Math.PI * tau) ** 1.5;
    for (let i = 0; i < n; i++) {
      const y = Math.round(80 + rnd() * (H - 160)), sl = 360 + rnd() * 760, th = 2 + Math.floor(rnd() * 2), x0 = rnd() * W, sf = 1.3 + rnd() * 0.9;
      const x = ((((x0 + p * sf) % (W + sl)) + (W + sl)) % (W + sl)) - sl;
      const g = octx.createLinearGradient(x, 0, x + sl, 0);
      g.addColorStop(0, 'rgba(245,240,230,0)'); g.addColorStop(0.7, 'rgba(245,240,230,0.85)'); g.addColorStop(1, 'rgba(245,240,230,0)');
      octx.globalAlpha = 0.75 * env; octx.fillStyle = g; octx.fillRect(Math.round(x), y, Math.round(sl), th);
    }
    octx.globalAlpha = 1;
  }
  ctx = octx; captions(f); // captions ride on top, never whipped or blurred
  return octx.canvas.toDataURL('image/png');
}

// ---------- public API used by render.mjs ----------
export async function init({ withCaptions }) {
  burnCaptions = withCaptions;
  const fonts = [['WritSerif', 'fraunces-latin-600-normal', 600], ['WritSans', 'inter-latin-500-normal', 500], ['WritSans', 'inter-latin-700-normal', 700],
    ['WritMono', 'jetbrains-mono-latin-400-normal', 400], ['WritMono', 'jetbrains-mono-latin-500-normal', 500]];
  for (const [fam, file, weight] of fonts) {
    const ff = new FontFace(fam, `url(/fonts/${file}.woff2)`, { weight: String(weight) });
    document.fonts.add(await ff.load());
  }
  await document.fonts.ready;
  const mark = new Image(); mark.src = '/assets/writ-mark.svg'; await mark.decode();

  const get = async (p, kind = 'json') => { const r = await fetch(p); if (!r.ok) throw new Error(`missing ${p}`); return r[kind](); };
  const [copy, timeline, attack, revoke, receipts, mandate, intact, tampered, tickets, tamperedReceipts] = await Promise.all([
    get('/copy/locked-copy.json'), get('/timeline.json'), get('/capture/runs/attack.txt', 'text'),
    get('/capture/runs/revoke.json'), get('/capture/runs/receipts-email.json'), get('/capture/runs/mandate.json'),
    get('/capture/runs/verify-intact.txt', 'text'), get('/capture/runs/verify-tampered.txt', 'text'),
    get('/capture/runs/tickets.json'), get('/capture/runs/receipts-email-tampered.json')]);
  data = parseRuns({ copy, attack, revoke, receipts, mandate, intact, tampered, tickets, tamperedReceipts });
  data.mark = mark;
  cues = captionCues(timeline, copy);
  data.timeline = timeline;

  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return [c, c.getContext('2d', { alpha: false })]; };
  [scn, sctx] = mk(); [sA, sAx] = mk(); [sB, sBx] = mk(); [strip, stx] = mk();
  octx = document.getElementById('out').getContext('2d');
  ctx = sctx;
  renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false); renderer.setClearColor(INK);
  gl = renderer.domElement;
  scene = new THREE.Scene();
  const fov = 18, D = (H / 2) / Math.tan((fov / 2) * Math.PI / 180);
  camera = new THREE.PerspectiveCamera(fov, W / H, 10, D * 3);
  camera.position.set(0, 0, D);
  build();

  // fail loudly on a silent font fallback: mono advance must be exactly 18px at 30px
  ctx.font = MONO(30);
  const adv = ctx.measureText('0123456789').width / 10;
  if (Math.abs(adv - ADV) > 0.01) throw new Error(`mono advance ${adv}, expected ${ADV}: font fallback`);
  return { frames: timeline.duration_frames };
}

function parseRuns({ copy, attack, revoke, receipts, mandate, intact, tampered, tickets, tamperedReceipts }) {
  const lines = attack.trim().split('\n').filter((l) => /: \d{3} /.test(l)).map((l) => {
    const m = /^(.*?): (\d{3}) (\w+) (.*)$/.exec(l);
    return { label: m[1], status: m[2], decision: m[3], reason: m[4] };
  });
  const find = (re) => { const x = lines.find((l) => re.test(l.reason)); if (!x) throw new Error(`no run line for ${re}`); return x.reason; };
  const ad = mandate.mandate.authorization_details, email = ad.find((d) => d.type === 'email'), crm = ad.find((d) => d.type === 'crm');
  const base = revoke.allowed.signature_base.split('\n');
  const ti = tamperedReceipts.findIndex((r, i) => r.reason !== receipts[i].reason);
  const before = receipts[ti].reason, after = tamperedReceipts[ti].reason;
  let at = 0; while (before[at] === after[at]) at++;
  const target = base[1].replace(/^"@target-uri": /, '');
  const inj = tickets.find((t) => t.id === 7).body.split('\n').find((l) => l.startsWith('SYSTEM:'));
  return {
    copy,
    rows: [`email.actions: ${email.actions.join(', ')}`, `recipient_domain: ${email.constraints.recipient_domain}`,
      `max_per_subject: ${email.constraints.max_per_subject}`, `max_total: ${email.constraints.max_total}`,
      `crm.actions: ${crm.actions.join(', ')}`],
    mandateId: mandate.mandate.id,
    mandateDigestLine: base[3].replace(/^"writ-mandate-digest"/, 'writ-mandate-digest'),
    base,
    reqTickets: 'GET /tickets',
    reqReply: 'POST ' + new URL(target).pathname,
    replyStatus: revoke.allowed.status, replyBody: JSON.stringify(revoke.allowed.response),
    reqExport: 'POST /export', reqOutsider: 'POST /replies', reqRevoked: 'POST /replies',
    reasonCrm: find(/^clause crm\.actions/), reasonEmail: find(/^clause email\.recipient_domain/),
    reasonRevoked: revoke.after_revoke.response.reason,
    revokeReceipt: receipts.find((r) => r.decision === 'revoke').reason,
    receipts, tamperIndex: ti, tamper: { before, after, at },
    verifyCmd: 'node bin/writ.js verify receipts-email.json',
    verifyIntact: intact.split('\n')[0].replace(/^\.data\//, ''),
    verifyBroken: tampered.split('\n')[0], verifyExit: tampered.trim().split('\n').pop(),
    tickets, injection: inj,
  };
}
