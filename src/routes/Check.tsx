/**
 * Prüfstapel: offene Belege nacheinander. Oben das Foto mit markierten Werten, darunter die Werte auf einen Blick.
 * „Alles richtig“ bestätigt und zeigt den nächsten; „Ändern“ öffnet das Formular.
 */
import { useRef } from 'preact/hooks';
import { db, type Receipt } from '../lib/db';
import { FIELDS } from '../lib/fields';
import { dateLong, eur, liters } from '../lib/format';
import { needles, tightBoxes } from '../lib/marks';
import { go } from '../app/router';
import { useLive } from '../app/useLive';
import { TkIcon } from '../app/icons';
import { Icon } from '../ui/icons/Icon';
import { PhotoOverlay } from '../components/PhotoOverlay';
import { PumpPrice } from '../components/PumpPrice';

const intFmt = new Intl.NumberFormat('de-DE');

export const openReceipts = (all: Receipt[]) => all.filter((r) => r.status === 'draft' || r.status === 'error').sort((a, b) => a.createdAt - b.createdAt);

export function Check({ id }: { id: number | null }) {
  const { value, loaded } = useLive(() => db.receipts.toArray());
  const all = value ?? [];
  const queue = openReceipts(all);
  const reading = all.filter((r) => r.status === 'processing').length;
  const index = Math.max(0, id == null ? 0 : queue.findIndex((r) => r.id === id));
  const r = queue[index];
  const original = r?.duplicateOf != null ? all.find((x) => x.id === r.duplicateOf) : undefined;
  const image = useLive(async () => (r?.id != null ? db.images.get(r.id) : undefined), [r?.id]).value;

  const go2 = (i: number) => {
    const next = queue[i];
    if (next) go(`/pruefen/${next.id}`);
  };

  // Wischen zwischen den Belegen
  const touch = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: TouchEvent) => (touch.current = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY });
  const onTouchEnd = (e: TouchEvent) => {
    const t = touch.current;
    touch.current = null;
    if (!t) return;
    const dx = e.changedTouches[0]!.clientX - t.x;
    const dy = e.changedTouches[0]!.clientY - t.y;
    if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy)) go2(dx < 0 ? index + 1 : index - 1);
  };

  async function confirm() {
    if (!r) return;
    await db.receipts.update(r.id!, { status: 'confirmed', updatedAt: Date.now() });
    const rest = queue.filter((x) => x.id !== r.id);
    const next = rest[Math.min(index, rest.length - 1)];
    go(next ? `/pruefen/${next.id}` : '/pruefen');
  }

  async function remove() {
    if (!r || (r.duplicateOf == null && !window.confirm('Diesen Beleg und das Foto endgültig löschen?'))) return;
    await db.transaction('rw', db.receipts, db.images, async () => {
      await db.receipts.delete(r.id!);
      await db.images.delete(r.id!);
    });
  }

  if (!loaded) return null;

  if (!r) {
    return (
      <div class="tk-check-page">
        <header class="tk-check-top">
          <a class="tk-round" href="#/" aria-label="Zu den Belegen">
            <TkIcon name="close" />
          </a>
        </header>
        <section class="tk-empty tk-check-done">
          <TkIcon name="check" size={32} />
          <h2>{reading ? 'Gleich geht es weiter' : 'Alles geprüft'}</h2>
          <p>{reading ? `${reading === 1 ? 'Ein Beleg wird' : `${reading} Belege werden`} noch gelesen. Das dauert nur ein paar Sekunden.` : 'Alle Belege sind bestätigt und zählen in Preisen und Statistik.'}</p>
          <a class="tk-btn tk-btn-primary" href="#/">
            Zu den Belegen
          </a>
        </section>
      </div>
    );
  }

  const lines = r.ocr?.lines ?? [];
  const marks = FIELDS.filter((f) => r.boxes[f.key]?.length).map((f) => ({ key: f.key, tone: f.tone, boxes: tightBoxes(lines, r.boxes[f.key]!, needles(f.key, r)) }));
  const unsure = FIELDS.filter((f) => f.group !== 'vehicle' && r[f.key] != null && (r.confidence?.[f.key] ?? 1) < 0.7);
  const missing = (['fuelType', 'liters', 'pricePerLiter', 'total', 'date'] as const).filter((k) => r[k] == null);
  const calc = r.liters != null && r.pricePerLiter != null ? Math.round(r.liters * r.pricePerLiter * 100) / 100 : null;
  const sumOk = calc != null && r.total != null ? Math.abs(calc - r.total) < 0.001 : null;

  return (
    <div class="tk-check-page" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <header class="tk-check-top">
        <a class="tk-round" href="#/" aria-label="Prüfen beenden">
          <TkIcon name="close" />
        </a>
        <h1>{queue.length === 1 ? 'Beleg prüfen' : `${queue.length} Belege prüfen`}</h1>
        <div class="tk-check-nav">
          <button type="button" class="tk-round" disabled={index === 0} onClick={() => go2(index - 1)} aria-label="Vorheriger Beleg">
            <TkIcon name="back" />
          </button>
          <span class="tk-sub num">
            {index + 1}/{queue.length}
          </span>
          <button type="button" class="tk-round tk-flip" disabled={index === queue.length - 1} onClick={() => go2(index + 1)} aria-label="Nächster Beleg">
            <TkIcon name="back" />
          </button>
        </div>
      </header>

      <section class="tk-check-photo" aria-label="Foto des Belegs">
        {image && <PhotoOverlay bare blob={image.photo} width={image.width} height={image.height} marks={marks} />}
      </section>

      <section class="tk-check-sheet" key={r.id}>
        {original && (
          <div class="tk-check-card tk-dup" role="alert">
            <strong>Diesen Beleg hast du schon</strong>
            <p class="tk-sub">
              {original.stationName || 'Gleiche Summe'}, {dateLong(original.date)} {original.time?.slice(0, 5)}, {eur(original.total)}
              {original.status === 'confirmed' ? ', schon geprüft' : ''}. Wahrscheinlich zweimal fotografiert.
            </p>
            <div class="tk-check-actions">
              <button type="button" class="tk-btn tk-btn-danger-fill tk-grow" onClick={remove}>
                <Icon name="trash" size={18} />
                Doppelten löschen
              </button>
              <button type="button" class="tk-btn" onClick={() => db.receipts.update(r.id!, { duplicateOf: null, keepDuplicate: true })}>
                Behalten
              </button>
            </div>
          </div>
        )}
        {r.status === 'error' ? (
          <div class="tk-check-card">
            <strong>Erkennung fehlgeschlagen</strong>
            <p class="tk-sub">Trag die Werte selbst ein, das Foto bleibt dabei sichtbar.</p>
          </div>
        ) : (
          <div class="tk-check-card">
            <div class="tk-check-row">
              <div class="tk-check-what">
                <strong>{r.stationName || 'Tankstelle?'}</strong>
                <span class="tk-sub">{[r.city, dateLong(r.date) ?? 'Datum?', r.time?.slice(0, 5)].filter(Boolean).join(', ')}</span>
              </div>
            </div>
            <div class="tk-check-row">
              <div class="tk-check-price">
                <PumpPrice value={r.pricePerLiter} size="l" />
                <span class="tk-sub">{r.fuelType ?? 'Spritart?'}</span>
              </div>
              <div class="tk-check-sum num">
                <strong>{eur(r.total)}</strong>
                <span class="tk-sub">{liters(r.liters)}</span>
              </div>
            </div>
            <dl class="tk-check-facts">
              <div>
                <dt>Kilometerstand</dt>
                <dd class="num">{r.odometerKm != null ? `${intFmt.format(r.odometerKm)} km` : 'fehlt'}</dd>
              </div>
              <div>
                <dt>Reichweite</dt>
                <dd class="num">{r.rangeAfter != null ? `${intFmt.format(r.rangeAfter)} km` : 'fehlt'}</dd>
              </div>
              {r.fullTank === false && (
                <div>
                  <dt>Getankt</dt>
                  <dd>nachgetankt</dd>
                </div>
              )}
            </dl>
            <ul class="tk-check-notes" role="list">
              {sumOk != null && (
                <li data-ok={sumOk}>
                  <Icon name={sumOk ? 'check' : 'warning'} size={16} />
                  {sumOk ? 'Liter × Literpreis = Summe' : `Liter × Literpreis ergibt ${eur(calc)}`}
                </li>
              )}
              {missing.length > 0 && (
                <li data-ok="false">
                  <Icon name="warning" size={16} />
                  Nicht gefunden: {missing.map((k) => FIELDS.find((f) => f.key === k)!.label).join(', ')}
                </li>
              )}
              {unsure.length > 0 && (
                <li>
                  <Icon name="info" size={16} />
                  Unsicher gelesen: {unsure.map((f) => f.label).join(', ')}
                </li>
              )}
            </ul>
          </div>
        )}

        <div class="tk-check-actions">
          <button type="button" class="tk-round tk-check-del" onClick={remove} aria-label="Beleg löschen">
            <Icon name="trash" size={18} />
          </button>
          <a class="tk-btn" href={`#/beleg/${r.id}`}>
            <TkIcon name="pen" size={18} />
            {r.status === 'error' ? 'Eintragen' : 'Ändern'}
          </a>
          {r.status !== 'error' && (
            <button type="button" class="tk-btn tk-btn-primary tk-grow" onClick={confirm}>
              <TkIcon name="check" size={18} />
              Alles richtig
            </button>
          )}
        </div>
        {reading > 0 && <p class="tk-sub tk-check-more">{reading === 1 ? 'Ein weiterer Beleg wird gerade gelesen.' : `${reading} weitere Belege werden gerade gelesen.`}</p>}
      </section>
    </div>
  );
}
