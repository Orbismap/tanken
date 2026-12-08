/** Was man mit einem Beleg tun kann, gemeinsam für Liste, Prüfstapel und Formular. Löschen ohne Rückfrage, dafür mit „Rückgängig“. */
import { db, type Receipt } from '../lib/db';
import { enqueue } from '../lib/pipeline';
import { dateLong, eur } from '../lib/format';
import { Icon } from '../ui/icons/Icon';
import { TkIcon } from './icons';
import { openMenu, type MenuItem } from '../components/ActionMenu';
import { haptic } from './native';
import { toast } from './toast';
import { go } from './router';

export async function deleteReceipt(id: number) {
  const [r, img] = await Promise.all([db.receipts.get(id), db.images.get(id)]);
  if (!r) return;
  await db.transaction('rw', db.receipts, db.images, async () => {
    await db.receipts.delete(id);
    await db.images.delete(id);
  });
  haptic(10);
  toast('Beleg gelöscht', {
    label: 'Rückgängig',
    run: () =>
      db.transaction('rw', db.receipts, db.images, async () => {
        await db.receipts.put(r);
        if (img) await db.images.put(img);
      }),
  });
}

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

async function sharePhoto(id: number) {
  const img = await db.images.get(id);
  if (!img) return;
  const file = new File([img.photo], `tankbeleg-${id}.jpg`, { type: img.photo.type || 'image/jpeg' });
  if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(() => {});
  else toast('Teilen geht in diesem Browser nicht');
}

export function receiptMenu(r: Receipt, thumb: Blob | undefined, at: { x: number; y: number } | null) {
  const id = r.id!;
  const items: MenuItem[] = [];
  if (r.status === 'draft') {
    items.push({ label: 'Prüfen', icon: <Icon name="eye" size={20} />, onSelect: () => go(`/pruefen/${id}`) });
    items.push({ label: 'Als richtig bestätigen', icon: <TkIcon name="check" />, onSelect: () => confirmReceipt(id) });
  }
  items.push({ label: r.status === 'error' ? 'Selbst eintragen' : r.status === 'confirmed' ? 'Öffnen' : 'Ändern', icon: <TkIcon name="pen" />, onSelect: () => go(`/beleg/${id}`) });
  if (r.status === 'confirmed') items.push({ label: 'Wieder prüfen', icon: <Icon name="reset" size={20} />, onSelect: () => reread(id, true) });
  if (r.status === 'draft' || r.status === 'error') items.push({ label: 'Neu lesen lassen', icon: <Icon name="reset" size={20} />, onSelect: () => reread(id) });
  if (canShareFiles()) items.push({ label: 'Foto teilen', icon: <Icon name="share" size={20} />, onSelect: () => sharePhoto(id) });
  items.push({ label: 'Löschen', icon: <Icon name="trash" size={20} />, danger: true, onSelect: () => deleteReceipt(id) });

  const title = r.status === 'processing' ? 'Wird gelesen …' : r.stationName || 'Unbekannte Tankstelle';
  const sub = [dateLong(r.date), r.total != null ? eur(r.total) : null].filter(Boolean).join(', ') || undefined;
  openMenu({ title, sub, thumb, items, at });
}
