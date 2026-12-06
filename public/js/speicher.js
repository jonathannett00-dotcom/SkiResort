// Spielstände im Browser (localStorage). Das Gelände wird beim Laden neu geholt.

import { serialisiere, deserialisiere } from './game.js';
import { tagZuDaten, tagAusDaten } from './sim.js';

const INDEX = 'skiresort:spiele';
const SPIEL = (id) => `skiresort:spiel:${id}`;
const TAG = (id) => `skiresort:tag:${id}`;

export function liste() {
  try {
    return JSON.parse(localStorage.getItem(INDEX) || '[]');
  } catch {
    return [];
  }
}

/**
 * Speichert den Spielstand und, falls übergeben, den laufenden Tag.
 * Gibt false zurück, wenn der Browser nichts mehr speichern kann (Speicher voll, privater Modus).
 */
export function speichere(state, tag = null) {
  try {
    speichereRoh(state, tag);
    return true;
  } catch {
    return false;
  }
}

function speichereRoh(state, tag) {
  localStorage.setItem(SPIEL(state.id), serialisiere(state));
  if (tag && !tag.fertig) {
    try {
      localStorage.setItem(TAG(state.id), JSON.stringify({ saison: state.saison, tag: state.tag, daten: tagZuDaten(tag) }));
    } catch {
      localStorage.removeItem(TAG(state.id)); // Tag ist zu groß: dann beginnt er beim Laden neu
    }
  } else {
    localStorage.removeItem(TAG(state.id));
  }
  const eintrag = {
    id: state.id, name: state.name, modus: state.modus, saison: state.saison, tag: state.tag, geld: state.geld,
    mitte: state.mitte, groesse: state.groesse, zeit: Date.now(),
  };
  const rest = liste().filter((e) => e.id !== state.id);
  localStorage.setItem(INDEX, JSON.stringify([eintrag, ...rest]));
}

export function lade(id) {
  const text = localStorage.getItem(SPIEL(id));
  if (!text) throw new Error('Spielstand nicht gefunden.');
  return deserialisiere(text);
}

/** Den gespeicherten laufenden Tag holen, falls er zum Spielstand passt. */
export function ladeTag(state) {
  try {
    const t = JSON.parse(localStorage.getItem(TAG(state.id)) || 'null');
    if (!t || t.saison !== state.saison || t.tag !== state.tag) return null;
    return tagAusDaten(state, t.daten);
  } catch {
    return null;
  }
}

/** Spielstand als Datei herunterladen, zum Sichern oder für ein anderes Gerät. */
export function exportiere(state) {
  const datum = new Date().toISOString().slice(0, 10);
  const name = state.name.replace(/[^\wäöüÄÖÜß-]+/g, '-').replace(/^-|-$/g, '') || 'Skigebiet';
  const blob = new Blob([JSON.stringify({ skiresort: 1, spiel: JSON.parse(serialisiere(state)) }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `SkiResort-${name}-${datum}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Datei einlesen und als Spielstand übernehmen. Liefert den Spielstand. */
export async function importiere(datei) {
  const text = await datei.text();
  let daten;
  try {
    daten = JSON.parse(text);
  } catch {
    throw new Error('Diese Datei ist kein SkiResort-Spielstand.');
  }
  const roh = daten?.skiresort ? daten.spiel : daten;
  if (!roh || typeof roh !== 'object' || !roh.id || !Array.isArray(roh.lifte)) throw new Error('Diese Datei ist kein SkiResort-Spielstand.');
  const state = deserialisiere(JSON.stringify(roh));
  speichereRoh(state, null);
  return state;
}

/** Den Browser bitten, die Spielstände nicht automatisch zu löschen. */
export async function bitteUmDauerhaftenSpeicher() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    // nicht schlimm
  }
}

export function loesche(id) {
  localStorage.removeItem(SPIEL(id));
  localStorage.removeItem(TAG(id));
  localStorage.setItem(INDEX, JSON.stringify(liste().filter((e) => e.id !== id)));
}
