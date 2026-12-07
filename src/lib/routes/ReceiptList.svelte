<script lang="ts">
  import { liveQuery } from 'dexie';
  import { db, type Receipt } from '../db';
  import { addPhotos } from '../pipeline';
  import { go } from '../router.svelte';
  import { dateLong, eur, liters, monthKey } from '../format';
  import type { OcrStatus } from '../ocr/client';
  import PumpPrice from '../components/PumpPrice.svelte';
  import BlobImage from '../components/BlobImage.svelte';

  let { ocr }: { ocr: OcrStatus } = $props();

  const receipts = liveQuery(() => db.receipts.toArray());
  const thumbs = liveQuery(async () => {
    const all = await db.images.toArray();
    return new Map(all.map((i) => [i.receiptId, i.thumb]));
  });

  const sortKey = (r: Receipt) => `${r.date ?? ''}T${r.time ?? ''}|${String(r.createdAt).padStart(15, '0')}`;

  const groups = $derived.by(() => {
    const list = [...($receipts ?? [])].sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
    const out: { key: string; label: string; total: number; liters: number; items: Receipt[] }[] = [];
    for (const r of list) {
      const m = monthKey(r.date, r.createdAt);
      let g = out.find((x) => x.key === m.key);
      if (!g) out.push((g = { ...m, total: 0, liters: 0, items: [] }));
      g.items.push(r);
      g.total += r.total ?? 0;
      g.liters += r.liters ?? 0;
    }
    return out;
  });

  const toReview = $derived(($receipts ?? []).filter((r) => r.status === 'draft').length);

  let cameraInput: HTMLInputElement;
  let galleryInput: HTMLInputElement;
  let busy = $state(false);

  async function onFiles(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const files = input.files;
    if (!files?.length) return;
    busy = true;
    try {
      const ids = await addPhotos(files);
      if (ids.length === 1) go(`/beleg/${ids[0]}`);
    } finally {
      busy = false;
      input.value = '';
    }
  }

  const ocrLabel = $derived(
    ocr.state === 'ready'
      ? 'Texterkennung bereit, auch offline'
      : ocr.state === 'loading'
        ? 'Texterkennung wird geladen …'
        : ocr.state === 'error'
          ? 'Texterkennung konnte nicht geladen werden'
          : '',
  );
</script>

<header class="top">
  <h1>Tanken</h1>
  <p class="status" class:err={ocr.state === 'error'} title={ocr.error}>{ocrLabel}</p>
</header>

<main>
  {#if toReview > 0}
    <p class="hint">{toReview === 1 ? 'Ein Beleg wartet' : `${toReview} Belege warten`} auf deine Prüfung.</p>
  {/if}

  {#if $receipts && $receipts.length === 0}
    <section class="empty">
      <h2>Noch keine Belege</h2>
      <p>Fotografiere deinen Tankbeleg möglichst gerade und vollständig. Die App liest Tankstelle, Spritart, Liter, Preis und Datum aus, alles auf deinem Gerät.</p>
    </section>
  {/if}

  {#each groups as g (g.key)}
    <section class="month">
      <div class="month-head">
        <h2>{g.label}</h2>
        <span class="num">{liters(g.liters)}, {eur(g.total)}</span>
      </div>
      <ul>
        {#each g.items as r (r.id)}
          <li>
            <a href="#/beleg/{r.id}" class="row" class:draft={r.status === 'draft'} class:error={r.status === 'error'}>
              <span class="thumb"><BlobImage blob={$thumbs?.get(r.id!)} /></span>
              <span class="what">
                {#if r.status === 'processing'}
                  <strong class="pending">Wird gelesen …</strong>
                {:else if r.status === 'error'}
                  <strong>Erkennung fehlgeschlagen</strong>
                  <span class="sub">Antippen, um Werte selbst einzutragen</span>
                {:else}
                  <strong>{r.stationName || 'Unbekannte Tankstelle'}</strong>
                  <span class="sub">{dateLong(r.date) ?? 'ohne Datum'}{r.city ? `, ${r.city}` : ''}</span>
                  <span class="sub">{r.fuelType ?? 'Spritart?'}</span>
                {/if}
              </span>
              <span class="nums">
                <PumpPrice value={r.pricePerLiter} size="s" />
                <span class="sub num">{liters(r.liters)}</span>
                <span class="sum num">{eur(r.total)}</span>
              </span>
              {#if r.status === 'draft'}<span class="flag">Prüfen</span>{/if}
            </a>
          </li>
        {/each}
      </ul>
    </section>
  {/each}
</main>

<nav class="actions" aria-label="Beleg hinzufügen">
  <button class="primary" onclick={() => cameraInput.click()} disabled={busy}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" /><circle cx="12" cy="13" r="3.5" fill="none" stroke="currentColor" stroke-width="2" /></svg>
    Beleg fotografieren
  </button>
  <button class="secondary" onclick={() => galleryInput.click()} disabled={busy} aria-label="Fotos aus der Galerie wählen">
    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2" /><path d="m3 16 5-5 4 4 3-3 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" /></svg>
    Galerie
  </button>
  <input bind:this={cameraInput} type="file" accept="image/*" capture="environment" onchange={onFiles} hidden />
  <input bind:this={galleryInput} type="file" accept="image/*" multiple onchange={onFiles} hidden />
</nav>

<style>
  .top {
    padding: calc(env(safe-area-inset-top) + 20px) var(--gutter) 8px;
    max-width: 720px;
    margin: 0 auto;
  }
  h1 {
    margin: 0;
    font-size: 2.4rem;
    font-weight: 850;
    font-stretch: 70%;
    letter-spacing: -0.02em;
    color: var(--petrol);
    line-height: 1;
  }
  .status {
    margin: 6px 0 0;
    font-size: 0.85rem;
    color: var(--muted);
    min-height: 1.2em;
  }
  .status.err {
    color: var(--warn);
  }
  main {
    max-width: 720px;
    margin: 0 auto;
    padding: 8px var(--gutter) calc(var(--bar-h) + env(safe-area-inset-bottom) + 24px);
  }
  .hint {
    margin: 8px 0 4px;
    padding: 10px 12px;
    border-left: 4px solid var(--led);
    background: color-mix(in srgb, var(--led) 12%, var(--surface));
    border-radius: var(--radius-s);
    font-weight: 600;
  }
  .empty {
    margin-top: 40px;
    max-width: 34em;
  }
  .empty h2 {
    font-size: 1.4rem;
    margin: 0 0 8px;
  }
  .empty p {
    color: var(--muted);
    margin: 0;
  }
  .month {
    margin-top: 24px;
  }
  .month-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 12px;
    padding-bottom: 6px;
    border-bottom: 2px solid var(--ink);
  }
  .month-head h2 {
    margin: 0;
    font-size: 1.05rem;
    font-weight: 750;
  }
  .month-head span {
    color: var(--muted);
    font-size: 0.9rem;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .row {
    position: relative;
    display: grid;
    grid-template-columns: 52px 1fr auto;
    gap: 12px;
    align-items: center;
    padding: 12px 0;
    border-bottom: 1px solid var(--rule);
    color: inherit;
    text-decoration: none;
  }
  .row:active {
    background: color-mix(in srgb, var(--petrol) 6%, transparent);
  }
  .thumb {
    width: 52px;
    height: 68px;
    border-radius: var(--radius-s);
    overflow: hidden;
    background: var(--rule);
  }
  .thumb :global(img) {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .what {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .what strong {
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pending {
    color: var(--muted);
  }
  .sub {
    color: var(--muted);
    font-size: 0.88rem;
  }
  .nums {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 2px;
  }
  .sum {
    font-weight: 650;
    font-size: 0.95rem;
  }
  .flag {
    position: absolute;
    left: 0;
    top: 8px;
    transform: translateX(-4px);
    background: var(--led);
    color: #241a00;
    font-size: 0.7rem;
    font-weight: 750;
    padding: 1px 6px;
    border-radius: 4px;
  }
  .row.error strong {
    color: var(--warn);
  }
  .actions {
    position: fixed;
    inset: auto 0 0 0;
    display: flex;
    gap: 10px;
    justify-content: center;
    padding: 12px var(--gutter) calc(12px + env(safe-area-inset-bottom));
    background: color-mix(in srgb, var(--paper) 88%, transparent);
    backdrop-filter: blur(10px);
    border-top: 1px solid var(--rule);
  }
  .actions button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 52px;
    border-radius: var(--radius-m);
    border: 0;
    font-weight: 700;
    font-size: 1.02rem;
  }
  .actions svg {
    width: 22px;
    height: 22px;
  }
  .primary {
    flex: 1;
    max-width: 420px;
    background: var(--petrol);
    color: var(--petrol-ink);
  }
  .secondary {
    padding: 0 16px;
    background: var(--surface);
    border: 1px solid var(--rule) !important;
  }
  button:disabled {
    opacity: 0.6;
  }
</style>
