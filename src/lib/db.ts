import Dexie, { type EntityTable } from 'dexie';
import type { Box, OcrResult } from './ocr/types';
import type { ReceiptExtraction } from './extract/receipt';
import type { TseData } from './extract/tse';

export type ReceiptStatus = 'processing' | 'draft' | 'confirmed' | 'error';

/** Alle Felder, die der Nutzer im Prüf-Screen sieht und bearbeiten kann. */
export interface ReceiptFields {
  stationName: string | null;
  street: string | null;
  zip: string | null;
  city: string | null;
  phone: string | null;
  website: string | null;
  fuelType: string | null;
  liters: number | null;
  pricePerLiter: number | null;
  total: number | null;
  /** YYYY-MM-DD */
  date: string | null;
  /** HH:MM[:SS] */
  time: string | null;
  odometerKm: number | null;
  rangeBefore: number | null;
  rangeAfter: number | null;
}

export type FieldKey = keyof ReceiptFields;

export interface Receipt extends ReceiptFields {
  id?: number;
  status: ReceiptStatus;
  createdAt: number;
  updatedAt: number;
  brand: string | null;
  fuelNameRaw: string | null;
  /** Wo im Foto steht der Wert? (für Highlights) */
  boxes: Partial<Record<FieldKey, Box[]>>;
  /** Sicherheit 0..1 je Feld aus der Erkennung */
  confidence: Partial<Record<FieldKey, number>>;
  notes: Partial<Record<FieldKey, string>>;
  ocr: OcrResult | null;
  tse: TseData | null;
  /** Beim Erfassen angegeben; false = nur nachgetankt (zählt nicht als Messpunkt für den Verbrauch) */
  fullTank?: boolean | null;
  /** Gleicher Beleg schon vorhanden (gleiches Datum, gleiche Uhrzeit, gleiche Summe): dessen id */
  duplicateOf?: number | null;
  /** Nutzer hat „Behalten“ gewählt: nicht mehr als doppelt melden */
  keepDuplicate?: boolean;
  /** „Wieder prüfen“: nach dem erneuten Lesen nur fehlende Werte ergänzen */
  refill?: boolean;
  /** Unklarer Treffer in OpenStreetMap, als Vorschlag zum Übernehmen */
  osm?: OsmSuggestion | null;
  /** Wann gegen OpenStreetMap geprüft (oder durch eine bekannte Tankstelle unnötig) */
  osmChecked?: number | null;
  error?: string;
}

export interface OsmSuggestion {
  name: string | null;
  street: string | null;
  zip: string | null;
  city: string | null;
  lat: number | null;
  lon: number | null;
  osmId: string;
}

export interface ReceiptImage {
  receiptId: number;
  photo: Blob;
  thumb: Blob;
  width: number;
  height: number;
}

/** Was die App über eine Tankstelle zusätzlich weiß: Favorit und Koordinaten. Die Tankstelle selbst ergibt sich aus den Belegen. */
export interface Place {
  /** stationKey() der Tankstelle */
  key: string;
  favorite: 0 | 1;
  lat: number | null;
  lon: number | null;
  /** Mit welcher Adresse zuletzt gesucht wurde; ändert sie sich, wird neu gesucht. */
  query: string | null;
  geocode: 'ok' | 'none' | null;
  /** Tankerkönig-ID der Tankstelle, sobald zugeordnet (für Live-Preise) */
  tkId?: string | null;
  /** Wann zuletzt vergeblich nach der Tankerkönig-ID gesucht wurde */
  tkTried?: number | null;
}

export const db = new Dexie('tanken') as Dexie & {
  receipts: EntityTable<Receipt, 'id'>;
  images: EntityTable<ReceiptImage, 'receiptId'>;
  places: EntityTable<Place, 'key'>;
};

db.version(1).stores({
  receipts: '++id, status, date, createdAt, zip',
  images: 'receiptId',
});
db.version(2).stores({
  places: 'key',
});

export const emptyFields = (): ReceiptFields => ({
  stationName: null,
  street: null,
  zip: null,
  city: null,
  phone: null,
  website: null,
  fuelType: null,
  liters: null,
  pricePerLiter: null,
  total: null,
  date: null,
  time: null,
  odometerKm: null,
  rangeBefore: null,
  rangeAfter: null,
});

/** Übernimmt eine Extraktion in Receipt-Felder (inkl. Boxen und Sicherheiten). */
export function fieldsFromExtraction(ext: ReceiptExtraction): Pick<Receipt, FieldKey | 'brand' | 'fuelNameRaw' | 'boxes' | 'confidence' | 'notes'> {
  const map: [FieldKey, keyof ReceiptExtraction][] = [
    ['stationName', 'stationName'],
    ['street', 'street'],
    ['zip', 'zip'],
    ['city', 'city'],
    ['phone', 'phone'],
    ['website', 'website'],
    ['fuelType', 'fuelType'],
    ['liters', 'liters'],
    ['pricePerLiter', 'pricePerLiter'],
    ['total', 'total'],
    ['date', 'date'],
    ['time', 'time'],
  ];
  const out: any = { ...emptyFields(), boxes: {}, confidence: {}, notes: {} };
  for (const [k, e] of map) {
    const f = ext[e] as any;
    out[k] = f.value;
    out.confidence[k] = f.confidence;
    if (f.sources.length) out.boxes[k] = f.sources.map((s: any) => s.box);
    if (f.note) out.notes[k] = f.note;
  }
  out.brand = ext.brand.value;
  out.fuelNameRaw = ext.fuelNameRaw.value;
  return out;
}
