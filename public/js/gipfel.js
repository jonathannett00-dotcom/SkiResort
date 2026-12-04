// Gipfel im Gelände finden und ihnen erfundene Namen geben (nur zur Beschriftung).
import { hoeheBei } from './terrain.js';

const VORNE = ['Hoch', 'Sonn', 'Weiß', 'Schnee', 'Grat', 'Kamm', 'Stein', 'Wind', 'Eis', 'Rot', 'Falken', 'Gams'];
const HINTEN = ['kogel', 'spitz', 'horn', 'kopf', 'eck', 'berg', 'joch', 'kofel', 'stock', 'wand'];

/** Lokale Höchstpunkte mit genügend Abstand zueinander, höchstens `anzahl`. */
export function findeGipfel(gel, anzahl = 6) {
  const g = gel.groesse;
  const schritte = 48;
  const s = g / schritte;
  const h = (i, j) => hoeheBei(gel, i * s, j * s);
  const kandidaten = [];
  const r = 3;
  for (let j = 2; j < schritte - 1; j++) {
    for (let i = 2; i < schritte - 1; i++) {
      const hier = h(i, j);
      let hoechster = true;
      let tiefster = hier;
      for (let dj = -r; dj <= r && hoechster; dj++) {
        for (let di = -r; di <= r; di++) {
          if (!di && !dj) continue;
          const ii = Math.min(schritte, Math.max(0, i + di));
          const jj = Math.min(schritte, Math.max(0, j + dj));
          const v = h(ii, jj);
          if (v > hier) { hoechster = false; break; }
          tiefster = Math.min(tiefster, v);
        }
      }
      if (hoechster && hier - tiefster > 25) kandidaten.push({ x: i * s, y: j * s, h: hier });
    }
  }
  kandidaten.sort((a, b) => b.h - a.h);
  const gewaehlt = [];
  for (const k of kandidaten) {
    if (gewaehlt.length >= anzahl) break;
    if (gewaehlt.every((o) => Math.hypot(o.x - k.x, o.y - k.y) > g * 0.18)) gewaehlt.push(k);
  }
  const benutzt = new Set();
  return gewaehlt.map((k) => {
    let n = Math.abs(Math.round(k.x * 7 + k.y * 13 + k.h));
    let name;
    do {
      name = VORNE[n % VORNE.length] + HINTEN[Math.floor(n / VORNE.length) % HINTEN.length];
      n += 7;
    } while (benutzt.has(name));
    benutzt.add(name);
    return { ...k, name: name.charAt(0).toUpperCase() + name.slice(1) };
  });
}
