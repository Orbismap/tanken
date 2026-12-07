<script lang="ts">
  import { onMount } from 'svelte';
  import { router } from './lib/router.svelte';
  import { onOcrStatus, warmUpOcr, type OcrStatus } from './lib/ocr/client';
  import { resumePending } from './lib/pipeline';
  import ReceiptList from './lib/routes/ReceiptList.svelte';
  import ReceiptReview from './lib/routes/ReceiptReview.svelte';

  let ocr = $state<OcrStatus>({ state: 'idle' });

  onMount(() => {
    const off = onOcrStatus((s) => (ocr = s));
    warmUpOcr();
    void resumePending();
    return off;
  });
</script>

{#if router.route.name === 'receipt'}
  {#key router.route.id}
    <ReceiptReview id={router.route.id} />
  {/key}
{:else}
  <ReceiptList {ocr} />
{/if}
