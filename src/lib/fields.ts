import type { FieldKey } from './db';
import { detectFuel, fixWordText, printedText } from './extract/receipt';
import type { OcrLine } from './ocr/types';
import { parseDe } from './format';

export type FieldGroup = 'fuel' | 'station' | 'vehicle';

export interface FieldMeta {
  key: FieldKey;
  label: string;
  group: FieldGroup;
  kind: 'text' | 'number' | 'date' | 'time';
  digits?: number;
  unit?: string;
  /** Highlight-Farbe (CSS-Variable) */
  tone: 'amount' | 'when' | 'place' | 'fuel' | 'car';
  inputmode?: 'decimal' | 'numeric' | 'tel' | 'url';
}

export const FIELDS: FieldMeta[] = [
  { key: 'fuelType', label: 'Spritart', group: 'fuel', kind: 'text', tone: 'fuel' },
  { key: 'liters', label: 'Getankt', group: 'fuel', kind: 'number', digits: 2, unit: 'l', tone: 'amount', inputmode: 'decimal' },
  { key: 'pricePerLiter', label: 'Literpreis', group: 'fuel', kind: 'number', digits: 3, unit: '€/l', tone: 'amount', inputmode: 'decimal' },
  { key: 'total', label: 'Summe', group: 'fuel', kind: 'number', digits: 2, unit: '€', tone: 'amount', inputmode: 'decimal' },
  { key: 'date', label: 'Datum', group: 'fuel', kind: 'date', tone: 'when' },
  { key: 'time', label: 'Uhrzeit', group: 'fuel', kind: 'time', tone: 'when' },
  { key: 'stationName', label: 'Tankstelle', group: 'station', kind: 'text', tone: 'place' },
  { key: 'street', label: 'Straße', group: 'station', kind: 'text', tone: 'place' },
  { key: 'zip', label: 'PLZ', group: 'station', kind: 'text', tone: 'place', inputmode: 'numeric' },
  { key: 'city', label: 'Ort', group: 'station', kind: 'text', tone: 'place' },
  { key: 'phone', label: 'Telefon', group: 'station', kind: 'text', tone: 'place', inputmode: 'tel' },
  { key: 'website', label: 'Website', group: 'station', kind: 'text', tone: 'place', inputmode: 'url' },
  { key: 'odometerKm', label: 'Kilometerstand', group: 'vehicle', kind: 'number', digits: 0, unit: 'km', tone: 'car', inputmode: 'numeric' },
  { key: 'rangeBefore', label: 'Reichweite vorher', group: 'vehicle', kind: 'number', digits: 0, unit: 'km', tone: 'car', inputmode: 'numeric' },
  { key: 'rangeAfter', label: 'Reichweite nachher', group: 'vehicle', kind: 'number', digits: 0, unit: 'km', tone: 'car', inputmode: 'numeric' },
];

export const FUEL_TYPES = ['Super E10', 'Super E5', 'Super Plus', 'Diesel', 'Premium Diesel', 'LPG', 'CNG', 'HVO100', 'AdBlue'];

/** Felder, die man aus einer angetippten OCR-Zeile übernehmen kann */
export const ASSIGNABLE = FIELDS.filter((f) => f.group !== 'vehicle');

/** Liest aus einer Zeile den Wert für ein bestimmtes Feld. */
export function valueFromLine(line: OcrLine, f: FieldMeta): string | number | null {
  const t = line.text;
  switch (f.kind) {
    case 'number': {
      const re = f.digits === 3 ? /\d[,.]\d{3}/ : f.digits === 2 ? /\d{1,4}[,.]\d{2}(?!\d)/ : /\d[\d.]*/;
      const m = t.match(re);
      return m ? parseDe(m[0].replace(/\.(?=\d{3})/, f.digits === 0 ? '' : '.')) : null;
    }
    case 'date': {
      const m = t.match(/(\d{1,2})[.\s](\d{1,2})[.\s](\d{4}|\d{2})/);
      if (!m) return null;
      const y = m[3].length === 2 ? `20${m[3]}` : m[3];
      return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    }
    case 'time': {
      const m = t.match(/([01]?\d|2[0-3])[:.\s](\d{2})(?:[:.\s](\d{2}))?/);
      return m ? `${m[1].padStart(2, '0')}:${m[2]}${m[3] ? ':' + m[3] : ''}` : null;
    }
    default: {
      if (f.key === 'fuelType') return detectFuel(t);
      if (f.key === 'zip') return t.match(/(?<!\d)\d{5}(?!\d)/)?.[0] ?? null;
      if (f.key === 'city') {
        const m = printedText(line).match(/(?<!\d)\d{5}\s*(\p{L}[\p{L}\-. ]*)/u);
        return m ? fixWordText(m[1]) : null;
      }
      if (f.key === 'phone') {
        const m = t.match(/\(?0\d[\d()\s/\-]{4,}\d/);
        return m && m[0].replace(/\D/g, '').length >= 6 ? m[0].trim() : null;
      }
      if (f.key === 'website') {
        const m = t.match(/(?:w{2,}\s*[.,]?\s*)?([a-z0-9][a-z0-9\-]+)\s*[.,]\s*(de|com|eu|net|info)\b/i);
        return m && /w{2,}/i.test(t) ? `www.${m[1].toLowerCase()}.${m[2].toLowerCase()}` : null;
      }
      const s = fixWordText(printedText(line));
      return s.replace(/[^\p{L}]/gu, '').length >= 3 ? s : null;
    }
  }
}
