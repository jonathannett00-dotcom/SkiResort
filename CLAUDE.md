# CLAUDE.md

SkiResort: Skigebiet-Aufbauspiel im Browser auf echtem Gelände (Höhendaten aus Terrain Tiles). Ein eigenes Spiel, keine Kopie eines bestehenden Spiels: eigene Namen, Grafik und Regeln.

## Architektur

- Reines Browser-Spiel (ES-Module in `public/js/`), `server.js` liefert nur Dateien aus.
- **Logik ist frei von DOM** und wird mit `node:test` getestet:
  - `geo.js`: Kachel-Mathematik, Terrarium-Dekodierung
  - `terrain.js`: Höhenraster in lokalen Metern (x Ost, y Süd), Neigung, Höhenlinien, Pistenanalyse
  - `game.js`: Spielzustand, Bauregeln, Kosten, Nachfrage
  - `sim.js`: Tagessimulation der Gäste (Warteschlangen, Wegewahl, Zufriedenheit, Tagesbericht)
  - `rng.js`: reproduzierbarer Zufall; der Zustand liegt im Spielstand
- Browser-Teile: `kacheln.js` (Laden und Dekodieren der Kacheln, Relief), `auswahl.js` (Gebietswahl), `render.js` (Canvas), `main.js` (Oberfläche), `speicher.js` (localStorage).
- Einnahmen eines Tages werden erst am Abend gebucht (`beendeTag`), damit ein Spielstand mitten am Tag keine doppelten Einnahmen erzeugt.
- Nach jedem Bau oder Abriss während des Tages `aktualisiereNetz(state, tag)` aufrufen.

## Regeln

- Alle Texte für Spieler auf **Deutsch**.
- `npm test` muss vor jedem Commit grün sein; neue Logik bekommt Tests in `test/`.
- Keine Abhängigkeiten ohne Rückfrage.
- Datenquellen (Höhendaten, Nominatim) in der Oberfläche und im README nennen.
