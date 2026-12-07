# OCR-Benchmark (Stand 2026-12-07)

12 Vorderseiten + 2 TSE-QR-Rückseiten aus `demo/scans/`, Soll-Werte in `demo/scans/expected.json`.
Gemessen in Node (onnxruntime-node, Apple Silicon); im Browser (WASM/WebGPU) langsamer.
Neu ausführen: `pnpm bench` (OCR-Cache in `bench/cache/`, Fehlerliste: `pnpm exec tsx bench/fails.ts <config>`).

| Konfiguration          | Name | Straße | PLZ | Ort | Tel | Web | Sprit | Liter | €/l  | Summe | Datum | Zeit | **Gesamt** | ms/Bild |
|------------------------|-----:|------:|----:|----:|----:|----:|-----:|-----:|-----:|-----:|-----:|----:|-----:|-----:|
| paddle-v6tiny-enh      | 75 | 58 | 92 | 83 | 83 | 100 | 100 | 100 | 100 | 100 | 100 | 83 | **90** | 494 |
| paddle-v6tiny-raw      | 75 | 67 | 83 | 75 | 83 | 100 | 100 | 100 | 100 | 100 | 100 | 83 | **89** | 462 |
| paddle-v6tiny-unwarp   | 58 | 75 | 92 | 75 | 92 | 100 | 100 | 100 | 100 | 100 |  92 | 83 | 89 | 1213 |
| paddle-v5latin-unwarp  | 67 | 58 | 83 | 83 | 92 | 100 | 100 | 100 | 100 | 100 |  83 | 67 | 86 | 888 |
| paddle-v6medium-raw    | 50 | 67 | 83 | 67 | 75 | 100 | 100 | 100 | 100 | 100 | 100 | 92 | 86 | 5703 |
| paddle-v5latin-raw     | 75 | 50 | 75 | 75 | 83 | 100 | 100 | 100 | 100 |  92 |  83 | 67 | 83 | 765 |
| paddle-v6small-raw     | 42 | 42 | 83 | 75 | 75 | 100 | 100 | 100 | 100 | 100 |  92 | 83 | 83 | 1202 |
| tess-deu-raw           | 25 | 25 | 42 | 50 |  0 | 100 | 100 |  83 |  75 |  92 |  83 | 75 | 63 | 3104 |
| tess-deu-enh           |  8 | 42 | 50 | 58 |  0 | 100 | 100 |  75 |  50 |  67 |  75 | 75 | 58 | 3518 |

TSE-QR-Codes: 2/2 gelesen (Summe + Zeit korrekt).

## Ergebnis

- **PaddleOCR v6 tiny** ist Sieger: am genauesten und am schnellsten (~7 MB Modelle). → App nutzt v6-tiny.
- Die **Kernfelder** (Spritart, Liter, €/Liter, Summe, Datum) liegen bei 100 %, auch dank der Gegenprobe
  Liter × Preis = Summe (rekonstruiert z. B. die verblasste Summe 58,22 €).
- Schwach sind **Name/Straße/Ort**: Handschrift über dem Kopf, schief fotografierte Belege
  (ein Kopfbereich wird gar nicht erkannt). Ansätze: Stammdaten-Abgleich (PLAN.md §7), Belegkante
  zuschneiden und Geradeziehen, Nutzerkorrektur per Antippen.
- Vorsicht: Der Parser wurde an der v6-tiny-Ausgabe entwickelt → leichter Vorteil für diese Engine.
  Mit mehr Belegen erneut messen.
