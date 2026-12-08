/**
 * Ortssuche für „Preise in der Nähe von …“: erst Photon, sonst Nominatim (beides OpenStreetMap).
 * Nur Deutschland (Tankerkönig kennt nur deutsche Tankstellen). Gesucht wird beim Absenden, nicht beim Tippen.
 */
export type GeoHit = { name: string; detail: string | null; lat: number; lon: number };
export const GEO_TTL = 86_400;
const UA = 'OrbisTanken/1.0 (+https://tanken.maltee.dev)';

export function geoCanonical(url: URL): URL | null {
  const q = (url.searchParams.get('q') ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (q.length < 2 || q.length > 80) return null;
  const out = new URL(url.origin + url.pathname);
  out.searchParams.set('q', q);
  return out;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': status === 200 ? `public, max-age=${GEO_TTL}` : 'no-store' } });

async function photon(q: string): Promise<GeoHit[]> {
  const u = new URL('https://photon.komoot.io/api/');
  u.searchParams.set('q', q);
  u.searchParams.set('limit', '6');
  u.searchParams.set('lang', 'de');
  u.searchParams.set('bbox', '5.8,47.2,15.1,55.1');
  const res = await fetch(u, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`Photon ${res.status}`);
  const data: any = await res.json();
  return (data.features ?? [])
    .filter((f: any) => f.properties?.countrycode === 'DE')
    .map((f: any) => {
      const p = f.properties;
      const street = p.street ? [p.street, p.housenumber].filter(Boolean).join(' ') : null;
      return { name: p.name ?? street ?? p.city ?? q, detail: [p.name && street !== p.name ? street : null, p.postcode, p.city !== p.name ? p.city : null, p.state].filter(Boolean).join(', ') || null, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] };
    });
}

async function nominatim(q: string): Promise<GeoHit[]> {
  const u = new URL('https://nominatim.openstreetmap.org/search');
  u.searchParams.set('q', q);
  u.searchParams.set('format', 'jsonv2');
  u.searchParams.set('limit', '6');
  u.searchParams.set('countrycodes', 'de');
  u.searchParams.set('accept-language', 'de');
  const res = await fetch(u, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  const data = (await res.json()) as any[];
  return data.map((d) => {
    const [name, ...rest] = String(d.display_name).split(', ');
    return { name: d.name || name, detail: rest.filter((x) => x !== 'Deutschland').slice(0, 3).join(', ') || null, lat: Number(d.lat), lon: Number(d.lon) };
  });
}

export async function geoSearch(url: URL): Promise<Response> {
  const c = geoCanonical(url);
  if (!c) return json({ ok: false, error: 'Suchbegriff zu kurz' }, 400);
  const q = c.searchParams.get('q')!;
  for (const source of [photon, nominatim]) {
    try {
      return json({ ok: true, hits: await source(q) });
    } catch {
      /* nächste Quelle */
    }
  }
  return json({ ok: false, error: 'Ortssuche nicht erreichbar' }, 502);
}
