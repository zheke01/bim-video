#!/usr/bin/env node
// Synthesizes the sound-design track (48 kHz stereo WAV) from the film's event frames. Seeded noise only, so it
// reproduces byte for byte. Usage: node audio/sfx.mjs out/sfx.wav
import fs from 'node:fs';

const SR = 48000, FPS = 30, FRAMES = 3300, N = Math.ceil((FRAMES / FPS) * SR);
const L = new Float32Array(N), R = new Float32Array(N);
let seed = 20261202;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; // mulberry32
const at = (f) => Math.round((f / FPS) * SR);
const add = (i, v, pan = 0) => { if (i >= 0 && i < N) { L[i] += v * (1 - Math.max(0, pan)); R[i] += v * (1 + Math.min(0, pan)); } };

function click(f, freq = 2200, gain = 0.25, pan = 0) {
  const s = at(f);
  for (let i = 0; i < SR * 0.04; i++) add(s + i, gain * Math.sin((2 * Math.PI * freq * i) / SR) * Math.exp(-i / (SR * 0.006)), pan);
}
function tick(f, gain = 0.06) {
  const s = at(f);
  let lp = 0;
  for (let i = 0; i < SR * 0.012; i++) { const n = rnd() * 2 - 1; lp += 0.5 * (n - lp); add(s + i, gain * (n - lp) * Math.exp(-i / (SR * 0.002))); }
}
function whoosh(f0, f1, gain = 0.18, rising = true, pan = 0) {
  const s = at(f0), len = at(f1) - s;
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / len, cut = rising ? 0.02 + 0.25 * t : 0.27 - 0.25 * t;
    lp += cut * ((rnd() * 2 - 1) - lp);
    add(s + i, gain * lp * Math.sin(Math.PI * t) ** 1.5 * 3, pan * (t * 2 - 1));
  }
}
function whip(B, gain = 0.2) { // bright noise swept up then down across the 14-frame window centred on a beat boundary
  const s = at(B - 7), len = at(B + 7) - s;
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / len, cut = 0.15 + 0.6 * Math.sin(Math.PI * t), n = rnd() * 2 - 1;
    lp += cut * (n - lp);
    add(s + i, gain * (n - lp) * Math.sin(Math.PI * t) ** 1.2 * 2.2, 0.5 * (t * 2 - 1)); // highpassed: bright
  }
}
function swell(f0, f1, gain = 0.12) { // the title glow: a warm tone stack rising into the hit
  const s = at(f0), len = at(f1) - s;
  for (let i = 0; i < len; i++) {
    const t = i / len, tt = i / SR, e = t * t * (1 - 0.15 * t);
    add(s + i, gain * e * (Math.sin(2 * Math.PI * 220 * (1 + 0.5 * t) * tt) + 0.5 * Math.sin(2 * Math.PI * 330 * (1 + 0.5 * t) * tt) + 0.3 * Math.sin(2 * Math.PI * 440 * tt)));
  }
}
function thud(f, gain = 0.6) { // the seal landing
  const s = at(f);
  let ph = 0;
  for (let i = 0; i < SR * 0.45; i++) { const fr = 40 + 60 * Math.exp(-i / (SR * 0.04)); ph += (2 * Math.PI * fr) / SR; add(s + i, gain * Math.sin(ph) * Math.exp(-i / (SR * 0.12))); }
  click(f, 900, 0.18);
}
function knock(f, gain = 0.55) { // a denial: one hard, dry stop, then nothing
  const s = at(f);
  for (let i = 0; i < SR * 0.18; i++) {
    const e = Math.exp(-i / (SR * 0.03));
    add(s + i, gain * e * (0.7 * Math.sin((2 * Math.PI * 140 * i) / SR) + 0.3 * (rnd() * 2 - 1) * Math.exp(-i / (SR * 0.004))));
  }
}
function chime(f, gain = 0.16, base = 880) { // a verified allow
  const s = at(f);
  for (let i = 0; i < SR * 0.9; i++) {
    const e = Math.exp(-i / (SR * 0.25)), t = i / SR;
    add(s + i, gain * e * (Math.sin(2 * Math.PI * base * t) + 0.5 * Math.sin(2 * Math.PI * base * 1.5 * t) + 0.25 * Math.sin(2 * Math.PI * base * 2.01 * t)), 0.2);
  }
}
function glitch(f0, f1, gain = 0.12) { const s = at(f0), e = at(f1); for (let i = s; i < e; i++) add(i, gain * (rnd() > 0.5 ? 1 : -1) * ((i >> 6) % 3 === 0 ? 1 : 0)); }

// Bed: a quiet pulse at 120 bpm with a low pad. It ducks to silence for 1.2 s after each denial: silence is the denial sound.
const DENY = [1756, 2086, 2556, 2880];
function bed() {
  const beat = SR / 2;
  for (let i = 0; i < N; i++) {
    const f = (i / SR) * FPS;
    const quiet = DENY.some((d) => f >= d && f < d + 36) ? 0 : DENY.some((d) => f >= d + 36 && f < d + 60) ? (f - DENY.find((d) => f >= d + 36 && f < d + 60) - 36) / 24 : 1;
    const end = f > 3240 ? Math.max(0, (3300 - f) / 60) : 1, start = Math.min(1, f / 30);
    const g = quiet * end * start;
    const k = i % beat, kick = Math.sin(2 * Math.PI * (50 + 80 * Math.exp(-k / (SR * 0.03))) * (k / SR)) * Math.exp(-k / (SR * 0.11));
    const t = i / SR, pad = Math.sin(2 * Math.PI * 55 * t) * 0.5 + Math.sin(2 * Math.PI * 82.4 * t) * 0.3 + Math.sin(2 * Math.PI * 110 * t) * 0.15;
    const lfo = 0.6 + 0.4 * Math.sin(2 * Math.PI * t / 8);
    add(i, g * (0.16 * kick + 0.05 * pad * lfo));
  }
}

bed();
// whips: one at every beat boundary, 14 frames centred on the cut
[240, 600, 1140, 1500, 1950, 2340, 2700, 3000].forEach((B) => whip(B));
// b1: title glow swell into a low hit, then the problem lands
swell(0, 16, 0.14); thud(16, 0.5); chime(18, 0.1, 440);
click(70, 1500); click(76, 1400);
[116, 128, 140, 152, 164].forEach((f, i) => click(f, 1500 + i * 180, 0.22, 0.4));
// b2
for (let f = 246; f < 344; f += 2) tick(f, 0.05);
click(352, 1300); whoosh(356, 376, 0.1);
[395, 417, 439, 461, 483].forEach((f, i) => click(f, 1500 + i * 180, 0.22));
whoosh(512, 555, 0.22, false); thud(555, 0.7);
for (let f = 556; f < 594; f += 2) tick(f, 0.035);
// b3
for (let i = 0; i < 12; i++) click(606 + i * 8, 2600, 0.08, -0.4);
[[640, 680], [750, 790]].forEach(([s, a]) => { whoosh(s, a + 10, 0.2, true, 0.6); chime(a); });
for (let f = 720; f < 1080; f += 30) click(f, 1800, 0.06, -0.3);
glitch(900, 906); click(930, 700, 0.15);
// b4
for (let f = 1150; f < 1348; f += 2) tick(f, 0.035);
chime(1378, 0.18, 660); chime(1384, 0.12, 990);
// b5 – b7: same denial sound every time; the repetition is the argument
[[1700, 1756], [2030, 2086], [2500, 2556]].forEach(([s, d]) => { whoosh(s, d, 0.18, true, 0.5); knock(d); });
// b7 revoke
chime(2380, 0.12, 440); whoosh(2380, 2440, 0.14); click(2440, 500, 0.25);
// b8
for (let i = 0; i < 6; i++) click(2730 + i * 8, 1200 + i * 120, 0.18);
chime(2776, 0.15);
glitch(2840, 2846, 0.18); knock(2880, 0.6);
// b9
swell(3000, 3016, 0.14); thud(3016, 0.45); chime(3018, 0.12, 523);
[3036, 3070, 3110, 3150, 3190, 3230].forEach((f) => click(f, 1700, 0.12));

// write 16-bit stereo WAV with a peak limiter
let peak = 0; for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
const k = peak > 0.89 ? 0.89 / peak : 1;
const buf = Buffer.alloc(44 + N * 4);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
buf.write('data', 36); buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) { buf.writeInt16LE(Math.round(L[i] * k * 32767), 44 + i * 4); buf.writeInt16LE(Math.round(R[i] * k * 32767), 46 + i * 4); }
fs.writeFileSync(process.argv[2] ?? 'out/sfx.wav', buf);
console.log(`sfx: ${(N / SR).toFixed(2)}s, peak ${peak.toFixed(2)} -> limited x${k.toFixed(2)}`);
