/** Karte der Tankstellen, an denen getankt wurde; Kreisgröße = Zahl der Tankstopps. Lädt MapLibre erst bei Bedarf. */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Map as MlMap, GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import { addressLine, type Station } from '../lib/stations';
import { eur } from '../lib/format';

type Located = Station & { place: NonNullable<Station['place']> & { lat: number; lon: number } };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function geojson(stations: Located[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: stations.map((s) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [s.place.lon, s.place.lat] },
      properties: { key: s.key, visits: s.visits },
    })),
  };
}

export function StationsMap({ stations }: { stations: Located[] }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const byKey = useRef(new Map<string, Located>());
  const [failed, setFailed] = useState(false);
  byKey.current = new Map(stations.map((s) => [s.key, s]));

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [ml, { wxStyle }] = await Promise.all([import('maplibre-gl'), import('../map/base-style')]);
        // Der Worker liegt unverändert in public/maplibre (scripts/prepare-assets.mjs); MapLibre will eine absolute Adresse
        ml.setWorkerUrl(new URL(`${import.meta.env.BASE_URL}maplibre/maplibre-gl-worker.mjs`, location.href).href);
        await import('maplibre-gl/dist/maplibre-gl.css');
        if (cancelled || !el.current) return;
        const limb = getComputedStyle(el.current).getPropertyValue('--limb').trim() || '#72c8f0';
        const ink = getComputedStyle(el.current).getPropertyValue('--ink-0').trim() || '#0a0f18';
        const m = new ml.Map({ container: el.current, style: wxStyle, center: [10.4, 51.1], zoom: 5, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false });
        m.touchZoomRotate.disableRotation();
        m.addControl(new ml.NavigationControl({ showCompass: false }), 'top-right');
        map.current = m;
        m.on('load', () => {
          m.addSource('stations', { type: 'geojson', data: geojson([...byKey.current.values()]) });
          m.addLayer({
            id: 'stations',
            type: 'circle',
            source: 'stations',
            paint: {
              'circle-color': limb,
              'circle-opacity': 0.85,
              'circle-radius': ['interpolate', ['linear'], ['get', 'visits'], 1, 6, 10, 16],
              'circle-stroke-color': ink,
              'circle-stroke-width': 2,
            },
          });
          fit(m, [...byKey.current.values()]);
          const popup = new ml.Popup({ closeButton: false, offset: 12, className: 'tk-popup' });
          m.on('click', 'stations', (e: MapLayerMouseEvent) => {
            const key = e.features?.[0]?.properties?.key as string | undefined;
            const s = key ? byKey.current.get(key) : undefined;
            if (!s) return;
            popup
              .setLngLat([s.place.lon, s.place.lat])
              .setHTML(`<strong>${esc(s.name)}</strong><span>${esc(addressLine(s))}</span><span>${s.visits === 1 ? 'einmal' : `${s.visits}-mal`} getankt, ${esc(eur(s.spend))}</span>`)
              .addTo(m);
          });
          m.on('mouseenter', 'stations', () => (m.getCanvas().style.cursor = 'pointer'));
          m.on('mouseleave', 'stations', () => (m.getCanvas().style.cursor = ''));
        });
      } catch (e) {
        console.error(e);
        setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
  }, []);

  // neue Daten (z. B. frisch nachgeschlagene Adressen) übernehmen
  const sig = stations.map((s) => `${s.key}:${s.visits}:${s.place.lat}`).join();
  useEffect(() => {
    const m = map.current;
    const src = m?.getSource('stations') as GeoJSONSource | undefined;
    if (!m || !src) return;
    src.setData(geojson(stations));
    fit(m, stations);
  }, [sig]);

  return (
    <div class="tk-map">
      <div class="tk-map-canvas" ref={el} role="region" aria-label="Karte der Tankstellen, an denen du getankt hast" />
      {failed && <p class="tk-map-failed">Die Karte konnte nicht geladen werden. Ohne Netz fehlen die Kartenkacheln.</p>}
    </div>
  );
}

function fit(m: MlMap, stations: Located[]) {
  if (!stations.length) return;
  const lons = stations.map((s) => s.place.lon);
  const lats = stations.map((s) => s.place.lat);
  if (stations.length === 1) {
    m.jumpTo({ center: [lons[0]!, lats[0]!], zoom: 12 });
    return;
  }
  m.fitBounds(
    [
      [Math.min(...lons), Math.min(...lats)],
      [Math.max(...lons), Math.max(...lats)],
    ],
    { padding: 48, maxZoom: 13, duration: 0 },
  );
}
