/**
 * Ablauf: Foto speichern → OCR im Worker → Felder extrahieren → TSE-QR einrechnen → Entwurf.
 * Die Verarbeitung läuft der Reihe nach; nach einem Neuladen werden offene Belege fortgesetzt.
 */
import { db, emptyFields, fieldsFromExtraction, type Receipt } from './db';
import { prepareImage } from './image';
import { recognize } from './ocr/client';
import { extractReceipt } from './extract/receipt';
import { parseTseQr } from './extract/tse';
import { mergeTse } from './extract/merge';
import { findDuplicate } from './stations';

const queue: number[] = [];
let held = false;

/** Erkennung anhalten, solange der Fahrer Kilometerstand und Reichweite tippt: auf langsamen Handys bleibt die Eingabe flüssig. */
export function holdProcessing(hold: boolean) {
  held = hold;
  if (!hold) void run();
}

/** Nur was auf dem Beleg steht: Kilometerstand und Reichweite trägt der Fahrer ein, die Erkennung darf sie nicht überschreiben. */
function printed<T extends Record<string, unknown>>(f: T) {
  const { odometerKm: _k, rangeBefore: _b, rangeAfter: _a, ...rest } = f;
  return rest;
}
let running = false;

export async function addPhotos(files: FileList | Blob[]): Promise<number[]> {
  const ids: number[] = [];
  for (const file of Array.from(files)) {
    const img = await prepareImage(file);
    const now = Date.now();
    const id = await db.transaction('rw', db.receipts, db.images, async () => {
      const rid = (await db.receipts.add({
        ...emptyFields(),
        status: 'processing',
        createdAt: now,
        updatedAt: now,
        brand: null,
        fuelNameRaw: null,
        boxes: {},
        confidence: {},
        notes: {},
        ocr: null,
        tse: null,
      } as Receipt)) as number;
      await db.images.add({ receiptId: rid, photo: img.photo, thumb: img.thumb, width: img.width, height: img.height });
      return rid;
    });
    ids.push(id);
    enqueue(id);
  }
  return ids;
}

export async function resumePending() {
  const open = await db.receipts.where('status').equals('processing').primaryKeys();
  open.forEach((id) => enqueue(id as number));
}

export function enqueue(id: number) {
  if (!queue.includes(id)) queue.push(id);
  void run();
}

async function run() {
  if (running || held) return;
  running = true;
  try {
    while (queue.length && !held) {
      const id = queue.shift()!;
      await processOne(id);
    }
  } finally {
    running = false;
  }
}

/** Entwürfe mit der aktuellen Parser-Version neu auswerten (ohne erneute OCR). */
export async function reextractDrafts() {
  const drafts = await db.receipts.where('status').equals('draft').toArray();
  for (const r of drafts) {
    if (!r.ocr) continue;
    const ext = mergeTse(extractReceipt(r.ocr.lines), r.tse);
    await db.receipts.update(r.id!, { ...printed(fieldsFromExtraction(ext)), updatedAt: Date.now() });
  }
  return drafts.length;
}

async function processOne(id: number) {
  const img = await db.images.get(id);
  if (!img) return;
  try {
    const { qr, ...ocr } = await recognize(img.photo);
    const tse = qr.map(parseTseQr).find((x) => x) ?? null;
    const ext = mergeTse(extractReceipt(ocr.lines), tse);
    await db.receipts.update(id, {
      ...printed(fieldsFromExtraction(ext)),
      ocr,
      tse,
      status: 'draft',
      updatedAt: Date.now(),
    });
    const r = await db.receipts.get(id);
    if (r) await db.receipts.update(id, { duplicateOf: await findDuplicate(r) });
  } catch (e: any) {
    await db.receipts.update(id, { status: 'error', error: String(e?.message ?? e), updatedAt: Date.now() });
  }
}
