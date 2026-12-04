import test from 'node:test';
import assert from 'node:assert/strict';

import {
  lonLatZuKachel, kachelZuLonLat, terrariumHoehe, passenderZoom, meterProPixel, kachelnFuer, gebietsGrenzen,
} from '../public/js/geo.js';
import { gelaendeAusHoehen, hoeheBei, analysierePiste, hoehenlinien, neigungBei } from '../public/js/terrain.js';
import {
  neuesSpiel, setzeEingang, baueLift, bauePiste, baueHuette, reisseAb, liftVorschau, erwarteteGaeste,
  tagesKosten, serialisiere, deserialisiere, STARTGELD, datumText,
} from '../public/js/game.js';
import { starteTag, simuliereRest, beendeTag, schritt, aktualisiereNetz, gastPosition, uhrzeit } from '../public/js/sim.js';
import { erzeugeRng } from '../public/js/rng.js';

// Ein gleichmäßiger Hang: Norden (y = 0) oben auf 2000 m, nach Süden fällt er mit gefaelle %.
function hang(gefaelle = 30, n = 65, groesse = 2000) {
  const hoehen = new Float32Array(n * n);
  const zelle = groesse / (n - 1);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) hoehen[j * n + i] = 2000 - (j * zelle * gefaelle) / 100;
  return gelaendeAusHoehen({ groesse, n, hoehen });
}

test('Kachel-Umrechnung hin und zurück', () => {
  const k = lonLatZuKachel(10.26, 47.13, 13);
  const p = kachelZuLonLat(k.x, k.y, 13);
  assert.ok(Math.abs(p.lon - 10.26) < 1e-9);
  assert.ok(Math.abs(p.lat - 47.13) < 1e-9);
});

test('Terrarium-Höhen dekodieren', () => {
  assert.equal(terrariumHoehe(128, 0, 0), 0);
  assert.equal(terrariumHoehe(135, 208, 0), 2000);
});

test('Zoom passt zur gewünschten Auflösung', () => {
  const z = passenderZoom(16, 47);
  assert.ok(meterProPixel(z, 47) <= 16);
  assert.ok(meterProPixel(z - 1, 47) > 16);
  const g = gebietsGrenzen({ lon: 10, lat: 47 }, 4000);
  assert.ok(kachelnFuer(g, z).length >= 1 && kachelnFuer(g, z).length <= 9);
});

test('Gelände: Höhe und Neigung', () => {
  const gel = hang(30);
  assert.ok(Math.abs(hoeheBei(gel, 500, 0) - 2000) < 1e-3);
  assert.ok(Math.abs(hoeheBei(gel, 500, 1000) - 1700) < 1e-3);
  assert.ok(Math.abs(neigungBei(gel, 1000, 1000) - 30) < 0.5);
  const linien = hoehenlinien(gel, 100);
  assert.ok(linien.filter((l) => l.strecken.length > 0).length >= 5);
});

test('Pisten-Schwierigkeit folgt dem Gefälle', () => {
  const runter = [{ x: 1000, y: 100 }, { x: 1000, y: 1500 }];
  assert.equal(analysierePiste(hang(15), runter).schwierigkeit, 'blau');
  assert.equal(analysierePiste(hang(32), runter).schwierigkeit, 'rot');
  assert.equal(analysierePiste(hang(55), runter).schwierigkeit, 'schwarz');
  assert.match(analysierePiste(hang(100), runter).fehler, /steil/);
  assert.match(analysierePiste(hang(30), [...runter].reverse()).fehler, /bergab/);
  assert.match(analysierePiste(hang(30), [{ x: 0, y: 0 }, { x: 0, y: 50 }]).fehler, /kurz/);
});

function aufgebautesGebiet() {
  const gel = hang(20);
  const s = neuesSpiel({ name: 'Test', mitte: { lon: 0, lat: 0 }, groesse: 2000, n: 65, seed: 42 });
  assert.ok(setzeEingang(s, gel, { x: 1000, y: 1800 }).ok);
  const lift = baueLift(s, gel, 'sessellift', { x: 1000, y: 1800 }, { x: 1000, y: 300 });
  assert.ok(lift.ok, lift.fehler);
  const piste = bauePiste(s, gel, [{ x: 1010, y: 310 }, { x: 1300, y: 1000 }, { x: 1010, y: 1790 }]);
  assert.ok(piste.ok, piste.fehler);
  return { gel, s, lift: lift.lift, piste: piste.piste };
}

test('Bauen: Lift und Piste verbinden sich an Knoten, Geld wird abgezogen', () => {
  const { s, lift, piste } = aufgebautesGebiet();
  assert.equal(piste.von, lift.nach);
  assert.equal(piste.nach, lift.von);
  assert.equal(lift.von, s.eingang);
  assert.equal(piste.schwierigkeit, 'blau');
  assert.equal(s.geld, STARTGELD - lift.wert - piste.wert);
  assert.equal(s.knoten.length, 2);
});

test('Lift: Richtung wird automatisch bergauf gelegt, Grenzen werden geprüft', () => {
  const gel = hang(20);
  const s = neuesSpiel({ mitte: { lon: 0, lat: 0 }, groesse: 2000, n: 65 });
  const v = liftVorschau(s, gel, 'schlepplift', { x: 500, y: 300 }, { x: 500, y: 1200 });
  assert.equal(v.fehler, null);
  assert.ok(v.tal.y > v.berg.y);
  assert.match(liftVorschau(s, gel, 'schlepplift', { x: 100, y: 100 }, { x: 100, y: 1900 }).fehler, /höchstens/);
  s.geld = 10;
  assert.match(liftVorschau(s, gel, 'gondel', { x: 500, y: 300 }, { x: 500, y: 1200 }).fehler, /Geld/);
});

test('Hütte nur an Knoten, Abriss erstattet anteilig und räumt auf', () => {
  const { s, lift } = aufgebautesGebiet();
  assert.equal(baueHuette(s, { x: 50, y: 50 }).ok, false);
  assert.ok(baueHuette(s, { x: 1000, y: 320 }).ok);
  const vorher = s.geld;
  const r = reisseAb(s, 'lift', lift.id);
  assert.ok(r.ok);
  assert.equal(s.geld, vorher + Math.round(lift.wert * 0.3));
  assert.equal(s.lifte.length, 0);
  assert.equal(s.knoten.length, 2); // Pistenenden und Hütte bleiben
});

test('Simulation: Gäste kommen, fahren und zahlen; Bericht wird geschrieben', () => {
  const { s } = aufgebautesGebiet();
  baueHuette(s, { x: 1000, y: 300 });
  assert.ok(erwarteteGaeste(s) > 0);
  const geldVorher = s.geld;
  const tag = starteTag(s);
  simuliereRest(s, tag);
  const { bericht } = beendeTag(s, tag);
  assert.ok(bericht.gaeste > 50, `nur ${bericht.gaeste} Gäste`);
  assert.ok(bericht.fahrten > bericht.gaeste, 'Gäste sollten mehrmals fahren');
  assert.ok(bericht.einnahmenHuetten > 0);
  assert.equal(s.geld, geldVorher + bericht.einnahmen - tagesKosten(s).summe);
  assert.equal(s.tag, 2);
  assert.ok(bericht.zufriedenheit > 0.3);
});

test('Simulation ist mit gleichem Startwert reproduzierbar', () => {
  const a = aufgebautesGebiet().s;
  const b = aufgebautesGebiet().s;
  const ta = starteTag(a);
  const tb = starteTag(b);
  simuliereRest(a, ta);
  simuliereRest(b, tb);
  assert.deepEqual(beendeTag(a, ta).bericht, beendeTag(b, tb).bericht);
});

test('Sackgasse: Lift ohne Abfahrt wird gemeldet', () => {
  const gel = hang(20);
  const s = neuesSpiel({ mitte: { lon: 0, lat: 0 }, groesse: 2000, n: 65, seed: 7 });
  setzeEingang(s, gel, { x: 1000, y: 1800 });
  baueLift(s, gel, 'schlepplift', { x: 1000, y: 1800 }, { x: 1000, y: 900 });
  bauePiste(s, gel, [{ x: 300, y: 300 }, { x: 300, y: 1200 }]); // nicht verbunden
  const tag = starteTag(s);
  simuliereRest(s, tag);
  const { bericht } = beendeTag(s, tag);
  assert.ok(bericht.hinweise.some((h) => h.includes('steckten fest')));
});

test('Bauen während des Tages: Netz wird aktualisiert, Positionen bleiben gültig', () => {
  const { gel, s, lift } = aufgebautesGebiet();
  const tag = starteTag(s);
  for (let i = 0; i < 2000; i++) schritt(s, tag, 2);
  reisseAb(s, 'lift', lift.id);
  aktualisiereNetz(s, tag);
  baueLift(s, gel, 'gondel', { x: 1000, y: 1800 }, { x: 1000, y: 300 });
  aktualisiereNetz(s, tag);
  for (let i = 0; i < 500; i++) {
    schritt(s, tag, 2);
    for (const g of tag.gaeste) if (g.zustand !== 'weg' && g.zustand !== 'unterwegs') assert.ok(gastPosition(s, tag, g));
  }
});

test('Speichern und Laden', () => {
  const { s } = aufgebautesGebiet();
  const kopie = deserialisiere(serialisiere(s));
  assert.deepEqual(kopie, s);
  assert.throws(() => deserialisiere('{"version":999}'), /Version/);
});

test('Hilfstexte', () => {
  const s = neuesSpiel({ mitte: { lon: 0, lat: 0 }, groesse: 2000 });
  assert.equal(datumText(s), 'Dienstag, 1. Dez.');
  assert.equal(uhrzeit(0), '08:30');
  const r = erzeugeRng(5);
  const x = r();
  r.setze(5);
  assert.equal(r(), x);
});

test('Gebiet am laufenden Tag eröffnet: Gäste kommen trotzdem noch', () => {
  const gel = hang(20);
  const s = neuesSpiel({ mitte: { lon: 0, lat: 0 }, groesse: 2000, n: 65, seed: 11 });
  const tag = starteTag(s);
  assert.equal(tag.gaeste.length, 0);
  for (let i = 0; i < 900; i++) schritt(s, tag, 2); // eine Stunde
  setzeEingang(s, gel, { x: 1000, y: 1800 });
  baueLift(s, gel, 'sessellift', { x: 1000, y: 1800 }, { x: 1000, y: 300 });
  bauePiste(s, gel, [{ x: 1000, y: 300 }, { x: 1300, y: 1000 }, { x: 1000, y: 1800 }]);
  aktualisiereNetz(s, tag);
  assert.ok(tag.gaeste.length > 20);
  assert.ok(tag.gaeste.every((g) => g.ankunft >= tag.zeit));
  simuliereRest(s, tag);
  assert.ok(beendeTag(s, tag).bericht.gaeste > 20);
});
