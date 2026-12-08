/**
 * Erfassen in drei Schritten, alles mit einer Hand: Sucher, Kilometerstand, Reichweite.
 * Liegt als Vollbild über der App; der Beleg ist schon nach dem Auslösen gespeichert.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { db, type Receipt } from '../lib/db';
import { when } from '../lib/stations';
import { adding, closeFlow, flow, pickPhotos, savePhotos } from '../app/capture';
import { go } from '../app/router';
import { useLive } from '../app/useLive';
import { TkIcon } from '../app/icons';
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
      {f.step === 'camera' ? <Camera /> : <Numbers id={f.id} step={f.step} />}
    </div>
  );
}

/* ---------------- Sucher ---------------- */

/** Rahmen für den Zettel, in Anteilen des sichtbaren Bilds (muss zu .tk-cam-frame passen). */
const FRAME = { left: 0.08, right: 0.08, top: 0.1, bottom: 0.2 };
/** Beim Zuschneiden etwas Rand lassen, falls der Zettel übersteht */
const SLACK = 0.04;

function Camera() {
  const video = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [torch, setTorch] = useState<boolean | null>(null);
  const [frozen, setFrozen] = useState(false);

  useEffect(() => {
    let s: MediaStream | null = null;
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } })
      .then((st) => {
        if (cancelled) return st.getTracks().forEach((t) => t.stop());
        s = st;
        setStream(st);
        if (video.current) video.current.srcObject = st;
        const caps = st.getVideoTracks()[0]?.getCapabilities?.() as { torch?: boolean } | undefined;
        if (caps?.torch) setTorch(false);
      })
      .catch((e: DOMException) => setFailed(e.name === 'NotAllowedError' ? 'denied' : 'unavailable'));
    return () => {
      cancelled = true;
      s?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function toggleTorch() {
    const track = stream?.getVideoTracks()[0];
    if (!track || torch === null) return;
    await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] }).catch(() => undefined);
    setTorch(!torch);
  }

  async function shoot() {
    const v = video.current;
    if (!v || !v.videoWidth || adding.value) return;
    v.pause();
    setFrozen(true);
    // Ausschnitt des Rahmens im Videobild: das Video füllt die Fläche (object-fit: cover)
    const vw = v.videoWidth;
    const vh = v.videoHeight;
    const ew = v.clientWidth;
    const eh = v.clientHeight;
    const scale = Math.max(ew / vw, eh / vh);
    const ox = (vw * scale - ew) / 2;
    const oy = (vh * scale - eh) / 2;
    const toVideo = (x: number, y: number) => [(x + ox) / scale, (y + oy) / scale] as const;
    const [x0, y0] = toVideo(ew * Math.max(0, FRAME.left - SLACK), eh * Math.max(0, FRAME.top - SLACK));
    const [x1, y1] = toVideo(ew * (1 - Math.max(0, FRAME.right - SLACK)), eh * (1 - Math.max(0, FRAME.bottom - SLACK)));
    const w = Math.round(Math.min(vw, x1) - Math.max(0, x0));
    const h = Math.round(Math.min(vh, y1) - Math.max(0, y0));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')!.drawImage(v, Math.max(0, x0), Math.max(0, y0), w, h, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.92));
    stream?.getTracks().forEach((t) => t.stop());
    if (blob) await savePhotos([blob]);
  }

  if (failed) {
    return (
      <div class="tk-cam tk-cam-failed">
        <button type="button" class="tk-cam-btn tk-cam-close" onClick={closeFlow} aria-label="Schließen">
          <TkIcon name="close" />
        </button>
        <div>
          <h2>{failed === 'denied' ? 'Kein Zugriff auf die Kamera' : 'Kamera nicht verfügbar'}</h2>
          <p>{failed === 'denied' ? 'Du kannst ihn in den Browser-Einstellungen freigeben oder die Kamera des Handys nehmen.' : 'Nimm die Kamera des Handys oder ein Foto aus der Galerie.'}</p>
          <div class="tk-cam-alt">
            <button type="button" class="tk-btn tk-btn-primary" onClick={() => pickPhotos('camera')}>
              <TkIcon name="pump" />
              Kamera des Handys
            </button>
            <button type="button" class="tk-btn" onClick={() => pickPhotos('gallery')}>
              <TkIcon name="photos" />
              Galerie
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div class="tk-cam">
      <video ref={video} class="tk-cam-video" autoplay playsInline muted />
      <div class="tk-cam-frame" aria-hidden="true">
        <i /> <i /> <i /> <i />
      </div>
      <p class="tk-cam-hint" role="status">
        {frozen ? 'Wird gespeichert …' : stream ? 'Zettel in den Rahmen' : 'Kamera startet …'}
      </p>
      <div class="tk-cam-bar">
        <button type="button" class="tk-cam-btn" onClick={() => pickPhotos('gallery')} aria-label="Foto aus der Galerie">
          <TkIcon name="photos" size={22} />
        </button>
        <button type="button" class="tk-shutter" onClick={shoot} disabled={!stream || frozen} aria-label="Auslösen">
          <i />
        </button>
        {torch !== null ? (
          <button type="button" class="tk-cam-btn" aria-pressed={torch} onClick={toggleTorch} aria-label={torch ? 'Licht aus' : 'Licht an'}>
            <TkIcon name="flash" size={22} filled={torch} />
          </button>
        ) : (
          <span class="tk-cam-btn is-ghost" />
        )}
      </div>
      <button type="button" class="tk-cam-btn tk-cam-close" onClick={closeFlow} aria-label="Schließen">
        <TkIcon name="close" />
      </button>
    </div>
  );
}

/* ---------------- Kilometerstand und Reichweite ---------------- */

function Numbers({ id, step }: { id: number; step: 'km' | 'range' }) {
  const receipt = useLive(() => db.receipts.get(id), [id]).value;
  const thumb = useLive(async () => (await db.images.get(id))?.thumb, [id]).value;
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

  const value = step === 'km' ? km : range;
  const setValue = step === 'km' ? setKm : setRange;
  const max = step === 'km' ? 7 : 4;

  async function save(patch: Partial<Receipt>) {
    await db.receipts.update(id, { ...patch, updatedAt: Date.now() });
  }
  async function next() {
    if (step === 'km') {
      await save({ odometerKm: km ? Number(km) : null });
      flow.value = { step: 'range', id };
    } else {
      await save({ rangeAfter: range ? Number(range) : null, fullTank: full });
      closeFlow();
      go('/');
    }
  }

  function press(k: string) {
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
          <button type="button" class="tk-round" onClick={closeFlow} aria-label="Später eintragen">
            <TkIcon name="close" />
          </button>
        ) : (
          <button type="button" class="tk-round" onClick={() => (flow.value = { step: 'km', id })} aria-label="Zurück zum Kilometerstand">
            <TkIcon name="back" />
          </button>
        )}
        <div class="tk-steps" aria-hidden="true">
          <i class="is-on" />
          <i class={step === 'range' ? 'is-on' : ''} />
        </div>
        <span class="tk-sub num">{step === 'km' ? '1 von 2' : '2 von 2'}</span>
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
          {step === 'km' ? (value ? 'Weiter' : 'Später') : 'Fertig'}
        </button>
      </div>
    </div>
  );
}
