#!/usr/bin/env node
// Frame dumper. Contract: node render.mjs --frames <in>-<out> --out <dir>   (range inclusive, writes %05d.png)
// Pixels come from canvas.toDataURL inside the page, never page.screenshot. CAPTIONS=0 renders the captions-free pass.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

const root = path.dirname(fileURLToPath(import.meta.url));
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const range = /^(\d+)-(\d+)$/.exec(arg('--frames') ?? ''), outDir = arg('--out');
if (!range || !outDir) { console.error('usage: node render.mjs --frames <in>-<out> --out <dir>'); process.exit(2); }
const [a, b] = [Number(range[1]), Number(range[2])];
const withCaptions = process.env.CAPTIONS !== '0';

// Static server for the page: only files under the repo root, so no network fetch ever happens.
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2', '.txt': 'text/plain', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const p = path.normalize(path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!p.startsWith(root + path.sep) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[path.extname(p)] ?? 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const browser = await puppeteer.launch({
  headless: 'shell',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu', '--hide-scrollbars',
    '--force-device-scale-factor=1', '--font-render-hinting=none', '--disable-lcd-text', '--force-color-profile=srgb'],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.error('page:', e.message));
  await page.setRequestInterception(true);
  page.on('request', (r) => (r.url().startsWith(`http://127.0.0.1:${port}/`) ? r.continue() : r.abort())); // nothing off-box
  await page.goto(`http://127.0.0.1:${port}/motion/index.html?captions=${withCaptions ? 1 : 0}`);
  await page.waitForFunction('window.__ready || window.__error', { timeout: 60000 });
  const err = await page.evaluate('window.__error');
  if (err) throw new Error(err);
  fs.mkdirSync(outDir, { recursive: true });
  const t0 = Date.now();
  for (let f = a; f <= b; f++) {
    const url = await page.evaluate((i) => window.renderFrame(i), f);
    fs.writeFileSync(path.join(outDir, String(f).padStart(5, '0') + '.png'), Buffer.from(url.split(',')[1], 'base64'));
    if ((f - a) % 300 === 299) console.log(`  ${f}  ${((Date.now() - t0) / (f - a + 1)).toFixed(0)} ms/frame`);
  }
} finally {
  await browser.close();
  server.close();
}
