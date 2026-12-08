# Orbis Tanken

Orbis-App für Autofahrer (PWA): Tankbelege fotografieren, lokal per OCR auslesen, prüfen und auswerten – offline.
Live: **https://tanken.maltee.dev** (auf dem Handy öffnen und „Zum Home-Bildschirm“ bzw. „App installieren“).
Plan und Entscheidungen: [PLAN.md](PLAN.md) · OCR-Vergleich: [bench/RESULTS.md](bench/RESULTS.md)

## Entwicklung

```bash
pnpm install
pnpm dev        # legt vorher OCR-Modelle und den MapLibre-Worker in public/ (scripts/prepare-assets.mjs)
pnpm build      # Produktions-Build inkl. Service Worker
pnpm check      # TypeScript
pnpm bench      # OCR-Benchmark gegen demo/scans/expected.json (nur lokal vorhanden)
pnpm run deploy # bauen und mit Wrangler nach Cloudflare (tanken.maltee.dev, siehe wrangler.jsonc)
```

`pnpm run deploy` statt `pnpm deploy` (das ist ein eingebauter pnpm-Befehl). Cloudflare erlaubt höchstens 25 MiB pro
Datei; deshalb nutzt die App die WASM-Variante von ONNX Runtime (14,8 MB) statt der WebGPU-Variante (29,5 MB).
Jeder Push auf `main` deployt automatisch (`.github/workflows/deploy.yml`). Dafür braucht das Repo die Secrets
`CLOUDFLARE_API_TOKEN` (Vorlage „Edit Cloudflare Workers“) und `CLOUDFLARE_ACCOUNT_ID`.

Live-Preise kommen von Tankerkönig über `worker/` (Route `/api/live/*`, 5 Minuten Cache). Den Schlüssel einmal als
Cloudflare-Secret setzen: `pnpm exec wrangler secret put TANKERKOENIG_KEY`. Ohne Secret nutzt der Worker den
Demo-Schlüssel (keine echten Preise, die App zeigt das an). Lokal: `TANKERKOENIG_KEY=… pnpm dev`.
App-Icons: `node scripts/build-icons.mjs` erzeugt die PNGs aus dem Fluent-Emoji `scripts/assets/fuel-pump.png` (Quelle: Microsoft Fluent Emoji, MIT).

## Aufbau

- `src/app/` – App-Gerüst: Orbis-Menü, Hash-Router, Fotoaufnahme, Standort
- `src/routes/` – Belege, Beleg prüfen (Highlights im Foto, Textstelle antippen → Feld zuordnen), Preise, Statistik
- `src/components/` – Zapfsäulen-Preis, Foto-Overlay, SVG-Diagramme, Karte (MapLibre, lädt erst bei Bedarf)
- `src/lib/ocr/` – PaddleOCR (PP-OCRv6 tiny, ONNX Runtime Web) + ZXing für den TSE-QR-Code, im Web Worker
- `src/lib/extract/` – Feld-Extraktion für deutsche Tankbelege, Gegenprobe Liter × Preis = Summe, TSE-Parser
- `src/lib/` – Datenbank (Dexie), Tankstellen aus Belegen, Auswertungen, Adresssuche (Photon, nur nach Zustimmung)
- `src/ui/` – **aus [Orbismap/orbis](https://github.com/Orbismap/orbis) kopiert** (Stand 6690885): Menü (`hud/`), Logo,
  Icons, Tokens. Nicht hier umbauen, sondern in Orbis ändern und neu kopieren; einzige Ergänzung: `tanken` in `hud/projects.tsx`.
- `src/map/base-style.ts` – dunkler Kartenstil aus Orbis Wetter (OpenFreeMap)

Belege, Fotos und Auswertungen bleiben auf dem Gerät. Testbelege (`demo/`) sind nicht im Repo.
