/**
 * Tankstellen anlernen: geprüfte Belege sind die Referenz. Liest die Erkennung eine Tankstelle, die einer bekannten
 * sehr ähnlich ist (gleiche PLZ, fast gleiche Straße, gleiches Telefon …), ist es fast immer dieselbe.
 * Dann gelten Name und Adresse so, wie sie schon einmal bestätigt wurden: OCR-Tippfehler verschwinden,
 * und der Beleg landet bei derselben Tankstelle.
 */
import { db, type Receipt } from './db';
import { stationKey, when } from './stations';

const STATION = ['stationName', 'street', 'zip', 'city', 'phone', 'website'] as const;
type StationField = (typeof STATION)[number];
type StationData = Pick<Receipt, StationField | 'brand'>;

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/str(asse|aße|\.)?\b/g, 'str')
    .replace(/[^\p{L}\d]/gu, '');
const digits = (s: string) => s.replace(/\D/g, '').replace(/^49/, '0');

function distance(a: string, b: string) {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

/** Ähnlichkeit 0..1 zweier Texte (nach Normalisierung); null, wenn einer fehlt. */
export function similar(a: string | null, b: string | null): number | null {
  if (!a || !b) return null;
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return null;
  if (x === y) return 1;
  // „Aral“ gegen „Aral Tankstelle Musterstadt“: enthält den anderen ganz
  if (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x))) return 0.85;
  return 1 - distance(x, y) / Math.max(x.length, y.length);
}

/** Bekannte Tankstellen aus geprüften Belegen; je Feld gilt der neueste vorhandene Wert. */
export function knownStations(receipts: Receipt[]): StationData[] {
  const byKey = new Map<string, StationData>();
  for (const r of receipts.filter((x) => x.status === 'confirmed').sort((a, b) => when(a) - when(b))) {
    const key = stationKey(r);
    if (!key) continue;
    const s = byKey.get(key) ?? { stationName: null, street: null, zip: null, city: null, phone: null, website: null, brand: null };
    for (const f of [...STATION, 'brand'] as const) s[f] = r[f] || s[f];
    byKey.set(key, s);
  }
  return [...byKey.values()];
}

/** Punkte dafür, dass beide dieselbe Tankstelle sind; stark negativ bei klarem Widerspruch. */
export function score(r: StationData, s: StationData): number {
  let p = 0;
  if (r.phone && s.phone) {
    const a = digits(r.phone);
    const b = digits(s.phone);
    if (a.length >= 6 && b.length >= 6) p += a === b ? 4 : distance(a, b) <= 1 ? 2 : -2;
  }
  if (r.zip && s.zip) {
    const d = distance(r.zip.trim(), s.zip.trim());
    p += d === 0 ? 3 : d === 1 ? 1.5 : -5;
  }
  const street = similar(r.street, s.street);
  if (street != null) p += street >= 0.75 ? 3 * street : street < 0.5 ? -4 : 0;
  const name = similar(r.stationName, s.stationName);
  if (name != null) p += name >= 0.7 ? 2 * name : 0;
  const city = similar(r.city, s.city);
  if (city != null) p += city >= 0.75 ? city : -2;
  if (r.brand && s.brand && r.brand !== s.brand) p -= 3;
  return p;
}

/** Die bekannte Tankstelle, die eindeutig passt, sonst null. */
export function matchStation(r: StationData, known: StationData[]): StationData | null {
  const ranked = known.map((s) => ({ s, p: score(r, s) })).sort((a, b) => b.p - a.p);
  const [best, second] = ranked;
  if (!best || best.p < 4.5) return null;
  if (second && best.p - second.p < 1.5) return null;
  return best.s;
}

/** Felder, die an einem neu gelesenen Beleg von der bekannten Tankstelle übernommen werden. */
export function learnedPatch(r: Receipt, known: StationData[]): Partial<Receipt> | null {
  const s = matchStation(r, known);
  if (!s) return null;
  const patch: Partial<Receipt> = {};
  const confidence = { ...r.confidence };
  const notes = { ...r.notes };
  for (const f of STATION) {
    if (!s[f] || s[f] === r[f]) continue;
    patch[f] = s[f];
    confidence[f] = 0.95;
    notes[f] = r[f] ? `Wie bei früheren Belegen (gelesen: ${r[f]})` : 'Von früheren Belegen dieser Tankstelle';
  }
  if (s.brand && !r.brand) patch.brand = s.brand;
  if (!Object.keys(patch).length) return null;
  return { ...patch, confidence, notes };
}

/** Nach der Erkennung: Name und Adresse an eine bekannte Tankstelle angleichen. */
export async function applyLearnedStation(id: number) {
  const r = await db.receipts.get(id);
  if (!r || r.status !== 'draft') return;
  const known = knownStations(await db.receipts.toArray());
  const patch = learnedPatch(r, known);
  // schon bestätigte Tankstelle: die Karte muss nicht mehr gefragt werden
  if (patch || matchStation(r, known)) await db.receipts.update(id, { ...patch, osmChecked: Date.now() });
}
