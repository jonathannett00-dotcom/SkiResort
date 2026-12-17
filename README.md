# SkiResort

Baue dein eigenes Skigebiet auf **echtem Gelände**, an jedem Ort der Welt. Komplett kostenlos, ohne Paywall und ohne Anmeldung.

## So funktioniert es

1. **Spielmodus wählen:**
   - **Karriere:** klein anfangen, mit mehr Gästen steigen die Stufen und neue Anlagen werden freigeschaltet.
   - **Sandkasten:** unbegrenztes Geld, alles frei.
   - **Szenarien:** Aufgaben an echten Bergen mit Zeitlimit und bis zu drei Sternen.
2. **Gebiet wählen:** Frei über die Weltkarte scrollen und zoomen, einen Ort suchen oder einen Vorschlag antippen. Das Quadrat (2 bis 30 km) wird dein Skigebiet; große Gebiete bekommen ein feineres Höhenraster.
3. **Bauen:**
   - 🅿️ **Eingang** im Tal, dazu **Parkhaus** für mehr Gäste.
   - **Lifte:** Schlepplift, Sessellift, Kabinenbahn, jeweils aufrüstbar.
   - **Pisten** Punkt für Punkt. Die Schwierigkeit folgt dem echten Gefälle: blau bis 25 %, rot bis 40 %, schwarz darüber.
   - **Gebäude:** Hütte, Skiverleih, Skischule.
4. **Saison spielen:** Gäste mit drei Könnensstufen stehen an, fahren passende Pisten, kehren ein und fahren abends über den kürzesten Weg zum Parkplatz. Tagesbericht mit Einnahmen, Kosten, Zufriedenheit und Tipps.
5. **Wirtschaft:** Ticketpreis, Betriebskosten, Kredit mit Zinsen, Ertrag während der Abwesenheit.
6. **Ziele:** Erfolge, Stufen, Szenario-Sterne.

**Licht:** Echte Sonnenschatten (Schattenkarte) von Bäumen, Felsen, Anlagen und Hängen, bläuliche Schattenseiten; im Menü abschaltbar.

**Ansicht:** Ein Regler wechselt stufenlos zwischen flacher Karte von oben (mit Höhenlinien und Höhenangaben) und 3D-Diorama mit freier Kamera, Iso-Ansicht und Tilt-Shift. Pisten werden mit Finger oder Maus freihändig gezogen.

**Spielgefühl:** Tag-Nacht-Licht, Schneefall und Sturm, Kamera mit Easing, Aufploppen neuer Anlagen, Staubwolken, Konfetti, fliegende Geldbeträge, umlaufende Kabinen, Töne (Web Audio), Tooltips, Tutorial, Bottom Sheet auf dem Handy.

Spielstände liegen im Browser (`localStorage`).

## Starten

```bash
npm start          # http://localhost:3000
npm test           # Unit-Tests (node:test)
```

Node 20 oder neuer, keine Abhängigkeiten.

## Datenquellen

- Höhendaten: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) auf AWS Open Data (Mapzen, Terrarium-Format), u. a. aus SRTM, EU-DEM, NED, GMTED, ETOPO1. Kein Schlüssel nötig.
- Ortssuche: [Nominatim](https://nominatim.org/) © OpenStreetMap-Mitwirkende.

## Auf iPad und Handy

Online-Version öffnen und in Safari über „Teilen“ → „Zum Home-Bildschirm“ hinzufügen. Dann startet SkiResort wie eine App, im Vollbild und auch ohne Netz (bereits geladene Gebiete).

**Speichern:** Das Spiel speichert automatisch alle 20 Sekunden, beim Wechseln der App und beim Schließen, samt laufendem Skitag. Im Menü lässt sich ein Spielstand als Datei exportieren und auf der Startseite wieder laden, etwa für ein anderes Gerät.

**Bedienung:** Ein Finger verschiebt, zwei Finger zoomen und drehen, doppelt tippen zoomt heran. Lifte von der Tal- zur Bergstation ziehen, Pisten hangabwärts zeichnen (die Linie färbt sich live nach dem Gefälle). Rückgängig über den Pfeil in der Steuerleiste oder Strg+Z.

## Selbst fahren

Jede Piste lässt sich selbst hinunterfahren: Piste antippen und „Selbst fahren“ wählen oder den Skifahrer-Knopf in der Werkzeugleiste. Die Physik rechnet mit Hangabtrieb, Schneereibung, Luftwiderstand (aufrecht oder in der Hocke), Kantengriff beim Carven, Rutschen und Pflugbremse, Tiefschnee neben der Piste, Sprüngen über Kuppen sowie Stürzen bei harten Landungen und an Bäumen. Die Zeit wird gemessen, jede Piste merkt sich ihre Bestzeit.

- Tastatur: ← → oder A D lenken, ↑ W Hocke, ↓ S bremsen, Leertaste Sprung, R neu starten, Esc beenden.
- Touch: linke oder rechte Bildschirmhälfte halten zum Lenken, beide Seiten bremsen, nach oben wischen springt; wer loslässt, geht in die Hocke. Im Menü lässt sich auf einen Daumen-Joystick umstellen.

Um den Fahrer herum wird das Gelände fein aufgelöst (4-m-Raster mit Buckeln im freien Gelände, präparierte Pisten). Wälder aus Fichten und Tannen mit Stamm, junge Bäume am Waldrand, einzelne Bäume über der Baumgrenze und Felsbrocken; an Bäumen und Felsen kann man stürzen.
