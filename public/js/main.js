// Steuerung der Oberfläche: Startseite, Modi, Gebietsauswahl, Spiel mit Werkzeugen, Tagesablauf, Dialoge.

import {
  neuesSpiel, setzeEingang, baueLift, bauePiste, baueGebaeude, reisseAb, liftVorschau, pistenVorschau,
  einrasten, erwarteteGaeste, tagesKosten, pistenKm, datumText, euro, LIFT_TYPEN, GEBAEUDE, WETTER,
  ABRISS_ERSTATTUNG, SAISON_TAGE, knotenById, stufe, stufenFortschritt, STUFEN, FREISCHALTUNG, freigeschaltet,
  istSandbox, aufruestVorschau, ruesteAuf, nimmKredit, tilgeKredit, kreditRahmen, KREDIT_ZINS_TAG, offlineErtrag,
  parkplaetze, PISTE_PFLEGE_PRO_METER, parkplatzVoll, serialisiere, deserialisiere,
} from './game.js';
import { starteTag, schritt, beendeTag, aktualisiereNetz, uhrzeit, anzahlAufDemBerg } from './sim.js';
import { SCHWIERIGKEITEN, glaetteStrich, pistenAbschnitte } from './terrain.js';
import { ladeGelaende, QUELLE } from './kacheln.js';
import { Auswahl, VORSCHLAEGE } from './auswahl.js';
import { Zeichner } from './render.js';
import { Ansicht3D } from './ansicht3d.js';
import { SZENARIEN, szenarioById, szenarioStand, ERFOLGE, pruefeErfolge } from './ziele.js';
import { Effekte } from './effekte.js';
import { klang, tonAn, setzeTon } from './ton.js';
import * as speicher from './speicher.js';
import { symbol, fuelleSymbole } from './symbole.js';
import { erstelleFahrmodus, zeitText } from './fahrmodus.js';

const $ = (id) => document.getElementById(id);
/** Sichtbar im Menü, damit man prüfen kann, ob die neue Version geladen ist. */
const VERSION_TEXT = 'Version 0.9.1 · Sonnenschatten, Fahrer steht auf dem Boden';
const SPIELSEKUNDEN_PRO_SEKUNDE = 120; // bei Tempo 1 dauert ein Tag vier Minuten

const km = (m) => `${(m / 1000).toLocaleString('de-DE', { maximumFractionDigits: 2 })} km`;
const meter = (m) => `${Math.round(m).toLocaleString('de-DE')} m`;
const prozent = (x) => `${Math.round(x)} %`;
/** Kurze Geldanzeige für die Leiste: ab einer Million in Mio. */
const kurzEuro = (x) => (Math.abs(x) >= 1e6 ? `${(x / 1e6).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Mio. €` : euro(x));

function esc(t) {
  return String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function zeige(id) {
  for (const s of document.querySelectorAll('.bildschirm')) s.classList.toggle('aktiv', s.id === id);
}

function meldung(text, art = 'info') {
  const m = $('meldung');
  m.textContent = text;
  m.className = `meldung sichtbar ${art}`;
  clearTimeout(meldung.t);
  meldung.t = setTimeout(() => (m.className = 'meldung'), 3500);
  if (art === 'fehler') klang.fehler();
}

function zeigeDialog(id, html) {
  const d = $(id);
  if (html !== undefined) d.innerHTML = html;
  if (!d.open) d.showModal();
  return d;
}

// ---------- Einstellungen ----------

const OPTIONEN_KEY = 'skiresort:optionen';
const BERUEHRUNG = matchMedia('(pointer: coarse)').matches;
const optionen = { tiltShift: !BERUEHRUNG, tageslicht: true, wetter: true, hoehenlinien: true, kurzbericht: false, schatten: true, ...JSON.parse(localStorage.getItem(OPTIONEN_KEY) || '{}') };

function speichereOptionen() {
  localStorage.setItem(OPTIONEN_KEY, JSON.stringify(optionen));
}

// ---------- Tooltips (Maus: Hover, Touch: langes Drücken) ----------

const tooltip = $('tooltip');
let tooltipTimer = null;

function zeigeTooltip(el) {
  const text = el.dataset.tip;
  if (!text) return;
  tooltip.textContent = text;
  tooltip.classList.add('sichtbar');
  const r = el.getBoundingClientRect();
  const tr = tooltip.getBoundingClientRect();
  let x = r.left + r.width / 2 - tr.width / 2;
  let y = r.bottom + 8;
  if (y + tr.height > window.innerHeight - 4) y = r.top - tr.height - 8;
  if (r.left < 120 && r.height > 40 && window.innerWidth > 820) {
    x = r.right + 8;
    y = r.top + r.height / 2 - tr.height / 2;
  }
  tooltip.style.left = `${Math.max(4, Math.min(window.innerWidth - tr.width - 4, x))}px`;
  tooltip.style.top = `${Math.max(4, y)}px`;
}

function versteckeTooltip() {
  clearTimeout(tooltipTimer);
  tooltip.classList.remove('sichtbar');
}

document.addEventListener('pointerover', (e) => {
  const el = e.target.closest?.('[data-tip]');
  if (el && e.pointerType === 'mouse') {
    clearTimeout(tooltipTimer);
    tooltipTimer = setTimeout(() => zeigeTooltip(el), 350);
  }
});
document.addEventListener('pointerout', (e) => {
  if (e.target.closest?.('[data-tip]')) versteckeTooltip();
});
document.addEventListener('pointerdown', (e) => {
  versteckeTooltip();
  const el = e.target.closest?.('[data-tip]');
  if (el && e.pointerType !== 'mouse') tooltipTimer = setTimeout(() => zeigeTooltip(el), 450);
});
document.addEventListener('pointerup', () => {
  clearTimeout(tooltipTimer);
  setTimeout(() => tooltip.classList.remove('sichtbar'), 1400);
});

// ---------- Startseite mit Schneefall ----------

const startSchnee = new Effekte();
function startAnimation(dt) {
  const c = $('start-schnee');
  if (!$('start').classList.contains('aktiv')) return;
  const dpr = window.devicePixelRatio || 1;
  if (c.width !== c.clientWidth * dpr) {
    c.width = c.clientWidth * dpr;
    c.height = c.clientHeight * dpr;
  }
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, c.clientWidth, c.clientHeight);
  startSchnee.zeit += dt;
  startSchnee.zeichneSchnee(ctx, c.clientWidth, c.clientHeight, dt, 0.35, 12, 'rgba(140, 155, 185, 0.35)');
}

const MODUS_NAME = { karriere: 'Karriere', sandbox: 'Sandkasten', szenario: 'Szenario' };

function zeigeStart() {
  const liste = speicher.liste();
  $('spiele-titel').hidden = liste.length === 0;
  $('spielliste').innerHTML = liste
    .map(
      (e) => `<li>
        <div><b>${esc(e.name)}</b><br>
        <span class="leise">${MODUS_NAME[e.modus || 'karriere']} · Tag ${e.tag}${e.saison > 1 ? `, Saison ${e.saison}` : ''}</span></div>
        <div class="zeile">
          <button data-loeschen="${esc(e.id)}" class="loeschen" data-tip="Löschen">${symbol('abriss')}</button>
          <button data-laden="${esc(e.id)}" class="primaer">Weiterspielen</button>
        </div>
      </li>`,
    )
    .join('');
  zeige('start');
}

$('spielliste').addEventListener('click', (e) => {
  const laden = e.target.closest('[data-laden]');
  const loeschen = e.target.closest('[data-loeschen]');
  if (laden) {
    try {
      starteSpiel(speicher.lade(laden.dataset.laden), false);
    } catch (err) {
      meldung(err.message, 'fehler');
    }
  } else if (loeschen && confirm('Dieses Skigebiet wirklich löschen?')) {
    speicher.loesche(loeschen.dataset.loeschen);
    zeigeStart();
  }
});

let gewaehlterModus = 'karriere';
document.querySelector('.modi').addEventListener('click', (e) => {
  const b = e.target.closest('[data-modus]');
  if (!b) return;
  klang.klick();
  if (b.dataset.modus === 'szenarien') return zeigeSzenarien();
  gewaehlterModus = b.dataset.modus;
  zeigeAuswahl();
});

// ---------- Szenarien ----------

function besteSterne() {
  return JSON.parse(localStorage.getItem('skiresort:sterne') || '{}');
}

function merkeSterne(id, sterne) {
  const alle = besteSterne();
  if ((alle[id] || 0) < sterne) {
    alle[id] = sterne;
    localStorage.setItem('skiresort:sterne', JSON.stringify(alle));
  }
}

function sterneText(n, von = 3, gross = false) {
  let html = '';
  for (let i = 0; i < von; i++) html += i < n ? symbol('sternVoll') : symbol('stern', 'leer');
  return `<span class="sterne${gross ? ' gross' : ''}">${html}</span>`;
}

function zeigeSzenarien() {
  const sterne = besteSterne();
  $('szenario-liste').innerHTML = SZENARIEN.map(
    (sz) => `<button class="szenario" data-szenario="${sz.id}">
      ${sterneText(sterne[sz.id] || 0)}
      <b>${esc(sz.name)}</b>
      <span>${esc(sz.text)}</span>
      <span>${sz.tage} Tage · ${(sz.groesse / 1000).toLocaleString('de-DE')} km</span>
    </button>`,
  ).join('');
  zeige('szenarien');
}

$('szenarien-zurueck').addEventListener('click', zeigeStart);
$('szenario-liste').addEventListener('click', (e) => {
  const b = e.target.closest('[data-szenario]');
  if (!b) return;
  const sz = szenarioById(b.dataset.szenario);
  starteSpiel(neuesSpiel({ name: sz.name, mitte: sz.mitte, groesse: sz.groesse, modus: 'szenario', szenario: sz.id, geld: sz.startgeld }), true);
});

// ---------- Gebietsauswahl ----------

let auswahl = null;

function zeigeAuswahl() {
  zeige('auswahl');
  if (!auswahl) {
    auswahl = new Auswahl($('auswahl-karte'), { beiAenderung: aktualisiereAuswahl });
    auswahl.groesse = Number($('groesse').value);
    $('vorschlaege').innerHTML = VORSCHLAEGE.map((v, i) => `<button class="chip" data-vorschlag="${i}">${esc(v.name)}</button>`).join('');
    $('quelle-text').textContent = QUELLE;
  }
  auswahl.zeichne();
  aktualisiereAuswahl();
}

function aktualisiereAuswahl() {
  const bereit = auswahl.bereit();
  $('hier-bauen').disabled = !bereit;
  $('auswahl-hinweis').textContent = bereit ? 'Ein Tal für den Eingang und viele Höhenmeter machen ein gutes Gebiet.' : 'Zoome näher heran, bis das Quadrat dein Gebiet umrahmt.';
}

$('vorschlaege').addEventListener('click', (e) => {
  const b = e.target.closest('[data-vorschlag]');
  if (!b) return;
  const v = VORSCHLAEGE[Number(b.dataset.vorschlag)];
  auswahl.setze(v.lon, v.lat, auswahl.passenderZoom());
  $('name').value = `Skigebiet ${v.name.split(' ')[0]}`;
});


$('suche').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = $('suche-text').value.trim();
  if (!q) return;
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=de&q=${encodeURIComponent(q)}`);
    const daten = await r.json();
    if (!daten.length) return meldung('Nichts gefunden. Versuche einen anderen Namen.', 'fehler');
    auswahl.setze(Number(daten[0].lon), Number(daten[0].lat), auswahl.passenderZoom());
  } catch {
    meldung('Die Suche ist gerade nicht erreichbar. Gib die Koordinaten ein.', 'fehler');
  }
});

$('groesse').addEventListener('input', () => {
  const g = Number($('groesse').value);
  $('groesse-text').textContent = `${(g / 1000).toLocaleString('de-DE')} × ${(g / 1000).toLocaleString('de-DE')} km`;
  auswahl.groesse = g;
  // Bei einer bereits nahen Ansicht die Karte so zoomen, dass das Gebiet gut hineinpasst.
  if (auswahl.bereit() || auswahl.zoom > 9) auswahl.setze(auswahl.lon, auswahl.lat, auswahl.passenderZoom());
  else auswahl.zeichne();
});

$('auswahl-zurueck').addEventListener('click', zeigeStart);

$('hier-bauen').addEventListener('click', () => {
  const state = neuesSpiel({
    name: $('name').value.trim() || 'Mein Skigebiet',
    mitte: { lon: auswahl.lon, lat: auswahl.lat },
    groesse: auswahl.groesse,
    n: aufloesungFuer(auswahl.groesse),
    modus: gewaehlterModus,
  });
  starteSpiel(state, true);
});

/** Rasterpunkte des Höhenmodells: große Gebiete bekommen ein feineres Raster. */
function aufloesungFuer(groesse) {
  return Math.min(512, Math.max(256, Math.round(groesse / 16 / 32) * 32));
}

// ---------- Spiel ----------

const zeichner = new Zeichner($('karte'));
Object.assign(zeichner.optionen, optionen);
let ansicht3d = null;
let ansicht = zeichner; // aktive Ansicht: 2D-Karte oder 3D

function wechsleAnsicht(dreiD) {
  if (dreiD && !ansicht3d) {
    try {
      ansicht3d = new Ansicht3D($('karte3d'), $('karte3d-overlay'));
      Object.assign(ansicht3d.optionen, optionen);
    } catch (err) {
      meldung(`3D ist hier nicht verfügbar: ${err.message}`, 'fehler');
      return;
    }
  }
  ansicht = dreiD ? ansicht3d : zeichner;
  $('karte').hidden = dreiD;
  $('karte3d').hidden = !dreiD;
  $('karte3d-overlay').hidden = !dreiD;
  $('kamera-knoepfe').hidden = !dreiD;
  $('ansicht-regler-box').hidden = !dreiD;
  if (dreiD) ansicht3d.setzeMischung(Number($('ansicht-regler').value) / 100);
  localStorage.setItem('skiresort:ansicht', dreiD ? '3d' : '2d');
  if (spiel) {
    requestAnimationFrame(() => {
      if (dreiD && ansicht3d.gel !== spiel.gel) ansicht3d.setzeGelaende(spiel.gel);
    });
  }
}

// Regler: stufenlos von der flachen Karte (links) bis zum vollen 3D-Gelände (rechts)
const MISCHUNG_KEY = 'skiresort:mischung';
$('ansicht-regler').value = localStorage.getItem(MISCHUNG_KEY) ?? 100;
$('ansicht-regler').addEventListener('input', () => {
  if (ansicht3d) ansicht3d.setzeMischung(Number($('ansicht-regler').value) / 100);
  localStorage.setItem(MISCHUNG_KEY, $('ansicht-regler').value);
});

$('kamera-knoepfe').addEventListener('click', (e) => {
  const b = e.target.closest('[data-kamera]');
  if (!b || !ansicht3d) return;
  klang.klick();
  const k = ansicht3d.kamera;
  const was = b.dataset.kamera;
  if (was === 'links') ansicht3d.fliege({ gier: k.gier - Math.PI / 4 }, 0.5);
  else if (was === 'rechts') ansicht3d.fliege({ gier: k.gier + Math.PI / 4 }, 0.5);
  else if (was === 'hoch') ansicht3d.fliege({ neigung: Math.min(1.45, k.neigung + 0.25) }, 0.4);
  else if (was === 'flach') ansicht3d.fliege({ neigung: Math.max(0.15, k.neigung - 0.25) }, 0.4);
  else if (was === 'iso') {
    ansicht3d.setzeIso(!k.ortho);
    b.classList.toggle('an', k.ortho);
  }
});
let spiel = null; // { state, gel, tag, tempo, letztesTempo, werkzeug, punkte, zeiger, auswahl, vorschau }

async function starteSpiel(state, neu) {
  zeige('laden');
  $('laden-balken').style.width = '0%';
  $('laden-text').textContent = state.name;
  let gel;
  try {
    gel = await ladeGelaende(state, (anteil) => ($('laden-balken').style.width = `${Math.round(anteil * 100)}%`));
  } catch (err) {
    meldung(`Gelände konnte nicht geladen werden: ${err.message}`, 'fehler');
    zeigeStart();
    return;
  }
  const offline = neu ? { betrag: 0 } : offlineErtrag(state);
  const fortgesetzt = neu ? null : speicher.ladeTag(state);
  spiel = {
    state, gel, tag: fortgesetzt || starteTag(state), tempo: 0, rueck: [], letztesTempo: 1, werkzeug: 'ansehen',
    punkte: [], zeiger: null, auswahl: null, vorschau: null, stufe: stufe(state),
    beiGeld: () => {
      if (spiel.tempo <= 4 && performance.now() - (spiel.letzteKasse || 0) > 900) {
        spiel.letzteKasse = performance.now();
        klang.kasse();
      }
    },
  };
  zeige('spiel');
  zeichner.setzeGelaende(gel);
  wechsleAnsicht(true);
  if (ansicht === ansicht3d) ansicht3d.setzeGelaende(gel);
  $('spiel-name').textContent = state.name;
  $('preis').value = state.preis;
  document.body.classList.toggle('sandkasten', istSandbox(state));
  waehleWerkzeug(state.eingang === null ? 'eingang' : 'ansehen');
  setzeTempo(0);
  if (gel.max - gel.min < 150) meldung('Hier ist es ziemlich flach.', 'info');
  else if (fortgesetzt) meldung(`Der Skitag geht weiter: ${uhrzeit(fortgesetzt.zeit)} Uhr.`, 'ok');
  if (offline.betrag > 0) {
    state.geld += offline.betrag;
    zeigeDialog('hinweis-dialog', `<h2>Willkommen zurück!</h2>
      <p>Während du ${offline.stunden.toLocaleString('de-DE', { maximumFractionDigits: 1 })} Stunden weg warst, hat dein Skigebiet weiterverdient:</p>
      <p class="riesig plus">+${euro(offline.betrag)}</p>
      <button class="gross primaer" data-schliessen>Weiter</button>`);
    klang.erfolg();
  }
  state.zuletzt = Date.now();
  speichereSpiel(true);
  speicher.bitteUmDauerhaftenSpeicher();
  if (neu && state.modus === 'szenario') zeigeSzenarioStart();
  else if (neu && localStorage.getItem('skiresort:tutorial-fertig') !== 'ja') starteTutorial();
  else if (neu) zeigeDialog('hilfe');
  aktualisiereWerkzeuge();
  letzteZeit = performance.now();
}

function zeigeSzenarioStart() {
  const stand = szenarioStand(spiel.state);
  zeigeDialog('hinweis-dialog', `<h2>${esc(stand.szenario.name)}</h2>
    <p>${esc(stand.szenario.text)}</p>
    <p class="leise klein">${stand.szenario.tage} Tage · ${euro(spiel.state.geld)} · ein Stern pro Ziel</p>
    <ul class="hinweise">${stand.ziele.map((z) => `<li>${esc(z.text)}</li>`).join('')}</ul>
    <button class="gross primaer" data-schliessen>Los geht's</button>`);
}

function setzeTempo(t) {
  if (!spiel) return;
  if (t > 0) spiel.letztesTempo = t;
  spiel.tempo = t;
  for (const b of document.querySelectorAll('[data-tempo]')) b.classList.toggle('an', Number(b.dataset.tempo) === t);
  if (t > 0) tutorialEreignis('tempo');
}

document.querySelector('.tempo').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tempo]');
  if (b) {
    klang.klick();
    setzeTempo(Number(b.dataset.tempo));
  }
});

const LIFTE = Object.keys(LIFT_TYPEN);
const GEBAEUDE_WERKZEUGE = Object.keys(GEBAEUDE);

const GRUPPEN = { lift: Object.keys(LIFT_TYPEN), gebaeude: Object.keys(GEBAEUDE) };

function aktualisiereWerkzeuge() {
  for (const b of document.querySelectorAll('[data-werkzeug]')) {
    const w = b.dataset.werkzeug;
    const frei = freigeschaltet(spiel.state, w);
    b.classList.toggle('gesperrt', !frei);
    if (frei) delete b.dataset.stufe;
    else b.dataset.stufe = `ab Stufe ${FREISCHALTUNG[w]}`;
  }
}

function zeigeAusklapp(gruppe) {
  for (const a of document.querySelectorAll('.ausklapp')) a.hidden = a.dataset.fuer !== gruppe || !a.hidden;
}

function waehleWerkzeug(w) {
  if (!freigeschaltet(spiel.state, w)) {
    meldung(`Wird ab Stufe ${FREISCHALTUNG[w]} freigeschaltet. Mehr Gäste bringen dich weiter.`, 'fehler');
    return;
  }
  spiel.werkzeug = w;
  spiel.punkte = [];
  spiel.vorschau = null;
  if (w !== 'ansehen' && w !== 'abriss') spiel.auswahl = null;
  for (const b of document.querySelectorAll('[data-werkzeug]')) b.classList.toggle('an', b.dataset.werkzeug === w);
  for (const b of document.querySelectorAll('[data-gruppe]')) b.classList.toggle('an', GRUPPEN[b.dataset.gruppe].includes(w));
  const knopf = document.querySelector(`#werkzeuge [data-werkzeug="${w}"]`) || [...document.querySelectorAll('[data-gruppe]')].find((b) => GRUPPEN[b.dataset.gruppe].includes(w));
  if (knopf) {
    knopf.classList.remove('hupf');
    void knopf.offsetWidth; // Animation neu starten
    knopf.classList.add('hupf');
  }
  for (const a of document.querySelectorAll('.ausklapp')) a.hidden = true;
  oeffneBlatt(w !== 'ansehen');
  zeigeInfo();
}

$('werkzeuge').addEventListener('click', (e) => {
  const g = e.target.closest('[data-gruppe]');
  if (g) {
    klang.klick();
    zeigeAusklapp(g.dataset.gruppe);
    return;
  }
  const b = e.target.closest('[data-werkzeug]');
  if (b) {
    klang.klick();
    waehleWerkzeug(b.dataset.werkzeug);
  }
});
for (const a of document.querySelectorAll('.ausklapp')) {
  a.addEventListener('click', (e) => {
    const b = e.target.closest('[data-werkzeug]');
    if (!b) return;
    klang.klick();
    waehleWerkzeug(b.dataset.werkzeug);
  });
}

$('uebersicht-knopf').addEventListener('click', () => {
  klang.klick();
  zeigeStatistik();
  zeigeDialog('uebersicht');
});

$('preis').addEventListener('input', () => {
  spiel.state.preis = Number($('preis').value);
  zeigeStatistik();
});

$('einpassen').addEventListener('click', () => {
  if (ansicht === ansicht3d) return ansicht3d.einpassen();
  const g = spiel.gel.groesse;
  const c = $('karte');
  zeichner.fliegeZu({ x: g / 2, y: g / 2 }, (Math.min(c.clientWidth, c.clientHeight) / g) * 0.95);
});

// Bottom Sheet auf schmalen Bildschirmen
function oeffneBlatt(offen) {
  $('seite').classList.toggle('offen', offen);
}
$('griff').addEventListener('click', () => $('seite').classList.toggle('offen'));

// ----- Eingaben auf der Karte -----

const zeiger = new Map();
let zieht = false;
const karte = document.querySelector('.karten-rahmen');

function lokal(e) {
  const r = karte.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

karte.addEventListener('contextmenu', (e) => e.preventDefault());
karte.addEventListener('pointerdown', (e) => {
  for (const a of document.querySelectorAll('.ausklapp')) a.hidden = true;
  try {
    karte.setPointerCapture(e.pointerId);
  } catch {
    // manche Geräte erlauben das nicht; dann ohne
  }
  const p = lokal(e);
  zeiger.set(e.pointerId, { ...p, start: p, drehen: e.button === 2 || e.altKey || e.ctrlKey, schieben: e.button === 1 });
  zieht = false;
  // Pistenwerkzeug: mit einem Finger bzw. der linken Maustaste wird gezeichnet.
  if (spiel && istLiftWerkzeug(spiel.werkzeug) && e.button === 0 && zeiger.size === 1 && spiel.punkte.length !== 1 && !e.altKey && !e.ctrlKey) {
    // Lift: an der Talstation drücken und zur Bergstation ziehen (oder zweimal tippen)
    const w = ansicht.zuWelt(p.x, p.y);
    spiel.liftZug = { id: e.pointerId, start: p };
    spiel.punkte = [w];
    spiel.zeiger = w;
    berechneVorschau();
  } else if (spiel?.werkzeug === 'piste' && e.button === 0 && zeiger.size === 1 && !e.altKey && !e.ctrlKey) {
    const w = ansicht.zuWelt(p.x, p.y);
    spiel.strich = { id: e.pointerId, roh: [w], letzter: p };
    spiel.punkte = [w];
    berechneVorschau();
  } else if (spiel?.strich) {
    // Zweiter Finger: Zeichnen abbrechen, stattdessen zoomen und verschieben
    spiel.strich = null;
    spiel.punkte = [];
    berechneVorschau();
  }
});

karte.addEventListener('pointermove', (e) => {
  if (!spiel) return;
  const p = lokal(e);
  const alt = zeiger.get(e.pointerId);
  if (alt && spiel.liftZug && spiel.liftZug.id === e.pointerId) {
    zeiger.set(e.pointerId, { ...alt, x: p.x, y: p.y });
    if (Math.hypot(p.x - spiel.liftZug.start.x, p.y - spiel.liftZug.start.y) > 10) zieht = true;
    spiel.zeiger = ansicht.zuWelt(p.x, p.y);
    berechneVorschau();
    return;
  }
  if (spiel.liftZug && zeiger.size > 1) spiel.liftZug = null;
  if (alt && spiel.strich && spiel.strich.id === e.pointerId) {
    zeiger.set(e.pointerId, { ...alt, x: p.x, y: p.y });
    zieht = true;
    const st = spiel.strich;
    if (Math.hypot(p.x - st.letzter.x, p.y - st.letzter.y) >= 4) {
      st.letzter = p;
      st.roh.push(ansicht.zuWelt(p.x, p.y));
      spiel.punkte = glaetteStrich(st.roh, 4);
      berechneVorschau();
    }
    return;
  }
  if (alt) {
    if (zeiger.size === 2) {
      const [a, b] = [...zeiger.values()];
      const vorher = Math.hypot(a.x - b.x, a.y - b.y);
      zeiger.set(e.pointerId, { ...alt, x: p.x, y: p.y });
      const [a2, b2] = [...zeiger.values()];
      const nachher = Math.hypot(a2.x - b2.x, a2.y - b2.y);
      if (vorher > 0) ansicht.zoome(nachher / vorher, (a2.x + b2.x) / 2, (a2.y + b2.y) / 2);
      // Mittelpunkt der zwei Finger verschiebt die Karte
      ansicht.verschiebe(((a2.x + b2.x) - (a.x + b.x)) / 2, ((a2.y + b2.y) - (a.y + b.y)) / 2);
      if (ansicht === ansicht3d) {
        // Zwei Finger drehen die Kamera
        const w1 = Math.atan2(b.y - a.y, b.x - a.x);
        const w2 = Math.atan2(b2.y - a2.y, b2.x - a2.x);
        ansicht3d.drehe(w2 - w1);
      }
      zieht = true;
      return;
    }
    if (Math.hypot(p.x - alt.start.x, p.y - alt.start.y) > 6) zieht = true;
    if (zieht && alt.drehen && ansicht === ansicht3d) ansicht3d.drehe((p.x - alt.x) * 0.008, (p.y - alt.y) * 0.006);
    else if (zieht) ansicht.verschiebe(p.x - alt.x, p.y - alt.y);
    zeiger.set(e.pointerId, { ...alt, x: p.x, y: p.y });
  }
  if (e.pointerType === 'mouse') {
    spiel.zeiger = ansicht.zuWelt(p.x, p.y);
    berechneVorschau();
  }
});

function pointerEnde(e) {
  const war = zeiger.get(e.pointerId);
  zeiger.delete(e.pointerId);
  if (spiel?.strich && spiel.strich.id === e.pointerId) {
    const roh = spiel.strich.roh;
    spiel.strich = null;
    spiel.punkte = roh.length >= 3 ? glaetteStrich(roh, 6) : [];
    if (spiel.punkte.length >= 2) klang.punkt();
    else meldung('Gedrückt halten und die Piste hangabwärts ziehen.');
    berechneVorschau();
    zeigeInfo();
    return;
  }
  if (spiel?.liftZug && spiel.liftZug.id === e.pointerId) {
    const p = lokal(e);
    spiel.liftZug = null;
    klang.punkt();
    if (zieht) spiel.punkte = [spiel.punkte[0], ansicht.zuWelt(p.x, p.y)];
    berechneVorschau();
    zeigeInfo();
    return;
  }
  if (!spiel || !war || zieht || zeiger.size > 0) return;
  const p = lokal(e);
  // Doppelt tippen zoomt heran
  const jetzt = performance.now();
  const letzter = pointerEnde.letzterTipp;
  pointerEnde.letzterTipp = { zeit: jetzt, x: p.x, y: p.y };
  if (spiel.werkzeug === 'ansehen' && letzter && jetzt - letzter.zeit < 320 && Math.hypot(p.x - letzter.x, p.y - letzter.y) < 30) {
    pointerEnde.letzterTipp = null;
    ansicht.zoomeWeich(2.2, p.x, p.y);
    return;
  }
  klick(ansicht.zuWelt(p.x, p.y), p);
}
karte.addEventListener('pointerup', pointerEnde);
karte.addEventListener('pointercancel', (e) => {
  zeiger.delete(e.pointerId);
  if (spiel) {
    spiel.strich = null;
    spiel.liftZug = null;
  }
});
karte.addEventListener('pointerleave', () => {
  if (spiel) {
    spiel.zeiger = null;
    berechneVorschau();
  }
});
karte.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const p = lokal(e);
    // Gleichmäßig und fein: Trackpads liefern viele kleine Schritte, Mausräder wenige große.
    const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    // Zwei-Finger-Zoom auf dem Trackpad kommt als Mausrad mit Strg und braucht mehr Wirkung
    const staerke = e.ctrlKey ? 0.008 : 0.0015;
    const faktor = Math.exp(Math.max(-0.3, Math.min(0.3, -dy * staerke)));
    ansicht.zoomeWeich(faktor, p.x, p.y);
  },
  { passive: false },
);

window.addEventListener('keydown', (e) => {
  if (!spiel || fahrmodus.aktiv || !$('spiel').classList.contains('aktiv') || e.target.matches('input') || document.querySelector('dialog[open]')) return;
  const mitte = () => [karte.clientWidth / 2, karte.clientHeight / 2];
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    return rueckgaengig();
  }
  if (e.key === '+' || e.key === '=') return ansicht.zoomeWeich(1.35, ...mitte());
  if (e.key === '-' || e.key === '_') return ansicht.zoomeWeich(1 / 1.35, ...mitte());
  const pfeile = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key];
  if (pfeile) {
    e.preventDefault();
    return ansicht.verschiebe(...pfeile);
  }
  if (e.key === 'Escape') waehleWerkzeug('ansehen');
  else if (e.key === 'Enter') aktion('bauen');
  else if (e.key === 'Backspace') aktion('punkt-zurueck');
  else if (e.key === ' ') {
    e.preventDefault();
    setzeTempo(spiel.tempo ? 0 : spiel.letztesTempo);
  }
});

function istLiftWerkzeug(w) {
  return w in LIFT_TYPEN;
}

function effektBeiWelt(p, art = 'bauen') {
  const q = ansicht.zuBild(p);
  if (art === 'abriss') {
    ansicht.effekte.abriss(q.x, q.y);
    klang.abriss();
  } else {
    ansicht.effekte.bauen(q.x, q.y);
    klang.bauen();
  }
}

function klick(p, bild) {
  const { state, gel } = spiel;
  const w = spiel.werkzeug;
  if (w === 'ansehen' || w === 'abriss') {
    spiel.auswahl = ansicht.treffer(state, bild.x, bild.y);
    if (spiel.auswahl) {
      klang.klick();
      oeffneBlatt(true);
      if (spiel.auswahl.art === 'lift') tutorialEreignis('auswahl');
    }
    zeigeInfo();
    return;
  }
  if (w === 'eingang') {
    merkeVorher();
    const r = setzeEingang(state, gel, p);
    if (!r.ok) return meldung(r.fehler, 'fehler');
    effektBeiWelt(p);
    nachBau('Eingang gesetzt.');
    tutorialEreignis('eingang');
    waehleWerkzeug(freigeschaltet(state, 'sessellift') ? 'sessellift' : 'schlepplift');
    return;
  }
  if (GEBAEUDE_WERKZEUGE.includes(w)) {
    merkeVorher();
    const r = baueGebaeude(state, w, p);
    if (!r.ok) return meldung(r.fehler, 'fehler');
    ansicht.ploppe(`g${r.gebaeude.id}`);
    effektBeiWelt(knotenById(state, r.gebaeude.knoten));
    nachBau(`${r.gebaeude.name} eröffnet.`);
    return;
  }
  if (w === 'piste') return; // Pisten werden gezeichnet, nicht getippt
  klang.punkt();
  if (istLiftWerkzeug(w)) {
    if (spiel.punkte.length < 2) spiel.punkte.push(p);
    else spiel.punkte[1] = p;
  }
  berechneVorschau();
  zeigeInfo();
}

function berechneVorschau() {
  const { state, gel } = spiel;
  const w = spiel.werkzeug;
  const pts = [...spiel.punkte];
  const mitZeiger = spiel.zeiger && istLiftWerkzeug(w) && pts.length === 1;
  if (mitZeiger) pts.push(spiel.zeiger);
  spiel.einrasten = null;
  if (spiel.zeiger && w !== 'ansehen' && w !== 'abriss' && !(w === 'piste' && spiel.strich)) {
    const s = einrasten(state, spiel.zeiger);
    if (s.knoten !== null) spiel.einrasten = s;
  }
  if (istLiftWerkzeug(w) && pts.length === 2) spiel.vorschau = { art: 'lift', ...liftVorschau(state, gel, w, pts[0], pts[1]) };
  else if (w === 'piste' && spiel.strich && pts.length >= 2) spiel.vorschau = { art: 'piste', punkte: pts, schwierigkeit: 'blau', fehler: null, zeichnet: true, abschnitte: pistenAbschnitte(gel, pts) };
  else if (w === 'piste' && pts.length >= 2) {
    const v = pistenVorschau(state, gel, pts);
    spiel.vorschau = { art: 'piste', ...v, abschnitte: v.punkte ? pistenAbschnitte(gel, v.punkte) : null };
  }
  else if (w === 'piste' && pts.length === 1) spiel.vorschau = { art: 'piste', punkte: pts, schwierigkeit: 'blau', fehler: null };
  else spiel.vorschau = null;
}

/** Vor einer Bauaktion den Stand merken, damit sie rückgängig gemacht werden kann. */
function merkeVorher() {
  spiel.vorher = serialisiere(spiel.state);
}

function rueckgaengig() {
  if (!spiel?.rueck.length) return meldung('Nichts zum Rückgängigmachen.');
  const neu = deserialisiere(spiel.rueck.pop());
  neu.preis = spiel.state.preis;
  spiel.state = neu;
  if (spiel.tag) aktualisiereNetz(neu, spiel.tag);
  spiel.auswahl = null;
  spiel.punkte = [];
  berechneVorschau();
  speichereSpiel(true);
  klang.abriss();
  meldung('Rückgängig gemacht.', 'ok');
  aktualisiereRueck();
  zeigeInfo();
}

function aktualisiereRueck() {
  $('rueckgaengig').disabled = !spiel?.rueck.length;
}

$('rueckgaengig').addEventListener('click', rueckgaengig);

function nachBau(text) {
  const { state } = spiel;
  if (spiel.vorher) {
    spiel.rueck.push(spiel.vorher);
    if (spiel.rueck.length > 30) spiel.rueck.shift();
    spiel.vorher = null;
    aktualisiereRueck();
  }
  if (navigator.vibrate) navigator.vibrate(12);
  if (spiel.tag) aktualisiereNetz(state, spiel.tag);
  spiel.punkte = [];
  berechneVorschau();
  speichereSpiel(true);
  meldung(text, 'ok');
  pruefeFortschritt();
  zeigeInfo();
  pulsiere('geld-box');
}

/** Spielstand samt laufendem Tag sichern; ein kleines Häkchen zeigt, dass es geklappt hat. */
function speichereSpiel(still = false) {
  if (!spiel) return;
  spiel.state.zuletzt = Date.now();
  const ok = speicher.speichere(spiel.state, spiel.tag);
  if (!ok) {
    if (!speichereSpiel.gewarnt) meldung('Speichern ist fehlgeschlagen. Exportiere den Spielstand im Menü.', 'fehler');
    speichereSpiel.gewarnt = true;
    return;
  }
  const el = $('gespeichert');
  el.classList.remove('sichtbar');
  void el.offsetWidth;
  el.classList.add('sichtbar');
  if (!still) meldung('Gespeichert.', 'ok');
}
setInterval(() => speichereSpiel(true), 20000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') speichereSpiel(true);
});
window.addEventListener('pagehide', () => speichereSpiel(true));

function pulsiere(id) {
  const el = $(id);
  el.classList.remove('puls');
  void el.offsetWidth;
  el.classList.add('puls');
}

function aktion(name) {
  const { state, gel } = spiel;
  const w = spiel.werkzeug;
  if (name === 'bauen' || name === 'abreissen' || name === 'aufruesten') merkeVorher();
  if (name === 'fahren') return starteFahrt(spiel.auswahl?.art === 'piste' ? finde(spiel.auswahl) : null);
  if (name === 'bauen') {
    if (istLiftWerkzeug(w) && spiel.punkte.length === 2) {
      const r = baueLift(state, gel, w, spiel.punkte[0], spiel.punkte[1]);
      if (!r.ok) return meldung(r.fehler, 'fehler');
      ansicht.ploppe(`l${r.lift.id}`);
      effektBeiWelt(knotenById(state, r.lift.nach));
      nachBau(`${r.lift.name} gebaut.`);
      tutorialEreignis('lift');
      if (!state.pisten.length) waehleWerkzeug('piste');
    } else if (w === 'piste' && spiel.punkte.length >= 2) {
      const r = bauePiste(state, gel, spiel.punkte);
      if (!r.ok) return meldung(r.fehler, 'fehler');
      ansicht.ploppe(`p${r.piste.id}`);
      effektBeiWelt(r.piste.punkte[Math.floor(r.piste.punkte.length / 2)]);
      nachBau(`${r.piste.name} eröffnet.`);
      tutorialEreignis('piste');
    }
  } else if (name === 'punkt-zurueck') {
    spiel.punkte.pop();
    berechneVorschau();
    zeigeInfo();
  } else if (name === 'abbrechen') {
    spiel.punkte = [];
    berechneVorschau();
    zeigeInfo();
  } else if (name === 'abreissen' && spiel.auswahl) {
    const ding = finde(spiel.auswahl);
    const ort = ortVon(spiel.auswahl, ding);
    const r = reisseAb(state, spiel.auswahl.art, spiel.auswahl.id);
    if (!r.ok) return meldung(r.fehler, 'fehler');
    if (ort) effektBeiWelt(ort, 'abriss');
    spiel.auswahl = null;
    nachBau(`Abgerissen. ${euro(r.erstattung)} zurück.`);
  } else if (name === 'aufruesten' && spiel.auswahl?.art === 'lift') {
    const r = ruesteAuf(state, spiel.auswahl.id);
    if (!r.ok) return meldung(r.fehler, 'fehler');
    ansicht.ploppe(`l${r.lift.id}`);
    effektBeiWelt(knotenById(state, r.lift.nach));
    nachBau(`${r.lift.name} ist jetzt ein ${LIFT_TYPEN[r.lift.typ].name}.`);
  } else if (name === 'umbenennen' && spiel.auswahl) {
    const ding = finde(spiel.auswahl);
    const neu = prompt('Neuer Name:', ding?.name);
    if (ding && neu && neu.trim()) {
      ding.name = neu.trim().slice(0, 30);
      speichereSpiel(true);
      zeigeInfo();
    }
  } else if (name === 'fahren' && spiel.auswahl?.art === 'piste') {
    starteFahrt(finde(spiel.auswahl));
  } else if (name === 'hinfliegen' && spiel.auswahl) {
    const ort = ortVon(spiel.auswahl, finde(spiel.auswahl));
    if (ort) ansicht.fliegeZu(ort, Math.max(ansicht.skala, 0.6));
  }
}

function ortVon(a, ding) {
  if (!ding) return null;
  const s = spiel.state;
  if (a.art === 'lift') {
    const v = knotenById(s, ding.von);
    const n = knotenById(s, ding.nach);
    return { x: (v.x + n.x) / 2, y: (v.y + n.y) / 2 };
  }
  if (a.art === 'piste') return ding.punkte[Math.floor(ding.punkte.length / 2)];
  return knotenById(s, ding.knoten);
}

$('info').addEventListener('click', (e) => {
  const b = e.target.closest('[data-aktion]');
  if (b) aktion(b.dataset.aktion);
});

function finde(a) {
  const s = spiel.state;
  if (!a) return null;
  return { lift: s.lifte, piste: s.pisten, gebaeude: s.gebaeude }[a.art]?.find((x) => x.id === a.id) ?? null;
}

// ----- Fortschritt: Stufen, Erfolge, Szenario -----

function pruefeFortschritt() {
  const { state } = spiel;
  const neueStufe = stufe(state);
  if (state.modus === 'karriere' && neueStufe > spiel.stufe) {
    const frei = Object.entries(FREISCHALTUNG).filter(([, s]) => s === neueStufe).map(([k]) => LIFT_TYPEN[k]?.name || GEBAEUDE[k]?.name);
    feiere(`Stufe ${neueStufe}`, frei.length ? `Neu: ${frei.join(', ')}` : 'Dein Ruf eilt dir voraus.');
    aktualisiereWerkzeuge();
  }
  spiel.stufe = neueStufe;
  for (const e of pruefeErfolge(state)) feiere(e.name, e.text);
  if (state.modus === 'szenario') {
    const stand = szenarioStand(state);
    merkeSterne(state.szenario, stand.sterne);
    if (stand.sterne > (spiel.sterne ?? stand.sterne)) feiere('Ziel erreicht', `${stand.sterne} von ${stand.ziele.length} Sternen`);
    spiel.sterne = stand.sterne;
    if (stand.vorbei && !state.szenarioAbgeschlossen) {
      state.szenarioAbgeschlossen = true;
      setzeTempo(0);
      zeigeDialog('hinweis-dialog', `<h2>${stand.sterne === stand.ziele.length ? 'Geschafft' : 'Szenario beendet'}</h2>
        ${sterneText(stand.sterne, stand.ziele.length, true)}
        ${stand.ziele.map((z) => `<div class="ziel ${z.erreicht ? 'erreicht' : ''}"><span class="ziel-text">${symbol(z.erreicht ? 'haken' : 'kreuz')}${esc(z.text)}</span></div>`).join('')}
        <p class="leise klein">Du kannst hier frei weiterbauen.</p>
        <button class="gross primaer" data-schliessen>Weiterbauen</button>`);
      if (stand.sterne) ansicht.effekte.konfetti(window.innerWidth);
    }
  }
}

const feierSchlange = [];
function feiere(titel, text) {
  feierSchlange.push({ titel, text });
  if (feierSchlange.length === 1) naechsteFeier();
}
function naechsteFeier() {
  const f = feierSchlange[0];
  if (!f) return;
  ansicht.effekte.konfetti($('karte').clientWidth);
  klang.erfolg();
  const el = document.createElement('div');
  el.className = 'feier';
  el.innerHTML = `<b>${esc(f.titel)}</b><span>${esc(f.text)}</span>`;
  document.body.append(el);
  setTimeout(() => el.classList.add('weg'), 2600);
  setTimeout(() => {
    el.remove();
    feierSchlange.shift();
    naechsteFeier();
  }, 3000);
}

// ----- Tutorial -----

const TUTORIAL = [
  { ereignis: 'eingang', text: 'Setze den Eingang ins Tal. Hier kommen deine Gäste an.', ziel: '#werkzeuge [data-werkzeug="eingang"]' },
  { ereignis: 'lift', text: 'Baue einen Lift: erst die Talstation am Eingang, dann die Bergstation antippen.', ziel: '[data-gruppe="lift"]' },
  { ereignis: 'piste', text: 'Ziehe eine Piste von der Bergstation hinunter zum Eingang.', ziel: '#werkzeuge [data-werkzeug="piste"]' },
  { ereignis: 'tempo', text: 'Starte den Tag. Die ersten Gäste kommen.', ziel: '[data-tempo="1"]' },
  { ereignis: 'auswahl', text: 'Tippe deinen Lift an, um Schlange und Aufrüstung zu sehen.', ziel: '#werkzeuge [data-werkzeug="ansehen"]' },
];

function starteTutorial() {
  spiel.state.tutorial = 0;
  zeigeTutorial();
}

function zeigeTutorial() {
  const i = spiel.state.tutorial;
  document.querySelectorAll('.tutorial-ziel').forEach((el) => el.classList.remove('tutorial-ziel'));
  const schritt = TUTORIAL[i];
  $('tutorial').hidden = !schritt;
  if (!schritt) return;
  $('tutorial-text').textContent = schritt.text;
  $('tutorial-schritt').textContent = `${i + 1} / ${TUTORIAL.length}`;
  document.querySelector(schritt.ziel)?.classList.add('tutorial-ziel');
}

function tutorialEreignis(name) {
  if (!spiel) return;
  const i = spiel.state.tutorial;
  if (TUTORIAL[i]?.ereignis !== name) return;
  spiel.state.tutorial = i + 1;
  if (spiel.state.tutorial >= TUTORIAL.length) {
    localStorage.setItem('skiresort:tutorial-fertig', 'ja');
    feiere('Bereit', 'Jetzt gehört der Berg dir.');
  }
  zeigeTutorial();
}

$('tutorial-weg').addEventListener('click', () => {
  spiel.state.tutorial = 99;
  localStorage.setItem('skiresort:tutorial-fertig', 'ja');
  zeigeTutorial();
});

// ----- Seitenleiste -----

function hilfeText(w) {
  if (GEBAEUDE[w]) return GEBAEUDE[w].ort === 'eingang' ? 'Am Eingang antippen.' : 'An einer Station antippen.';
  return {
    eingang: 'Ins Tal tippen.',
    abriss: `Anlage antippen. ${Math.round(ABRISS_ERSTATTUNG * 100)} % der Kosten zurück.`,
  }[w];
}

const kenn = (werte) => `<div class="kenn">${werte.map(([wert, name]) => `<div><b>${wert}</b><span>${name}</span></div>`).join('')}</div>`;
const preisZeile = (betrag, text = 'Kosten') => `<div class="preis-zeile"><span>${text}</span><b>${euro(betrag)}</b></div>`;
const kurzMeter = (m) => (m >= 1000 ? km(m) : meter(m));

function zeigeInfo() {
  if (!spiel) return;
  const { state } = spiel;
  const w = spiel.werkzeug;
  let html = '';
  if (istLiftWerkzeug(w)) {
    const t = LIFT_TYPEN[w];
    html += `<h3>${t.name}</h3><p class="untertitel">${t.kapazitaet.toLocaleString('de-DE')} Personen pro Stunde</p>`;
    const v = spiel.punkte.length === 2 ? liftVorschau(state, spiel.gel, w, spiel.punkte[0], spiel.punkte[1]) : null;
    if (!v) html += `<p class="hinweis">${spiel.punkte.length === 0 ? 'Talstation antippen.' : 'Bergstation antippen.'}</p>`;
    else {
      html += `${kenn([[kurzMeter(v.laenge), 'Länge'], [meter(v.hoehenmeter), 'Höhe'], [`${Math.round(v.dauer / 60)} min`, 'Fahrt']])}
        ${preisZeile(v.kosten)}
        ${v.fehler ? `<p class="fehler">${esc(v.fehler)}</p>` : ''}
        <div class="zeile"><button data-aktion="abbrechen">Abbrechen</button><button data-aktion="bauen" class="primaer" ${v.fehler ? 'disabled' : ''}>Bauen</button></div>`;
    }
  } else if (w === 'piste') {
    html += '<h3>Piste</h3>';
    if (spiel.punkte.length < 2) html += '<p class="hinweis">An einer Station ansetzen und die Piste hangabwärts ziehen.</p>';
    if (spiel.punkte.length >= 2) {
      const v = pistenVorschau(state, spiel.gel, spiel.punkte);
      html += `<p class="untertitel"><span class="punkt" style="background:${SCHWIERIGKEITEN[v.schwierigkeit].farbe}"></span>${SCHWIERIGKEITEN[v.schwierigkeit].name}</p>
        ${kenn([[kurzMeter(v.laenge), 'Länge'], [meter(v.hoehenmeter), 'Höhe'], [prozent(v.gefaelleP90), 'Gefälle']])}
        ${preisZeile(v.kosten)}
        ${v.fehler ? `<p class="fehler">${esc(v.fehler)}</p>` : ''}`;
    }
    if (spiel.punkte.length) {
      html += `<div class="zeile"><button data-aktion="abbrechen">Verwerfen</button>
        ${spiel.punkte.length >= 2 ? '<button data-aktion="bauen" class="primaer">Bauen</button>' : ''}</div>`;
    }
  } else if (spiel.auswahl) {
    html += auswahlInfo();
  } else if (w !== 'ansehen') {
    const g = GEBAEUDE[w];
    const titel = { eingang: 'Eingang', abriss: 'Abreißen' }[w] || g?.name;
    html += `<h3>${titel}</h3><p class="untertitel">${hilfeText(w)}</p>${g ? preisZeile(g.kosten) : ''}`;
  }
  $('info').innerHTML = html;
  $('seite').hidden = !html;
}

function auswahlInfo() {
  const { state } = spiel;
  const a = spiel.auswahl;
  const ding = finde(a);
  if (!ding) return '';
  let html = `<h3>${esc(ding.name)}<button data-aktion="umbenennen" data-tip="Umbenennen">${symbol('stift')}</button><button data-aktion="hinfliegen" data-tip="Hinfliegen">${symbol('lupe')}</button></h3>`;
  if (a.art === 'lift') {
    const t = LIFT_TYPEN[ding.typ];
    const schlange = spiel.tag?.schlangen.get(`${ding.id}:1`)?.length ?? 0;
    const minuten = Math.round((schlange * 60) / t.kapazitaet);
    html += `<p class="untertitel">${t.name}</p>
      ${kenn([[kurzMeter(ding.laenge), 'Länge'], [meter(ding.hoehenmeter), 'Höhe'], [t.kapazitaet.toLocaleString('de-DE'), 'Pers./h']])}
      <div class="schlange">${schlange ? `${schlange} warten, etwa ${minuten} min` : 'Keine Schlange'}
        <span class="schlange-balken"><span class="${minuten > 15 ? 'voll' : ''}" style="width:${Math.min(100, minuten * 5)}%"></span></span></div>`;
    const v = aufruestVorschau(state, ding.id);
    if (v.neu) {
      const gesperrt = !freigeschaltet(state, v.neu);
      html += `<hr class="trennlinie"><div class="preis-zeile"><span>Aufrüsten: ${LIFT_TYPEN[v.neu].name}</span><b>${gesperrt ? `ab Stufe ${FREISCHALTUNG[v.neu]}` : euro(v.kosten)}</b></div>
        ${v.fehler && !gesperrt ? `<p class="fehler">${esc(v.fehler)}</p>` : ''}
        ${gesperrt ? '' : `<button data-aktion="aufruesten" class="gross primaer" ${v.fehler ? 'disabled' : ''}>Aufrüsten</button>`}`;
    }
  } else if (a.art === 'piste') {
    html += `<p class="untertitel"><span class="punkt" style="background:${SCHWIERIGKEITEN[ding.schwierigkeit].farbe}"></span>${SCHWIERIGKEITEN[ding.schwierigkeit].name}</p>
      ${kenn([[kurzMeter(ding.laenge), 'Länge'], [meter(ding.hoehenmeter), 'Höhe'], [ding.bestzeit ? zeitText(ding.bestzeit) : '–', 'Bestzeit']])}
      <button data-aktion="fahren" class="gross primaer">Selbst fahren</button>`;
  } else if (a.art === 'gebaeude') {
    const g = GEBAEUDE[ding.typ];
    html += `<p class="untertitel">${esc(g.name)} · ${euro(g.betrieb)} pro Tag</p>`;
  }
  html += `<button data-aktion="abreissen" class="gross gefahr">Abreißen</button>`;
  return html;
}

function zeigeStatistik() {
  const { state } = spiel;
  $('preis-text').textContent = euro(state.preis);
  const proFarbe = (f) => state.pisten.filter((p) => p.schwierigkeit === f).reduce((s, p) => s + p.laenge, 0);
  const kapazitaet = state.lifte.reduce((s, l) => s + LIFT_TYPEN[l.typ].kapazitaet, 0);
  const kosten = tagesKosten(state);
  const farben = ['blau', 'rot', 'schwarz'].map((f) => `<span class="punkt" style="background:${SCHWIERIGKEITEN[f].farbe}"></span>${km(proFarbe(f))}`).join(' &nbsp;');
  $('statistik').innerHTML = `${kenn([[km(pistenKm(state) * 1000), 'Pisten'], [state.lifte.length, 'Lifte'], [erwarteteGaeste(state), 'Gäste erwartet']])}
    <dl class="werte">
      <dt>Pisten</dt><dd>${farben}</dd>
      <dt>Förderleistung</dt><dd>${kapazitaet.toLocaleString('de-DE')} Pers./h</dd>
      <dt>Parkplätze</dt><dd>${parkplaetze(state).toLocaleString('de-DE')}</dd>
      <dt>Kosten pro Tag</dt><dd>${euro(kosten.summe)}</dd>
      ${state.kredit ? `<dt>Kredit</dt><dd class="minus">${euro(state.kredit)}</dd>` : ''}
      <dt>Höhe</dt><dd>${meter(spiel.gel.min)} – ${meter(spiel.gel.max)}</dd>
      <dt>Saison ${state.saison}</dt><dd>Tag ${state.tag} von ${SAISON_TAGE}</dd>
    </dl>`;
}

// ----- Ziele, Bank -----

$('ziele-knopf').addEventListener('click', () => {
  const { state } = spiel;
  let html = '<h2>Ziele</h2>';
  if (state.modus === 'szenario') {
    const st = szenarioStand(state);
    html += `${sterneText(st.sterne, st.ziele.length)}
      <p class="leise klein">${esc(st.szenario.name)} · noch ${st.tageUebrig} Tage</p>
      ${st.ziele.map((z) => `<div class="ziel ${z.erreicht ? 'erreicht' : ''}">
        <span class="ziel-text">${symbol(z.erreicht ? 'haken' : 'flagge')}${esc(z.text)}</span>
        <span class="leise">${z.aktuell.toLocaleString('de-DE')} / ${z.ziel.toLocaleString('de-DE')} ${z.einheit || ''}</span>
        <span class="schlange-balken"><span style="width:${Math.min(100, (z.aktuell / z.ziel) * 100)}%"></span></span>
      </div>`).join('')}`;
  }
  if (state.modus === 'karriere') {
    const s = stufe(state);
    const naechste = STUFEN[s];
    const frei = Object.entries(FREISCHALTUNG).filter(([, st]) => st === s + 1).map(([k]) => LIFT_TYPEN[k]?.name || GEBAEUDE[k]?.name);
    html += `<h3>Stufe ${s}</h3>
      ${naechste ? `<p class="klein">Noch ${(naechste - state.gesamt.gaeste).toLocaleString('de-DE')} Gäste bis Stufe ${s + 1}${frei.length ? ` · ${frei.join(', ')}` : ''}</p>` : '<p class="klein">Höchste Stufe erreicht.</p>'}
      <span class="schlange-balken"><span style="width:${stufenFortschritt(state) * 100}%"></span></span>`;
  }
  html += `<h3>Erfolge · ${(state.erfolge || []).length} von ${ERFOLGE.length}</h3><div class="erfolge">
    ${ERFOLGE.map((e) => {
      const da = (state.erfolge || []).includes(e.id);
      return `<div class="erfolg ${da ? 'da' : ''}"><b>${symbol(da ? 'ziele' : 'schloss')}${esc(e.name)}</b><span>${esc(e.text)}</span></div>`;
    }).join('')}</div>
    <button class="gross primaer" data-schliessen>Schließen</button>`;
  zeigeDialog('ziele', html);
});

function zeigeBank() {
  const { state } = spiel;
  if (istSandbox(state)) return meldung('Im Sandkasten ist Geld unbegrenzt.', 'info');
  zeigeDialog('bank', `<h2>Bank</h2>
    ${kenn([[kurzEuro(state.geld), 'Kontostand'], [kurzEuro(state.kredit), 'Kredit'], [kurzEuro(kreditRahmen(state)), 'Rahmen']])}
    <p class="leise klein">Zinsen ${(KREDIT_ZINS_TAG * 100).toLocaleString('de-DE')} % pro Tag</p>
    <div class="zeile">
      <button data-bank="nehmen" data-betrag="500000">+500.000 €</button>
      <button data-bank="nehmen" data-betrag="1000000">+1 Mio. €</button>
    </div>
    <div class="zeile">
      <button data-bank="tilgen" data-betrag="500000" ${state.kredit ? '' : 'disabled'}>−500.000 €</button>
      <button data-bank="tilgen" data-betrag="${state.kredit}" ${state.kredit ? '' : 'disabled'}>Alles tilgen</button>
    </div>
    <button class="gross primaer" data-schliessen>Schließen</button>`);
}
$('bank-knopf').addEventListener('click', () => {
  $('menue-dialog').close();
  zeigeBank();
});
$('geld-box').addEventListener('click', zeigeBank);
$('bank').addEventListener('click', (e) => {
  const b = e.target.closest('[data-bank]');
  if (!b) return;
  const betrag = Number(b.dataset.betrag);
  const r = b.dataset.bank === 'nehmen' ? nimmKredit(spiel.state, betrag) : tilgeKredit(spiel.state, betrag);
  if (!r.ok) return meldung(r.fehler, 'fehler');
  klang.kasse();
  pulsiere('geld-box');
  speichereSpiel(true);
  pruefeFortschritt();
  zeigeBank();
});

// ----- Selbst fahren -----

const fahrmodus = erstelleFahrmodus({
  ansicht3d: () => ansicht3d,
  spiel: () => spiel,
  meldung,
  zeigeDialog,
  speichere: () => speichereSpiel(true),
  beimEnde: () => {
    setzeTempo(spiel?.vorFahrtTempo || 0);
    zeigeInfo();
  },
});

/** Eine Piste selbst fahren. Ohne Angabe: die ausgewählte oder die mit dem größten Höhenunterschied. */
function starteFahrt(piste) {
  if (!spiel) return;
  const st = spiel.state;
  if (!piste && spiel.auswahl?.art === 'piste') piste = finde(spiel.auswahl);
  if (!piste) piste = [...st.pisten].sort((a, b) => b.hoehenmeter - a.hoehenmeter)[0];
  if (!piste) return meldung('Baue zuerst eine Piste, dann kannst du sie fahren.', 'fehler');
  if (ansicht !== ansicht3d) wechsleAnsicht(true);
  if (!ansicht3d?.gel) return;
  spiel.vorFahrtTempo = spiel.tempo;
  setzeTempo(0);
  for (const a of document.querySelectorAll('.ausklapp')) a.hidden = true;
  fahrmodus.starte(piste);
}
$('fahren-knopf').addEventListener('click', () => {
  klang.klick();
  starteFahrt();
});

// ----- Tagesablauf -----

let letzteZeit = performance.now();
let letzteInfo = 0;

function schleife(jetzt) {
  requestAnimationFrame(schleife);
  const dt = Math.min(0.25, (jetzt - letzteZeit) / 1000);
  letzteZeit = jetzt;
  startAnimation(dt);
  if (!spiel || !$('spiel').classList.contains('aktiv')) return;
  const { state, tag } = spiel;
  if (fahrmodus.aktiv) {
    // Beim Selbstfahren läuft der Skitag in Echtzeit weiter, die Gäste fahren mit
    if (tag && !tag.fertig && !document.querySelector('dialog[open]')) schritt(state, tag, dt);
    if (!document.querySelector('dialog[open]')) fahrmodus.schritt(dt);
    ansicht.animiere(dt);
    spiel.bildDt = dt;
    ansicht.zeichne(state, spiel.tag, spiel);
    return;
  }
  if (spiel.tempo > 0 && tag && !tag.fertig && !document.querySelector('dialog[open]')) {
    let rest = dt * spiel.tempo * SPIELSEKUNDEN_PRO_SEKUNDE;
    while (rest > 0) {
      const d = Math.min(4, rest);
      schritt(state, tag, d);
      rest -= d;
    }
    if (tag.fertig) tagesende();
  }
  ansicht.animiere(dt);
  spiel.bildDt = dt;
  ansicht.zeichne(state, spiel.tag, spiel);
  aktualisiereLeiste();
  if (jetzt - letzteInfo > 700 && spiel.auswahl) {
    letzteInfo = jetzt;
    zeigeInfo();
  }
}

function aktualisiereLeiste() {
  const { state, tag } = spiel;
  const heute = tag ? tag.einnahmen.tickets + tag.einnahmen.huetten + tag.einnahmen.verleih + tag.einnahmen.skischule : 0;
  const geld = istSandbox(state) ? 'Unbegrenzt' : kurzEuro(state.geld);
  if ($('geld').textContent !== geld) $('geld').textContent = geld;
  $('geld-box').dataset.tip = heute ? `Heute +${euro(heute)}, gebucht am Abend` : 'Kontostand';
  $('datum').textContent = datumText(state);
  $('uhr').textContent = tag ? uhrzeit(tag.zeit) : '08:30';
  const w = WETTER[state.wetter];
  if ($('wetter').dataset.symbol !== w.symbol) {
    $('wetter').dataset.symbol = w.symbol;
    $('wetter').title = w.name;
    fuelleSymbole($('wetter').parentElement);
  }
  $('gaeste').textContent = tag ? anzahlAufDemBerg(tag) : 0;
  $('ruf').textContent = Math.round(state.ruf * 100);
  $('stufe-box').hidden = state.modus !== 'karriere';
  $('stufe-fortschritt').style.width = `${stufenFortschritt(state) * 100}%`;
  $('bank-knopf').hidden = istSandbox(state);
  aktualisiereTicker();
}

/** Hinweis-Pille unten: ein kurzer, passender Tipp zum aktuellen Stand. */
function tickerText() {
  const { state, tag } = spiel;
  if (!$('tutorial').hidden) return '';
  if (state.eingang === null) return 'Setze zuerst einen Eingang ins Tal.';
  if (!state.lifte.length) return 'Baue einen Lift vom Eingang bergauf.';
  if (!state.pisten.length) return 'Zeichne eine Piste zurück ins Tal.';
  if (!state.pisten.some((p) => p.schwierigkeit === 'blau')) return 'Anfänger brauchen eine blaue Piste.';
  if (tag) {
    for (const l of state.lifte) {
      const n = (tag.schlangen.get(`${l.id}:1`)?.length || 0);
      if ((n * 3600) / LIFT_TYPEN[l.typ].kapazitaet > 20 * 60) return `Lange Schlange am ${l.name}.`;
    }
  }
  if (parkplatzVoll(state) && !istSandbox(state)) return 'Der Parkplatz ist voll.';

  return '';
}

function aktualisiereTicker() {
  const jetzt = performance.now();
  if (jetzt - (aktualisiereTicker.zuletzt || 0) < 1000) return;
  aktualisiereTicker.zuletzt = jetzt;
  const text = tickerText();
  if ($('ticker-text').textContent !== text) $('ticker-text').textContent = text;
  $('ticker').hidden = !text;
}

function tagesende() {
  const { state, tag } = spiel;
  const { bericht, saisonEnde } = beendeTag(state, tag);
  spiel.tag = null;
  spiel.rueck = [];
  aktualisiereRueck();
  state.zuletzt = Date.now();
  speichereSpiel(true);
  klang.tagesende();
  const gewinn = bericht.einnahmen - bericht.kosten.summe;
  const w = WETTER[bericht.wetter];
  if (optionen.kurzbericht && !saisonEnde) {
    // Kurz einblenden und direkt weiterspielen
    meldung(`Tag ${bericht.tag}: ${istSandbox(state) ? '' : `${gewinn >= 0 ? '+' : ''}${kurzEuro(gewinn)} · `}${bericht.gaeste} Gäste`, 'ok');
    spiel.tag = starteTag(state);
    zeigeInfo();
    pruefeFortschritt();
    return;
  }
  const zeile = (name, wert, klasse = '') => (wert ? `<dt>${name}</dt><dd class="${klasse}">${euro(wert)}</dd>` : '');
  zeigeDialog('bericht', `
    <h2>Tag ${bericht.tag}</h2>
    <div class="kacheln">
      <div><b>${bericht.gaeste}</b><span>Gäste</span></div>
      <div><b class="${gewinn >= 0 ? 'plus' : 'minus'}">${istSandbox(state) ? '–' : kurzEuro(gewinn)}</b><span>Ergebnis</span></div>
      <div><b>${bericht.zufriedenheit === null ? '–' : prozent(bericht.zufriedenheit * 100)}</b><span>Zufrieden</span></div>
    </div>
    ${bericht.hinweise.length ? `<ul class="hinweise">${bericht.hinweise.slice(0, 2).map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
    ${saisonEnde ? `<p class="hinweis">Die Saison ist vorbei. Weiter mit Saison ${state.saison}.</p>` : ''}
    <details><summary>Einzelheiten</summary>
      <dl class="werte">
        ${zeile('Tickets', bericht.einnahmenTickets)}
        ${zeile('Hütten', bericht.einnahmenHuetten)}
        ${zeile('Skiverleih', bericht.einnahmenVerleih)}
        ${zeile('Skischule', bericht.einnahmenSkischule)}
        ${zeile('Lifte', -bericht.kosten.lifte)}
        ${zeile('Pistenpflege', -bericht.kosten.pflege)}
        ${zeile('Gebäude', -bericht.kosten.gebaeude)}
        ${zeile('Zinsen', -bericht.kosten.zinsen)}
        <dt>Abfahrten</dt><dd>${bericht.fahrten.toLocaleString('de-DE')}</dd>
        <dt>Warten pro Lift</dt><dd>${(bericht.wartezeit / 60).toLocaleString('de-DE', { maximumFractionDigits: 1 })} min</dd>
        <dt>Ruf</dt><dd>${prozent(bericht.ruf * 100)}</dd>
        <dt>Wetter</dt><dd>${w.name}</dd>
      </dl>
    </details>
    <button class="gross primaer" data-schliessen>Nächster Tag</button>`);
  pruefeFortschritt();
}

$('bericht').addEventListener('close', () => {
  if (spiel && !spiel.tag) {
    spiel.tag = starteTag(spiel.state);
    zeigeInfo();
  }
});

// ----- Menü -----

$('menue').addEventListener('click', () => {
  setzeTempo(0);
  $('opt-ton').checked = tonAn();
  $('opt-tilt').checked = optionen.tiltShift;
  $('opt-licht').checked = optionen.tageslicht;
  $('opt-wetter').checked = optionen.wetter;
  $('opt-linien').checked = optionen.hoehenlinien;
  $('opt-kurz').checked = optionen.kurzbericht;
  $('opt-schatten').checked = optionen.schatten;
  $('opt-stick').checked = localStorage.getItem('skiresort:steuerung') === 'stick';
  zeigeDialog('menue-dialog');
});
for (const [id, key] of [['opt-tilt', 'tiltShift'], ['opt-licht', 'tageslicht'], ['opt-wetter', 'wetter'], ['opt-linien', 'hoehenlinien'], ['opt-kurz', 'kurzbericht'], ['opt-schatten', 'schatten']]) {
  $(id).addEventListener('change', () => {
    optionen[key] = $(id).checked;
    zeichner.optionen[key] = optionen[key];
    if (ansicht3d) ansicht3d.optionen[key] = optionen[key];
    speichereOptionen();
  });
}
$('opt-stick').addEventListener('change', () => localStorage.setItem('skiresort:steuerung', $('opt-stick').checked ? 'stick' : 'seiten'));
$('opt-ton').addEventListener('change', () => setzeTon($('opt-ton').checked));
$('m-schliessen').addEventListener('click', () => $('menue-dialog').close());
$('m-speichern').addEventListener('click', () => {
  spiel.state.zuletzt = Date.now();
  speichereSpiel(true);
  $('menue-dialog').close();
  meldung('Gespeichert.', 'ok');
});
$('m-export').addEventListener('click', () => {
  speichereSpiel(true);
  speicher.exportiere(spiel.state);
});
$('import-knopf').addEventListener('click', () => $('import-datei').click());
$('import-datei').addEventListener('change', async () => {
  const datei = $('import-datei').files[0];
  $('import-datei').value = '';
  if (!datei) return;
  try {
    const state = await speicher.importiere(datei);
    meldung(`„${state.name}“ importiert.`, 'ok');
    zeigeStart();
  } catch (err) {
    meldung(err.message, 'fehler');
  }
});
$('m-hilfe').addEventListener('click', () => {
  $('menue-dialog').close();
  zeigeDialog('hilfe');
});
$('m-uebersicht').addEventListener('click', () => {
  spiel.state.zuletzt = Date.now();
  speichereSpiel(true);
  $('menue-dialog').close();
  spiel = null;
  $('tutorial').hidden = true;
  zeigeStart();
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-schliessen]');
  if (b) b.closest('dialog')?.close();
});
window.addEventListener('beforeunload', () => speichereSpiel(true));

// Als App installierbar und offline nutzbar (nur über HTTPS, nicht lokal)
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Testhilfe für Browser-Tests: Zugriff auf den Spielzustand.
window.__skiresort = { get spiel() { return spiel; }, zeichner, get ansicht() { return ansicht; }, wechsleAnsicht, fahrmodus, starteFahrt };

fuelleSymbole();
$('version').textContent = VERSION_TEXT;
zeigeStart();
requestAnimationFrame(schleife);
