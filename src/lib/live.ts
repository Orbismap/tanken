/**
 * Aktuelle Spritpreise (Tankerkönig, über den eigenen Worker unter /api/live).
 * Nur nach Zustimmung: dafür gehen der auf ~1 km gerundete Standort bzw. die Lage der eigenen Tankstellen raus.
 * Eigene Tankstellen werden einmal einer Tankerkönig-ID zugeordnet; danach reicht eine Preisabfrage für alle.
 */
import { signal } from '@preact/signals';
import type { LivePrices, LiveStation } from '../../worker/tankerkoenig';
import { db } from './db';
import { distanceKm, type Station } from './stations';
import { similar } from './learn';

export type { LiveStation };
export type Kind = 'e5' | 'e10' | 'diesel';

const KEY = 'tanken.live';
export const liveAllowed = signal(localStorage.getItem(KEY) === '1');
export function setLiveAllowed(on: boolean) {
  liveAllowed.value = on;
  localStorage.setItem(KEY, on ? '1' : '0');
}

export const live = signal<{ nearby: LiveStation[]; prices: LivePrices; fetched: number; demo: boolean } | null>(null);
export const liveState = signal<'idle' | 'busy' | 'error'>('idle');

/** Spritart vom Beleg → Sorte bei Tankerkönig (Super Plus, Premium-Diesel und LPG gibt es dort nicht). */
export function kindOf(fuel: string | null | undefined): Kind | null {
  if (!fuel) return null;
  if (fuel === 'Super E10') return 'e10';
  if (fuel === 'Super E5') return 'e5';
  if (fuel === 'Diesel') return 'diesel';
  return null;
}

const r2 = (x: number) => (Math.round(x * 100) / 100).toFixed(2);

async function get<T>(path: string): Promise<T & { demo: boolean; fetched: number }> {
  const res = await fetch(path, { signal: AbortSignal.timeout(12_000) });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
  return data;
}
const list = (lat: number, lon: number, rad: number) => get<{ stations: LiveStation[] }>(`/api/live/list?lat=${r2(lat)}&lon=${r2(lon)}&rad=${rad}`);

/** Live-Tankstelle zu einer eigenen: nah beieinander (≤ 250 m) und kein klar anderer Name. */
function matchLive(s: Station, cands: LiveStation[]): LiveStation | null {
  if (s.place?.lat == null || s.place.lon == null) return null;
  const pos = { lat: s.place.lat, lon: s.place.lon };
  const near = cands
    .map((c) => ({ c, d: distanceKm(pos, { lat: c.lat, lon: c.lon }) }))
    .filter((x) => x.d <= 0.25)
    .map((x) => ({ ...x, name: Math.max(similar(s.name, x.c.name) ?? 0, similar(s.brand ?? s.name, x.c.brand) ?? 0, similar(s.street, x.c.street) ?? 0) }))
    .sort((a, b) => b.name - a.name || a.d - b.d);
  const best = near[0];
  if (!best) return null;
  // mehrere Tankstellen dicht beieinander: nur mit passendem Namen oder Straße
  return near.length === 1 || best.name >= 0.6 ? best.c : null;
}

async function remember(s: Station, tkId: string | null) {
  const prev = await db.places.get(s.key);
  const base = prev ?? { key: s.key, favorite: 0 as const, lat: s.place?.lat ?? null, lon: s.place?.lon ?? null, query: null, geocode: null };
  await db.places.put({ ...base, tkId, tkTried: tkId ? null : Date.now() });
}

let busy = false;

/**
 * Lädt die Preise in der Nähe (wenn der Standort bekannt ist) und die der eigenen Tankstellen.
 * Eigene Tankstellen ohne ID werden einmal in ihrer Umgebung gesucht (höchstens 5 pro Durchgang, nach Fehlschlag erst nach einer Woche wieder).
 */
export async function refreshLive(stations: Station[], here: { lat: number; lon: number } | null) {
  if (busy || !liveAllowed.value || !navigator.onLine) return;
  busy = true;
  liveState.value = 'busy';
  try {
    let demo = false;
    const prices: LivePrices = {};
    let nearby: LiveStation[] = [];
    if (here) {
      const res = await list(here.lat, here.lon, 5);
      demo ||= res.demo;
      nearby = res.stations;
    }
    const known = new Map<string, Station>();
    for (const s of stations) if (s.place?.tkId) known.set(s.place.tkId, s);

    // erst gegen die Liste in der Nähe zuordnen, dann gezielt in der Umgebung der Tankstelle suchen
    const week = 7 * 86_400_000;
    const todo = stations.filter((s) => !s.place?.tkId && s.place?.lat != null && !(s.place.tkTried && Date.now() - s.place.tkTried < week));
    let lookups = 0;
    for (const s of todo) {
      let hit = matchLive(s, nearby);
      let looked = false;
      if (!hit && lookups < 5) {
        lookups++;
        looked = true;
        const res = await list(s.place!.lat!, s.place!.lon!, 1);
        demo ||= res.demo;
        hit = matchLive(s, res.stations);
      }
      if (hit || looked) await remember(s, hit?.id ?? null);
      if (hit) known.set(hit.id, s);
    }

    for (const n of nearby) prices[n.id] = { e5: n.e5, e10: n.e10, diesel: n.diesel, open: n.open };
    const ids = [...known.keys()].filter((id) => !prices[id]);
    for (let i = 0; i < ids.length; i += 10) {
      const res = await get<{ prices: LivePrices }>(`/api/live/prices?ids=${ids.slice(i, i + 10).join(',')}`);
      demo ||= res.demo;
      Object.assign(prices, res.prices);
    }
    live.value = { nearby, prices, fetched: Date.now(), demo };
    liveState.value = 'idle';
  } catch {
    liveState.value = 'error';
  } finally {
    busy = false;
  }
}

/* ---------- Ort statt Standort ---------- */

export type Spot = { name: string; detail: string | null; lat: number; lon: number };
const SPOT = 'tanken.spot';
/** Gesuchter Ort für „Jetzt in der Nähe“; null = eigener Standort. Bleibt bis zum Zurücksetzen gemerkt. */
export const spot = signal<Spot | null>(JSON.parse(localStorage.getItem(SPOT) ?? 'null'));
export function setSpot(s: Spot | null) {
  spot.value = s;
  if (s) localStorage.setItem(SPOT, JSON.stringify(s));
  else localStorage.removeItem(SPOT);
}

export async function searchPlaces(q: string): Promise<Spot[]> {
  const res = await fetch(`/api/geo/search?q=${encodeURIComponent(q.trim())}`, { signal: AbortSignal.timeout(15_000) });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
  return data.hits;
}
