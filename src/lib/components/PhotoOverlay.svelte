<script lang="ts">
  import type { Box, OcrLine } from '../ocr/types';
  import BlobImage from './BlobImage.svelte';

  export interface Mark {
    key: string;
    tone: string;
    boxes: Box[];
  }

  let {
    blob,
    width,
    height,
    lines = [],
    marks = [],
    active = null,
    selectedLine = null,
    onLineTap,
  }: {
    blob: Blob | undefined;
    width: number;
    height: number;
    lines?: OcrLine[];
    marks?: Mark[];
    active?: string | null;
    selectedLine?: number | null;
    onLineTap?: (index: number) => void;
  } = $props();

  let zoom = $state(1);
  let scroller: HTMLDivElement;

  const pad = (b: Box, p = 10) => ({ x: b.x - p, y: b.y - p, width: b.width + 2 * p, height: b.height + 2 * p });

  /** Aktives Feld in den sichtbaren Bereich scrollen. */
  $effect(() => {
    if (!active || !scroller) return;
    const m = marks.find((x) => x.key === active);
    const b = m?.boxes[0];
    if (!b) return;
    const img = scroller.querySelector('.stage') as HTMLElement;
    const s = img.clientWidth / width;
    scroller.scrollTo({
      top: b.y * s - scroller.clientHeight / 2 + (b.height * s) / 2,
      left: b.x * s - scroller.clientWidth / 2 + (b.width * s) / 2,
      behavior: 'smooth',
    });
  });
</script>

<div class="frame">
  <div class="scroller" bind:this={scroller}>
    <div class="stage" style:width="{zoom * 100}%">
      <BlobImage {blob} alt="Foto des Belegs" />
      <svg viewBox="0 0 {width} {height}" preserveAspectRatio="none" class:dim={active !== null}>
        {#each lines as l, i (i)}
          {@const b = pad(l.box, 6)}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <rect
            class="line"
            class:sel={selectedLine === i}
            x={b.x}
            y={b.y}
            width={b.width}
            height={b.height}
            rx="10"
            onclick={() => onLineTap?.(i)}
          ><title>{l.text}</title></rect>
        {/each}
        {#each marks as m (m.key)}
          {#each m.boxes as box, j (j)}
            {@const b = pad(box)}
            <rect
              class="mark"
              class:on={active === m.key}
              class:off={active !== null && active !== m.key}
              style:--tone="var(--tone-{m.tone})"
              x={b.x}
              y={b.y}
              width={b.width}
              height={b.height}
              rx="12"
            />
          {/each}
        {/each}
      </svg>
    </div>
  </div>
  <div class="tools">
    <button onclick={() => (zoom = zoom === 1 ? 2 : zoom === 2 ? 3 : 1)} aria-label="Zoom ändern">{zoom}×</button>
  </div>
</div>

<style>
  .frame {
    position: relative;
    height: 100%;
    background: #0e1214;
    border-radius: var(--radius-m);
    overflow: hidden;
  }
  .scroller {
    height: 100%;
    overflow: auto;
    overscroll-behavior: contain;
  }
  .stage {
    position: relative;
    min-width: 100%;
  }
  .stage :global(img) {
    display: block;
    width: 100%;
    height: auto;
    user-select: none;
  }
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .line {
    fill: rgb(255 255 255 / 0);
    stroke: rgb(255 255 255 / 0.85);
    stroke-width: 1.5px;
    vector-effect: non-scaling-stroke;
    cursor: pointer;
    filter: drop-shadow(0 0 1.5px rgb(0 0 0 / 0.6));
    transition: fill 0.15s;
  }
  .line:hover,
  .line.sel {
    fill: rgb(255 255 255 / 0.28);
  }
  .mark {
    fill: color-mix(in srgb, var(--tone) 22%, transparent);
    stroke: var(--tone);
    stroke-width: 3px;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
    transition: opacity 0.2s, stroke-width 0.2s;
  }
  .mark.on {
    stroke-width: 5px;
    fill: color-mix(in srgb, var(--tone) 32%, transparent);
  }
  .mark.off {
    opacity: 0.25;
  }
  .tools {
    position: absolute;
    right: 8px;
    bottom: 8px;
  }
  .tools button {
    min-width: 44px;
    min-height: 44px;
    border-radius: 22px;
    border: 0;
    background: rgb(0 0 0 / 0.6);
    color: #fff;
    font-weight: 700;
  }
</style>
