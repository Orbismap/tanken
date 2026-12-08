/** Hash-Router: #/ Belege, #/beleg/<id>, #/pruefen[/<id>] (Prüfstapel), #/preise, #/statistik. */
import { signal } from '@preact/signals';

export type Route = { name: 'receipts' } | { name: 'receipt'; id: number } | { name: 'check'; id: number | null } | { name: 'prices' } | { name: 'stats' };

function parse(hash: string): Route {
  const m = hash.match(/^#\/beleg\/(\d+)/);
  if (m) return { name: 'receipt', id: Number(m[1]) };
  const c = hash.match(/^#\/pruefen(?:\/(\d+))?/);
  if (c) return { name: 'check', id: c[1] ? Number(c[1]) : null };
  if (hash.startsWith('#/preise')) return { name: 'prices' };
  if (hash.startsWith('#/statistik')) return { name: 'stats' };
  return { name: 'receipts' };
}

export const route = signal<Route>(parse(location.hash));

/** Wie tief eine Seite liegt: Listen 0, Prüfstapel 1, Formular 2. Daraus folgt die Richtung der Seitenanimation. */
const depth = (r: Route) => (r.name === 'receipt' ? 2 : r.name === 'check' ? 1 : 0);
export const navDir = signal<'forward' | 'back' | 'tab' | 'none'>('none');

// Scrollposition je Liste merken, damit „zurück“ dort landet, wo man war
const scrolls = new Map<string, number>();
let current = location.hash || '#/';
let restoring = false;
window.addEventListener('scroll', () => !restoring && scrolls.set(current, window.scrollY), { passive: true });

window.addEventListener('hashchange', () => {
  const next = parse(location.hash);
  const d = depth(next) - depth(route.value);
  navDir.value = d > 0 ? 'forward' : d < 0 ? 'back' : next.name === route.value.name ? 'none' : 'tab';
  current = location.hash || '#/';
  route.value = next;
  const y = depth(next) === 0 ? (scrolls.get(current) ?? 0) : 0;
  // die Liste lädt ihre Daten kurz nach: warten, bis die Seite hoch genug ist
  restoring = true;
  let tries = 0;
  const place = () => {
    window.scrollTo(0, y);
    if (Math.abs(window.scrollY - y) > 2 && ++tries < 30) requestAnimationFrame(place);
    else restoring = false;
  };
  requestAnimationFrame(place);
});

export function go(path: string) {
  location.hash = path;
}
