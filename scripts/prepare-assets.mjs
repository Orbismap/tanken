// Kopiert OCR-Modelle und Schrift nach public/, damit die App sie selbst
// ausliefert (Offline-Fähigkeit, kein CDN). Läuft automatisch vor dev/build.
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const pub = join(root, 'public');

// 1) Modelle (aus dem ppu-paddle-ocr-Cache oder frisch vom Modell-Mirror)
const BASE = 'https://huggingface.co/snowfluke/ppu-paddle-ocr-models/resolve/main';
export const MODELS = {
  'v6-tiny': {
    det: `${BASE}/detection/ort/PP-OCRv6_tiny_det.ort`,
    rec: `${BASE}/recognition/ort/PP-OCRv6_tiny_rec.ort`,
    dict: `${BASE}/recognition/ppocrv6_tiny_dict.txt`,
  },
};

const cache = join(homedir(), '.cache/ppu-paddle-ocr');
function fromCache(name) {
  if (!existsSync(cache)) return null;
  for (const d of readdirSync(cache)) {
    const p = join(cache, d, name);
    if (existsSync(p)) return p;
  }
  return null;
}

const manifest = {};
for (const [id, files] of Object.entries(MODELS)) {
  const dir = join(pub, 'models', id);
  mkdirSync(dir, { recursive: true });
  manifest[id] = {};
  for (const [kind, url] of Object.entries(files)) {
    const name = url.split('/').pop();
    const dst = join(dir, name);
    manifest[id][kind] = `models/${id}/${name}`;
    if (existsSync(dst)) continue;
    const cached = fromCache(name);
    if (cached) {
      copyFileSync(cached, dst);
    } else {
      console.log(`lade ${name} …`);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      writeFileSync(dst, Buffer.from(await res.arrayBuffer()));
    }
  }
}
writeFileSync(join(pub, 'models', 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log('Assets bereit:', Object.keys(manifest).join(', '));

// 2) MapLibre-Worker unverändert nach public/ (Vite würde ihn im Dev-Modus umschreiben und damit kaputt machen)
mkdirSync(join(pub, 'maplibre'), { recursive: true });
copyFileSync(join(root, 'node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs'), join(pub, 'maplibre/maplibre-gl-worker.mjs'));
