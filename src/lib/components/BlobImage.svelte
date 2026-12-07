<script lang="ts">
  let { blob, alt = '', class: cls = '' }: { blob: Blob | undefined; alt?: string; class?: string } = $props();

  let url = $state<string | null>(null);
  $effect(() => {
    if (!blob) return;
    const u = URL.createObjectURL(blob);
    url = u;
    return () => URL.revokeObjectURL(u);
  });
</script>

{#if url}
  <img src={url} {alt} class={cls} draggable="false" />
{/if}
