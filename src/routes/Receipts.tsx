import { db, type Receipt } from '../lib/db';
import { dateLong, eur, liters, monthKey } from '../lib/format';
import { useLive } from '../app/useLive';
import { adding, pickPhotos } from '../app/capture';
import { TkIcon } from '../app/icons';
import { BlobImage } from '../components/BlobImage';
import { PumpPrice } from '../components/PumpPrice';

const sortKey = (r: Receipt) => `${r.date ?? ''}T${r.time ?? ''}|${String(r.createdAt).padStart(15, '0')}`;

export function Receipts() {
  const { value: receipts, loaded } = useLive(() => db.receipts.toArray());
  const thumbs = useLive(async () => new Map((await db.images.toArray()).map((i) => [i.receiptId, i.thumb]))).value;

  const list = [...(receipts ?? [])].sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
  const groups: { key: string; label: string; total: number; liters: number; items: Receipt[] }[] = [];
  for (const r of list) {
    const m = monthKey(r.date, r.createdAt);
    let g = groups.find((x) => x.key === m.key);
    if (!g) groups.push((g = { ...m, total: 0, liters: 0, items: [] }));
    g.items.push(r);
    g.total += r.total ?? 0;
    g.liters += r.liters ?? 0;
  }
  const toReview = list.filter((r) => r.status === 'draft').length;

  return (
    <div class="tk-page">
      <header class="tk-head">
        <h1>Belege</h1>
        {toReview > 0 && <p class="tk-lead">{toReview === 1 ? 'Ein Beleg wartet' : `${toReview} Belege warten`} auf deine Prüfung.</p>}
      </header>

      {loaded && list.length === 0 && (
        <section class="tk-empty">
          <TkIcon name="receipt" size={32} />
          <h2>Noch keine Belege</h2>
          <p>Fotografiere deinen Tankbeleg möglichst gerade und vollständig. Die App liest Tankstelle, Spritart, Liter, Preis und Datum aus, alles auf deinem Gerät.</p>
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
              <li key={r.id}>
                <a href={`#/beleg/${r.id}`} class="tk-receipt" data-status={r.status}>
                  <span class="tk-thumb">
                    <BlobImage blob={thumbs?.get(r.id!)} />
                  </span>
                  <span class="tk-receipt-what">
                    {r.status === 'processing' ? (
                      <strong class="tk-pending">Wird gelesen …</strong>
                    ) : r.status === 'error' ? (
                      <>
                        <strong>Erkennung fehlgeschlagen</strong>
                        <span class="tk-sub">Antippen, um Werte selbst einzutragen</span>
                      </>
                    ) : (
                      <>
                        <strong>{r.stationName || 'Unbekannte Tankstelle'}</strong>
                        <span class="tk-sub">
                          {dateLong(r.date) ?? 'ohne Datum'}
                          {r.city ? `, ${r.city}` : ''}
                        </span>
                        <span class="tk-sub">
                          {r.fuelType ?? 'Spritart?'}
                          {r.status === 'draft' && <span class="tk-flag">Prüfen</span>}
                        </span>
                      </>
                    )}
                  </span>
                  <span class="tk-receipt-nums">
                    <PumpPrice value={r.pricePerLiter} size="s" />
                    <span class="tk-sub num">{liters(r.liters)}</span>
                    <span class="tk-sum num">{eur(r.total)}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <nav class="tk-dock" aria-label="Beleg hinzufügen">
        <button type="button" class="tk-btn tk-btn-primary" onClick={() => pickPhotos('camera')} disabled={adding.value}>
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
