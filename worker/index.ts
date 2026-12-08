/**
 * Worker vor den statischen Dateien: nur /api/live/* (Preise) und /api/geo/search (Ortssuche) laufen hier (siehe run_worker_first in wrangler.jsonc).
 * Antworten liegen 5 Minuten im Cloudflare-Cache, für alle Nutzer gemeinsam.
 */
import { TTL, canonical, tankerkoenig } from './tankerkoenig.ts';
import { GEO_TTL, geoCanonical, geoSearch } from './geo.ts';

type Env = { ASSETS: { fetch: (req: Request) => Promise<Response> }; TANKERKOENIG_KEY?: string };
type Ctx = { waitUntil: (p: Promise<unknown>) => void };

export default {
  async fetch(req: Request, env: Env, ctx: Ctx): Promise<Response> {
    const url = new URL(req.url);
    const isLive = url.pathname.startsWith('/api/live/');
    const isGeo = url.pathname === '/api/geo/search';
    if (!isLive && !isGeo) return env.ASSETS.fetch(req);
    if (req.method !== 'GET') return new Response('Nur GET', { status: 405 });
    const key = isGeo ? geoCanonical(url) : canonical(url);
    const ttl = isGeo ? GEO_TTL : TTL;
    const cache = (globalThis as any).caches?.default as { match: (r: Request) => Promise<Response | undefined>; put: (r: Request, res: Response) => Promise<void> } | undefined;
    const cacheReq = key ? new Request(key.toString()) : null;
    if (cache && cacheReq) {
      const hit = await cache.match(cacheReq);
      if (hit) return hit;
    }
    const res = isGeo ? await geoSearch(url) : await tankerkoenig(url, env.TANKERKOENIG_KEY);
    if (cache && cacheReq && res.ok) {
      const copy = new Response(res.clone().body, res);
      copy.headers.set('cache-control', `public, max-age=${ttl}`);
      ctx.waitUntil(cache.put(cacheReq, copy));
    }
    return res;
  },
};
