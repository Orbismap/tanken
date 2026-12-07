<script lang="ts">
  import { liveQuery } from 'dexie';
  import { db, type FieldKey, type Receipt } from '../db';
  import { ASSIGNABLE, FIELDS, FUEL_TYPES, valueFromLine, type FieldMeta } from '../fields';
  import { eur, formatDe, parseDe } from '../format';
  import { go } from '../router.svelte';
  import type { Box } from '../ocr/types';
  import PhotoOverlay from '../components/PhotoOverlay.svelte';
  import PumpPrice from '../components/PumpPrice.svelte';

  let { id }: { id: number } = $props();

  const receipt = liveQuery(() => db.receipts.get(id));
  const image = liveQuery(() => db.images.get(id));

  // Formularzustand: alles als Text, damit deutsche Eingaben ("35,96") natürlich bleiben.
  let form = $state<Record<FieldKey, string>>({} as Record<FieldKey, string>);
  let boxes = $state<Partial<Record<FieldKey, Box[]>>>({});
  let touched = $state<Set<FieldKey>>(new Set());
  let loadedStatus: Receipt['status'] | null = null;
  let active = $state<FieldKey | null>(null);
  let selectedLine = $state<number | null>(null);

  function toText(r: Receipt, f: FieldMeta) {
    const v = r[f.key];
    if (v == null) return '';
    if (f.kind === 'number') return formatDe(v as number, f.digits ?? 0);
    if (f.kind === 'time') return String(v).slice(0, 5);
    return String(v);
  }

  // Formular füllen, sobald der Beleg da ist bzw. wenn die Erkennung fertig wird.
  $effect(() => {
    const r = $receipt;
    if (!r) return;
    if (loadedStatus === r.status || (loadedStatus && loadedStatus !== 'processing')) return;
    loadedStatus = r.status;
    for (const f of FIELDS) if (!touched.has(f.key)) form[f.key] = toText(r, f);
    boxes = { ...r.boxes };
  });

  function value(f: FieldMeta): string | number | null {
    const s = (form[f.key] ?? '').trim();
    if (!s) return null;
    if (f.kind === 'number') return parseDe(s);
    return s;
  }

  const n = (k: FieldKey) => value(FIELDS.find((f) => f.key === k)!) as number | null;
  const check = $derived.by(() => {
    const l = n('liters');
    const p = n('pricePerLiter');
    const t = n('total');
    if (l == null || p == null || t == null) return null;
    const calc = Math.round(l * p * 100) / 100;
    return { ok: Math.abs(calc - t) < 0.001, calc };
  });

  const marks = $derived(
    FIELDS.filter((f) => boxes[f.key]?.length).map((f) => ({ key: f.key, tone: f.tone, boxes: boxes[f.key]! })),
  );

  function edit(f: FieldMeta, v: string) {
    form[f.key] = v;
    touched.add(f.key);
    touched = new Set(touched);
  }

  function unsure(f: FieldMeta) {
    const r = $receipt;
    if (!r || touched.has(f.key) || !form[f.key]) return false;
    return (r.confidence?.[f.key] ?? 1) < 0.7;
  }

  // ---- Zeile im Foto antippen → Wert übernehmen
  const tappedLine = $derived(selectedLine !== null ? $receipt?.ocr?.lines[selectedLine] : null);
  const options = $derived(
    tappedLine
      ? ASSIGNABLE.map((f) => ({ f, v: valueFromLine(tappedLine, f) })).filter((o) => o.v !== null && o.v !== '')
      : [],
  );

  function assign(f: FieldMeta, v: string | number | null) {
    if (!tappedLine || v == null) return;
    const meta = f;
    edit(meta, typeof v === 'number' ? formatDe(v, meta.digits ?? 0) : meta.kind === 'time' ? String(v).slice(0, 5) : String(v));
    boxes = { ...boxes, [f.key]: [tappedLine.box] };
    selectedLine = null;
    active = f.key;
  }

  // ---- Speichern / Löschen
  let saving = $state(false);
  async function save() {
    saving = true;
    const patch: Partial<Receipt> = { status: 'confirmed', updatedAt: Date.now(), boxes: $state.snapshot(boxes) as any };
    for (const f of FIELDS) (patch as any)[f.key] = value(f);
    await db.receipts.update(id, patch);
    saving = false;
    go('/');
  }

  async function remove() {
    if (!confirm('Diesen Beleg und das Foto endgültig löschen?')) return;
    await db.transaction('rw', db.receipts, db.images, async () => {
      await db.receipts.delete(id);
      await db.images.delete(id);
    });
    go('/');
  }

  const groups: { id: 'fuel' | 'station' | 'vehicle'; title: string; hint?: string }[] = [
    { id: 'fuel', title: 'Tankvorgang' },
    { id: 'station', title: 'Tankstelle' },
    { id: 'vehicle', title: 'Fahrzeug', hint: 'Von deinen Notizen auf dem Beleg, falls vorhanden.' },
  ];
</script>

<header class="bar">
  <a href="#/" class="back" aria-label="Zurück zur Übersicht">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" /></svg>
    Belege
  </a>
  <h1>{$receipt?.status === 'confirmed' ? 'Beleg' : 'Beleg prüfen'}</h1>
</header>

{#if $receipt === undefined && $image === undefined}
  <p class="msg">Lade …</p>
{:else if !$receipt}
  <p class="msg">Diesen Beleg gibt es nicht mehr. <a href="#/">Zur Übersicht</a></p>
{:else}
  <div class="layout">
    <section class="photo" aria-label="Foto mit erkannten Textstellen">
      {#if $image}
        <PhotoOverlay
          blob={$image.photo}
          width={$image.width}
          height={$image.height}
          lines={$receipt.ocr?.lines ?? []}
          {marks}
          {active}
          {selectedLine}
          onLineTap={(i) => (selectedLine = selectedLine === i ? null : i)}
        />
      {/if}
      {#if $receipt.status === 'processing'}
        <div class="scan" role="status">Text wird erkannt …</div>
      {/if}
    </section>

    <form class="fields" onsubmit={(e) => { e.preventDefault(); save(); }}>
      {#if $receipt.status === 'error'}
        <p class="banner warn">Die Erkennung ist fehlgeschlagen ({$receipt.error}). Du kannst die Werte selbst eintragen.</p>
      {:else if $receipt.status === 'draft'}
        <p class="banner">Tippe eine Textstelle im Foto an, um sie einem Feld zuzuordnen. Gelb markierte Felder sind unsicher.</p>
      {/if}

      <div class="hero">
        <PumpPrice value={n('pricePerLiter')} size="l" />
        <div class="hero-side">
          <span class="fuel">{form.fuelType || 'Spritart?'}</span>
          {#if check}
            <span class="check" class:ok={check.ok}>
              {#if check.ok}
                Liter × Literpreis = Summe
              {:else}
                Liter × Literpreis ergibt {eur(check.calc)}
              {/if}
            </span>
            {#if !check.ok}
              <button type="button" class="link" onclick={() => edit(FIELDS[3], formatDe(check.calc, 2))}>Als Summe übernehmen</button>
            {/if}
          {/if}
        </div>
      </div>

      {#each groups as g (g.id)}
        <fieldset>
          <legend>{g.title}</legend>
          {#if g.hint}<p class="ghint">{g.hint}</p>{/if}
          <div class="grid">
            {#each FIELDS.filter((f) => f.group === g.id) as f (f.key)}
              <label
                class="field"
                class:wide={f.key === 'stationName' || f.key === 'street' || f.key === 'website'}
                class:unsure={unsure(f)}
                class:has-box={!!boxes[f.key]?.length}
                style:--tone="var(--tone-{f.tone})"
              >
                <span class="lab">
                  <i class="dot" aria-hidden="true"></i>{f.label}{#if f.unit}<small> in {f.unit}</small>{/if}
                </span>
                {#if f.key === 'fuelType'}
                  <input
                    list="fuel-types"
                    value={form[f.key] ?? ''}
                    oninput={(e) => edit(f, e.currentTarget.value)}
                    onfocus={() => (active = f.key)}
                    onblur={() => (active = null)}
                  />
                {:else}
                  <input
                    type={f.kind === 'date' ? 'date' : f.kind === 'time' ? 'time' : 'text'}
                    inputmode={f.inputmode}
                    class:num={f.kind === 'number'}
                    value={form[f.key] ?? ''}
                    oninput={(e) => edit(f, e.currentTarget.value)}
                    onfocus={() => (active = f.key)}
                    onblur={() => (active = null)}
                    autocomplete="off"
                  />
                {/if}
                {#if $receipt.notes?.[f.key] && !touched.has(f.key)}
                  <small class="note">{$receipt.notes[f.key]}</small>
                {/if}
              </label>
            {/each}
          </div>
        </fieldset>
      {/each}

      <datalist id="fuel-types">
        {#each FUEL_TYPES as t}<option value={t}></option>{/each}
      </datalist>

      {#if $receipt.tse}
        <p class="tse">Mit TSE-QR-Code abgeglichen: Kasse {$receipt.tse.cashRegisterId}, Summe {eur($receipt.tse.total)}.</p>
      {/if}

      <div class="save">
        <button type="button" class="danger" onclick={remove}>Löschen</button>
        <button type="submit" class="primary" disabled={saving || $receipt.status === 'processing'}>
          {$receipt.status === 'confirmed' ? 'Änderungen speichern' : 'Beleg speichern'}
        </button>
      </div>
    </form>
  </div>

  {#if tappedLine}
    <div class="sheet" role="dialog" aria-label="Textstelle zuordnen">
      <div class="sheet-head">
        <q>{tappedLine.text}</q>
        <button class="close" onclick={() => (selectedLine = null)} aria-label="Schließen">×</button>
      </div>
      {#if options.length}
        <p class="sheet-lead">Übernehmen als</p>
        <div class="opts">
          {#each options as o (o.f.key)}
            <button class="opt" style:--tone="var(--tone-{o.f.tone})" onclick={() => assign(o.f, o.v)}>
              <span>{o.f.label}</span>
              <strong class:num={o.f.kind === 'number'}>{typeof o.v === 'number' ? formatDe(o.v, o.f.digits ?? 0) : o.v}</strong>
            </button>
          {/each}
        </div>
      {:else}
        <p class="sheet-lead">In dieser Zeile steht nichts, das zu einem Feld passt.</p>
      {/if}
    </div>
  {/if}
{/if}

<style>
  .bar {
    position: sticky;
    top: 0;
    z-index: 5;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: calc(env(safe-area-inset-top) + 8px) var(--gutter) 8px;
    background: var(--paper);
  }
  .back {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    min-height: 44px;
    color: var(--petrol);
    font-weight: 650;
    text-decoration: none;
  }
  .back svg {
    width: 22px;
    height: 22px;
  }
  .bar h1 {
    margin: 0;
    font-size: 1.1rem;
    font-weight: 750;
  }
  .msg {
    padding: var(--gutter);
  }
  .layout {
    display: grid;
    gap: 16px;
    padding: 0 var(--gutter) calc(var(--bar-h) + env(safe-area-inset-bottom) + 24px);
    max-width: 1180px;
    margin: 0 auto;
  }
  .photo {
    position: sticky;
    top: calc(env(safe-area-inset-top) + 60px);
    z-index: 2;
    height: 38dvh;
  }
  .scan {
    position: absolute;
    inset: auto 12px 12px 12px;
    padding: 10px 14px;
    border-radius: var(--radius-s);
    background: rgb(0 0 0 / 0.72);
    color: #fff;
    font-weight: 650;
  }
  @media (min-width: 860px) {
    .layout {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      align-items: start;
    }
    .photo {
      height: calc(100dvh - 90px);
    }
  }
  .fields {
    min-width: 0;
  }
  .banner {
    margin: 0 0 12px;
    padding: 10px 12px;
    border-radius: var(--radius-s);
    background: var(--surface);
    border: 1px solid var(--rule);
    font-size: 0.92rem;
  }
  .banner.warn {
    border-color: var(--warn);
    color: var(--warn);
  }
  .hero {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 14px 16px;
    border-radius: var(--radius-m);
    background: var(--petrol);
    color: var(--led);
  }
  .hero-side {
    display: flex;
    flex-direction: column;
    gap: 2px;
    color: var(--petrol-ink);
    min-width: 0;
  }
  .fuel {
    font-weight: 750;
    font-size: 1.15rem;
  }
  .check {
    font-size: 0.85rem;
    opacity: 0.92;
  }
  .check::before {
    content: '!';
    display: inline-grid;
    place-items: center;
    width: 1.2em;
    height: 1.2em;
    margin-right: 6px;
    border-radius: 50%;
    background: var(--led);
    color: #241a00;
    font-weight: 800;
    font-size: 0.85em;
  }
  .check.ok::before {
    content: '✓';
    background: #fff;
    color: var(--petrol);
  }
  .link {
    align-self: flex-start;
    padding: 4px 0;
    border: 0;
    background: none;
    color: var(--led);
    font-weight: 700;
    text-decoration: underline;
  }
  fieldset {
    margin: 20px 0 0;
    padding: 0;
    border: 0;
  }
  legend {
    padding: 0;
    margin-bottom: 8px;
    font-weight: 800;
    font-size: 1.05rem;
  }
  .ghint {
    margin: -4px 0 10px;
    color: var(--muted);
    font-size: 0.88rem;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px 12px;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
  .field.wide {
    grid-column: 1 / -1;
  }
  .lab {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.85rem;
    font-weight: 650;
    color: var(--muted);
  }
  .lab small {
    font-weight: 500;
  }
  .dot {
    width: 10px;
    height: 10px;
    border-radius: 3px;
    border: 2px solid var(--tone);
  }
  .has-box .dot {
    background: var(--tone);
  }
  input {
    width: 100%;
    min-height: 46px;
    padding: 8px 10px;
    border: 1px solid var(--rule);
    border-radius: var(--radius-s);
    background: var(--surface);
    font-size: 1.05rem;
  }
  input:focus {
    border-color: var(--tone);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--tone) 30%, transparent);
    outline: none;
  }
  .unsure input {
    border-color: var(--led);
    background: color-mix(in srgb, var(--led) 10%, var(--surface));
  }
  .note {
    color: var(--muted);
    font-size: 0.8rem;
  }
  .tse {
    margin: 18px 0 0;
    color: var(--muted);
    font-size: 0.85rem;
  }
  .save {
    position: fixed;
    inset: auto 0 0 0;
    z-index: 6;
    display: flex;
    gap: 10px;
    justify-content: flex-end;
    padding: 12px var(--gutter) calc(12px + env(safe-area-inset-bottom));
    background: color-mix(in srgb, var(--paper) 90%, transparent);
    backdrop-filter: blur(10px);
    border-top: 1px solid var(--rule);
  }
  .save button {
    min-height: 52px;
    padding: 0 18px;
    border-radius: var(--radius-m);
    font-weight: 700;
  }
  .primary {
    flex: 1;
    max-width: 420px;
    border: 0;
    background: var(--petrol);
    color: var(--petrol-ink);
  }
  .primary:disabled {
    opacity: 0.5;
  }
  .danger {
    border: 1px solid var(--rule);
    background: var(--surface);
    color: var(--warn);
  }
  .sheet {
    position: fixed;
    inset: auto 0 0 0;
    z-index: 10;
    max-height: 60dvh;
    overflow: auto;
    padding: 16px var(--gutter) calc(16px + env(safe-area-inset-bottom));
    background: var(--surface);
    border-radius: 18px 18px 0 0;
    box-shadow: 0 -8px 30px rgb(0 0 0 / 0.25);
    animation: up 0.18s ease-out;
  }
  @keyframes up {
    from {
      transform: translateY(30%);
      opacity: 0;
    }
  }
  .sheet-head {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    justify-content: space-between;
  }
  .sheet-head q {
    font-size: 1.1rem;
    font-weight: 650;
    word-break: break-word;
  }
  .close {
    min-width: 44px;
    min-height: 44px;
    border: 0;
    border-radius: 22px;
    background: var(--paper);
    font-size: 1.5rem;
    line-height: 1;
  }
  .sheet-lead {
    margin: 10px 0 8px;
    color: var(--muted);
    font-size: 0.9rem;
  }
  .opts {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 8px;
  }
  .opt {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    padding: 10px 12px;
    min-height: 56px;
    border: 1px solid var(--rule);
    border-left: 5px solid var(--tone);
    border-radius: var(--radius-s);
    background: var(--paper);
    text-align: left;
  }
  .opt span {
    font-size: 0.8rem;
    color: var(--muted);
  }
  .opt strong {
    font-weight: 700;
    word-break: break-word;
  }
</style>
