/**
 * Regelbasierte Extraktion von Tankbeleg-Feldern aus OCR-Zeilen (deutsche Belege).
 * Läuft rein lokal; jeder Wert merkt sich, aus welcher Zeile er stammt (für Highlights).
 */
import type { Box, OcrLine } from '../ocr/types';

export interface FieldSource {
  line: number;
  box: Box;
}

export interface Field<T> {
  value: T | null;
  /** 0..1, grobe Sicherheit */
  confidence: number;
  sources: FieldSource[];
  /** z. B. "aus Liter × Preis berechnet" */
  note?: string;
}

export interface ReceiptExtraction {
  stationName: Field<string>;
  brand: Field<string>;
  street: Field<string>;
  zip: Field<string>;
  city: Field<string>;
  phone: Field<string>;
  website: Field<string>;
  fuelType: Field<string>;
  fuelNameRaw: Field<string>;
  liters: Field<number>;
  pricePerLiter: Field<number>;
  total: Field<number>;
  /** "YYYY-MM-DD" */
  date: Field<string>;
  /** "HH:MM" oder "HH:MM:SS" */
  time: Field<string>;
  /** Liter × Preis ≈ Summe erfüllt? */
  consistent: boolean;
}

const empty = <T>(): Field<T> => ({ value: null, confidence: 0, sources: [] });
const src = (lines: OcrLine[], i: number): FieldSource => ({ line: i, box: lines[i].box });
const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

// ---------------------------------------------------------------- Textkorrektur

/** Typische OCR-Verwechslungen in Wörtern (Ziffer zwischen Buchstaben → Buchstabe). */
export function fixWordText(s: string): string {
  return s
    .replace(/[^\p{Script=Latin}\p{N}\p{P}\p{S}\s]/gu, '') // z. B. chinesische Zeichen aus Mehrsprachmodellen
    .replace(/(?<=\p{L})[10]+(?=\p{L})/gu, (m) => m.replace(/1/g, 'l').replace(/0/g, 'o'))
    .replace(/(?<![\p{L}\p{N}])[1|](?=\p{Lu}\p{Ll})/gu, '') // "1Tankstelle" → "Tankstelle"
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Gedruckter Text einer Zeile: Segmente, die nah beieinander liegen (Handschrift steht meist abseits). */
export function printedText(line: OcrLine): string {
  const segs = line.segments.length ? line.segments : [{ text: line.text, box: line.box, confidence: line.confidence }];
  // Thermodruck hat gleichmäßige Zeichenbreite/-höhe; Handschrift ist meist größer.
  const cw = (s: { text: string; box: Box }) => s.box.width / Math.max(1, s.text.trim().length);
  const out = [segs[0]];
  for (let i = 1; i < segs.length; i++) {
    const prev = out[out.length - 1];
    const gap = segs[i].box.x - (prev.box.x + prev.box.width);
    if (gap > 1.5 * Math.max(segs[0].box.height, 10)) break;
    if (cw(segs[i]) / cw(segs[0]) > 1.15 || segs[i].box.height / segs[0].box.height > 1.25) break;
    out.push(segs[i]);
  }
  return out.map((s) => s.text.trim()).join(' ');
}

const stripAccents = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '');

/** Typische OCR-Verwechslungen in Zahlen (Buchstabe zwischen Ziffern → Ziffer). */
function fixNumberText(s: string): string {
  return s
    .replace(/(?<=\d)[Oo](?=[\d,.])|(?<=[\d,.])[Oo](?=\d)/g, '0')
    .replace(/(?<=\d)[Il|](?=[\d,.])|(?<=[\d,.])[Il|](?=\d)/g, '1')
    .replace(/(?<=\d)S(?=\d)/g, '5');
}

const toNum = (s: string) => Number(s.replace(',', '.'));

// ---------------------------------------------------------------- Beträge

interface NumCand {
  value: number;
  line: number;
  score: number;
}

const LITER_RE = /(\d{1,3}[,.]\d{2})\s*(?:Liter|Ltr\.?|L\b|l\b|1\b(?!\d))/g;
const PPL_RE = /(\d[,.]\d{3})(?!\d)\s*(€|EUR|E)?\s*(\/)?/g;
const MONEY_RE = /(\d{1,4}[,.]\d{2})(?![\d,.]*\d{3})(?!\d)/g;
const TOTAL_KEYS = /(gesamtbetrag|summe|total|betrag|brutto|zu zahlen|bar\b|ec.?karte|girocard|mastercard|visa|eur\s*\d)/i;

function collectLiters(lines: OcrLine[]): NumCand[] {
  const out: NumCand[] = [];
  lines.forEach((l, i) => {
    const t = fixNumberText(l.text);
    for (const m of t.matchAll(LITER_RE)) {
      const v = toNum(m[1]);
      if (v < 0.5 || v > 250) continue;
      // "/Liter" gehört zum Literpreis
      const after = t.slice((m.index ?? 0) + m[1].length, (m.index ?? 0) + m[0].length + 2);
      if (/\//.test(t.slice((m.index ?? 0) + m[1].length - 1, (m.index ?? 0) + m[1].length + 3))) continue;
      out.push({ value: v, line: i, score: /liter/i.test(after) ? 2 : 1 });
    }
  });
  return out;
}

function collectPpl(lines: OcrLine[]): NumCand[] {
  const out: NumCand[] = [];
  lines.forEach((l, i) => {
    const t = fixNumberText(l.text);
    for (const m of t.matchAll(PPL_RE)) {
      const v = toNum(m[1]);
      if (v < 0.5 || v > 4) continue;
      let score = 1;
      if (m[3] || /\/\s*(l|liter|1)\b/i.test(t)) score += 2;
      if (m[2]) score += 1;
      out.push({ value: v, line: i, score });
    }
  });
  return out;
}

function collectMoney(lines: OcrLine[]): NumCand[] {
  const out: NumCand[] = [];
  lines.forEach((l, i) => {
    const t = fixNumberText(l.text);
    if (/mwst|netto|ust\b|steuer/i.test(t) && !/brutto/i.test(t)) return;
    for (const m of t.matchAll(MONEY_RE)) {
      const v = toNum(m[1]);
      if (v < 1 || v > 999) continue;
      const tail = t.slice((m.index ?? 0) + m[1].length, (m.index ?? 0) + m[1].length + 5);
      let score = 0;
      if (/€|EUR|E\s*UR|\*/i.test(tail) || /(€|EUR)\s*$/i.test(t.slice(0, m.index))) score += 1;
      if (TOTAL_KEYS.test(t)) score += 2;
      if (/liter/i.test(tail)) continue;
      out.push({ value: v, line: i, score });
    }
  });
  return out;
}

function bestBy<T extends NumCand>(c: T[]): T | undefined {
  return [...c].sort((a, b) => b.score - a.score)[0];
}

/** Gruppiert gleiche Werte und summiert die Scores (mehrfach gedruckte Summe ⇒ sicherer). */
function group(c: NumCand[]) {
  const m = new Map<number, { value: number; score: number; lines: number[] }>();
  for (const x of c) {
    const g = m.get(x.value) ?? { value: x.value, score: 0, lines: [] };
    g.score += x.score + 1;
    g.lines.push(x.line);
    m.set(x.value, g);
  }
  return [...m.values()].sort((a, b) => b.score - a.score);
}

function extractAmounts(lines: OcrLine[]) {
  const L = group(collectLiters(lines));
  const P = group(collectPpl(lines));
  const T = group(collectMoney(lines));

  const liters = empty<number>();
  const ppl = empty<number>();
  const total = empty<number>();
  const set = (f: Field<number>, v: number, conf: number, ls: number[], note?: string) => {
    f.value = v;
    f.confidence = conf;
    f.sources = [...new Set(ls)].map((i) => src(lines, i));
    if (note) f.note = note;
  };

  // 1) konsistentes Tripel suchen
  let best: { l: (typeof L)[0]; p: (typeof P)[0]; t: (typeof T)[0]; s: number } | null = null;
  for (const l of L)
    for (const p of P)
      for (const t of T) {
        if (Math.abs(round(l.value * p.value, 2) - t.value) < 0.001) {
          const s = l.score + p.score + t.score;
          if (!best || s > best.s) best = { l, p, t, s };
        }
      }
  if (best) {
    set(liters, best.l.value, 0.97, best.l.lines);
    set(ppl, best.p.value, 0.97, best.p.lines);
    set(total, best.t.value, 0.97, best.t.lines);
    return { liters, ppl, total, consistent: true };
  }

  // 2) Zwei von drei Werten sicher → dritten rechnen
  const l0 = L[0];
  const p0 = P[0];
  const t0 = T[0];
  if (l0 && p0) {
    const calc = round(l0.value * p0.value, 2);
    set(liters, l0.value, 0.8, l0.lines);
    set(ppl, p0.value, 0.8, p0.lines);
    // Steht eine teilweise lesbare Summe auf dem Beleg, die dazu passt?
    const partial = lines.findIndex((ln) => {
      const digits = fixNumberText(ln.text).replace(/[^\d]/g, '');
      const want = calc.toFixed(2).replace('.', '');
      return digits.includes(want.slice(0, want.length - 1));
    });
    set(total, calc, partial >= 0 ? 0.75 : 0.6, partial >= 0 ? [partial] : [], 'aus Liter × Literpreis berechnet');
    return { liters, ppl, total, consistent: false };
  }
  if (t0 && p0) {
    const calcL = round(t0.value / p0.value, 2);
    set(total, t0.value, 0.7, t0.lines);
    set(ppl, p0.value, 0.7, p0.lines);
    set(liters, calcL, 0.55, [], 'aus Summe ÷ Literpreis berechnet');
    return { liters, ppl, total, consistent: false };
  }
  if (t0 && l0) {
    set(total, t0.value, 0.7, t0.lines);
    set(liters, l0.value, 0.7, l0.lines);
    set(ppl, round(t0.value / l0.value, 3), 0.5, [], 'aus Summe ÷ Liter berechnet');
    return { liters, ppl, total, consistent: false };
  }
  if (l0) set(liters, l0.value, 0.5, l0.lines);
  if (p0) set(ppl, p0.value, 0.5, p0.lines);
  const tb = bestBy(collectMoney(lines));
  if (tb) set(total, tb.value, 0.4, [tb.line]);
  return { liters, ppl, total, consistent: false };
}

// ---------------------------------------------------------------- Spritart

const FUELS: [RegExp, string][] = [
  [/(V.?POWER|ULTIMATE|EXCELLIUM|PREMIUM|MAXX?MOTION|ACTIFUEL)\s*DIESEL/, 'Premium Diesel'],
  [/HVO\s*1?0?0?/, 'HVO100'],
  [/AD\s*BLUE/, 'AdBlue'],
  [/\bDIESEL\b|\bDIESE[L1I]\b/, 'Diesel'],
  [/\bLPG\b|AUTOGAS/, 'LPG'],
  [/\bCNG\b|ERDGAS/, 'CNG'],
  [/SUPER\s*PLUS|SUPERPLUS|V.?POWER|ULTIMATE\s*10[02]|EXCELLIUM\s*(SUPER|98|100)|SUPER\s*98|\bSP\s*98/, 'Super Plus'],
  [/\bE\s*[1IL][0OD]\b|SUPER\s*(FUEL\s*SAVE\s*)?E\s*[1IL][0OD]/, 'Super E10'],
  [/\bE\s*5\b|SUPER\s*95|SUPER\s*(FUEL\s*SAVE\s*)?E\s*5|\bSUPER\b/, 'Super E5'],
];

/** Kanonische Spritart aus einem Text, oder null. */
export function detectFuel(text: string): string | null {
  const up = stripAccents(text).toUpperCase();
  return FUELS.find(([re]) => re.test(up))?.[1] ?? null;
}

function extractFuel(lines: OcrLine[], nearLine: number | undefined) {
  const fuel = empty<string>();
  const raw = empty<string>();
  const order = lines.map((_, i) => i);
  if (nearLine !== undefined) order.sort((a, b) => Math.abs(a - nearLine) - Math.abs(b - nearLine));
  for (const [re, name] of FUELS) {
    for (const i of order) {
      const up = stripAccents(lines[i].text).toUpperCase();
      const m = up.match(re);
      if (!m) continue;
      if (nearLine !== undefined && Math.abs(i - nearLine) > 4) continue;
      fuel.value = name;
      fuel.confidence = nearLine !== undefined ? 0.95 : 0.7;
      fuel.sources = [src(lines, i)];
      const rawM = lines[i].text.match(/[*#]?\s*(?:\d{3,}\s+)?([A-Za-zÄÖÜäöü][A-Za-z0-9 .\-]*?(?:E\s*[1IlL][0OoD]|E\s*5|Diesel|Plus|95|98|100|LPG|Autogas|AdBlue))\b/i);
      raw.value = rawM ? fixWordText(rawM[1]).replace(/^\*/, '') : name;
      raw.confidence = fuel.confidence;
      raw.sources = fuel.sources;
      return { fuel, raw };
    }
  }
  return { fuel, raw };
}

// ---------------------------------------------------------------- Datum & Uhrzeit

function validDate(d: number, m: number, y: number) {
  return d >= 1 && d <= 31 && m >= 1 && m <= 12 && y >= 2000 && y <= 2099;
}

function extractDateTime(lines: OcrLine[]) {
  const date = empty<string>();
  const time = empty<string>();
  const dates = new Map<string, { score: number; lines: number[] }>();
  const times: { v: string; score: number; line: number }[] = [];

  lines.forEach((l, i) => {
    // "28.08.202516:06:55" → Datum und Uhrzeit trennen
    let t = fixNumberText(l.text).replace(/(\d{1,2}[.,]\d{1,2}[.,]\d{4})(?=\d)/g, '$1 ');
    const hasDateKey = /datum|date/i.test(t);
    const hasTimeKey = /uhrzeit|zeit|time/i.test(t);
    for (const m of t.matchAll(/(?<![\d/])(\d{1,2})[.,\s]\s?(\d{1,2})[.,]\s?(\d{4}|\d{2})(?![\d,]|\.\d)/g)) {
      let y = Number(m[3]);
      if (y < 100) y += 2000;
      const d = Number(m[1]);
      const mo = Number(m[2]);
      if (!validDate(d, mo, y)) continue;
      const key = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const e = dates.get(key) ?? { score: 0, lines: [] };
      e.score += 1 + (hasDateKey ? 2 : 0) + (m[3].length === 4 ? 1 : 0);
      e.lines.push(i);
      dates.set(key, e);
    }
    // "Datum 29.09.20.25" – Trennzeichen verrutscht: nur die Ziffern hinter "Datum" werten
    if (/^\s*datum\b(?!\s*\/)/i.test(t)) {
      const dg = t.replace(/^.*?datum/i, '').replace(/\D/g, '');
      if (dg.length === 8 || dg.length === 6) {
        const d = Number(dg.slice(0, 2));
        const mo = Number(dg.slice(2, 4));
        const y = dg.length === 8 ? Number(dg.slice(4)) : 2000 + Number(dg.slice(4));
        if (validDate(d, mo, y)) {
          const key = `${y}-${dg.slice(2, 4)}-${dg.slice(0, 2)}`;
          const e = dates.get(key) ?? { score: 0, lines: [] };
          e.score += 2;
          e.lines.push(i);
          dates.set(key, e);
        }
      }
    }
    // Datumsangaben entfernen, damit "15.08.25" nicht als Uhrzeit 15:08:25 gilt
    t = t.replace(/(?<![\d/])(\d{1,2})[.,\s]\s?(\d{1,2})[.,]\s?(\d{4}|\d{2})(?![\d,]|\.\d)/g, (all, d, mo, y) =>
      validDate(Number(d), Number(mo), Number(y) < 100 ? Number(y) + 2000 : Number(y)) ? ' # ' : all,
    );
    for (const m of t.matchAll(/(?<![\d.,/])([01]?\d|2[0-3])[:.](\d{2})(?:[:.](\d{2}))?(?![\d.,/])/g)) {
      if (Number(m[2]) > 59 || (m[3] && Number(m[3]) > 59)) continue;
      const v = `${m[1].padStart(2, '0')}:${m[2]}${m[3] ? ':' + m[3] : ''}`;
      times.push({ v, score: 1 + (hasTimeKey ? 2 : 0) + (m[3] ? 1 : 0), line: i });
    }
    // "Uhrzeit 13 53 46" oder "Uhrzeit 1353 46" – Doppelpunkte verblasst
    if (/uhrzeit/i.test(t)) {
      const digits = t.replace(/^.*?uhrzeit/i, '').replace(/\D/g, '');
      if (digits.length === 6 || digits.length === 4) {
        const h = Number(digits.slice(0, 2));
        const mi = Number(digits.slice(2, 4));
        const s = digits.length === 6 ? Number(digits.slice(4, 6)) : undefined;
        if (h <= 23 && mi <= 59 && (s === undefined || s <= 59)) {
          const v = `${digits.slice(0, 2)}:${digits.slice(2, 4)}${s !== undefined ? ':' + digits.slice(4, 6) : ''}`;
          times.push({ v, score: 3, line: i });
        }
      }
    }
  });

  const bestDate = [...dates.entries()].sort((a, b) => b[1].score - a[1].score)[0];
  if (bestDate) {
    date.value = bestDate[0];
    date.confidence = Math.min(0.97, 0.6 + bestDate[1].score * 0.1);
    date.sources = [...new Set(bestDate[1].lines)].map((i) => src(lines, i));
  }
  // gleiche Minute zusammenfassen, Sekunden bevorzugen
  const byMinute = new Map<string, { v: string; score: number; lines: number[] }>();
  for (const t of times) {
    const k = t.v.slice(0, 5);
    const e = byMinute.get(k) ?? { v: t.v, score: 0, lines: [] };
    e.score += t.score;
    if (t.v.length > e.v.length) e.v = t.v;
    e.lines.push(t.line);
    byMinute.set(k, e);
  }
  const bestTime = [...byMinute.values()].sort((a, b) => b.score - a.score)[0];
  if (bestTime) {
    time.value = bestTime.v;
    time.confidence = Math.min(0.95, 0.5 + bestTime.score * 0.1);
    time.sources = [...new Set(bestTime.lines)].map((i) => src(lines, i));
  }
  return { date, time };
}

// ---------------------------------------------------------------- Tankstelle

const BRANDS = [
  'Shell', 'Aral', 'Esso', 'TotalEnergies', 'Total', 'JET', 'star', 'HEM', 'famila', 'Agip', 'Eni',
  'Avia', 'bft', 'OMV', 'Westfalen', 'Raiffeisen', 'Globus', 'Q1', 'Hoyer', 'Tamoil', 'Classic',
  'Orlen', 'Sprint', 'Calpam', 'Elan', 'Nordoel', 'Oil!', 'Score', 'Markant', 'Kaufland', 'Gulf',
  'Team', 'Mr. Wash', 'Supermarkt',
];

function extractStation(lines: OcrLine[], headerEnd: number) {
  const name = empty<string>();
  const brand = empty<string>();
  const street = empty<string>();
  const zip = empty<string>();
  const city = empty<string>();
  const phone = empty<string>();
  const website = empty<string>();
  const header = lines.slice(0, Math.max(1, headerEnd));

  // PLZ + Ort
  let zipLine = -1;
  for (let i = 0; i < header.length; i++) {
    const seg = header[i].segments.find((s) => /\b\d{5}\s*\p{L}/u.test(s.text)) ?? header[i];
    const m = seg.text.match(/(?<!\d)(\d{5})\s*(\p{L}[\p{L}\-. ]*\p{L})/u);
    if (m) {
      zipLine = i;
      zip.value = m[1];
      city.value = fixWordText(m[2]);
      zip.confidence = city.confidence = 0.9;
      zip.sources = city.sources = [src(lines, i)];
      break;
    }
  }

  // Straße = Zeile direkt über PLZ/Ort
  for (let i = zipLine - 1; i >= Math.max(0, zipLine - 2); i--) {
    const s = printedText(lines[i]);
    if (s.replace(/[^\p{L}]/gu, '').length < 4) continue;
    if (/\d/.test(s) || /(str|weg|chaussee|damm|platz|allee|ring|gasse|mühle|muehle)/i.test(s)) {
      street.value = fixWordText(s);
      street.confidence = 0.85;
      street.sources = [src(lines, i)];
    }
    break;
  }

  // Name: erste Kopfzeile(n) mit Marke/„Tank“, sonst erste Zeile
  const nameEnd = zipLine > 0 ? zipLine - 1 : Math.min(3, header.length);
  const cands = header.slice(0, Math.max(1, nameEnd));
  let ni = cands.findIndex((l) => /tank|station|energies|shell|aral|esso|jet\b/i.test(l.text));
  if (ni < 0) ni = 0;
  if (cands.length) {
    let text = fixWordText(printedText(cands[ni]));
    const used = [ni];
    // Marke allein in Zeile davor (z. B. "HEM" / "Tankstelle" getrennt erkannt)
    if (ni > 0 && cands[ni - 1].text.replace(/[^A-Za-z]/g, '').length <= 6 && /^tank/i.test(text.replace(/^[^A-Za-z]+/, ''))) {
      text = `${fixWordText(printedText(cands[ni - 1]))} ${text.replace(/^[^A-Za-z]+/, '')}`;
      used.unshift(ni - 1);
    }
    name.value = text.replace(/^[^\p{L}]+/u, '').trim() || null;
    name.confidence = 0.75;
    name.sources = used.map((i) => src(lines, i));
  }

  // Marke
  const all = header.map((l) => l.text).join(' ');
  const b = BRANDS.find((br) => new RegExp(`\\b${br.replace(/[.!]/g, '\\$&')}\\b`, 'i').test(all));
  if (b) {
    brand.value = b;
    brand.confidence = 0.85;
  }

  // Telefon
  for (let i = 0; i < header.length; i++) {
    for (const s of header[i].segments.length ? header[i].segments : [header[i]]) {
      const m = fixNumberText(s.text).match(/Te[l1IT]\.?\s*[:.]?\s*(\(?0\d[\d()\s/\-]{4,}\d)/i);
      if (m) {
        phone.value = m[1].replace(/\s{2,}.*$/, '').trim();
        phone.confidence = 0.85;
        phone.sources = [src(lines, i)];
        break;
      }
    }
    if (phone.value) break;
  }

  // Website
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].text.match(/w{2,}\s*[.,]?\s*([a-z0-9][a-z0-9\-]+)\s*[.,]\s*(de|com|eu|net|info)\b/i);
    if (m) {
      const dom = m[1].toLowerCase().replace(/(?<=[a-z])[17]+(?=[a-z])/g, (x) => 'l'.repeat(x.length)).replace(/(?<=[a-z])0(?=[a-z])/g, 'o');
      website.value = `www.${dom}.${m[2].toLowerCase()}`;
      website.confidence = 0.7;
      website.sources = [src(lines, i)];
      break;
    }
  }

  return { name, brand, street, zip, city, phone, website };
}

// ---------------------------------------------------------------- Hauptfunktion

export function extractReceipt(input: OcrLine[]): ReceiptExtraction {
  // nach y sortieren (Engines liefern nicht immer Lesereihenfolge)
  const lines = [...input].filter((l) => l.text.trim()).sort((a, b) => a.box.y - b.box.y);

  const amounts = extractAmounts(lines);
  const itemLine = amounts.liters.sources[0]?.line ?? amounts.ppl.sources[0]?.line;
  const { fuel, raw } = extractFuel(lines, itemLine);
  const { date, time } = extractDateTime(lines);
  const headerEnd = itemLine ?? Math.ceil(lines.length / 3);
  const st = extractStation(lines, headerEnd);

  return {
    stationName: st.name,
    brand: st.brand,
    street: st.street,
    zip: st.zip,
    city: st.city,
    phone: st.phone,
    website: st.website,
    fuelType: fuel,
    fuelNameRaw: raw,
    liters: amounts.liters,
    pricePerLiter: amounts.ppl,
    total: amounts.total,
    date,
    time,
    consistent: amounts.consistent,
  };
}

export { type OcrLine };
