/** Kurze Meldung unten, wahlweise mit „Rückgängig“: ersetzt Rückfragen wie „Wirklich löschen?“. */
import { signal } from '@preact/signals';

export type Toast = { id: number; text: string; action?: { label: string; run: () => void | Promise<void> } };
export const toastState = signal<Toast | null>(null);

let n = 0;
let timer = 0;
export function toast(text: string, action?: Toast['action']) {
  clearTimeout(timer);
  const id = ++n;
  toastState.value = { id, text, action };
  timer = window.setTimeout(() => {
    if (toastState.value?.id === id) toastState.value = null;
  }, action ? 6000 : 2500);
}
