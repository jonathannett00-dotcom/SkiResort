// Fahrmodus: Eine Piste selbst hinunterfahren, mit Zeitmessung und Bestzeiten.
// Bindet die Physik (fahren.js) an Eingabe, Kamera, Anzeige und Töne.

import { Fahrer } from './fahren.js';
import { abtasten, SCHWIERIGKEITEN } from './terrain.js';
import { klang, fahrtwind, stoppeWind } from './ton.js';
import { symbol } from './symbole.js';

const $ = (id) => document.getElementById(id);
const BERUEHRUNG = matchMedia('(pointer: coarse)').matches;

/** Zeit als 1:23,4 */
export function zeitText(s) {
  if (s == null) return '–';
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return `${m}:${rest.toFixed(1).padStart(4, '0').replace('.', ',')}`;
}

/**
 * u: Verbindung zum Spiel
 *   ansicht3d(), spiel(), meldung(text, art), zeigeDialog(id, html), speichere(), beimEnde()
 */
export function erstelleFahrmodus(u) {
  let lauf = null;
  const tasten = new Set();
  const stick = { id: null, x0: 0, y0: 0, dx: 0, dy: 0 };
  // Seiten-Steuerung: linke oder rechte Bildschirmhälfte halten, beide zum Bremsen, nach oben wischen zum Springen
  const finger = new Map();
  let lenkWert = 0;
  let geradeaus = 0;
  let sprungWunsch = false;
  const steuerArt = () => localStorage.getItem('skiresort:steuerung') || 'seiten';

  function gelaende(state, a) {
    const g = a.gel.groesse;
    return {
      hoehe: (x, y) => a.bodenHoehe(x, y),
      imGebiet: (x, y) => x > 3 && y > 3 && x < g - 3 && y < g - 3,
      aufPiste: (x, y) => a.aufPiste(x, y),
      baum: (x, y) => a.baumBei(x, y),
    };
  }

  function startPunkt(piste) {
    const p = abtasten(piste.punkte, 4);
    const a = p[0];
    const b = p[Math.min(p.length - 1, 3)];
    return { start: { x: a.x + (b.x - a.x) * 0.5, y: a.y + (b.y - a.y) * 0.5 }, richtung: Math.atan2(b.y - a.y, b.x - a.x) };
  }

  function starte(piste) {
    const a = u.ansicht3d();
    const spiel = u.spiel();
    if (!a || !spiel) return;
    const { start, richtung } = startPunkt(piste);
    a.setzeFahrer(null);
    a.setzeMischung(1);
    a.sichereNahfeld(start.x, start.y);
    const fahrer = new Fahrer(gelaende(spiel.state, a), start, richtung);
    lauf = {
      piste, fahrer, zeit: 0, countdown: 1.4, fertig: false, mischungVorher: lauf?.mischungVorher ?? a.mischung,
      ziel: piste.punkte.at(-1), weg: 0, letzteLuft: 0,
    };
    document.body.classList.add('fahrmodus');
    $('fahr-hud').hidden = false;
    $('fahr-name').textContent = piste.name;
    $('fahr-farbe').style.background = SCHWIERIGKEITEN[piste.schwierigkeit].farbe;
    $('fahr-best').textContent = piste.bestzeit ? `Bestzeit ${zeitText(piste.bestzeit)}` : 'Noch keine Bestzeit';
    $('fahr-hilfe').innerHTML = BERUEHRUNG
      ? (steuerArt() === 'seiten'
        ? '<b>Links oder rechts halten</b> zum Lenken · <b>beide Seiten</b> bremsen · <b>nach oben wischen</b> springen · loslassen: Hocke'
        : 'Daumen ziehen: <b>links/rechts</b> lenken, <b>nach oben</b> Hocke, <b>nach unten</b> bremsen. Zweiter Finger: <b>Sprung</b>.')
      : '<b>← →</b> oder <b>A D</b> lenken · <b>↑ W</b> Hocke · <b>↓ S</b> bremsen · <b>Leertaste</b> Sprung · Maus: Bildschirmhälfte halten · <b>R</b> neu · <b>Esc</b> beenden';
    $('fahr-hilfe').classList.remove('weg');
    clearTimeout(starte.hilfeTimer);
    starte.hilfeTimer = setTimeout(() => $('fahr-hilfe').classList.add('weg'), 7000);
    klang.start();
    tasten.clear();
    finger.clear();
    lenkWert = 0;
    stick.id = null;
    zeigeStick(false);
  }

  function beende() {
    if (!lauf) return;
    const a = u.ansicht3d();
    a.setzeFahrer(null);
    a.setzeMischung(lauf.mischungVorher);
    const ende = lauf.fahrer;
    lauf = null;
    stoppeWind();
    document.body.classList.remove('fahrmodus');
    $('fahr-hud').hidden = true;
    a.fliegeZu({ x: ende.x, y: ende.y }, null, 0.9);
    u.beimEnde();
  }

  function eingabe(dt = 0.016) {
    let lenken = 0;
    if (tasten.has('arrowleft') || tasten.has('a')) lenken -= 1;
    if (tasten.has('arrowright') || tasten.has('d')) lenken += 1;
    let hocke = tasten.has('arrowup') || tasten.has('w');
    let bremse = tasten.has('arrowdown') || tasten.has('s') ? 1 : 0;
    if (stick.id !== null) {
      lenken += Math.max(-1, Math.min(1, stick.dx / 55));
      if (stick.dy < -28) hocke = true;
      if (stick.dy > 18) bremse = Math.max(bremse, Math.min(1, (stick.dy - 18) / 45));
    }
    // Seiten-Steuerung
    let seiten = 0;
    let links = false;
    let rechts = false;
    for (const fi of finger.values()) {
      if (fi.seite < 0) links = true;
      else rechts = true;
    }
    if (links && rechts) bremse = 1;
    else if (links) seiten = -1;
    else if (rechts) seiten = 1;
    lenken += seiten;
    $('fahr-links').classList.toggle('an', links);
    $('fahr-rechts').classList.toggle('an', rechts);
    // Weiches Einlenken statt Sprung von 0 auf voll
    const ziel = Math.max(-1, Math.min(1, lenken));
    lenkWert += (ziel - lenkWert) * Math.min(1, dt * 9);
    if (Math.abs(ziel) < 0.01 && Math.abs(lenkWert) < 0.02) lenkWert = 0;
    // Bei Touch: wer nichts drückt, geht nach kurzer Geradeausfahrt in die Hocke
    geradeaus = !lenken && !bremse ? geradeaus + dt : 0;
    if (BERUEHRUNG && steuerArt() === 'seiten' && geradeaus > 0.6) hocke = true;
    const sprung = tasten.has(' ') || sprungWunsch;
    sprungWunsch = false;
    return { lenken: lenkWert, hocke, bremse, sprung };
  }

  /** Jedes Bild: Physik, Kamera, Anzeige, Töne. */
  function schritt(dt) {
    if (!lauf) return;
    const a = u.ansicht3d();
    const f = lauf.fahrer;
    const e = eingabe(dt);
    if (lauf.countdown > 0) {
      lauf.countdown -= dt;
      $('fahr-zeit').textContent = lauf.countdown > 0.9 ? '3' : lauf.countdown > 0.45 ? '2' : lauf.countdown > 0 ? '1' : 'Los!';
    } else {
      const ereignisse = f.schritt(dt, lauf.fertig ? { bremse: 1 } : e);
      if (!lauf.fertig) lauf.zeit += dt;
      for (const ev of ereignisse) {
        if (ev === 'sturz') {
          klang.sturz();
          a.effekte.wackeln = 0.9;
          u.meldung(f.sturzGrund === 'baum' ? 'Autsch, ein Baum!' : 'Sturz! Zu hart gelandet.', 'fehler');
        } else if (ev === 'landung') {
          klang.landung();
          if (f.luftzeit > 0.7) u.meldung(`${f.luftzeit.toFixed(1).replace('.', ',')} s in der Luft!`, 'ok');
        }
      }
      if (!lauf.fertig) {
        $('fahr-zeit').textContent = zeitText(lauf.zeit);
        if (Math.hypot(f.x - lauf.ziel.x, f.y - lauf.ziel.y) < 24 && f.strecke > 60) zielErreicht();
      }
    }
    const v = Math.hypot(f.vx, f.vy);
    a.setzeFahrer({
      x: f.x, y: f.y, z: f.z, richtung: f.richtung, blick: v > 2 ? Math.atan2(f.vy, f.vx) : f.richtung,
      tempo: f.tempo, quer: f.quer, hocke: f.hocke, sturz: f.sturz, amBoden: f.amBoden, farbe: [0.78, 0.17, 0.2],
    });
    // Schneefontäne beim Rutschen und Bremsen
    if (f.amBoden && f.sturz <= 0 && (f.rutschen > 0.3 || e.bremse > 0.4) && f.tempo > 4 && Math.random() < 0.8) {
      const b = a.zuBild({ x: f.x, y: f.y }, 0.2);
      if (!b.hinten) {
        for (let i = 0; i < 3; i++) {
          a.effekte.partikel.push({
            x: b.x + (Math.random() - 0.5) * 20, y: b.y, vx: (Math.random() - 0.5) * 120, vy: -40 - Math.random() * 80, schwerkraft: 260,
            alter: 0, leben: 0.4 + Math.random() * 0.3, groesse: 1.5 + Math.random() * 2.5, farbe: 'rgba(255,255,255,0.9)',
          });
        }
      }
    }
    $('fahr-tempo').textContent = Math.round(f.tempo * 3.6);
    $('fahr-tempo-box').classList.toggle('schnell', f.tempo > 22);
    fahrtwind(f.sturz > 0 ? 0 : f.tempo, f.rutschen);
  }

  function zielErreicht() {
    lauf.fertig = true;
    const p = lauf.piste;
    const f = lauf.fahrer;
    const zeit = lauf.zeit;
    const rekord = !p.bestzeit || zeit < p.bestzeit;
    const vorher = p.bestzeit;
    if (rekord) p.bestzeit = Math.round(zeit * 10) / 10;
    p.bestTempo = Math.max(p.bestTempo || 0, Math.round(f.hoechstTempo * 3.6));
    u.speichere();
    klang.ziel();
    if (rekord) u.ansicht3d().effekte.konfetti(window.innerWidth);
    const schnitt = (f.strecke / zeit) * 3.6;
    setTimeout(() => {
      if (!lauf) return;
      u.zeigeDialog('hinweis-dialog', `<h2>${rekord ? 'Neue Bestzeit!' : 'Im Ziel'}</h2>
        <p class="riesig">${zeitText(zeit)}</p>
        <div class="kacheln">
          <div><b>${Math.round(f.hoechstTempo * 3.6)}</b><span>km/h Spitze</span></div>
          <div><b>${Math.round(schnitt)}</b><span>km/h Schnitt</span></div>
          <div><b>${vorher ? zeitText(vorher) : '–'}</b><span>bisher beste</span></div>
        </div>
        <div class="zeile"><button data-fahr="ende" data-schliessen>Beenden</button><button data-fahr="nochmal" class="primaer" data-schliessen>Nochmal</button></div>`);
    }, 700);
  }

  // ----- Eingaben -----

  window.addEventListener('keydown', (e) => {
    if (!lauf || document.querySelector('dialog[open]')) return;
    const k = e.key.toLowerCase();
    if (k === 'escape' || k === 'r') {
      e.stopImmediatePropagation();
      return k === 'r' ? starte(lauf.piste) : beende();
    }
    if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'a', 'd', 'w', 's', ' '].includes(k)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      tasten.add(k);
    }
  }, true);
  window.addEventListener('keyup', (e) => tasten.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => tasten.clear());

  function zeigeStick(an, x = 0, y = 0) {
    const s = $('fahr-stick');
    s.hidden = !an;
    if (an) {
      s.style.left = `${x}px`;
      s.style.top = `${y}px`;
    }
  }

  const feld = $('fahr-steuer');
  feld.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (steuerArt() === 'seiten' || e.pointerType === 'mouse') {
      finger.set(e.pointerId, { seite: e.clientX < window.innerWidth / 2 ? -1 : 1, y0: e.clientY, t0: performance.now() });
      try {
        feld.setPointerCapture(e.pointerId);
      } catch {
        // ohne geht es auch
      }
      return;
    }
    if (stick.id !== null) {
      // Zweiter Finger: springen
      sprungWunsch = true;
      return;
    }
    stick.id = e.pointerId;
    stick.x0 = e.clientX;
    stick.y0 = e.clientY;
    stick.dx = 0;
    stick.dy = 0;
    try {
      feld.setPointerCapture(e.pointerId);
    } catch {
      // ohne geht es auch
    }
    zeigeStick(true, e.clientX, e.clientY);
  });
  feld.addEventListener('pointermove', (e) => {
    const fi = finger.get(e.pointerId);
    if (fi) {
      // Nach oben wischen: Sprung
      if (fi.y0 - e.clientY > 60 && performance.now() - fi.t0 < 450 && !fi.gesprungen) {
        fi.gesprungen = true;
        sprungWunsch = true;
      }
      return;
    }
    if (e.pointerId !== stick.id) return;
    stick.dx = e.clientX - stick.x0;
    stick.dy = e.clientY - stick.y0;
    const l = Math.hypot(stick.dx, stick.dy);
    const max = 55;
    const f = l > max ? max / l : 1;
    $('fahr-knauf').style.transform = `translate(${stick.dx * f}px, ${stick.dy * f}px)`;
  });
  const loslassen = (e) => {
    finger.delete(e.pointerId);
    if (e.pointerId !== stick.id) return;
    stick.id = null;
    stick.dx = 0;
    stick.dy = 0;
    $('fahr-knauf').style.transform = '';
    zeigeStick(false);
  };
  feld.addEventListener('pointerup', loslassen);
  feld.addEventListener('pointercancel', loslassen);

  $('fahr-ende').addEventListener('click', beende);
  $('fahr-neu').addEventListener('click', () => lauf && starte(lauf.piste));
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-fahr]');
    if (!b || !lauf) return;
    if (b.dataset.fahr === 'nochmal') starte(lauf.piste);
    else beende();
  });
  for (const el of document.querySelectorAll('#fahr-hud [data-symbol]')) el.innerHTML = symbol(el.dataset.symbol);

  return {
    starte,
    beende,
    schritt,
    get aktiv() {
      return !!lauf;
    },
  };
}
