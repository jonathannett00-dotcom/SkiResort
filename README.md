# SkiResort

Baue dein eigenes Skigebiet auf **echtem Gelände**, an jedem Ort der Welt. Komplett kostenlos, ohne Paywall und ohne Anmeldung.

## So funktioniert es

1. **Gebiet wählen:** Auf der Reliefkarte einen Ort suchen, einen Vorschlag antippen (Arlberg, Zermatt, Feldberg …) oder Koordinaten eingeben. Das Quadrat (2 bis 8 km) wird dein Skigebiet.
2. **Gelände vermessen:** Die Höhen kommen aus freien Höhendaten. Daraus entstehen Höhenlinien, Hangneigung, Wald unterhalb der Baumgrenze und Felsen.
3. **Bauen:**
   - 🅿️ **Eingang** mit Parkplatz im Tal: Hier kommen die Gäste an.
   - **Lifte:** Schlepplift, 4er-Sessellift und Kabinenbahn mit eigenen Kosten, Kapazitäten, Geschwindigkeiten und Grenzen für Länge und Steigung.
   - **Pisten** zeichnest du Punkt für Punkt. Die Schwierigkeit ergibt sich aus dem echten Gefälle: blau bis 25 %, rot bis 40 %, schwarz darüber, über 80 % wird es zu steil.
   - **Hütten** an Stationen bringen Einnahmen und gute Laune.
4. **Saison spielen:** Jeder Tag läuft als Simulation. Gäste (Anfänger, Fortgeschrittene, Profis) kommen je nach Angebot, Preis, Wetter, Wochentag und Ruf, stehen an den Liften an, fahren passende Pisten und kehren ein. Am Abend gibt es einen Tagesbericht mit Einnahmen, Kosten, Zufriedenheit und Tipps.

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
