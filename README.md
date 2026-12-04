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
