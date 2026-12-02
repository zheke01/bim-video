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
let renderer, scene, camera, gl, ctx, data, cues, burnCaptions;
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

function build() {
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
  [objs.oauth, objs.mandate, objs.packet, objs.packet2, ...objs.rows, ...objs.chain].forEach((o) => tint(o, PAPER));
  tint(objs.key, PAPER);
  objs.rings.forEach((r) => r.material.color.set(PAPER));
}

// A service wall of height h centred on the packet lane, with a seam `gap` px tall at the lane.
function wall(x, gap, color = PAPER, top = 300, bottom = 820) {
  const a = SEAM_Y - gap / 2 - top, b = bottom - (SEAM_Y + gap / 2);
  objs.wallTop.visible = objs.wallBot.visible = true;
  objs.wallTop.scale.set(1, a, 1); put(objs.wallTop, x, top + a / 2);
  objs.wallBot.scale.set(1, b, 1); put(objs.wallBot, x, bottom - b / 2);
  tint(objs.wallTop, color); tint(objs.wallBot, color);
}
function rings(f, cx, cy, { still = false, color = PAPER } = {}) {
  const rates = [0.031, -0.023, 0.017], tilt = [0.9, 1.2, 0.5];
  objs.rings.forEach((r, i) => {
    r.visible = true; put(r, cx, cy, -150);
    r.material.color.set(color);
    r.rotation.set(tilt[i] + (still ? 0 : f * rates[i]), (still ? 0 : f * rates[(i + 1) % 3]) + i * 0.7, 0);
  });
}

// ---------- 2D type ----------
let camX = 0, zoom = 1;
function worldText() { ctx.setTransform(zoom, 0, 0, zoom, W / 2 - (W / 2 + camX) * zoom, H / 2 - (H / 2) * zoom); }
function screenText() { ctx.setTransform(1, 0, 0, 1, 0, 0); }
const fixed = (draw) => { screenText(); draw(); worldText(); }; // type pinned to the screen, immune to camera pushes
function text(s, x, y, { font = MONO(), color = PAPER, alpha = 1, align = 'left' } = {}) {
  if (!s) return;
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

// ---------- beats: each draws one frame of its scene from the global frame f ----------
const B = {};

B.b1 = (f) => {
  const c = data.copy;
  text(c.headline_b1[0], 120, 170, { font: SERIF(80) });
  if (f >= 36) text(c.headline_b1[1], 120, 262, { font: SERIF(80), color: MUTED });
  // left: the coarse scope, perfectly still from frame 30
  if (f >= 30) {
    objs.oauth.visible = true; put(objs.oauth, 470, 620); tint(objs.oauth, MUTED);
    text(c.oauth_label, 120, 380, { font: SANS(34), color: MUTED });
    c.oauth_rows.forEach((r, i) => text(r, 160, 470 + i * 72, { font: SANS(34), color: i ? MUTED : PAPER }));
  }
  // right: the mandate assembles one row at a time, linear, 24 frames per row
  if (f >= 60) {
    objs.mandate.visible = true; put(objs.mandate, 1400, 620, 30); // nearer than the scope: the only depth here
    text(c.mandate_label, 1000, 380, { font: SANS(34) });
    data.rows.forEach((r, i) => {
      const t = lin(f, 70 + i * 24, 70 + i * 24 + 20);
      if (t <= 0) return;
      const y = mix(900, 470 + i * 72 - 10, t);
      objs.rows[i].visible = true; put(objs.rows[i], 1400, y, 40);
      if (t >= 1) text(r, 1040, 470 + i * 72, {});
    });
  }
};

B.b2 = (f) => {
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
    text(c.compile_label, 120, 410, { color: MUTED });
    hline(objs.arrow, 120, 120 + 400 * lin(f, 356, 376), 428, 3, MUTED);
  }
  // the policy slab fills: Claude's output, one slot per 24 frames
  if (f >= 380) {
    objs.mandate.visible = true; put(objs.mandate, 520, 650); objs.mandate.scale.set(1, 0.8, 1);
    data.rows.forEach((r, i) => {
      const t = lin(f, 384 + i * 24, 384 + i * 24 + 20);
      if (t <= 0) return;
      objs.rows[i].visible = true; put(objs.rows[i], 520, mix(860, 528 + i * 62, t), 20);
      if (t >= 1) text(r, 160, 538 + i * 62, {});
    });
  }
  // the user's key descends at constant speed and stops dead on the slab
  if (f >= 512) {
    const { x: y, stopFrame } = travel(f, 512, -80, 485, 14);
    objs.key.visible = true; put(objs.key, 820, y, 20);
    sealGlyph(820, y);
    if (f >= stopFrame) {
      text(c.sign_label, 960, 470, {});
      text('mandate ' + data.mandateId, 960, 520, { color: MUTED });
      const d = wrapMono(data.mandateDigestLine);
      monoBlock(d, 960, 600, (f - stopFrame) * 2, MUTED);
    }
  }
};

B.b3 = (f) => {
  const c = data.copy;
  text(c.inbox_label, 120, 160, { color: MUTED });
  const cur = Math.floor((f - 720) / 30); // ticket being worked, one per second
  data.tickets.forEach((t, i) => {
    if (f < 606 + i * 8) return;
    const y = 214 + i * 48, active = i === cur, refused = t.id === 7 && f >= 900 + 30;
    text(`#${t.id}`.padEnd(4), 120, y, { color: active ? PAPER : MUTED });
    text(t.subject, 200, y, { font: SANS(30), color: active ? PAPER : MUTED });
    if (refused) { ctx.fillStyle = MUTED; ctx.fillRect(200, y - 10, Math.round(ctx.measureText(t.subject).width), 2); }
  });
  if (shown(f, 900, 1020)) text(data.injection, 120, 832, { color: MUTED });

  const ax = 960, ay = SEAM_Y;
  rings(f, ax, ay);
  text(c.agent_label, ax - 150, 330, { color: MUTED });
  text(c.email_label, 1500, 270, { color: MUTED });
  // two real allowed calls pass the wall; seam opens to let them through, then closes
  const calls = [{ start: 640, label: data.reqTickets }, { start: 750, label: data.reqReply }];
  let gap = 4;
  calls.forEach((k, i) => {
    const x = ax + 160 + (f - k.start) * 10;
    if (f < k.start || x > 1760) return;
    const p = i ? objs.packet2 : objs.packet;
    p.visible = true; put(p, x, ay);
    if (x > 1420 && x < 1580) gap = Math.max(gap, 48);
    if (x >= 1520) tint(p, ALLOW);
    text(k.label, x - 32, ay - 40, { color: MUTED });
  });
  wall(1514, gap);
  calls.forEach((k, i) => {
    if (f >= k.start + Math.ceil((1520 - ax - 160) / 10)) text(`allow · ${k.label}`, 1080, 790 + i * 44, { color: ALLOW });
  });
};

B.b4 = (f) => {
  const c = data.copy;
  text(c.base_label, 160, 170, { color: MUTED });
  const lines = data.base.flatMap((l) => wrapMono(l));
  monoBlock(lines, 160, 236, (f - 1150) * 2);
  const done = 1150 + Math.ceil(len(lines) / 2);
  objs.packet.visible = true; put(objs.packet, 1640, 236 + 44 * 5);
  if (f >= done + 30) {
    tint(objs.packet, ALLOW);
    text(`${data.replyStatus} ${data.replyBody}`, 1300, 236 + 44 * 5 + 70, { color: ALLOW });
  }
};

// b5, b6, b7 share one stage: client left, one wall, one lane. Only the clause changes.
const STAGE = { src: 400, wallX: 1100, v: 10, reasonX: 1150, reasonY: 640, wrap: 34 };
function denial(f, { start, label, reason, wallLabel, still = true, who = data.copy.attacker_label }) {
  const { src, wallX, v, reasonX, reasonY, wrap } = STAGE;
  rings(f, src - 60, SEAM_Y, { still, color: MUTED });
  text(who, src - 200, 380, { color: MUTED });
  text(wallLabel, wallX - 60, 270, { color: MUTED });
  const x0 = src + 120, stopX = wallX - 14 - 32;
  const { x, stopFrame } = travel(f, start, x0, stopX, v);
  const denied = f >= stopFrame;
  wall(wallX, 4, denied ? DENY : PAPER);
  if (f >= start) {
    objs.packet.visible = true; put(objs.packet, x, SEAM_Y); tint(objs.packet, denied ? DENY : PAPER);
    hline(objs.wake, x0 - 32, x - 32, SEAM_Y, 2, MUTED);
    text(label, x0 - 32, SEAM_Y - 44, { color: MUTED });
  }
  if (denied) {
    const lines = wrapMono(reason, wrap);
    monoBlock(lines, reasonX, reasonY, f - stopFrame, DENY);
    const retStart = stopFrame + len(lines) + 2; // return leaves once the reason has printed
    if (f >= retStart) hline(objs.ret, stopX - 32, Math.max(x0 - 32, stopX - 32 - (f - retStart) * v), SEAM_Y + 30, 3, DENY);
  }
}

B.b5 = (f) => {
  zoom = mix(1, 1.04, lin(f, 1500, 1580));
  fixed(() => text(data.copy.disclosure_attack, 120, 130, { color: MUTED }));
  denial(f, { start: 1700, label: data.reqExport, reason: data.reasonCrm, wallLabel: data.copy.crm_label });
};
B.b6 = (f) => {
  zoom = 1.04;
  fixed(() => text(data.copy.disclosure_attack, 120, 130, { color: MUTED }));
  denial(f, { start: 2030, label: data.reqOutsider, reason: data.reasonEmail, wallLabel: data.copy.email_label });
};
B.b7 = (f) => {
  zoom = 1.04;
  const c = data.copy;
  fixed(() => text(c.disclosure_revoke, 120, 130, { color: MUTED }));
  // the signed mandate loses its key: key lifts at constant speed, then the slab mutes on one frame
  objs.mandate.visible = true; objs.mandate.scale.set(0.5, 0.3, 1); put(objs.mandate, 1520, 250);
  const revoked = f >= 2440, sy = 250 - Math.max(0, Math.min(f, 2440) - 2380) * 5; // seal lifts at constant speed
  tint(objs.mandate, revoked ? MUTED : PAPER);
  text('mandate ' + data.mandateId, 1360, 262, { color: revoked ? MUTED : PAPER });
  objs.key.visible = true; put(objs.key, 1650, sy, 20); sealGlyph(1650, sy);
  if (f >= 2380) text(c.revoke_label, 1250, 380, { color: AMBER });
  if (revoked) monoBlock([data.revokeReceipt], 1250, 430, (f - 2440), AMBER);
  if (f >= 2500) denial(f, { start: 2500, label: data.reqRevoked, reason: data.reasonRevoked, wallLabel: c.email_label, who: c.client_label });
  else { rings(f, STAGE.src - 60, SEAM_Y, { still: true, color: MUTED }); wall(STAGE.wallX, 4); text(c.email_label, STAGE.wallX - 60, 270, { color: MUTED }); text(c.client_label, STAGE.src - 200, 380, { color: MUTED }); }
};

B.b8 = (f) => {
  zoom = mix(1, 1.04, lin(f, 2700, 2760));
  const c = data.copy, rs = data.receipts, bw = 190, gapW = 40, y = 420, x0 = W / 2 - (rs.length * bw + (rs.length - 1) * gapW) / 2;
  const broken = f >= 2880;
  text(data.verifyCmd, 180, 200, { color: MUTED });
  text(c.verify_label, 180, 250, { color: MUTED });
  rs.forEach((r, i) => {
    const cx = x0 + i * (bw + gapW) + bw / 2;
    objs.chain[i].visible = true; put(objs.chain[i], cx, y);
    tint(objs.chain[i], broken && i === data.tamperIndex ? DENY : PAPER);
    text(`#${i}`, cx - bw / 2 + 18, y - 30, {});
    text(r.decision, cx - bw / 2 + 18, y + 20, { color: MUTED });
    text(r.prev_hash.slice(0, 8), cx - bw / 2 + 18, y + 60, { color: MUTED });
    if (i < rs.length - 1) {
      const t = lin(f, 2706 + i * 10, 2714 + i * 10), lx = cx + bw / 2;
      hline(objs.links[i], lx, lx + gapW * t, y, 4, broken && i === data.tamperIndex - 1 ? DENY : MUTED);
    }
  });
  // first verify: intact
  const intact = wrapMono(data.verifyIntact);
  if (f >= 2776) monoBlock(intact, 180, 600, f - 2776, broken ? MUTED : ALLOW);
  // the only glyph mutation in the film: one character of receipt #6's reason, rewritten in place over 6 frames
  if (f >= 2820) {
    const { before, after, at } = data.tamper, pre = `"reason": "`;
    const t = lin(f, 2840, 2846);
    text(c.tamper_label + ` · receipt #${data.tamperIndex}`, 180, 720, { color: MUTED });
    const s = t < 0.5 ? before : after;
    text(`${pre}${s}"`, 180, 770, { color: PAPER });
    if (t > 0 && t < 1) { ctx.fillStyle = INK; ctx.globalAlpha = 1 - Math.abs(t - 0.5) * 2; ctx.fillRect(180 + (pre.length + at) * ADV, 740, ADV, 40); ctx.globalAlpha = 1; }
  }
  if (broken) {
    const fail = wrapMono(data.verifyBroken);
    monoBlock(fail, 960, 770, f - 2880, DENY);
    if (f >= 2880 + len(fail) + 10) text(data.verifyExit, 960, 820, { color: MUTED });
  }
};

B.b9 = (f) => {
  const c = data.copy;
  const a = lin(f, 3006, 3030);
  ctx.globalAlpha = a; ctx.drawImage(data.mark, 120, 118, 132, 132); ctx.globalAlpha = 1;
  text(c.close_title, 280, 228, { font: SERIF(128), alpha: a });
  if (f >= 3036) text(c.close_lines[0], 120, 350, { font: SERIF(76) });
  if (f >= 3070) text(c.close_lines[1], 120, 410, { font: SANS(40), color: MUTED });
  if (f >= 3110) text(c.close_track, 120, 520, { font: SANS(40, 700) });
  if (f >= 3150) text(c.close_claude[0], 120, 600, { font: SANS(36) });
  if (f >= 3190) text(c.close_claude[1], 120, 656, { font: SANS(36) });
  if (f >= 3230) text(c.close_repo, 120, 760, { color: MUTED });
};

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

  const out = document.getElementById('out');
  ctx = out.getContext('2d');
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

export function renderFrame(f) {
  const beat = data.timeline.beats.find((b) => f >= b.in && f < b.out);
  camX = 0; zoom = 1;
  resetScene();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = INK; ctx.fillRect(0, 0, W, H);
  // beats draw type into ctx and position meshes; type is drawn after the GL layer below
  const draw = () => { worldText(); B[beat.id](f); };
  // pass 1: let the beat position meshes (type drawn to a scratch pass, then discarded)
  draw();
  camera.zoom = zoom; camera.position.x = camX; camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(gl, 0, 0);
  // pass 2: type over the GL layer
  draw();
  captions(f);
  return ctx.canvas.toDataURL('image/png');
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
