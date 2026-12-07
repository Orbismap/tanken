# Orbis Tanken

- Orbis-App wie Wetter/Find/Bahn, eigenes Repo. Menü, Logo, Icons und Tokens kommen aus Orbismap/orbis (`src/ui/`):
  nur diese Bausteine verwenden, nichts nachbauen. Das Menü ist auf Desktop und Handy da.
- Design nach Orbis DESIGN.md: Systemschrift, tabellarische Ziffern, dunkel als Standard. Blau (`--limb`) = Ort/Auswahl,
  Bernstein (`--now`) = nur Zeit, Violett nur für eigene Schlüssel; alle anderen Farben gehören den Daten
  (`--data-amount`, `--data-fuel`). Keine Großbuchstaben-Labels, keine Verläufe. Klassen mit Präfix `tk-`.
- Texterkennung nur auf dem Gerät, keine Cloud-OCR. Testbelege (`demo/`) und abgeleitete Daten nie committen.
- Paketmanager pnpm.
