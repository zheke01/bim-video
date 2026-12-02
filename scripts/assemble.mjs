#!/usr/bin/env node
// Renders the full film twice (captioned + captions-free), encodes both masters, writes the .srt and MANIFEST.sha256.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import crypto from 'node:crypto';
import ffmpeg from 'ffmpeg-static';
import { captionCues, wrapChars } from '../motion/captions.js';

const timeline = JSON.parse(fs.readFileSync('timeline.json', 'utf8'));
const copy = JSON.parse(fs.readFileSync('copy/locked-copy.json', 'utf8'));
const last = timeline.duration_frames - 1, fps = timeline.fps;
const run = (cmd, args, env = {}) => execFileSync(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env } });

// SKIP_RENDER=1 re-runs encode/verify/srt/manifest on existing frames.
for (const [dir, captions] of process.env.SKIP_RENDER === '1' ? [] : [['out/frames/captioned', '1'], ['out/frames/clean', '0']]) {
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`render ${dir}`);
  run('node', ['render.mjs', '--frames', `0-${last}`, '--out', dir], { CAPTIONS: captions });
  const n = fs.readdirSync(dir).filter((f) => f.endsWith('.png')).length;
  if (n !== timeline.duration_frames) throw new Error(`${dir}: ${n} frames, expected ${timeline.duration_frames}`);
}

const encode = (dir, out) => run(ffmpeg, ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', `${dir}/%05d.png`,
  '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', out]);
encode('out/frames/captioned', 'out/writ-demo-captioned.mp4');
encode('out/frames/clean', 'out/writ-demo-clean.mp4');

// frame count from a full decode, not from duration arithmetic (ffmpeg-static ships no ffprobe)
for (const f of ['out/writ-demo-captioned.mp4', 'out/writ-demo-clean.mp4']) {
  const log = spawnSync(ffmpeg, ['-i', f, '-map', '0:v', '-f', 'null', '-'], { encoding: 'utf8' }).stderr; // ffmpeg reports on stderr
  const frames = Number([...log.matchAll(/frame=\s*(\d+)/g)].pop()?.[1]);
  const size = /, (\d+)x(\d+)/.exec(log);
  console.log(`${f}: ${frames} frames, ${size[1]}x${size[2]}`);
  if (frames !== timeline.duration_frames) throw new Error(`${f}: ${frames} frames`);
}

const ts = (fr) => { const ms = Math.round((fr / fps) * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };
fs.writeFileSync('out/writ-demo.srt', captionCues(timeline, copy)
  .map((c, i) => `${i + 1}\n${ts(c.in)} --> ${ts(c.out)}\n${wrapChars(c.text, 42).join('\n')}\n`).join('\n'));

const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const lines = ['out/writ-demo-captioned.mp4', 'out/writ-demo-clean.mp4', 'out/writ-demo.srt'].map((p) => `${sha(p)}  ${p}`);
for (const dir of ['out/frames/captioned', 'out/frames/clean']) {
  const h = crypto.createHash('sha256');
  for (const f of fs.readdirSync(dir).sort()) h.update(f).update(fs.readFileSync(`${dir}/${f}`));
  lines.push(`${h.digest('hex')}  ${dir}/ (all frames, sorted, name+bytes)`);
}
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
lines.push(`# pinned: ${Object.entries(pkg.dependencies).map(([k, v]) => `${k}@${v}`).join(' ')}`);
lines.push(`# runs: ${fs.readFileSync('capture/runs/run-info.txt', 'utf8').trim().replace(/\n/g, ' ')}`);
fs.writeFileSync('out/MANIFEST.sha256', lines.join('\n') + '\n');
console.log(fs.readFileSync('out/MANIFEST.sha256', 'utf8'));
