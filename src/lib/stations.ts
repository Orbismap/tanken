/**
 * Tankstellen ergeben sich aus den Belegen: gleiche PLZ + Straße = gleiche Tankstelle.
 * Favorit und Koordinaten liegen in `db.places` unter demselben Schlüssel.
 */
import { db, type Place, type Receipt } from './db';

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/str(asse|aße|\.)?\b/g, 'str')
    .replace(/[^\p{L}\d]/gu, '');

/** Schlüssel einer Tankstelle, oder null, wenn der Beleg zu wenig über sie sagt. */
export function stationKey(r: Pick<Receipt, 'zip' | 'street' | 'stationName' | 'city'>): string | null {
  if (r.zip && r.street) return `${r.zip}|${norm(r.street)}`;
  if (r.zip && r.stationName) return `${r.zip}|${norm(r.stationName)}`;
  if (r.city && r.stationName) return `${norm(r.city)}|${norm(r.stationName)}`;
  return null;
}

/** Belege, die in Auswertungen zählen (fertig gelesen, mit Summe oder Litern). */
export const usable = (r: Receipt) => (r.status === 'confirmed' || r.status === 'draft') && (r.total != null || r.liters != null);

/**
 * Zählbare Belege ohne Doppelte: derselbe Beleg zweimal fotografiert hat gleiches Datum, gleiche Uhrzeit und gleiche Summe.
 * Behalten wird der geprüfte bzw. zuerst angelegte.
 */
/** Schlüssel, an dem ein doppelt fotografierter Beleg zu erkennen ist; null, wenn dafür Angaben fehlen. */
export const duplicateKey = (r: Pick<Receipt, 'date' | 'time' | 'total'>) => (r.date && r.time && r.total != null ? `${r.date}|${r.time.slice(0, 5)}|${r.total}` : null);

/** Ein anderer Beleg mit demselben Schlüssel (der geprüfte bzw. ältere). */
export async function findDuplicate(r: Receipt): Promise<number | null> {
  const k = duplicateKey(r);
  if (!k || !r.date) return null;
  const same = await db.receipts.where('date').equals(r.date).toArray();
  const other = same.filter((x) => x.id !== r.id && x.status !== 'error' && x.status !== 'processing' && duplicateKey(x) === k && !x.duplicateOf).sort((a, b) => (a.status === 'confirmed' ? -1 : 0) - (b.status === 'confirmed' ? -1 : 0) || a.createdAt - b.createdAt)[0];
  return other?.id ?? null;
}

export function countable(receipts: Receipt[]): Receipt[] {
  const seen = new Set<string>();
  const order = [...receipts].filter(usable).sort((a, b) => (a.status === b.status ? a.createdAt - b.createdAt : a.status === 'confirmed' ? -1 : 1));
  return order.filter((r) => {
    const k = duplicateKey(r);
    if (!k) return true;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Zeitpunkt eines Belegs in ms (Datum + Uhrzeit, sonst Aufnahmezeit). */
export function when(r: Receipt): number {
  if (!r.date) return r.createdAt;
  return new Date(`${r.date}T${(r.time ?? '12:00').slice(0, 5)}:00`).getTime();
}

export interface PricePoint {
  t: number;
  price: number;
  receiptId: number;
}

export interface Station {
  key: string;
  name: string;
  brand: string | null;
  street: string | null;
  zip: string | null;
  city: string | null;
  receipts: Receipt[];
  visits: number;
  last: number;
  spend: number;
  liters: number;
  /** Preise je Spritart, zeitlich sortiert */
  prices: Map<string, PricePoint[]>;
  place: Place | null;
}

/** Fasst Belege zu Tankstellen zusammen; Name und Adresse kommen vom neuesten Beleg, der sie hat. */
export function buildStations(receipts: Receipt[], places: Place[]): Station[] {
  const byKey = new Map<string, Station>();
  const placeMap = new Map(places.map((p) => [p.key, p]));
  const sorted = countable(receipts).sort((a, b) => when(a) - when(b));
  for (const r of sorted) {
    const key = stationKey(r);
    if (!key) continue;
    let s = byKey.get(key);
    if (!s) {
      s = { key, name: '', brand: null, street: null, zip: null, city: null, receipts: [], visits: 0, last: 0, spend: 0, liters: 0, prices: new Map(), place: placeMap.get(key) ?? null };
      byKey.set(key, s);
    }
    s.receipts.push(r);
    s.visits++;
    s.last = Math.max(s.last, when(r));
    s.spend += r.total ?? 0;
    s.liters += r.liters ?? 0;
    // neuere Belege überschreiben, aber nur mit vorhandenen Werten
    s.name = r.stationName || s.name;
    s.brand = r.brand || s.brand;
    s.street = r.street || s.street;
    s.zip = r.zip || s.zip;
    s.city = r.city || s.city;
    if (r.fuelType && r.pricePerLiter != null) {
      const list = s.prices.get(r.fuelType) ?? [];
      list.push({ t: when(r), price: r.pricePerLiter, receiptId: r.id! });
      s.prices.set(r.fuelType, list);
    }
  }
  for (const s of byKey.values()) if (!s.name) s.name = s.brand ?? 'Unbekannte Tankstelle';
  return [...byKey.values()];
}

export const addressLine = (s: Pick<Station, 'street' | 'zip' | 'city'>) =>
  [s.street, [s.zip, s.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');

export async function toggleFavorite(key: string) {
  const p = await db.places.get(key);
  if (p) await db.places.update(key, { favorite: p.favorite ? 0 : 1 });
  else await db.places.add({ key, favorite: 1, lat: null, lon: null, query: null, geocode: null });
}

/** Spritarten nach Häufigkeit in den Belegen. */
export function fuelsByUse(receipts: Receipt[]): string[] {
  const n = new Map<string, number>();
  for (const r of countable(receipts)) if (r.fuelType) n.set(r.fuelType, (n.get(r.fuelType) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([f]) => f);
}

/** Luftlinie in km. */
export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
