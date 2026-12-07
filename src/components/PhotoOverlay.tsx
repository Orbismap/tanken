import { useEffect, useRef, useState } from 'preact/hooks';
import type { Box, OcrLine } from '../lib/ocr/types';
import { BlobImage } from './BlobImage';

export interface Mark {
  key: string;
  tone: string;
  boxes: Box[];
}

const pad = (b: Box, p = 10) => ({ x: b.x - p, y: b.y - p, width: b.width + 2 * p, height: b.height + 2 * p });

/** Belegfoto mit antippbaren Textzeilen und farbigen Markierungen der erkannten Felder (wie Google Lens). */
export function PhotoOverlay(props: {
  blob: Blob | undefined;
  width: number;
  height: number;
  lines?: OcrLine[];
  marks?: Mark[];
  active?: string | null;
  selectedLine?: number | null;
  onLineTap?: (index: number) => void;
}) {
  const { blob, width, height, lines = [], marks = [], active = null, selectedLine = null, onLineTap } = props;
  const [zoom, setZoom] = useState(1);
  const scroller = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);

  // aktives Feld in den sichtbaren Bereich holen
  useEffect(() => {
    const el = scroller.current;
    const b = marks.find((x) => x.key === active)?.boxes[0];
    if (!el || !stage.current || !b) return;
    const s = stage.current.clientWidth / width;
    el.scrollTo({ top: b.y * s - el.clientHeight / 2 + (b.height * s) / 2, left: b.x * s - el.clientWidth / 2 + (b.width * s) / 2, behavior: 'smooth' });
  }, [active, zoom]);

  return (
    <div class="tk-photo-frame">
      <div class="tk-photo-scroll" ref={scroller}>
        <div class="tk-photo-stage" ref={stage} style={{ width: `${zoom * 100}%` }}>
          <BlobImage blob={blob} alt="Foto des Belegs" />
          <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
            {lines.map((l, i) => {
              const b = pad(l.box, 6);
              return (
                <rect key={i} class={selectedLine === i ? 'tk-line is-sel' : 'tk-line'} x={b.x} y={b.y} width={b.width} height={b.height} rx={10} onClick={() => onLineTap?.(i)}>
                  <title>{l.text}</title>
                </rect>
              );
            })}
            {marks.flatMap((m) =>
              m.boxes.map((box, j) => {
                const b = pad(box);
                const state = active === null ? '' : active === m.key ? ' is-on' : ' is-off';
                return <rect key={`${m.key}-${j}`} class={`tk-mark${state}`} style={{ '--tone': `var(--tone-${m.tone})` }} x={b.x} y={b.y} width={b.width} height={b.height} rx={12} />;
              }),
            )}
          </svg>
        </div>
      </div>
      <button type="button" class="tk-zoom num" onClick={() => setZoom(zoom === 1 ? 2 : zoom === 2 ? 3 : 1)} aria-label={`Zoom ${zoom}-fach, ändern`}>
        {zoom}×
      </button>
    </div>
  );
}
