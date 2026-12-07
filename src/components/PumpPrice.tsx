import { pumpPrice } from '../lib/format';

/** Literpreis wie an der Zapfsäule: 1,61 mit hochgestellter 9. */
export function PumpPrice({ value, size = 'm' }: { value: number | null | undefined; size?: 's' | 'm' | 'l' | 'xl' }) {
  const p = pumpPrice(value);
  if (!p) return <span class={`tk-price tk-price-${size} tk-price-empty`} aria-label="Literpreis fehlt">–,––</span>;
  return (
    <span class={`tk-price tk-price-${size}`} aria-label={`${p.main}${p.tenth} Euro pro Liter`}>
      <span class="num">{p.main}</span>
      <sup class="num">{p.tenth}</sup>
    </span>
  );
}
