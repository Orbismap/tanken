/** Hash-Router: #/ Belege, #/beleg/<id>, #/preise, #/statistik. */
import { signal } from '@preact/signals';

export type Route = { name: 'receipts' } | { name: 'receipt'; id: number } | { name: 'prices' } | { name: 'stats' };

function parse(hash: string): Route {
  const m = hash.match(/^#\/beleg\/(\d+)/);
  if (m) return { name: 'receipt', id: Number(m[1]) };
  if (hash.startsWith('#/preise')) return { name: 'prices' };
  if (hash.startsWith('#/statistik')) return { name: 'stats' };
  return { name: 'receipts' };
}

export const route = signal<Route>(parse(location.hash));

window.addEventListener('hashchange', () => {
  route.value = parse(location.hash);
  window.scrollTo(0, 0);
});

export function go(path: string) {
  location.hash = path;
}
