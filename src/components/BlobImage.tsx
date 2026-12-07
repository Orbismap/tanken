import { useEffect, useState } from 'preact/hooks';

export function BlobImage({ blob, alt = '', class: cls }: { blob: Blob | undefined; alt?: string; class?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) return;
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url ? <img src={url} alt={alt} class={cls} draggable={false} /> : null;
}
