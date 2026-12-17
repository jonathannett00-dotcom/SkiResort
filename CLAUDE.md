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
  - `ziele.js`: Szenarien (Sterne) und Erfolge
- Browser-Teile: `kacheln.js` (Laden und Dekodieren der Kacheln, Relief), `auswahl.js` (Gebietswahl), `render.js` (2D-Canvas), `ansicht3d.js` (3D in reinem WebGL: Diorama mit Sockel, Bäumen, Pillen-Beschriftungen), `gipfel.js` (Gipfel finden und benennen, nur Anzeige), `symbole.js` (eigene Strich-Symbole für HTML und Canvas; keine Emojis in der Oberfläche), `effekte.js` (Partikel, Easing, Tageslicht, Tilt-Shift), `ton.js` (Web Audio), `main.js` (Oberfläche), `speicher.js` (localStorage).
- 2D- und 3D-Ansicht haben dieselbe Schnittstelle (`zuWelt`, `zuBild`, `treffer`, `verschiebe`, `zoome`, `zoomeWeich`, `fliegeZu`, `animiere`, `zeichne`, `effekte`, `optionen`); `main.js` arbeitet nur mit der aktiven `ansicht`.
- Spielstände haben eine Version; ältere werden in `migriere()` (`game.js`) angehoben.
- Einnahmen eines Tages werden erst am Abend gebucht (`beendeTag`), damit ein Spielstand mitten am Tag keine doppelten Einnahmen erzeugt.
- Nach jedem Bau oder Abriss während des Tages `aktualisiereNetz(state, tag)` aufrufen.

## Regeln

- Alle Texte für Spieler auf **Deutsch**.
- `npm test` muss vor jedem Commit grün sein; neue Logik bekommt Tests in `test/`.
- Keine Abhängigkeiten ohne Rückfrage.
- Datenquellen (Höhendaten, Nominatim) in der Oberfläche und im README nennen.
- Gestaltung: Farben nur aus der Palette in `style.css` (Tinte, Grau, Weiß/Glas, Gold als Akzent) plus die Pistenfarben. Neue Symbole in `symbole.js` ergänzen statt Emojis zu verwenden.
- Mobil/PWA: `public/manifest.webmanifest`, `public/sw.js` (neue Dateien in `public/js/` dort eintragen, ein Test prüft das), Symbole in `public/icons/`. Laufender Tag wird über `tagZuDaten`/`tagAusDaten` (sim.js) mitgespeichert.
- Selbst fahren: `fahren.js` (reine Physik, Tests in `test/fahren.test.js`), `fahrmodus.js` (Eingabe, Zeitmessung, Anzeige); die 3D-Ansicht liefert dazu `netzHoehe`, `baumBei` und die Verfolgerkamera (`setzeFahrer`).
