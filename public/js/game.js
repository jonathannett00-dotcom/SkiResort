// Spielzustand, Bauregeln und Wirtschaft. Reine Logik ohne DOM.

import { analysierePiste, hoeheBei, imGebiet } from './terrain.js';
import { abstand } from './geo.js';

export const VERSION = 1;
export const STARTGELD = 4_000_000;
export const FANG_RADIUS = 60; // Meter: so nah rastet ein Endpunkt an einem Knoten ein
export const SAISON_TAGE = 130; // 1. Dezember bis etwa Mitte April

export const LIFT_TYPEN = {
  schlepplift: {
    name: 'Schlepplift', kurz: 'Schlepp', grund: 120_000, proMeter: 250, proHm: 300,
    kapazitaet: 900, tempo: 3, betrieb: 700, maxLaenge: 1500, maxGefaelle: 70, abwaerts: false, farbe: '#6b4f2a',
  },
  sessellift: {
    name: '4er-Sessellift', kurz: 'Sessel', grund: 900_000, proMeter: 1200, proHm: 800,
    kapazitaet: 2000, tempo: 5, betrieb: 2500, maxLaenge: 3000, maxGefaelle: 110, abwaerts: true, farbe: '#3d3d3d',
  },
  gondel: {
    name: 'Kabinenbahn', kurz: 'Gondel', grund: 2_500_000, proMeter: 2000, proHm: 1200,
    kapazitaet: 2600, tempo: 6, betrieb: 4500, maxLaenge: 6000, maxGefaelle: 150, abwaerts: true, farbe: '#7a1fa2',
  },
};

export const PISTE_PRO_METER = 80;
export const PISTE_PFLEGE_PRO_METER = 0.25; // pro Tag
export const HUETTE = { kosten: 300_000, betrieb: 800, ausgabe: 16 };
export const ABRISS_ERSTATTUNG = 0.3;

export const WETTER = {
  sonne: { name: 'Sonnig', symbol: '☀️', nachfrage: 1.15 },
  wolken: { name: 'Bewölkt', symbol: '☁️', nachfrage: 1.0 },
  neuschnee: { name: 'Neuschnee', symbol: '🌨️', nachfrage: 1.25 },
  sturm: { name: 'Sturm', symbol: '🌬️', nachfrage: 0.45 },
};

const WOCHENTAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const MONATE = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'];

/** Neuer Spielstand für ein gewähltes Gebiet. */
export function neuesSpiel({ name, mitte, groesse, n = 256, seed = Date.now() % 2 ** 31 }) {
  return {
    version: VERSION,
    id: `r${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`,
    name: name || 'Mein Skigebiet',
    mitte,
    groesse,
    n,
    geld: STARTGELD,
    saison: 1,
    tag: 1,
    preis: 45,
    ruf: 0.5,
    wetter: 'sonne',
    rng: seed,
    naechsteId: 1,
    eingang: null,
    knoten: [],
    lifte: [],
    pisten: [],
    huetten: [],
    berichte: [],
    gesamt: { gaeste: 0, einnahmen: 0, ausgaben: 0 },
  };
}

export function datumText(state) {
  const d = new Date(Date.UTC(2026, 11, 1));
  d.setUTCDate(d.getUTCDate() + state.tag - 1);
  return `${WOCHENTAGE[d.getUTCDay()]}, ${d.getUTCDate()}. ${MONATE[d.getUTCMonth()]}`;
}

export function istWochenende(state) {
  const d = new Date(Date.UTC(2026, 11, 1));
  d.setUTCDate(d.getUTCDate() + state.tag - 1);
  return d.getUTCDay() === 0 || d.getUTCDay() === 6;
}

export function euro(betrag) {
  const gerundet = Math.round(betrag);
  const text = Math.abs(gerundet).toLocaleString('de-DE');
  return `${gerundet < 0 ? '−' : ''}${text} €`;
}

// ---------- Knoten ----------

export function knotenNahe(state, p, radius = FANG_RADIUS) {
  let best = null;
  let bestD = radius;
  for (const k of state.knoten) {
    const d = abstand(k, p);
    if (d <= bestD) {
      best = k;
      bestD = d;
    }
  }
  return best;
}

function knotenFuer(state, p) {
  const vorhanden = knotenNahe(state, p);
  if (vorhanden) return vorhanden;
  const k = { id: state.naechsteId++, x: p.x, y: p.y };
  state.knoten.push(k);
  return k;
}

/** Punkt an vorhandenen Knoten einrasten lassen (für Vorschau und Bau). */
export function einrasten(state, p) {
  const k = knotenNahe(state, p);
  return k ? { x: k.x, y: k.y, knoten: k.id } : { x: p.x, y: p.y, knoten: null };
}

export function knotenById(state, id) {
  return state.knoten.find((k) => k.id === id);
}

function aufraeumen(state) {
  const benutzt = new Set([state.eingang]);
  for (const l of state.lifte) benutzt.add(l.von).add(l.nach);
  for (const p of state.pisten) benutzt.add(p.von).add(p.nach);
  for (const h of state.huetten) benutzt.add(h.knoten);
  state.knoten = state.knoten.filter((k) => benutzt.has(k.id));
}

// ---------- Eingang ----------

export function setzeEingang(state, gel, p) {
  if (!imGebiet(gel, p)) return { ok: false, fehler: 'Der Eingang muss im Gebiet liegen.' };
  const alt = state.eingang;
  const k = knotenFuer(state, p);
  state.eingang = k.id;
  if (alt !== null && alt !== k.id) aufraeumen(state);
  return { ok: true };
}

// ---------- Lifte ----------

export function liftVorschau(state, gel, typ, a, b) {
  const t = LIFT_TYPEN[typ];
  if (!t) return { fehler: 'Unbekannter Lifttyp.' };
  const pa = einrasten(state, a);
  const pb = einrasten(state, b);
  let ha = hoeheBei(gel, pa.x, pa.y);
  let hb = hoeheBei(gel, pb.x, pb.y);
  let tal = pa;
  let berg = pb;
  if (ha > hb) {
    [tal, berg] = [pb, pa];
    [ha, hb] = [hb, ha];
  }
  const laenge = abstand(tal, berg);
  const hoehenmeter = hb - ha;
  const schraeg = Math.hypot(laenge, hoehenmeter);
  const gefaelle = laenge > 0 ? (hoehenmeter / laenge) * 100 : 0;
  const kosten = Math.round(t.grund + t.proMeter * schraeg + t.proHm * hoehenmeter);
  let fehler = null;
  if (!imGebiet(gel, a) || !imGebiet(gel, b)) fehler = 'Der Lift muss im Gebiet liegen.';
  else if (laenge < 100) fehler = 'Der Lift ist zu kurz (mindestens 100 m).';
  else if (hoehenmeter < 30) fehler = 'Der Lift braucht mindestens 30 Höhenmeter.';
  else if (schraeg > t.maxLaenge) fehler = `Ein ${t.name} ist höchstens ${t.maxLaenge.toLocaleString('de-DE')} m lang.`;
  else if (gefaelle > t.maxGefaelle) fehler = `Zu steil für einen ${t.name} (${Math.round(gefaelle)} %, erlaubt ${t.maxGefaelle} %).`;
  else if (tal.knoten !== null && tal.knoten === berg.knoten) fehler = 'Tal- und Bergstation liegen am selben Punkt.';
  else if (kosten > state.geld) fehler = `Nicht genug Geld (${euro(kosten)} nötig).`;
  return {
    tal, berg, laenge: schraeg, hoehenmeter, gefaelle, kosten,
    dauer: schraeg / t.tempo, fehler,
  };
}

export function baueLift(state, gel, typ, a, b) {
  const v = liftVorschau(state, gel, typ, a, b);
  if (v.fehler) return { ok: false, fehler: v.fehler };
  const von = knotenFuer(state, v.tal);
  const nach = knotenFuer(state, v.berg);
  const nummer = state.lifte.length + 1;
  const lift = {
    id: state.naechsteId++, typ, von: von.id, nach: nach.id,
    laenge: v.laenge, hoehenmeter: v.hoehenmeter, name: `${LIFT_TYPEN[typ].kurz} ${nummer}`,
    wert: v.kosten,
  };
  state.lifte.push(lift);
  state.geld -= v.kosten;
  return { ok: true, lift };
}

// ---------- Pisten ----------

export function pistenVorschau(state, gel, punkte) {
  if (punkte.length === 0) return { fehler: 'Keine Punkte.' };
  const p = punkte.map((q) => ({ x: q.x, y: q.y }));
  const a = einrasten(state, p[0]);
  const b = einrasten(state, p.at(-1));
  p[0] = { x: a.x, y: a.y };
  p[p.length - 1] = { x: b.x, y: b.y };
  const analyse = analysierePiste(gel, p);
  const kosten = Math.round(analyse.laenge * PISTE_PRO_METER);
  let fehler = analyse.fehler;
  if (!fehler && p.some((q) => !imGebiet(gel, q))) fehler = 'Die Piste muss im Gebiet liegen.';
  if (!fehler && a.knoten !== null && a.knoten === b.knoten) fehler = 'Start und Ziel liegen am selben Punkt.';
  if (!fehler && kosten > state.geld) fehler = `Nicht genug Geld (${euro(kosten)} nötig).`;
  return { ...analyse, punkte: p, kosten, fehler };
}

export function bauePiste(state, gel, punkte) {
  const v = pistenVorschau(state, gel, punkte);
  if (v.fehler) return { ok: false, fehler: v.fehler };
  const von = knotenFuer(state, v.punkte[0]);
  const nach = knotenFuer(state, v.punkte.at(-1));
  const nummer = state.pisten.length + 1;
  const piste = {
    id: state.naechsteId++, von: von.id, nach: nach.id, punkte: v.punkte,
    schwierigkeit: v.schwierigkeit, laenge: v.laenge, hoehenmeter: v.hoehenmeter,
    name: `Piste ${nummer}`, wert: v.kosten,
  };
  state.pisten.push(piste);
  state.geld -= v.kosten;
  return { ok: true, piste };
}

// ---------- Hütten ----------

export function baueHuette(state, p) {
  const k = knotenNahe(state, p, FANG_RADIUS * 1.5);
  if (!k) return { ok: false, fehler: 'Eine Hütte muss an einer Station oder an einem Pistenende stehen.' };
  if (state.huetten.some((h) => h.knoten === k.id)) return { ok: false, fehler: 'Hier steht schon eine Hütte.' };
  if (HUETTE.kosten > state.geld) return { ok: false, fehler: `Nicht genug Geld (${euro(HUETTE.kosten)} nötig).` };
  const h = { id: state.naechsteId++, knoten: k.id, name: `Hütte ${state.huetten.length + 1}`, wert: HUETTE.kosten };
  state.huetten.push(h);
  state.geld -= HUETTE.kosten;
  return { ok: true, huette: h };
}

// ---------- Abriss ----------

export function reisseAb(state, art, id) {
  const liste = { lift: state.lifte, piste: state.pisten, huette: state.huetten }[art];
  if (!liste) return { ok: false, fehler: 'Unbekannte Anlage.' };
  const i = liste.findIndex((x) => x.id === id);
  if (i < 0) return { ok: false, fehler: 'Anlage nicht gefunden.' };
  const [weg] = liste.splice(i, 1);
  const erstattung = Math.round((weg.wert || 0) * ABRISS_ERSTATTUNG);
  state.geld += erstattung;
  aufraeumen(state);
  return { ok: true, erstattung };
}

// ---------- Wirtschaft ----------

export function pistenKm(state) {
  return state.pisten.reduce((s, p) => s + p.laenge, 0) / 1000;
}

export function tagesKosten(state) {
  const lifte = state.lifte.reduce((s, l) => s + LIFT_TYPEN[l.typ].betrieb, 0);
  const pflege = state.pisten.reduce((s, p) => s + p.laenge * PISTE_PFLEGE_PRO_METER, 0);
  const huetten = state.huetten.length * HUETTE.betrieb;
  return { lifte, pflege: Math.round(pflege), huetten, summe: Math.round(lifte + pflege + huetten) };
}

export function preisFaktor(preis) {
  return Math.min(1.6, Math.exp(-(preis - 45) / 35));
}

/** Erwartete Gäste eines Tages (ohne Zufall), für Anzeige und Simulation. */
export function erwarteteGaeste(state) {
  if (state.eingang === null || state.lifte.length === 0 || state.pisten.length === 0) return 0;
  const km = pistenKm(state);
  const arten = new Set(state.pisten.map((p) => p.schwierigkeit)).size;
  const vielfalt = 0.75 + arten * 0.1;
  const basis = 40 + 150 * Math.min(km, 60) ** 0.8;
  const wetter = WETTER[state.wetter]?.nachfrage ?? 1;
  const woche = istWochenende(state) ? 1.4 : 1;
  return Math.round(basis * vielfalt * preisFaktor(state.preis) * (0.5 + state.ruf) * wetter * woche);
}

export function wuerfleWetter(rng) {
  const r = rng();
  if (r < 0.4) return 'sonne';
  if (r < 0.7) return 'wolken';
  if (r < 0.9) return 'neuschnee';
  return 'sturm';
}

// ---------- Speichern ----------

export function serialisiere(state) {
  return JSON.stringify(state);
}

export function deserialisiere(text) {
  const s = JSON.parse(text);
  if (!s || s.version !== VERSION) throw new Error('Dieser Spielstand passt nicht zu dieser Version.');
  return s;
}
