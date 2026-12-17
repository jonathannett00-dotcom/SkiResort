// Eigene Strich-Symbole (24 × 24) für Oberfläche und Karte.
// Dieselben Pfade dienen als SVG im HTML und als Path2D auf der Canvas.

const S = {
  menue: 'M4 7h16M4 12h16M4 17h10',
  ansehen: 'M6 3.5l12.5 7.2-5.6 1.4 3.2 6.1-2.4 1.3-3.2-6.1-4.5 3.6z',
  eingang: 'M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM10 16.5v-9h3.2a2.6 2.6 0 0 1 0 5.2H10',
  lift: 'M3 7l18-3.5M12 5.3V9M7.5 9h9l-.8 7.5H8.3zM8 12.5h8',
  schlepplift: 'M3 7l18-3.5M9 5.9v6.6M6.8 12.5h4.4M15.5 4.6v6.4M13.3 11h4.4M8 21l2-5.5M14.5 21l2-5.5',
  sessellift: 'M3 7l18-3.5M12 5.3v5.2M8 10.5v5.5h8.5M8 14h8.5v-3.5M10 19.5h4',
  gondel: 'M3 7l18-3.5M12 5.3V8.5M7.5 8.5h9l-.8 9.5H8.3zM8 12.5h8',
  piste: 'M3 20h18M3 20L17.5 8.5M14 3.5v8M14 3.5l4.5 2-4.5 2',
  gebaeude: 'M4 11l8-6.5 8 6.5M6 9.5V20h12V9.5M10 20v-5h4v5',
  huette: 'M3.5 11.5l8.5-7 8.5 7M6 9.5V20h12V9.5M10 20v-5h4v5M15.5 6.5V4h2v4.2',
  verleih: 'M7.5 3.5c-1.3 0-1.8 1.2-1.2 2.3l8.2 14.7M11.5 3.5c-1.3 0-1.8 1.2-1.2 2.3l8.2 14.7M5 13.5l9-3',
  skischule: 'M14.2 6a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0zM6.5 20.5c.6-4.5 2.6-7.5 5.5-7.5s4.9 3 5.5 7.5M19 3.5v9M19 3.5l2.5 1.5-2.5 1.5',
  parkhaus: 'M5 20.5V7.5L12 3.5l7 4v13M3 20.5h18M10 17V10h2.6a2.2 2.2 0 0 1 0 4.4H10',
  abriss: 'M4 7h16M9.5 7V4.5h5V7M6 7l1 13h10l1-13M10 11v5.5M14 11v5.5',
  pause: 'M9 5.5v13M15 5.5v13',
  play: 'M7.5 5.5l11 6.5-11 6.5z',
  schnell: 'M4 6l7.5 6L4 18zM12.5 6l7.5 6-7.5 6z',
  sehrSchnell: 'M3 6l6.5 6L3 18zM10.5 6l6.5 6-6.5 6zM20 6v12',
  drehenLinks: 'M4.5 9.5A8 8 0 1 1 5 15.5M4 4.5v5h5',
  drehenRechts: 'M19.5 9.5A8 8 0 1 0 19 15.5M20 4.5v5h-5',
  iso: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12L4 7.5M12 12v9',
  karte: 'M3 6.5l6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5zM9 4v13.5M15 6.5V20',
  zentrieren: 'M12 2.5v3.5M12 18v3.5M2.5 12H6M18 12h3.5M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0z',
  ton: 'M4 9.5h3.5L12.5 5.5v13l-5-4H4zM16 9a4.2 4.2 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11',
  tonAus: 'M4 9.5h3.5L12.5 5.5v13l-5-4H4zM16.5 9.5l5 5M21.5 9.5l-5 5',
  ziele: 'M8 4h8v5.5a4 4 0 0 1-8 0zM8 6H4.5c0 2.2 1.4 3.8 3.6 4.2M16 6h3.5c0 2.2-1.4 3.8-3.6 4.2M12 13.5V17M8.5 20.5h7M10 17h4v3.5h-4z',
  bank: 'M3 9.5l9-5.5 9 5.5M5 10.5v7M9.7 10.5v7M14.3 10.5v7M19 10.5v7M3 20.5h18',
  euro: 'M17.5 7a6.5 6.5 0 1 0 0 10M4 10.5h9M4 13.5h9',
  gaeste: 'M15.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0zM5 20.5c.8-3.8 3.6-6.2 7-6.2s6.2 2.4 7 6.2',
  stern: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z',
  sternVoll: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z',
  sonne: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6',
  wolken: 'M7 18.5h10a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.6A3.3 3.3 0 0 0 7 18.5z',
  neuschnee: 'M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5',
  sturm: 'M3 8.5h11a2.5 2.5 0 1 0-2.5-2.5M3 12.5h15a2.5 2.5 0 1 1-2.5 2.5M3 16.5h7',
  schloss: 'M6 11h12v9.5H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  stift: 'M4 20l1.1-4.2L16 4.9l3.1 3.1L8.2 18.9zM14 7l3 3',
  lupe: 'M16 10.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0zM14.5 14.5L20 20',
  zurueck: 'M19 12H5M11 6l-6 6 6 6',
  weiter: 'M5 12h14M13 6l6 6-6 6',
  berg: 'M2.5 19.5l7-12 4.2 6.3 2.3-3.3 5.5 9zM9.5 7.5l1.8 3.1',
  unendlich: 'M7.5 9a3 3 0 1 0 0 6c2 0 3-1.5 4.5-3s2.5-3 4.5-3a3 3 0 1 1 0 6c-2 0-3-1.5-4.5-3S9.5 9 7.5 9z',
  flagge: 'M5.5 21V3.5M5.5 4h12l-2.4 4.2 2.4 4.3h-12',
  haken: 'M5 12.5l4.5 4.5L19 7',
  kreuz: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  statistik: 'M4 20.5h16M7 17v-5M12 17V7M17 17v-8',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 11v5.5M12 7.8v.4',
  gipfel: 'M3.5 18.5L12 5l8.5 13.5z',
  speichern: 'M5 4h11.5L20 7.5V20H4V4zM8 4v5h8V4M8 20v-6h8v6',
  hilfe: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM9.5 9.5a2.5 2.5 0 1 1 3.7 2.2c-.8.4-1.2 1-1.2 1.8v.5M12 17.3v.4',
  tuer: 'M14 4H6v16h8M10 12h10M17 9l3 3-3 3',
  skifahrer: 'M16.2 4.8a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 0 1 3.6 0zM7 8.5l4.5 1.2 2.8-.9 1.6 3.4-2.8 2.4 1.2 3.4M11.5 9.7l-1.8 4.6M3 15.5l17 5.5',
  rueckgaengig: 'M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  export: 'M12 3.5v11M7.5 10l4.5 4.5 4.5-4.5M4.5 16.5v3h15v-3',
  import: 'M12 14.5v-11M7.5 8l4.5-4.5L16.5 8M4.5 16.5v3h15v-3',
};

/** Symbole, die zusätzlich gefüllt werden. */
const GEFUELLT = new Set(['play', 'schnell', 'sehrSchnell', 'gipfel', 'sternVoll']);

export const SYMBOLE = Object.keys(S);

/** SVG-Markup für ein Symbol (Farbe über currentColor). */
export function symbol(name, klasse = '') {
  const d = S[name];
  if (!d) return '';
  const fuellung = GEFUELLT.has(name) ? 'currentColor' : 'none';
  return `<svg class="sym ${klasse}" viewBox="0 0 24 24" aria-hidden="true" fill="${fuellung}" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
}

/** Ersetzt alle Elemente mit data-symbol durch das passende SVG (einmalig beim Start). */
export function fuelleSymbole(wurzel = document) {
  for (const el of wurzel.querySelectorAll('[data-symbol]')) {
    if (el.dataset.gefuellt === el.dataset.symbol) continue;
    el.dataset.gefuellt = el.dataset.symbol;
    el.innerHTML = symbol(el.dataset.symbol);
  }
}

const pfade = new Map();
/** Zeichnet ein Symbol auf eine Canvas, zentriert bei (x, y) mit Kantenlänge groesse. */
export function zeichneSymbol(ctx, name, x, y, groesse, farbe, staerke = 1.9) {
  if (!S[name]) return;
  if (!pfade.has(name)) pfade.set(name, new Path2D(S[name]));
  const p = pfade.get(name);
  const s = groesse / 24;
  ctx.save();
  ctx.translate(x - groesse / 2, y - groesse / 2);
  ctx.scale(s, s);
  ctx.strokeStyle = farbe;
  ctx.lineWidth = staerke;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (GEFUELLT.has(name)) {
    ctx.fillStyle = farbe;
    ctx.fill(p);
  }
  ctx.stroke(p);
  ctx.restore();
}
