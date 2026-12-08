/** Knöpfe im Menü: alle Daten als ZIP sichern bzw. eine Sicherung einlesen. */
import { signal } from '@preact/signals';
import { exportBackup, importBackup } from '../lib/backup';
import { resumePending } from '../lib/pipeline';
import { toast } from './toast';

export const backupBusy = signal(false);

export async function saveBackup() {
  if (backupBusy.value) return;
  backupBusy.value = true;
  try {
    const { blob, name, receipts } = await exportBackup();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    toast(`${receipts === 1 ? 'Ein Beleg' : `${receipts} Belege`} gesichert`);
  } catch (e: any) {
    toast(`Sichern ging nicht: ${e?.message ?? e}`);
  } finally {
    backupBusy.value = false;
  }
}

export function loadBackup() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.zip,application/zip';
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    backupBusy.value = true;
    try {
      const { added, skipped } = await importBackup(file);
      void resumePending();
      toast(added ? `${added === 1 ? 'Ein Beleg' : `${added} Belege`} eingelesen${skipped ? `, ${skipped} schon vorhanden` : ''}` : 'Alle Belege waren schon da');
    } catch (e: any) {
      toast(`Einlesen ging nicht: ${e?.message ?? e}`);
    } finally {
      backupBusy.value = false;
    }
  });
  input.click();
}
