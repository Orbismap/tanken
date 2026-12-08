/**
 * Erfassen: Kamera des Handys → Foto speichern → Kilometerstand → Reichweite → fertig.
 * Die Texterkennung läuft danach im Hintergrund; geprüft wird später im Prüfstapel.
 * Kein eigener Sucher: der Browser bekommt nur Videobilder, die Kamera-App macht schärfere Fotos (Fokus, Mehrbild-Verarbeitung).
 */
import { signal } from '@preact/signals';
import { addPhotos, holdProcessing } from '../lib/pipeline';
import { go } from './router';

/** id ist null, solange das Foto noch gespeichert wird; die Eingabe startet trotzdem sofort. */
export type Flow = { step: 'km' | 'range'; id: number | null };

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

/** Foto, das gerade gespeichert wird (für die Eingabe, die schon läuft). */
export let saving: Promise<number | null> = Promise.resolve(null);

export async function savePhotos(files: Blob[]) {
  // ein Foto: sofort Kilometerstand fragen, das Speichern läuft nebenher; mehrere (aus der Galerie): ab in die Liste
  const single = files.length === 1;
  holdProcessing(single);
  if (single) flow.value = { step: 'km', id: null };
  adding.value = true;
  saving = addPhotos(files)
    .then((ids) => ids[0] ?? null)
    .catch(() => null);
  try {
    const id = await saving;
    if (single && flow.value && flow.value.id == null) flow.value = { ...flow.value, id };
    if (!single) go('/');
  } finally {
    adding.value = false;
  }
}

export function pickPhotos(source: 'camera' | 'gallery') {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  if (source === 'camera') input.setAttribute('capture', 'environment');
  else input.multiple = true;
  input.addEventListener('change', () => {
    if (input.files?.length) void savePhotos(Array.from(input.files));
  });
  input.click();
}
