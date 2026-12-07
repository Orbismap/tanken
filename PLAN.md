# Tanken – Plan (Phase 1: Kassenzettel-Scanner)

Ziel: offlinefähige Web-App (PWA), mit der man Tankbelege fotografiert und die Daten
in eine lokale Datenbank übernimmt – mit Text-Highlights im Foto (à la Google Lens).
Später: Preise in der Umgebung, Diagramme, Karte.

## 1. Erkenntnisse aus `demo/scans/` (13 Fotos)

- Ketten: famila Tank, TotalEnergies, Shell, star, HEM – alle deutsche Thermobelege.
- Fotos sind 4000×3000 mit **EXIF-Rotation** (liegen „quer“). Muss vor OCR korrigiert werden.
- Teils **verblasst/zerknittert** (HEM-Beleg: Summe „58,2?“, Uhrzeit kaum lesbar).
- **Handschriftliche Notizen** auf fast jedem Beleg: z. B. „Rest 143 / NEU 739 / 50.249“
  → Restreichweite vorher, Reichweite nachher, **Kilometerstand**. Wertvoll für Verbrauch.
- Manche Belege haben einen **TSE-QR-Code** („Technische Sicherheitseinrichtung“, KassenSichV).
  Getestet mit zxing: beide vorhandenen QR-Codes ließen sich sofort lesen, z. B.
  `V0;0CF54B11107;Kassenbeleg-V1;Beleg^58.22_0.00_…^58.22:Unbar;…;2025-09-29T11:58:54.000Z;…`
  → Bruttobetrag je MwSt-Satz, bar/unbar, Start-/Endzeit (UTC, also +1/+2 h umrechnen).
  **Nicht** enthalten: Liter, Literpreis, Spritart, Tankstelle. Der QR ist daher ein Bonus zur
  Absicherung von Summe + Zeit, kein Ersatz fürs OCR. Viele Belege (v. a. reine
  Kartenterminal-Belege) haben gar keinen.
- Die Belege haben eine eingebaute Prüfsumme: **Liter × Literpreis = Betrag**
  (40,05 × 1,579 = 63,24 ✓; 35,96 × 1,619 = 58,22 ✓). Damit lassen sich einzelne
  unlesbare Ziffern rekonstruieren.

Schnelltest mit Tesseract (klassisches OCR): Kopfbereich ok, aber „Super E10“,
Literpreis, Summe (18,22 statt 58,22) und Datum gingen verloren. → Tesseract allein reicht nicht.

## 2. Erkennungs-Pipeline (Kern der App)

```
Foto ─► Vorverarbeitung ─► OCR (Wörter + Boxen) ─► Feld-Extraktion ─► Plausibilität ─► Review-UI ─► DB
             │                     │                      │
             │                     └─ QR/TSE-Decoder ─────┤
             └─ (online, optional) Vision-LLM ────────────┘
```

1. **Vorverarbeitung** (OpenCV.js im Web Worker)
   EXIF-Orientierung, Belegkanten finden + Perspektive entzerren, Graustufen,
   CLAHE/adaptiver Kontrast gegen Verblassen, Schärfen. Original bleibt gespeichert.
2. **OCR on-device: PaddleOCR (PP-OCRv5) via onnxruntime-web** (WebGPU, Fallback WASM)
   Deutlich besser als Tesseract bei Belegen, liefert Text + Polygon je Zeile/Wort
   → Grundlage für die Highlights. Modelle (~15 MB) werden vom Service Worker gecacht → offline.
3. **QR-Decoder** (zxing-wasm): TSE-Code auslesen, falls im Bild → Betrag + Zeit als „sicher“.
4. **Feld-Extraktion** (regelbasiert, deutsch): Spritart-Wörterbuch (Super E5/E10, Super Plus,
   Diesel, LPG, AdBlue …), Muster für `xx,xx Liter`, `x,xxx EUR/Liter`, Datum/Uhrzeit,
   PLZ+Ort, Tel., www. Tankstellenname = erste Zeilen + Markenliste.
5. **Plausibilität & Konfidenz**: Liter × Preis ≈ Summe, Datum nicht in der Zukunft, Preis im
   realistischen Bereich. Widersprüche → Feld gelb markieren; fehlende Ziffer aus den anderen zwei
   Werten errechnen und als Vorschlag anbieten.
6. **Entscheidung: Phase 1 läuft komplett lokal**, keine Cloud, kein Backend. Ein optionaler
   Online-Hybrid (Vision-LLM) kommt evtl. später, wenn die Offline-Variante gut getestet ist.
   Die Pipeline wird so gebaut, dass ein zusätzlicher Extraktor später andockbar ist.
7. **Review-Screen (Lens-Stil)**: Foto mit farbigen Boxen über erkannten Feldern; Tippen auf eine
   Box setzt/korrigiert ein Feld; Tippen auf ein Feld springt zur Box. Unsichere Felder hervorgehoben.

## 3. Datenmodell (IndexedDB via Dexie)

- `receipts`: id, stationId, fuelType, liters, pricePerLiter, total, currency, dateTime,
  odometerKm?, rangeBefore?, rangeAfter?, paymentMethod?, status (draft/confirmed),
  confidence je Feld, rawOcr (Text + Boxen), createdAt
- `stations`: id, name, brand, street, zip, city, phone?, website?, lat?, lng?
  (dedupliziert über Name + Adresse; Geokoordinaten später per Geocoding, wenn online)
- `images`: receiptId, original (Blob), processed (Blob), Thumbnail
- Kartennummer-Fragmente werden **nicht** gespeichert.

## 4. Tech-Stack

- Vite + TypeScript + Svelte 5 (klein, schnell auf Handys) – oder React, falls gewünscht
- PWA: vite-plugin-pwa (Workbox), installierbar, App-Shell + Modelle offline
- Kamera: `<input capture>` + optional getUserMedia-Sucher mit Kantenerkennung live
- Rechenlast in Web Workern (OpenCV, ONNX), damit die UI flüssig bleibt
- Paketmanager: pnpm
- Später: MapLibre/Leaflet (Karte), uPlot/ECharts (Diagramme), Tankerkönig-API (Live-Preise)

## 5. Meilensteine

1. **Prototyp-Benchmark** (zuerst!): Pipeline als Node-/Browser-Skript gegen alle 13 Demo-Belege,
   Soll-Werte von Hand als `demo/scans/expected.json`. Messen: Feldgenauigkeit
   Tesseract vs. PaddleOCR vs. +Vorverarbeitung vs. +LLM. Entscheidung datenbasiert.
2. App-Gerüst: PWA, Dexie, Kamera/Upload, Belegliste.
3. Erkennung im Browser (Worker) + Review-Screen mit Highlights.
4. Feinschliff der Erkennung anhand echter Nutzung (Korrekturen des Nutzers als neue Testfälle).
5. Danach: Statistiken (Preis/Liter über Zeit, Ausgaben/Monat, Verbrauch), Karte der Stationen,
   Preise in der Umgebung.

## 6. Offene Entscheidungen

- ~~Cloud-Vision-Modell?~~ → Nein, erstmal nur lokal (entschieden).
- ~~Handnotizen?~~ → Ja: Kilometerstand, Reichweite vorher/nachher als **manuelle** Felder im
  Review-Screen (keine Handschrifterkennung). Ermöglicht später Verbrauch l/100 km.
- ~~Svelte oder React?~~ → Svelte 5 + Vite + TypeScript (entschieden).

## 7. Idee: Tankstellen-Stammdaten als Abgleich

Name/Adresse sind die fehleranfälligsten Felder (Handschrift drüber, schiefer Kopf).
Die MTS-K/Tankerkönig-Stammdaten enthalten alle ~15.000 deutschen Tankstellen mit Adresse und
Koordinaten. Lokal mitgeliefert (oder einmalig geladen) könnte man das OCR-Ergebnis per
Fuzzy-Match auf eine echte Station abbilden: PLZ + Straßenfragment genügen. Bonus: Koordinaten
für die Karte und später Live-Preise derselben Station.

## Orbis-App (2026-12-08)

Tanken ist jetzt eine Orbis-App wie Wetter, Find und Bahn, im eigenen Repo Orbismap/tanken:
- Preact + @preact/signals, Orbis-Menü (`OrbisHud`) mit Logo und App-Wechsler, Orbis-Tokens (dunkel als Standard).
- Seiten: Belege, Beleg prüfen, Preise (eigene bezahlte Preise je Tankstelle, Favoriten, in der Nähe), Statistik
  (Kennzahlen, Karte der Tankstellen, Literpreis-Verlauf, Ausgaben pro Monat, Verbrauch, häufigste Tankstellen).
- Tankstellen = Belege mit gleicher PLZ + Straße. Koordinaten nur nach Zustimmung über Photon (OpenStreetMap);
  dabei gehen nur Straße, PLZ, Ort raus. Eigener Standort bleibt im Browser.
- Doppelt fotografierte Belege (gleiches Datum, Uhrzeit, Summe) zählen in Auswertungen nur einmal.
- Verbrauch von voll bis voll zwischen zwei Belegen mit Kilometerstand; Abschnitte länger als eine Tankfüllung
  (Reichweite nach dem Tanken, sonst 900 km) fallen raus, weil dann Belege fehlen.

Später: Live-Preise (Tankerkönig), Tankstellen-Stammdaten statt Adresssuche, Fluent-Emoji-Icon wie die anderen Orbis-Apps.
