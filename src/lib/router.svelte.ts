/** Minimaler Hash-Router: #/ (Liste) und #/beleg/<id> (Prüfen/Bearbeiten). */
export type Route = { name: 'list' } | { name: 'receipt'; id: number };

function parse(hash: string): Route {
  const m = hash.match(/^#\/beleg\/(\d+)/);
  if (m) return { name: 'receipt', id: Number(m[1]) };
  return { name: 'list' };
}

export const router = $state<{ route: Route }>({ route: parse(location.hash) });

window.addEventListener('hashchange', () => {
  router.route = parse(location.hash);
  window.scrollTo(0, 0);
});

export function go(path: string) {
  location.hash = path;
}
