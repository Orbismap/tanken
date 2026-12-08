/**
 * Kleine SVG-Diagramme ohne Bibliothek: Zeitverlauf (Linie + Punkte), Balken, Sparkline.
 * Dünne Marken, eine Achse, zurückhaltendes Raster, Tooltip beim Zeigen (siehe dataviz-Regeln).
 */
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** „Schöne“ Achsenwerte zwischen lo und hi. */
export function niceTicks(lo: number, hi: number, count = 4): number[] {
  if (lo === hi) {
    lo -= 1;
    hi += 1;
  }
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.floor(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Math.round(v / step) * step);
  if (out[0]! > lo) out.unshift(out[0]! - step);
  if (out[out.length - 1]! < hi) out.push(out[out.length - 1]! + step);
  return out;
}

const monthFmt = new Intl.DateTimeFormat('de-DE', { month: 'short' });
const monthYearFmt = new Intl.DateTimeFormat('de-DE', { month: 'short', year: '2-digit' });

/** Monatsanfänge zwischen a und b, ausgedünnt auf höchstens `max` Stück. */
function monthTicks(a: number, b: number, max: number): number[] {
  const out: number[] = [];
  const d = new Date(a);
  for (let m = new Date(d.getFullYear(), d.getMonth() + 1, 1); m.getTime() <= b; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) out.push(m.getTime());
  const every = Math.max(1, Math.ceil(out.length / max));
  return out.filter((_, i) => i % every === 0);
}

const M = { top: 12, right: 14, bottom: 26, left: 44 };

interface Tip {
  x: number;
  y: number;
  content: ComponentChildren;
}

/** Über dem Punkt, aber nie über den Rand des Diagramms: sonst wird die Seite breiter und am Handy rutscht die Leiste unten weg. */
function Tooltip({ tip, width }: { tip: Tip | null; width: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !tip) return;
    el.style.left = `${Math.max(0, Math.min(tip.x - el.offsetWidth / 2, width - el.offsetWidth))}px`;
  });
  if (!tip) return null;
  return (
    <div ref={ref} class="tk-tip" style={{ top: `${tip.y}px` }} role="status">
      {tip.content}
    </div>
  );
}

export interface TimePoint {
  t: number;
  y: number;
}

/** Verlauf über die Zeit: Linie mit Punkten, Fadenkreuz und Tooltip am nächsten Punkt. */
export function TimeChart<P extends TimePoint>({ points, color, height = 220, yFormat, tip, label, from, to }: { points: P[]; color: string; height?: number; yFormat: (v: number) => string; tip: (p: P) => ComponentChildren; label: string; from?: number; to?: number }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const w = Math.max(width - M.left - M.right, 10);
  const h = height - M.top - M.bottom;
  const ts = points.map((p) => p.t);
  const t0 = from ?? Math.min(...ts);
  const t1 = Math.max(to ?? Math.max(...ts), t0 + 86400000);
  const ys = points.map((p) => p.y);
  const ticks = niceTicks(Math.min(...ys), Math.max(...ys));
  const y0 = ticks[0]!;
  const y1 = ticks[ticks.length - 1]!;
  const x = (t: number) => M.left + ((t - t0) / (t1 - t0)) * w;
  const y = (v: number) => M.top + h - ((v - y0) / (y1 - y0)) * h;
  const xt = monthTicks(t0, t1, Math.max(2, Math.floor(w / 70)));
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.y).toFixed(1)}`).join('');
  const hp = hover !== null ? points[hover] : undefined;

  function onMove(e: PointerEvent) {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const px = e.clientX - r.left;
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(x(p.t) - px) < Math.abs(x(points[best]!.t) - px)) best = i;
    });
    setHover(best);
  }

  return (
    <div class="tk-chart" ref={ref}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={label} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
          {ticks.map((v) => (
            <g key={v}>
              <line class="tk-grid" x1={M.left} x2={M.left + w} y1={y(v)} y2={y(v)} />
              <text class="tk-axis num" x={M.left - 6} y={y(v)} text-anchor="end" dominant-baseline="middle">
                {yFormat(v)}
              </text>
            </g>
          ))}
          {xt.map((t) => (
            <text key={t} class="tk-axis" x={x(t)} y={height - 8} text-anchor="middle">
              {new Date(t).getMonth() === 0 ? monthYearFmt.format(t) : monthFmt.format(t)}
            </text>
          ))}
          {hp && <line class="tk-cross" x1={x(hp.t)} x2={x(hp.t)} y1={M.top} y2={M.top + h} />}
          {points.length > 1 && <path d={path} fill="none" stroke={color} stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />}
          {points.map((p, i) => (
            <circle key={i} class="tk-dotmark" cx={x(p.t)} cy={y(p.y)} r={i === hover ? 6 : 4} fill={color} />
          ))}
        </svg>
      )}
      <Tooltip tip={hp ? { x: x(hp.t), y: y(hp.y), content: tip(hp) } : null} width={width} />
    </div>
  );
}

export interface BarDatum {
  key: string;
  label: string;
  value: number;
}

/** Balken je Kategorie (z. B. Monat); Tooltip pro Balken, Trefferfläche über die ganze Spalte. */
export function BarChart<D extends BarDatum>({ data, color, height = 200, yFormat, tip, label }: { data: D[]; color: string; height?: number; yFormat: (v: number) => string; tip: (d: D) => ComponentChildren; label: string }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const w = Math.max(width - M.left - M.right, 10);
  const h = height - M.top - M.bottom;
  const ticks = niceTicks(0, Math.max(...data.map((d) => d.value), 1));
  const top = ticks[ticks.length - 1]!;
  const band = w / Math.max(data.length, 1);
  const bw = Math.max(Math.min(band - 2, 28), 2);
  const y = (v: number) => M.top + h - (v / top) * h;
  const every = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(w / 46))));
  const hd = hover !== null ? data[hover] : undefined;

  return (
    <div class="tk-chart" ref={ref}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={label} onPointerLeave={() => setHover(null)}>
          {ticks.map((v) => (
            <g key={v}>
              <line class="tk-grid" x1={M.left} x2={M.left + w} y1={y(v)} y2={y(v)} />
              <text class="tk-axis num" x={M.left - 6} y={y(v)} text-anchor="end" dominant-baseline="middle">
                {yFormat(v)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = M.left + band * i + band / 2;
            const top = y(d.value);
            const bh = M.top + h - top;
            const r = Math.min(4, bw / 2, bh);
            const x0 = cx - bw / 2;
            const bar = bh > 0 ? `M${x0},${M.top + h}V${top + r}q0,-${r} ${r},-${r}h${bw - 2 * r}q${r},0 ${r},${r}V${M.top + h}z` : '';
            return (
              <g key={d.key} onPointerEnter={() => setHover(i)}>
                <rect x={M.left + band * i} y={M.top} width={band} height={h} fill="transparent" />
                {bar && <path d={bar} fill={color} opacity={hover === null || hover === i ? 1 : 0.55} />}
                {i % every === 0 && (
                  <text class="tk-axis" x={cx} y={height - 8} text-anchor="middle">
                    {d.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      <Tooltip tip={hd ? { x: M.left + band * hover! + band / 2, y: y(hd.value), content: tip(hd) } : null} width={width} />
    </div>
  );
}

/** Mini-Verlauf ohne Achsen, z. B. Preise an einer Tankstelle. */
export function Sparkline({ values, color, width = 96, height = 28, label }: { values: number[]; color: string; width?: number; height?: number; label: string }) {
  if (values.length < 2) return null;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const x = (i: number) => 3 + (i / (values.length - 1)) * (width - 6);
  const y = (v: number) => 3 + (1 - (v - lo) / span) * (height - 6);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const last = values.length - 1;
  return (
    <svg class="tk-spark" width={width} height={height} role="img" aria-label={label}>
      <path d={d} fill="none" stroke={color} stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
      <circle cx={x(last)} cy={y(values[last]!)} r="3" fill={color} />
    </svg>
  );
}
