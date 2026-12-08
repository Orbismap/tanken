/**
 * Live-Spritpreise über Tankerkönig (Daten der Markttransparenzstelle, CC BY 4.0).
 * Läuft im Cloudflare Worker (und lokal im Vite-Server): der Schlüssel bleibt auf dem Server,
 * Anfragen werden auf ~1 km gerundet und 5 Minuten für alle Nutzer zwischengespeichert.
 */
export const DEMO_KEY = '00000000-0000-0000-0000-000000000002';
const BASE = 'https://creativecommons.tankerkoenig.de/json/';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const TTL = 300;

export type LiveStation = {
  id: string;
  name: string;
  brand: string | null;
  street: string | null;
  zip: string | null;
  city: string | null;
  lat: number;
  lon: number;
  dist: number | null;
  e5: number | null;
  e10: number | null;
  diesel: number | null;
  open: boolean;
};
export type LivePrices = Record<string, { e5: number | null; e10: number | null; diesel: number | null; open: boolean }>;

const round2 = (x: number) => Math.round(x * 100) / 100;
const price = (x: unknown) => (typeof x === 'number' && x > 0 ? x : null);

/** Gleiche Anfrage, gleiche Adresse: gerundete Koordinaten und sortierte IDs, damit der Cache greift. Null bei ungültiger Anfrage. */
export function canonical(url: URL): URL | null {
  const out = new URL(url.origin + url.pathname);
  if (url.pathname === '/api/live/list') {
    const lat = Number(url.searchParams.get('lat'));
    const lon = Number(url.searchParams.get('lon'));
    const rad = Math.min(25, Math.max(1, Math.round(Number(url.searchParams.get('rad') ?? 5))));
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    out.searchParams.set('lat', round2(lat).toFixed(2));
    out.searchParams.set('lon', round2(lon).toFixed(2));
    out.searchParams.set('rad', String(rad));
    return out;
  }
  if (url.pathname === '/api/live/prices') {
    const ids = [...new Set((url.searchParams.get('ids') ?? '').split(',').filter((x) => UUID.test(x)))].sort();
    if (!ids.length || ids.length > 10) return null;
    out.searchParams.set('ids', ids.join(','));
    return out;
  }
  return null;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': status === 200 ? `public, max-age=${TTL}` : 'no-store' },
  });

/** Beantwortet /api/live/list und /api/live/prices. */
export async function tankerkoenig(url: URL, key: string | undefined): Promise<Response> {
  const c = canonical(url);
  if (!c) return json({ ok: false, error: 'Ungültige Anfrage' }, 400);
  const apikey = key?.trim() || DEMO_KEY;
  const demo = apikey === DEMO_KEY;
  const q = new URL(BASE + (c.pathname.endsWith('/list') ? 'list.php' : 'prices.php'));
  if (c.pathname.endsWith('/list')) {
    q.searchParams.set('lat', c.searchParams.get('lat')!);
    q.searchParams.set('lng', c.searchParams.get('lon')!);
    q.searchParams.set('rad', c.searchParams.get('rad')!);
    q.searchParams.set('sort', 'dist');
    q.searchParams.set('type', 'all');
  } else q.searchParams.set('ids', c.searchParams.get('ids')!);
  q.searchParams.set('apikey', apikey);

  let data: any;
  try {
    const res = await fetch(q, { headers: { accept: 'application/json' } });
    data = await res.json();
  } catch {
    return json({ ok: false, error: 'Tankerkönig nicht erreichbar' }, 502);
  }
  if (!data?.ok) return json({ ok: false, error: String(data?.message ?? 'Fehler bei Tankerkönig') }, 502);

  if (c.pathname.endsWith('/list')) {
    const stations: LiveStation[] = (data.stations ?? []).map((s: any) => ({
      id: String(s.id),
      name: String(s.name ?? '').trim() || String(s.brand ?? 'Tankstelle'),
      brand: s.brand ? String(s.brand).trim() : null,
      street: s.street ? [String(s.street).trim(), s.houseNumber ? String(s.houseNumber).trim() : ''].filter(Boolean).join(' ') : null,
      zip: s.postCode != null ? String(s.postCode).padStart(5, '0') : null,
      city: s.place ? String(s.place).trim() : null,
      lat: Number(s.lat),
      lon: Number(s.lng),
      dist: typeof s.dist === 'number' ? s.dist : null,
      e5: price(s.e5),
      e10: price(s.e10),
      diesel: price(s.diesel),
      open: !!s.isOpen,
    }));
    return json({ ok: true, demo, fetched: Date.now(), stations });
  }
  const prices: LivePrices = {};
  for (const [id, p] of Object.entries<any>(data.prices ?? {})) prices[id] = { e5: price(p.e5), e10: price(p.e10), diesel: price(p.diesel), open: p.status === 'open' };
  return json({ ok: true, demo, fetched: Date.now(), prices });
}
