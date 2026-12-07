/** Eigener Standort für „in der Nähe“: nur im Browser, wird nirgends hingeschickt oder gespeichert. */
import { signal } from '@preact/signals';

export const here = signal<{ lat: number; lon: number } | null>(null);
export const locating = signal<'idle' | 'busy' | 'denied' | 'unavailable'>('idle');

const KEY = 'tanken.locate';

export function locate() {
  if (!('geolocation' in navigator)) {
    locating.value = 'unavailable';
    return;
  }
  locating.value = 'busy';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      here.value = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      locating.value = 'idle';
      localStorage.setItem(KEY, '1');
    },
    (err) => {
      locating.value = err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable';
      if (err.code === err.PERMISSION_DENIED) localStorage.removeItem(KEY);
    },
    { enableHighAccuracy: false, maximumAge: 5 * 60_000, timeout: 15_000 },
  );
}

/** Wer den Standort schon einmal freigegeben hat, bekommt ihn ohne erneuten Klick. */
export function locateIfAllowed() {
  if (!here.value && locating.value === 'idle' && localStorage.getItem(KEY) === '1') locate();
}
