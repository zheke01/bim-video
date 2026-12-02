#!/usr/bin/env node
// Mixes narration (one wav per line, audio/vo/<i>.wav) over the sfx track, ducking sfx under the voice, -16 LUFS / -1 dBTP,
// and muxes it onto both masters. Usage: node audio/mix.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import ffmpeg from 'ffmpeg-static';

const vo = JSON.parse(fs.readFileSync('audio/narration.json', 'utf8'));
const OFFSET = { b1: 60, b3: 90, b7: 60, b8: 30, b9: 30 }; // frames after the beat starts, so key words land on their picture event
const inputs = ['-i', 'out/sfx.wav'], parts = [];
vo.lines.forEach((l, i) => {
  inputs.push('-i', `audio/vo/${i}.wav`);
  const ms = Math.round(((l.in + (OFFSET[l.beat] ?? 9)) / 30) * 1000);
  parts.push(`[${i + 1}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${ms}|${ms}[v${i}]`);
});
const n = vo.lines.length;
const graph = [...parts,
  `${vo.lines.map((_, i) => `[v${i}]`).join('')}amix=inputs=${n}:normalize=0,apad=whole_len=${110 * 48000},asplit=2[vo][key]`,
  `[0:a][key]sidechaincompress=threshold=0.02:ratio=6:attack=20:release=350[duck]`,
  `[duck][vo]amix=inputs=2:weights='0.8 1.6':normalize=0,loudnorm=I=-16:TP=-1:LRA=11,atrim=0:110[mix]`].join(';');
execFileSync(ffmpeg, ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', graph, '-map', '[mix]', '-ar', '48000', 'out/mix.wav'], { stdio: 'inherit' });
for (const [src, dst] of [['out/writ-demo-captioned.mp4', 'out/writ-demo-narrated.mp4'], ['out/writ-demo-clean.mp4', 'out/writ-demo-narrated-clean.mp4']]) {
  execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', src, '-i', 'out/mix.wav', '-map', '0:v', '-map', '1:a', '-c:v', 'copy',
    '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', dst], { stdio: 'inherit' });
}
const log = execFileSync(ffmpeg, ['-i', 'out/mix.wav', '-af', 'ebur128=peak=true', '-f', 'null', '-'], { stdio: ['ignore', 'ignore', 'pipe'] });
console.log(String(log ?? ''));
