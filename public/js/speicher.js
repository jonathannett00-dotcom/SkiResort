// Spielstände im Browser (localStorage). Das Gelände wird beim Laden neu geholt.

import { serialisiere, deserialisiere } from './game.js';

const INDEX = 'skiresort:spiele';
const SPIEL = (id) => `skiresort:spiel:${id}`;

export function liste() {
  try {
    return JSON.parse(localStorage.getItem(INDEX) || '[]');
  } catch {
    return [];
  }
}

export function speichere(state) {
  localStorage.setItem(SPIEL(state.id), serialisiere(state));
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

export function loesche(id) {
  localStorage.removeItem(SPIEL(id));
  localStorage.setItem(INDEX, JSON.stringify(liste().filter((e) => e.id !== id)));
}
