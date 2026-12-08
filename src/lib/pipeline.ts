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
import { FIELDS } from './fields';
import { applyLearnedStation } from './learn';
import { isHidden, onVisibility } from './visibility';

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

// Im Hintergrund wird kein neuer Beleg angefangen; zurück in der App geht es weiter
onVisibility(() => void run());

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

/**
 * Zweimal fotografiert: kein eigener Beleg. Was dem ersten fehlt, kommt vom zweiten (etwa der gerade getippte
 * Kilometerstand), danach verschwindet das zweite Foto.
 */
async function mergeIfDuplicate(dup: Receipt) {
  const originalId = await findDuplicate(dup);
  if (originalId == null) return false;
  await db.transaction('rw', db.receipts, db.images, async () => {
    const original = await db.receipts.get(originalId);
    if (!original) return;
    const patch: Partial<Receipt> = {};
    const boxes = { ...original.boxes };
    const confidence = { ...original.confidence };
    for (const { key } of FIELDS) {
      if (original[key] != null || dup[key] == null) continue;
      (patch as any)[key] = dup[key];
      // Markierungen gehören zum Foto des Originals, die des zweiten Fotos passen nicht
      if (dup.confidence?.[key] != null) confidence[key] = dup.confidence[key];
    }
    if (original.fullTank == null && dup.fullTank != null) patch.fullTank = dup.fullTank;
    if (Object.keys(patch).length) await db.receipts.update(originalId, { ...patch, boxes, confidence, updatedAt: Date.now() });
    await db.receipts.delete(dup.id!);
    await db.images.delete(dup.id!);
  });
  return true;
}

export async function resumePending() {
  // Altlasten: früher als „doppelt“ markierte Belege jetzt zusammenführen
  for (const r of await db.receipts.filter((x) => x.duplicateOf != null && x.status !== 'confirmed').toArray()) await mergeIfDuplicate(r);
  const open = await db.receipts.where('status').equals('processing').primaryKeys();
  open.forEach((id) => enqueue(id as number));
}

export function enqueue(id: number) {
  if (!queue.includes(id)) queue.push(id);
  void run();
}

async function run() {
  if (running || held || isHidden()) return;
  running = true;
  try {
    while (queue.length && !held && !isHidden()) {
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
    await applyLearnedStation(r.id!);
  }
  return drafts.length;
}

/**
 * „Wieder prüfen“: was schon eingetragen ist, bleibt; neu gelesen wird nur, was fehlt.
 * Markierungen im Foto gibt es für alles, was die Erkennung genauso wiedergefunden hat.
 */
function refilled(r: Receipt, fresh: ReturnType<typeof fieldsFromExtraction>): Partial<Receipt> {
  const patch: Partial<Receipt> = {};
  const boxes = { ...r.boxes };
  const confidence = { ...r.confidence };
  const notes = { ...r.notes };
  for (const { key } of FIELDS) {
    const v = (fresh as any)[key];
    if (v == null) continue;
    const old = r[key];
    if (old == null && key !== 'odometerKm' && key !== 'rangeBefore' && key !== 'rangeAfter') {
      (patch as any)[key] = v;
      notes[key] = 'Neu gelesen';
    } else if (old !== v) continue;
    if (fresh.boxes[key]) boxes[key] = fresh.boxes[key];
    if (fresh.confidence[key] != null) confidence[key] = fresh.confidence[key];
  }
  if (!r.brand && fresh.brand) patch.brand = fresh.brand;
  if (!r.fuelNameRaw && fresh.fuelNameRaw) patch.fuelNameRaw = fresh.fuelNameRaw;
  return { ...patch, boxes, confidence, notes };
}

async function processOne(id: number) {
  const img = await db.images.get(id);
  if (!img) return;
  try {
    const { qr, ...ocr } = await recognize(img.photo);
    const tse = qr.map(parseTseQr).find((x) => x) ?? null;
    const ext = mergeTse(extractReceipt(ocr.lines), tse);
    const before = await db.receipts.get(id);
    if (before?.refill) {
      await db.receipts.update(id, { ...refilled(before, fieldsFromExtraction(ext)), ocr, tse, refill: false, status: 'draft', updatedAt: Date.now() });
      return;
    }
    await db.receipts.update(id, {
      ...printed(fieldsFromExtraction(ext)),
      ocr,
      tse,
      status: 'draft',
      updatedAt: Date.now(),
    });
    await applyLearnedStation(id);
    const r = await db.receipts.get(id);
    if (r) await mergeIfDuplicate(r);
  } catch (e: any) {
    await db.receipts.update(id, { status: 'error', error: String(e?.message ?? e), updatedAt: Date.now() });
  }
}
