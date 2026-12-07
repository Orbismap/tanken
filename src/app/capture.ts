/** Fotos aufnehmen oder aus der Galerie wählen; ein einzelnes Foto öffnet direkt den Prüf-Screen. */
import { signal } from '@preact/signals';
import { addPhotos } from '../lib/pipeline';
import { go } from './router';

export const adding = signal(false);

export function pickPhotos(source: 'camera' | 'gallery') {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  if (source === 'camera') input.setAttribute('capture', 'environment');
  else input.multiple = true;
  input.addEventListener('change', async () => {
    if (!input.files?.length) return;
    adding.value = true;
    try {
      const ids = await addPhotos(input.files);
      go(ids.length === 1 ? `/beleg/${ids[0]}` : '/');
    } finally {
      adding.value = false;
    }
  });
  input.click();
}
