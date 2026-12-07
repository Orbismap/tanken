const eurFmt = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const num2 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const intFmt = new Intl.NumberFormat('de-DE');

export const eur = (n: number | null | undefined) => (n == null ? '–' : eurFmt.format(n));
export const liters = (n: number | null | undefined) => (n == null ? '–' : `${num2.format(n)} l`);
export const km = (n: number | null | undefined) => (n == null ? '–' : `${intFmt.format(n)} km`);

/** Literpreis wie an der Zapfsäule: "1,61" + hochgestellte "9". */
export function pumpPrice(n: number | null | undefined): { main: string; tenth: string } | null {
  if (n == null) return null;
  const s = n.toFixed(3).replace('.', ',');
  return { main: s.slice(0, -1), tenth: s.slice(-1) };
}

export function dateLong(iso: string | null | undefined) {
  if (!iso) return null;
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function monthKey(iso: string | null | undefined, fallbackTs: number) {
  const d = iso ? new Date(`${iso}T12:00:00`) : new Date(fallbackTs);
  return {
    key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
    label: d.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }),
  };
}

/** Deutsche Zahleneingabe ("35,96") → Zahl */
export function parseDe(s: string): number | null {
  const t = s.trim().replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function formatDe(n: number | null, digits: number) {
  return n == null ? '' : n.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false });
}
