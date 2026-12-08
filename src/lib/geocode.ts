/**
 * Adressen der Tankstellen → Koordinaten, für Karte und „in der Nähe“.
 * Nur nach Zustimmung: dafür gehen Straße, PLZ und Ort an Photon (photon.komoot.io, OpenStreetMap-Daten).
 * Belege, Fotos und der eigene Standort verlassen das Gerät nicht.
 */
import { signal } from '@preact/signals';
import { db } from './db';
import { addressLine, type Station } from './stations';
import { isHidden } from './visibility';

const KEY = 'tanken.geocode';
export const geocodeAllowed = signal(localStorage.getItem(KEY) === '1');
export const geocodeBusy = signal(false);

export function setGeocodeAllowed(on: boolean) {
  geocodeAllowed.value = on;
  localStorage.setItem(KEY, on ? '1' : '0');
}

const queryOf = (s: Station) => (s.street && (s.zip || s.city) ? addressLine(s) : null);

async function lookup(q: string): Promise<{ lat: number; lon: number } | null> {
  const url = new URL('https://photon.komoot.io/api/');
  url.searchParams.set('q', q);
  url.searchParams.set('limit', '1');
  url.searchParams.set('lang', 'de');
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Photon ${res.status}`);
  const data = await res.json();
  const c = data?.features?.[0]?.geometry?.coordinates;
  return Array.isArray(c) ? { lon: c[0], lat: c[1] } : null;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Sucht Koordinaten für alle Tankstellen, deren Adresse neu ist; eine Anfrage pro Sekunde. */
export async function geocodeStations(stations: Station[]) {
  if (!geocodeAllowed.value || geocodeBusy.value || !navigator.onLine) return;
  const todo = stations.filter((s) => {
    const q = queryOf(s);
    return q && s.place?.query !== q;
  });
  if (!todo.length) return;
  geocodeBusy.value = true;
  try {
    for (const s of todo) {
      if (isHidden()) break; // im Hintergrund nicht schreiben, später weiter
      const q = queryOf(s)!;
      let hit: { lat: number; lon: number } | null = null;
      try {
        hit = await lookup(q);
      } catch {
        break; // offline oder Dienst nicht erreichbar: später erneut
      }
      const prev = await db.places.get(s.key);
      await db.places.put({
        key: s.key,
        favorite: prev?.favorite ?? 0,
        lat: hit?.lat ?? null,
        lon: hit?.lon ?? null,
        query: q,
        geocode: hit ? 'ok' : 'none',
      });
      await pause(1000);
    }
  } finally {
    geocodeBusy.value = false;
  }
}
