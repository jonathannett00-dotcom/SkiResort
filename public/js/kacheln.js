// Laden der Höhenkacheln (Terrain Tiles, AWS Open Data, Terrarium-Format) im Browser.

import { terrariumHoehe, lonLatZuKachel, gebietsGrenzen, passenderZoom, kachelnFuer } from './geo.js';
import { erstelleGelaende } from './terrain.js';

export const KACHEL_URL = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
export const QUELLE = 'Höhendaten: Terrain Tiles (AWS Open Data, Mapzen) aus SRTM, EU-DEM, NED u. a.';

const cache = new Map();

/** Lädt eine Kachel und liefert ihre Höhen als Float32Array (256 × 256). */
export function ladeKachel(z, x, y) {
  const n = 2 ** z;
  const xx = ((x % n) + n) % n;
  const yy = Math.max(0, Math.min(n - 1, y));
  const key = `${z}/${xx}/${yy}`;
  if (!cache.has(key)) {
    const p = (async () => {
      const antwort = await fetch(KACHEL_URL(z, xx, yy), { mode: 'cors' });
      if (!antwort.ok) throw new Error(`Höhendaten nicht erreichbar (${antwort.status}).`);
      const bild = await createImageBitmap(await antwort.blob());
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bild, 0, 0);
      const d = ctx.getImageData(0, 0, 256, 256).data;
      const h = new Float32Array(256 * 256);
      for (let i = 0; i < h.length; i++) h[i] = terrariumHoehe(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
      return h;
    })();
    p.catch(() => cache.delete(key));
    cache.set(key, p);
    if (cache.size > 400) cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}

/**
 * Lädt das Gelände für ein quadratisches Gebiet.
 * fortschritt(anteil) wird während des Ladens aufgerufen.
 */
export async function ladeGelaende({ mitte, groesse, n = 256 }, fortschritt = () => {}) {
  const ziel = groesse / (n - 1);
  const z = passenderZoom(ziel, mitte.lat, 14);
  const liste = kachelnFuer(gebietsGrenzen(mitte, groesse), z);
  const kacheln = new Map();
  let fertig = 0;
  await Promise.all(
    liste.map(async (k) => {
      kacheln.set(`${k.x}/${k.y}`, await ladeKachel(k.z, k.x, k.y));
      fortschritt(++fertig / liste.length);
    }),
  );
  const pixel = (px, py) => {
    const kx = Math.floor(px / 256);
    const ky = Math.floor(py / 256);
    const h = kacheln.get(`${kx}/${ky}`);
    if (!h) return 0;
    const ix = Math.min(255, Math.max(0, Math.floor(px - kx * 256)));
    const iy = Math.min(255, Math.max(0, Math.floor(py - ky * 256)));
    return h[iy * 256 + ix];
  };
  const hoehe = (lon, lat) => {
    const k = lonLatZuKachel(lon, lat, z);
    const px = k.x * 256 - 0.5;
    const py = k.y * 256 - 0.5;
    const x0 = Math.floor(px);
    const y0 = Math.floor(py);
    const tx = px - x0;
    const ty = py - y0;
    return (
      pixel(x0, y0) * (1 - tx) * (1 - ty) +
      pixel(x0 + 1, y0) * tx * (1 - ty) +
      pixel(x0, y0 + 1) * (1 - tx) * ty +
      pixel(x0 + 1, y0 + 1) * tx * ty
    );
  };
  const gel = erstelleGelaende({ mitte, groesse, n }, hoehe);
  gel.zoom = z;
  return gel;
}

/** Färbt eine Kachel als Reliefkarte (für die Gebietsauswahl). */
export function reliefKachel(hoehen, z, lat) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const bild = ctx.createImageData(256, 256);
  const d = bild.data;
  const res = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (256 * 2 ** z);
  const ueberhoehung = Math.max(1, 2 ** ((11 - z) * 0.45));
  const at = (x, y) => hoehen[Math.min(255, Math.max(0, y)) * 256 + Math.min(255, Math.max(0, x))];
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const h = at(x, y);
      const dx = ((at(x + 1, y) - at(x - 1, y)) / (2 * res)) * ueberhoehung;
      const dy = ((at(x, y + 1) - at(x, y - 1)) / (2 * res)) * ueberhoehung;
      const licht = schattierung(dx, dy);
      const [r, g, b] = h <= 0 ? [205, 218, 232] : hoehenFarbe(h);
      const i = (y * 256 + x) * 4;
      const f = h <= 0 ? 1 : 0.62 + 0.5 * licht;
      d[i] = Math.min(255, r * f);
      d[i + 1] = Math.min(255, g * f);
      d[i + 2] = Math.min(255, b * f);
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(bild, 0, 0);
  return c;
}

/** Licht von Nordwesten. dx, dy = Höhenänderung pro Meter nach Osten bzw. Süden. */
export function schattierung(dx, dy) {
  const nx = -dx;
  const ny = -dy;
  const nz = 1;
  const len = Math.hypot(nx, ny, nz);
  const lx = -0.5;
  const ly = -0.5;
  const lz = 0.707;
  return Math.max(0, (nx * lx + ny * ly + nz * lz) / len);
}

// Ruhige, entsättigte Farben: Tal hellgrau-grün, darüber Stein, oben Schnee.
const STUFEN = [
  [0, [214, 222, 212]],
  [600, [222, 224, 214]],
  [1200, [224, 221, 214]],
  [1800, [216, 214, 214]],
  [2400, [234, 237, 243]],
  [3000, [250, 251, 253]],
];

export function hoehenFarbe(h) {
  if (h <= STUFEN[0][0]) return STUFEN[0][1];
  for (let i = 1; i < STUFEN.length; i++) {
    if (h < STUFEN[i][0]) {
      const [h0, c0] = STUFEN[i - 1];
      const [h1, c1] = STUFEN[i];
      const t = (h - h0) / (h1 - h0);
      return c0.map((v, k) => v + (c1[k] - v) * t);
    }
  }
  return STUFEN.at(-1)[1];
}
