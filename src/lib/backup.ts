/**
 * Sicherung aller Daten als ZIP: daten.json (Belege, Tankstellen) und je Beleg Foto und Vorschaubild.
 * Einlesen ergänzt nur: Belege, die es schon gibt (gleiche Aufnahmezeit oder gleicher Beleg), bleiben unberührt.
 */
import { strFromU8, strToU8, unzip, zip, type Unzipped } from 'fflate';
import { db, type Place, type Receipt } from './db';
import { duplicateKey } from './stations';

const FORMAT = 'orbis-tanken-backup';
const VERSION = 1;

type Data = { format: string; version: number; exported: string; receipts: Receipt[]; places: Place[]; images: { receiptId: number; width: number; height: number; photoType: string; thumbType: string }[] };

const ext = (type: string) => (type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg');

export async function exportBackup(): Promise<{ blob: Blob; name: string; receipts: number }> {
  const [receipts, places, images] = await Promise.all([db.receipts.toArray(), db.places.toArray(), db.images.toArray()]);
  const files: Record<string, Uint8Array> = {};
  const meta: Data['images'] = [];
  for (const img of images) {
    files[`fotos/${img.receiptId}.${ext(img.photo.type)}`] = new Uint8Array(await img.photo.arrayBuffer());
    files[`vorschau/${img.receiptId}.${ext(img.thumb.type)}`] = new Uint8Array(await img.thumb.arrayBuffer());
    meta.push({ receiptId: img.receiptId, width: img.width, height: img.height, photoType: img.photo.type || 'image/jpeg', thumbType: img.thumb.type || 'image/jpeg' });
  }
  const data: Data = { format: FORMAT, version: VERSION, exported: new Date().toISOString(), receipts, places, images: meta };
  files['daten.json'] = strToU8(JSON.stringify(data));
  // Fotos sind schon komprimiert: nur speichern, das geht auch auf dem Handy schnell
  const bytes = await new Promise<Uint8Array>((ok, fail) => zip(files, { level: 0 }, (e, out) => (e ? fail(e) : ok(out))));
  const day = new Date().toISOString().slice(0, 10);
  return { blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), name: `tanken-${day}.zip`, receipts: receipts.length };
}

export async function importBackup(file: Blob): Promise<{ added: number; skipped: number }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const files = await new Promise<Unzipped>((ok, fail) => unzip(bytes, (e, out) => (e ? fail(e) : ok(out))));
  const raw = files['daten.json'];
  if (!raw) throw new Error('Keine Tanken-Sicherung (daten.json fehlt)');
  const data = JSON.parse(strFromU8(raw)) as Data;
  if (data.format !== FORMAT) throw new Error('Keine Tanken-Sicherung');
  if (data.version > VERSION) throw new Error('Sicherung aus einer neueren App-Version');

  const existing = await db.receipts.toArray();
  const seenCreated = new Set(existing.map((r) => r.createdAt));
  const seenKeys = new Set(existing.map(duplicateKey).filter(Boolean));
  const imageMeta = new Map(data.images.map((i) => [i.receiptId, i]));
  let added = 0;
  let skipped = 0;

  await db.transaction('rw', db.receipts, db.images, db.places, async () => {
    for (const r of data.receipts) {
      const k = duplicateKey(r);
      if (seenCreated.has(r.createdAt) || (k && seenKeys.has(k))) {
        skipped++;
        continue;
      }
      const oldId = r.id!;
      const { id: _drop, ...rest } = { ...r, duplicateOf: null };
      // halb gelesene Belege werden nach dem Einlesen neu gelesen
      const newId = (await db.receipts.add(rest as Receipt)) as number;
      const im = imageMeta.get(oldId);
      const photo = im && files[`fotos/${oldId}.${ext(im.photoType)}`];
      const thumb = im && files[`vorschau/${oldId}.${ext(im.thumbType)}`];
      if (im && photo && thumb) await db.images.add({ receiptId: newId, photo: new Blob([photo as Uint8Array<ArrayBuffer>], { type: im.photoType }), thumb: new Blob([thumb as Uint8Array<ArrayBuffer>], { type: im.thumbType }), width: im.width, height: im.height });
      seenCreated.add(r.createdAt);
      if (k) seenKeys.add(k);
      added++;
    }
    // Favoriten und Koordinaten: vorhandene behalten, fehlende ergänzen
    for (const p of data.places) if (!(await db.places.get(p.key))) await db.places.add(p);
  });
  return { added, skipped };
}
