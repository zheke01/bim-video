#!/usr/bin/env node
// Mechanical guard for the Writ demo film: banned claims, caption size, timeline tiling.
// Not a substitute for the honesty-editor's read. Exit 1 on any failure.
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const quiet = process.argv.includes("--quiet");
const fail = [];
const warn = [];
const ok = [];

const read = (p) => JSON.parse(readFileSync(resolve(root, p), "utf8"));

if (!existsSync(resolve(root, "copy/locked-copy.json"))) {
  console.error("lint: copy/locked-copy.json missing");
  process.exit(1);
}
const copy = read("copy/locked-copy.json");
const timeline = existsSync(resolve(root, "timeline.json")) ? read("timeline.json") : null;

// ---------- 1. banned claims ----------
const BANNED = [
  [/\bcloudflare\b/i, "compatibility claim on a signature-only edge"],
  [/\bakamai\b/i, "compatibility claim on a signature-only edge"],
  [/\bkasada\b/i, "compatibility claim on a signature-only edge"],
  [/\bdatadome\b/i, "compatibility claim on a signature-only edge"],
  [/\bimplements?\s+rar\b/i, "overclaim: it is RAR-shaped, not RAR"],
  [/\brar[\s-]compliant\b/i, "overclaim: it is RAR-shaped, not RAR"],
  [/\bcompliant\s+with\s+rar\b/i, "overclaim: it is RAR-shaped, not RAR"],
  [/\bnew\s+protocol\b/i, "it is a format over RFC 9421, not a new protocol"],
  [/\bwe\s+invented\b/i, "it is a format over RFC 9421, not a new protocol"],
  [/\b(series\s+[a-e]|valuation|acquired|acquisition|patent)\b/i, "undated market fact"],
  [/\b\d+(\.\d+)?\s?(x|×)\s?(faster|cheaper|safer)\b/i, "unmeasured multiple"],
  [/[$€£]\s?\d/, "money figure that was not measured in this run"],
  [/\b\d+(\.\d+)?\s?(million|billion|bn)\b/i, "unmeasured quantity"],
  [/\b(100|99(\.\d+)?)\s?%\s?(safe|secure|guaranteed)\b/i, "absolute guarantee"],
];

// keys where an ellipsis is a deliberate elision of a real value, not a placeholder
const ELISION_OK = new Set(["signature_params"]);

function walk(node, path) {
  if (typeof node === "string") {
    for (const [re, why] of BANNED) {
      if (re.test(node)) fail.push(`${path}: banned (${why}) -> "${node}"`);
    }
    return;
  }
  if (Array.isArray(node)) return node.forEach((v, i) => walk(v, `${path}[${i}]`));
  if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) walk(v, `${path}.${k}`);
  }
}
walk(copy, "copy");
ok.push("banned-claim scan: copy deck");

// ---------- 2. captions ----------
const caps = copy.captions ?? {};
const beatSec = {};
for (const b of timeline?.beats ?? []) {
  for (const c of b.captions ?? []) beatSec[c] = (b.out - b.in) / (timeline.fps || 30);
}
for (const [key, text] of Object.entries(caps)) {
  if (text.length > 84) fail.push(`caption ${key}: ${text.length} chars, max 84 (2 x 42)`);
  const lines = text.split(/\s+/).reduce(
    (acc, w) => {
      const last = acc[acc.length - 1];
      if ((last + " " + w).trim().length <= 42) acc[acc.length - 1] = (last + " " + w).trim();
      else acc.push(w);
      return acc;
    },
    [""]
  );
  if (lines.length > 2) fail.push(`caption ${key}: wraps to ${lines.length} lines, max 2`);
  const dur = beatSec[key] ?? 4;
  const cps = text.length / dur;
  if (cps > 17) warn.push(`caption ${key}: ${text.length} chars over ${dur.toFixed(1)}s = ${cps.toFixed(0)} chars/s, reads fast`);
}
ok.push(`caption size: ${Object.keys(caps).length} cards`);

// ---------- 3. timeline tiling and references ----------
if (!timeline) {
  warn.push("timeline.json missing — tiling and caption references unchecked");
} else {
  const beats = [...(timeline.beats ?? [])].sort((a, b) => a.in - b.in);
  let cursor = 0;
  for (const b of beats) {
    if (b.in !== cursor) fail.push(`timeline: beat ${b.id} starts at ${b.in}, expected ${cursor}`);
    if (b.out <= b.in) fail.push(`timeline: beat ${b.id} has out <= in`);
    cursor = b.out;
    for (const c of b.captions ?? []) {
      if (!(c in caps)) fail.push(`timeline: beat ${b.id} cites unknown caption "${c}"`);
    }
    if (b.kind === "split" && (!b.motion || !b.capture)) {
      fail.push(`timeline: split beat ${b.id} needs both motion and capture`);
    }
    if (b.kind === "motion" && !b.motion) fail.push(`timeline: beat ${b.id} has no motion`);
    if (b.kind === "capture" && !b.capture) fail.push(`timeline: beat ${b.id} has no capture`);
  }
  if (cursor !== timeline.duration_frames) {
    fail.push(`timeline: last beat ends at ${cursor}, duration_frames is ${timeline.duration_frames}`);
  }
  if (timeline.duration_frames > 3600) {
    fail.push(`timeline: ${timeline.duration_frames} frames exceeds the 2:00 hard cap`);
  }
  ok.push(`timeline: ${beats.length} beats tile 0-${timeline.duration_frames}`);
}

// ---------- 4. machine strings must look real ----------
const machine = copy.machine_strings ?? {};
for (const [k, v] of Object.entries(machine)) {
  if (typeof v !== "string" || k === "source") continue;
  if (v.length > 60) warn.push(`machine string ${k}: ${v.length} chars, needs wrapping at 46`);
  const placeholder = /\.\.\.|…|todo|lorem|<.*>/i.test(v);
  if (!v.trim() || (placeholder && !ELISION_OK.has(k))) {
    fail.push(`machine string ${k} looks placeholder-ish: "${v}"`);
  }
}
ok.push("machine strings: present and within the wrap limit");

// ---------- 5. determinism: no clock or unseeded randomness under motion/ ----------
for (const f of readdirSync(resolve(root, "motion"))) {
  const src = readFileSync(resolve(root, "motion", f), "utf8");
  for (const bad of ["Math.random", "Date.now", "performance.now", "requestAnimationFrame"]) {
    if (src.includes(bad)) fail.push(`motion/${f}: uses ${bad}`);
  }
}
ok.push("motion/: no clock, no unseeded randomness");

// ---------- report ----------
if (!quiet) {
  for (const line of ok) console.log(`  ok    ${line}`);
  for (const line of warn) console.log(`  warn  ${line}`);
  for (const line of fail) console.log(`  FAIL  ${line}`);
}
if (fail.length) {
  console.error(`\nlint-copy: ${fail.length} failure(s)`);
  process.exit(1);
}
if (!quiet) console.log(`\nlint-copy: pass (${warn.length} warning(s))`);
