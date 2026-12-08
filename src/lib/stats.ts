/** Auswertungen über die Belege für das Statistik-Dashboard. */
import type { Receipt } from './db';
import { countable, when } from './stations';

export type Period = '12m' | 'year' | 'all';

export function inPeriod(receipts: Receipt[], period: Period, now = Date.now()): Receipt[] {
  const list = countable(receipts);
  if (period === 'all') return list;
  const d = new Date(now);
  const from = period === 'year' ? new Date(d.getFullYear(), 0, 1).getTime() : new Date(d.getFullYear(), d.getMonth() - 11, 1).getTime();
  return list.filter((r) => when(r) >= from);
}

export interface Totals {
  spend: number;
  liters: number;
  stops: number;
  /** Ø Literpreis über alle Sorten, mit Litern gewichtet */
  avgPrice: number | null;
  unchecked: number;
}

export function totals(list: Receipt[]): Totals {
  let spend = 0;
  let liters = 0;
  let paid = 0;
  let paidLiters = 0;
  for (const r of list) {
    spend += r.total ?? 0;
    liters += r.liters ?? 0;
    if (r.total != null && r.liters) {
      paid += r.total;
      paidLiters += r.liters;
    }
  }
  return { spend, liters, stops: list.length, avgPrice: paidLiters ? paid / paidLiters : null, unchecked: list.filter((r) => r.status === 'draft').length };
}

export interface MonthBucket {
  key: string;
  start: number;
  spend: number;
  liters: number;
  stops: number;
}

/** Monate vom ersten bis zum letzten Beleg (bei 12 Monaten immer alle 12), auch leere. */
export function months(list: Receipt[], period: Period, now = Date.now()): MonthBucket[] {
  if (!list.length && period === 'all') return [];
  const times = list.map(when);
  const d = new Date(now);
  let start: Date;
  if (period === '12m') start = new Date(d.getFullYear(), d.getMonth() - 11, 1);
  else if (period === 'year') start = new Date(d.getFullYear(), 0, 1);
  else {
    const first = new Date(Math.min(...times));
    start = new Date(first.getFullYear(), first.getMonth(), 1);
  }
  const end = period === 'all' ? new Date(Math.max(...times, now)) : d;
  const out: MonthBucket[] = [];
  for (let m = new Date(start); m <= end; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
    out.push({ key: `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`, start: m.getTime(), spend: 0, liters: 0, stops: 0 });
  }
  for (const r of list) {
    const t = new Date(when(r));
    const b = out.find((x) => x.key === `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`);
    if (!b) continue;
    b.spend += r.total ?? 0;
    b.liters += r.liters ?? 0;
    b.stops++;
  }
  return out;
}

export interface PriceSample {
  t: number;
  price: number;
  receipt: Receipt;
}

export function priceSeries(list: Receipt[], fuel: string): PriceSample[] {
  return list
    .filter((r) => r.fuelType === fuel && r.pricePerLiter != null)
    .map((r) => ({ t: when(r), price: r.pricePerLiter!, receipt: r }))
    .sort((a, b) => a.t - b.t);
}

export interface Consumption {
  t: number;
  km: number;
  liters: number;
  per100: number;
}

/**
 * Verbrauch zwischen zwei Tankstopps mit Kilometerstand (Annahme: dort jeweils vollgetankt). Liter = alles, was nach dem
 * ersten bis einschließlich zum zweiten Stopp getankt wurde, also auch Zwischenstopps ohne Kilometerstand.
 */
export function consumption(list: Receipt[]): Consumption[] {
  const byTime = list.filter((r) => r.liters).sort((a, b) => when(a) - when(b));
  const marks = byTime.filter((r) => r.odometerKm != null && r.fullTank !== false);
  const out: Consumption[] = [];
  for (let i = 1; i < marks.length; i++) {
    const a = marks[i - 1]!;
    const b = marks[i]!;
    const km = b.odometerKm! - a.odometerKm!;
    // Tippfehler, oder es fehlen Belege: mehr als eine Tankfüllung Strecke (Reichweite nach dem Tanken, sonst 900 km)
    if (km < 50 || km > (a.rangeAfter ?? 900) * 1.15) continue;
    const liters = byTime.filter((r) => when(r) > when(a) && when(r) <= when(b)).reduce((sum, r) => sum + r.liters!, 0);
    out.push({ t: when(b), km, liters, per100: (liters / km) * 100 });
  }
  return out;
}

export const average = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
