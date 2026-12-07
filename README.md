# Tanken

Offlinefähige Web-App (PWA): Tankbelege fotografieren, lokal per OCR auslesen, prüfen und speichern.
Plan und Entscheidungen: [PLAN.md](PLAN.md) · OCR-Vergleich: [bench/RESULTS.md](bench/RESULTS.md)

## Entwicklung

```bash
pnpm install
pnpm dev        # lädt vorher OCR-Modelle + Schrift nach public/ (scripts/prepare-assets.mjs)
pnpm build      # Produktions-Build inkl. Service Worker
pnpm check      # svelte-check + TypeScript
pnpm bench      # OCR-Benchmark gegen demo/scans/expected.json
```

## Aufbau

- `src/lib/ocr/worker.ts` – PaddleOCR (PP-OCRv6 tiny, ONNX Runtime Web, WebGPU/WASM) + ZXing für den TSE-QR-Code, im Web Worker
- `src/lib/extract/` – regelbasierte Feld-Extraktion für deutsche Tankbelege, Gegenprobe Liter × Preis = Summe, TSE-Parser
- `src/lib/pipeline.ts` – Foto → OCR → Extraktion → Entwurf in IndexedDB (Dexie)
- `src/lib/routes/` – Belegliste und Prüf-Screen mit Highlights (Textstelle antippen → Feld zuordnen)

Alles läuft auf dem Gerät; nach dem ersten Laden funktioniert die App ohne Netz.
