// Szenarien (Kampagne mit Sternen) und Erfolge. Reine Logik.

import { pistenKm } from './game.js';

const kmFarbe = (s, f) => s.pisten.filter((p) => p.schwierigkeit === f).reduce((a, p) => a + p.laenge, 0) / 1000;
const letzter = (s) => s.berichte.at(-1);
const hat = (s, typ) => s.gebaeude.some((h) => h.typ === typ) || s.lifte.some((l) => l.typ === typ);

export const SZENARIEN = [
  {
    id: 'kleiner-hang',
    name: 'Der kleine Hang',
    text: 'Ein Mittelgebirge im Norden. Wenig Höhe, wenig Geld: Zeig, dass auch hier ein Skigebiet läuft.',
    mitte: { lon: 10.62, lat: 51.765 }, groesse: 3000, startgeld: 1_500_000, tage: 30,
    ziele: [
      { id: 'p3', text: '3 Pisten bauen', wert: (s) => s.pisten.length, ziel: 3 },
      { id: 'g250', text: '250 Gäste an einem Tag', wert: (s) => s.gesamt.besterTag || 0, ziel: 250 },
      { id: 'r60', text: 'Ruf von 60 %', wert: (s) => Math.round(s.ruf * 100), ziel: 60, einheit: '%' },
    ],
  },
  {
    id: 'familienberg',
    name: 'Familienberg',
    text: 'Sanfte Kuppen im Schwarzwald. Familien wollen leichte Pisten und eine gute Skischule.',
    mitte: { lon: 8.0, lat: 47.87 }, groesse: 4000, startgeld: 3_000_000, tage: 45,
    ziele: [
      { id: 'blau3', text: '3 km blaue Pisten', wert: (s) => Math.round(kmFarbe(s, 'blau') * 10) / 10, ziel: 3, einheit: 'km' },
      { id: 'schule', text: 'Eine Skischule eröffnen', wert: (s) => (hat(s, 'skischule') ? 1 : 0), ziel: 1 },
      { id: 'z80', text: '80 % Zufriedenheit an einem Tag', wert: (s) => Math.round((s.gesamt.besteZufriedenheit || 0) * 100), ziel: 80, einheit: '%' },
    ],
  },
  {
    id: 'hochalpin',
    name: 'Hochalpin',
    text: 'Gletscher, Grate, tausende Höhenmeter. Baue ein Gebiet für alle Könnensstufen.',
    mitte: { lon: 7.75, lat: 45.99 }, groesse: 6000, startgeld: 8_000_000, tage: 60,
    ziele: [
      { id: 'farben', text: 'Blaue, rote und schwarze Pisten', wert: (s) => new Set(s.pisten.map((p) => p.schwierigkeit)).size, ziel: 3 },
      { id: 'gondel', text: 'Eine Kabinenbahn bauen', wert: (s) => (hat(s, 'gondel') ? 1 : 0), ziel: 1 },
      { id: 'g1500', text: '1.500 Gäste an einem Tag', wert: (s) => s.gesamt.besterTag || 0, ziel: 1500 },
    ],
  },
  {
    id: 'grosses-geld',
    name: 'Das große Geld',
    text: 'Ein berühmter Pass in den Alpen. Wachse schnell, aber zahle deine Schulden zurück.',
    mitte: { lon: 10.21, lat: 47.15 }, groesse: 5000, startgeld: 4_000_000, tage: 90,
    ziele: [
      { id: 'km15', text: '15 km Pisten', wert: (s) => Math.round(pistenKm(s) * 10) / 10, ziel: 15, einheit: 'km' },
      { id: 'geld10', text: '10 Mio. € auf dem Konto', wert: (s) => Math.round(s.geld / 100_000) / 10, ziel: 10, einheit: 'Mio. €' },
      { id: 'frei', text: 'Schuldenfrei, nachdem du einen Kredit hattest', wert: (s) => (s.hatteKredit && s.kredit === 0 ? 1 : 0), ziel: 1 },
    ],
  },
];

export function szenarioById(id) {
  return SZENARIEN.find((s) => s.id === id) || null;
}

/** Stand eines Szenarios: erreichte Ziele (einmal erreicht bleibt erreicht), Sterne, Resttage. */
export function szenarioStand(state) {
  const sz = szenarioById(state.szenario);
  if (!sz) return null;
  state.szenarioErreicht ||= [];
  const ziele = sz.ziele.map((z) => {
    const wert = z.wert(state);
    if (wert >= z.ziel && !state.szenarioErreicht.includes(z.id) && !szenarioVorbei(state)) state.szenarioErreicht.push(z.id);
    return { ...z, aktuell: wert, erreicht: state.szenarioErreicht.includes(z.id) };
  });
  const sterne = ziele.filter((z) => z.erreicht).length;
  const tageGespielt = state.gesamt.tage || 0;
  return { szenario: sz, ziele, sterne, tageUebrig: Math.max(0, sz.tage - tageGespielt), vorbei: szenarioVorbei(state) || sterne === ziele.length };
}

function szenarioVorbei(state) {
  const sz = szenarioById(state.szenario);
  return !!sz && (state.gesamt.tage || 0) >= sz.tage;
}

export const ERFOLGE = [
  { id: 'erste-piste', name: 'Erste Spur', text: 'Die erste Piste ist offen.', pruefe: (s) => s.pisten.length >= 1 },
  { id: 'erster-lift', name: 'Es geht aufwärts', text: 'Der erste Lift läuft.', pruefe: (s) => s.lifte.length >= 1 },
  { id: 'farben', name: 'Für jeden etwas', text: 'Blaue, rote und schwarze Pisten.', pruefe: (s) => new Set(s.pisten.map((p) => p.schwierigkeit)).size === 3 },
  { id: 'km10', name: 'Pistenkilometer', text: '10 km Pisten.', pruefe: (s) => pistenKm(s) >= 10 },
  { id: 'gaeste500', name: 'Volles Haus', text: '500 Gäste an einem Tag.', pruefe: (s) => (s.gesamt.besterTag || 0) >= 500 },
  { id: 'gaeste1500', name: 'Massenansturm', text: '1.500 Gäste an einem Tag.', pruefe: (s) => (s.gesamt.besterTag || 0) >= 1500 },
  { id: 'zufrieden', name: 'Strahlende Gesichter', text: '90 % Zufriedenheit an einem Tag.', pruefe: (s) => (s.gesamt.besteZufriedenheit || 0) >= 0.9 },
  { id: 'gondel', name: 'Hoch hinaus', text: 'Eine Kabinenbahn gebaut.', pruefe: (s) => s.lifte.some((l) => l.typ === 'gondel') },
  { id: 'gastro', name: 'Gastgeber', text: 'Drei Hütten im Gebiet.', pruefe: (s) => s.gebaeude.filter((h) => h.typ === 'huette').length >= 3 },
  { id: 'millionaer', name: 'Goldene Gondel', text: '10 Mio. € auf dem Konto.', pruefe: (s) => s.modus !== 'sandbox' && s.geld >= 10_000_000 },
  { id: 'saison', name: 'Saisonfinale', text: 'Eine ganze Saison geschafft.', pruefe: (s) => s.saison >= 2 },
];

/** Prüft Erfolge und liefert die neu erreichten. */
export function pruefeErfolge(state) {
  state.erfolge ||= [];
  const neu = [];
  for (const e of ERFOLGE) {
    if (!state.erfolge.includes(e.id) && e.pruefe(state)) {
      state.erfolge.push(e.id);
      neu.push(e);
    }
  }
  return neu;
}
