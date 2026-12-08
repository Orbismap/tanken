/** Was man mit einem Beleg tun kann, gemeinsam für Liste, Prüfstapel und Formular. Löschen ohne Rückfrage, dafür mit „Rückgängig“. */
import { db, type Receipt } from '../lib/db';
import { enqueue } from '../lib/pipeline';
import { Icon } from '../ui/icons/Icon';
import { TkIcon } from './icons';
import { openMenu, type MenuItem } from '../components/ActionMenu';
import { haptic } from './native';
import { toast } from './toast';
import { go } from './router';
import { startSelection } from './selection';

const count = (n: number) => (n === 1 ? 'Beleg' : `${n} Belege`);

export async function deleteReceipts(ids: number[]) {
  const [found, images] = await Promise.all([db.receipts.bulkGet(ids), db.images.bulkGet(ids)]);
  const receipts = found.filter((r) => r !== undefined);
  if (!receipts.length) return;
  await db.transaction('rw', db.receipts, db.images, async () => {
    await db.receipts.bulkDelete(ids);
    await db.images.bulkDelete(ids);
  });
  haptic(10);
  toast(`${count(receipts.length)} gelöscht`, {
    label: 'Rückgängig',
    run: () =>
      db.transaction('rw', db.receipts, db.images, async () => {
        await db.receipts.bulkPut(receipts);
        await db.images.bulkPut(images.filter((i) => i !== undefined));
      }),
  });
}

export const deleteReceipt = (id: number) => deleteReceipts([id]);

export async function confirmReceipt(id: number) {
  await db.receipts.update(id, { status: 'confirmed', updatedAt: Date.now() });
  haptic(10);
}

/** Foto noch einmal lesen. refill: Vorhandenes behalten, nur Fehlendes ergänzen, danach wieder in „Zu prüfen“. */
async function reread(id: number, refill = false) {
  await db.receipts.update(id, { status: 'processing', refill, error: undefined, updatedAt: Date.now() });
  enqueue(id);
}

const canShareFiles = () => typeof navigator.canShare === 'function';

async function sharePhotos(ids: number[]) {
  const images = (await db.images.bulkGet(ids)).filter((i) => i !== undefined);
  const files = images.map((i) => new File([i.photo], `tankbeleg-${i.receiptId}.jpg`, { type: i.photo.type || 'image/jpeg' }));
  if (!files.length) return;
  if (navigator.canShare?.({ files })) await navigator.share({ files }).catch(() => {});
  else toast(files.length === 1 ? 'Teilen geht in diesem Browser nicht' : 'So viele Fotos kann dieser Browser nicht teilen');
}

async function confirmMany(ids: number[]) {
  await Promise.all(ids.map(confirmReceipt));
  toast(`${count(ids.length)} bestätigt`, {
    label: 'Rückgängig',
    run: async () => void (await Promise.all(ids.map((id) => db.receipts.update(id, { status: 'draft', updatedAt: Date.now() })))),
  });
}

/** Aktionen der unteren Leiste für die ausgewählten Belege; was nicht passt, fehlt. */
export function selectionActions(picked: Receipt[]): MenuItem[] {
  const ids = picked.map((r) => r.id!);
  const drafts = picked.filter((r) => r.status === 'draft').map((r) => r.id!);
  const readable = picked.filter((r) => r.status !== 'processing');
  const one = picked.length === 1 ? picked[0] : null;
  const items: MenuItem[] = [];
  if (one) {
    const [label, path, icon] =
      one.status === 'draft'
        ? ['Prüfen', `/pruefen/${one.id}`, <Icon name="eye" size={22} />]
        : [one.status === 'error' ? 'Eintragen' : 'Öffnen', `/beleg/${one.id}`, <TkIcon name="pen" size={22} />];
    // ersetzt den Verlaufseintrag der Auswahl: „Zurück“ führt dann gleich zur Liste
    items.push({ label: label as string, icon: icon as MenuItem['icon'], leaves: true, onSelect: () => location.replace(`#${path}`) });
  }
  if (drafts.length) items.push({ label: 'Bestätigen', icon: <TkIcon name="check" size={22} />, onSelect: () => confirmMany(drafts) });
  if (readable.length)
    items.push({
      label: readable.every((r) => r.status === 'confirmed') ? 'Wieder prüfen' : 'Neu lesen',
      icon: <Icon name="reset" size={22} />,
      onSelect: async () => {
        for (const r of readable) await reread(r.id!, r.status === 'confirmed');
      },
    });
  if (canShareFiles()) items.push({ label: 'Teilen', icon: <Icon name="share" size={22} />, onSelect: () => sharePhotos(ids) });
  items.push({ label: 'Löschen', icon: <Icon name="trash" size={22} />, danger: true, onSelect: () => deleteReceipts(ids) });
  return items;
}

/** Menü am Mauszeiger (Rechtsklick oder lange drücken); mit dem Finger startet stattdessen die Auswahl. */
export function receiptMenu(r: Receipt, at: { x: number; y: number }) {
  const id = r.id!;
  const items: MenuItem[] = [{ label: 'Auswählen', icon: <Icon name="check" size={20} />, onSelect: () => startSelection([id]) }];
  if (r.status === 'draft') {
    items.push({ label: 'Prüfen', icon: <Icon name="eye" size={20} />, onSelect: () => go(`/pruefen/${id}`) });
    items.push({ label: 'Als richtig bestätigen', icon: <TkIcon name="check" />, onSelect: () => confirmReceipt(id) });
  }
  items.push({ label: r.status === 'error' ? 'Selbst eintragen' : r.status === 'confirmed' ? 'Öffnen' : 'Ändern', icon: <TkIcon name="pen" />, onSelect: () => go(`/beleg/${id}`) });
  if (r.status === 'confirmed') items.push({ label: 'Wieder prüfen', icon: <Icon name="reset" size={20} />, onSelect: () => reread(id, true) });
  if (r.status === 'draft' || r.status === 'error') items.push({ label: 'Neu lesen lassen', icon: <Icon name="reset" size={20} />, onSelect: () => reread(id) });
  if (canShareFiles()) items.push({ label: 'Foto teilen', icon: <Icon name="share" size={20} />, onSelect: () => sharePhotos([id]) });
  items.push({ label: 'Löschen', icon: <Icon name="trash" size={20} />, danger: true, onSelect: () => deleteReceipt(id) });

  openMenu({ title: r.status === 'processing' ? 'Wird gelesen …' : r.stationName || 'Unbekannte Tankstelle', items, at });
}
