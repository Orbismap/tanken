import type { WorkerRequest, WorkerResponse } from './worker';
import type { OcrResult } from './types';

export type OcrStatus = { state: 'idle' | 'loading' | 'ready' | 'error'; backend?: string; error?: string };

type Pending = { resolve: (r: OcrResult & { qr: string[] }) => void; reject: (e: Error) => void; jpeg: Blob };

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();
const listeners = new Set<(s: OcrStatus) => void>();
let status: OcrStatus = { state: 'idle' };

function setStatus(s: OcrStatus) {
  status = s;
  listeners.forEach((l) => l(s));
}

export function onOcrStatus(fn: (s: OcrStatus) => void) {
  listeners.add(fn);
  fn(status);
  return () => listeners.delete(fn);
}

/**
 * Ein Kern. Mehrere (ONNX-Threads) liefen auf dem Rechner doppelt so schnell, haben auf dem Handy aber die Seite
 * blockiert: jeder Thread startet eine Kopie des ganzen Erkennungs-Workers. Der Rückfall unten bleibt für später.
 */
let threads = 1;

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
    const m = ev.data;
    if (m.type === 'ready') setStatus({ state: 'ready', backend: m.backend });
    else if (m.type === 'init-error') {
      if (threads > 1) {
        // mit mehreren Kernen gescheitert: neuer Worker mit einem
        threads = 1;
        worker?.terminate();
        worker = null;
        getWorker().postMessage({ type: 'init', threads } satisfies WorkerRequest);
        pendingRetry();
      } else setStatus({ state: 'error', error: m.error });
    }
    else if (m.type === 'result') {
      pending.get(m.id)?.resolve({ engine: 'paddle-v6tiny', width: m.width, height: m.height, lines: m.lines, ms: m.ms, qr: m.qr });
      pending.delete(m.id);
    } else if (m.type === 'error') {
      pending.get(m.id)?.reject(new Error(m.error));
      pending.delete(m.id);
    }
  };
  return worker;
}

/** Lädt Laufzeit + Modelle vorab (und damit in den Offline-Cache). */
export function warmUpOcr() {
  if (status.state === 'loading' || status.state === 'ready') return;
  setStatus({ state: 'loading' });
  getWorker().postMessage({ type: 'init', threads } satisfies WorkerRequest);
}

/** Aufträge des gescheiterten Workers an den neuen schicken. */
function pendingRetry() {
  for (const [id, p] of pending) void send(id, p.jpeg);
}

async function send(id: number, jpeg: Blob) {
  const image = await jpeg.arrayBuffer();
  getWorker().postMessage({ type: 'recognize', id, image } satisfies WorkerRequest, [image]);
}

export function recognize(jpeg: Blob): Promise<OcrResult & { qr: string[] }> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, jpeg });
    if (status.state === 'idle') warmUpOcr();
    void send(id, jpeg);
  });
}
