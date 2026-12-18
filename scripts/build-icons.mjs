// Builds every app icon from the one logo the app shows: icons/logo.svg.
// Run: npm run icons
import { chromium } from 'playwright';
import { readFile, writeFile, copyFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const svg = await readFile(join(root, 'icons/logo.svg'), 'utf8');
const src = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');

/* size: output pixels. scale: share of the canvas the logo fills. bg: background or null for transparent. */
const targets = [
  { file: 'icons/icon-192.png', size: 192, scale: 0.84, bg: null },
  { file: 'icons/icon-512.png', size: 512, scale: 0.84, bg: null },
  { file: 'icons/icon-512-maskable.png', size: 512, scale: 0.58, bg: '#ffffff' }, // inside the 80% safe zone
  { file: 'icons/icon-192-maskable.png', size: 192, scale: 0.58, bg: '#ffffff' },
  { file: 'icons/apple-touch-icon.png', size: 180, scale: 0.7, bg: '#ffffff' }, // iOS rounds corners and has no transparency
  { file: 'icons/favicon-16.png', size: 16, scale: 1, bg: null },
  { file: 'icons/favicon-32.png', size: 32, scale: 1, bg: null },
  { file: 'icons/favicon-48.png', size: 48, scale: 1, bg: null }
];

const browser = await chromium.launch();
const page = await browser.newPage();
const png = {};
for (const t of targets) {
  await page.setViewportSize({ width: t.size, height: t.size });
  const inner = Math.round(t.size * t.scale);
  await page.setContent(`<html><body style="margin:0;width:${t.size}px;height:${t.size}px;display:grid;place-items:center;background:${t.bg || 'transparent'}">
    <img src="${src}" width="${inner}" height="${inner}" style="display:block"></body></html>`);
  await page.waitForFunction(() => document.images[0].complete);
  const buf = await page.screenshot({ omitBackground: !t.bg, clip: { x: 0, y: 0, width: t.size, height: t.size } });
  await writeFile(join(root, t.file), buf);
  png[t.size + (t.file.includes('favicon') ? 'f' : '')] = buf;
  console.log('wrote', t.file);
}
await browser.close();

/* favicon.ico holding 16, 32 and 48 px PNG images. */
const imgs = [png['16f'], png['32f'], png['48f']], sizes = [16, 32, 48];
const head = Buffer.alloc(6 + 16 * imgs.length);
head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(imgs.length, 4);
let offset = head.length;
imgs.forEach((b, i) => {
  const o = 6 + 16 * i;
  head.writeUInt8(sizes[i], o); head.writeUInt8(sizes[i], o + 1);
  head.writeUInt8(0, o + 2); head.writeUInt8(0, o + 3);
  head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6);
  head.writeUInt32LE(b.length, o + 8); head.writeUInt32LE(offset, o + 12);
  offset += b.length;
});
await writeFile(join(root, 'favicon.ico'), Buffer.concat([head, ...imgs]));
await copyFile(join(root, 'icons/logo.svg'), join(root, 'favicon.svg'));
console.log('wrote favicon.ico and favicon.svg');
