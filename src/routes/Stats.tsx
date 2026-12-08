import { useState } from 'preact/hooks';
import { db } from '../lib/db';
import { eur, liters as litersFmt } from '../lib/format';
import { buildStations, fuelsByUse } from '../lib/stations';
import { geocodeAllowed, geocodeBusy, setGeocodeAllowed } from '../lib/geocode';
import { average, consumption, inPeriod, months, priceSeries, totals, type Period } from '../lib/stats';
import { useLive } from '../app/useLive';
import { TkIcon } from '../app/icons';
import { Icon } from '../ui/icons/Icon';
import { BarChart, TimeChart } from '../components/charts';
import { Segmented } from '../components/Segmented';
import { StationsMap } from '../components/StationsMap';
import { PumpPrice } from '../components/PumpPrice';

const PERIODS: { value: Period; label: string }[] = [
  { value: '12m', label: '12 Monate' },
  { value: 'year', label: 'Dieses Jahr' },
  { value: 'all', label: 'Alles' },
];

const day = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
const monthLong = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' });
const monthShort = new Intl.DateTimeFormat('de-DE', { month: 'short' });
const euro0 = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const dec = (n: number, d: number) => n.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });

export function Stats() {
  const receipts = useLive(() => db.receipts.toArray());
  const places = useLive(() => db.places.toArray()).value ?? [];
  const [period, setPeriodState] = useState<Period>((localStorage.getItem('tanken.period') as Period) || '12m');
  const setPeriod = (p: Period) => {
    setPeriodState(p);
    localStorage.setItem('tanken.period', p);
  };
  const all = receipts.value ?? [];
  const list = inPeriod(all, period);
  const fuels = fuelsByUse(list);
  const [fuelPick, setFuel] = useState<string | null>(null);
  const fuel = fuelPick && fuels.includes(fuelPick) ? fuelPick : fuels[0] ?? null;

  if (receipts.loaded && !inPeriod(all, 'all').length) {
    return (
      <div class="tk-page">
        <header class="tk-head">
          <h1>Statistik</h1>
        </header>
        <section class="tk-empty">
          <TkIcon name="chart" size={32} />
          <h2>Noch nichts auszuwerten</h2>
          <p>Fotografiere ein paar Tankbelege. Hier siehst du dann, was du ausgibst, wo du tankst und wie sich der Spritpreis entwickelt.</p>
          <a class="tk-btn tk-btn-primary" href="#/">
            Zu den Belegen
          </a>
        </section>
      </div>
    );
  }

  const sum = totals(list);
  const monthData = months(list, period).map((m) => ({ ...m, label: monthShort.format(m.start), value: m.spend }));
  const prices = fuel ? priceSeries(list, fuel) : [];
  const periodStart = monthData[0]?.start;
  // Abschnitte über alle Belege bilden (der Vorgänger kann vor dem Zeitraum liegen), dann auf den Zeitraum beschränken
  const usage = consumption(inPeriod(all, 'all')).filter((c) => period === 'all' || (periodStart != null && c.t >= periodStart));
  const avgUse = average(usage.map((c) => c.per100));
  const stations = buildStations(list, places);
  const located = stations.filter((s) => s.place?.lat != null && s.place.lon != null) as Parameters<typeof StationsMap>[0]['stations'];
  const top = [...stations].sort((a, b) => b.visits - a.visits || b.spend - a.spend).slice(0, 6);

  return (
    <div class="tk-page tk-page-wide">
      <header class="tk-head">
        <h1>Statistik</h1>
        {sum.unchecked > 0 && (
          <p class="tk-lead">
            Enthält {sum.unchecked === 1 ? 'einen ungeprüften Beleg' : `${sum.unchecked} ungeprüfte Belege`}. <a href="#/">Jetzt prüfen</a>
          </p>
        )}
      </header>

      <div class="tk-filters">
        <Segmented label="Zeitraum" value={period} options={PERIODS} onChange={setPeriod} />
      </div>

      <section class="tk-kpis" aria-label="Kennzahlen">
        <Kpi label="Ausgaben" value={eur(sum.spend)} sub={`${sum.stops} ${sum.stops === 1 ? 'Tankstopp' : 'Tankstopps'}`} />
        <Kpi label="Getankt" value={litersFmt(sum.liters)} sub={sum.stops ? `Ø ${dec(sum.liters / sum.stops, 1)} l pro Stopp` : ''} />
        <div class="tk-kpi">
          <span class="tk-kpi-label">Ø Literpreis</span>
          <PumpPrice value={sum.avgPrice} size="l" />
          <span class="tk-sub">alle Sorten, nach Litern gewichtet</span>
        </div>
        <Kpi label="Ø Verbrauch" value={avgUse != null ? `${dec(avgUse, 1)} l/100 km` : '–'} sub={avgUse != null ? `aus ${usage.length} ${usage.length === 1 ? 'Abschnitt' : 'Abschnitten'}` : 'Kilometerstand bei zwei Belegen eintragen'} />
      </section>

      <div class="tk-dash">
        <section class="tk-card tk-card-map">
          <div class="tk-card-head">
            <h2>Wo du tankst</h2>
            {geocodeBusy.value && <span class="tk-sub">Adressen werden nachgeschlagen …</span>}
          </div>
          {located.length ? (
            <StationsMap stations={located} />
          ) : geocodeAllowed.value ? (
            <p class="tk-hint">{geocodeBusy.value ? 'Die Tankstellen erscheinen, sobald ihre Adressen gefunden sind.' : 'Für keine Tankstelle in diesem Zeitraum wurde eine Adresse gefunden.'}</p>
          ) : (
            <div class="tk-callout">
              <Icon name="map" />
              <div>
                <p>Für die Karte schlägt die App die Adressen deiner Tankstellen bei Photon (OpenStreetMap) nach. Dabei gehen nur Name, Straße, PLZ und Ort der Tankstellen raus, damit prüft sie auch, ob sie richtig gelesen wurden; Belege und Fotos bleiben auf dem Gerät.</p>
                <button type="button" class="tk-btn" onClick={() => setGeocodeAllowed(true)}>
                  Adressen nachschlagen
                </button>
              </div>
            </div>
          )}
        </section>

        <section class="tk-card">
          <div class="tk-card-head">
            <h2>Literpreis{fuel ? `, ${fuel}` : ''}</h2>
            {fuels.length > 1 && fuel && (
              <select class="tk-select" aria-label="Spritart" value={fuel} onChange={(e) => setFuel((e.currentTarget as HTMLSelectElement).value)}>
                {fuels.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            )}
          </div>
          {prices.length ? (
            <>
              <TimeChart
                label={`Literpreis ${fuel} über die Zeit`}
                points={prices.map((p) => ({ ...p, y: p.price }))}
                color="var(--data-amount)"
                from={period === 'all' ? undefined : periodStart}
                to={Date.now()}
                yFormat={(v) => dec(v, 2)}
                tip={(p) => (
                  <>
                    <PumpPrice value={p.price} size="s" />
                    <span>{p.receipt.stationName || 'Unbekannte Tankstelle'}</span>
                    <span class="tk-sub">{day.format(p.t)}</span>
                  </>
                )}
              />
              <ValueTable rows={prices.map((p) => [day.format(p.t), p.receipt.stationName || '–', `${dec(p.price, 3)} €`])} head={['Datum', 'Tankstelle', 'Literpreis']} />
            </>
          ) : (
            <p class="tk-hint">Keine Literpreise in diesem Zeitraum.</p>
          )}
        </section>

        <section class="tk-card">
          <div class="tk-card-head">
            <h2>Ausgaben pro Monat</h2>
            <span class="tk-sub">in Euro</span>
          </div>
          {monthData.length ? (
            <>
              <BarChart
                label="Ausgaben pro Monat"
                data={monthData}
                color="var(--data-amount)"
                yFormat={(v) => euro0.format(v)}
                tip={(m) => (
                  <>
                    <strong class="num">{eur(m.spend)}</strong>
                    <span>{monthLong.format(m.start)}</span>
                    <span class="tk-sub">
                      {m.stops} {m.stops === 1 ? 'Tankstopp' : 'Tankstopps'}, {litersFmt(m.liters)}
                    </span>
                  </>
                )}
              />
              <ValueTable rows={monthData.filter((m) => m.stops).map((m) => [monthLong.format(m.start), eur(m.spend), litersFmt(m.liters)])} head={['Monat', 'Ausgaben', 'Liter']} />
            </>
          ) : (
            <p class="tk-hint">Keine Belege in diesem Zeitraum.</p>
          )}
        </section>

        <section class="tk-card">
          <div class="tk-card-head">
            <h2>Verbrauch</h2>
            <span class="tk-sub">l/100 km, von voll bis voll</span>
          </div>
          {usage.length ? (
            <BarChart
              label="Verbrauch je Abschnitt in Litern pro 100 km"
              data={usage.map((c, i) => ({ key: String(i), label: day.format(c.t).replace(/ \d{4}$/, ''), value: c.per100, c }))}
              color="var(--data-fuel)"
              yFormat={(v) => dec(v, 0)}
              tip={(d) => (
                <>
                  <strong class="num">{dec(d.c.per100, 1)} l/100 km</strong>
                  <span>
                    {dec(d.c.km, 0)} km, {litersFmt(d.c.liters)}
                  </span>
                  <span class="tk-sub">bis {day.format(d.c.t)}</span>
                </>
              )}
            />
          ) : (
            <p class="tk-hint">Trag im Beleg den Kilometerstand ein. Ab zwei Belegen mit Kilometerstand steht hier, wie viel dein Auto auf 100 km braucht (gerechnet von voll bis voll).</p>
          )}
        </section>

        <section class="tk-card">
          <div class="tk-card-head">
            <h2>Häufigste Tankstellen</h2>
          </div>
          {top.length ? (
            <table class="tk-table">
              <thead>
                <tr>
                  <th scope="col">Tankstelle</th>
                  <th scope="col" class="num">
                    Stopps
                  </th>
                  <th scope="col" class="num">
                    Ausgaben
                  </th>
                  <th scope="col" class="num">
                    Ø Preis
                  </th>
                </tr>
              </thead>
              <tbody>
                {top.map((s) => (
                  <tr key={s.key}>
                    <th scope="row">
                      {s.name}
                      <span class="tk-sub">{s.city ?? ''}</span>
                    </th>
                    <td class="num">{s.visits}</td>
                    <td class="num">{eur(s.spend)}</td>
                    <td class="num">{s.liters ? `${dec(s.spend / s.liters, 3)} €` : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p class="tk-hint">Belege ohne Adresse lassen sich keiner Tankstelle zuordnen.</p>
          )}
        </section>
      </div>
    </div>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div class="tk-kpi">
      <span class="tk-kpi-label">{label}</span>
      <strong class="tk-kpi-value num">{value}</strong>
      {sub && <span class="tk-sub">{sub}</span>}
    </div>
  );
}

/** Die Werte hinter einem Diagramm, aufklappbar (für Screenreader und zum Nachlesen). */
function ValueTable({ head, rows }: { head: string[]; rows: string[][] }) {
  if (!rows.length) return null;
  return (
    <details class="tk-values">
      <summary>Werte anzeigen</summary>
      <table class="tk-table">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={h} scope="col" class={i ? 'num' : undefined}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (j ? <td key={j} class="num">{c}</td> : <th key={j} scope="row">{c}</th>))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
