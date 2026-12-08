/**
 * Markierungen im Belegfoto: die Erkennung merkt sich nur, aus welcher Zeile ein Wert stammt. Damit sich Markierungen
 * nicht überlagern (Liter und Literpreis stehen oft in derselben Zeile), wird hier auf die Zeichen des Werts
 * eingegrenzt. Kassenbelege sind in Festbreitenschrift gedruckt, die Position im Text entspricht also der Position im Bild.
 */
import type { FieldKey, Receipt } from './db';
import type { Box, OcrLine } from './ocr/types';
import { formatDe } from './format';

const same = (a: Box, b: Box) => Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.width - b.width) < 1;

/** Schreibweisen, unter denen ein Wert auf dem Beleg stehen kann. */
export function needles(key: FieldKey, r: Partial<Receipt>): string[] {
  const v = r[key];
  if (v == null || v === '') return [];
  switch (key) {
    case 'liters':
    case 'total':
      return [formatDe(v as number, 2)];
    case 'pricePerLiter':
      return [formatDe(v as number, 3)];
    case 'date': {
      const [y, m, d] = String(v).split('-');
      return [`${d}.${m}.${y}`, `${d}.${m}.${y.slice(2)}`];
    }
    case 'time':
      return [String(v).slice(0, 5)];
    case 'fuelType':
      return [r.fuelNameRaw, String(v)].filter((s): s is string => !!s);
    case 'zip':
      return [String(v)];
    default:
      return []; // Name, Straße, Ort: ganze Zeile ist richtig
  }
}

/** Teilbox eines Segments für den Textbereich [from, to). */
function slice(box: Box, text: string, from: number, to: number): Box {
  const cw = box.width / Math.max(1, text.length);
  return { x: box.x + from * cw, y: box.y, width: (to - from) * cw, height: box.height };
}

function find(line: OcrLine, list: string[]): Box | null {
  const segs = line.segments?.length ? line.segments : [{ text: line.text, box: line.box, confidence: 1 }];
  for (const n of list) {
    const want = n.toLowerCase();
    for (const s of segs) {
      const t = s.text.toLowerCase();
      let i = t.indexOf(want);
      // OCR liest Komma und Punkt gern vertauscht
      if (i < 0) i = t.replace(/\./g, ',').indexOf(want.replace(/\./g, ','));
      if (i >= 0) return slice(s.box, s.text, i, i + want.length);
    }
  }
  return null;
}

/** Engere Boxen für ein Feld, wenn sich der Wert in der Quellzeile wiederfindet; sonst die Zeile. */
export function tightBoxes(lines: OcrLine[], boxes: Box[], list: string[]): Box[] {
  if (!list.length) return boxes;
  return boxes.map((b) => {
    const line = lines.find((l) => same(l.box, b));
    return (line && find(line, list)) || b;
  });
}
