import { db, type Receipt } from '../lib/db';
import { dateLong, eur, liters, monthKey } from '../lib/format';
import { useLive } from '../app/useLive';
import { adding, pickPhotos, startCapture } from '../app/capture';
import { TkIcon } from '../app/icons';
import { BlobImage } from '../components/BlobImage';
import { PumpPrice } from '../components/PumpPrice';
import type { ComponentChildren } from 'preact';
import { Icon } from '../ui/icons/Icon';
import { useRowGestures } from '../app/native';
import { deleteReceipt, receiptMenu } from '../app/receiptActions';

/** Eine Zeile: tippen öffnet, lange drücken zeigt das Menü, nach links wischen löscht (mit „Rückgängig“). */
function Row({ r, thumb, href, children }: { r: Receipt; thumb: Blob | undefined; href: string; children: ComponentChildren }) {
  const { ref, ...gestures } = useRowGestures({ onMenu: (at) => receiptMenu(r, thumb, at), onSwipe: () => deleteReceipt(r.id!) });
  return (
    <li class="tk-row">
      <span class="tk-row-under" aria-hidden="true">
        <Icon name="trash" size={22} />
      </span>
      <a ref={ref as any} href={href} class="tk-receipt" data-status={r.status} draggable={false} {...gestures}>
        <span class="tk-thumb">
          <BlobImage blob={thumb} />
        </span>
        {children}
      </a>
    </li>
  );
}

const sortKey = (r: Receipt) => `${r.date ?? ''}T${r.time ?? ''}|${String(r.createdAt).padStart(15, '0')}`;

export function Receipts() {
  const { value: receipts, loaded } = useLive(() => db.receipts.toArray());
  const thumbs = useLive(async () => new Map((await db.images.toArray()).map((i) => [i.receiptId, i.thumb]))).value;

  const all = receipts ?? [];
  // offen: wird gelesen, wartet auf Prüfung oder Erkennung fehlgeschlagen; neueste oben
  const open = all.filter((r) => r.status !== 'confirmed').sort((a, b) => b.createdAt - a.createdAt);
  const list = all.filter((r) => r.status === 'confirmed').sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
  const groups: { key: string; label: string; total: number; liters: number; items: Receipt[] }[] = [];
  for (const r of list) {
    const m = monthKey(r.date, r.createdAt);
    let g = groups.find((x) => x.key === m.key);
    if (!g) groups.push((g = { ...m, total: 0, liters: 0, items: [] }));
    g.items.push(r);
    g.total += r.total ?? 0;
    g.liters += r.liters ?? 0;
  }
  const toReview = open.filter((r) => r.status !== 'processing').length;

  return (
    <div class="tk-page">
      <header class="tk-head">
        <h1>Belege</h1>
      </header>

      {loaded && all.length === 0 && (
        <section class="tk-empty">
          <TkIcon name="receipt" size={32} />
          <h2>Noch keine Belege</h2>
          <p>Nach dem Tanken: Beleg fotografieren, Kilometerstand eintippen, losfahren. Den Rest liest die App auf deinem Gerät, prüfen kannst du später.</p>
          <button type="button" class="tk-btn tk-btn-primary" onClick={startCapture}>
            <TkIcon name="pump" />
            Beleg fotografieren
          </button>
        </section>
      )}

      {open.length > 0 && (
        <section class="tk-month">
          <div class="tk-month-head">
            <h2>Zu prüfen</h2>
            {toReview > 0 && (
              <a class="tk-link-btn" href="#/pruefen">
                {toReview === 1 ? 'Jetzt prüfen' : `Alle ${toReview} prüfen`}
              </a>
            )}
          </div>
          <ul class="tk-list" role="list">
            {open.map((r) => (
              <Row key={r.id} r={r} thumb={thumbs?.get(r.id!)} href={r.status === 'processing' ? `#/beleg/${r.id}` : `#/pruefen/${r.id}`}>
                  <span class="tk-receipt-what">
                    {r.status === 'processing' ? (
                      <>
                        <strong class="tk-pending">Wird gelesen …</strong>
                        <span class="tk-progress" aria-hidden="true">
                          <i />
                        </span>
                      </>
                    ) : r.status === 'error' ? (
                      <strong>Nicht lesbar, selbst eintragen</strong>
                    ) : (
                      <>
                        <strong>{r.stationName || 'Unbekannte Tankstelle'}</strong>
                        <span class="tk-sub">
                          {dateLong(r.date) ?? 'ohne Datum'}
                          {r.liters != null ? `, ${liters(r.liters)}` : ''}
                        </span>
                      </>
                    )}
                    <span class="tk-sub num">{r.odometerKm != null ? `${r.odometerKm.toLocaleString('de-DE')} km` : 'Kilometerstand fehlt'}</span>
                  </span>
                  <span class="tk-receipt-nums">
                    {r.status === 'draft' && <span class="tk-sum num">{eur(r.total)}</span>}
                    <span class={r.status === 'processing' ? 'tk-flag is-wait' : 'tk-flag'}>{r.status === 'processing' ? 'gleich' : 'prüfen'}</span>
                  </span>
              </Row>
            ))}
          </ul>
        </section>
      )}

      {groups.map((g) => (
        <section class="tk-month" key={g.key}>
          <div class="tk-month-head">
            <h2>{g.label}</h2>
            <span class="num">
              {liters(g.liters)}, {eur(g.total)}
            </span>
          </div>
          <ul class="tk-list" role="list">
            {g.items.map((r) => (
              <Row key={r.id} r={r} thumb={thumbs?.get(r.id!)} href={`#/beleg/${r.id}`}>
                  <span class="tk-receipt-what">
                    {(
                      <>
                        <strong>{r.stationName || 'Unbekannte Tankstelle'}</strong>
                        <span class="tk-sub">
                          {dateLong(r.date) ?? 'ohne Datum'}
                          {r.city ? `, ${r.city}` : ''}
                        </span>
                        <span class="tk-sub">
                          {r.fuelType ?? 'Spritart?'}
                        </span>
                      </>
                    )}
                  </span>
                  <span class="tk-receipt-nums">
                    <PumpPrice value={r.pricePerLiter} size="s" />
                    <span class="tk-sub num">{liters(r.liters)}</span>
                    <span class="tk-sum num">{eur(r.total)}</span>
                  </span>
              </Row>
            ))}
          </ul>
        </section>
      ))}

      <nav class="tk-dock" aria-label="Beleg hinzufügen">
        <button type="button" class="tk-btn tk-btn-primary" onClick={startCapture} disabled={adding.value}>
          <TkIcon name="pump" />
          Beleg fotografieren
        </button>
        <button type="button" class="tk-btn" onClick={() => pickPhotos('gallery')} disabled={adding.value} aria-label="Fotos aus der Galerie wählen">
          <TkIcon name="photos" />
          <span class="tk-hide-narrow">Galerie</span>
        </button>
      </nav>
    </div>
  );
}
