import { useEffect, useRef, useState } from 'preact/hooks';
import type { Box, OcrLine } from '../lib/ocr/types';
import { BlobImage } from './BlobImage';

export interface Mark {
  key: string;
  tone: string;
  boxes: Box[];
}

const pad = (b: Box, px: number, py = px) => ({ x: b.x - px, y: b.y - py, width: b.width + 2 * px, height: b.height + 2 * py });

/**
 * Belegfoto mit farbig hinterlegten Werten, wie mit Textmarker: ohne Rahmen, nur die erkannte Stelle.
 * Mit onLineTap sind die Textzeilen unsichtbar antippbar; die gewählte Zeile wird hell hinterlegt.
 */
export function PhotoOverlay(props: {
  blob: Blob | undefined;
  width: number;
  height: number;
  lines?: OcrLine[];
  marks?: Mark[];
  active?: string | null;
  selectedLine?: number | null;
  onLineTap?: (index: number) => void;
  /** randlos über die ganze Breite, ohne Zoom-Knopf */
  bare?: boolean;
}) {
  const { blob, width, height, lines = [], marks = [], active = null, selectedLine = null, onLineTap, bare = false } = props;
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
    <div class={bare ? 'tk-photo-frame is-bare' : 'tk-photo-frame'}>
      <div class="tk-photo-scroll" ref={scroller}>
        <div class="tk-photo-stage" ref={stage} style={{ width: `${zoom * 100}%` }}>
          <BlobImage blob={blob} alt="Foto des Belegs" />
          <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
            {marks.flatMap((m) =>
              m.boxes.map((box, j) => {
                // etwas Luft links/rechts, oben/unten knapp, damit Nachbarzeilen frei bleiben
                const b = pad(box, Math.max(4, box.height * 0.18), -box.height * 0.04);
                const line = Math.max(3, box.height * 0.1);
                const state = active === null ? '' : active === m.key ? ' is-on' : ' is-off';
                return (
                  <g key={`${m.key}-${j}`} class={`tk-mark${state}`} style={{ '--tone': `var(--tone-${m.tone})` }}>
                    <rect x={b.x} y={b.y} width={b.width} height={b.height} rx={Math.min(8, b.height / 4)} />
                    <rect class="tk-mark-line" x={b.x} y={b.y + b.height - line} width={b.width} height={line} rx={line / 2} />
                  </g>
                );
              }),
            )}
            {onLineTap &&
              lines.map((l, i) => {
                const b = pad(l.box, 6, 2);
                return (
                  <rect key={i} class={selectedLine === i ? 'tk-line is-sel' : 'tk-line'} x={b.x} y={b.y} width={b.width} height={b.height} rx={8} onClick={() => onLineTap(i)}>
                    <title>{l.text}</title>
                  </rect>
                );
              })}
          </svg>
        </div>
      </div>
      {!bare && (
      <button type="button" class="tk-zoom num" onClick={() => setZoom(zoom === 1 ? 2 : zoom === 2 ? 3 : 1)} aria-label={`Zoom ${zoom}-fach, ändern`}>
        {zoom}×
      </button>
      )}
    </div>
  );
}
