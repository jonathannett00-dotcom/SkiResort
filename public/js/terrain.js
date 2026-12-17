// Gelände: Höhenraster in lokalen Metern, Abfragen, Höhenlinien, Pistenanalyse.
// Koordinaten: x nach Osten, y nach Süden, Ursprung oben links, alles in Metern.

import { gebietsGrenzen, METER_PRO_GRAD_LAT, meterProGradLon } from './geo.js';

export const SCHWIERIGKEITEN = {
  blau: { name: 'Blau (leicht)', farbe: '#1f6fd1', maxGefaelle: 25 },
  rot: { name: 'Rot (mittel)', farbe: '#d62828', maxGefaelle: 40 },
  schwarz: { name: 'Schwarz (schwer)', farbe: '#1b1b1b', maxGefaelle: 70 },
};
export const MAX_PISTEN_GEFAELLE = 80; // steiler ist keine Piste mehr
export const MAX_ANSTIEG = 20; // so viele Meter darf eine Piste am Stück bergauf führen (geglättet)

/**
 * Baut ein Gelände aus einer Höhenfunktion hoehe(lon, lat).
 * n Rasterpunkte pro Seite, groesse = Seitenlänge in Metern.
 */
export function erstelleGelaende({ mitte, groesse, n = 256 }, hoehe) {
  const g = gebietsGrenzen(mitte, groesse);
  const hoehen = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    const lat = g.nord - (j / (n - 1)) * (g.nord - g.sued);
    for (let i = 0; i < n; i++) {
      const lon = g.west + (i / (n - 1)) * (g.ost - g.west);
      hoehen[j * n + i] = hoehe(lon, lat);
    }
  }
  return gelaendeAusHoehen({ mitte, groesse, n, hoehen });
}

/** Gelände aus fertigen Höhenwerten (auch für Tests). */
export function gelaendeAusHoehen({ mitte = { lon: 0, lat: 0 }, groesse, n, hoehen }) {
  let min = Infinity;
  let max = -Infinity;
  for (const h of hoehen) {
    if (h < min) min = h;
    if (h > max) max = h;
  }
  return { mitte, groesse, n, zelle: groesse / (n - 1), hoehen, min, max };
}

/** Höhe an einem Punkt (bilinear), Punkte außerhalb werden an den Rand geklemmt. */
export function hoeheBei(gel, x, y) {
  const { n, zelle, hoehen } = gel;
  const fx = Math.min(n - 1, Math.max(0, x / zelle));
  const fy = Math.min(n - 1, Math.max(0, y / zelle));
  const i = Math.min(n - 2, Math.floor(fx));
  const j = Math.min(n - 2, Math.floor(fy));
  const tx = fx - i;
  const ty = fy - j;
  const a = hoehen[j * n + i];
  const b = hoehen[j * n + i + 1];
  const c = hoehen[(j + 1) * n + i];
  const d = hoehen[(j + 1) * n + i + 1];
  return a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
}

/**
 * Höhe mit stetiger Steigung (Catmull-Rom, bikubisch): keine Knicke an den Rasterkanten.
 * Geht genau durch die Messpunkte. Für Nahansicht und Fahrphysik.
 */
export function hoeheGlatt(gel, x, y) {
  const { n, zelle, hoehen } = gel;
  const fx = Math.min(n - 1, Math.max(0, x / zelle));
  const fy = Math.min(n - 1, Math.max(0, y / zelle));
  const i = Math.min(n - 2, Math.floor(fx));
  const j = Math.min(n - 2, Math.floor(fy));
  const tx = fx - i;
  const ty = fy - j;
  const h = (a, b) => hoehen[Math.min(n - 1, Math.max(0, b)) * n + Math.min(n - 1, Math.max(0, a))];
  const kurve = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
  const zeile = (b) => kurve(h(i - 1, b), h(i, b), h(i + 1, b), h(i + 2, b), tx);
  return kurve(zeile(j - 1), zeile(j), zeile(j + 1), zeile(j + 2), ty);
}

/** Hangneigung in Prozent an einem Punkt. */
export function neigungBei(gel, x, y) {
  const d = gel.zelle;
  const dx = (hoeheBei(gel, x + d, y) - hoeheBei(gel, x - d, y)) / (2 * d);
  const dy = (hoeheBei(gel, x, y + d) - hoeheBei(gel, x, y - d)) / (2 * d);
  return Math.hypot(dx, dy) * 100;
}

export function imGebiet(gel, p) {
  return p.x >= 0 && p.y >= 0 && p.x <= gel.groesse && p.y <= gel.groesse;
}

/** Lokale Meter -> Längen-/Breitengrad. */
export function zuLonLat(gel, p) {
  const g = gebietsGrenzen(gel.mitte, gel.groesse);
  return {
    lon: g.west + p.x / meterProGradLon(gel.mitte.lat),
    lat: g.nord - p.y / METER_PRO_GRAD_LAT,
  };
}

/** Punkte entlang einer Linie im Abstand schritt (inklusive Endpunkt). */
export function abtasten(punkte, schritt = 10) {
  const out = [];
  for (let k = 0; k < punkte.length - 1; k++) {
    const a = punkte[k];
    const b = punkte[k + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const teile = Math.max(1, Math.ceil(len / schritt));
    for (let t = 0; t < teile; t++) {
      out.push({ x: a.x + ((b.x - a.x) * t) / teile, y: a.y + ((b.y - a.y) * t) / teile });
    }
  }
  if (punkte.length) out.push({ ...punkte[punkte.length - 1] });
  return out;
}

/**
 * Analysiert eine gezeichnete Piste: Länge, Höhenmeter, Gefälle und Schwierigkeit.
 * fehler ist ein deutscher Text, wenn die Piste so nicht gebaut werden kann.
 */
/**
 * Höhenprofil entlang einer Linie: alle 10 m eine Probe, Höhen über etwa 50 m geglättet
 * (Messrauschen der Höhendaten), dazu das Gefälle jeder Probe in Fahrtrichtung über 30 m.
 * Die Querneigung des Hangs zählt nur bei sehr steilen Flanken etwas mit:
 * Eine Piste darf schräg durch einen steilen Hang führen, dafür wird sie planiert.
 */
export function pistenProfil(gel, punkte) {
  const proben = abtasten(punkte, 10);
  const roh = proben.map((p) => hoeheBei(gel, p.x, p.y));
  const hs = roh.map((_, k) => {
    let summe = 0;
    let n = 0;
    for (let i = Math.max(0, k - 2); i <= Math.min(roh.length - 1, k + 2); i++) {
      summe += roh[i];
      n++;
    }
    return summe / n;
  });
  const strecke = [0];
  for (let k = 1; k < proben.length; k++) strecke.push(strecke[k - 1] + Math.hypot(proben[k].x - proben[k - 1].x, proben[k].y - proben[k - 1].y));
  const gefaelle = [];
  const steigung = [];
  for (let k = 1; k < proben.length; k++) {
    const a = Math.max(0, k - 3);
    const d = strecke[k] - strecke[a];
    if (d < 1e-6) {
      gefaelle.push(0);
      steigung.push(0);
      continue;
    }
    const laengs = ((hs[a] - hs[k]) / d) * 100;
    const quer = neigungBei(gel, proben[k].x, proben[k].y);
    gefaelle.push(Math.max(0, laengs) + Math.max(0, quer - 70) * 0.2);
    steigung.push(-laengs);
  }
  return { proben, hs, strecke, gefaelle, steigung };
}

export function analysierePiste(gel, punkte) {
  const { hs, strecke, gefaelle } = pistenProfil(gel, punkte);
  const laenge = strecke.at(-1) || 0;
  // Größter zusammenhängender Anstieg: vom tiefsten Punkt davor bis hierher
  let anstieg = 0;
  let tiefster = Infinity;
  for (const h of hs) {
    tiefster = Math.min(tiefster, h);
    anstieg = Math.max(anstieg, h - tiefster);
  }
  const start = punkte.length ? hoeheBei(gel, punkte[0].x, punkte[0].y) : 0;
  const ende = punkte.length ? hoeheBei(gel, punkte.at(-1).x, punkte.at(-1).y) : 0;
  const sortiert = [...gefaelle].sort((a, b) => a - b);
  const p90 = sortiert.length ? sortiert[Math.floor((sortiert.length - 1) * 0.9)] : 0;
  const maxG = sortiert.length ? sortiert.at(-1) : 0;
  const mittel = laenge > 0 ? ((start - ende) / laenge) * 100 : 0;

  let schwierigkeit = 'blau';
  if (p90 > SCHWIERIGKEITEN.rot.maxGefaelle) schwierigkeit = 'schwarz';
  else if (p90 > SCHWIERIGKEITEN.blau.maxGefaelle) schwierigkeit = 'rot';

  let fehler = null;
  if (punkte.length < 2 || laenge < 100) fehler = 'Die Piste ist zu kurz (mindestens 100 m).';
  else if (ende >= start - 10) fehler = 'Eine Piste muss bergab führen: Das Ziel liegt nicht tiefer als der Start.';
  else if (anstieg > MAX_ANSTIEG) fehler = `Die Piste führt an einer Stelle ${Math.round(anstieg)} m bergauf. Erlaubt sind höchstens ${MAX_ANSTIEG} m.`;
  else if (p90 > MAX_PISTEN_GEFAELLE) fehler = `Zu steil für eine Piste (${Math.round(p90)} % Gefälle).`;

  return {
    laenge,
    hoeheStart: start,
    hoeheEnde: ende,
    hoehenmeter: start - ende,
    gefaelleMittel: mittel,
    gefaelleP90: p90,
    gefaelleMax: maxG,
    anstieg,
    schwierigkeit,
    fehler,
  };
}

/**
 * Höhenlinien per Marching Squares. Liefert pro Höhenstufe eine Liste von Strecken
 * [x1, y1, x2, y2] in Metern.
 */
export function hoehenlinien(gel, abstandM = 50) {
  const { n, zelle, hoehen } = gel;
  const ergebnis = [];
  const start = Math.ceil(gel.min / abstandM) * abstandM;
  for (let h = start; h <= gel.max; h += abstandM) {
    const strecken = [];
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = hoehen[j * n + i];
        const b = hoehen[j * n + i + 1];
        const c = hoehen[(j + 1) * n + i + 1];
        const d = hoehen[(j + 1) * n + i];
        const fall = (a > h ? 8 : 0) | (b > h ? 4 : 0) | (c > h ? 2 : 0) | (d > h ? 1 : 0);
        if (fall === 0 || fall === 15) continue;
        const x = i * zelle;
        const y = j * zelle;
        const t = (p, q) => (h - p) / (q - p || 1e-9);
        const oben = [x + t(a, b) * zelle, y];
        const rechts = [x + zelle, y + t(b, c) * zelle];
        const unten = [x + t(d, c) * zelle, y + zelle];
        const links = [x, y + t(a, d) * zelle];
        const paare = KANTEN[fall];
        for (const [p, q] of paare) {
          const pp = [oben, rechts, unten, links][p];
          const qq = [oben, rechts, unten, links][q];
          strecken.push(pp[0], pp[1], qq[0], qq[1]);
        }
      }
    }
    ergebnis.push({ hoehe: h, strecken });
  }
  return ergebnis;
}

// Kanten: 0 oben, 1 rechts, 2 unten, 3 links. Index = Bitmuster a b c d.
const KANTEN = {
  1: [[3, 2]], 2: [[2, 1]], 3: [[3, 1]], 4: [[0, 1]], 5: [[3, 0], [2, 1]], 6: [[0, 2]], 7: [[3, 0]],
  8: [[3, 0]], 9: [[0, 2]], 10: [[0, 1], [3, 2]], 11: [[0, 1]], 12: [[3, 1]], 13: [[2, 1]], 14: [[3, 2]],
};

/**
 * Glättet eine frei gezeichnete Linie: gleitender Mittelwert gegen Zittern,
 * dann Douglas-Peucker, damit nur die wichtigen Knickpunkte bleiben.
 */
export function glaetteStrich(punkte, toleranz = 6) {
  if (punkte.length < 3) return punkte.map((p) => ({ x: p.x, y: p.y }));
  const glatt = punkte.map((p, i) => {
    if (i === 0 || i === punkte.length - 1) return { x: p.x, y: p.y };
    const a = punkte[i - 1];
    const b = punkte[i + 1];
    return { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 };
  });
  const behalten = new Uint8Array(glatt.length);
  behalten[0] = 1;
  behalten[glatt.length - 1] = 1;
  const stapel = [[0, glatt.length - 1]];
  while (stapel.length) {
    const [a, b] = stapel.pop();
    const pa = glatt[a];
    const pb = glatt[b];
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const l = Math.hypot(dx, dy) || 1;
    let max = -1;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((glatt[i].x - pa.x) * dy - (glatt[i].y - pa.y) * dx) / l;
      if (d > max) {
        max = d;
        idx = i;
      }
    }
    if (max > toleranz) {
      behalten[idx] = 1;
      stapel.push([a, idx], [idx, b]);
    }
  }
  return glatt.filter((_, i) => behalten[i]);
}

/**
 * Teilstücke einer Pistenlinie mit ihrer örtlichen Schwierigkeit, für die Live-Färbung beim Zeichnen.
 * art ist 'blau', 'rot', 'schwarz' oder 'bergauf'.
 */
export function pistenAbschnitte(gel, punkte) {
  const { proben, gefaelle, steigung } = pistenProfil(gel, punkte);
  const teile = [];
  for (let k = 1; k < proben.length; k++) {
    const g = gefaelle[k - 1];
    let art = 'blau';
    if (steigung[k - 1] > 6) art = 'bergauf';
    else if (g > SCHWIERIGKEITEN.rot.maxGefaelle) art = 'schwarz';
    else if (g > SCHWIERIGKEITEN.blau.maxGefaelle) art = 'rot';
    const letztes = teile.at(-1);
    if (letztes && letztes.art === art) letztes.punkte.push(proben[k]);
    else teile.push({ art, punkte: [proben[k - 1], proben[k]] });
  }
  return teile;
}
