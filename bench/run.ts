/**
 * OCR-Benchmark gegen demo/scans/expected.json.
 *   pnpm bench                         alle Konfigurationen
 *   pnpm bench paddle-v6tiny-raw       nur bestimmte Konfiguration(en)
 * OCR-Ergebnisse werden in bench/cache/ zwischengespeichert, damit sich der
 * Parser schnell iterieren lässt (Cache löschen = neu erkennen).
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { extractReceipt } from '../src/lib/extract/receipt';
import { parseTseQr } from '../src/lib/extract/tse';
import { lineFromSegments, type OcrLine, type OcrResult } from '../src/lib/ocr/types';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const scans = join(root, 'demo/scans');
const expected = JSON.parse(readFileSync(join(scans, 'expected.json'), 'utf8')).receipts as Record<string, any>;

// ------------------------------------------------------------ Vorverarbeitung

type Pre = 'raw' | 'enh';
async function prepare(file: string, pre: Pre) {
  let img = sharp(join(scans, file)).rotate();
  if (pre === 'enh') img = img.grayscale().normalize().clahe({ width: 160, height: 160, maxSlope: 3 }).sharpen();
  const buf = await img.jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true });
  return { buf: buf.data, width: buf.info.width, height: buf.info.height };
}

// ------------------------------------------------------------ Engines

type Engine = { name: string; init(): Promise<void>; run(buf: Buffer): Promise<OcrLine[]>; destroy(): Promise<void> };

function paddle(name: string, modelKey: string, extra: Record<string, unknown> = {}): Engine {
  let svc: any;
  return {
    name,
    async init() {
      const mod: any = await import('ppu-paddle-ocr');
      svc = new mod.PaddleOcrService({ model: mod[modelKey], ...extra });
      await svc.initialize();
    },
    async run(buf) {
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      const r: any = await svc.recognize(ab);
      return (r.lines as any[][]).map((segs) =>
        lineFromSegments(segs.map((s) => ({ text: s.text, box: s.box, confidence: s.confidence }))),
      );
    },
    async destroy() {
      await svc?.destroy();
    },
  };
}

function tesseract(): Engine {
  let worker: any;
  return {
    name: 'tess-deu',
    async init() {
      const { createWorker } = await import('tesseract.js');
      worker = await createWorker('deu');
    },
    async run(buf) {
      const { data } = await worker.recognize(buf, {}, { blocks: true });
      const out: OcrLine[] = [];
      for (const b of data.blocks ?? [])
        for (const p of b.paragraphs)
          for (const l of p.lines)
            out.push(
              lineFromSegments(
                l.words.map((w: any) => ({
                  text: w.text,
                  box: { x: w.bbox.x0, y: w.bbox.y0, width: w.bbox.x1 - w.bbox.x0, height: w.bbox.y1 - w.bbox.y0 },
                  confidence: w.confidence / 100,
                })),
              ),
            );
      return out;
    },
    async destroy() {
      await worker?.terminate();
    },
  };
}

const CONFIGS: { id: string; engine: () => Engine; pre: Pre }[] = [
  { id: 'tess-deu-raw', engine: tesseract, pre: 'raw' },
  { id: 'tess-deu-enh', engine: tesseract, pre: 'enh' },
  { id: 'paddle-v6tiny-raw', engine: () => paddle('paddle-v6tiny', 'V6_TINY_MODEL'), pre: 'raw' },
  { id: 'paddle-v6tiny-enh', engine: () => paddle('paddle-v6tiny', 'V6_TINY_MODEL'), pre: 'enh' },
  { id: 'paddle-v6small-raw', engine: () => paddle('paddle-v6small', 'V6_SMALL_MODEL'), pre: 'raw' },
  { id: 'paddle-v6small-enh', engine: () => paddle('paddle-v6small', 'V6_SMALL_MODEL'), pre: 'enh' },
  { id: 'paddle-v5latin-raw', engine: () => paddle('paddle-v5latin', 'V5_LATIN_MOBILE_MODEL'), pre: 'raw' },
  { id: 'paddle-v5latin-enh', engine: () => paddle('paddle-v5latin', 'V5_LATIN_MOBILE_MODEL'), pre: 'enh' },
  { id: 'paddle-v6tiny-unwarp', engine: () => paddle('paddle-v6tiny', 'V6_TINY_MODEL', { unwarping: { enabled: true } }), pre: 'raw' },
  { id: 'paddle-v5latin-unwarp', engine: () => paddle('paddle-v5latin', 'V5_LATIN_MOBILE_MODEL', { unwarping: { enabled: true } }), pre: 'raw' },
  { id: 'paddle-v6small-unwarp', engine: () => paddle('paddle-v6small', 'V6_SMALL_MODEL', { unwarping: { enabled: true } }), pre: 'raw' },
  { id: 'paddle-v6medium-raw', engine: () => paddle('paddle-v6medium', 'V6_MEDIUM_MODEL'), pre: 'raw' },
];

// ------------------------------------------------------------ Bewertung

const norm = (s: unknown) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/ü/g, 'ue')
    .replace(/ö/g, 'oe')
    .replace(/ä/g, 'ae')
    .replace(/[^a-z0-9]/g, '');
const digits = (s: unknown) => String(s ?? '').replace(/\D/g, '');

const FIELDS = ['name', 'street', 'zip', 'city', 'phone', 'website', 'fuelType', 'liters', 'pricePerLiter', 'total', 'date', 'time'] as const;
type FieldName = (typeof FIELDS)[number];

function score(exp: any, got: ReturnType<typeof extractReceipt>): Record<FieldName, boolean | null> {
  const st = exp.station;
  const [eDate, eTime = ''] = String(exp.dateTime).split('T');
  return {
    name: norm(got.stationName.value) === norm(st.name),
    street: norm(got.street.value) === norm(st.street),
    zip: got.zip.value === st.zip,
    city: norm(got.city.value) === norm(st.city),
    phone: digits(got.phone.value) === digits(st.phone),
    website: st.website ? norm(got.website.value) === norm(st.website) : got.website.value === null,
    fuelType: got.fuelType.value === exp.fuelType,
    liters: got.liters.value === exp.liters,
    pricePerLiter: got.pricePerLiter.value === exp.pricePerLiter,
    total: got.total.value === exp.total,
    date: got.date.value === eDate,
    // Vergleich auf die Minute genau (manche Belege haben keine Sekunden)
    time: (got.time.value ?? '').slice(0, 5) === eTime.slice(0, 5),
  };
}

// ------------------------------------------------------------ QR

let zxingReady = false;
async function readQr(buf: Buffer) {
  if (!zxingReady) {
    prepareZXingModule({
      overrides: { wasmBinary: readFileSync(join(root, 'node_modules/zxing-wasm/dist/reader/zxing_reader.wasm')) as any },
    });
    zxingReady = true;
  }
  const res = await readBarcodes(new Uint8Array(buf), { formats: ['QRCode'], tryHarder: true });
  for (const r of res) {
    const tse = parseTseQr(r.text);
    if (tse) return tse;
  }
  return null;
}

// ------------------------------------------------------------ Lauf

const only = process.argv.slice(2);
const configs = only.length ? CONFIGS.filter((c) => only.includes(c.id)) : CONFIGS;
const files = Object.keys(expected);
const summary: { id: string; perField: Record<string, number>; overall: number; ms: number }[] = [];
mkdirSync(join(root, 'bench/results'), { recursive: true });

for (const cfg of configs) {
  const cacheDir = join(root, 'bench/cache', cfg.id);
  mkdirSync(cacheDir, { recursive: true });
  let engine: Engine | null = null;
  const per: Record<string, any> = {};
  const counts: Record<string, { ok: number; n: number }> = {};
  let totalMs = 0;

  for (const file of files) {
    const exp = expected[file];
    const cacheFile = join(cacheDir, file + '.json');
    let ocr: OcrResult;
    const prepared = await prepare(file, cfg.pre);
    if (existsSync(cacheFile)) {
      ocr = JSON.parse(readFileSync(cacheFile, 'utf8'));
    } else {
      if (!engine) {
        engine = cfg.engine();
        process.stdout.write(`[${cfg.id}] Modell laden … `);
        await engine.init();
        process.stdout.write('ok\n');
      }
      const t0 = performance.now();
      const lines = await engine.run(prepared.buf);
      ocr = { engine: cfg.id, width: prepared.width, height: prepared.height, lines, ms: Math.round(performance.now() - t0) };
      writeFileSync(cacheFile, JSON.stringify(ocr));
      console.log(`[${cfg.id}] ${file}: ${ocr.ms} ms`);
    }
    totalMs += ocr.ms;

    const ext = extractReceipt(ocr.lines);
    const qr = await readQr(prepared.buf);

    if (exp.kind === 'qr-only') {
      const ok = qr !== null && qr.total === exp.total && qr.startLocal.slice(0, 16) === exp.dateTime.slice(0, 16);
      per[file] = { kind: 'qr-only', qr, ok };
      continue;
    }
    // TSE-QR, falls vorhanden, sichert Summe + Datum ab
    if (qr) {
      if (ext.total.value !== qr.total) ext.total = { value: qr.total, confidence: 0.99, sources: [], note: 'aus TSE-QR' };
      const [d, t] = qr.startLocal.split('T');
      ext.date = { value: d, confidence: 0.99, sources: [], note: 'aus TSE-QR' };
      if (!ext.time.value) ext.time = { value: t, confidence: 0.9, sources: [], note: 'aus TSE-QR' };
    }
    const s = score(exp, ext);
    for (const f of FIELDS) {
      counts[f] ??= { ok: 0, n: 0 };
      counts[f].n++;
      if (s[f]) counts[f].ok++;
    }
    per[file] = {
      score: s,
      got: Object.fromEntries(Object.entries(ext).map(([k, v]: any) => [k, typeof v === 'object' ? v.value : v])),
      qr: qr ? { total: qr.total, startLocal: qr.startLocal } : null,
    };
  }
  await engine?.destroy();

  const perField = Object.fromEntries(FIELDS.map((f) => [f, counts[f].ok / counts[f].n]));
  const overall = FIELDS.reduce((a, f) => a + counts[f].ok, 0) / FIELDS.reduce((a, f) => a + counts[f].n, 0);
  summary.push({ id: cfg.id, perField, overall, ms: Math.round(totalMs / files.length) });
  writeFileSync(join(root, 'bench/results', cfg.id + '.json'), JSON.stringify(per, null, 2));
}

// ------------------------------------------------------------ Tabelle

const pct = (x: number) => `${Math.round(x * 100)}%`.padStart(4);
const head = ['Konfiguration'.padEnd(22), ...FIELDS.map((f) => f.slice(0, 6).padStart(6)), 'GESAMT', '  ms/Bild'];
console.log('\n' + head.join(' '));
for (const s of summary.sort((a, b) => b.overall - a.overall)) {
  console.log(
    [s.id.padEnd(22), ...FIELDS.map((f) => pct(s.perField[f]).padStart(6)), pct(s.overall).padStart(6), String(s.ms).padStart(9)].join(' '),
  );
}
