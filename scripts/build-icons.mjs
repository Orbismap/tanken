// Erzeugt die PNG-App-Icons aus dem Fluent-Emoji „Zapfsäule“ (scripts/assets/fuel-pump.png, 256 px)
// auf dunkler Kachel (#0b1220, dunkel als Standard).
// Aufruf: node scripts/build-icons.mjs – die PNGs liegen im Repo, nur bei Änderungen am Icon neu erzeugen.
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';

const root = new URL('..', import.meta.url).pathname;
const emoji = `${root}scripts/assets/fuel-pump.png`;
const BG = '#0b1220';

// px: Kantenlänge, fill: Anteil des Emojis an der Kachel, radius: Eckenrundung (0 = randlos), bg: Kachel oder transparent
async function icon(file, px, { fill, radius = 0, bg = true }) {
  const size = Math.round(px * fill);
  const glyph = await sharp(emoji).resize(size, size, { kernel: 'lanczos3' }).png().toBuffer();
  const r = Math.round(px * radius);
  const tile = bg
    ? Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}"><rect width="${px}" height="${px}" rx="${r}" fill="${BG}"/></svg>`)
    : { create: { width: px, height: px, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } };
  const base = sharp(tile);
  const off = Math.round((px - size) / 2);
  await base.composite([{ input: glyph, left: off, top: off }]).png().toFile(`${root}public/${file}`);
}

mkdirSync(`${root}public/icons`, { recursive: true });
await icon('icons/icon-192.png', 192, { fill: 0.78, radius: 0.225 });
await icon('icons/icon-512.png', 512, { fill: 0.78, radius: 0.225 });
// maskable: Inhalt in der sicheren Zone (80 %), randlos
await icon('icons/icon-maskable-512.png', 512, { fill: 0.62 });
// iOS rundet selbst
await icon('icons/apple-touch-icon.png', 180, { fill: 0.78 });
// Tab-Symbol: nur das Emoji
await icon('favicon.png', 64, { fill: 1, bg: false });
console.log('Icons erzeugt');
