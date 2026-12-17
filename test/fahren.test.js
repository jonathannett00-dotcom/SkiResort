import test from 'node:test';
import assert from 'node:assert/strict';
import { Fahrer } from '../public/js/fahren.js';

// Einfaches Gelände: Hang fällt nach +y mit `gefaelle` Prozent
function gelaende(gefaelle, extra = {}) {
  return {
    hoehe: extra.hoehe || ((x, y) => 2000 - (y * gefaelle) / 100),
    imGebiet: (x, y) => x > -1e5 && x < 1e5 && y > -1e5 && y < 1e5,
    aufPiste: () => true,
    baum: extra.baum || (() => false),
  };
}

const SUED = Math.PI / 2; // Richtung +y, also hangabwärts

function fahre(f, sekunden, eingabe = {}) {
  const alle = [];
  for (let t = 0; t < sekunden; t += 1 / 60) alle.push(...f.schritt(1 / 60, eingabe));
  return alle;
}

test('Schuss den Hang hinunter: realistische Beschleunigung', () => {
  const f = new Fahrer(gelaende(30), { x: 0, y: 0 }, SUED);
  fahre(f, 5);
  // Ohne Reibung wären es knapp 14 m/s; mit Reibung und Luft etwas weniger
  assert.ok(f.tempo > 9 && f.tempo < 14, `Tempo ${f.tempo}`);
  assert.ok(f.y > 20, 'fährt hangabwärts');
});

test('Hocke erreicht ein höheres Endtempo als aufrecht', () => {
  const a = new Fahrer(gelaende(40), { x: 0, y: 0 }, SUED);
  const b = new Fahrer(gelaende(40), { x: 0, y: 0 }, SUED);
  fahre(a, 70);
  fahre(b, 70, { hocke: 1 });
  assert.ok(b.tempo > a.tempo + 5, `aufrecht ${a.tempo}, Hocke ${b.tempo}`);
  // Endtempo in der Hocke auf 40 %: etwa 140 bis 160 km/h
  assert.ok(b.tempo > 35 && b.tempo < 48, `Hocke ${b.tempo}`);
});

test('Bremsen bringt den Fahrer zum Stehen', () => {
  const f = new Fahrer(gelaende(20), { x: 0, y: 0 }, SUED);
  f.vy = 15;
  fahre(f, 8, { bremse: 1 });
  assert.ok(f.tempo < 1, `Tempo ${f.tempo}`);
});

test('Carven lenkt die Fahrt um, ohne viel Tempo zu verlieren', () => {
  const f = new Fahrer(gelaende(10), { x: 0, y: 0 }, SUED);
  f.vy = 15;
  fahre(f, 0.9, { lenken: -1 }); // nach links Richtung +x
  const winkel = Math.atan2(f.vy, f.vx);
  assert.ok(winkel < SUED - 0.6, `Fahrtrichtung ${winkel}`);
  assert.ok(f.tempo > 12, `Tempo ${f.tempo}`);
});

test('Querstellen der Ski bremst (Driften)', () => {
  const f = new Fahrer(gelaende(10), { x: 0, y: 0 }, SUED);
  f.vy = 18;
  f.richtung = 0; // Ski quer zur Fahrt
  fahre(f, 1.5);
  assert.ok(f.tempo < 14, `Tempo ${f.tempo}`);
});

test('Über eine Kante abheben und sauber landen', () => {
  // 15 % Hang, bei y = 100 eine 4 m hohe, steile Stufe
  const hoehe = (x, y) => 2000 - y * 0.15 - (y > 100 ? Math.min(4, (y - 100) * 2) : 0);
  const f = new Fahrer(gelaende(15, { hoehe }), { x: 0, y: 70 }, SUED);
  f.vy = 18;
  const ereignisse = fahre(f, 3);
  assert.ok(ereignisse.includes('abheben'), ereignisse.join(','));
  assert.ok(ereignisse.includes('landung'), ereignisse.join(','));
  assert.ok(!ereignisse.includes('sturz'), ereignisse.join(','));
});

test('Mit Tempo in einen Baum: Sturz, danach weiter an sicherer Stelle', () => {
  const f = new Fahrer(gelaende(25, { baum: (x, y) => y > 40 && y < 42 }), { x: 0, y: 0 }, SUED);
  const ereignisse = fahre(f, 10);
  assert.ok(ereignisse.includes('sturz'));
  assert.ok(ereignisse.includes('weiter'));
});
