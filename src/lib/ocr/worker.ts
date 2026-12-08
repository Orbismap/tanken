/// <reference lib="webworker" />
/**
 * OCR-Worker: PaddleOCR (PP-OCRv6 tiny, ONNX) + ZXing für den TSE-QR-Code.
 * Alles läuft lokal; Laufzeit und Modelle liefert die App selbst aus (Vite-Assets, public/models).
 */
import * as ort from 'onnxruntime-web';
import { PaddleOcrService } from 'ppu-paddle-ocr/web';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import zxingWasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { lineFromSegments, type OcrLine } from './types';

const base = new URL(import.meta.env.BASE_URL, self.location.origin).href;
// WASM von Vite ausliefern lassen (gehasht, wird offline gecacht) statt vom CDN
ort.env.wasm.wasmPaths = { wasm: new URL(ortWasmUrl, self.location.href).href };
// mehrere Kerne nur mit Cross-Origin-Isolation (Header in vite.config.ts und public/_headers); sonst einer.
// Die Zahl kommt mit der init-Nachricht: scheitert der Start mit mehreren, versucht es der Client mit einem.
let threads = 1;

const zxingReady = prepareZXingModule({
  overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? zxingWasmUrl : prefix + path) },
  fireImmediately: true, // gleich laden, damit es im Offline-Cache landet
});

export type WorkerRequest =
  | { type: 'init'; threads: number }
  | { type: 'recognize'; id: number; image: ArrayBuffer };

export type WorkerResponse =
  | { type: 'ready'; backend: string; ms: number }
  | { type: 'init-error'; error: string }
  | { type: 'result'; id: number; lines: OcrLine[]; width: number; height: number; ms: number; qr: string[] }
  | { type: 'error'; id: number; error: string };

let service: PaddleOcrService | null = null;
let ready: Promise<void> | null = null;

async function init() {
  const t0 = performance.now();
  ort.env.wasm.numThreads = threads;
  const manifest = await (await fetch(`${base}models/manifest.json`)).json();
  const m = manifest['v6-tiny'];
  service = new PaddleOcrService({
    model: { detection: base + m.det, recognition: base + m.rec, charactersDictionary: base + m.dict },
    // nur WASM (siehe vite.config.ts): sonst versucht die Bibliothek WebGPU
    session: { executionProviders: ['wasm'], graphOptimizationLevel: 'all' },
  } as any);
  await Promise.all([service.initialize(), zxingReady.catch(() => undefined)]);
  const backend = String(threads); // Zahl der Kerne
  post({ type: 'ready', backend, ms: Math.round(performance.now() - t0) });
}

function post(msg: WorkerResponse) {
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg);
}

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  if (msg.type === 'init') {
    threads = self.crossOriginIsolated ? Math.max(1, msg.threads) : 1;
    ready ??= init().catch((e) => {
      ready = null;
      post({ type: 'init-error', error: String(e?.message ?? e) });
      throw e;
    });
    return;
  }
  if (msg.type === 'recognize') {
    try {
      ready ??= init();
      await ready;
      const t0 = performance.now();
      const bitmap = await createImageBitmap(new Blob([msg.image], { type: 'image/jpeg' }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
      const r: any = await service!.recognize(canvas as any);
      const lines = (r.lines as any[][]).map((segs) =>
        lineFromSegments(segs.map((s) => ({ text: s.text, box: s.box, confidence: s.confidence }))),
      );
      const ms = Math.round(performance.now() - t0);

      let qr: string[] = [];
      try {
        const codes = await readBarcodes(new Blob([msg.image], { type: 'image/jpeg' }), { formats: ['QRCode'], tryHarder: true });
        qr = codes.map((c) => c.text);
      } catch {
        // QR ist nur ein Bonus
      }
      post({ type: 'result', id: msg.id, lines, width: bitmap.width, height: bitmap.height, ms, qr });
      bitmap.close();
    } catch (e: any) {
      post({ type: 'error', id: msg.id, error: String(e?.message ?? e) });
    }
  }
};
