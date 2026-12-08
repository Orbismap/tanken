/**
 * Erfassen: Kamera des Handys → Foto speichern → Kilometerstand → Reichweite → fertig.
 * Die Texterkennung läuft danach im Hintergrund; geprüft wird später im Prüfstapel.
 * Kein eigener Sucher: der Browser bekommt nur Videobilder, die Kamera-App macht schärfere Fotos (Fokus, Mehrbild-Verarbeitung).
 */
import { signal } from '@preact/signals';
import { addPhotos } from '../lib/pipeline';
import { go } from './router';

export type Flow = { step: 'km' | 'range'; id: number };

export const flow = signal<Flow | null>(null);
export const adding = signal(false);

/** Kamera-Knopf: öffnet die Kamera des Handys, danach Kilometerstand und Reichweite. */
export function startCapture() {
  pickPhotos('camera');
}

export function closeFlow() {
  flow.value = null;
}

export async function savePhotos(files: Blob[]) {
  adding.value = true;
  try {
    const ids = await addPhotos(files);
    // ein Foto: gleich Kilometerstand fragen; mehrere (aus der Galerie): ab in die Liste
    if (ids.length === 1) flow.value = { step: 'km', id: ids[0]! };
    else {
      flow.value = null;
      go('/');
    }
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
