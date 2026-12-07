<script lang="ts">
  import { pumpPrice } from '../format';

  let { value, size = 'm' }: { value: number | null; size?: 's' | 'm' | 'l' } = $props();
  const p = $derived(pumpPrice(value));
</script>

{#if p}
  <span class="price {size}" aria-label="{p.main}{p.tenth} Euro pro Liter">
    <span class="main num">{p.main}</span><sup class="tenth num">{p.tenth}</sup>
  </span>
{:else}
  <span class="price {size} empty" aria-label="Literpreis fehlt">–,––</span>
{/if}

<style>
  .price {
    display: inline-flex;
    align-items: flex-start;
    font-stretch: 75%;
    font-weight: 800;
    letter-spacing: -0.01em;
    line-height: 1;
    white-space: nowrap;
  }
  .tenth {
    font-size: 0.58em;
    margin-left: 0.04em;
    margin-top: 0.02em;
    vertical-align: 0;
  }
  .s {
    font-size: 1.25rem;
  }
  .m {
    font-size: 1.75rem;
  }
  .l {
    font-size: 3.25rem;
  }
  .empty {
    color: var(--muted);
    font-weight: 600;
  }
</style>
