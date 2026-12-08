import { useEffect, useRef, useState } from 'preact/hooks';
import { db, type FieldKey, type Receipt } from '../lib/db';
import { ASSIGNABLE, FIELDS, FUEL_TYPES, valueFromLine, type FieldMeta } from '../lib/fields';
import { eur, formatDe, parseDe } from '../lib/format';
import type { Box } from '../lib/ocr/types';
import { go } from '../app/router';
import { useLive } from '../app/useLive';
import { Icon } from '../ui/icons/Icon';
import { PhotoOverlay } from '../components/PhotoOverlay';
import { PumpPrice } from '../components/PumpPrice';
import { needles, tightBoxes } from '../lib/marks';
import { findDuplicate } from '../lib/stations';

type Form = Partial<Record<FieldKey, string>>;

function toText(r: Receipt, f: FieldMeta) {
  const v = r[f.key];
  if (v == null) return '';
  if (f.kind === 'number') return formatDe(v as number, f.digits ?? 0);
  if (f.kind === 'time') return String(v).slice(0, 5);
  return String(v);
}

function parse(f: FieldMeta, s: string | undefined): string | number | null {
  const t = (s ?? '').trim();
  if (!t) return null;
  return f.kind === 'number' ? parseDe(t) : t;
}

const meta = (k: FieldKey) => FIELDS.find((f) => f.key === k)!;

const GROUPS: { id: 'fuel' | 'station' | 'vehicle'; title: string; hint?: string }[] = [
  { id: 'fuel', title: 'Tankvorgang' },
  { id: 'station', title: 'Tankstelle' },
  { id: 'vehicle', title: 'Fahrzeug', hint: 'Von deinen Notizen auf dem Beleg, falls vorhanden. Mit dem Kilometerstand rechnet die Statistik den Verbrauch aus.' },
];

export function Review({ id }: { id: number }) {
  const { value: receipt, loaded } = useLive(() => db.receipts.get(id), [id]);
  const image = useLive(() => db.images.get(id), [id]).value;

  // Formular als Text, damit deutsche Eingaben ("35,96") natürlich bleiben
  const [form, setForm] = useState<Form>({});
  const [boxes, setBoxes] = useState<Partial<Record<FieldKey, Box[]>>>({});
  const [touched, setTouched] = useState<Set<FieldKey>>(new Set());
  const [active, setActive] = useState<FieldKey | null>(null);
  const [selectedLine, setSelectedLine] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const loadedStatus = useRef<Receipt['status'] | null>(null);

  // füllen, sobald der Beleg da ist, und noch einmal, wenn die Erkennung fertig wird
  useEffect(() => {
    if (!receipt) return;
    const prev = loadedStatus.current;
    if (prev === receipt.status || (prev && prev !== 'processing')) return;
    loadedStatus.current = receipt.status;
    setForm((cur) => {
      const next = { ...cur };
      for (const f of FIELDS) if (!touched.has(f.key)) next[f.key] = toText(receipt, f);
      return next;
    });
    setBoxes({ ...receipt.boxes });
  }, [receipt]);

  function edit(f: FieldMeta, v: string) {
    setForm((cur) => ({ ...cur, [f.key]: v }));
    setTouched((cur) => new Set(cur).add(f.key));
  }

  const num = (k: FieldKey) => parse(meta(k), form[k]) as number | null;
  const l = num('liters');
  const p = num('pricePerLiter');
  const t = num('total');
  const check = l != null && p != null && t != null ? (() => {
    const calc = Math.round(l * p * 100) / 100;
    return { ok: Math.abs(calc - t) < 0.001, calc };
  })() : null;

  const lines = receipt?.ocr?.lines ?? [];
  const current = receipt ? { ...receipt, ...Object.fromEntries(FIELDS.map((f) => [f.key, parse(f, form[f.key])])) } : {};
  const marks = FIELDS.filter((f) => boxes[f.key]?.length).map((f) => ({ key: f.key, tone: f.tone, boxes: tightBoxes(lines, boxes[f.key]!, needles(f.key, current)) }));
  const unsure = (f: FieldMeta) => !!receipt && !touched.has(f.key) && !!form[f.key] && (receipt.confidence?.[f.key] ?? 1) < 0.7;

  // Zeile im Foto antippen → Wert übernehmen
  const tapped = selectedLine !== null ? receipt?.ocr?.lines[selectedLine] : undefined;
  const options = tapped ? ASSIGNABLE.map((f) => ({ f, v: valueFromLine(tapped, f) })).filter((o) => o.v !== null && o.v !== '') : [];

  function assign(f: FieldMeta, v: string | number) {
    if (!tapped) return;
    edit(f, typeof v === 'number' ? formatDe(v, f.digits ?? 0) : f.kind === 'time' ? String(v).slice(0, 5) : String(v));
    setBoxes((cur) => ({ ...cur, [f.key]: [tapped.box] }));
    setSelectedLine(null);
    setActive(f.key);
  }

  async function save(e: Event) {
    e.preventDefault();
    setSaving(true);
    const patch: Partial<Receipt> = { status: 'confirmed', updatedAt: Date.now(), boxes };
    for (const f of FIELDS) (patch as Record<string, unknown>)[f.key] = parse(f, form[f.key]);
    await db.receipts.update(id, patch);
    // Datum oder Summe korrigiert: noch einmal auf Doppelte prüfen
    const saved = await db.receipts.get(id);
    if (saved && !saved.keepDuplicate) await db.receipts.update(id, { duplicateOf: await findDuplicate(saved) });
    setSaving(false);
    // aus dem Prüfstapel gekommen: dorthin zurück, solange noch etwas offen ist
    const open = await db.receipts.where('status').anyOf('draft', 'error').count();
    go(receipt?.status !== 'confirmed' && open ? '/pruefen' : '/');
  }

  async function remove() {
    if (!confirm('Diesen Beleg und das Foto endgültig löschen?')) return;
    await db.transaction('rw', db.receipts, db.images, async () => {
      await db.receipts.delete(id);
      await db.images.delete(id);
    });
    go('/');
  }

  if (!loaded) return <p class="tk-msg">Lade …</p>;
  if (!receipt)
    return (
      <p class="tk-msg">
        Diesen Beleg gibt es nicht mehr. <a href="#/">Zu den Belegen</a>
      </p>
    );

  return (
    <div class="tk-review">

      <div class="tk-review-grid">
        <section class="tk-review-photo" aria-label="Foto mit erkannten Textstellen">
          <header class="tk-head tk-head-row">
            <a href={receipt.status === 'confirmed' ? '#/' : `#/pruefen/${id}`} class="tk-back">
              <Icon name="chevron-left" />
              {receipt.status === 'confirmed' ? 'Belege' : 'Prüfen'}
            </a>
            <h1>{receipt.status === 'confirmed' ? 'Beleg' : 'Beleg prüfen'}</h1>
          </header>
          <div class="tk-review-photo-box">
          {image && (
            <PhotoOverlay
              blob={image.photo}
              width={image.width}
              height={image.height}
              lines={receipt.ocr?.lines ?? []}
              marks={marks}
              active={active}
              selectedLine={selectedLine}
              onLineTap={(i) => setSelectedLine(selectedLine === i ? null : i)}
            />
          )}
          {receipt.status === 'processing' && (
            <div class="tk-scan" role="status">
              Text wird erkannt …
            </div>
          )}
          </div>
        </section>

        <form class="tk-review-form" onSubmit={save}>
          {receipt.status === 'error' ? (
            <p class="tk-banner tk-banner-alert">Die Erkennung ist fehlgeschlagen ({receipt.error}). Du kannst die Werte selbst eintragen.</p>
          ) : receipt.status === 'draft' ? (
            <p class="tk-banner">Tippe eine Textstelle im Foto an, um sie einem Feld zuzuordnen. Gestrichelte Felder sind unsicher erkannt.</p>
          ) : null}

          <div class="tk-hero-card">
            <PumpPrice value={p} size="xl" />
            <div class="tk-hero-side">
              <strong>{form.fuelType || 'Spritart?'}</strong>
              {check && (
                <span class="tk-check" data-ok={check.ok}>
                  <Icon name={check.ok ? 'check' : 'warning'} size={16} />
                  {check.ok ? 'Liter × Literpreis = Summe' : `Liter × Literpreis ergibt ${eur(check.calc)}`}
                </span>
              )}
              {check && !check.ok && (
                <button type="button" class="tk-link" onClick={() => edit(meta('total'), formatDe(check.calc, 2))}>
                  Als Summe übernehmen
                </button>
              )}
            </div>
          </div>

          {GROUPS.map((g) => (
            <fieldset key={g.id} class="tk-fieldset">
              <legend>{g.title}</legend>
              {g.hint && <p class="tk-hint">{g.hint}</p>}
              <div class="tk-fields">
                {FIELDS.filter((f) => f.group === g.id).map((f) => {
                  const wide = f.key === 'stationName' || f.key === 'street' || f.key === 'website';
                  const cls = ['tk-field', wide && 'is-wide', unsure(f) && 'is-unsure', boxes[f.key]?.length && 'has-box'].filter(Boolean).join(' ');
                  const common = {
                    value: form[f.key] ?? '',
                    onInput: (e: Event) => edit(f, (e.currentTarget as HTMLInputElement).value),
                    onFocus: () => setActive(f.key),
                    onBlur: () => setActive(null),
                    autocomplete: 'off',
                  };
                  return (
                    <label key={f.key} class={cls} style={{ '--tone': `var(--tone-${f.tone})` }}>
                      <span class="tk-label">
                        <i class="tk-dot" aria-hidden="true" />
                        {f.label}
                        {f.unit && <small> in {f.unit}</small>}
                        {unsure(f) && <small class="tk-unsure-tag">unsicher</small>}
                      </span>
                      {f.key === 'fuelType' ? (
                        <input list="tk-fuel-types" {...common} />
                      ) : (
                        <input type={f.kind === 'date' ? 'date' : f.kind === 'time' ? 'time' : 'text'} inputMode={f.inputmode} class={f.kind === 'number' ? 'num' : undefined} {...common} />
                      )}
                      {receipt.notes?.[f.key] && !touched.has(f.key) && <small class="tk-note">{receipt.notes[f.key]}</small>}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ))}

          <datalist id="tk-fuel-types">
            {FUEL_TYPES.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>

          {receipt.tse && (
            <p class="tk-hint">
              Mit TSE-QR-Code abgeglichen: Kasse {receipt.tse.cashRegisterId}, Summe {eur(receipt.tse.total)}.
            </p>
          )}

          <div class="tk-savebar">
            <button type="button" class="tk-btn tk-btn-danger" onClick={remove}>
              <Icon name="trash" size={18} />
              Löschen
            </button>
            <button type="submit" class="tk-btn tk-btn-primary tk-grow" disabled={saving || receipt.status === 'processing'}>
              {receipt.status === 'confirmed' ? 'Änderungen speichern' : 'Beleg speichern'}
            </button>
          </div>
        </form>
      </div>

      {tapped && (
        <div class="tk-sheet" role="dialog" aria-label="Textstelle zuordnen">
          <div class="tk-sheet-head">
            <q>{tapped.text}</q>
            <button type="button" class="tk-round" onClick={() => setSelectedLine(null)} aria-label="Schließen">
              <Icon name="close" />
            </button>
          </div>
          {options.length ? (
            <>
              <p class="tk-hint">Übernehmen als</p>
              <div class="tk-opts">
                {options.map((o) => (
                  <button type="button" key={o.f.key} class="tk-opt" style={{ '--tone': `var(--tone-${o.f.tone})` }} onClick={() => assign(o.f, o.v!)}>
                    <span>{o.f.label}</span>
                    <strong class={o.f.kind === 'number' ? 'num' : undefined}>{typeof o.v === 'number' ? formatDe(o.v, o.f.digits ?? 0) : o.v}</strong>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <p class="tk-hint">In dieser Zeile steht nichts, das zu einem Feld passt.</p>
          )}
        </div>
      )}
    </div>
  );
}
