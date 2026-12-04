// Steuerung der Oberfläche: Startseite, Modi, Gebietsauswahl, Spiel mit Werkzeugen, Tagesablauf, Dialoge.

import {
  neuesSpiel, setzeEingang, baueLift, bauePiste, baueGebaeude, reisseAb, liftVorschau, pistenVorschau,
  einrasten, erwarteteGaeste, tagesKosten, pistenKm, datumText, euro, LIFT_TYPEN, GEBAEUDE, WETTER,
  ABRISS_ERSTATTUNG, SAISON_TAGE, knotenById, stufe, stufenFortschritt, STUFEN, FREISCHALTUNG, freigeschaltet,
  istSandbox, aufruestVorschau, ruesteAuf, nimmKredit, tilgeKredit, kreditRahmen, KREDIT_ZINS_TAG, offlineErtrag,
  parkplaetze, PISTE_PFLEGE_PRO_METER, parkplatzVoll,
} from './game.js';
import { starteTag, schritt, beendeTag, aktualisiereNetz, uhrzeit, anzahlAufDemBerg } from './sim.js';
import { SCHWIERIGKEITEN } from './terrain.js';
import { ladeGelaende, QUELLE } from './kacheln.js';
import { Auswahl, VORSCHLAEGE } from './auswahl.js';
import { Zeichner } from './render.js';
import { Ansicht3D } from './ansicht3d.js';
import { SZENARIEN, szenarioById, szenarioStand, ERFOLGE, pruefeErfolge } from './ziele.js';
import { Effekte } from './effekte.js';
import { klang, tonAn, setzeTon } from './ton.js';
import * as speicher from './speicher.js';

const $ = (id) => document.getElementById(id);
const SPIELSEKUNDEN_PRO_SEKUNDE = 120; // bei Tempo 1 dauert ein Tag vier Minuten

const km = (m) => `${(m / 1000).toLocaleString('de-DE', { maximumFractionDigits: 2 })} km`;
const meter = (m) => `${Math.round(m).toLocaleString('de-DE')} m`;
const prozent = (x) => `${Math.round(x)} %`;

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
const optionen = { tiltShift: true, tageslicht: true, wetter: true, ...JSON.parse(localStorage.getItem(OPTIONEN_KEY) || '{}') };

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
  startSchnee.zeichneSchnee(ctx, c.clientWidth, c.clientHeight, dt, 0.6, 15);
}

const MODUS_NAME = { karriere: 'Karriere', sandbox: 'Sandkasten', szenario: 'Szenario' };

function zeigeStart() {
  const liste = speicher.liste();
  $('keine-spiele').hidden = liste.length > 0;
  $('spielliste').innerHTML = liste
    .map(
      (e) => `<li>
        <div><b>${esc(e.name)}</b> <span class="abzeichen">${MODUS_NAME[e.modus || 'karriere']}</span><br>
        <span class="leise">Saison ${e.saison}, Tag ${e.tag}${e.modus === 'sandbox' ? '' : ` · ${euro(e.geld)}`}</span></div>
        <div class="zeile">
          <button data-laden="${esc(e.id)}" class="primaer">Weiterspielen</button>
          <button data-loeschen="${esc(e.id)}" class="klein gefahr" data-tip="Löschen">🗑️</button>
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

function sterneText(n, von = 3) {
  return '★'.repeat(n) + '☆'.repeat(von - n);
}

function zeigeSzenarien() {
  const sterne = besteSterne();
  $('szenario-liste').innerHTML = SZENARIEN.map(
    (sz) => `<button class="szenario" data-szenario="${sz.id}">
      <span class="sterne">${sterneText(sterne[sz.id] || 0)}</span>
      <b>${esc(sz.name)}</b>
      <span>${esc(sz.text)}</span>
      <span class="leise">${sz.tage} Tage · Startgeld ${euro(sz.startgeld)} · ${(sz.groesse / 1000).toLocaleString('de-DE')} km Gebiet</span>
      <ul>${sz.ziele.map((z) => `<li>${esc(z.text)}</li>`).join('')}</ul>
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
    $('vorschlaege').innerHTML = VORSCHLAEGE.map((v, i) => `<button class="chip" data-vorschlag="${i}">${esc(v.name)}</button>`).join('');
    $('quelle-text').textContent = QUELLE;
  }
  auswahl.zeichne();
  aktualisiereAuswahl();
}

function aktualisiereAuswahl() {
  if (document.activeElement !== $('eingabe-lat')) $('eingabe-lat').value = auswahl.lat.toFixed(4);
  if (document.activeElement !== $('eingabe-lon')) $('eingabe-lon').value = auswahl.lon.toFixed(4);
  const bereit = auswahl.bereit();
  $('hier-bauen').disabled = !bereit;
  $('auswahl-hinweis').textContent = bereit
    ? 'Das Quadrat zeigt dein Gebiet. Gute Gebiete haben ein Tal für den Eingang und viele Höhenmeter.'
    : 'Verschiebe die Karte und zoome hinein, bis das Quadrat dein Gebiet umrahmt.';
}

$('vorschlaege').addEventListener('click', (e) => {
  const b = e.target.closest('[data-vorschlag]');
  if (!b) return;
  const v = VORSCHLAEGE[Number(b.dataset.vorschlag)];
  auswahl.setze(v.lon, v.lat, 12);
  $('name').value = `Skigebiet ${v.name.split(' ')[0]}`;
});

$('gehe-zu').addEventListener('click', () => {
  const lat = Number($('eingabe-lat').value);
  const lon = Number($('eingabe-lon').value);
  if (Number.isFinite(lat) && Number.isFinite(lon)) auswahl.setze(lon, lat, Math.max(auswahl.zoom, 11.5));
});

$('suche').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = $('suche-text').value.trim();
  if (!q) return;
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=de&q=${encodeURIComponent(q)}`);
    const daten = await r.json();
    if (!daten.length) return meldung('Nichts gefunden. Versuche einen anderen Namen.', 'fehler');
    auswahl.setze(Number(daten[0].lon), Number(daten[0].lat), 12);
  } catch {
    meldung('Die Suche ist gerade nicht erreichbar. Gib die Koordinaten ein.', 'fehler');
  }
});

$('groesse').addEventListener('input', () => {
  const g = Number($('groesse').value);
  $('groesse-text').textContent = $('groesse-text2').textContent = `${(g / 1000).toLocaleString('de-DE')} km`;
  auswahl.groesse = g;
  auswahl.zeichne();
});

$('auswahl-zurueck').addEventListener('click', zeigeStart);

$('hier-bauen').addEventListener('click', () => {
  const state = neuesSpiel({
    name: $('name').value.trim() || 'Mein Skigebiet',
    mitte: { lon: auswahl.lon, lat: auswahl.lat },
    groesse: auswahl.groesse,
    modus: gewaehlterModus,
  });
  starteSpiel(state, true);
});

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
  $('ansicht-knopf').textContent = dreiD ? '2D' : '3D';
  localStorage.setItem('skiresort:ansicht', dreiD ? '3d' : '2d');
  if (spiel) {
    requestAnimationFrame(() => {
      if (dreiD && ansicht3d.gel !== spiel.gel) ansicht3d.setzeGelaende(spiel.gel);
    });
  }
}

$('ansicht-knopf').addEventListener('click', () => {
  klang.klick();
  wechsleAnsicht(ansicht !== ansicht3d);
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
  $('laden-text').textContent = `${state.name}: ${(state.groesse / 1000).toLocaleString('de-DE')} km × ${(state.groesse / 1000).toLocaleString('de-DE')} km`;
  let gel;
  try {
    gel = await ladeGelaende(state, (anteil) => ($('laden-balken').style.width = `${Math.round(anteil * 100)}%`));
  } catch (err) {
    meldung(`Gelände konnte nicht geladen werden: ${err.message}`, 'fehler');
    zeigeStart();
    return;
  }
  const offline = neu ? { betrag: 0 } : offlineErtrag(state);
  spiel = {
    state, gel, tag: starteTag(state), tempo: 0, letztesTempo: 1, werkzeug: 'ansehen',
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
  wechsleAnsicht(localStorage.getItem('skiresort:ansicht') !== '2d');
  if (ansicht === ansicht3d) ansicht3d.setzeGelaende(gel);
  $('spiel-name').textContent = state.name;
  $('preis').value = state.preis;
  document.body.classList.toggle('sandkasten', istSandbox(state));
  waehleWerkzeug(state.eingang === null ? 'eingang' : 'ansehen');
  setzeTempo(0);
  if (gel.max - gel.min < 150) meldung('Hier ist es ziemlich flach. Pisten werden kurz und leicht.', 'info');
  if (offline.betrag > 0) {
    state.geld += offline.betrag;
    zeigeDialog('hinweis-dialog', `<h2>Willkommen zurück!</h2>
      <p>Während du ${offline.stunden.toLocaleString('de-DE', { maximumFractionDigits: 1 })} Stunden weg warst, hat dein Skigebiet weiterverdient:</p>
      <p class="riesig plus">+${euro(offline.betrag)}</p>
      <button class="gross primaer" data-schliessen>Weiter</button>`);
    klang.erfolg();
  }
  state.zuletzt = Date.now();
  speicher.speichere(state);
  if (neu && state.modus === 'szenario') zeigeSzenarioStart();
  else if (neu && localStorage.getItem('skiresort:tutorial-fertig') !== 'ja') starteTutorial();
  else if (neu) zeigeDialog('hilfe');
  aktualisiereWerkzeuge();
  letzteZeit = performance.now();
}

function zeigeSzenarioStart() {
  const stand = szenarioStand(spiel.state);
  zeigeDialog('hinweis-dialog', `<h2>⭐ ${esc(stand.szenario.name)}</h2>
    <p>${esc(stand.szenario.text)}</p>
    <p>Du hast <b>${stand.szenario.tage} Tage</b> und <b>${euro(spiel.state.geld)}</b>. Jedes erreichte Ziel ist ein Stern:</p>
    <ul>${stand.ziele.map((z) => `<li>${esc(z.text)}</li>`).join('')}</ul>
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

function aktualisiereWerkzeuge() {
  for (const b of document.querySelectorAll('[data-werkzeug]')) {
    const w = b.dataset.werkzeug;
    const frei = freigeschaltet(spiel.state, w);
    b.classList.toggle('gesperrt', !frei);
    if (!frei) b.dataset.tipGesperrt = `🔒 Ab Stufe ${FREISCHALTUNG[w]}`;
    const basis = b.dataset.tipBasis || b.dataset.tip;
    b.dataset.tipBasis = basis;
    b.dataset.tip = frei ? basis : `${basis} (🔒 ab Stufe ${FREISCHALTUNG[w]})`;
  }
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
  for (const b of document.querySelectorAll('[data-werkzeug]')) {
    const an = b.dataset.werkzeug === w;
    b.classList.toggle('an', an);
    if (an) {
      b.classList.remove('hupf');
      void b.offsetWidth; // Animation neu starten
      b.classList.add('hupf');
    }
  }
  oeffneBlatt(w !== 'ansehen');
  zeigeInfo();
}

$('werkzeuge').addEventListener('click', (e) => {
  const b = e.target.closest('[data-werkzeug]');
  if (b) {
    klang.klick();
    waehleWerkzeug(b.dataset.werkzeug);
  }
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
  if (e.target.closest('.tutorial, .kamera-knoepfe')) return;
  karte.setPointerCapture(e.pointerId);
  const p = lokal(e);
  zeiger.set(e.pointerId, { ...p, start: p, drehen: e.button === 2 || e.altKey || e.ctrlKey });
  zieht = false;
});

karte.addEventListener('pointermove', (e) => {
  if (!spiel) return;
  const p = lokal(e);
  const alt = zeiger.get(e.pointerId);
  if (alt) {
    if (zeiger.size === 2) {
      const [a, b] = [...zeiger.values()];
      const vorher = Math.hypot(a.x - b.x, a.y - b.y);
      zeiger.set(e.pointerId, { ...alt, x: p.x, y: p.y });
      const [a2, b2] = [...zeiger.values()];
      const nachher = Math.hypot(a2.x - b2.x, a2.y - b2.y);
      if (vorher > 0) ansicht.zoome(nachher / vorher, (a2.x + b2.x) / 2, (a2.y + b2.y) / 2);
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
  if (!spiel || !war || zieht || zeiger.size > 0) return;
  const p = lokal(e);
  klick(ansicht.zuWelt(p.x, p.y), p);
}
karte.addEventListener('pointerup', pointerEnde);
karte.addEventListener('pointercancel', (e) => zeiger.delete(e.pointerId));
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
    ansicht.zoomeWeich(e.deltaY < 0 ? 1.25 : 1 / 1.25, p.x, p.y);
  },
  { passive: false },
);

window.addEventListener('keydown', (e) => {
  if (!spiel || !$('spiel').classList.contains('aktiv') || e.target.matches('input') || document.querySelector('dialog[open]')) return;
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
    const r = setzeEingang(state, gel, p);
    if (!r.ok) return meldung(r.fehler, 'fehler');
    effektBeiWelt(p);
    nachBau('Eingang gesetzt. Baue jetzt einen Lift von hier aus bergauf.');
    tutorialEreignis('eingang');
    waehleWerkzeug(freigeschaltet(state, 'sessellift') ? 'sessellift' : 'schlepplift');
    return;
  }
  if (GEBAEUDE_WERKZEUGE.includes(w)) {
    const r = baueGebaeude(state, w, p);
    if (!r.ok) return meldung(r.fehler, 'fehler');
    ansicht.ploppe(`g${r.gebaeude.id}`);
    effektBeiWelt(knotenById(state, r.gebaeude.knoten));
    nachBau(`${r.gebaeude.name} eröffnet.`);
    return;
  }
  klang.punkt();
  if (istLiftWerkzeug(w)) {
    if (spiel.punkte.length < 2) spiel.punkte.push(p);
    else spiel.punkte[1] = p;
  } else if (w === 'piste') {
    spiel.punkte.push(p);
  }
  berechneVorschau();
  zeigeInfo();
}

function berechneVorschau() {
  const { state, gel } = spiel;
  const w = spiel.werkzeug;
  const pts = [...spiel.punkte];
  const mitZeiger = spiel.zeiger && ((istLiftWerkzeug(w) && pts.length === 1) || (w === 'piste' && pts.length >= 1));
  if (mitZeiger) pts.push(spiel.zeiger);
  spiel.einrasten = null;
  if (spiel.zeiger && w !== 'ansehen' && w !== 'abriss') {
    const s = einrasten(state, spiel.zeiger);
    if (s.knoten !== null) spiel.einrasten = s;
  }
  if (istLiftWerkzeug(w) && pts.length === 2) spiel.vorschau = { art: 'lift', ...liftVorschau(state, gel, w, pts[0], pts[1]) };
  else if (w === 'piste' && pts.length >= 2) spiel.vorschau = { art: 'piste', ...pistenVorschau(state, gel, pts) };
  else if (w === 'piste' && pts.length === 1) spiel.vorschau = { art: 'piste', punkte: pts, schwierigkeit: 'blau', fehler: null };
  else spiel.vorschau = null;
}

function nachBau(text) {
  const { state } = spiel;
  if (spiel.tag) aktualisiereNetz(state, spiel.tag);
  spiel.punkte = [];
  berechneVorschau();
  speicher.speichere(state);
  meldung(text, 'ok');
  pruefeFortschritt();
  zeigeInfo();
  pulsiere('geld-box');
}

function pulsiere(id) {
  const el = $(id);
  el.classList.remove('puls');
  void el.offsetWidth;
  el.classList.add('puls');
}

function aktion(name) {
  const { state, gel } = spiel;
  const w = spiel.werkzeug;
  if (name === 'bauen') {
    if (istLiftWerkzeug(w) && spiel.punkte.length === 2) {
      const r = baueLift(state, gel, w, spiel.punkte[0], spiel.punkte[1]);
      if (!r.ok) return meldung(r.fehler, 'fehler');
      ansicht.ploppe(`l${r.lift.id}`);
      effektBeiWelt(knotenById(state, r.lift.nach));
      nachBau(`${r.lift.name} gebaut. Zeichne jetzt eine Piste von der Bergstation hinunter.`);
      tutorialEreignis('lift');
      if (!state.pisten.length) waehleWerkzeug('piste');
    } else if (w === 'piste' && spiel.punkte.length >= 2) {
      const r = bauePiste(state, gel, spiel.punkte);
      if (!r.ok) return meldung(r.fehler, 'fehler');
      ansicht.ploppe(`p${r.piste.id}`);
      effektBeiWelt(r.piste.punkte[Math.floor(r.piste.punkte.length / 2)]);
      nachBau(`${r.piste.name} (${SCHWIERIGKEITEN[r.piste.schwierigkeit].name}) eröffnet.`);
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
      speicher.speichere(state);
      zeigeInfo();
    }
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
    feiere(`Stufe ${neueStufe} erreicht!`, frei.length ? `Neu freigeschaltet: ${frei.join(', ')}` : 'Dein Ruf eilt dir voraus.');
    aktualisiereWerkzeuge();
  }
  spiel.stufe = neueStufe;
  for (const e of pruefeErfolge(state)) feiere(`🏆 ${e.name}`, e.text);
  if (state.modus === 'szenario') {
    const stand = szenarioStand(state);
    merkeSterne(state.szenario, stand.sterne);
    if (stand.sterne > (spiel.sterne ?? stand.sterne)) feiere(`⭐ Ziel erreicht!`, `${stand.sterne} von ${stand.ziele.length} Sternen`);
    spiel.sterne = stand.sterne;
    if (stand.vorbei && !state.szenarioAbgeschlossen) {
      state.szenarioAbgeschlossen = true;
      setzeTempo(0);
      zeigeDialog('hinweis-dialog', `<h2>${stand.sterne === stand.ziele.length ? '🎉 Geschafft!' : 'Szenario beendet'}</h2>
        <p class="riesig sterne">${sterneText(stand.sterne)}</p>
        <ul>${stand.ziele.map((z) => `<li>${z.erreicht ? '✅' : '❌'} ${esc(z.text)}</li>`).join('')}</ul>
        <p>Du kannst hier frei weiterbauen oder ein anderes Szenario spielen.</p>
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
  { ereignis: 'eingang', text: 'Willkommen! Tippe auf 🅿️ Eingang und dann ins Tal. Dort kommen deine Gäste an.', ziel: '[data-werkzeug="eingang"]' },
  { ereignis: 'lift', text: 'Baue einen Lift: Tippe auf den Eingang (Talstation) und dann weiter oben auf die Bergstation. Dann „Bauen“.', ziel: '[data-werkzeug="schlepplift"]' },
  { ereignis: 'piste', text: 'Zeichne eine Piste: Tippe auf die Bergstation, setze Punkte den Hang hinunter und ende am Eingang. Dann „Bauen“.', ziel: '[data-werkzeug="piste"]' },
  { ereignis: 'tempo', text: 'Öffne die Lifte: Starte den Tag mit ▶. Deine ersten Gäste kommen!', ziel: '[data-tempo="1"]' },
  { ereignis: 'auswahl', text: 'Tippe mit ✋ auf deinen Lift. Dort siehst du die Schlange und kannst ihn später aufrüsten.', ziel: '[data-werkzeug="ansehen"]' },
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
  $('tutorial-schritt').textContent = `Schritt ${i + 1} von ${TUTORIAL.length}`;
  document.querySelector(schritt.ziel)?.classList.add('tutorial-ziel');
}

function tutorialEreignis(name) {
  if (!spiel) return;
  const i = spiel.state.tutorial;
  if (TUTORIAL[i]?.ereignis !== name) return;
  spiel.state.tutorial = i + 1;
  if (spiel.state.tutorial >= TUTORIAL.length) {
    localStorage.setItem('skiresort:tutorial-fertig', 'ja');
    feiere('Tutorial geschafft!', 'Jetzt gehört der Berg dir.');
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
  if (GEBAEUDE[w]) {
    const g = GEBAEUDE[w];
    return `${g.text} Kosten ${euro(g.kosten)}, Betrieb ${euro(g.betrieb)} pro Tag.`;
  }
  return {
    ansehen: 'Tippe auf einen Lift, eine Piste oder ein Gebäude, um Details zu sehen.',
    eingang: 'Tippe ins Tal, um den Eingang mit Parkplatz zu setzen. Hier kommen deine Gäste an.',
    abriss: `Tippe auf eine Anlage. Du bekommst ${Math.round(ABRISS_ERSTATTUNG * 100)} % der Baukosten zurück.`,
  }[w];
}

function zeigeInfo() {
  if (!spiel) return;
  const { state } = spiel;
  const w = spiel.werkzeug;
  let html = '';
  if (istLiftWerkzeug(w)) {
    const t = LIFT_TYPEN[w];
    html += `<h3>${t.name}</h3>
      <p class="leise">${t.kapazitaet.toLocaleString('de-DE')} Personen/h · ${t.tempo} m/s · bis ${km(t.maxLaenge)} · ${euro(t.betrieb)} pro Tag${t.abwaerts ? ' · Talfahrt möglich' : ''}</p>
      <p>${spiel.punkte.length === 0 ? 'Tippe auf die erste Station.' : spiel.punkte.length === 1 ? 'Tippe auf die zweite Station.' : 'Prüfe die Werte und baue den Lift.'}</p>`;
    const v = spiel.punkte.length === 2 ? liftVorschau(state, spiel.gel, w, spiel.punkte[0], spiel.punkte[1]) : null;
    if (v) {
      html += `<dl class="werte">
        <dt>Länge</dt><dd>${meter(v.laenge)}</dd>
        <dt>Höhenmeter</dt><dd>${meter(v.hoehenmeter)}</dd>
        <dt>Steigung</dt><dd>${prozent(v.gefaelle)}</dd>
        <dt>Fahrzeit</dt><dd>${Math.round(v.dauer / 60)} min</dd>
        <dt>Kosten</dt><dd><b>${euro(v.kosten)}</b></dd></dl>
        ${v.fehler ? `<p class="fehler">${esc(v.fehler)}</p>` : ''}
        <div class="zeile"><button data-aktion="bauen" class="primaer" ${v.fehler ? 'disabled' : ''}>Bauen</button>
        <button data-aktion="abbrechen">Abbrechen</button></div>`;
    }
  } else if (w === 'piste') {
    html += `<h3>Piste</h3><p>Setze Punkte von oben nach unten. Start und Ziel rasten an Stationen ein. Die Farbe ergibt sich aus dem Gefälle.</p>
      <p class="leise">Blau bis ${SCHWIERIGKEITEN.blau.maxGefaelle} %, Rot bis ${SCHWIERIGKEITEN.rot.maxGefaelle} %, Schwarz darüber.</p>`;
    if (spiel.punkte.length >= 2) {
      const v = pistenVorschau(state, spiel.gel, spiel.punkte);
      html += `<dl class="werte">
        <dt>Schwierigkeit</dt><dd><span class="punkt" style="background:${SCHWIERIGKEITEN[v.schwierigkeit].farbe}"></span>${SCHWIERIGKEITEN[v.schwierigkeit].name}</dd>
        <dt>Länge</dt><dd>${meter(v.laenge)}</dd>
        <dt>Höhenmeter</dt><dd>${meter(v.hoehenmeter)}</dd>
        <dt>Gefälle (steile Stellen)</dt><dd>${prozent(v.gefaelleP90)}</dd>
        <dt>Kosten</dt><dd><b>${euro(v.kosten)}</b></dd></dl>
        ${v.fehler ? `<p class="fehler">${esc(v.fehler)}</p>` : ''}`;
    }
    if (spiel.punkte.length) {
      html += `<div class="zeile">
        ${spiel.punkte.length >= 2 ? '<button data-aktion="bauen" class="primaer">Bauen</button>' : ''}
        <button data-aktion="punkt-zurueck">Punkt zurück</button>
        <button data-aktion="abbrechen">Abbrechen</button></div>`;
    }
  } else if (spiel.auswahl) {
    html += auswahlInfo();
  } else {
    const titel = { ansehen: 'Ansehen', eingang: 'Eingang', abriss: 'Abreißen' }[w] || GEBAEUDE[w]?.name;
    html += `<h3>${titel}</h3><p>${hilfeText(w)}</p>`;
    if (state.eingang === null) html += '<p class="hinweis">Tipp: Setze zuerst den Eingang 🅿️ ins Tal.</p>';
  }
  $('info').innerHTML = html;
  zeigeStatistik();
}

function auswahlInfo() {
  const { state } = spiel;
  const a = spiel.auswahl;
  const ding = finde(a);
  if (!ding) return '';
  let html = `<h3>${esc(ding.name)} <button data-aktion="umbenennen" class="klein" data-tip="Umbenennen">✏️</button>
    <button data-aktion="hinfliegen" class="klein" data-tip="Hinfliegen">🔎</button></h3>`;
  if (a.art === 'lift') {
    const t = LIFT_TYPEN[ding.typ];
    const schlange = spiel.tag?.schlangen.get(`${ding.id}:1`)?.length ?? 0;
    const minuten = Math.round((schlange * 60) / t.kapazitaet);
    html += `<dl class="werte">
      <dt>Typ</dt><dd>${t.name}</dd>
      <dt>Länge</dt><dd>${meter(ding.laenge)}</dd>
      <dt>Höhenmeter</dt><dd>${meter(ding.hoehenmeter)}</dd>
      <dt>Kapazität</dt><dd>${t.kapazitaet.toLocaleString('de-DE')} Pers./h</dd>
      <dt>Fahrzeit</dt><dd>${Math.round(ding.laenge / t.tempo / 60)} min</dd>
      <dt>Betrieb</dt><dd>${euro(t.betrieb)} pro Tag</dd></dl>
      <div class="schlange"><span>Schlange: ${schlange} Gäste (≈ ${minuten} min)</span>
        <span class="schlange-balken"><span style="width:${Math.min(100, minuten * 5)}%;background:${minuten > 15 ? 'var(--gefahr)' : minuten > 6 ? '#f59f00' : 'var(--ok)'}"></span></span></div>`;
    const v = aufruestVorschau(state, ding.id);
    if (v.neu) {
      html += `<div class="kasten"><b>Aufrüsten zum ${LIFT_TYPEN[v.neu].name}</b>
        <p class="leise">${LIFT_TYPEN[v.neu].kapazitaet.toLocaleString('de-DE')} Pers./h statt ${t.kapazitaet.toLocaleString('de-DE')}. Die Hälfte des alten Werts wird angerechnet.</p>
        ${v.fehler ? `<p class="fehler">${esc(v.fehler)}</p>` : ''}
        <button data-aktion="aufruesten" class="primaer" ${v.fehler ? 'disabled' : ''}>Aufrüsten für ${euro(v.kosten)}</button></div>`;
    }
  } else if (a.art === 'piste') {
    html += `<dl class="werte">
      <dt>Schwierigkeit</dt><dd><span class="punkt" style="background:${SCHWIERIGKEITEN[ding.schwierigkeit].farbe}"></span>${SCHWIERIGKEITEN[ding.schwierigkeit].name}</dd>
      <dt>Länge</dt><dd>${meter(ding.laenge)}</dd>
      <dt>Höhenmeter</dt><dd>${meter(ding.hoehenmeter)}</dd>
      <dt>Pflege</dt><dd>${euro(ding.laenge * PISTE_PFLEGE_PRO_METER)} pro Tag</dd></dl>`;
  } else if (a.art === 'gebaeude') {
    const g = GEBAEUDE[ding.typ];
    html += `<p>${esc(g.text)}</p><dl class="werte"><dt>Betrieb</dt><dd>${euro(g.betrieb)} pro Tag</dd></dl>`;
  }
  html += `<button data-aktion="abreissen" class="gefahr">Abreißen (+${euro((ding.wert || 0) * ABRISS_ERSTATTUNG)})</button>`;
  return html;
}

function zeigeStatistik() {
  const { state } = spiel;
  $('preis-text').textContent = euro(state.preis);
  const proFarbe = (f) => state.pisten.filter((p) => p.schwierigkeit === f).reduce((s, p) => s + p.laenge, 0);
  const kapazitaet = state.lifte.reduce((s, l) => s + LIFT_TYPEN[l.typ].kapazitaet, 0);
  const kosten = tagesKosten(state);
  $('statistik').innerHTML = `<dl class="werte">
    <dt>Pisten</dt><dd>${km(pistenKm(state) * 1000)}</dd>
    <dt>&nbsp;</dt><dd><span class="punkt" style="background:${SCHWIERIGKEITEN.blau.farbe}"></span>${km(proFarbe('blau'))}
      <span class="punkt" style="background:${SCHWIERIGKEITEN.rot.farbe}"></span>${km(proFarbe('rot'))}
      <span class="punkt" style="background:${SCHWIERIGKEITEN.schwarz.farbe}"></span>${km(proFarbe('schwarz'))}</dd>
    <dt>Lifte</dt><dd>${state.lifte.length} · ${kapazitaet.toLocaleString('de-DE')} Pers./h</dd>
    <dt>Kosten pro Tag</dt><dd>${euro(kosten.summe)}</dd>
    <dt>Erwartete Gäste</dt><dd>${erwarteteGaeste(state)} (max. ${parkplaetze(state)} Parkplätze)</dd>
    ${state.kredit ? `<dt>Kredit</dt><dd class="minus">${euro(state.kredit)}</dd>` : ''}
    <dt>Höhe</dt><dd>${meter(spiel.gel.min)} bis ${meter(spiel.gel.max)}</dd>
    <dt>Saison ${state.saison}</dt><dd>Tag ${state.tag} von ${SAISON_TAGE}</dd></dl>`;
}

// ----- Ziele, Bank -----

$('ziele-knopf').addEventListener('click', () => {
  const { state } = spiel;
  let html = '<h2>🏆 Ziele</h2>';
  if (state.modus === 'szenario') {
    const st = szenarioStand(state);
    html += `<h3>${esc(st.szenario.name)} <span class="sterne">${sterneText(st.sterne)}</span></h3>
      <p class="leise">Noch ${st.tageUebrig} Tage</p>
      ${st.ziele.map((z) => `<div class="ziel ${z.erreicht ? 'erreicht' : ''}">
        <span>${z.erreicht ? '✅' : '⬜'} ${esc(z.text)}</span>
        <span class="leise">${z.aktuell.toLocaleString('de-DE')} / ${z.ziel.toLocaleString('de-DE')} ${z.einheit || ''}</span>
        <span class="schlange-balken"><span style="width:${Math.min(100, (z.aktuell / z.ziel) * 100)}%"></span></span>
      </div>`).join('')}`;
  }
  if (state.modus === 'karriere') {
    const s = stufe(state);
    const naechste = STUFEN[s];
    const frei = Object.entries(FREISCHALTUNG).filter(([, st]) => st === s + 1).map(([k]) => LIFT_TYPEN[k]?.name || GEBAEUDE[k]?.name);
    html += `<h3>Stufe ${s}</h3>
      ${naechste ? `<p>Noch ${(naechste - state.gesamt.gaeste).toLocaleString('de-DE')} Gäste bis Stufe ${s + 1}${frei.length ? `: ${frei.join(', ')}` : ''}.</p>` : '<p>Höchste Stufe erreicht.</p>'}
      <span class="schlange-balken"><span style="width:${stufenFortschritt(state) * 100}%"></span></span>`;
  }
  html += `<h3>Erfolge (${(state.erfolge || []).length} von ${ERFOLGE.length})</h3><div class="erfolge">
    ${ERFOLGE.map((e) => {
      const da = (state.erfolge || []).includes(e.id);
      return `<div class="erfolg ${da ? 'da' : ''}"><b>${da ? '🏆' : '🔒'} ${esc(e.name)}</b><span>${esc(e.text)}</span></div>`;
    }).join('')}</div>
    <button class="gross primaer" data-schliessen>Schließen</button>`;
  zeigeDialog('ziele', html);
});

function zeigeBank() {
  const { state } = spiel;
  if (istSandbox(state)) return meldung('Im Sandkasten ist Geld unbegrenzt.', 'info');
  zeigeDialog('bank', `<h2>🏦 Bank</h2>
    <dl class="werte">
      <dt>Kontostand</dt><dd>${euro(state.geld)}</dd>
      <dt>Kredit</dt><dd>${euro(state.kredit)}</dd>
      <dt>Kreditrahmen</dt><dd>${euro(kreditRahmen(state))}</dd>
      <dt>Zinsen</dt><dd>${(KREDIT_ZINS_TAG * 100).toLocaleString('de-DE')} % pro Tag (${euro(state.kredit * KREDIT_ZINS_TAG)})</dd>
    </dl>
    <div class="zeile">
      <button data-bank="nehmen" data-betrag="500000">+500.000 €</button>
      <button data-bank="nehmen" data-betrag="1000000">+1 Mio. €</button>
    </div>
    <div class="zeile">
      <button data-bank="tilgen" data-betrag="500000" ${state.kredit ? '' : 'disabled'}>500.000 € tilgen</button>
      <button data-bank="tilgen" data-betrag="${state.kredit}" ${state.kredit ? '' : 'disabled'}>Alles tilgen</button>
    </div>
    <button class="gross primaer" data-schliessen>Schließen</button>`);
}
$('bank-knopf').addEventListener('click', zeigeBank);
$('bank').addEventListener('click', (e) => {
  const b = e.target.closest('[data-bank]');
  if (!b) return;
  const betrag = Number(b.dataset.betrag);
  const r = b.dataset.bank === 'nehmen' ? nimmKredit(spiel.state, betrag) : tilgeKredit(spiel.state, betrag);
  if (!r.ok) return meldung(r.fehler, 'fehler');
  klang.kasse();
  pulsiere('geld-box');
  speicher.speichere(spiel.state);
  pruefeFortschritt();
  zeigeBank();
  zeigeStatistik();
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
  $('geld').textContent = istSandbox(state) ? '∞' : euro(state.geld);
  $('geld-box').dataset.tip = heute ? `Kontostand. Heute schon +${euro(heute)}, gebucht wird abends.` : 'Kontostand. Einnahmen des Tages werden abends gebucht.';
  $('datum').textContent = datumText(state);
  $('uhr').textContent = tag ? uhrzeit(tag.zeit) : '08:30';
  const w = WETTER[state.wetter];
  $('wetter').textContent = `${w.symbol} ${w.name}`;
  $('gaeste').textContent = tag ? `${anzahlAufDemBerg(tag)} / ${tag.gaeste.length}` : '0';
  $('ruf').textContent = `${Math.round(state.ruf * 100)} %`;
  $('stufe-box').hidden = state.modus !== 'karriere';
  $('stufe').textContent = `Stufe ${stufe(state)}`;
  $('stufe-fortschritt').style.width = `${stufenFortschritt(state) * 100}%`;
  $('bank-knopf').hidden = istSandbox(state);
  aktualisiereTicker();
}

/** Hinweis-Pille unten: ein kurzer, passender Tipp zum aktuellen Stand. */
function tickerText() {
  const { state, tag } = spiel;
  if (!$('tutorial').hidden) return '';
  if (state.eingang === null) return 'Setze zuerst einen Eingang mit Parkplatz ins Tal.';
  if (!state.lifte.length) return 'Baue einen Lift vom Eingang den Berg hinauf.';
  if (!state.pisten.length) return 'Zeichne eine Piste von der Bergstation zurück ins Tal.';
  if (!state.pisten.some((p) => p.schwierigkeit === 'blau')) return 'Anfänger brauchen eine blaue Piste mit wenig Gefälle.';
  if (tag) {
    for (const l of state.lifte) {
      const n = (tag.schlangen.get(`${l.id}:1`)?.length || 0);
      if ((n * 3600) / LIFT_TYPEN[l.typ].kapazitaet > 20 * 60) return `Lange Schlange am ${l.name}. Rüste ihn auf oder baue einen zweiten Lift.`;
    }
  }
  if (parkplatzVoll(state) && !istSandbox(state)) return 'Der Parkplatz ist voll. Ein Parkhaus lässt mehr Gäste herein.';
  if (!tag && spiel.tempo === 0) return 'Drücke ▶, um den Skitag zu starten.';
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

$('zoom-rein').addEventListener('click', () => {
  klang.klick();
  ansicht.zoomeWeich(1.4, karte.clientWidth / 2, karte.clientHeight / 2);
});
$('zoom-raus').addEventListener('click', () => {
  klang.klick();
  ansicht.zoomeWeich(1 / 1.4, karte.clientWidth / 2, karte.clientHeight / 2);
});
function zeigeTonKnopf() {
  $('ton-knopf').textContent = tonAn() ? '🔊' : '🔇';
}
$('ton-knopf').addEventListener('click', () => {
  setzeTon(!tonAn());
  zeigeTonKnopf();
  klang.klick();
});
zeigeTonKnopf();

function tagesende() {
  const { state, tag } = spiel;
  const { bericht, saisonEnde } = beendeTag(state, tag);
  spiel.tag = null;
  state.zuletzt = Date.now();
  speicher.speichere(state);
  klang.tagesende();
  const gewinn = bericht.einnahmen - bericht.kosten.summe;
  const w = WETTER[bericht.wetter];
  const zeile = (name, wert, klasse = '') => (wert ? `<dt>${name}</dt><dd class="${klasse}">${euro(wert)}</dd>` : '');
  zeigeDialog('bericht', `
    <h2>Tagesbericht · Tag ${bericht.tag}</h2>
    <p class="leise">${w.symbol} ${w.name}</p>
    <div class="kacheln">
      <div><b>${bericht.gaeste}</b><span>Gäste</span></div>
      <div><b>${bericht.fahrten.toLocaleString('de-DE')}</b><span>Abfahrten</span></div>
      <div><b>${bericht.zufriedenheit === null ? '–' : prozent(bericht.zufriedenheit * 100)}</b><span>Zufriedenheit</span></div>
      <div><b>${(bericht.wartezeit / 60).toLocaleString('de-DE', { maximumFractionDigits: 1 })} min</b><span>Ø Warten pro Lift</span></div>
    </div>
    <dl class="werte">
      ${zeile('Tickets', bericht.einnahmenTickets)}
      ${zeile('Hütten', bericht.einnahmenHuetten)}
      ${zeile('Skiverleih', bericht.einnahmenVerleih)}
      ${zeile('Skischule', bericht.einnahmenSkischule)}
      ${zeile('Lifte', -bericht.kosten.lifte)}
      ${zeile('Pistenpflege', -bericht.kosten.pflege)}
      ${zeile('Gebäude', -bericht.kosten.gebaeude)}
      ${zeile('Zinsen', -bericht.kosten.zinsen)}
      <dt><b>Ergebnis</b></dt><dd><b class="${gewinn >= 0 ? 'plus' : 'minus'}">${istSandbox(state) ? '–' : euro(gewinn)}</b></dd>
      <dt>Ruf</dt><dd>${prozent(bericht.ruf * 100)}</dd>
    </dl>
    ${bericht.hinweise.length ? `<ul class="hinweise">${bericht.hinweise.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : '<p>Keine Beschwerden. 👍</p>'}
    ${saisonEnde ? `<div class="hinweis"><b>Die Saison ist vorbei!</b> Bisher ${state.gesamt.gaeste.toLocaleString('de-DE')} Gäste, Einnahmen ${euro(state.gesamt.einnahmen)}, Ausgaben ${euro(state.gesamt.ausgaben)}. Weiter geht es mit Saison ${state.saison}.</div>` : ''}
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
  zeigeDialog('menue-dialog');
});
for (const [id, key] of [['opt-tilt', 'tiltShift'], ['opt-licht', 'tageslicht'], ['opt-wetter', 'wetter']]) {
  $(id).addEventListener('change', () => {
    optionen[key] = $(id).checked;
    zeichner.optionen[key] = optionen[key];
    if (ansicht3d) ansicht3d.optionen[key] = optionen[key];
    speichereOptionen();
  });
}
$('opt-ton').addEventListener('change', () => {
  setzeTon($('opt-ton').checked);
  zeigeTonKnopf();
});
$('m-schliessen').addEventListener('click', () => $('menue-dialog').close());
$('m-speichern').addEventListener('click', () => {
  spiel.state.zuletzt = Date.now();
  speicher.speichere(spiel.state);
  $('menue-dialog').close();
  meldung('Gespeichert. Die Einnahmen des laufenden Tages werden erst am Abend gebucht.', 'ok');
});
$('m-hilfe').addEventListener('click', () => {
  $('menue-dialog').close();
  zeigeDialog('hilfe');
});
$('m-uebersicht').addEventListener('click', () => {
  spiel.state.zuletzt = Date.now();
  speicher.speichere(spiel.state);
  $('menue-dialog').close();
  spiel = null;
  $('tutorial').hidden = true;
  zeigeStart();
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-schliessen]');
  if (b) b.closest('dialog')?.close();
});
window.addEventListener('beforeunload', () => {
  if (spiel) {
    spiel.state.zuletzt = Date.now();
    speicher.speichere(spiel.state);
  }
});

// Testhilfe für Browser-Tests: Zugriff auf den Spielzustand.
window.__skiresort = { get spiel() { return spiel; }, zeichner, get ansicht() { return ansicht; }, wechsleAnsicht };

zeigeStart();
requestAnimationFrame(schleife);
