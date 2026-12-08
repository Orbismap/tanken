import { useEffect, useState } from 'preact/hooks';
import { db } from '../lib/db';
import { addressLine, buildStations, countable, distanceKm, fuelsByUse, toggleFavorite, when, type Station } from '../lib/stations';
import { geocodeAllowed, geocodeBusy, setGeocodeAllowed } from '../lib/geocode';
import { average } from '../lib/stats';
import { useLive } from '../app/useLive';
import { here, locate, locateIfAllowed, locating } from '../app/location';
import { TkIcon } from '../app/icons';
import { Icon } from '../ui/icons/Icon';
import { PumpPrice } from '../components/PumpPrice';
import { Sparkline } from '../components/charts';
import { Segmented } from '../components/Segmented';
import { openMenu, type MenuItem } from '../components/ActionMenu';
import { useRowGestures } from '../app/native';
import { toast } from '../app/toast';

/** Lange drücken auf eine Tankstelle: Favorit, in der Karten-App öffnen, Adresse kopieren. */
function stationMenu(s: Station, at: { x: number; y: number } | null) {
  const fav = !!s.place?.favorite;
  const address = addressLine(s);
  const items: MenuItem[] = [{ label: fav ? 'Aus Favoriten entfernen' : 'Als Favorit merken', icon: <TkIcon name="star" filled={!fav} />, onSelect: () => toggleFavorite(s.key) }];
  if (address || s.place?.lat != null) {
    const q = s.place?.lat != null ? `${s.place.lat},${s.place.lon}` : `${s.name}, ${address}`;
    const url = /Android/i.test(navigator.userAgent) ? `geo:0,0?q=${encodeURIComponent(q)}` : `https://maps.apple.com/?q=${encodeURIComponent(q)}`;
    items.push({ label: 'In Karten öffnen', icon: <Icon name="map" size={20} />, onSelect: () => void window.open(url, '_blank') });
  }
  if (address)
    items.push({
      label: 'Adresse kopieren',
      icon: <Icon name="copy" size={20} />,
      onSelect: () => navigator.clipboard.writeText(`${s.name}, ${address}`).then(() => toast('Adresse kopiert'), () => toast('Kopieren ging nicht')),
    });
  openMenu({ title: s.name, sub: address || undefined, items, at });
}

const NEAR_KM = 30;
const dayFmt = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
const rel = new Intl.RelativeTimeFormat('de-DE', { numeric: 'auto' });

function ago(t: number) {
  const days = Math.round((Date.now() - t) / 86_400_000);
  if (days < 1) return 'heute';
  if (days < 14) return rel.format(-days, 'day');
  if (days < 60) return rel.format(-Math.round(days / 7), 'week');
  if (days < 365) return rel.format(-Math.round(days / 30), 'month');
  return rel.format(-Math.round(days / 365), 'year');
}

const cents = (d: number) => `${Math.abs(Math.round(d * 100))} ct`;
const kmFmt = (d: number) => (d < 10 ? `${d.toLocaleString('de-DE', { maximumFractionDigits: 1 })} km` : `${Math.round(d)} km`);

export function Prices() {
  const receipts = useLive(() => db.receipts.toArray());
  const places = useLive(() => db.places.toArray()).value ?? [];
  const all = receipts.value ?? [];
  const fuels = fuelsByUse(all);
  const [fuel, setFuelState] = useState<string | null>(localStorage.getItem('tanken.fuel'));
  const current = fuel && fuels.includes(fuel) ? fuel : fuels[0] ?? null;
  const setFuel = (f: string) => {
    setFuelState(f);
    localStorage.setItem('tanken.fuel', f);
  };

  useEffect(() => locateIfAllowed(), []);

  const stations = buildStations(all, places);
  const pos = here.value;
  const dist = (s: Station) => (pos && s.place?.lat != null && s.place.lon != null ? distanceKm(pos, { lat: s.place.lat, lon: s.place.lon }) : null);

  const favorites = stations.filter((s) => s.place?.favorite).sort((a, b) => b.last - a.last);
  const near = stations
    .filter((s) => !s.place?.favorite)
    .map((s) => ({ s, d: dist(s) }))
    .filter((x): x is { s: Station; d: number } => x.d != null && x.d <= NEAR_KM)
    .sort((a, b) => a.d - b.d);
  const shown = new Set([...favorites, ...near.map((x) => x.s)].map((s) => s.key));
  const rest = stations.filter((s) => !shown.has(s.key)).sort((a, b) => b.last - a.last);

  // Übersicht für die gewählte Sorte
  const samples = countable(all)
    .filter((r) => r.fuelType === current && r.pricePerLiter != null)
    .map((r) => ({ t: when(r), price: r.pricePerLiter!, r }))
    .sort((a, b) => b.t - a.t);
  const latest = samples[0];
  const avg = average(samples.map((s) => s.price));
  const cheapest = samples.reduce<(typeof samples)[number] | undefined>((m, s) => (!m || s.price < m.price ? s : m), undefined);

  if (receipts.loaded && !stations.length) {
    return (
      <div class="tk-page">
        <header class="tk-head">
          <h1>Preise</h1>
        </header>
        <section class="tk-empty">
          <TkIcon name="price" size={32} />
          <h2>Noch keine Tankstellen</h2>
          <p>Sobald du Belege mit Adresse gespeichert hast, siehst du hier, was du an welcher Tankstelle bezahlt hast.</p>
          <a class="tk-btn tk-btn-primary" href="#/">
            Zu den Belegen
          </a>
        </section>
      </div>
    );
  }

  const card = (s: Station, d: number | null) => <StationCard key={s.key} s={s} fuel={current} avg={avg} distance={d} />;

  return (
    <div class="tk-page">
      <header class="tk-head">
        <h1>Preise</h1>
        <p class="tk-lead">Was du an deinen Tankstellen bezahlt hast. Aktuelle Preise der Tankstellen kommen später dazu.</p>
      </header>

      {fuels.length > 1 && current && <Segmented label="Spritart" value={current} options={fuels.map((f) => ({ value: f, label: f }))} onChange={setFuel} />}

      {latest && (
        <section class="tk-summary" aria-label={`Übersicht ${current}`}>
          <div class="tk-summary-main">
            <span class="tk-kicker">Zuletzt bezahlt, {current}</span>
            <PumpPrice value={latest.price} size="xl" />
            <span class="tk-sub">
              {latest.r.stationName || 'Unbekannte Tankstelle'}, {dayFmt.format(latest.t)}
            </span>
          </div>
          <dl class="tk-summary-side">
            {avg != null && (
              <div>
                <dt>Dein Schnitt</dt>
                <dd>
                  <PumpPrice value={avg} size="m" />
                  <span class="tk-sub">aus {samples.length} {samples.length === 1 ? 'Beleg' : 'Belegen'}</span>
                </dd>
              </div>
            )}
            {cheapest && samples.length > 1 && (
              <div>
                <dt>Am günstigsten</dt>
                <dd>
                  <PumpPrice value={cheapest.price} size="m" />
                  <span class="tk-sub">
                    {cheapest.r.stationName || 'Unbekannte Tankstelle'}, {dayFmt.format(cheapest.t)}
                  </span>
                </dd>
              </div>
            )}
          </dl>
        </section>
      )}

      <section class="tk-section">
        <h2>Favoriten</h2>
        {favorites.length ? <ul class="tk-cards" role="list">{favorites.map((s) => card(s, dist(s)))}</ul> : <p class="tk-hint">Markiere Tankstellen mit dem Stern, dann stehen sie hier oben.</p>}
      </section>

      <section class="tk-section">
        <div class="tk-section-head">
          <h2>In der Nähe</h2>
          {pos && <span class="tk-sub">im Umkreis von {NEAR_KM} km</span>}
        </div>
        {!geocodeAllowed.value && !stations.some((s) => s.place?.lat != null) ? (
          <div class="tk-callout">
            <Icon name="pin" />
            <div>
              <p>Damit die App weiß, wo deine Tankstellen liegen, schlägt sie deren Adressen bei Photon (OpenStreetMap) nach. Damit prüft sie auch, ob Name und Adresse richtig gelesen wurden. Dabei gehen nur Name, Straße, PLZ und Ort raus; Belege, Fotos und dein Standort bleiben auf dem Gerät.</p>
              <button type="button" class="tk-btn" onClick={() => setGeocodeAllowed(true)}>
                Adressen nachschlagen
              </button>
            </div>
          </div>
        ) : !pos ? (
          <div class="tk-callout">
            <Icon name="locate" />
            <div>
              <p>{locating.value === 'denied' ? 'Der Standort ist für diese Seite gesperrt. Du kannst ihn in den Browser-Einstellungen freigeben.' : locating.value === 'unavailable' ? 'Der Standort konnte nicht bestimmt werden.' : 'Dein Standort wird nur auf dem Gerät mit den Tankstellen verglichen.'}</p>
              {locating.value !== 'denied' && (
                <button type="button" class="tk-btn" onClick={locate} disabled={locating.value === 'busy'}>
                  {locating.value === 'busy' ? 'Standort wird bestimmt …' : 'Standort verwenden'}
                </button>
              )}
            </div>
          </div>
        ) : near.length ? (
          <ul class="tk-cards" role="list">{near.map((x) => card(x.s, x.d))}</ul>
        ) : (
          <p class="tk-hint">{geocodeBusy.value ? 'Adressen werden nachgeschlagen …' : `Keine deiner Tankstellen liegt im Umkreis von ${NEAR_KM} km.`}</p>
        )}
      </section>

      {rest.length > 0 && (
        <section class="tk-section">
          <h2>{favorites.length || near.length ? 'Weitere Tankstellen' : 'Deine Tankstellen'}</h2>
          <ul class="tk-cards" role="list">{rest.map((s) => card(s, dist(s)))}</ul>
        </section>
      )}
    </div>
  );
}

function StationCard({ s, fuel, avg, distance }: { s: Station; fuel: string | null; avg: number | null; distance: number | null }) {
  const own = fuel ? s.prices.get(fuel) : undefined;
  // keine Preise für die gewählte Sorte: die zuletzt getankte andere zeigen
  const other = !own?.length ? [...s.prices.entries()].sort((a, b) => b[1].at(-1)!.t - a[1].at(-1)!.t)[0] : undefined;
  const list = own?.length ? own : other?.[1];
  const shownFuel = own?.length ? fuel : other?.[0];
  const last = list?.at(-1);
  const diff = own?.length && avg != null && last ? last.price - avg : null;
  const fav = !!s.place?.favorite;
  const { ref, ...gestures } = useRowGestures({ onMenu: (at) => stationMenu(s, at) });

  return (
    <li class="tk-station" ref={ref as any} {...gestures}>
      <button type="button" class="tk-star" aria-pressed={fav} aria-label={fav ? `${s.name} aus Favoriten entfernen` : `${s.name} als Favorit merken`} onClick={() => toggleFavorite(s.key)}>
        <TkIcon name="star" filled={fav} />
      </button>
      <div class="tk-station-what">
        <strong>{s.name}</strong>
        <span class="tk-sub">{addressLine(s) || 'Adresse unbekannt'}</span>
        <span class="tk-sub">
          {distance != null && <span class="tk-dist num">{kmFmt(distance)}</span>}
          {s.visits === 1 ? 'einmal getankt' : `${s.visits}-mal getankt`}, zuletzt {ago(s.last)}
        </span>
      </div>
      <div class="tk-station-price">
        {last ? (
          <>
            <PumpPrice value={last.price} size="m" />
            <span class="tk-sub">
              {shownFuel !== fuel ? `${shownFuel}, ` : ''}
              {dayFmt.format(last.t)}
            </span>
            {diff != null && Math.abs(diff) >= 0.005 && <span class="tk-sub">{cents(diff)} {diff > 0 ? 'über' : 'unter'} deinem Schnitt</span>}
          </>
        ) : (
          <span class="tk-sub">kein Literpreis</span>
        )}
        {list && <Sparkline values={list.map((p) => p.price)} color="var(--data-amount)" label={`Preisverlauf ${shownFuel} bei ${s.name}`} />}
      </div>
    </li>
  );
}
