// Spielzustand, Bauregeln und Wirtschaft. Reine Logik ohne DOM.

import { analysierePiste, hoeheBei, imGebiet } from './terrain.js';
import { abstand } from './geo.js';

export const VERSION = 2;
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
export const GEBAEUDE = {
  huette: { name: 'Hütte', symbol: 'huette', kosten: 300_000, betrieb: 800, ausgabe: 16, ort: 'knoten',
    text: 'Gäste kehren ab Mittag ein und geben im Schnitt 16 € aus.' },
  verleih: { name: 'Skiverleih', symbol: 'verleih', kosten: 250_000, betrieb: 600, ausgabe: 22, anteil: 0.3, ort: 'eingang',
    text: 'Etwa jeder dritte Gast leiht Ausrüstung für 22 €. Steht am Eingang.' },
  skischule: { name: 'Skischule', symbol: 'skischule', kosten: 400_000, betrieb: 1200, ausgabe: 45, anteil: 0.35, ort: 'knoten',
    text: 'Anfänger buchen Kurse für 45 €, sind zufriedener und es kommen mehr Familien.' },
  parkhaus: { name: 'Parkhaus', symbol: 'parkhaus', kosten: 900_000, betrieb: 500, plaetze: 900, ort: 'eingang',
    text: 'Mehr Parkplätze: 900 Gäste zusätzlich pro Tag. Steht am Eingang.' },
};
export const HUETTE = GEBAEUDE.huette;
export const PARKPLATZ_BASIS = 500;
export const ABRISS_ERSTATTUNG = 0.3;

export const WETTER = {
  sonne: { name: 'Sonnig', symbol: 'sonne', nachfrage: 1.15 },
  wolken: { name: 'Bewölkt', symbol: 'wolken', nachfrage: 1.0 },
  neuschnee: { name: 'Neuschnee', symbol: 'neuschnee', nachfrage: 1.25 },
  sturm: { name: 'Sturm', symbol: 'sturm', nachfrage: 0.45 },
};

const WOCHENTAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const MONATE = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'];

/** Neuer Spielstand für ein gewähltes Gebiet. */
export function neuesSpiel({ name, mitte, groesse, n = 256, seed = Date.now() % 2 ** 31, modus = 'karriere', szenario = null, geld = STARTGELD }) {
  return {
    modus, // 'karriere', 'sandbox' oder 'szenario'
    szenario,
    kredit: 0,
    erfolge: [],
    tutorial: 0,
    zuletzt: Date.now(),
    version: VERSION,
    id: `r${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`,
    name: name || 'Mein Skigebiet',
    mitte,
    groesse,
    n,
    geld,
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
    gebaeude: [],
    berichte: [],
    gesamt: { gaeste: 0, einnahmen: 0, ausgaben: 0, tage: 0, besterTag: 0 },
  };
}

/** Ältere Spielstände auf den aktuellen Stand bringen. */
export function migriere(s) {
  if (s.version === 1) {
    s.modus = 'karriere';
    s.szenario = null;
    s.kredit = 0;
    s.erfolge = [];
    s.tutorial = 99;
    s.zuletzt = Date.now();
    s.gesamt = { tage: 0, besterTag: 0, ...s.gesamt };
    s.gebaeude = (s.huetten || []).map((h) => ({ ...h, typ: 'huette' }));
    delete s.huetten;
    s.version = 2;
  }
  return s;
}

// ---------- Geld ----------

export function istSandbox(state) {
  return state.modus === 'sandbox';
}

export function kannZahlen(state, betrag) {
  return istSandbox(state) || betrag <= state.geld;
}

function zahle(state, betrag) {
  if (!istSandbox(state)) state.geld -= betrag;
}

// ---------- Stufen und Freischaltungen ----------

export const STUFEN = [0, 800, 3000, 8000, 20000, 50000, 100000];
export const FREISCHALTUNG = {
  eingang: 1, schlepplift: 1, piste: 1, huette: 1, sessellift: 2, verleih: 2, parkhaus: 2, skischule: 3, gondel: 4,
};

export function stufe(state) {
  let s = 1;
  for (let i = 1; i < STUFEN.length; i++) if (state.gesamt.gaeste >= STUFEN[i]) s = i + 1;
  return s;
}

/** Fortschritt zur nächsten Stufe in [0, 1]. */
export function stufenFortschritt(state) {
  const s = stufe(state);
  if (s >= STUFEN.length) return 1;
  const von = STUFEN[s - 1];
  const bis = STUFEN[s];
  return Math.min(1, (state.gesamt.gaeste - von) / (bis - von));
}

export function freigeschaltet(state, ding) {
  return state.modus !== 'karriere' || stufe(state) >= (FREISCHALTUNG[ding] ?? 1);
}

// ---------- Kredit ----------

export const KREDIT_ZINS_TAG = 0.0005; // 0,05 % pro Tag
export function kreditRahmen(state) {
  return 1_000_000 + stufe(state) * 1_000_000;
}

export function nimmKredit(state, betrag) {
  if (istSandbox(state)) return { ok: false, fehler: 'Im Sandkasten brauchst du keinen Kredit.' };
  if (!(betrag > 0)) return { ok: false, fehler: 'Ungültiger Betrag.' };
  if (state.kredit + betrag > kreditRahmen(state)) return { ok: false, fehler: `Dein Kreditrahmen ist ${euro(kreditRahmen(state))}.` };
  state.kredit += betrag;
  state.geld += betrag;
  state.hatteKredit = true;
  return { ok: true };
}

export function tilgeKredit(state, betrag) {
  const b = Math.min(betrag, state.kredit);
  if (!(b > 0)) return { ok: false, fehler: 'Es gibt nichts zu tilgen.' };
  if (b > state.geld) return { ok: false, fehler: 'Nicht genug Geld zum Tilgen.' };
  state.kredit -= b;
  state.geld -= b;
  return { ok: true, betrag: b };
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
  for (const h of state.gebaeude) benutzt.add(h.knoten);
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
  else if (!freigeschaltet(state, typ)) fehler = `Der ${t.name} wird ab Stufe ${FREISCHALTUNG[typ]} freigeschaltet.`;
  else if (!kannZahlen(state, kosten)) fehler = `Nicht genug Geld (${euro(kosten)} nötig).`;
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
  zahle(state, v.kosten);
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
  if (!fehler && !kannZahlen(state, kosten)) fehler = `Nicht genug Geld (${euro(kosten)} nötig).`;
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
  zahle(state, v.kosten);
  return { ok: true, piste };
}

// ---------- Gebäude ----------

export function baueGebaeude(state, typ, p) {
  const t = GEBAEUDE[typ];
  if (!t) return { ok: false, fehler: 'Unbekanntes Gebäude.' };
  if (!freigeschaltet(state, typ)) return { ok: false, fehler: `${t.name} wird ab Stufe ${FREISCHALTUNG[typ]} freigeschaltet.` };
  const k = knotenNahe(state, p, FANG_RADIUS * 1.5);
  if (!k) return { ok: false, fehler: `${t.name}: Tippe auf eine Station oder ein Pistenende.` };
  if (t.ort === 'eingang' && k.id !== state.eingang) return { ok: false, fehler: `${t.name} muss am Eingang stehen.` };
  if (state.gebaeude.some((h) => h.knoten === k.id && h.typ === typ)) return { ok: false, fehler: `Hier steht schon ein Gebäude dieser Art.` };
  if (!kannZahlen(state, t.kosten)) return { ok: false, fehler: `Nicht genug Geld (${euro(t.kosten)} nötig).` };
  const anzahl = state.gebaeude.filter((h) => h.typ === typ).length + 1;
  const h = { id: state.naechsteId++, typ, knoten: k.id, name: `${t.name} ${anzahl}`, wert: t.kosten };
  state.gebaeude.push(h);
  zahle(state, t.kosten);
  return { ok: true, gebaeude: h };
}

/** Kurzform für Hütten (ältere Aufrufe und Tests). */
export function baueHuette(state, p) {
  const r = baueGebaeude(state, 'huette', p);
  return r.ok ? { ok: true, huette: r.gebaeude } : r;
}

// ---------- Lift aufrüsten ----------

export const LIFT_REIHE = ['schlepplift', 'sessellift', 'gondel'];

export function aufruestVorschau(state, liftId) {
  const l = state.lifte.find((x) => x.id === liftId);
  if (!l) return { fehler: 'Lift nicht gefunden.' };
  const neu = LIFT_REIHE[LIFT_REIHE.indexOf(l.typ) + 1];
  if (!neu) return { fehler: 'Dieser Lift ist schon auf der höchsten Stufe.' };
  const t = LIFT_TYPEN[neu];
  const a = knotenById(state, l.von);
  const b = knotenById(state, l.nach);
  const flach = abstand(a, b);
  const neuWert = Math.round(t.grund + t.proMeter * l.laenge + t.proHm * l.hoehenmeter);
  const kosten = Math.max(0, neuWert - Math.round(l.wert * 0.5));
  let fehler = null;
  if (!freigeschaltet(state, neu)) fehler = `Der ${t.name} wird ab Stufe ${FREISCHALTUNG[neu]} freigeschaltet.`;
  else if (l.laenge > t.maxLaenge) fehler = `Zu lang für einen ${t.name}.`;
  else if ((l.hoehenmeter / flach) * 100 > t.maxGefaelle) fehler = `Zu steil für einen ${t.name}.`;
  else if (!kannZahlen(state, kosten)) fehler = `Nicht genug Geld (${euro(kosten)} nötig).`;
  return { neu, kosten, neuWert, fehler };
}

export function ruesteAuf(state, liftId) {
  const v = aufruestVorschau(state, liftId);
  if (v.fehler) return { ok: false, fehler: v.fehler };
  const l = state.lifte.find((x) => x.id === liftId);
  const alterKurz = LIFT_TYPEN[l.typ].kurz;
  l.typ = v.neu;
  l.wert = v.neuWert;
  if (l.name.startsWith(alterKurz)) l.name = l.name.replace(alterKurz, LIFT_TYPEN[v.neu].kurz);
  zahle(state, v.kosten);
  return { ok: true, lift: l, kosten: v.kosten };
}

// ---------- Abriss ----------

export function reisseAb(state, art, id) {
  const liste = { lift: state.lifte, piste: state.pisten, gebaeude: state.gebaeude, huette: state.gebaeude }[art];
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
  const gebaeude = state.gebaeude.reduce((s, h) => s + GEBAEUDE[h.typ].betrieb, 0);
  const zinsen = Math.round(state.kredit * KREDIT_ZINS_TAG);
  return { lifte, pflege: Math.round(pflege), gebaeude, huetten: gebaeude, zinsen, summe: Math.round(lifte + pflege + gebaeude + zinsen) };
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
  const schule = state.gebaeude.some((h) => h.typ === 'skischule') ? 1.08 : 1;
  const nachfrage = Math.round(basis * vielfalt * schule * preisFaktor(state.preis) * (0.5 + state.ruf) * wetter * woche);
  return Math.min(nachfrage, parkplaetze(state));
}

export function parkplaetze(state) {
  return PARKPLATZ_BASIS + state.gebaeude.filter((h) => h.typ === 'parkhaus').length * GEBAEUDE.parkhaus.plaetze;
}

/** Nachfrage ohne Parkplatzgrenze, um einen vollen Parkplatz zu erkennen. */
export function parkplatzVoll(state) {
  const voll = erwarteteGaeste(state) >= parkplaetze(state);
  return voll;
}

/** Geld, das in Abwesenheit verdient wurde (nur Karriere): 10 % des Tagesgewinns pro Stunde, höchstens 24 h. */
export function offlineErtrag(state, jetzt = Date.now()) {
  if (state.modus !== 'karriere' || !state.berichte.length) return { stunden: 0, betrag: 0 };
  const stunden = Math.min(24, Math.max(0, (jetzt - (state.zuletzt || jetzt)) / 3_600_000));
  if (stunden < 0.25) return { stunden, betrag: 0 };
  const letzte = state.berichte.slice(-5);
  const gewinn = letzte.reduce((s, b) => s + b.einnahmen - b.kosten.summe, 0) / letzte.length;
  return { stunden, betrag: Math.max(0, Math.round(gewinn * 0.1 * stunden)) };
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
  if (!s || !(s.version === VERSION || s.version === 1)) throw new Error('Dieser Spielstand passt nicht zu dieser Version.');
  return migriere(s);
}
