import test from 'node:test';
import assert from 'node:assert/strict';

import {
  lonLatZuKachel, kachelZuLonLat, terrariumHoehe, passenderZoom, meterProPixel, kachelnFuer, gebietsGrenzen,
} from '../public/js/geo.js';
import { gelaendeAusHoehen, hoeheBei, analysierePiste, hoehenlinien, neigungBei } from '../public/js/terrain.js';
import {
  neuesSpiel as neuesSpielRoh, setzeEingang, baueLift, bauePiste, baueHuette, reisseAb, liftVorschau, erwarteteGaeste,
  tagesKosten, serialisiere, deserialisiere, STARTGELD, datumText, baueGebaeude, ruesteAuf, aufruestVorschau,
  nimmKredit, tilgeKredit, stufe, offlineErtrag, migriere, kreditRahmen,
} from '../public/js/game.js';
import { starteTag, simuliereRest, beendeTag, schritt, aktualisiereNetz, gastPosition, uhrzeit } from '../public/js/sim.js';
import { erzeugeRng } from '../public/js/rng.js';

// Für die meisten Tests sind alle Anlagen freigeschaltet.
function neuesSpiel(opt) {
  const s = neuesSpielRoh(opt);
  s.gesamt.gaeste = 1e6;
  return s;
}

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
  assert.equal(s.gebaeude.length, 1);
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

test('Freischaltung nach Stufen in der Karriere', () => {
  const gel = hang(20);
  const s = neuesSpielRoh({ mitte: { lon: 0, lat: 0 }, groesse: 2000, n: 65 });
  assert.equal(stufe(s), 1);
  assert.match(liftVorschau(s, gel, 'sessellift', { x: 500, y: 1500 }, { x: 500, y: 500 }).fehler, /Stufe 2/);
  assert.equal(liftVorschau(s, gel, 'schlepplift', { x: 500, y: 1500 }, { x: 500, y: 500 }).fehler, null);
  s.gesamt.gaeste = 800;
  assert.equal(stufe(s), 2);
  const sand = neuesSpielRoh({ mitte: { lon: 0, lat: 0 }, groesse: 2000, n: 65, modus: 'sandbox' });
  assert.equal(liftVorschau(sand, gel, 'gondel', { x: 500, y: 1500 }, { x: 500, y: 500 }).fehler, null);
  sand.geld = 0;
  assert.ok(baueLift(sand, gel, 'gondel', { x: 500, y: 1500 }, { x: 500, y: 500 }).ok);
  assert.equal(sand.geld, 0);
});

test('Lift aufrüsten: Schlepplift wird Sessellift, Anrechnung des alten Werts', () => {
  const gel = hang(20);
  const s = neuesSpiel({ mitte: { lon: 0, lat: 0 }, groesse: 2000, n: 65 });
  const { lift } = baueLift(s, gel, 'schlepplift', { x: 500, y: 1500 }, { x: 500, y: 500 });
  const alt = lift.wert;
  const v = aufruestVorschau(s, lift.id);
  assert.equal(v.neu, 'sessellift');
  const geld = s.geld;
  assert.ok(ruesteAuf(s, lift.id).ok);
  assert.equal(lift.typ, 'sessellift');
  assert.equal(s.geld, geld - (v.neuWert - Math.round(alt * 0.5)));
  s.geld = 1e8;
  assert.ok(ruesteAuf(s, lift.id).ok);
  assert.match(aufruestVorschau(s, lift.id).fehler, /höchsten/);
});

test('Gebäude: Verleih und Parkhaus nur am Eingang, Parkplatz begrenzt Gäste', () => {
  const { s } = aufgebautesGebiet();
  assert.match(baueGebaeude(s, 'verleih', { x: 1000, y: 310 }).fehler, /Eingang/);
  assert.ok(baueGebaeude(s, 'verleih', { x: 1000, y: 1800 }).ok);
  assert.ok(baueGebaeude(s, 'skischule', { x: 1000, y: 1800 }).ok);
  s.geld = 1e9;
  for (let i = 0; i < 40; i++) bauePiste(s, hang(20), [{ x: 1000, y: 300 }, { x: 1000 + (i % 2 ? 1 : -1) * (100 + i * 15), y: 1000 }, { x: 1000, y: 1800 }]);
  s.ruf = 1;
  s.wetter = 'neuschnee';
  assert.equal(erwarteteGaeste(s), 500);
  assert.ok(baueGebaeude(s, 'parkhaus', { x: 1000, y: 1800 }).ok);
  assert.ok(erwarteteGaeste(s) > 500);
  const tag = starteTag(s);
  simuliereRest(s, tag);
  const { bericht } = beendeTag(s, tag);
  assert.ok(bericht.einnahmenVerleih > 0);
  assert.ok(bericht.einnahmenSkischule > 0);
});

test('Kredit mit Zinsen, Tilgung und Rahmen', () => {
  const s = neuesSpiel({ mitte: { lon: 0, lat: 0 }, groesse: 2000 });
  assert.ok(nimmKredit(s, 1_000_000).ok);
  assert.equal(tagesKosten(s).zinsen, 500);
  assert.equal(nimmKredit(s, kreditRahmen(s)).ok, false);
  assert.ok(tilgeKredit(s, 2_000_000).ok);
  assert.equal(s.kredit, 0);
});

test('Gäste fahren abends über den kürzesten Weg zum Parkplatz', () => {
  const { s } = aufgebautesGebiet();
  const tag = starteTag(s);
  simuliereRest(s, tag);
  const { bericht } = beendeTag(s, tag);
  assert.ok(bericht.heimgekehrt > bericht.gaeste * 0.5, `${bericht.heimgekehrt} von ${bericht.gaeste}`);
});

test('Offline-Ertrag und Migration alter Spielstände', () => {
  const { s } = aufgebautesGebiet();
  const tag = starteTag(s);
  simuliereRest(s, tag);
  beendeTag(s, tag);
  s.zuletzt = Date.now() - 5 * 3_600_000;
  const o = offlineErtrag(s);
  assert.ok(o.betrag > 0 && Math.abs(o.stunden - 5) < 0.01);
  s.zuletzt = Date.now() - 100 * 3_600_000;
  assert.equal(offlineErtrag(s).stunden, 24);
  const alt = { version: 1, huetten: [{ id: 9, knoten: 1, name: 'Hütte 1', wert: 1 }], gesamt: { gaeste: 0, einnahmen: 0, ausgaben: 0 } };
  const neu = migriere(alt);
  assert.equal(neu.version, 2);
  assert.equal(neu.gebaeude[0].typ, 'huette');
});

test('Szenario-Sterne und Erfolge', async () => {
  const { SZENARIEN, szenarioStand, pruefeErfolge } = await import('../public/js/ziele.js');
  const sz = SZENARIEN[0];
  const s = neuesSpielRoh({ mitte: sz.mitte, groesse: 2000, n: 65, modus: 'szenario', szenario: sz.id, geld: sz.startgeld });
  const gel = hang(20);
  s.geld = 1e8;
  setzeEingang(s, gel, { x: 1000, y: 1800 });
  baueLift(s, gel, 'sessellift', { x: 1000, y: 1800 }, { x: 1000, y: 300 });
  for (const dx of [-300, 0, 300]) bauePiste(s, gel, [{ x: 1000, y: 300 }, { x: 1000 + dx, y: 1000 }, { x: 1000, y: 1800 }]);
  const stand = szenarioStand(s);
  assert.equal(stand.sterne, 1);
  assert.equal(stand.tageUebrig, sz.tage);
  const neu = pruefeErfolge(s).map((e) => e.id);
  assert.ok(neu.includes('erste-piste') && neu.includes('erster-lift'));
  assert.equal(pruefeErfolge(s).length, 0);
});

test('Freihand-Strich wird geglättet und vereinfacht', async () => {
  const { glaetteStrich } = await import('../public/js/terrain.js');
  // Eine zittrige Gerade mit einem Knick
  const roh = [];
  for (let i = 0; i <= 100; i++) roh.push({ x: i * 5, y: (i % 2 ? 1.5 : -1.5) });
  for (let i = 1; i <= 100; i++) roh.push({ x: 500, y: i * 5 + (i % 2 ? 1.5 : -1.5) });
  const p = glaetteStrich(roh, 6);
  assert.ok(p.length >= 3 && p.length <= 6, `Punkte: ${p.length}`);
  assert.deepEqual(p[0], { x: 0, y: -1.5 });
  assert.ok(Math.hypot(p.at(-1).x - 500, p.at(-1).y - 500) < 3);
  assert.ok(p.some((q) => Math.hypot(q.x - 500, q.y) < 10), 'Knick bleibt erhalten');
});

test('Laufender Tag lässt sich speichern und genau gleich fortsetzen', async () => {
  const { tagZuDaten, tagAusDaten } = await import('../public/js/sim.js');
  const { serialisiere, deserialisiere } = await import('../public/js/game.js');
  const a = aufgebautesGebiet().s;
  const ta = starteTag(a);
  for (let i = 0; i < 400; i++) schritt(a, ta, 20); // bis etwa 10:40 Uhr
  // Spielstand und Tag wie beim Speichern durch JSON schicken
  const b = deserialisiere(serialisiere(a));
  const tb = tagAusDaten(b, JSON.parse(JSON.stringify(tagZuDaten(ta))));
  assert.equal(tb.gaeste.length, ta.gaeste.length);
  simuliereRest(a, ta);
  simuliereRest(b, tb);
  assert.deepEqual(beendeTag(b, tb).bericht, beendeTag(a, ta).bericht);
});

test('Service Worker kennt alle Spieldateien', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  for (const f of readdirSync(new URL('../public/js/', import.meta.url))) assert.ok(sw.includes(`'js/${f}'`), `js/${f} fehlt in sw.js`);
});

test('Schräg durch einen steilen Hang wird die Piste leicht, nicht schwarz', () => {
  // 60 % Hang, Piste quert ihn flach: etwa 17 % Gefälle in Fahrtrichtung
  const quer = [{ x: 200, y: 400 }, { x: 1800, y: 900 }];
  const a = analysierePiste(hang(60), quer);
  assert.equal(a.fehler, null);
  assert.equal(a.schwierigkeit, 'blau');
});

test('Messrauschen im flachen Gelände zählt nicht als Anstieg', () => {
  const n = 65;
  const groesse = 2000;
  const zelle = groesse / (n - 1);
  const hoehen = new Float32Array(n * n);
  let z = 7;
  const zufall = () => ((z = (z * 16807) % 2147483647) / 2147483647 - 0.5) * 6; // ±3 m Rauschen
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) hoehen[j * n + i] = 1500 - (j * zelle * 6) / 100 + zufall();
  const gel = gelaendeAusHoehen({ groesse, n, hoehen });
  const a = analysierePiste(gel, [{ x: 1000, y: 100 }, { x: 1000, y: 1800 }]);
  assert.equal(a.fehler, null, a.fehler);
  assert.equal(a.schwierigkeit, 'blau');
});

test('Glatte Höhe geht durch die Messpunkte und hat keine Knicke', async () => {
  const { hoeheGlatt } = await import('../public/js/terrain.js');
  const n = 33;
  const hoehen = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) hoehen[j * n + i] = 1000 + Math.sin(i * 0.4) * 30 + j * 5;
  const gel = gelaendeAusHoehen({ groesse: 3200, n, hoehen });
  assert.ok(Math.abs(hoeheGlatt(gel, 10 * gel.zelle, 7 * gel.zelle) - hoehen[7 * n + 10]) < 1e-3);
  // Steigung links und rechts einer Rasterkante fast gleich (bilinear hätte hier einen Sprung)
  const x = 10 * gel.zelle;
  const d = 0.5;
  const links = (hoeheGlatt(gel, x, 500) - hoeheGlatt(gel, x - d, 500)) / d;
  const rechts = (hoeheGlatt(gel, x + d, 500) - hoeheGlatt(gel, x, 500)) / d;
  assert.ok(Math.abs(links - rechts) < 0.01, `${links} / ${rechts}`);
});
