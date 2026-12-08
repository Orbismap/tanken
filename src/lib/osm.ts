/**
 * Name und Adresse gegen OpenStreetMap prüfen (über Photon, nur Tankstellen: amenity=fuel).
 * Eindeutiger Treffer: Werte werden übernommen, der gelesene Text bleibt als Hinweis am Feld.
 * Unklar: der beste Treffer wird als Vorschlag gespeichert und im Prüfstapel angeboten.
 * Nur mit derselben Zustimmung wie die Adresssuche; es gehen nur Name, Straße, PLZ und Ort raus.
 */
import { db, type OsmSuggestion, type Receipt } from './db';
import { geocodeAllowed } from './geocode';
import { score, similar } from './learn';
import { addressLine, stationKey } from './stations';
import { isHidden } from './visibility';

type Candidate = OsmSuggestion & { points: number };

async function search(q: string): Promise<OsmSuggestion[]> {
  const url = new URL('https://photon.komoot.io/api/');
  url.searchParams.set('q', q);
  url.searchParams.set('osm_tag', 'amenity:fuel');
  url.searchParams.set('limit', '6');
  url.searchParams.set('lang', 'de');
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Photon ${res.status}`);
  const data = await res.json();
  return (data?.features ?? []).map((f: any): OsmSuggestion => {
    const p = f.properties ?? {};
    const [lon, lat] = f.geometry?.coordinates ?? [null, null];
    return {
      name: p.name ?? p.brand ?? null,
      street: p.street ? [p.street, p.housenumber].filter(Boolean).join(' ') : null,
      zip: p.postcode ?? null,
      city: p.city ?? p.town ?? p.village ?? null,
      lat,
      lon,
      osmId: `${p.osm_type ?? ''}${p.osm_id ?? ''}`,
    };
  });
}

const asStation = (c: OsmSuggestion) => ({ stationName: c.name, street: c.street, zip: c.zip, city: c.city, phone: null, website: null, brand: null });

/** Wie gut passt ein Kartentreffer zum Beleg? Fehlende Hausnummer in OSM zählt nicht als Widerspruch. */
function rank(r: Receipt, list: OsmSuggestion[]): Candidate[] {
  const seen = new Set<string>();
  return list
    .filter((c) => c.osmId && !seen.has(c.osmId) && seen.add(c.osmId))
    .map((c) => ({ ...c, points: score(r, asStation(c)) }))
    .sort((a, b) => b.points - a.points);
}

/** Felder, die aus dem Kartentreffer übernommen würden (nur, was sich unterscheidet). */
export function osmPatch(r: Receipt, c: OsmSuggestion): Partial<Receipt> {
  const patch: Partial<Receipt> = {};
  const notes = { ...r.notes };
  const confidence = { ...r.confidence };
  // OSM kennt die Hausnummer nicht immer: dann die gelesene Straße behalten, wenn sie dieselbe ist
  const street = c.street && !/\d/.test(c.street) && (similar(r.street, c.street) ?? 0) >= 0.75 ? r.street : c.street;
  const next = { stationName: c.name, street, zip: c.zip, city: c.city };
  for (const [k, v] of Object.entries(next) as [keyof typeof next, string | null][]) {
    if (!v || v === r[k]) continue;
    patch[k] = v;
    confidence[k] = 0.95;
    notes[k] = r[k] ? `Laut OpenStreetMap (gelesen: ${r[k]})` : 'Aus OpenStreetMap ergänzt';
  }
  return Object.keys(patch).length ? { ...patch, notes, confidence } : {};
}

/** Kartentreffer übernehmen; Koordinaten gleich für die Tankstelle merken (spart die Adresssuche). */
export async function applyOsm(id: number, c: OsmSuggestion) {
  const r = await db.receipts.get(id);
  if (!r) return;
  await db.receipts.update(id, { ...osmPatch(r, c), osm: null, updatedAt: Date.now() });
  const after = { ...r, ...osmPatch(r, c) };
  const key = stationKey(after);
  if (key && c.lat != null && c.lon != null) {
    const prev = await db.places.get(key);
    if (!prev?.lat) await db.places.put({ key, favorite: prev?.favorite ?? 0, lat: c.lat, lon: c.lon, query: addressLine(after) || null, geocode: 'ok' });
  }
}

const AUTO = 6;
const SUGGEST = 3;

/** Kartentreffer für einen Beleg: der beste, ob er eindeutig ist, und ob er als Vorschlag taugt. Wirft, wenn offline. */
export async function findOsm(r: Receipt): Promise<{ best: OsmSuggestion | null; points: number; clear: boolean; suggest: boolean }> {
  const place = [r.zip, r.city].filter(Boolean).join(' ');
  const queries = [
    [r.stationName, r.street, place].filter(Boolean).join(' '),
    // ohne Namen: falls OCR den Namen verlesen hat, findet die Adresse die Tankstelle trotzdem
    r.street && place ? `${r.street} ${place}` : null,
  ].filter((q): q is string => !!q && q.length > 3);
  let found: OsmSuggestion[] = [];
  for (const [i, q] of [...new Set(queries)].entries()) {
    if (i) await new Promise((ok) => setTimeout(ok, 1000));
    found = found.concat(await search(q));
  }
  const [first, second] = rank(r, found);
  if (!first) return { best: null, points: 0, clear: false, suggest: false };
  const { points, ...best } = first;
  // eindeutig: viele Übereinstimmungen, oder Name und Ort passen und kein anderer Treffer kommt infrage
  const clear = (points >= AUTO && (!second || points - second.points >= 2)) || (points >= 2.8 && (!second || second.points < 1));
  const suggest = !clear && points >= SUGGEST && Object.keys(osmPatch(r, best)).length > 0;
  return { best, points, clear, suggest };
}

/** Einen Beleg gegen die Karte prüfen. Gibt false zurück, wenn der Dienst nicht erreichbar war. */
async function checkOne(r: Receipt): Promise<boolean> {
  let hit: Awaited<ReturnType<typeof findOsm>>;
  try {
    hit = await findOsm(r);
  } catch {
    return false;
  }
  if (hit.clear) await applyOsm(r.id!, hit.best!);
  await db.receipts.update(r.id!, { osmChecked: Date.now(), ...(hit.clear ? {} : { osm: hit.suggest ? hit.best : null }) });
  await new Promise((ok) => setTimeout(ok, 1000));
  return true;
}

let busy = false;

/** Offene Belege, die noch nicht gegen die Karte geprüft wurden; eine Anfrage pro Sekunde. */
export async function checkStationsOnline() {
  if (busy || !geocodeAllowed.value || !navigator.onLine) return;
  busy = true;
  try {
    const todo = await db.receipts.filter((r) => r.status === 'draft' && r.osmChecked == null && !!(r.stationName || r.street)).toArray();
    // im Hintergrund nicht schreiben, später weiter
    for (const r of todo) if (isHidden() || !(await checkOne(r))) break;
  } finally {
    busy = false;
  }
}
