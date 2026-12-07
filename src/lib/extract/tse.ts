/**
 * Parser für den TSE-QR-Code (KassenSichV / DSFinV-K, "V0"-Format).
 * Aufbau: V0;Kassen-Seriennr;Kassenbeleg-V1;Beleg^b1_b2_b3_b4_b5^betrag:zahlart;
 *         Transaktionsnr;Signaturzähler;Start;Ende;Algorithmus;Zeitformat;Signatur;PublicKey
 * b1..b5 = Bruttobeträge je MwSt-Satz (19 %, 7 %, 10,7 %, 5,5 %, 0 %).
 */
export interface TseData {
  cashRegisterId: string;
  /** Summe aller Bruttobeträge */
  total: number;
  grossByVat: number[];
  payments: { amount: number; type: string }[];
  transactionNo: string;
  /** ISO-Zeit in UTC */
  startUtc: string;
  endUtc: string;
  /** Lokale Zeit (Europe/Berlin) als "YYYY-MM-DDTHH:MM:SS" */
  startLocal: string;
}

export function parseTseQr(raw: string): TseData | null {
  const parts = raw.trim().split(';');
  if (parts.length < 9 || parts[0] !== 'V0') return null;
  const [, cashRegisterId, processType, processData, transactionNo, , start, end] = parts;
  if (!processType.startsWith('Kassenbeleg')) return null;

  // "Beleg^58.22_0.00_0.00_0.00_0.00^58.22:Unbar"
  const [, grossPart = '', payPart = ''] = processData.split('^');
  const grossByVat = grossPart.split('_').map(Number).filter((n) => !Number.isNaN(n));
  if (!grossByVat.length) return null;
  const total = Math.round(grossByVat.reduce((a, b) => a + b, 0) * 100) / 100;
  const payments = payPart
    .split('_')
    .filter(Boolean)
    .map((p) => {
      const [amount, type = ''] = p.split(':');
      return { amount: Number(amount), type };
    });

  return {
    cashRegisterId,
    total,
    grossByVat,
    payments,
    transactionNo,
    startUtc: start,
    endUtc: end,
    startLocal: toBerlinLocal(start),
  };
}

function toBerlinLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const f = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  return f.format(d).replace(' ', 'T');
}
