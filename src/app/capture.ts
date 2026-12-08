/**
 * Erfassen: Kamera des Handys → Foto speichern → Kilometerstand → Reichweite → fertig.
 * Mehrere Fotos bilden eine Warteschlange: gleich das nächste knipsen oder mehrere aus der Galerie wählen,
 * die Eingabe geht dann Beleg für Beleg durch. Die Texterkennung läuft danach im Hintergrund.
 * Kein eigener Sucher: der Browser bekommt nur Videobilder, die Kamera-App macht schärfere Fotos (Fokus, Mehrbild-Verarbeitung).
 */
import { signal } from '@preact/signals';
import { addPhotos, holdProcessing } from '../lib/pipeline';

/** Ein Foto in der Warteschlange; id ist null, solange es noch gespeichert wird. */
export type Shot = { key: number; id: number | null; saving: Promise<number | null> };
export type Flow = { shots: Shot[]; index: number; step: 'km' | 'range' };

export const flow = signal<Flow | null>(null);
export const adding = signal(false);

/** Kamera-Knopf: öffnet die Kamera des Handys, danach Kilometerstand und Reichweite. */
export function startCapture() {
  pickPhotos('camera');
}

export function closeFlow() {
  flow.value = null;
  holdProcessing(false);
}

let nextKey = 1;
// Fotos nacheinander speichern, damit die Reihenfolge der Belege stimmt
let chain: Promise<unknown> = Promise.resolve();

export function savePhotos(files: Blob[]) {
  if (!files.length) return;
  holdProcessing(true);
  adding.value = true;
  const shots: Shot[] = files.map((file) => {
    const key = nextKey++;
    const saving = chain
      .then(() => addPhotos([file]))
      .then((ids) => ids[0] ?? null)
      .catch(() => null);
    chain = saving;
    void saving.then((id) => {
      const f = flow.value;
      if (f) flow.value = { ...f, shots: f.shots.map((s) => (s.key === key ? { ...s, id } : s)) };
    });
    return { key, id: null, saving };
  });
  const last = chain;
  void last.then(() => {
    if (chain === last) adding.value = false;
  });
  // läuft schon eine Eingabe, hinten anstellen; sonst mit dem ersten Foto beginnen
  const f = flow.value;
  flow.value = f ? { ...f, shots: [...f.shots, ...shots] } : { shots, index: 0, step: 'km' };
}

export function pickPhotos(source: 'camera' | 'gallery') {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  if (source === 'camera') input.setAttribute('capture', 'environment');
  else input.multiple = true;
  input.addEventListener('change', () => {
    if (input.files?.length) savePhotos(Array.from(input.files));
  });
  input.click();
}
