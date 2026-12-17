// Töne, mit der Web Audio API erzeugt (keine Audiodateien nötig).

let kontext = null;
let an = localStorage.getItem('skiresort:ton') !== 'aus';

function ctx() {
  if (!kontext) {
    const K = window.AudioContext || window.webkitAudioContext;
    if (!K) return null;
    kontext = new K();
  }
  if (kontext.state === 'suspended') kontext.resume();
  return kontext;
}

export function tonAn() {
  return an;
}

export function setzeTon(wert) {
  an = wert;
  localStorage.setItem('skiresort:ton', wert ? 'an' : 'aus');
}

function ton(frequenz, dauer, { typ = 'sine', lautstaerke = 0.15, start = 0, gleiten = null } = {}) {
  const c = ctx();
  if (!c || !an) return;
  const t0 = c.currentTime + start;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = typ;
  o.frequency.setValueAtTime(frequenz, t0);
  if (gleiten) o.frequency.exponentialRampToValueAtTime(gleiten, t0 + dauer);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(lautstaerke, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dauer);
  o.connect(g).connect(c.destination);
  o.start(t0);
  o.stop(t0 + dauer + 0.02);
}

function rauschen(dauer, lautstaerke = 0.2, tiefpass = 900) {
  const c = ctx();
  if (!c || !an) return;
  const puffer = c.createBuffer(1, Math.floor(c.sampleRate * dauer), c.sampleRate);
  const d = puffer.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const q = c.createBufferSource();
  q.buffer = puffer;
  const f = c.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = tiefpass;
  const g = c.createGain();
  g.gain.value = lautstaerke;
  q.connect(f).connect(g).connect(c.destination);
  q.start();
}

export const klang = {
  klick: () => ton(660, 0.06, { typ: 'triangle', lautstaerke: 0.08 }),
  punkt: () => ton(880, 0.05, { typ: 'sine', lautstaerke: 0.07 }),
  bauen: () => {
    rauschen(0.18, 0.25, 500);
    ton(523, 0.12, { typ: 'triangle', start: 0.05 });
    ton(784, 0.18, { typ: 'triangle', start: 0.12 });
  },
  abriss: () => {
    rauschen(0.5, 0.35, 700);
    ton(140, 0.35, { typ: 'sawtooth', lautstaerke: 0.08, gleiten: 60 });
  },
  kasse: () => {
    ton(1318, 0.08, { typ: 'square', lautstaerke: 0.04 });
    ton(1760, 0.12, { typ: 'square', lautstaerke: 0.04, start: 0.06 });
  },
  fehler: () => ton(220, 0.18, { typ: 'square', lautstaerke: 0.06, gleiten: 160 }),
  erfolg: () => [523, 659, 784, 1046].forEach((f, i) => ton(f, 0.25, { typ: 'triangle', start: i * 0.09, lautstaerke: 0.12 })),
  tagesende: () => [784, 659, 523].forEach((f, i) => ton(f, 0.3, { typ: 'sine', start: i * 0.12, lautstaerke: 0.1 })),
  landung: () => rauschen(0.22, 0.3, 400),
  sturz: () => {
    rauschen(0.7, 0.45, 600);
    ton(180, 0.4, { typ: 'triangle', lautstaerke: 0.1, gleiten: 70 });
  },
  start: () => [440, 440, 880].forEach((f, i) => ton(f, i === 2 ? 0.35 : 0.12, { typ: 'square', lautstaerke: 0.05, start: i * 0.45 })),
  ziel: () => [659, 784, 1046, 1318].forEach((f, i) => ton(f, 0.3, { typ: 'triangle', start: i * 0.08, lautstaerke: 0.12 })),
};

// Fahrtwind und Kantengeräusch beim Selbstfahren: zwei gefilterte Rauschquellen, die dauerhaft laufen.
let wind = null;

function rauschQuelle(c) {
  const puffer = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const d = puffer.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const q = c.createBufferSource();
  q.buffer = puffer;
  q.loop = true;
  return q;
}

/** Jedes Bild aufrufen: tempo in m/s, rutschen 0 bis 1. Mit tempo 0 wird es leise. */
export function fahrtwind(tempo, rutschen = 0) {
  const c = kontext || (an ? ctx() : null);
  if (!c) return;
  if (!wind) {
    const q1 = rauschQuelle(c);
    const f1 = c.createBiquadFilter();
    f1.type = 'bandpass';
    f1.Q.value = 0.7;
    const g1 = c.createGain();
    g1.gain.value = 0;
    q1.connect(f1).connect(g1).connect(c.destination);
    const q2 = rauschQuelle(c);
    const f2 = c.createBiquadFilter();
    f2.type = 'highpass';
    f2.frequency.value = 2500;
    const g2 = c.createGain();
    g2.gain.value = 0;
    q2.connect(f2).connect(g2).connect(c.destination);
    q1.start();
    q2.start();
    wind = { q1, q2, f1, g1, g2 };
  }
  const t = c.currentTime;
  const laut = an ? Math.min(0.28, (tempo / 30) ** 1.6 * 0.2) : 0;
  wind.f1.frequency.setTargetAtTime(250 + tempo * 28, t, 0.1);
  wind.g1.gain.setTargetAtTime(laut, t, 0.12);
  wind.g2.gain.setTargetAtTime(an ? Math.min(0.12, rutschen * Math.min(1, tempo / 8) * 0.12) : 0, t, 0.05);
}

export function stoppeWind() {
  if (!wind) return;
  wind.q1.stop();
  wind.q2.stop();
  wind = null;
}
