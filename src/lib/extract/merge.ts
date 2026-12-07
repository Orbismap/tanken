import type { ReceiptExtraction } from './receipt';
import type { TseData } from './tse';

/** Werte aus dem TSE-QR-Code sind maschinenlesbar und gewinnen gegen OCR. */
export function mergeTse(ext: ReceiptExtraction, tse: TseData | null): ReceiptExtraction {
  if (!tse) return ext;
  const out = { ...ext };
  if (out.total.value !== tse.total) {
    out.total = { value: tse.total, confidence: 0.99, sources: [], note: 'aus TSE-QR-Code' };
  } else {
    out.total = { ...out.total, confidence: 0.99, note: 'durch TSE-QR-Code bestätigt' };
  }
  const [d, t] = tse.startLocal.split('T');
  if (out.date.value !== d) out.date = { value: d, confidence: 0.99, sources: [], note: 'aus TSE-QR-Code' };
  else out.date = { ...out.date, confidence: 0.99 };
  if (!out.time.value) out.time = { value: t, confidence: 0.85, sources: [], note: 'aus TSE-QR-Code (Kassenzeit)' };
  return out;
}
