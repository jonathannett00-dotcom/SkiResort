// Kleiner, reproduzierbarer Zufallsgenerator (mulberry32).
// Spielstände speichern den Zustand, damit ein geladener Tag genauso weiterläuft.

export function erzeugeRng(seed = 1) {
  let s = seed >>> 0;
  const rng = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.zustand = () => s;
  rng.setze = (wert) => {
    s = wert >>> 0;
  };
  return rng;
}

/** Ganze Zahl in [min, max]. */
export function ganzzahl(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

/** Wählt ein Element nach Gewichten (Array von { wert, gewicht }). */
export function gewichtet(rng, optionen) {
  const summe = optionen.reduce((s, o) => s + Math.max(0, o.gewicht), 0);
  if (summe <= 0) return null;
  let r = rng() * summe;
  for (const o of optionen) {
    r -= Math.max(0, o.gewicht);
    if (r <= 0) return o.wert;
  }
  return optionen[optionen.length - 1].wert;
}
