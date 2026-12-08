/**
 * Nach dem Foto, alles mit einer Hand: Kilometerstand, dann Reichweite.
 * Liegt als Vollbild über der App; der Beleg ist schon nach dem Auslösen gespeichert.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { db, type Receipt } from '../lib/db';
import { when } from '../lib/stations';
import { closeFlow, flow, pickPhotos, type Shot } from '../app/capture';
import { go } from '../app/router';
import { useLive } from '../app/useLive';
import { TkIcon } from '../app/icons';
import { haptic } from '../app/native';
import { BlobImage } from '../components/BlobImage';

const intFmt = new Intl.NumberFormat('de-DE');

export function CaptureFlow() {
  const f = flow.value;
  useEffect(() => {
    if (!f) return;
    document.documentElement.classList.add('tk-noscroll');
    return () => document.documentElement.classList.remove('tk-noscroll');
  }, [!!f]);
  if (!f) return null;
  return (
    <div class="tk-flow" role="dialog" aria-modal="true" aria-label="Beleg erfassen">
      <Numbers key={f.shots[f.index]!.key} shot={f.shots[f.index]!} step={f.step} index={f.index} total={f.shots.length} />
    </div>
  );
}

/* ---------------- Kilometerstand und Reichweite ---------------- */

function Numbers({ shot, step, index, total }: { shot: Shot; step: 'km' | 'range'; index: number; total: number }) {
  const id = shot.id;
  const receipt = useLive(async () => (id != null ? db.receipts.get(id) : undefined), [id]).value;
  const thumb = useLive(async () => (id != null ? (await db.images.get(id))?.thumb : undefined), [id]).value;
  const others = useLive(() => db.receipts.toArray(), []).value ?? [];

  const before = others.filter((r) => r.id !== id && r.status !== 'error').sort((a, b) => when(b) - when(a));
  const lastKm = before.find((r) => r.odometerKm != null)?.odometerKm ?? null;
  const ranges = [...new Set(before.map((r) => r.rangeAfter).filter((x): x is number => x != null))].slice(0, 3).sort((a, b) => a - b);

  const [km, setKm] = useState('');
  const [range, setRange] = useState('');
  const [full, setFull] = useState(true);
  const loaded = useRef(false);
  useEffect(() => {
    if (!receipt || loaded.current) return;
    loaded.current = true;
    if (receipt.odometerKm != null) setKm(String(receipt.odometerKm));
    if (receipt.rangeAfter != null) setRange(String(receipt.rangeAfter));
    if (receipt.fullTank === false) setFull(false);
  }, [receipt]);

  const setStep = (s: 'km' | 'range') => {
    if (flow.value) flow.value = { ...flow.value, step: s };
  };
  const more = index + 1 < total;

  const value = step === 'km' ? km : range;
  const setValue = step === 'km' ? setKm : setRange;
  const max = step === 'km' ? 7 : 4;

  async function save(patch: Partial<Receipt>) {
    const rid = id ?? (await shot.saving);
    if (rid != null) await db.receipts.update(rid, { ...patch, updatedAt: Date.now() });
  }
  async function next() {
    if (step === 'km') {
      await save({ odometerKm: km ? Number(km) : null });
      setStep('range');
    } else {
      await save({ rangeAfter: range ? Number(range) : null, fullTank: full });
      const f = flow.value;
      if (f && f.index + 1 < f.shots.length) flow.value = { ...f, index: f.index + 1, step: 'km' };
      else {
        closeFlow();
        go('/');
      }
    }
  }

  function press(k: string) {
    haptic(6);
    // als Funktion, damit schnelle Tipps nicht auf einem alten Wert aufsetzen
    setValue((v) => (k === 'del' ? v.slice(0, -1) : v.length >= max ? v : v === '0' ? k : v + k));
  }

  // Tastatur am Rechner
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('del');
      else if (e.key === 'Enter') void next();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const n = value ? Number(value) : null;
  const delta = step === 'km' && n != null && lastKm != null ? n - lastKm : null;

  return (
    <div class="tk-num">
      <header class="tk-num-top">
        {step === 'km' ? (
          <button type="button" class="tk-round" onClick={closeFlow} aria-label={total > 1 ? 'Alle später eintragen' : 'Später eintragen'}>
            <TkIcon name="close" />
          </button>
        ) : (
          <button type="button" class="tk-round" onClick={() => setStep('km')} aria-label="Zurück zum Kilometerstand">
            <TkIcon name="back" />
          </button>
        )}
        <div class="tk-steps" aria-hidden="true">
          <i class="is-on" />
          <i class={step === 'range' ? 'is-on' : ''} />
        </div>
        <span class="tk-sub num">{total > 1 ? `Beleg ${index + 1} von ${total}` : step === 'km' ? '1 von 2' : '2 von 2'}</span>
        <button type="button" class="tk-round" onClick={() => pickPhotos('camera')} aria-label="Noch einen Beleg fotografieren">
          <TkIcon name="camera" />
        </button>
      </header>

      <div class="tk-num-q">
        {step === 'km' && (
          <span class="tk-num-thumb">
            <BlobImage blob={thumb} />
          </span>
        )}
        <div>
          <h2>{step === 'km' ? 'Kilometerstand?' : 'Reichweite laut Auto?'}</h2>
          <span class="tk-sub">{step === 'km' ? (lastKm != null ? `Letztes Mal ${intFmt.format(lastKm)} km` : 'Steht im Tacho') : 'Nach dem Tanken, für den Verbrauch'}</span>
        </div>
      </div>

      <output class="tk-display num" aria-live="polite">
        {n != null ? intFmt.format(n) : <span class="tk-display-empty">0</span>}
        <i class="tk-caret" aria-hidden="true" />
        <small>km</small>
      </output>
      <p class={delta != null && delta < 0 ? 'tk-num-note is-warn' : 'tk-num-note'}>
        {step === 'km'
          ? delta == null
            ? ' '
            : delta < 0
              ? 'Weniger als beim letzten Mal, Tippfehler?'
              : `+${intFmt.format(delta)} km seit dem letzten Tanken`
          : ' '}
      </p>

      {step === 'range' && (
        <div class="tk-num-extra">
          {ranges.length > 0 && (
            <div class="tk-chips" role="group" aria-label="Vorschläge">
              {ranges.map((r) => (
                <button type="button" key={r} class="tk-chip num" aria-pressed={range === String(r)} onClick={() => setRange(String(r))}>
                  {intFmt.format(r)}
                </button>
              ))}
            </div>
          )}
          <label class="tk-switch">
            <span>
              Vollgetankt
              <small>{full ? 'Zählt für den Verbrauch' : 'Nur nachgetankt'}</small>
            </span>
            <input type="checkbox" role="switch" checked={full} onChange={(e) => setFull((e.currentTarget as HTMLInputElement).checked)} />
          </label>
        </div>
      )}

      <div class="tk-keypad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => (
          <button type="button" key={k} onClick={() => press(k)}>
            {k}
          </button>
        ))}
        <button type="button" class="is-quiet" onClick={() => press('del')} aria-label="Löschen">
          <TkIcon name="backspace" size={26} />
        </button>
        <button type="button" onClick={() => press('0')}>
          0
        </button>
        <button type="button" class="is-go" onClick={next}>
          {step === 'km' ? (value ? 'Weiter' : 'Später') : more ? 'Nächster' : 'Fertig'}
        </button>
      </div>
    </div>
  );
}
