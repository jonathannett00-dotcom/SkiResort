// Steuerung der Oberfläche: Startseite, Gebietsauswahl, Spiel mit Werkzeugen und Tagesablauf.

import {
  neuesSpiel, setzeEingang, baueLift, bauePiste, baueHuette, reisseAb, liftVorschau, pistenVorschau,
  einrasten, erwarteteGaeste, tagesKosten, pistenKm, datumText, euro, LIFT_TYPEN, HUETTE, WETTER,
  ABRISS_ERSTATTUNG, SAISON_TAGE, knotenById,
} from './game.js';
import { starteTag, schritt, beendeTag, aktualisiereNetz, uhrzeit, anzahlAufDemBerg, TAG_DAUER } from './sim.js';
import { SCHWIERIGKEITEN } from './terrain.js';
import { ladeGelaende, QUELLE } from './kacheln.js';
import { Auswahl, VORSCHLAEGE } from './auswahl.js';
import { Zeichner } from './render.js';
import * as speicher from './speicher.js';

const $ = (id) => document.getElementById(id);
const SPIELSEKUNDEN_PRO_SEKUNDE = 120; // bei Tempo 1 dauert ein Tag vier Minuten

function zeige(id) {
  for (const s of document.querySelectorAll('.bildschirm')) s.classList.toggle('aktiv', s.id === id);
}

function meldung(text, art = 'info') {
  const m = $('meldung');
  m.textContent = text;
  m.className = `meldung sichtbar ${art}`;
  clearTimeout(meldung.t);
  meldung.t = setTimeout(() => (m.className = 'meldung'), 3500);
}

function esc(t) {
  return String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

const km = (m) => `${(m / 1000).toLocaleString('de-DE', { maximumFractionDigits: 2 })} km`;
const meter = (m) => `${Math.round(m).toLocaleString('de-DE')} m`;
const prozent = (x) => `${Math.round(x)} %`;

// ---------- Startseite ----------

function zeigeStart() {
  const liste = speicher.liste();
  $('keine-spiele').hidden = liste.length > 0;
  $('spielliste').innerHTML = liste
    .map(
      (e) => `<li>
        <div><b>${esc(e.name)}</b><br><span class="leise">Saison ${e.saison}, Tag ${e.tag} · ${euro(e.geld)}</span></div>
        <div class="zeile">
          <button data-laden="${esc(e.id)}" class="primaer">Weiterspielen</button>
          <button data-loeschen="${esc(e.id)}" class="klein gefahr" title="Löschen">🗑️</button>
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

$('neu').addEventListener('click', zeigeAuswahl);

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
  });
  starteSpiel(state, true);
});

// ---------- Spiel ----------

const zeichner = new Zeichner($('karte'));
let spiel = null; // { state, gel, tag, tempo, letztesTempo, werkzeug, punkte, zeiger, auswahl, vorschau }

async function starteSpiel(state, neu) {
  zeige('laden');
  $('laden-balken').style.width = '0%';
  $('laden-text').textContent = `${esc(state.name)}: ${(state.groesse / 1000).toLocaleString('de-DE')} km × ${(state.groesse / 1000).toLocaleString('de-DE')} km`;
  let gel;
  try {
    gel = await ladeGelaende(state, (anteil) => ($('laden-balken').style.width = `${Math.round(anteil * 100)}%`));
  } catch (err) {
    meldung(`Gelände konnte nicht geladen werden: ${err.message}`, 'fehler');
    zeigeStart();
    return;
  }
  if (gel.max - gel.min < 150) meldung('Hier ist es ziemlich flach. Pisten werden kurz und leicht.', 'info');
  spiel = {
    state, gel, tag: starteTag(state), tempo: 0, letztesTempo: 1, werkzeug: 'ansehen',
    punkte: [], zeiger: null, auswahl: null, vorschau: null,
  };
  zeige('spiel');
  zeichner.setzeGelaende(gel);
  $('spiel-name').textContent = state.name;
  $('preis').value = state.preis;
  waehleWerkzeug(state.eingang === null ? 'eingang' : 'ansehen');
  setzeTempo(0);
  speicher.speichere(state);
  if (neu) $('hilfe').showModal();
  letzteZeit = performance.now();
}

function setzeTempo(t) {
  if (!spiel) return;
  if (t > 0) spiel.letztesTempo = t;
  spiel.tempo = t;
  for (const b of document.querySelectorAll('[data-tempo]')) b.classList.toggle('an', Number(b.dataset.tempo) === t);
}

document.querySelector('.tempo').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tempo]');
  if (b) setzeTempo(Number(b.dataset.tempo));
});

function waehleWerkzeug(w) {
  spiel.werkzeug = w;
  spiel.punkte = [];
  spiel.vorschau = null;
  if (w !== 'ansehen' && w !== 'abriss') spiel.auswahl = null;
  for (const b of document.querySelectorAll('[data-werkzeug]')) b.classList.toggle('an', b.dataset.werkzeug === w);
  zeigeInfo();
}

$('werkzeuge').addEventListener('click', (e) => {
  const b = e.target.closest('[data-werkzeug]');
  if (b) waehleWerkzeug(b.dataset.werkzeug);
});

$('preis').addEventListener('input', () => {
  spiel.state.preis = Number($('preis').value);
  zeigeStatistik();
});

// ----- Eingaben auf der Karte -----

const zeiger = new Map();
let zieht = false;
const karte = $('karte');

function lokal(e) {
  const r = karte.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

karte.addEventListener('pointerdown', (e) => {
  karte.setPointerCapture(e.pointerId);
  const p = lokal(e);
  zeiger.set(e.pointerId, { ...p, start: p });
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
      if (vorher > 0) zeichner.zoome(nachher / vorher, (a2.x + b2.x) / 2, (a2.y + b2.y) / 2);
      zieht = true;
      return;
    }
    if (Math.hypot(p.x - alt.start.x, p.y - alt.start.y) > 6) zieht = true;
    if (zieht) zeichner.verschiebe(p.x - alt.x, p.y - alt.y);
    zeiger.set(e.pointerId, { ...alt, x: p.x, y: p.y });
  }
  if (e.pointerType === 'mouse') {
    spiel.zeiger = zeichner.zuWelt(p.x, p.y);
    berechneVorschau();
  }
});

function pointerEnde(e) {
  const war = zeiger.get(e.pointerId);
  zeiger.delete(e.pointerId);
  if (!spiel || !war || zieht || zeiger.size > 0) return;
  const p = lokal(e);
  klick(zeichner.zuWelt(p.x, p.y), p);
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
    zeichner.zoome(e.deltaY < 0 ? 1.15 : 1 / 1.15, p.x, p.y);
  },
  { passive: false },
);

window.addEventListener('keydown', (e) => {
  if (!spiel || !$('spiel').classList.contains('aktiv') || e.target.matches('input')) return;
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

function klick(p, bild) {
  const { state, gel } = spiel;
  const w = spiel.werkzeug;
  if (w === 'ansehen' || w === 'abriss') {
    spiel.auswahl = zeichner.treffer(state, bild.x, bild.y);
    zeigeInfo();
    return;
  }
  if (w === 'eingang') {
    const r = setzeEingang(state, gel, p);
    if (!r.ok) return meldung(r.fehler, 'fehler');
    nachBau('Eingang gesetzt. Baue jetzt einen Lift von hier aus bergauf.');
    waehleWerkzeug('sessellift');
    return;
  }
  if (w === 'huette') {
    const r = baueHuette(state, p);
    if (!r.ok) return meldung(r.fehler, 'fehler');
    nachBau(`${r.huette.name} eröffnet.`);
    return;
  }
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
  if (spiel.tag) aktualisiereNetz(spiel.state, spiel.tag);
  spiel.punkte = [];
  berechneVorschau();
  speicher.speichere(spiel.state);
  meldung(text, 'ok');
  zeigeInfo();
}

function aktion(name, daten) {
  const { state, gel } = spiel;
  const w = spiel.werkzeug;
  if (name === 'bauen') {
    if (istLiftWerkzeug(w) && spiel.punkte.length === 2) {
      const r = baueLift(state, gel, w, spiel.punkte[0], spiel.punkte[1]);
      if (!r.ok) return meldung(r.fehler, 'fehler');
      nachBau(`${r.lift.name} gebaut. Zeichne jetzt eine Piste von der Bergstation hinunter.`);
      if (!state.pisten.length) waehleWerkzeug('piste');
    } else if (w === 'piste' && spiel.punkte.length >= 2) {
      const r = bauePiste(state, gel, spiel.punkte);
      if (!r.ok) return meldung(r.fehler, 'fehler');
      nachBau(`${r.piste.name} (${SCHWIERIGKEITEN[r.piste.schwierigkeit].name}) eröffnet.`);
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
    const r = reisseAb(state, spiel.auswahl.art, spiel.auswahl.id);
    if (!r.ok) return meldung(r.fehler, 'fehler');
    spiel.auswahl = null;
    nachBau(`Abgerissen. ${euro(r.erstattung)} zurück.`);
  } else if (name === 'umbenennen' && spiel.auswahl) {
    const ding = finde(spiel.auswahl);
    const neu = prompt('Neuer Name:', ding?.name);
    if (ding && neu && neu.trim()) {
      ding.name = neu.trim().slice(0, 30);
      speicher.speichere(state);
      zeigeInfo();
    }
  }
}

$('info').addEventListener('click', (e) => {
  const b = e.target.closest('[data-aktion]');
  if (b) aktion(b.dataset.aktion);
});

function finde(a) {
  const s = spiel.state;
  if (!a) return null;
  return { lift: s.lifte, piste: s.pisten, huette: s.huetten }[a.art]?.find((x) => x.id === a.id) ?? null;
}

// ----- Seitenleiste -----

const HILFE = {
  ansehen: 'Tippe auf einen Lift, eine Piste oder eine Hütte, um Details zu sehen.',
  eingang: 'Tippe ins Tal, um den Eingang mit Parkplatz zu setzen. Hier kommen deine Gäste an.',
  piste: 'Setze Punkte von oben nach unten. Start und Ziel rasten an Stationen ein. Die Farbe ergibt sich aus dem Gefälle.',
  huette: `Tippe auf eine Station oder ein Pistenende. Eine Hütte kostet ${euro(HUETTE.kosten)}, ${euro(HUETTE.betrieb)} pro Tag, Gäste geben ${euro(HUETTE.ausgabe)} aus.`,
  abriss: `Tippe auf eine Anlage. Du bekommst ${Math.round(ABRISS_ERSTATTUNG * 100)} % der Baukosten zurück.`,
};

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
    html += `<h3>Piste</h3><p>${HILFE.piste}</p>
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
    const titel = { ansehen: 'Ansehen', eingang: 'Eingang', huette: 'Hütte', abriss: 'Abreißen' }[w];
    html += `<h3>${titel}</h3><p>${HILFE[w]}</p>`;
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
  let html = `<h3>${esc(ding.name)} <button data-aktion="umbenennen" class="klein" title="Umbenennen">✏️</button></h3>`;
  if (a.art === 'lift') {
    const t = LIFT_TYPEN[ding.typ];
    const schlange = spiel.tag?.schlangen.get(`${ding.id}:1`)?.length ?? 0;
    html += `<dl class="werte">
      <dt>Typ</dt><dd>${t.name}</dd>
      <dt>Länge</dt><dd>${meter(ding.laenge)}</dd>
      <dt>Höhenmeter</dt><dd>${meter(ding.hoehenmeter)}</dd>
      <dt>Kapazität</dt><dd>${t.kapazitaet.toLocaleString('de-DE')} Pers./h</dd>
      <dt>Fahrzeit</dt><dd>${Math.round(ding.laenge / t.tempo / 60)} min</dd>
      <dt>In der Schlange</dt><dd>${schlange} (≈ ${Math.round((schlange * 60) / t.kapazitaet)} min)</dd>
      <dt>Betrieb</dt><dd>${euro(t.betrieb)} pro Tag</dd></dl>`;
  } else if (a.art === 'piste') {
    html += `<dl class="werte">
      <dt>Schwierigkeit</dt><dd><span class="punkt" style="background:${SCHWIERIGKEITEN[ding.schwierigkeit].farbe}"></span>${SCHWIERIGKEITEN[ding.schwierigkeit].name}</dd>
      <dt>Länge</dt><dd>${meter(ding.laenge)}</dd>
      <dt>Höhenmeter</dt><dd>${meter(ding.hoehenmeter)}</dd>
      <dt>Pflege</dt><dd>${euro(ding.laenge * 0.25)} pro Tag</dd></dl>`;
  } else if (a.art === 'huette') {
    const k = knotenById(state, ding.knoten);
    html += `<p>Gäste kehren hier ab Mittag ein und geben ${euro(HUETTE.ausgabe)} aus.</p>
      <dl class="werte"><dt>Betrieb</dt><dd>${euro(HUETTE.betrieb)} pro Tag</dd>
      <dt>Lage</dt><dd>${k ? meter(spiel.gel ? hoeheAnKnoten(k) : 0) : '?'} ü. NN</dd></dl>`;
  }
  html += `<button data-aktion="abreissen" class="gefahr">Abreißen (+${euro((ding.wert || 0) * ABRISS_ERSTATTUNG)})</button>`;
  return html;
}

function hoeheAnKnoten(k) {
  const { gel } = spiel;
  const i = Math.round(k.x / gel.zelle);
  const j = Math.round(k.y / gel.zelle);
  return gel.hoehen[Math.min(gel.n - 1, j) * gel.n + Math.min(gel.n - 1, i)];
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
    <dt>Erwartete Gäste</dt><dd>${erwarteteGaeste(state)}</dd>
    <dt>Höhe</dt><dd>${meter(spiel.gel.min)} bis ${meter(spiel.gel.max)}</dd>
    <dt>Saison ${state.saison}</dt><dd>Tag ${state.tag} von ${SAISON_TAGE}</dd></dl>`;
}

// ----- Tagesablauf -----

let letzteZeit = performance.now();
let letzteInfo = 0;

function schleife(jetzt) {
  requestAnimationFrame(schleife);
  const dt = Math.min(0.25, (jetzt - letzteZeit) / 1000);
  letzteZeit = jetzt;
  if (!spiel || !$('spiel').classList.contains('aktiv')) return;
  const { state, tag } = spiel;
  if (spiel.tempo > 0 && tag && !tag.fertig && !$('bericht').open) {
    let rest = dt * spiel.tempo * SPIELSEKUNDEN_PRO_SEKUNDE;
    while (rest > 0) {
      const d = Math.min(4, rest);
      schritt(state, tag, d);
      rest -= d;
    }
    if (tag.fertig) tagesende();
  }
  zeichner.zeichne(state, tag, spiel);
  aktualisiereLeiste();
  if (jetzt - letzteInfo > 700 && spiel.auswahl) {
    letzteInfo = jetzt;
    zeigeInfo();
  }
}

function aktualisiereLeiste() {
  const { state, tag } = spiel;
  const heute = tag ? tag.einnahmen.tickets + tag.einnahmen.huetten : 0;
  $('geld').textContent = euro(state.geld);
  $('geld').title = heute ? `+ ${euro(heute)} Einnahmen heute (werden abends gebucht)` : '';
  $('datum').textContent = datumText(state);
  $('uhr').textContent = tag ? uhrzeit(tag.zeit) : '08:30';
  const w = WETTER[state.wetter];
  $('wetter').textContent = `${w.symbol} ${w.name}`;
  $('gaeste').textContent = tag ? `${anzahlAufDemBerg(tag)} / ${tag.gaeste.length}` : '0';
  $('ruf').textContent = `${Math.round(state.ruf * 100)} %`;
}

function tagesende() {
  const { state, tag } = spiel;
  const { bericht, saisonEnde } = beendeTag(state, tag);
  spiel.tag = null;
  speicher.speichere(state);
  const gewinn = bericht.einnahmen - bericht.kosten.summe;
  const w = WETTER[bericht.wetter];
  $('bericht').innerHTML = `
    <h2>Tagesbericht · Tag ${bericht.tag}</h2>
    <p class="leise">${w.symbol} ${w.name}</p>
    <dl class="werte gross">
      <dt>Gäste</dt><dd>${bericht.gaeste}</dd>
      <dt>Abfahrten</dt><dd>${bericht.fahrten.toLocaleString('de-DE')}</dd>
      <dt>Zufriedenheit</dt><dd>${bericht.zufriedenheit === null ? '–' : prozent(bericht.zufriedenheit * 100)}</dd>
      <dt>Ø Wartezeit pro Liftfahrt</dt><dd>${(bericht.wartezeit / 60).toLocaleString('de-DE', { maximumFractionDigits: 1 })} min</dd>
      <dt>Tickets</dt><dd>${euro(bericht.einnahmenTickets)}</dd>
      <dt>Hütten</dt><dd>${euro(bericht.einnahmenHuetten)}</dd>
      <dt>Lifte</dt><dd>${euro(-bericht.kosten.lifte)}</dd>
      <dt>Pistenpflege</dt><dd>${euro(-bericht.kosten.pflege)}</dd>
      <dt>Hüttenbetrieb</dt><dd>${euro(-bericht.kosten.huetten)}</dd>
      <dt><b>Ergebnis</b></dt><dd><b class="${gewinn >= 0 ? 'plus' : 'minus'}">${euro(gewinn)}</b></dd>
      <dt>Ruf</dt><dd>${prozent(bericht.ruf * 100)}</dd>
    </dl>
    ${bericht.hinweise.length ? `<ul class="hinweise">${bericht.hinweise.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : '<p>Keine Beschwerden. 👍</p>'}
    ${saisonEnde ? `<div class="hinweis"><b>Die Saison ist vorbei!</b> Bisher ${state.gesamt.gaeste.toLocaleString('de-DE')} Gäste, Einnahmen ${euro(state.gesamt.einnahmen)}, Ausgaben ${euro(state.gesamt.ausgaben)}. Weiter geht es mit Saison ${state.saison}.</div>` : ''}
    <button id="naechster-tag" class="gross primaer">Nächster Tag</button>`;
  $('bericht').showModal();
  $('naechster-tag').addEventListener('click', () => {
    $('bericht').close();
  });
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
  $('menue-dialog').showModal();
});
$('m-schliessen').addEventListener('click', () => $('menue-dialog').close());
$('m-speichern').addEventListener('click', () => {
  speicher.speichere(spiel.state);
  $('menue-dialog').close();
  meldung('Gespeichert. Die Einnahmen des laufenden Tages werden erst am Abend gebucht.', 'ok');
});
$('m-hilfe').addEventListener('click', () => {
  $('menue-dialog').close();
  $('hilfe').showModal();
});
$('m-uebersicht').addEventListener('click', () => {
  speicher.speichere(spiel.state);
  $('menue-dialog').close();
  spiel = null;
  zeigeStart();
});
for (const b of document.querySelectorAll('[data-schliessen]')) b.addEventListener('click', () => b.closest('dialog').close());

// Testhilfe für Browser-Tests: Zugriff auf den Spielzustand.
window.__skiresort = { get spiel() { return spiel; }, zeichner, TAG_DAUER };

zeigeStart();
requestAnimationFrame(schleife);
