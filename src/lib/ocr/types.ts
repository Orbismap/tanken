/** Achsenparalleles Rechteck in Pixeln des (orientierungskorrigierten) Bildes. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Ein zusammenhängendes Textstück, wie es die OCR-Engine liefert. */
export interface OcrSegment {
  text: string;
  box: Box;
  /** 0..1 */
  confidence: number;
}

/** Eine visuelle Zeile, bestehend aus einem oder mehreren Segmenten (links → rechts). */
export interface OcrLine {
  text: string;
  box: Box;
  confidence: number;
  segments: OcrSegment[];
}

export interface OcrResult {
  engine: string;
  width: number;
  height: number;
  lines: OcrLine[];
  ms: number;
}

export function unionBox(boxes: Box[]): Box {
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.width));
  const y1 = Math.max(...boxes.map((b) => b.y + b.height));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

export function lineFromSegments(segments: OcrSegment[]): OcrLine {
  const segs = segments.filter((s) => s.text.trim() !== '').sort((a, b) => a.box.x - b.box.x);
  return {
    text: segs.map((s) => s.text.trim()).join(' '),
    box: unionBox(segs.length ? segs.map((s) => s.box) : segments.map((s) => s.box)),
    confidence: segs.length ? segs.reduce((a, s) => a + s.confidence, 0) / segs.length : 0,
    segments: segs,
  };
}
