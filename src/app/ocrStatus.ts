import { signal } from '@preact/signals';
import { onOcrStatus, warmUpOcr, type OcrStatus } from '../lib/ocr/client';

export const ocr = signal<OcrStatus>({ state: 'idle' });
onOcrStatus((s) => (ocr.value = s));
warmUpOcr();

export const ocrLabel = (s: OcrStatus) =>
  s.state === 'ready' ? `Texterkennung bereit, auch offline${Number(s.backend) > 1 ? ` (${s.backend} Kerne)` : ''}` : s.state === 'loading' ? 'Texterkennung wird geladen …' : s.state === 'error' ? 'Texterkennung konnte nicht geladen werden' : '';
