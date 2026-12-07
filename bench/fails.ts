import { readFileSync } from 'node:fs';
const id = process.argv[2];
const r = JSON.parse(readFileSync(`bench/results/${id}.json`, 'utf8'));
const exp = JSON.parse(readFileSync('demo/scans/expected.json', 'utf8')).receipts;
for (const [f, v] of Object.entries<any>(r)) {
  if (v.kind === 'qr-only') { if (!v.ok) console.log(f, 'QR FAIL', v.qr); continue; }
  const bad = Object.entries(v.score).filter(([, ok]) => !ok).map(([k]) => k);
  if (!bad.length) continue;
  const e = exp[f];
  const want: any = { ...e.station, fuelType: e.fuelType, liters: e.liters, pricePerLiter: e.pricePerLiter, total: e.total, date: e.dateTime.split('T')[0], time: e.dateTime.split('T')[1] };
  const gotKey: any = { name: 'stationName' };
  console.log(f, bad.map((k) => `${k}: "${v.got[gotKey[k] ?? k]}" ≠ "${want[k]}"`).join(' | '));
}
