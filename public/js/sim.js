// Tagessimulation: Gäste kommen an, stehen an, fahren Lift und Piste, kehren ein, gehen heim.

import {
  LIFT_TYPEN, GEBAEUDE, erwarteteGaeste, parkplaetze, knotenById, tagesKosten, wuerfleWetter, SAISON_TAGE,
} from './game.js';
import { erzeugeRng, gewichtet } from './rng.js';

export const TAG_BEGINN = 8.5 * 3600; // 8:30 Uhr
export const TAG_DAUER = 8 * 3600; // bis 16:30 Uhr
export const KOENNEN = ['Anfänger', 'Fortgeschritten', 'Profi'];
const STUFE = { blau: 0, rot: 1, schwarz: 2 };
const SKI_TEMPO = [5, 8, 11]; // m/s nach Können
const PISTEN_BREMSE = { blau: 0.85, rot: 1, schwarz: 1.1 };

/** Uhrzeit-Text aus Sekunden seit Tagesbeginn. */
export function uhrzeit(sek) {
  const t = TAG_BEGINN + sek;
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Netz aus Knoten und Kanten (Lifte, Pisten) für die Wegewahl. */
export function baueNetz(state) {
  const aus = new Map(state.knoten.map((k) => [k.id, []]));
  const pistenLaengen = new Map();
  for (const l of state.lifte) {
    const t = LIFT_TYPEN[l.typ];
    const dauer = l.laenge / t.tempo;
    aus.get(l.von)?.push({ art: 'lift', id: l.id, ziel: l.nach, dauer, richtung: 1 });
    if (t.abwaerts) aus.get(l.nach)?.push({ art: 'lift', id: l.id, ziel: l.von, dauer, richtung: -1 });
  }
  for (const p of state.pisten) {
    aus.get(p.von)?.push({ art: 'piste', id: p.id, ziel: p.nach, schwierigkeit: p.schwierigkeit, laenge: p.laenge });
    const kum = [0];
    for (let i = 1; i < p.punkte.length; i++) {
      kum.push(kum[i - 1] + Math.hypot(p.punkte[i].x - p.punkte[i - 1].x, p.punkte[i].y - p.punkte[i - 1].y));
    }
    pistenLaengen.set(p.id, kum);
  }
  const gebaeude = new Map();
  for (const h of state.gebaeude) {
    if (!gebaeude.has(h.knoten)) gebaeude.set(h.knoten, new Set());
    gebaeude.get(h.knoten).add(h.typ);
  }
  const heimweg = [0, 1, 2].map((k) => heimwege(state, aus, k));
  return { aus, pistenLaengen, gebaeude, heimweg };
}

/**
 * Kürzester Weg (nach Zeit) von jedem Knoten zum Eingang für ein Können (Dijkstra rückwärts).
 * Liefert pro Knoten die nächste Kante.
 */
function heimwege(state, aus, koennen) {
  const naechste = new Map();
  if (state.eingang === null) return naechste;
  const rein = new Map(); // Ziel -> Kanten, die dort ankommen
  for (const [von, kanten] of aus) {
    for (const k of kanten) {
      if (k.art === 'piste' && STUFE[k.schwierigkeit] > koennen) continue;
      const kosten = k.art === 'lift' ? k.dauer + 120 : k.laenge / SKI_TEMPO[koennen];
      if (!rein.has(k.ziel)) rein.set(k.ziel, []);
      rein.get(k.ziel).push({ von, kante: k, kosten });
    }
  }
  const dist = new Map([[state.eingang, 0]]);
  const offen = [state.eingang];
  const fertig = new Set();
  while (offen.length) {
    offen.sort((a, b) => dist.get(a) - dist.get(b));
    const u = offen.shift();
    if (fertig.has(u)) continue;
    fertig.add(u);
    for (const r of rein.get(u) || []) {
      const d = dist.get(u) + r.kosten;
      if (d < (dist.get(r.von) ?? Infinity)) {
        dist.set(r.von, d);
        naechste.set(r.von, r.kante);
        offen.push(r.von);
      }
    }
  }
  return naechste;
}

/** Beginnt einen neuen Tag: Wetter, Gästezahl, Ankunfts- und Abreisezeiten. */
export function starteTag(state) {
  const rng = erzeugeRng(state.rng);
  state.wetter = wuerfleWetter(rng);
  const tag = {
    zeit: 0,
    zufall: 0.9 + 0.2 * rng(),
    rngZustand: 0,
    gaeste: [],
    angekommen: 0,
    schlangen: new Map(),
    guthaben: new Map(),
    netz: baueNetz(state),
    einnahmen: { tickets: 0, huetten: 0, verleih: 0, skischule: 0 },
    ereignisse: [], // für Animationen: { art, betrag, knoten }
    heimgekehrt: 0,
    beschwerden: { stau: new Map(), sackgasse: 0, zuSchwer: 0 },
    fertig: false,
  };
  for (const l of state.lifte) for (const r of [1, -1]) tag.schlangen.set(`${l.id}:${r}`, []);
  ergaenzeGaeste(state, tag, rng);
  state.rng = rng.zustand();
  tag.rngZustand = rng.zustand();
  return tag;
}

const ANKUNFT_ENDE = TAG_DAUER * 0.6; // nach etwa 13:20 Uhr kommt niemand mehr

/**
 * Bringt die Gästezahl auf die aktuelle Nachfrage. Wird ein Gebiet erst während des Tages
 * eröffnet oder ausgebaut, kommen für den Rest des Vormittags anteilig weitere Gäste.
 */
export function ergaenzeGaeste(state, tag, rng) {
  const anteil = Math.max(0, 1 - tag.zeit / ANKUNFT_ENDE);
  const fehlend = Math.round(erwarteteGaeste(state) * tag.zufall) - tag.gaeste.length;
  const neu = Math.round(fehlend * anteil);
  for (let i = 0; i < neu; i++) {
    const r = rng();
    const koennen = r < 0.4 ? 0 : r < 0.82 ? 1 : 2;
    // Ankunft gehäuft am Vormittag, Abreise am Nachmittag.
    const ankunft = tag.zeit + rng() * rng() * (ANKUNFT_ENDE - tag.zeit);
    const abreise = Math.max(ankunft + 2 * 3600, TAG_DAUER - rng() * rng() * 3 * 3600);
    tag.gaeste.push({
      id: tag.gaeste.length, koennen, ankunft, abreise, zustand: 'unterwegs', knoten: null, kante: null,
      fortschritt: 0, dauer: 0, warteSeit: 0, wartezeit: 0, fahrten: 0, liftFahrten: 0, huette: false,
      letztePiste: null, aerger: null, zufriedenheit: null,
    });
  }
}

function wartezeitSchaetzung(tag, state, kante) {
  const lift = state.lifte.find((l) => l.id === kante.id);
  const schlange = tag.schlangen.get(`${kante.id}:${kante.richtung}`) || [];
  return (schlange.length * 3600) / LIFT_TYPEN[lift.typ].kapazitaet;
}

function entscheide(state, tag, g, rng) {
  const optionen = tag.netz.aus.get(g.knoten) || [];
  // Einkehren ab Mittag, einmal am Tag.
  if (tag.netz.gebaeude.get(g.knoten)?.has('huette') && !g.huette && tag.zeit > 3 * 3600 && rng() < 0.55) {
    g.zustand = 'huette';
    g.huette = true;
    g.dauer = (30 + rng() * 30) * 60;
    g.fortschritt = 0;
    tag.einnahmen.huetten += GEBAEUDE.huette.ausgabe;
    ereignis(tag, 'geld', GEBAEUDE.huette.ausgabe, g.knoten);
    return;
  }
  const pisten = optionen.filter((o) => o.art === 'piste');
  const passend = pisten.filter((o) => STUFE[o.schwierigkeit] <= g.koennen);
  const lifteHoch = optionen.filter((o) => o.art === 'lift' && o.richtung === 1);
  const lifteRunter = optionen.filter((o) => o.art === 'lift' && o.richtung === -1);

  const wahl = [];
  for (const o of passend) {
    let w = 2;
    if (STUFE[o.schwierigkeit] === g.koennen) w += 1.5;
    if (o.id === g.letztePiste) w *= 0.4;
    wahl.push({ wert: o, gewicht: w });
  }
  for (const o of lifteHoch) {
    const warten = wartezeitSchaetzung(tag, state, o);
    wahl.push({ wert: o, gewicht: (passend.length ? 0.6 : 2) / (1 + warten / 300) });
  }
  if (!passend.length && !lifteHoch.length) {
    for (const o of lifteRunter) wahl.push({ wert: o, gewicht: 1 });
  }
  const o = gewichtet(rng, wahl);
  if (!o) {
    g.aerger = pisten.length ? 'zuSchwer' : 'sackgasse';
    if (pisten.length) tag.beschwerden.zuSchwer++;
    else tag.beschwerden.sackgasse++;
    verlassen(g);
    return;
  }
  starteKante(tag, g, o, rng);
}

function starteKante(tag, g, o, rng) {
  if (o.art === 'lift') {
    g.zustand = 'warten';
    g.kante = o;
    g.warteSeit = tag.zeit;
    tag.schlangen.get(`${o.id}:${o.richtung}`).push(g);
  } else {
    g.zustand = 'piste';
    g.kante = o;
    g.fortschritt = 0;
    g.dauer = o.laenge / (SKI_TEMPO[g.koennen] * PISTEN_BREMSE[o.schwierigkeit] * (0.8 + 0.4 * rng()));
    g.letztePiste = o.id;
  }
}

function ereignis(tag, art, betrag, knoten) {
  tag.ereignisse.push({ art, betrag, knoten });
  if (tag.ereignisse.length > 200) tag.ereignisse.shift();
}

/** Am Abend: über den kürzesten Weg zurück zum Parkplatz. */
function heimkehren(state, tag, g, rng) {
  if (g.knoten === state.eingang) {
    tag.heimgekehrt++;
    verlassen(g);
    return;
  }
  const kante = tag.netz.heimweg[g.koennen].get(g.knoten);
  if (!kante) {
    g.aerger = g.aerger || 'keinHeimweg';
    tag.beschwerden.keinHeimweg = (tag.beschwerden.keinHeimweg || 0) + 1;
    verlassen(g);
    return;
  }
  starteKante(tag, g, kante, rng);
}

function verlassen(g) {
  g.zustand = 'weg';
  // Bis zu zehn Abfahrten machen glücklich, Warten über 30 Minuten am Tag ärgert.
  let z = 0.45 + Math.min(g.fahrten, 10) * 0.05 - (Math.max(0, g.wartezeit - 30 * 60) / 3600) * 0.3;
  if (g.huette) z += 0.08;
  if (g.kurs) z += 0.1;
  if (g.aerger) z -= 0.3;
  g.zufriedenheit = Math.max(0, Math.min(1, z));
}

/** Simuliert dt Spielsekunden. */
export function schritt(state, tag, dt) {
  if (tag.fertig) return;
  const rng = erzeugeRng(tag.rngZustand);
  tag.zeit = Math.min(TAG_DAUER, tag.zeit + dt);

  for (const g of tag.gaeste) {
    if (g.zustand === 'unterwegs') {
      if (g.ankunft <= tag.zeit) {
        g.zustand = 'knoten';
        g.knoten = state.eingang;
        tag.angekommen++;
        tag.einnahmen.tickets += state.preis;
        let ausgabe = state.preis;
        const amEingang = tag.netz.gebaeude.get(state.eingang);
        if (amEingang?.has('verleih') && rng() < GEBAEUDE.verleih.anteil) {
          tag.einnahmen.verleih += GEBAEUDE.verleih.ausgabe;
          ausgabe += GEBAEUDE.verleih.ausgabe;
        }
        if (g.koennen === 0 && rng() < GEBAEUDE.skischule.anteil && state.gebaeude.some((h) => h.typ === 'skischule')) {
          g.kurs = true;
          tag.einnahmen.skischule += GEBAEUDE.skischule.ausgabe;
          ausgabe += GEBAEUDE.skischule.ausgabe;
        }
        ereignis(tag, 'geld', ausgabe, state.eingang);
      } else continue;
    }
    if (g.zustand === 'lift' || g.zustand === 'piste' || g.zustand === 'huette' || g.zustand === 'pause') {
      g.fortschritt += dt / Math.max(1, g.dauer);
      if (g.fortschritt >= 1) {
        const warPiste = g.zustand === 'piste';
        if (g.zustand === 'lift' || warPiste) {
          if (warPiste) g.fahrten += 1;
          else g.liftFahrten += 1;
          g.knoten = g.kante.ziel;
        }
        g.kante = null;
        g.zustand = 'knoten';
        // Nach einer Abfahrt verschnaufen manche kurz.
        if (warPiste && rng() < 0.3 && tag.zeit < g.abreise) {
          g.zustand = 'pause';
          g.fortschritt = 0;
          g.dauer = (5 + rng() * 15) * 60;
        }
      }
    }
    if (g.zustand === 'knoten') {
      if (tag.zeit >= g.abreise) heimkehren(state, tag, g, rng);
      else entscheide(state, tag, g, rng);
    }
  }

  // Lifte befördern nach Kapazität.
  for (const l of state.lifte) {
    const t = LIFT_TYPEN[l.typ];
    for (const richtung of [1, -1]) {
      const key = `${l.id}:${richtung}`;
      const schlange = tag.schlangen.get(key);
      if (!schlange) continue;
      let guthaben = (tag.guthaben.get(key) || 0) + (dt * t.kapazitaet) / 3600;
      while (guthaben >= 1 && schlange.length) {
        const g = schlange.shift();
        guthaben -= 1;
        g.wartezeit += tag.zeit - g.warteSeit;
        g.zustand = 'lift';
        g.fortschritt = 0;
        g.dauer = g.kante.dauer;
      }
      if (!schlange.length) guthaben = Math.min(guthaben, 1);
      else if (tag.zeit - schlange[0].warteSeit > 20 * 60) {
        tag.beschwerden.stau.set(l.id, (tag.beschwerden.stau.get(l.id) || 0) + dt);
      }
      tag.guthaben.set(key, guthaben);
    }
  }

  tag.rngZustand = rng.zustand();
  if (tag.zeit >= TAG_DAUER) tag.fertig = true;
}

/**
 * Nach Bau oder Abriss während des Tages: Netz neu aufbauen. Gäste auf entfernten
 * Anlagen oder Knoten stehen danach wieder am Eingang.
 */
export function aktualisiereNetz(state, tag) {
  tag.netz = baueNetz(state);
  const rng = erzeugeRng(tag.rngZustand);
  ergaenzeGaeste(state, tag, rng);
  tag.rngZustand = rng.zustand();
  const lifte = new Set(state.lifte.map((l) => l.id));
  const pisten = new Set(state.pisten.map((p) => p.id));
  const knoten = new Set(state.knoten.map((k) => k.id));
  for (const l of state.lifte) {
    for (const r of [1, -1]) if (!tag.schlangen.has(`${l.id}:${r}`)) tag.schlangen.set(`${l.id}:${r}`, []);
  }
  for (const [key, schlange] of tag.schlangen) {
    if (!lifte.has(Number(key.split(':')[0]))) {
      for (const g of schlange) g.zustand = 'knoten';
      tag.schlangen.delete(key);
    }
  }
  for (const g of tag.gaeste) {
    if (g.zustand === 'weg' || g.zustand === 'unterwegs') continue;
    const kaputt =
      (g.kante && g.kante.art === 'lift' && !lifte.has(g.kante.id)) ||
      (g.kante && g.kante.art === 'piste' && !pisten.has(g.kante.id)) ||
      (g.zustand === 'knoten' && !knoten.has(g.knoten)) ||
      ((g.zustand === 'huette' || g.zustand === 'pause') && !knoten.has(g.knoten));
    if (kaputt) {
      g.zustand = 'knoten';
      g.kante = null;
      g.knoten = state.eingang;
    }
  }
}

/** Simuliert den Rest des Tages ohne Anzeige. */
export function simuliereRest(state, tag, dt = 2) {
  while (!tag.fertig) schritt(state, tag, dt);
}

/** Schließt den Tag ab: Kosten, Ruf, Bericht; schaltet zum nächsten Tag. */
export function beendeTag(state, tag) {
  for (const g of tag.gaeste) {
    if (g.zustand === 'warten') g.wartezeit += tag.zeit - g.warteSeit;
    if (g.zustand !== 'weg' && g.zustand !== 'unterwegs') verlassen(g);
  }
  const da = tag.gaeste.filter((g) => g.zufriedenheit !== null);
  const zufriedenheit = da.length ? da.reduce((s, g) => s + g.zufriedenheit, 0) / da.length : null;
  const liftFahrten = da.reduce((s, g) => s + g.liftFahrten, 0);
  const wartezeit = liftFahrten ? da.reduce((s, g) => s + g.wartezeit, 0) / liftFahrten : 0;
  const fahrten = da.reduce((s, g) => s + g.fahrten, 0);
  state.rng = tag.rngZustand; // Zufall läuft über die Tage weiter
  const kosten = tagesKosten(state);
  // Einnahmen werden erst am Abend gebucht: Ein Spielstand mitten am Tag enthält sie nicht.
  const e = tag.einnahmen;
  const einnahmen = e.tickets + e.huetten + e.verleih + e.skischule;
  if (state.modus !== 'sandbox') state.geld += einnahmen - kosten.summe;
  if (zufriedenheit !== null) state.ruf = Math.max(0, Math.min(1, state.ruf * 0.8 + zufriedenheit * 0.2));

  const hinweise = [];
  for (const [id, sek] of tag.beschwerden.stau) {
    const lift = state.lifte.find((l) => l.id === id);
    if (lift && sek > 15 * 60) hinweise.push(`Lange Schlangen am ${lift.name}. Ein stärkerer Lift oder ein zweiter daneben hilft.`);
  }
  if (tag.beschwerden.sackgasse > 0) hinweise.push(`${tag.beschwerden.sackgasse} Gäste steckten fest: Von einer Station ging es weder per Lift noch per Piste weiter.`);
  const ohneAbfahrt = da.filter((g) => g.fahrten === 0).length;
  if (ohneAbfahrt > 0 && ohneAbfahrt >= da.length * 0.1) {
    hinweise.push(`${ohneAbfahrt} Gäste sind keine einzige Abfahrt gefahren. Fehlen Pisten für ihr Können?`);
  }
  if (tag.beschwerden.zuSchwer > 0) hinweise.push(`${tag.beschwerden.zuSchwer} Gäste fanden keine Piste in ihrem Können. Anfänger brauchen blaue Pisten.`);
  if (state.eingang === null) hinweise.push('Setze zuerst den Eingang mit Parkplatz, sonst kommen keine Gäste.');
  else if (!state.lifte.length || !state.pisten.length) hinweise.push('Ohne Lift und Piste kommen keine Gäste.');
  if (!state.pisten.some((p) => p.schwierigkeit === 'blau') && state.pisten.length) hinweise.push('Es gibt keine blaue Piste. Viele Familien bleiben weg.');
  if (tag.beschwerden.keinHeimweg > 0) hinweise.push(`${tag.beschwerden.keinHeimweg} Gäste fanden abends keinen Weg zurück zum Parkplatz. Baue eine passende Talabfahrt oder einen Lift mit Talfahrt.`);
  if (tag.angekommen > 0 && tag.angekommen >= parkplaetze(state) * 0.97) hinweise.push('Der Parkplatz war voll. Ein Parkhaus am Eingang bringt mehr Gäste.');

  const bericht = {
    saison: state.saison,
    tag: state.tag,
    wetter: state.wetter,
    gaeste: tag.angekommen,
    fahrten,
    zufriedenheit,
    wartezeit,
    einnahmen,
    einnahmenTickets: e.tickets,
    einnahmenHuetten: e.huetten,
    einnahmenVerleih: e.verleih,
    einnahmenSkischule: e.skischule,
    heimgekehrt: tag.heimgekehrt,
    kosten,
    ruf: state.ruf,
    hinweise,
  };
  state.berichte.push(bericht);
  if (state.berichte.length > 30) state.berichte.shift();
  state.gesamt.gaeste += bericht.gaeste;
  state.gesamt.einnahmen += bericht.einnahmen;
  state.gesamt.ausgaben += kosten.summe;
  state.gesamt.tage = (state.gesamt.tage || 0) + 1;
  state.gesamt.besterTag = Math.max(state.gesamt.besterTag || 0, bericht.gaeste);
  if (zufriedenheit !== null && bericht.gaeste >= 20) {
    state.gesamt.besteZufriedenheit = Math.max(state.gesamt.besteZufriedenheit || 0, zufriedenheit);
  }

  state.tag += 1;
  let saisonEnde = false;
  if (state.tag > SAISON_TAGE) {
    state.tag = 1;
    state.saison += 1;
    saisonEnde = true;
  }
  return { bericht, saisonEnde };
}

/** Position eines Gastes in Metern (für die Anzeige). */
export function gastPosition(state, tag, g) {
  if (g.zustand === 'knoten' || g.zustand === 'huette' || g.zustand === 'pause' || g.zustand === 'warten') {
    const k = knotenById(state, g.zustand === 'warten' ? (g.kante.richtung === 1 ? liftVon(state, g.kante.id) : liftNach(state, g.kante.id)) : g.knoten);
    return k ? { x: k.x, y: k.y } : null;
  }
  if (g.zustand === 'lift') {
    const l = state.lifte.find((x) => x.id === g.kante.id);
    const a = knotenById(state, g.kante.richtung === 1 ? l.von : l.nach);
    const b = knotenById(state, g.kante.richtung === 1 ? l.nach : l.von);
    const t = Math.min(1, g.fortschritt);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }
  if (g.zustand === 'piste') {
    const p = state.pisten.find((x) => x.id === g.kante.id);
    const kum = tag.netz.pistenLaengen.get(p.id);
    const ziel = Math.min(1, g.fortschritt) * kum.at(-1);
    let i = 1;
    while (i < kum.length - 1 && kum[i] < ziel) i++;
    const a = p.punkte[i - 1];
    const b = p.punkte[i];
    const t = (ziel - kum[i - 1]) / Math.max(1e-6, kum[i] - kum[i - 1]);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }
  return null;
}

function liftVon(state, id) {
  return state.lifte.find((l) => l.id === id).von;
}
function liftNach(state, id) {
  return state.lifte.find((l) => l.id === id).nach;
}

export function anzahlAufDemBerg(tag) {
  return tag.gaeste.filter((g) => g.zustand !== 'weg' && g.zustand !== 'unterwegs').length;
}

/** Laufenden Tag in speicherbare Daten umwandeln (Schlangen als Gast-Nummern, ohne Netz). */
export function tagZuDaten(tag) {
  return {
    ...tag,
    netz: undefined,
    ereignisse: [],
    schlangen: [...tag.schlangen].map(([k, liste]) => [k, liste.map((g) => g.id)]),
    guthaben: [...tag.guthaben],
    beschwerden: { ...tag.beschwerden, stau: [...tag.beschwerden.stau] },
  };
}

/** Gespeicherten Tag wiederherstellen; das Netz wird aus dem Spielstand neu gebaut. */
export function tagAusDaten(state, daten) {
  const gaeste = daten.gaeste;
  const tag = {
    ...daten,
    gaeste,
    ereignisse: [],
    netz: baueNetz(state),
    schlangen: new Map(daten.schlangen.map(([k, ids]) => [k, ids.map((i) => gaeste[i]).filter(Boolean)])),
    guthaben: new Map(daten.guthaben),
    beschwerden: { ...daten.beschwerden, stau: new Map(daten.beschwerden.stau) },
  };
  for (const l of state.lifte) for (const r of [1, -1]) if (!tag.schlangen.has(`${l.id}:${r}`)) tag.schlangen.set(`${l.id}:${r}`, []);
  return tag;
}
