// Erzeugt die PNG-App-Icons aus public/icon.svg (iOS nimmt kein SVG als Home-Bildschirm-Icon).
// Aufruf: node scripts/build-icons.mjs – die PNGs liegen im Repo, nur bei Änderungen am Icon neu erzeugen.
import { readFileSync, mkdirSync } from 'node:fs';
import sharp from 'sharp';

const root = new URL('..', import.meta.url).pathname;
const svg = readFileSync(`${root}public/icon.svg`, 'utf8');
// randlos (ohne abgerundete Ecken) für maskable und iOS, das rundet selbst
const square = svg.replace(/rx="27"/, 'rx="0"');
// maskable: Inhalt in der sicheren Zone (80 %)
const maskable = square.replace('<g ', '<g transform="translate(12 12) scale(0.8)" ').replace('<rect x="40"', '<rect transform="translate(12 12) scale(0.8)" x="40"');

mkdirSync(`${root}public/icons`, { recursive: true });
const out = [
  ['icons/icon-192.png', svg, 192],
  ['icons/icon-512.png', svg, 512],
  ['icons/icon-maskable-512.png', maskable, 512],
  ['icons/apple-touch-icon.png', square, 180],
  ['favicon.png', svg, 64],
];
for (const [file, src, px] of out) await sharp(Buffer.from(src)).resize(px, px).png().toFile(`${root}public/${file}`);
console.log('Icons:', out.map((o) => o[0]).join(', '));
