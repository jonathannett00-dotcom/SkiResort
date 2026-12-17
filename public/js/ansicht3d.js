// 3D-Ansicht in reinem WebGL: Low-Poly-Gelände, Pisten, Lifte, Gebäude, Gäste,
// freie Kamera (Drehen, Kippen, Zoomen), Iso-Ansicht, Tageslicht, Nebel und Tilt-Shift.
// Bietet dieselbe Schnittstelle wie der 2D-Zeichner, damit die Oberfläche beide nutzen kann.

import { hoeheBei, hoeheGlatt, neigungBei, SCHWIERIGKEITEN, abtasten, hoehenlinien } from './terrain.js';
import { findeGipfel } from './gipfel.js';
import { zeichneSymbol } from './symbole.js';
import { LIFT_TYPEN, GEBAEUDE, knotenById } from './game.js';
import { gastPosition, TAG_DAUER } from './sim.js';
import { Effekte, easing } from './effekte.js';
import { BAUMGRENZE } from './render.js';

// ---------- kleine Vektor- und Matrixhilfen ----------
const v3 = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm: (a) => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  },
};

function perspektive(fov, aspekt, nah, fern) {
  const f = 1 / Math.tan(fov / 2);
  const nf = 1 / (nah - fern);
  return [f / aspekt, 0, 0, 0, 0, f, 0, 0, 0, 0, (fern + nah) * nf, -1, 0, 0, 2 * fern * nah * nf, 0];
}

function ortho(l, r, u, o, nah, fern) {
  return [2 / (r - l), 0, 0, 0, 0, 2 / (o - u), 0, 0, 0, 0, -2 / (fern - nah), 0,
    -(r + l) / (r - l), -(o + u) / (o - u), -(fern + nah) / (fern - nah), 1];
}

function blickAuf(auge, ziel, oben) {
  const z = v3.norm(v3.sub(auge, ziel));
  const x = v3.norm(v3.cross(oben, z));
  const y = v3.cross(z, x);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -v3.dot(x, auge), -v3.dot(y, auge), -v3.dot(z, auge), 1];
}

function mal(a, b) {
  const o = new Array(16).fill(0);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k];
  return o;
}

function hexZuRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// ---------- Shader ----------
const VS_LICHT = `
attribute vec3 aPos; attribute vec3 aNormale; attribute vec3 aFarbe; attribute float aFels;
uniform mat4 uMVP; uniform vec3 uAuge; uniform mat4 uSchattenMVP;
varying vec3 vFarbe; varying vec3 vNormale; varying float vAbstand; varying vec3 vWelt; varying float vFels; varying vec4 vSchatten;
void main() {
  gl_Position = uMVP * vec4(aPos, 1.0);
  vFarbe = aFarbe; vNormale = aNormale; vAbstand = length(aPos - uAuge); vWelt = aPos; vFels = aFels;
  vSchatten = uSchattenMVP * vec4(aPos, 1.0);
}`;
// Schattenkarte: Tiefe aus Sicht der Sonne, in RGBA gepackt (läuft ohne Erweiterungen)
const VS_TIEFE = `
attribute vec3 aPos; uniform mat4 uMVP; varying vec3 vWelt;
void main() { gl_Position = uMVP * vec4(aPos, 1.0); vWelt = aPos; }`;
const FS_TIEFE = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec3 vWelt; uniform vec4 uLoch;
void main() {
  if (uLoch.w > 0.5 && abs(vWelt.x - uLoch.x) < uLoch.z && abs(vWelt.z - uLoch.y) < uLoch.z) discard;
  vec4 e = fract(gl_FragCoord.z * vec4(1.0, 255.0, 65025.0, 16581375.0));
  e -= e.yzww * vec4(1.0 / 255.0, 1.0 / 255.0, 1.0 / 255.0, 0.0);
  gl_FragColor = e;
}`;
// Gelände: Schnee mit feiner Struktur, Fels an steilen Stellen mit Schichtung, Himmelslicht von oben.
const FS_LICHT = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec3 vFarbe; varying vec3 vNormale; varying float vAbstand; varying vec3 vWelt; varying float vFels; varying vec4 vSchatten;
uniform sampler2D uSchattenKarte; uniform float uSchattenAn; uniform vec2 uSchattenPixel;
uniform vec3 uLicht; uniform vec3 uLichtFarbe; uniform vec3 uUmgebung; uniform vec3 uNebel; uniform float uNebelDichte;
uniform vec4 uLoch;
float zz(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float rausch(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(zz(i), zz(i + vec2(1.0, 0.0)), f.x), mix(zz(i + vec2(0.0, 1.0)), zz(i + vec2(1.0, 1.0)), f.x), f.y);
}
float entpacke(vec4 c) { return dot(c, vec4(1.0, 1.0 / 255.0, 1.0 / 65025.0, 1.0 / 16581375.0)); }
// Wie viel Sonne kommt an? 3 × 3 Proben für weiche Kanten.
float sonne(vec3 n) {
  if (uSchattenAn < 0.5) return 1.0;
  vec3 p = vSchatten.xyz / vSchatten.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  float bias = 0.0008 + 0.0025 * (1.0 - clamp(dot(n, uLicht), 0.0, 1.0));
  float s = 0.0;
  for (int i = -1; i <= 1; i++) {
    for (int j = -1; j <= 1; j++) {
      float t = entpacke(texture2D(uSchattenKarte, p.xy + vec2(float(i), float(j)) * uSchattenPixel));
      s += p.z - bias > t ? 0.0 : 1.0;
    }
  }
  return s / 9.0;
}
void main() {
  // Im Fahrmodus zeichnet ein feineres Nahfeld das Gelände um den Fahrer
  if (uLoch.w > 0.5 && abs(vWelt.x - uLoch.x) < uLoch.z && abs(vWelt.z - uLoch.y) < uLoch.z) discard;
  vec3 n = normalize(vNormale);
  // Feine Schneestruktur in der Nähe: Wind-Riffel und kleine Unebenheiten im Licht
  float nah = 1.0 - smoothstep(40.0, 420.0, vAbstand);
  if (nah > 0.0 && vFels < 0.99) {
    vec2 q = vWelt.xz / 2.6;
    float r0 = rausch(q);
    float rx = rausch(q + vec2(0.35, 0.0)) - r0;
    float rz = rausch(q + vec2(0.0, 0.35)) - r0;
    vec2 q2 = vWelt.xz / 0.9;
    float s0 = rausch(q2);
    rx += (rausch(q2 + vec2(0.35, 0.0)) - s0) * 0.4;
    rz += (rausch(q2 + vec2(0.0, 0.35)) - s0) * 0.4;
    n = normalize(n + vec3(rx, 0.0, rz) * 0.75 * nah);
  }
  vec3 farbe = vFarbe;
  if (vFels > 0.01) {
    float r1 = rausch(vWelt.xz / 7.0) * 0.55 + rausch(vWelt.xz / 31.0) * 0.45;
    float schicht = rausch(vec2(vWelt.y / 5.0, (vWelt.x + vWelt.z) / 90.0));
    vec3 fels = vec3(0.47, 0.45, 0.44) * (0.78 + 0.4 * r1) * (0.88 + 0.2 * schicht);
    // In Rinnen und auf Absätzen bleibt Schnee liegen
    float schnee = smoothstep(0.5, 0.8, n.y + (r1 - 0.5) * 0.45);
    farbe = mix(farbe, mix(fels, farbe, schnee), vFels);
  }
  farbe *= 0.965 + 0.05 * rausch(vWelt.xz / 4.0);
  float d = max(dot(n, uLicht), 0.0);
  float himmel = 0.55 + 0.45 * n.y;
  vec3 licht = uUmgebung * himmel + uLichtFarbe * d * sonne(n);
  // Schnee glitzert leicht im Gegenlicht
  float glanz = pow(max(dot(reflect(-uLicht, n), vec3(0.0, 1.0, 0.0)), 0.0), 24.0) * 0.06 * (1.0 - vFels);
  vec3 c = farbe * licht + glanz;
  float nebel = 1.0 - exp(-pow(vAbstand * uNebelDichte, 2.0));
  gl_FragColor = vec4(mix(c, uNebel, clamp(nebel, 0.0, 0.6)), 1.0);
}`;
// Weicher Schatten unter dem Gelände-Block
const VS_SCHATTEN = `
attribute vec3 aPos; attribute vec2 aUv; uniform mat4 uMVP; varying vec2 vUv;
void main() { vUv = aUv; gl_Position = uMVP * vec4(aPos, 1.0); }`;
const FS_SCHATTEN = `
precision mediump float; varying vec2 vUv; uniform float uRand;
void main() {
  vec2 d = max(abs(vUv - 0.5) - (0.5 - uRand), 0.0) / uRand;
  float a = 1.0 - smoothstep(0.0, 1.0, length(d));
  gl_FragColor = vec4(0.32, 0.38, 0.55, a * 0.45);
}`;
const VS_EINFACH = `
attribute vec3 aPos; attribute vec3 aFarbe; attribute float aGroesse;
uniform mat4 uMVP; uniform float uPunktSkala;
varying vec3 vFarbe;
void main() {
  gl_Position = uMVP * vec4(aPos, 1.0);
  gl_PointSize = clamp(aGroesse * uPunktSkala / gl_Position.w, 2.0, 12.0);
  vFarbe = aFarbe;
}`;
const FS_EINFACH = `
precision mediump float; varying vec3 vFarbe; uniform float uRund;
void main() {
  if (uRund > 0.5 && length(gl_PointCoord - 0.5) > 0.5) discard;
  gl_FragColor = vec4(vFarbe, 1.0);
}`;
const VS_BILD = `
attribute vec2 aPos; varying vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;
const FS_TILT = `
precision mediump float;
varying vec2 vUv; uniform sampler2D uBild; uniform vec2 uPixel; uniform float uStaerke;
void main() {
  float unschaerfe = smoothstep(0.18, 0.5, abs(vUv.y - 0.5)) * uStaerke;
  vec4 summe = vec4(0.0); float gewicht = 0.0;
  // 5 × 5 Abtastungen mit doppeltem Abstand: kaum schlechter, aber viel schneller auf Tablets
  for (int i = -2; i <= 2; i++) {
    for (int j = -2; j <= 2; j++) {
      vec2 o = vec2(float(i), float(j));
      float w = exp(-dot(o, o) / 2.5);
      summe += texture2D(uBild, vUv + o * 2.0 * uPixel * unschaerfe) * w;
      gewicht += w;
    }
  }
  vec4 farbe = summe / gewicht;
  // Etwas mehr Sättigung: Miniatur-Look
  float grau = dot(farbe.rgb, vec3(0.299, 0.587, 0.114));
  gl_FragColor = vec4(mix(vec3(grau), farbe.rgb, 1.0 + 0.12 * uStaerke), farbe.a);
}`;

function programm(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [typ, quelle] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(typ);
    gl.shaderSource(s, quelle);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const ort = (n) => gl.getAttribLocation(p, n);
  const uni = {};
  const anzahl = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < anzahl; i++) {
    const info = gl.getActiveUniform(p, i);
    uni[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { p, ort, uni };
}

/** Puffer mit verschachtelten Attributen. */
class Netz {
  constructor(gl, layout) {
    this.gl = gl;
    this.layout = layout; // [['aPos', 3], ...]
    this.puffer = gl.createBuffer();
    this.anzahl = 0;
    this.schritt = layout.reduce((s, [, n]) => s + n, 0);
  }
  setze(daten) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.puffer);
    gl.bufferData(gl.ARRAY_BUFFER, daten instanceof Float32Array ? daten : new Float32Array(daten), gl.DYNAMIC_DRAW);
    this.anzahl = daten.length / this.schritt;
  }
  zeichne(prog, modus) {
    if (!this.anzahl) return;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.puffer);
    let versatz = 0;
    for (const [name, n] of this.layout) {
      const ort = prog.ort(name);
      if (ort >= 0) {
        gl.enableVertexAttribArray(ort);
        gl.vertexAttribPointer(ort, n, gl.FLOAT, false, this.schritt * 4, versatz * 4);
      }
      versatz += n;
    }
    gl.drawArrays(modus, 0, this.anzahl);
    for (const [name] of this.layout) {
      const ort = prog.ort(name);
      if (ort >= 0) gl.disableVertexAttribArray(ort);
    }
  }
}

const UEBERHOEHUNG = 1.0;
/** Tablets und Handys: etwas weniger Geometrie, damit es flüssig bleibt. */
const BERUEHRUNG = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

export class Ansicht3D {
  constructor(canvas, overlay) {
    this.canvas = canvas;
    this.overlay = overlay;
    this.octx = overlay.getContext('2d');
    const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false });
    if (!gl) throw new Error('WebGL wird von diesem Gerät nicht unterstützt.');
    this.gl = gl;
    this.licht = programm(gl, VS_LICHT, FS_LICHT);
    this.einfach = programm(gl, VS_EINFACH, FS_EINFACH);
    this.tilt = programm(gl, VS_BILD, FS_TILT);
    this.tiefenProgramm = programm(gl, VS_TIEFE, FS_TIEFE);
    this.gelaendeNetz = new Netz(gl, [['aPos', 3], ['aNormale', 3], ['aFarbe', 3], ['aFels', 1]]);
    this.anlagenNetz = new Netz(gl, [['aPos', 3], ['aNormale', 3], ['aFarbe', 3]]);
    this.linienNetz = new Netz(gl, [['aPos', 3], ['aFarbe', 3], ['aGroesse', 1]]);
    this.punkteNetz = new Netz(gl, [['aPos', 3], ['aFarbe', 3], ['aGroesse', 1]]);
    this.baumNetz = new Netz(gl, [['aPos', 3], ['aNormale', 3], ['aFarbe', 3]]);
    this.konturNetz = new Netz(gl, [['aPos', 3], ['aFarbe', 3], ['aGroesse', 1]]);
    this.fahrerNetz = new Netz(gl, [['aPos', 3], ['aNormale', 3], ['aFarbe', 3]]);
    this.nahNetz = new Netz(gl, [['aPos', 3], ['aNormale', 3], ['aFarbe', 3], ['aFels', 1]]);
    this.gaesteNetz = new Netz(gl, [['aPos', 3], ['aNormale', 3], ['aFarbe', 3]]);
    this.spurNetz = new Netz(gl, [['aPos', 3], ['aFarbe', 3], ['aGroesse', 1]]);
    this.konturDuennNetz = new Netz(gl, [['aPos', 3], ['aFarbe', 3], ['aGroesse', 1]]);
    this.schattenNetz = new Netz(gl, [['aPos', 3], ['aUv', 2]]);
    this.schatten = programm(gl, VS_SCHATTEN, FS_SCHATTEN);
    this.bildNetz = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bildNetz);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    this.effekte = new Effekte();
    this.optionen = { tiltShift: false, tageslicht: true, wetter: true, hoehenlinien: true, schatten: true };
    // 0 = flache Karte von oben, 1 = volles 3D; alles dazwischen ist möglich.
    this.mischung = 1;
    this.kamera = { x: 0, z: 0, gier: 0.6, neigung: 0.6, abstand: 3000, ortho: false };
    this.flug = null;
    this.uhr = 0;
    this.anlagenSchluessel = '';
    this.geldSammler = new Map();
    this.geldUhr = 0;
    this.skala = 1;
  }

  // ----- Gelände -----

  setzeGelaende(gel) {
    this.gel = gel;
    this.effekte = new Effekte();
    this.anlagenSchluessel = '';
    const g = gel.groesse;
    const n = Math.min(gel.n, BERUEHRUNG ? 181 : 221);
    const s = g / (n - 1);
    const H = (x, y) => (hoeheBei(gel, x, y) - gel.min) * UEBERHOEHUNG;
    const hoehen = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) hoehen[j * n + i] = H(i * s, j * s);
    const hp = (i, j) => hoehen[Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))];
    // Pro Rasterpunkt: weiche Normale, Farbe, Felsanteil und Umgebungsverdeckung (Mulden dunkler, Grate heller)
    const normalen = new Float32Array(n * n * 3);
    const farben = new Float32Array(n * n * 3);
    const felsen = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        const nn = v3.norm([hp(i - 1, j) - hp(i + 1, j), 2 * s, hp(i, j - 1) - hp(i, j + 1)]);
        normalen.set(nn, k * 3);
        const umgebung = (hp(i - 3, j) + hp(i + 3, j) + hp(i, j - 3) + hp(i, j + 3)) / 4;
        const mulde = Math.max(-1, Math.min(1, (umgebung - hoehen[k]) / (s * 1.2)));
        const ao = 1 - mulde * 0.12;
        const { farbe, fels } = this.bodenFarbe(i * s, j * s, nn, hoehen[k] + gel.min);
        farben.set(farbe.map((c) => c * ao), k * 3);
        felsen[k] = fels;
      }
    }
    const zellen = (n - 1) * (n - 1) * 6;
    const daten = new Float32Array(zellen * 10 + n * 4 * 6 * 10);
    let o = 0;
    const ecke = (i, j) => {
      const k = j * n + i;
      daten[o++] = i * s - g / 2; daten[o++] = hoehen[k]; daten[o++] = j * s - g / 2;
      daten[o++] = normalen[k * 3]; daten[o++] = normalen[k * 3 + 1]; daten[o++] = normalen[k * 3 + 2];
      daten[o++] = farben[k * 3]; daten[o++] = farben[k * 3 + 1]; daten[o++] = farben[k * 3 + 2];
      daten[o++] = felsen[k];
    };
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        // Diagonale entlang des kleineren Höhenunterschieds: weniger Zacken an Graten
        if (Math.abs(hp(i, j) - hp(i + 1, j + 1)) < Math.abs(hp(i + 1, j) - hp(i, j + 1))) {
          ecke(i, j); ecke(i, j + 1); ecke(i + 1, j + 1);
          ecke(i, j); ecke(i + 1, j + 1); ecke(i + 1, j);
        } else {
          ecke(i, j); ecke(i, j + 1); ecke(i + 1, j);
          ecke(i + 1, j); ecke(i, j + 1); ecke(i + 1, j + 1);
        }
      }
    }
    // Sockel wie ein Geländeschnitt: oben Fels, nach unten dunkler
    this.sockel = -Math.max(40, (gel.max - gel.min) * UEBERHOEHUNG * 0.06);
    const oben = [0.74, 0.72, 0.71];
    const unten = [0.55, 0.54, 0.55];
    const kante = (liste, normale) => {
      for (let k = 0; k < liste.length - 1; k++) {
        const [x1, z1, h1] = liste[k];
        const [x2, z2, h2] = liste[k + 1];
        const a = [x1 - g / 2, h1, z1 - g / 2, ...oben];
        const b = [x2 - g / 2, h2, z2 - g / 2, ...oben];
        const c = [x1 - g / 2, this.sockel, z1 - g / 2, ...unten];
        const d = [x2 - g / 2, this.sockel, z2 - g / 2, ...unten];
        for (const p of [a, c, b, b, c, d]) {
          daten[o++] = p[0]; daten[o++] = p[1]; daten[o++] = p[2];
          daten[o++] = normale[0]; daten[o++] = normale[1]; daten[o++] = normale[2];
          daten[o++] = p[3]; daten[o++] = p[4]; daten[o++] = p[5];
          daten[o++] = 0;
        }
      }
    };
    const rand = (f) => Array.from({ length: n }, (_, k) => f(k));
    kante(rand((k) => [k * s, 0, hp(k, 0)]), [0, 0.8, -1]);
    kante(rand((k) => [g, k * s, hp(n - 1, k)]), [1, 0.8, 0]);
    kante(rand((k) => [g - k * s, g, hp(n - 1 - k, n - 1)]), [0, 0.8, 1]);
    kante(rand((k) => [0, g - k * s, hp(0, n - 1 - k)]), [-1, 0.8, 0]);
    this.gelaendeNetz.setze(daten.subarray(0, o));
    this.raster = { hoehen, n, s };
    this.baueHoehenlinien(hoehen, n, s);
    const Hglatt = (x, y) => (hoeheGlatt(gel, x, y) - gel.min) * UEBERHOEHUNG;
    this.H = Hglatt;
    this.nah = null;
    this.baueBaeume(Hglatt, null);

    // Schatten-Fläche unter dem Sockel
    const r = g * 0.62;
    const y0 = this.sockel - 2;
    this.schattenNetz.setze([
      -r, y0, -r, 0, 0, r, y0, -r, 1, 0, -r, y0, r, 0, 1,
      r, y0, -r, 1, 0, r, y0, r, 1, 1, -r, y0, r, 0, 1,
    ]);
    this.kamera = { x: 0, z: 0, gier: 0.35, neigung: 0.72, abstand: g * 1.7, ortho: false };
    this.flug = null;
    this.gipfel = findeGipfel(gel);
  }

  /** Höhenlinien auf dem Raster des Geländenetzes, damit sie genau auf der Oberfläche liegen. */
  baueHoehenlinien(hoehen, n, zelle) {
    const gel = this.gel;
    const spanne = gel.max - gel.min;
    const abstand = spanne > 1500 ? 50 : spanne > 600 ? 25 : 10;
    const dickAlle = abstand === 10 ? 50 : abstand * 4;
    this.konturAbstand = abstand;
    const absolut = new Float32Array(hoehen.length);
    for (let k = 0; k < hoehen.length; k++) absolut[k] = hoehen[k] + gel.min;
    const linien = hoehenlinien({ n, zelle, hoehen: absolut, min: gel.min, max: gel.max }, abstand);
    const daten = [];
    const duenn = [];
    const g = gel.groesse;
    this.konturMarken = [];
    for (const l of linien) {
      const dick = Math.round(l.hoehe) % dickAlle === 0;
      const f = dick ? [0.42, 0.47, 0.58] : [0.6, 0.65, 0.75];
      const ziel = dick ? daten : duenn;
      const y = l.hoehe - gel.min + 1.5;
      const st = l.strecken;
      for (let i = 0; i < st.length; i += 4) ziel.push(st[i] - g / 2, y, st[i + 1] - g / 2, ...f, 1, st[i + 2] - g / 2, y, st[i + 3] - g / 2, ...f, 1);
      if (dick && st.length) {
        // Einige Stellen für Höhenangaben merken
        for (let i = 0; i < st.length; i += Math.max(4, Math.floor(st.length / 12 / 4) * 4)) this.konturMarken.push({ x: st[i], y: st[i + 1], h: l.hoehe });
      }
    }
    this.konturNetz.setze(daten);
    this.konturDuennNetz.setze(duenn);
  }

  /** Höhe auf dem gezeichneten Geländenetz (in Metern über Meer), passend zur Grafik. */
  netzHoehe(x, y) {
    const r = this.raster;
    if (!r) return hoeheBei(this.gel, x, y);
    const fx = Math.max(0, Math.min(r.n - 1.001, x / r.s));
    const fy = Math.max(0, Math.min(r.n - 1.001, y / r.s));
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const tx = fx - i;
    const ty = fy - j;
    const h = (a, b) => r.hoehen[b * r.n + a];
    const wert = h(i, j) * (1 - tx) * (1 - ty) + h(i + 1, j) * tx * (1 - ty) + h(i, j + 1) * (1 - tx) * ty + h(i + 1, j + 1) * tx * ty;
    return wert / UEBERHOEHUNG + this.gel.min;
  }

  /** Liegt der Punkt auf einer Piste? */
  aufPiste(x, y) {
    return !!this.pistenZellen?.has(Math.floor(x / 10) * 100003 + Math.floor(y / 10));
  }

  /** Anteil Piste in der Umgebung (0 bis 1), für einen weichen Übergang am Pistenrand. */
  pistenAnteil(x, y) {
    if (!this.pistenZellen?.size) return 0;
    let n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (this.aufPiste(x + dx * 8, y + dy * 8)) n++;
    return n / 9;
  }

  /**
   * Höhe im Nahbereich: glattes Gelände plus Buckel und Wellen im freien Gelände.
   * Auf der Piste ist es fast eben (präpariert). Physik und Nahfeld nutzen genau diese Höhe.
   */
  detailHoehe(x, y) {
    const basis = hoeheGlatt(this.gel, x, y);
    const buckel = (wertRauschen(x / 26, y / 26) - 0.5) * 2.6 + (wertRauschen(x / 9 + 17, y / 9 + 5) - 0.5) * 0.9;
    return basis + buckel * (1 - this.pistenAnteil(x, y) * 0.9);
  }

  /** Feines Geländestück (640 × 640 m, 4 m Raster) um den Fahrer, mit Rand nach unten gegen Lücken. */
  baueNahfeld(mx, my) {
    const N = BERUEHRUNG ? 121 : 161;
    const S = 4;
    const halb = ((N - 1) * S) / 2;
    const g = this.gel.groesse;
    // Auf das 4-m-Raster ausgerichtet: Beim Nachführen bleibt die Oberfläche exakt gleich
    const x0 = Math.round(Math.max(0, Math.min(g - 2 * halb, mx - halb)) / S) * S;
    const y0 = Math.round(Math.max(0, Math.min(g - 2 * halb, my - halb)) / S) * S;
    const min = this.gel.min;
    const h = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) h[j * N + i] = this.detailHoehe(x0 + i * S, y0 + j * S) - min;
    const hp = (i, j) => h[Math.min(N - 1, Math.max(0, j)) * N + Math.min(N - 1, Math.max(0, i))];
    const normalen = new Float32Array(N * N * 3);
    const farben = new Float32Array(N * N * 3);
    const felsen = new Float32Array(N * N);
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const k = j * N + i;
        const nn = v3.norm([hp(i - 1, j) - hp(i + 1, j), 2 * S, hp(i, j - 1) - hp(i, j + 1)]);
        normalen.set(nn, k * 3);
        const x = x0 + i * S;
        const y = y0 + j * S;
        const { farbe, fels } = this.bodenFarbe(x, y, nn, h[k] + min);
        const piste = this.pistenAnteil(x, y);
        // Präparierte Piste: etwas heller und mit feinen Rillen
        const rille = piste > 0.5 ? 0.985 + 0.015 * Math.sin((x + y) * 1.6) : 1;
        // Weiche Schatten am Fuß von Bäumen und Felsen
        const schatten = this.baumBei(x, y) ? 0.78 : this.baumBei(x + 3, y + 3) || this.baumBei(x - 3, y - 3) ? 0.88 : 1;
        farben.set(farbe.map((c) => Math.min(1, (c + piste * (0.99 - c) * 0.7) * rille * schatten)), k * 3);
        felsen[k] = fels * (1 - piste);
      }
    }
    const daten = new Float32Array((N - 1) * (N - 1) * 6 * 10 + 4 * N * 6 * 10);
    let o = 0;
    const ecke = (i, j) => {
      const k = j * N + i;
      daten[o++] = x0 + i * S - g / 2; daten[o++] = h[k]; daten[o++] = y0 + j * S - g / 2;
      daten[o++] = normalen[k * 3]; daten[o++] = normalen[k * 3 + 1]; daten[o++] = normalen[k * 3 + 2];
      daten[o++] = farben[k * 3]; daten[o++] = farben[k * 3 + 1]; daten[o++] = farben[k * 3 + 2];
      daten[o++] = felsen[k];
    };
    for (let j = 0; j < N - 1; j++) {
      for (let i = 0; i < N - 1; i++) {
        ecke(i, j); ecke(i, j + 1); ecke(i + 1, j);
        ecke(i + 1, j); ecke(i, j + 1); ecke(i + 1, j + 1);
      }
    }
    // Rand: senkrechte Schürze 25 m nach unten
    const schuerze = (i1, j1, i2, j2) => {
      const k1 = j1 * N + i1;
      const k2 = j2 * N + i2;
      const a = [x0 + i1 * S - g / 2, h[k1], y0 + j1 * S - g / 2];
      const b = [x0 + i2 * S - g / 2, h[k2], y0 + j2 * S - g / 2];
      const c = [a[0], a[1] - 25, a[2]];
      const d = [b[0], b[1] - 25, b[2]];
      for (const q of [a, c, b, b, c, d]) {
        daten[o++] = q[0]; daten[o++] = q[1]; daten[o++] = q[2];
        daten[o++] = 0; daten[o++] = 1; daten[o++] = 0;
        daten[o++] = farben[k1 * 3]; daten[o++] = farben[k1 * 3 + 1]; daten[o++] = farben[k1 * 3 + 2];
        daten[o++] = 0;
      }
    };
    for (let k = 0; k < N - 1; k++) {
      schuerze(k, 0, k + 1, 0);
      schuerze(k, N - 1, k + 1, N - 1);
      schuerze(0, k, 0, k + 1);
      schuerze(N - 1, k, N - 1, k + 1);
    }
    this.nahNetz.setze(daten.subarray(0, o));
    this.nah = { mx: x0 + halb, my: y0 + halb, halb, x0, y0, N, S, h };
  }

  /**
   * Boden genau so, wie er gezeichnet ist: im Nahfeld die Dreiecke des 4-m-Rasters
   * (gleiche Aufteilung wie beim Zeichnen), sonst die Detailhöhe. Für Physik und Figur.
   */
  bodenHoehe(x, y) {
    const n = this.nah;
    if (n) {
      const fx = (x - n.x0) / n.S;
      const fy = (y - n.y0) / n.S;
      if (fx >= 0 && fy >= 0 && fx < n.N - 1 && fy < n.N - 1) {
        const i = Math.floor(fx);
        const j = Math.floor(fy);
        const tx = fx - i;
        const ty = fy - j;
        const h = (a, b) => n.h[b * n.N + a];
        const wert = tx + ty <= 1
          ? h(i, j) + tx * (h(i + 1, j) - h(i, j)) + ty * (h(i, j + 1) - h(i, j))
          : h(i + 1, j + 1) + (1 - tx) * (h(i, j + 1) - h(i + 1, j + 1)) + (1 - ty) * (h(i + 1, j) - h(i + 1, j + 1));
        return wert + this.gel.min;
      }
    }
    return this.detailHoehe(x, y);
  }

  /** Nahfeld vorab um einen Punkt bauen (z. B. am Start einer Fahrt). */
  sichereNahfeld(x, y) {
    if (!this.nah || Math.max(Math.abs(x - this.nah.mx), Math.abs(y - this.nah.my)) > this.nah.halb * 0.45) this.baueNahfeld(x, y);
  }

  /** Steht an dieser Stelle ein Baumstamm oder ein Felsbrocken? */
  baumBei(x, y) {
    if (!this.baumGitter) return false;
    const cx = Math.floor(x / 8);
    const cy = Math.floor(y / 8);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const liste = this.baumGitter.get((cx + dx) * 100003 + cy + dy);
        if (!liste) continue;
        for (let k = 0; k < liste.length; k += 3) if (Math.hypot(liste[k] - x, liste[k + 1] - y) < liste[k + 2]) return true;
      }
    }
    return false;
  }

  /** Fahrmodus: Kamera hinter dem Fahrer. daten = { x, y, z, richtung, tempo, ... } oder null. */
  setzeFahrer(daten) {
    this.fahrer = daten;
    if (!daten) {
      this.nah = null;
      this.verfolgKamera = null;
      this.spur = [];
      this.spurNetz.setze([]);
      this.fahrerNetz.setze([]);
    }
  }

  /** Höhenfaktor für den Übergang von der flachen Karte zum 3D-Gelände. */
  get hoehenSkala() {
    return Math.max(0.02, this.mischung ** 1.3);
  }

  /** Wirksame Kamerawinkel: Je flacher die Mischung, desto senkrechter und genordeter. */
  winkel() {
    const k = this.kamera;
    const m = this.mischung;
    const gier = Math.atan2(Math.sin(k.gier), Math.cos(k.gier));
    return { neigung: 1.54 + (k.neigung - 1.54) * m, gier: gier * m };
  }

  setzeMischung(m) {
    this.mischung = Math.max(0, Math.min(1, m));
  }

  walddichte(x, y) {
    const h = hoeheBei(this.gel, x, y);
    return Math.max(0, Math.min(1, (BAUMGRENZE - h) / 300)) * 0.6 + 0.12;
  }

  istWald(x, y) {
    const gel = this.gel;
    const h = hoeheBei(gel, x, y);
    const flecken = wertRauschen(x / 320, y / 320) * 0.8 + wertRauschen(x / 90, y / 90) * 0.2;
    const grenze = BAUMGRENZE + (flecken - 0.5) * 240;
    return h < grenze && neigungBei(gel, x, y) < 70 && flecken < 0.52;
  }

  /**
   * Farbe des Bodens und Felsanteil. Schnee ist fast weiß, im Wald etwas grauer;
   * ab etwa 35° Hangneigung kommt der Fels durch.
   */
  bodenFarbe(x, y, normale, hoehe) {
    const winkel = (Math.acos(Math.min(1, normale[1])) * 180) / Math.PI;
    const r = wertRauschen(x / 140, y / 140);
    const fels = Math.max(0, Math.min(1, (winkel - 33 - r * 8) / 12));
    let farbe = [0.95, 0.965, 0.99];
    if (this.istWald(x, y)) farbe = [0.86, 0.89, 0.9];
    else if (hoehe < BAUMGRENZE - 300 && r < 0.35) farbe = [0.92, 0.935, 0.95];
    return { farbe, fels };
  }

  /** Nadelbäume als kleine Kegel in zwei Stufen, oben mit Schnee. */
  /**
   * Natur: Fichten (drei Stufen mit Stamm), schlanke Tannen, junge Bäume am Waldrand,
   * einzelne Bäume über der Baumgrenze und Felsbrocken an steilen Stellen.
   * Entlang Pisten, Liften und Stationen bleiben Schneisen frei.
   */
  baueBaeume(H, state) {
    const g = this.gel.groesse;
    const ZELLE = 12;
    const frei = new Set();
    const markiere = (p, r) => {
      const n = Math.ceil(r / ZELLE);
      const cx = Math.floor(p.x / ZELLE);
      const cy = Math.floor(p.y / ZELLE);
      for (let dy = -n; dy <= n; dy++) for (let dx = -n; dx <= n; dx++) if ((dx * dx + dy * dy) * ZELLE * ZELLE <= r * r) frei.add((cx + dx) * 100003 + cy + dy);
    };
    if (state) {
      for (const p of state.pisten) for (const q of abtasten(p.punkte, 8)) markiere(q, 24);
      for (const l of state.lifte) {
        const a = knotenById(state, l.von);
        const b = knotenById(state, l.nach);
        if (a && b) for (const q of abtasten([a, b], 8)) markiere(q, 10);
      }
      for (const k of state.knoten) markiere(k, 30);
    }
    const istFrei = (x, y) => !frei.size || !frei.has(Math.floor(x / ZELLE) * 100003 + Math.floor(y / ZELLE));
    const skala = Math.max(0.6, Math.min(3, g / 7000));
    const abstandB = Math.max(15, g / 250);
    const MAX = BERUEHRUNG ? 6000 : 12000;
    const SEITEN = 5;
    const PRO_BAUM = (3 * SEITEN * 3 + 18) * 9;
    const daten = new Float32Array(MAX * PRO_BAUM + 4000 * 24 * 9);
    let o = 0;
    const ecke = (p, nn, f) => {
      daten[o++] = p[0]; daten[o++] = p[1]; daten[o++] = p[2];
      daten[o++] = nn[0]; daten[o++] = nn[1]; daten[o++] = nn[2];
      daten[o++] = f[0]; daten[o++] = f[1]; daten[o++] = f[2];
    };
    const gitter = new Map();
    const merke = (x, y, r) => {
      const zelle = Math.floor(x / 8) * 100003 + Math.floor(y / 8);
      if (!gitter.has(zelle)) gitter.set(zelle, []);
      gitter.get(zelle).push(x, y, r);
    };
    const weiss = [0.88, 0.91, 0.96];
    const stamm = [0.34, 0.25, 0.2];

    const baum = (jx, jy, groesse, art, t) => {
      const hoch = groesse * skala;
      const cx = jx - g / 2;
      const cz = jy - g / 2;
      const boden = H(jx, jy) - 0.6;
      const dreh = t * 6.28;
      const gruen = art === 'tanne' ? [0.13 + t * 0.04, 0.24 + t * 0.05, 0.22 + t * 0.03] : [0.16 + t * 0.05, 0.28 + t * 0.06, 0.24 + t * 0.04];
      const stufe = (unten, spitze, radius, schnee) => {
        const tip = [cx, spitze, cz];
        const oben = gruen.map((c, i) => c + (weiss[i] - c) * schnee);
        for (let k = 0; k < SEITEN; k++) {
          const w1 = dreh + (k / SEITEN) * Math.PI * 2;
          const w2 = dreh + ((k + 1) / SEITEN) * Math.PI * 2;
          const wm = (w1 + w2) / 2;
          const nn = v3.norm([Math.cos(wm), (radius / (spitze - unten)) * 1.2, Math.sin(wm)]);
          ecke([cx + Math.cos(w1) * radius, unten, cz + Math.sin(w1) * radius], nn, gruen);
          ecke([cx + Math.cos(w2) * radius, unten, cz + Math.sin(w2) * radius], nn, gruen);
          ecke(tip, nn, oben);
        }
      };
      // Stamm als dreiseitiges Prisma
      const r = Math.max(0.25, hoch * 0.025);
      for (let k = 0; k < 3; k++) {
        const w1 = dreh + (k / 3) * Math.PI * 2;
        const w2 = dreh + ((k + 1) / 3) * Math.PI * 2;
        const a = [cx + Math.cos(w1) * r, boden, cz + Math.sin(w1) * r];
        const b = [cx + Math.cos(w2) * r, boden, cz + Math.sin(w2) * r];
        const a2 = [a[0], boden + hoch * 0.3, a[2]];
        const b2 = [b[0], boden + hoch * 0.3, b[2]];
        const nn = [Math.cos((w1 + w2) / 2), 0, Math.sin((w1 + w2) / 2)];
        for (const q of [a, b, b2, a, b2, a2]) ecke(q, nn, stamm);
      }
      if (art === 'tanne') {
        const breit = hoch * 0.2;
        stufe(boden + hoch * 0.15, boden + hoch * 0.6, breit, 0.35);
        stufe(boden + hoch * 0.4, boden + hoch * 0.82, breit * 0.75, 0.5);
        stufe(boden + hoch * 0.62, boden + hoch, breit * 0.5, 0.75);
      } else {
        const breit = hoch * (0.3 + t * 0.06);
        stufe(boden + hoch * 0.12, boden + hoch * 0.55, breit, 0.4);
        stufe(boden + hoch * 0.35, boden + hoch * 0.8, breit * 0.74, 0.55);
        stufe(boden + hoch * 0.58, boden + hoch, breit * 0.48, 0.8);
      }
      merke(jx, jy, Math.max(1.2, r * 3.5));
    };

    let anzahl = 0;
    for (let y = abstandB / 2; y < g && anzahl < MAX; y += abstandB) {
      for (let x = abstandB / 2; x < g && anzahl < MAX; x += abstandB) {
        const jx = x + (zufall(Math.floor(x), Math.floor(y)) - 0.5) * abstandB * 0.95;
        const jy = y + (zufall(Math.floor(y), Math.floor(x)) - 0.5) * abstandB * 0.95;
        if (!istFrei(jx, jy)) continue;
        const t = zufall(Math.floor(jx), Math.floor(jy * 2));
        const wald = this.istWald(jx, jy);
        const h = hoeheBei(this.gel, jx, jy);
        if (wald) {
          if (zufall(Math.floor(jx * 3), Math.floor(jy * 7)) > this.walddichte(jx, jy)) {
            // Lichtung oder Waldrand: manchmal ein junger Baum
            if (t < 0.12) {
              anzahl++;
              baum(jx, jy, 6 + t * 30, 'fichte', t);
            }
            continue;
          }
          anzahl++;
          baum(jx, jy, 18 + t * 18, t < 0.3 ? 'tanne' : 'fichte', t);
        } else if (h < BAUMGRENZE + 180 && t < 0.035 && neigungBei(this.gel, jx, jy) < 60) {
          // Einzelne, kleinere Bäume oberhalb des Waldes
          anzahl++;
          baum(jx, jy, 8 + t * 120, 'fichte', t);
        }
      }
    }

    // Felsbrocken: an steilen Hängen und im hochalpinen Gelände, oft in Gruppen
    const abstandF = Math.max(30, g / 160);
    let felsen = 0;
    for (let y = abstandF / 2; y < g && felsen < 4000; y += abstandF) {
      for (let x = abstandF / 2; x < g && felsen < 4000; x += abstandF) {
        const z = zufall(Math.floor(x * 7), Math.floor(y * 3));
        const neigung = neigungBei(this.gel, x, y);
        const h = hoeheBei(this.gel, x, y);
        const chance = (neigung > 55 ? 0.5 : 0) + (h > BAUMGRENZE + 150 ? 0.18 : 0.02);
        if (z > chance) continue;
        const gruppe = 1 + Math.floor(zufall(Math.floor(x), Math.floor(y * 5)) * 3);
        for (let k = 0; k < gruppe; k++) {
          const fx = x + (zufall(Math.floor(x) + k, Math.floor(y)) - 0.5) * abstandF;
          const fy = y + (zufall(Math.floor(y) + k * 3, Math.floor(x)) - 0.5) * abstandF;
          if (!istFrei(fx, fy)) continue;
          const groesse = (1.2 + zufall(Math.floor(fx * 3), Math.floor(fy)) * 4.5) * Math.min(2, skala);
          this.fels(ecke, fx - g / 2, H(fx, fy) - groesse * 0.35, fy - g / 2, groesse, zufall(Math.floor(fx), Math.floor(fy * 9)));
          merke(fx, fy, groesse * 0.85);
          felsen++;
        }
      }
    }
    this.baumNetz.setze(daten.subarray(0, o));
    this.baumGitter = gitter;
  }

  /** Ein unregelmäßiger Felsbrocken (verzogenes Oktaeder), oben mit Schnee. */
  fels(ecke, cx, cy, cz, r, t) {
    const z = (k) => 0.7 + zufall(Math.floor(t * 1000) + k, k * 7) * 0.6;
    const p = [
      [cx + r * z(1), cy + r * 0.2, cz], [cx - r * z(2), cy + r * 0.1, cz], [cx, cy + r * 0.15, cz + r * z(3)],
      [cx, cy + r * 0.25, cz - r * z(4)], [cx + r * 0.2, cy + r * z(5) * 0.9, cz - r * 0.1], [cx, cy - r * 0.3, cz],
    ];
    const flaechen = [[4, 0, 3], [4, 3, 1], [4, 1, 2], [4, 2, 0], [5, 3, 0], [5, 1, 3], [5, 2, 1], [5, 0, 2]];
    const grau = [0.42 + t * 0.08, 0.41 + t * 0.07, 0.4 + t * 0.06];
    for (const [a, b, c] of flaechen) {
      let nn = v3.norm(v3.cross(v3.sub(p[b], p[a]), v3.sub(p[c], p[a])));
      if (v3.dot(nn, v3.sub(p[a], [cx, cy, cz])) < 0) nn = v3.mul(nn, -1);
      const farbe = nn[1] > 0.55 ? [0.93, 0.95, 0.98] : grau;
      ecke(p[a], nn, farbe);
      ecke(p[b], nn, farbe);
      ecke(p[c], nn, farbe);
    }
  }

  hoehe3d(x, y) {
    return (hoeheBei(this.gel, x, y) - this.gel.min) * UEBERHOEHUNG * this.hoehenSkala;
  }

  /** Wie zu3d, aber ohne Stauchung: für Netze, die die Matrix ohnehin staucht. */
  zu3dRoh(p, ueber = 0) {
    const g = this.gel.groesse;
    return [p.x - g / 2, (hoeheGlatt(this.gel, p.x, p.y) - this.gel.min) * UEBERHOEHUNG + ueber, p.y - g / 2];
  }

  zu3d(p, ueber = 0) {
    const g = this.gel.groesse;
    return [p.x - g / 2, ((hoeheBei(this.gel, p.x, p.y) - this.gel.min) * UEBERHOEHUNG + ueber) * this.hoehenSkala, p.y - g / 2];
  }

  // ----- Anlagen als Geometrie -----

  baueAnlagen(state) {
    // Pistenfläche als Zellen von 10 m (bis 21 m neben der Mittellinie): für Fahrphysik und Nahfeld
    const Z = 10;
    const zellen = new Set();
    for (const p of state.pisten) {
      for (const q of abtasten(p.punkte, 6)) {
        const cx = Math.floor(q.x / Z);
        const cy = Math.floor(q.y / Z);
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (Math.hypot(dx, dy) * Z <= 21) zellen.add((cx + dx) * 100003 + cy + dy);
      }
    }
    this.pistenZellen = zellen;
    this.nah = null;
    const daten = [];
    const linien = [];
    const quader = (mitte, bx, hy, bz, farbe, dach = null) => {
      const [cx, cy, cz] = mitte;
      const ecken = [
        [cx - bx, cy, cz - bz], [cx + bx, cy, cz - bz], [cx + bx, cy, cz + bz], [cx - bx, cy, cz + bz],
        [cx - bx, cy + hy, cz - bz], [cx + bx, cy + hy, cz - bz], [cx + bx, cy + hy, cz + bz], [cx - bx, cy + hy, cz + bz],
      ];
      const flaechen = [[4, 5, 6, 7, [0, 1, 0]], [0, 1, 5, 4, [0, 0, -1]], [1, 2, 6, 5, [1, 0, 0]], [2, 3, 7, 6, [0, 0, 1]], [3, 0, 4, 7, [-1, 0, 0]]];
      for (const [a, b, c, d, nn] of flaechen) {
        for (const i of [a, b, c, a, c, d]) daten.push(...ecken[i], ...nn, ...farbe);
      }
      if (dach) {
        const spitze = cy + hy + bx * 0.9;
        const dreiecke = [
          [[cx - bx * 1.15, cy + hy, cz - bz * 1.1], [cx + bx * 1.15, cy + hy, cz - bz * 1.1], [cx + bx * 1.15, spitze, cz], [0, 0.7, -0.7]],
          [[cx - bx * 1.15, cy + hy, cz - bz * 1.1], [cx + bx * 1.15, spitze, cz], [cx - bx * 1.15, spitze, cz], [0, 0.7, -0.7]],
          [[cx - bx * 1.15, cy + hy, cz + bz * 1.1], [cx + bx * 1.15, spitze, cz], [cx + bx * 1.15, cy + hy, cz + bz * 1.1], [0, 0.7, 0.7]],
          [[cx - bx * 1.15, cy + hy, cz + bz * 1.1], [cx - bx * 1.15, spitze, cz], [cx + bx * 1.15, spitze, cz], [0, 0.7, 0.7]],
        ];
        for (const [a, b, c, nn] of dreiecke) for (const p of [a, b, c]) daten.push(...p, ...nn, ...dach);
      }
    };

    // Pisten als präparierte Bänder, mit Markierungsstangen in der Pistenfarbe an den Rändern
    for (const p of state.pisten) {
      this.band(daten, p.punkte, 40, [1, 1, 1], 0.8);
      const farbe = hexZuRgb(SCHWIERIGKEITEN[p.schwierigkeit].farbe);
      const proben = abtasten(p.punkte, 30);
      for (let i = 1; i < proben.length - 1; i++) {
        const a = proben[i - 1];
        const b = proben[i + 1];
        const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const nx = -(b.y - a.y) / l;
        const ny = (b.x - a.x) / l;
        for (const seite of [-21, 21]) {
          const q = { x: proben[i].x + nx * seite, y: proben[i].y + ny * seite };
          quader(this.zu3dRoh(q, 0), 0.1, 2.2, 0.1, farbe);
        }
      }
    }
    // Lifte: Seil, Stützen, Stationen
    for (const l of state.lifte) {
      const a = knotenById(state, l.von);
      const b = knotenById(state, l.nach);
      if (!a || !b) continue;
      const t = LIFT_TYPEN[l.typ];
      const farbe = [0.22, 0.25, 0.32];
      const hoch = l.typ === 'schlepplift' ? 7 : 14;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const stuetzen = Math.max(1, Math.floor(len / 150));
      let vorher = this.zu3dRoh(a, hoch);
      for (let i = 1; i <= stuetzen + 1; i++) {
        const q = { x: a.x + ((b.x - a.x) * i) / (stuetzen + 1), y: a.y + ((b.y - a.y) * i) / (stuetzen + 1) };
        const oben = this.zu3dRoh(q, hoch);
        if (i <= stuetzen) quader(this.zu3dRoh(q, 0), 0.45, hoch, 0.45, [0.55, 0.57, 0.6]);
        vorher = oben;
      }
      // Stationen stehen neben der Lifttrasse, damit Pistenstarts frei bleiben
      const lx = (b.x - a.x) / (len || 1);
      const ly = (b.y - a.y) / (len || 1);
      const seitlich = (p, r) => ({ x: p.x - ly * 15 + lx * r, y: p.y + lx * 15 + ly * r });
      quader(this.zu3dRoh(seitlich(a, -6), 0), 6, 6, 6, [0.93, 0.94, 0.97], farbe);
      quader(this.zu3dRoh(seitlich(b, 6), 0), 6, 6, 6, [0.93, 0.94, 0.97], farbe);
    }
    // Gebäude
    const proKnoten = new Map();
    for (const h of state.gebaeude) {
      const k = knotenById(state, h.knoten);
      if (!k) continue;
      const i = proKnoten.get(k.id) || 0;
      proKnoten.set(k.id, i + 1);
      const p = this.zu3dRoh({ x: k.x + 26 + i * 24, y: k.y - 18 }, 0);
      const holz = [0.62, 0.5, 0.4];
      const dach = [0.22, 0.25, 0.32];
      const farben = { huette: [holz, dach], verleih: [[0.9, 0.91, 0.94], dach], skischule: [[0.9, 0.91, 0.94], dach], parkhaus: [[0.72, 0.74, 0.78], null] }[h.typ];
      quader(p, 9, h.typ === 'parkhaus' ? 10 : 7, 7, farben[0], farben[1]);
    }
    if (state.eingang !== null) {
      const k = knotenById(state, state.eingang);
      if (k) quader(this.zu3dRoh({ x: k.x - 30, y: k.y + 20 }, 0), 22, 0.8, 16, [0.4, 0.45, 0.55]);
    }
    this.anlagenNetz.setze(daten);
    this.linienNetz.setze(linien);
  }

  /** Band entlang einer Linie, auf das Gelände gelegt. */
  band(daten, punkte, breite, farbe, ueber) {
    const proben = abtasten(punkte, 14);
    for (let i = 0; i < proben.length - 1; i++) {
      const a = proben[i];
      const b = proben[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l = Math.hypot(dx, dy) || 1;
      const nx = (-dy / l) * breite * 0.5;
      const ny = (dx / l) * breite * 0.5;
      const p1 = this.zu3dRoh({ x: a.x + nx, y: a.y + ny }, ueber);
      const p2 = this.zu3dRoh({ x: a.x - nx, y: a.y - ny }, ueber);
      const p3 = this.zu3dRoh({ x: b.x + nx, y: b.y + ny }, ueber);
      const p4 = this.zu3dRoh({ x: b.x - nx, y: b.y - ny }, ueber);
      const normale = v3.norm(v3.cross(v3.sub(p2, p1), v3.sub(p3, p1)));
      const nn = normale[1] < 0 ? v3.mul(normale, -1) : normale;
      for (const p of [p1, p2, p3, p3, p2, p4]) daten.push(...p, ...nn, ...farbe);
    }
  }

  // ----- Kamera -----

  kameraDaten() {
    const k = this.kamera;
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    if (this.fahrer && this.gel) return this.verfolgerKamera(w, h);
    const zielY = this.gel ? this.hoehe3d(k.x + this.gel.groesse / 2, k.z + this.gel.groesse / 2) : 0;
    const ziel = [k.x, zielY, k.z];
    const wk = this.winkel();
    const richtung = [Math.cos(wk.neigung) * Math.sin(wk.gier), Math.sin(wk.neigung), Math.cos(wk.neigung) * Math.cos(wk.gier)];
    const abstand = k.ortho ? this.gel.groesse * 3 : k.abstand;
    const auge = v3.add(ziel, v3.mul(richtung, abstand));
    if (this.gel && !k.ortho) {
      // Nie unter die Geländeoberfläche tauchen
      const g = this.gel.groesse;
      const bx = Math.max(0, Math.min(g, auge[0] + g / 2));
      const bz = Math.max(0, Math.min(g, auge[2] + g / 2));
      const boden = this.hoehe3d(bx, bz) + 25;
      if (auge[1] < boden) auge[1] = boden;
    }
    const ansicht = blickAuf(auge, ziel, [0, 1, 0]);
    const aspekt = w / h;
    const fov = 0.8;
    let proj;
    let halbH = 0;
    if (k.ortho) {
      halbH = k.abstand * Math.tan(fov / 2);
      proj = ortho(-halbH * aspekt, halbH * aspekt, -halbH, halbH, 1, abstand * 3);
    } else {
      proj = perspektive(fov, aspekt, Math.max(5, abstand * 0.01), abstand * 6 + this.gel.groesse * 3);
    }
    const vorne = v3.norm(v3.sub(ziel, auge));
    const rechts = v3.norm(v3.cross(vorne, [0, 1, 0]));
    const oben = v3.cross(rechts, vorne);
    // Höhen werden über die Matrix gestaucht, die Netze bleiben unverändert.
    const hs = this.gel ? this.hoehenSkala : 1;
    const stauchung = [1, 0, 0, 0, 0, hs, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const augeNetz = [auge[0], auge[1] / hs, auge[2]];
    return { auge, augeNetz, ziel, mvp: mal(mal(proj, ansicht), stauchung), vorne, rechts, oben, fov, aspekt, halbH, w, h };
  }

  /** Projektion eines Weltpunkts (2D-Koordinaten) auf den Bildschirm. */
  zuBild(p, ueber = 0) {
    const kd = this.kd || this.kameraDaten();
    const [x, y, z] = this.zu3dRoh(p, ueber);
    const m = kd.mvp;
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (cw <= 0) return { x: -9999, y: -9999, hinten: true };
    return { x: (cx / cw * 0.5 + 0.5) * kd.w, y: (1 - (cy / cw * 0.5 + 0.5)) * kd.h, w: cw };
  }

  /** Strahl durch einen Bildschirmpunkt mit dem Gelände schneiden (für Klicks). */
  zuWelt(sx, sy) {
    const kd = this.kameraDaten();
    const nx = (sx / kd.w) * 2 - 1;
    const ny = 1 - (sy / kd.h) * 2;
    let start;
    let richtung;
    if (this.kamera.ortho) {
      start = v3.add(kd.auge, v3.add(v3.mul(kd.rechts, nx * kd.halbH * kd.aspekt), v3.mul(kd.oben, ny * kd.halbH)));
      richtung = kd.vorne;
    } else {
      const t = Math.tan(kd.fov / 2);
      start = kd.auge;
      richtung = v3.norm(v3.add(kd.vorne, v3.add(v3.mul(kd.rechts, nx * t * kd.aspekt), v3.mul(kd.oben, ny * t))));
    }
    const g = this.gel.groesse;
    const unter = (p) => p[1] < this.hoehe3d(p[0] + g / 2, p[2] + g / 2);
    let vorher = 0;
    const max = g * 8;
    for (let t = 0; t < max; t += 8) {
      const p = v3.add(start, v3.mul(richtung, t));
      if (unter(p)) {
        let a = vorher;
        let b = t;
        for (let i = 0; i < 20; i++) {
          const m = (a + b) / 2;
          if (unter(v3.add(start, v3.mul(richtung, m)))) b = m;
          else a = m;
        }
        const q = v3.add(start, v3.mul(richtung, b));
        return { x: q[0] + g / 2, y: q[2] + g / 2 };
      }
      vorher = t;
    }
    // Kein Treffer: Schnitt mit der Grundebene
    const t = richtung[1] < 0 ? -start[1] / richtung[1] : 0;
    const q = v3.add(start, v3.mul(richtung, t));
    return { x: q[0] + g / 2, y: q[2] + g / 2 };
  }

  /** Kamera folgt dem Fahrer von hinten, leicht erhöht; das Sichtfeld weitet sich mit dem Tempo. */
  verfolgerKamera(w, h) {
    const f = this.fahrer;
    const g = this.gel.groesse;
    const p = [f.x - g / 2, f.z - this.gel.min, f.y - g / 2];
    const vk = this.verfolgKamera || (this.verfolgKamera = { richtung: f.blick, abstand: 9 });
    const dir = [Math.cos(vk.richtung), 0, Math.sin(vk.richtung)];
    // Schräg von oben mit viel Blick auf den Hang voraus
    const ziel = [p[0] + dir[0] * 7, p[1] + 0.4, p[2] + dir[2] * 7];
    const auge = [p[0] - dir[0] * vk.abstand, p[1] + 4.2 + vk.abstand * 0.32, p[2] - dir[2] * vk.abstand];
    const boden = this.bodenHoehe(auge[0] + g / 2, auge[2] + g / 2) - this.gel.min + 2;
    if (auge[1] < boden) auge[1] = boden;
    // Verdeckt eine Kuppe den Fahrer, hebt sich die Kamera (weich, siehe animiere)
    let anheben = 0;
    const kopf = [p[0], p[1] + 1.2, p[2]];
    for (const t of [0.3, 0.55, 0.8]) {
      const q = v3.add(auge, v3.mul(v3.sub(kopf, auge), t));
      const b = this.bodenHoehe(q[0] + g / 2, q[2] + g / 2) - this.gel.min + 0.8;
      if (q[1] < b) anheben = Math.max(anheben, (b - q[1]) / (1 - t));
    }
    vk.anhebenZiel = Math.min(25, anheben);
    auge[1] += vk.anheben || 0;
    const ansicht = blickAuf(auge, ziel, [0, 1, 0]);
    const aspekt = w / h;
    const fov = 0.95 + Math.min(0.3, f.tempo / 100);
    const proj = perspektive(fov, aspekt, 0.3, g * 2.5);
    const vorne = v3.norm(v3.sub(ziel, auge));
    const rechts = v3.norm(v3.cross(vorne, [0, 1, 0]));
    const oben = v3.cross(rechts, vorne);
    return { auge, augeNetz: auge, ziel, mvp: mal(proj, ansicht), vorne, rechts, oben, fov, aspekt, halbH: 0, w, h };
  }

  /** Skifahrer als kleine Figur: Ski, Beine, Oberkörper, Kopf; neigt sich in die Kurve. */
  baueFahrerNetz() {
    const f = this.fahrer;
    const g = this.gel.groesse;
    const daten = [];
    const basis = [f.x - g / 2, f.z - this.gel.min, f.y - g / 2];
    // Ski liegen auf dem Hang: Richtung und Seite folgen der Oberfläche
    const H = (x, y) => this.bodenHoehe(x, y);
    const c = Math.cos(f.richtung);
    const sn = Math.sin(f.richtung);
    const hVor = (H(f.x + c, f.y + sn) - H(f.x - c, f.y - sn)) / 2;
    const hSeite = (H(f.x - sn, f.y + c) - H(f.x + sn, f.y - c)) / 2;
    const skiVor = v3.norm([c, hVor, sn]);
    const skiSeite = v3.norm([-sn, hSeite, c]);
    const vor = [c, 0, sn];
    const lean = Math.max(-0.7, Math.min(0.7, -f.quer * 0.45));
    const rechts0 = [-vor[2], 0, vor[0]];
    const oben = v3.norm(v3.add([0, Math.cos(lean), 0], v3.mul(rechts0, Math.sin(lean))));
    const rechts = v3.norm(v3.cross(vor, oben).map((c) => -c));
    const box = (mitte, halb, farbe, achsen = [vor, oben, rechts]) => {
      const [a, b, c] = achsen;
      const ecke = (sx, sy, sz) => v3.add(mitte, v3.add(v3.mul(a, sx * halb[0]), v3.add(v3.mul(b, sy * halb[1]), v3.mul(c, sz * halb[2]))));
      const flaechen = [
        [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1], a], [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1], v3.mul(a, -1)],
        [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1], b], [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1], v3.mul(b, -1)],
        [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1], c], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1], v3.mul(c, -1)],
      ];
      for (const [p1, p2, p3, p4, nn] of flaechen) {
        const q = [p1, p2, p3, p4].map((pp) => ecke(...pp));
        for (const i of [0, 1, 2, 0, 2, 3]) daten.push(...q[i], ...nn, ...farbe);
      }
    };
    const S = 1.2; // etwas größer als echt, damit man die Figur gut sieht
    const auf = (p, hoehe) => v3.add(basis, v3.add(v3.mul(oben, hoehe * S), v3.mul(p, S)));
    const teil = (mitte, halb, farbe, achsen) => box(mitte, halb.map((h) => h * S), farbe, achsen);
    const sturz = f.sturz > 0;
    const hocke = sturz ? 1 : f.hocke;
    const jacke = f.farbe || [0.75, 0.16, 0.18];
    const hose = [0.24, 0.29, 0.4];
    const haut = [0.95, 0.83, 0.7];
    const helm = [0.14, 0.15, 0.19];
    // Ski (auf dem Hang)
    const skiOben = v3.norm(v3.cross(skiSeite, skiVor));
    const skiNormal = skiOben[1] < 0 ? v3.mul(skiOben, -1) : skiOben;
    for (const seite of [-0.15, 0.15]) box(v3.add(basis, v3.add(v3.mul(skiSeite, seite), v3.mul(skiNormal, 0.04))), [0.9, 0.025, 0.05], [0.18, 0.2, 0.26], [skiVor, skiNormal, skiSeite]);
    if (sturz) {
      // Liegt im Schnee
      teil(v3.add(basis, [0, 0.2, 0]), [0.75, 0.15, 0.22], jacke, [rechts0, [0, 1, 0], vor]);
      teil(v3.add(basis, v3.add(v3.mul(rechts0, 0.95), [0, 0.18, 0])), [0.12, 0.12, 0.12], helm);
    } else {
      const bein = 0.45 - hocke * 0.14;
      for (const seite of [-0.12, 0.12]) teil(auf(v3.mul(rechts, seite), bein), [0.08, bein, 0.075], hose);
      const rumpfH = bein * 2 + 0.3;
      const vorlage = hocke * 0.3;
      teil(auf(v3.mul(vor, vorlage), rumpfH), [0.13, 0.3 - hocke * 0.08, 0.2], jacke);
      // Arme nach vorn, Stöcke nach hinten unten
      for (const seite of [-1, 1]) {
        teil(auf(v3.add(v3.mul(rechts, seite * 0.26), v3.mul(vor, vorlage + 0.12)), rumpfH + 0.02), [0.13, 0.06, 0.055], jacke);
        teil(auf(v3.add(v3.mul(rechts, seite * 0.3), v3.mul(vor, vorlage - 0.05)), (rumpfH - 0.1) / 2), [0.015, (rumpfH - 0.1) / 2, 0.015], [0.2, 0.2, 0.22]);
      }
      teil(auf(v3.mul(vor, vorlage * 1.35), rumpfH + 0.43 - hocke * 0.1), [0.11, 0.11, 0.1], haut);
      teil(auf(v3.mul(vor, vorlage * 1.35), rumpfH + 0.5 - hocke * 0.1), [0.13, 0.08, 0.12], helm);
    }
    this.fahrerNetz.setze(daten);
  }

  verschiebe(dx, dy) {
    this.flug = null;
    if (this.weich) {
      // Laufenden weichen Zoom mitnehmen, damit sich Ziehen und Zoomen nicht stören
      this.kamera.abstand = this.weich.abstand;
      this.weich = null;
    }
    const k = this.kamera;
    const kd = this.kameraDaten();
    const pro = (k.ortho ? kd.halbH * 2 : k.abstand * 0.9) / kd.h;
    const rechts = v3.norm([kd.rechts[0], 0, kd.rechts[2]]);
    const g = this.gel.groesse;
    // Senkrecht von oben ist "vorne" auf dem Bildschirm die Richtung "oben" der Kamera.
    const vorBoden = Math.hypot(kd.vorne[0], kd.vorne[2]) > 0.2 ? v3.norm([kd.vorne[0], 0, kd.vorne[2]]) : v3.norm([kd.oben[0], 0, kd.oben[2]]);
    const sinN = Math.max(0.3, Math.sin(this.winkel().neigung));
    k.x = Math.max(-g * 0.6, Math.min(g * 0.6, k.x - rechts[0] * dx * pro + vorBoden[0] * dy * pro / sinN));
    k.z = Math.max(-g * 0.6, Math.min(g * 0.6, k.z - rechts[2] * dx * pro + vorBoden[2] * dy * pro / sinN));
  }

  drehe(dGier, dNeigung = 0) {
    this.flug = null;
    this.weich = null;
    this.kamera.gier += dGier;
    this.kamera.neigung = Math.max(0.15, Math.min(1.5, this.kamera.neigung + dNeigung));
  }

  /** Engste und weiteste Kameraentfernung. */
  grenzen() {
    const g = this.gel.groesse;
    return { min: Math.max(120, g * 0.015), max: g * 3 };
  }

  /** Zielzustand für einen Zoom, auf den Bildschirmpunkt (sx, sy) hin: Der Punkt bleibt unter dem Finger. */
  zoomZiel(basis, faktor, sx, sy) {
    const g = this.gel.groesse;
    const { min, max } = this.grenzen();
    const abstand = Math.max(min, Math.min(max, basis.abstand / faktor));
    const ziel = { abstand };
    if (sx !== undefined && sy !== undefined) {
      const w = this.zuWelt(sx, sy);
      const t = 1 - abstand / basis.abstand;
      const grenze = (v) => Math.max(-g * 0.6, Math.min(g * 0.6, v));
      ziel.x = grenze(basis.x + (w.x - g / 2 - basis.x) * t);
      ziel.z = grenze(basis.z + (w.y - g / 2 - basis.z) * t);
    }
    return ziel;
  }

  /** Sofort zoomen (zwei Finger): folgt den Fingern ohne Verzögerung. */
  zoome(faktor, sx, sy) {
    this.flug = null;
    this.weich = null;
    Object.assign(this.kamera, this.zoomZiel(this.kamera, faktor, sx, sy));
  }

  /** Weich zoomen (Mausrad, Knöpfe): Mehrere Schritte sammeln sich im Ziel, die Kamera gleitet hinterher. */
  zoomeWeich(faktor, sx, sy) {
    this.flug = null;
    const k = this.kamera;
    const basis = { x: k.x, z: k.z, abstand: k.abstand, ...this.weich };
    this.weich = { x: basis.x, z: basis.z, abstand: basis.abstand, ...this.zoomZiel(basis, faktor, sx, sy) };
  }

  fliegeZu(p, _skala, dauer = 0.7) {
    const g = this.gel.groesse;
    this.fliege({ x: p.x - g / 2, z: p.y - g / 2, abstand: Math.max(this.grenzen().min * 3, Math.min(this.kamera.abstand, g * 0.6)) }, dauer);
  }

  einpassen() {
    this.fliege({ x: 0, z: 0, abstand: this.gel.groesse * 1.7, neigung: 0.72 }, 0.8);
  }

  /** Iso-Ansicht: orthografisch, 45° gedreht, klassischer Neigungswinkel. */
  setzeIso(an) {
    const k = this.kamera;
    if (an) {
      this.vorIso = { gier: k.gier, neigung: k.neigung };
      k.ortho = true;
      this.fliege({ gier: Math.round((k.gier - Math.PI / 4) / (Math.PI / 2)) * (Math.PI / 2) + Math.PI / 4, neigung: Math.atan(1 / Math.SQRT2) }, 0.6);
    } else {
      k.ortho = false;
      if (this.vorIso) this.fliege(this.vorIso, 0.6);
    }
  }

  fliege(ziel, dauer) {
    this.weich = null;
    const k = this.kamera;
    const von = { x: k.x, z: k.z, gier: k.gier, neigung: k.neigung, abstand: k.abstand };
    this.flug = { von, nach: { ...von, ...ziel }, t: 0, dauer };
  }

  animiere(dt) {
    this.uhr += dt;
    if (this.fahrer && this.verfolgKamera) {
      // Blickrichtung und Abstand gleiten der Fahrt nach
      const vk = this.verfolgKamera;
      const d = Math.atan2(Math.sin(this.fahrer.blick - vk.richtung), Math.cos(this.fahrer.blick - vk.richtung));
      vk.richtung += d * Math.min(1, dt * 3.5);
      vk.abstand += (8.5 + Math.min(6, this.fahrer.tempo * 0.13) - vk.abstand) * Math.min(1, dt * 2);
      vk.anheben = (vk.anheben || 0) + ((vk.anhebenZiel || 0) - (vk.anheben || 0)) * Math.min(1, dt * 5);
    }
    this.effekte.aktualisiere(dt);
    if (this.flug) {
      const f = this.flug;
      f.t += dt;
      const e = easing.einAus(Math.min(1, f.t / f.dauer));
      for (const key of Object.keys(f.nach)) this.kamera[key] = f.von[key] + (f.nach[key] - f.von[key]) * e;
      if (f.t >= f.dauer) this.flug = null;
    }
    if (this.weich) {
      const f = 1 - Math.exp(-dt * 13);
      let fertig = true;
      for (const key of Object.keys(this.weich)) {
        const d = this.weich[key] - this.kamera[key];
        this.kamera[key] += d * f;
        if (Math.abs(d) > (key === 'abstand' ? this.kamera.abstand * 0.001 : 0.05)) fertig = false;
      }
      if (fertig) {
        Object.assign(this.kamera, this.weich);
        this.weich = null;
      }
    }
  }

  ploppe() {}

  // ----- Zeichnen -----

  zeichne(state, tag, ui) {
    if (!this.gel) return;
    const gl = this.gl;
    const dpr = Math.min(window.devicePixelRatio || 1, BERUEHRUNG ? 2 : 2.5);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    for (const c of [this.canvas, this.overlay]) {
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
    }
    const schluessel = JSON.stringify([state.pisten.map((p) => p.id), state.lifte.map((l) => [l.id, l.typ]), state.gebaeude.map((g) => g.id), state.eingang, state.knoten.length]);
    if (schluessel !== this.anlagenSchluessel) {
      this.anlagenSchluessel = schluessel;
      this.baueAnlagen(state);
      if (this.H) this.baueBaeume(this.H, state);
    }
    this.kd = this.kameraDaten();
    const kd = this.kd;
    this.skala = kd.h / (this.kamera.ortho ? kd.halbH * 2 : this.kamera.abstand); // grobe Pixel pro Meter

    // Licht nach Tageszeit: Sonne wandert von Osten nach Westen
    const anteil = tag && this.optionen.tageslicht ? tag.zeit / TAG_DAUER : 0.45;
    // Die Sonne steht nie ganz tief, sonst liegt der halbe Berg im Schatten; die Lichtfarbe folgt weiter der Uhrzeit
    const sonnenStand = this.fahrer ? Math.max(0.3, Math.min(0.68, anteil)) : Math.max(0.25, Math.min(0.75, anteil));
    const azimut = -Math.PI * 0.5 + sonnenStand * Math.PI;
    const hoehe = Math.sin(Math.max(0.08, Math.min(1, 0.2 + Math.sin(sonnenStand * Math.PI) * 0.9))) * 0.9;
    const licht = v3.norm([Math.sin(azimut), hoehe, -Math.cos(azimut) * 0.6]);
    const abend = Math.max(0, (anteil - 0.7) / 0.3);
    const morgen = Math.max(0, 1 - anteil / 0.15);
    const mitSchatten = this.optionen.schatten !== false;
    const lichtFarbe = mitSchatten
      ? [0.56 + abend * 0.12, 0.53 - abend * 0.12, 0.47 - abend * 0.22 + morgen * 0.05]
      : [0.5 + abend * 0.1, 0.49 - abend * 0.12, 0.46 - abend * 0.22 + morgen * 0.04];
    const sturm = state.wetter === 'sturm' && this.optionen.wetter;
    const himmel = sturm ? [0.82, 0.85, 0.9] : [0.86 + abend * 0.08, 0.9 - abend * 0.05 - morgen * 0.03, 0.98 - abend * 0.12];
    const umgebung = mitSchatten ? [0.56 + abend * 0.04, 0.62, 0.76 - abend * 0.08] : [0.66 + abend * 0.04, 0.69, 0.76 - abend * 0.08];
    this.himmel = himmel;

    // Nahfeld und Fahrer zuerst, damit sie auch Schatten werfen
    if (this.fahrer) {
      this.sichereNahfeld(this.fahrer.x, this.fahrer.y);
      this.baueFahrerNetz();
    }
    const schattenMVP = mitSchatten ? this.schattenPass(licht) : null;

    const mitTilt = this.optionen.tiltShift && !this.fahrer;
    if (mitTilt) this.bereiteZiel(gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.bindFramebuffer(gl.FRAMEBUFFER, mitTilt ? this.fbo : null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // Weicher Schatten unter dem Diorama
    const S = this.schatten;
    gl.useProgram(S.p);
    gl.uniformMatrix4fv(S.uni.uMVP, false, kd.mvp);
    gl.uniform1f(S.uni.uRand, 0.16);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);
    if (!this.fahrer) this.schattenNetz.zeichne(S, gl.TRIANGLES);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.POLYGON_OFFSET_FILL);

    const L = this.licht;
    gl.useProgram(L.p);
    gl.uniformMatrix4fv(L.uni.uMVP, false, kd.mvp);
    gl.uniform3fv(L.uni.uAuge, kd.augeNetz);
    gl.uniform3fv(L.uni.uLicht, licht);
    gl.uniform3fv(L.uni.uLichtFarbe, lichtFarbe);
    gl.uniform3fv(L.uni.uUmgebung, umgebung);
    gl.uniform3fv(L.uni.uNebel, himmel);
    if (this.fahrer) {
      // Draußen am Berg: Dunst in der Farbe des Horizonts, weite Flächen verblassen
      gl.uniform3fv(L.uni.uNebel, sturm ? [0.82, 0.85, 0.9] : [0.84, 0.89, 0.96]);
      gl.uniform1f(L.uni.uNebelDichte, sturm ? 1 / 700 : 1 / 2200);
    } else {
      gl.uniform1f(L.uni.uNebelDichte, (sturm ? 1.6 : 0.55) / (this.gel.groesse * 2.2));
    }
    gl.uniform1f(L.uni.uSchattenAn, schattenMVP ? 1 : 0);
    if (schattenMVP) {
      gl.uniformMatrix4fv(L.uni.uSchattenMVP, false, schattenMVP);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.schattenTextur);
      gl.uniform1i(L.uni.uSchattenKarte, 1);
      gl.uniform2f(L.uni.uSchattenPixel, 1 / this.schattenGroesse, 1 / this.schattenGroesse);
    } else {
      gl.uniformMatrix4fv(L.uni.uSchattenMVP, false, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    }
    const mitNah = this.fahrer && this.nah;
    if (mitNah) gl.uniform4f(L.uni.uLoch, this.nah.mx - this.gel.groesse / 2, this.nah.my - this.gel.groesse / 2, this.nah.halb - 6, 1);
    gl.polygonOffset(1, 1);
    this.gelaendeNetz.zeichne(L, gl.TRIANGLES);
    gl.uniform4f(L.uni.uLoch, 0, 0, 0, 0);
    if (mitNah) this.nahNetz.zeichne(L, gl.TRIANGLES);
    gl.polygonOffset(-1, -4);
    this.anlagenNetz.zeichne(L, gl.TRIANGLES);
    gl.polygonOffset(0, 0);
    this.baumNetz.zeichne(L, gl.TRIANGLES);
    if (this.fahrer) {
      this.fahrerNetz.zeichne(L, gl.TRIANGLES);
      this.gaesteNetz.zeichne(L, gl.TRIANGLES);
    }
    gl.polygonOffset(0, 0);

    const E = this.einfach;
    gl.useProgram(E.p);
    gl.uniformMatrix4fv(E.uni.uMVP, false, kd.mvp);
    gl.uniform1f(E.uni.uPunktSkala, this.kamera.ortho ? 1 : 900 * dpr);
    gl.uniform1f(E.uni.uRund, 0);
    this.linienNetz.zeichne(E, gl.LINES);
    if (this.fahrer) {
      // Spur im Schnee
      const f = this.fahrer;
      const g = this.gel.groesse;
      const p = [f.x - g / 2, f.z - this.gel.min + 0.08, f.y - g / 2];
      this.spur = this.spur || [];
      const letzte = this.spur.at(-1);
      if (f.amBoden && f.sturz <= 0 && (!letzte || Math.hypot(p[0] - letzte[0], p[2] - letzte[2]) > 1.2)) {
        if (letzte && Math.hypot(p[0] - letzte[0], p[2] - letzte[2]) < 6) this.spur.push(p);
        else this.spur.push(null, p);
        if (this.spur.length > 2400) this.spur.splice(0, this.spur.length - 2400);
        const linien = [];
        for (let i = 1; i < this.spur.length; i++) {
          const a = this.spur[i - 1];
          const b = this.spur[i];
          if (a && b) linien.push(...a, 0.72, 0.76, 0.86, 1, ...b, 0.72, 0.76, 0.86, 1);
        }
        this.spurNetz.setze(linien);
      }
      this.spurNetz.zeichne(E, gl.LINES);
    }
    if (this.optionen.hoehenlinien && !this.fahrer) {
      // Im vollen 3D nur die kräftigen Linien, in der Karte alle
      this.konturNetz.zeichne(E, gl.LINES);
      if (this.mischung < 0.6) this.konturDuennNetz.zeichne(E, gl.LINES);
    }

    // Gäste und umlaufende Kabinen als Punkte
    const punkte = [];
    const JACKEN = [[0.84, 0.2, 0.2], [0.95, 0.74, 0.16], [0.16, 0.42, 0.82], [0.12, 0.13, 0.16], [0.92, 0.46, 0.12], [0.52, 0.24, 0.62], [0.18, 0.58, 0.42], [0.95, 0.95, 0.97]];
    const gross = this.kamera.ortho ? 5 * dpr : 6;
    const figuren = [];
    if (tag) {
      for (const g of tag.gaeste) {
        if (g.zustand === 'weg' || g.zustand === 'unterwegs' || g.zustand === 'huette') continue;
        const pos = gastPosition(state, tag, g);
        if (!pos) continue;
        let { x, y } = pos;
        if (this.fahrer && g.zustand !== 'lift' && Math.hypot(x - this.fahrer.x, y - this.fahrer.y) < 260) {
          // In der Nähe: echte kleine Figuren, auf der Piste in eigenen Schwüngen
          let richtung = g.id;
          if (g.zustand === 'piste') {
            const weiter = gastPosition(state, tag, { ...g, fortschritt: Math.min(1, g.fortschritt + 0.004) });
            if (weiter) richtung = Math.atan2(weiter.y - y, weiter.x - x);
            const schwung = Math.sin(g.fortschritt * 40 + g.id) * 11;
            x += -Math.sin(richtung) * schwung;
            y += Math.cos(richtung) * schwung;
            richtung += Math.cos(g.fortschritt * 40 + g.id) * 0.6;
          } else {
            const winkel = g.id * 2.399;
            const r = 12 + Math.sqrt(g.id % 60) * 4;
            x += Math.cos(winkel) * r;
            y += Math.sin(winkel) * r;
          }
          const gg = this.gel.groesse;
          figur(figuren, [x - gg / 2, this.detailHoehe(x, y) - this.gel.min, y - gg / 2], richtung, JACKEN[(g.id * 7) % JACKEN.length], g.zustand === 'piste');
          continue;
        }
        if (g.zustand !== 'lift' && g.zustand !== 'piste') {
          const winkel = g.id * 2.399;
          const r = 12 + Math.sqrt(g.id % 60) * 4;
          x += Math.cos(winkel) * r;
          y += Math.sin(winkel) * r;
        }
        const hoch = g.zustand === 'lift' ? (state.lifte.find((l) => l.id === g.kante.id)?.typ === 'schlepplift' ? 2 : 11) : 2.5;
        punkte.push(...this.zu3dRoh({ x, y }, hoch), ...JACKEN[(g.id * 7) % JACKEN.length], gross);
      }
    }
    for (const l of state.lifte) {
      if (l.typ === 'schlepplift') continue;
      const a = knotenById(state, l.von);
      const b = knotenById(state, l.nach);
      if (!a || !b) continue;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const abstandM = l.typ === 'gondel' ? 60 : 35;
      const versatz = (this.uhr * LIFT_TYPEN[l.typ].tempo) % abstandM;
      for (let d = versatz; d < len; d += abstandM) {
        const t = d / len;
        punkte.push(...this.zu3dRoh({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, 12), ...[0.22, 0.25, 0.32], gross * (l.typ === 'gondel' ? 1.6 : 1.1));
      }
    }
    if (this.fahrer) this.gaesteNetz.setze(figuren);
    this.punkteNetz.setze(punkte);
    gl.uniform1f(E.uni.uRund, 1);
    this.punkteNetz.zeichne(E, gl.POINTS);

    if (mitTilt) this.tiltPass(dpr);
    this.zeichneOverlay(state, tag, ui, dpr, w, h, anteil);
  }

  /**
   * Schattenkarte rendern: Tiefe aus Sicht der Sonne über einem Ausschnitt um den Fahrer
   * bzw. um den Kamerapunkt. Liefert die Matrix für den Lichtpass.
   */
  schattenPass(licht) {
    const gl = this.gl;
    const N = BERUEHRUNG ? 1024 : 2048;
    if (!this.schattenFbo || this.schattenGroesse !== N) {
      this.schattenGroesse = N;
      this.schattenFbo = gl.createFramebuffer();
      this.schattenTextur = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.schattenTextur);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const tiefe = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, tiefe);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, N, N);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.schattenFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.schattenTextur, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, tiefe);
    }
    const g = this.gel.groesse;
    const hs = this.hoehenSkala;
    let mitte;
    let halb;
    if (this.fahrer) {
      mitte = [this.fahrer.x - g / 2, (this.fahrer.z - this.gel.min) * hs, this.fahrer.y - g / 2];
      halb = 170;
    } else {
      const k = this.kamera;
      mitte = [k.x, this.hoehe3d(k.x + g / 2, k.z + g / 2), k.z];
      halb = Math.max(350, Math.min(g * 0.75, (k.ortho ? k.abstand : k.abstand) * 0.85));
    }
    // Auf Texel ausrichten, damit Schattenkanten beim Bewegen nicht flimmern
    const L = licht[1] > 0.05 ? licht : v3.norm([licht[0], 0.05, licht[2]]);
    const xAchse = v3.norm(v3.cross([0, 0, 1], L));
    const yAchse = v3.cross(L, xAchse);
    const texel = (2 * halb) / N;
    const px = v3.dot(mitte, xAchse);
    const py = v3.dot(mitte, yAchse);
    mitte = v3.sub(mitte, v3.add(v3.mul(xAchse, px - Math.round(px / texel) * texel), v3.mul(yAchse, py - Math.round(py / texel) * texel)));
    const weite = Math.max(halb * 4, (this.gel.max - this.gel.min) * 2 + 400);
    // In der Übersicht nur neu zeichnen, wenn sich Kamera, Sonne oder Anlagen merklich ändern
    const schluessel = [Math.round(mitte[0] / (texel * 6)), Math.round(mitte[2] / (texel * 6)), Math.round(halb / 20), Math.round(L[0] * 400), Math.round(L[1] * 400), Math.round(L[2] * 400), this.anlagenSchluessel, hs.toFixed(3)].join('|');
    if (!this.fahrer && schluessel === this.schattenSchluessel && this.schattenMatrix) return this.schattenMatrix;
    this.schattenSchluessel = this.fahrer ? null : schluessel;
    const auge = v3.add(mitte, v3.mul(L, weite));
    const ansicht = blickAuf(auge, mitte, [0, 0, 1]);
    const proj = ortho(-halb, halb, -halb, halb, 1, weite * 2);
    const stauchung = [1, 0, 0, 0, 0, hs, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const mvp = mal(mal(proj, ansicht), stauchung);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.schattenFbo);
    gl.viewport(0, 0, N, N);
    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(2, 4);
    const T = this.tiefenProgramm;
    gl.useProgram(T.p);
    gl.uniformMatrix4fv(T.uni.uMVP, false, mvp);
    const mitNah = this.fahrer && this.nah;
    if (mitNah) gl.uniform4f(T.uni.uLoch, this.nah.mx - g / 2, this.nah.my - g / 2, this.nah.halb - 6, 1);
    else gl.uniform4f(T.uni.uLoch, 0, 0, 0, 0);
    this.gelaendeNetz.zeichne(T, gl.TRIANGLES);
    gl.uniform4f(T.uni.uLoch, 0, 0, 0, 0);
    if (mitNah) this.nahNetz.zeichne(T, gl.TRIANGLES);
    this.anlagenNetz.zeichne(T, gl.TRIANGLES);
    this.baumNetz.zeichne(T, gl.TRIANGLES);
    if (this.fahrer) {
      this.fahrerNetz.zeichne(T, gl.TRIANGLES);
      this.gaesteNetz.zeichne(T, gl.TRIANGLES);
    }
    gl.polygonOffset(0, 0);
    this.schattenMatrix = mvp;
    return mvp;
  }

  bereiteZiel(w, h) {
    const gl = this.gl;
    if (this.fbo && this.fboW === w && this.fboH === h) return;
    this.fboW = w;
    this.fboH = h;
    this.fbo = this.fbo || gl.createFramebuffer();
    this.textur = this.textur || gl.createTexture();
    this.tiefe = this.tiefe || gl.createRenderbuffer();
    gl.bindTexture(gl.TEXTURE_2D, this.textur);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.tiefe);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.textur, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.tiefe);
  }

  tiltPass(dpr) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.disable(gl.DEPTH_TEST);
    const T = this.tilt;
    gl.useProgram(T.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textur);
    gl.uniform1i(T.uni.uBild, 0);
    gl.uniform2f(T.uni.uPixel, 1 / gl.drawingBufferWidth, 1 / gl.drawingBufferHeight);
    gl.uniform1f(T.uni.uStaerke, 1.6 * dpr);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bildNetz);
    const ort = T.ort('aPos');
    gl.enableVertexAttribArray(ort);
    gl.vertexAttribPointer(ort, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.disableVertexAttribArray(ort);
  }

  /** 2D-Ebene über der 3D-Szene: Namen, Bauvorschau, Beträge, Partikel, Schnee. */
  zeichneOverlay(state, tag, ui, dpr, w, h, anteil) {
    const ctx = this.octx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (this.fahrer) {
      if (tag) tag.ereignisse.length = 0;
      if (this.optionen.wetter) {
        const staerke = { neuschnee: 0.8, sturm: 1, wolken: 0.15 }[state.wetter] ?? 0;
        this.effekte.zeichneSchnee(ctx, w, h, ui.bildDt ?? 0.016, staerke, (state.wetter === 'sturm' ? 160 : 10) - this.fahrer.tempo * 4);
      }
      this.effekte.zeichne(ctx);
      return;
    }
    const linie = (punkte, ueber) => {
      ctx.beginPath();
      punkte.forEach((q, k) => {
        const b = this.zuBild(q, ueber);
        if (k) ctx.lineTo(b.x, b.y);
        else ctx.moveTo(b.x, b.y);
      });
    };
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const zoomStaerke = Math.max(0.6, Math.min(1.4, this.skala * 4));
    // Pisten: farbige Linie mit weißem Rand
    const pistenProben = state.pisten.map((p) => abtasten(p.punkte, 18));
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 7 * zoomStaerke;
    for (const pr of pistenProben) { linie(pr, 2); ctx.stroke(); }
    state.pisten.forEach((p, k) => {
      ctx.strokeStyle = SCHWIERIGKEITEN[p.schwierigkeit].farbe;
      ctx.lineWidth = 3.6 * zoomStaerke;
      linie(pistenProben[k], 2);
      ctx.stroke();
    });
    // Lifte: feine dunkle Seillinie mit Stationspunkten
    for (const l of state.lifte) {
      const a = knotenById(state, l.von);
      const b = knotenById(state, l.nach);
      if (!a || !b) continue;
      const s1 = this.zuBild(a, l.typ === 'schlepplift' ? 7 : 14);
      const s2 = this.zuBild(b, l.typ === 'schlepplift' ? 7 : 14);
      ctx.strokeStyle = 'rgba(28,36,54,0.8)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(s1.x, s1.y);
      ctx.lineTo(s2.x, s2.y);
      ctx.stroke();
      for (const s of [s1, s2]) {
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(s.x, s.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1c2436';
        ctx.beginPath();
        ctx.arc(s.x, s.y, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Beschriftungen: Pillen mit rundem Symbol, Name und Höhe; überlappende werden weggelassen.
    const belegt = [];
    // Höhenangaben an den dicken Höhenlinien, vor allem in der flachen Kartenansicht
    if (this.optionen.hoehenlinien && this.konturMarken && this.mischung < 0.75) {
      ctx.globalAlpha = Math.min(1, (0.75 - this.mischung) * 3);
      ctx.font = '500 9.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const genutzt = [];
      for (const km of this.konturMarken) {
        const b = this.zuBild(km, 2);
        if (b.hinten || b.x < 0 || b.y < 0 || b.x > w || b.y > h) continue;
        if (genutzt.some((o) => Math.abs(o.x - b.x) < 70 && Math.abs(o.y - b.y) < 40)) continue;
        genutzt.push(b);
        const text = `${km.h}`;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.strokeText(text, b.x, b.y);
        ctx.fillStyle = '#6f7891';
        ctx.fillText(text, b.x, b.y);
      }
      ctx.globalAlpha = 1;
      ctx.textAlign = 'start';
      ctx.textBaseline = 'alphabetic';
    }
    const TINTE = '#1c2436';
    const schatten = () => {
      ctx.shadowColor = 'rgba(28,36,54,0.18)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 3;
    };
    // Runde Marke mit eigenem Symbol (Eingang, Gebäude)
    const marke = (p, sym, wichtig = false) => {
      if (p.hinten || p.x < -30 || p.y < -30 || p.x > w + 30 || p.y > h + 30) return;
      const r = 13;
      const cy = p.y - r - 7;
      const box = { x: p.x - r, y: cy - r, r: p.x + r, u: cy + r };
      if (!wichtig && belegt.some((o) => box.x < o.r + 3 && box.r > o.x - 3 && box.y < o.u + 3 && box.u > o.y - 3)) return;
      belegt.push(box);
      ctx.save();
      schatten();
      ctx.fillStyle = TINTE;
      ctx.beginPath();
      ctx.arc(p.x, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = TINTE;
      ctx.beginPath();
      ctx.moveTo(p.x - 4, cy + r - 2);
      ctx.lineTo(p.x + 4, cy + r - 2);
      ctx.lineTo(p.x, cy + r + 5);
      ctx.fill();
      zeichneSymbol(ctx, sym, p.x, cy, 16, '#fff', 2);
    };
    // Gipfelschild: Name und Höhe in einer Zeile
    const schild = (p, name, zusatz) => {
      if (p.hinten || p.x < -50 || p.y < -50 || p.x > w + 50 || p.y > h + 50) return;
      ctx.font = '600 11.5px system-ui, sans-serif';
      const bn = ctx.measureText(name).width;
      ctx.font = '400 11px system-ui, sans-serif';
      const bz = ctx.measureText(zusatz).width;
      const breite = 22 + bn + 6 + bz + 10;
      const hoehe = 24;
      const x = p.x - breite / 2;
      const y = p.y - hoehe - 7;
      const box = { x, y, r: x + breite, u: y + hoehe };
      if (belegt.some((o) => box.x < o.r + 4 && box.r > o.x - 4 && box.y < o.u + 3 && box.u > o.y - 3)) return;
      belegt.push(box);
      ctx.save();
      schatten();
      ctx.fillStyle = 'rgba(255,255,255,0.94)';
      ctx.beginPath();
      ctx.roundRect(x, y, breite, hoehe, hoehe / 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = 'rgba(255,255,255,0.94)';
      ctx.beginPath();
      ctx.moveTo(p.x - 4, y + hoehe - 0.5);
      ctx.lineTo(p.x + 4, y + hoehe - 0.5);
      ctx.lineTo(p.x, y + hoehe + 5);
      ctx.fill();
      zeichneSymbol(ctx, 'gipfel', x + 14, y + hoehe / 2, 11, '#8b93a5', 1.5);
      ctx.textBaseline = 'middle';
      ctx.fillStyle = TINTE;
      ctx.font = '600 11.5px system-ui, sans-serif';
      ctx.fillText(name, x + 22, y + hoehe / 2 + 0.5);
      ctx.fillStyle = '#8b93a5';
      ctx.font = '400 11px system-ui, sans-serif';
      ctx.fillText(zusatz, x + 22 + bn + 6, y + hoehe / 2 + 0.5);
      ctx.textBaseline = 'alphabetic';
    };
    if (state.eingang !== null) {
      const k = knotenById(state, state.eingang);
      if (k) marke(this.zuBild(k, 10), 'eingang', true);
    }
    const proKnoten = new Map();
    for (const g of state.gebaeude) {
      const k = knotenById(state, g.knoten);
      if (!k) continue;
      const i = proKnoten.get(k.id) || 0;
      proKnoten.set(k.id, i + 1);
      marke(this.zuBild({ x: k.x + 26 + i * 24, y: k.y - 18 }, 14), GEBAEUDE[g.typ].symbol);
    }
    // Wartezeiten an den Talstationen, sobald sich eine Schlange bildet
    if (tag) {
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const l of state.lifte) {
        const n = tag.schlangen.get(`${l.id}:1`)?.length || 0;
        const minuten = Math.round((n * 60) / LIFT_TYPEN[l.typ].kapazitaet);
        if (minuten < 4) continue;
        const k = knotenById(state, l.von);
        if (!k) continue;
        const b = this.zuBild(k, 10);
        if (b.hinten) continue;
        const text = `${minuten} min`;
        const breite = ctx.measureText(text).width + 16;
        const y = b.y + 22;
        ctx.fillStyle = minuten >= 15 ? '#c4453f' : '#1c2436';
        ctx.beginPath();
        ctx.roundRect(b.x - breite / 2, y - 10, breite, 20, 10);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillText(text, b.x, y + 0.5);
      }
      ctx.textAlign = 'start';
      ctx.textBaseline = 'alphabetic';
    }
    // Nummernmarken der Pisten
    state.pisten.forEach((p, k) => {
      const pr = pistenProben[k];
      const m = this.zuBild(pr[Math.floor(pr.length * 0.4)], 4);
      if (m.hinten) return;
      const r = 9;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(m.x, m.y, r + 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = SCHWIERIGKEITEN[p.schwierigkeit].farbe;
      ctx.beginPath();
      ctx.arc(m.x, m.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(k + 1), m.x, m.y + 0.5);
      ctx.textAlign = 'start';
      ctx.textBaseline = 'alphabetic';
      belegt.push({ x: m.x - r, y: m.y - r, r: m.x + r, u: m.y + r });
    });
    for (const gp of this.gipfel || []) schild(this.zuBild(gp, 6), gp.name, `${Math.round(gp.h).toLocaleString('de-DE')} m`);

    // Auswahl hervorheben
    const a = ui.auswahl;
    if (a) {
      ctx.strokeStyle = 'rgba(180,140,79,0.9)';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (a.art === 'piste') {
        const p = state.pisten.find((x) => x.id === a.id);
        p?.punkte.forEach((q, i) => {
          const s = this.zuBild(q, 3);
          if (i) ctx.lineTo(s.x, s.y);
          else ctx.moveTo(s.x, s.y);
        });
      } else if (a.art === 'lift') {
        const l = state.lifte.find((x) => x.id === a.id);
        if (l) {
          const s1 = this.zuBild(knotenById(state, l.von), 12);
          const s2 = this.zuBild(knotenById(state, l.nach), 12);
          ctx.moveTo(s1.x, s1.y);
          ctx.lineTo(s2.x, s2.y);
        }
      }
      ctx.stroke();
    }

    // Bauvorschau
    const v = ui.vorschau;
    if (v) {
      ctx.setLineDash([8, 6]);
      ctx.lineWidth = 4;
      if (v.art === 'lift' && v.tal) {
        ctx.strokeStyle = v.fehler ? '#c4453f' : '#1c2436';
        const s1 = this.zuBild(v.tal, 12);
        const s2 = this.zuBild(v.berg, 12);
        ctx.beginPath();
        ctx.moveTo(s1.x, s1.y);
        ctx.lineTo(s2.x, s2.y);
        ctx.stroke();
      } else if (v.art === 'piste' && v.abschnitte?.length) {
        // Jeder Abschnitt in seiner örtlichen Schwierigkeit, bergauf rot gestrichelt
        ctx.setLineDash([]);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const pfad = (punkte) => {
          ctx.beginPath();
          punkte.forEach((q, i) => {
            const b = this.zuBild(q, 3);
            if (i) ctx.lineTo(b.x, b.y);
            else ctx.moveTo(b.x, b.y);
          });
        };
        ctx.strokeStyle = 'rgba(255,255,255,0.95)';
        ctx.lineWidth = 9;
        for (const t of v.abschnitte) {
          pfad(t.punkte);
          ctx.stroke();
        }
        for (const t of v.abschnitte) {
          ctx.strokeStyle = t.art === 'bergauf' ? '#c4453f' : SCHWIERIGKEITEN[t.art].farbe;
          ctx.lineWidth = 5;
          ctx.setLineDash(t.art === 'bergauf' ? [6, 5] : []);
          pfad(t.punkte);
          ctx.stroke();
        }
      } else if (v.art === 'piste' && v.punkte?.length) {
        ctx.strokeStyle = v.fehler ? '#c4453f' : SCHWIERIGKEITEN[v.schwierigkeit].farbe;
        ctx.beginPath();
        abtasten(v.punkte, 20).forEach((q, i) => {
          const s = this.zuBild(q, 3);
          if (i) ctx.lineTo(s.x, s.y);
          else ctx.moveTo(s.x, s.y);
        });
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    // Beim Bauen alle Stationen als Fangpunkte zeigen
    if (ui.werkzeug && ui.werkzeug !== 'ansehen' && ui.werkzeug !== 'abriss' && ui.werkzeug !== 'eingang') {
      const puls = 0.5 + 0.5 * Math.sin(this.uhr * 3);
      for (const k of state.knoten) {
        const b = this.zuBild(k, 2);
        if (b.hinten) continue;
        ctx.strokeStyle = `rgba(180,140,79,${0.35 + puls * 0.35})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(b.x, b.y, 9 + puls * 3, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (ui.zeiger && ui.einrasten) {
      const s = this.zuBild(ui.einrasten, 2);
      ctx.strokeStyle = '#b48c4f';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 10 + Math.sin(this.uhr * 6) * 1.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Beträge
    if (tag) {
      for (const e of tag.ereignisse.splice(0)) {
        if (e.art === 'geld') this.geldSammler.set(e.knoten, (this.geldSammler.get(e.knoten) || 0) + e.betrag);
      }
      if (this.uhr - this.geldUhr > 0.4) {
        this.geldUhr = this.uhr;
        for (const [knoten, betrag] of this.geldSammler) {
          const k = knotenById(state, knoten);
          if (!k) continue;
          const p = this.zuBild(k, 20);
          if (!p.hinten) this.effekte.betrag(p.x, p.y - 10, `+${Math.round(betrag).toLocaleString('de-DE')} €`);
          ui.beiGeld?.();
        }
        this.geldSammler.clear();
      }
    }
    if (this.optionen.tageslicht && tag && anteil > 0.88) {
      ctx.fillStyle = `rgba(70, 60, 120, ${((anteil - 0.88) / 0.12) * 0.12})`;
      ctx.fillRect(0, 0, w, h);
    }
    if (this.optionen.wetter) {
      const staerke = { neuschnee: 0.8, sturm: 1, wolken: 0.1 }[state.wetter] ?? 0;
      this.effekte.zeichneSchnee(ctx, w, h, ui.bildDt ?? 0.016, staerke, state.wetter === 'sturm' ? 160 : 10);
    }
    this.effekte.zeichne(ctx);
  }

  /** Anlage unter einem Bildschirmpunkt (über projizierte Linien). */
  treffer(state, sx, sy) {
    const nah = (a, b, r) => abstandZuStrecke({ x: sx, y: sy }, a, b) <= r;
    const proKnoten = new Map();
    for (const h of state.gebaeude) {
      const k = knotenById(state, h.knoten);
      if (!k) continue;
      const i = proKnoten.get(k.id) || 0;
      proKnoten.set(k.id, i + 1);
      const p = this.zuBild({ x: k.x + 26 + i * 24, y: k.y - 18 }, 14);
      if (Math.hypot(sx - p.x, sy - (p.y - 20)) < 16) return { art: 'gebaeude', id: h.id };
    }
    for (const l of state.lifte) {
      const a = this.zuBild(knotenById(state, l.von), 12);
      const b = this.zuBild(knotenById(state, l.nach), 12);
      if (nah(a, b, 9)) return { art: 'lift', id: l.id };
    }
    for (const p of state.pisten) {
      const proben = abtasten(p.punkte, 30).map((q) => this.zuBild(q, 2));
      for (let i = 1; i < proben.length; i++) if (nah(proben[i - 1], proben[i], 10)) return { art: 'piste', id: p.id };
    }
    return null;
  }
}

/** Einfache Skifahrer-Figur aus Quadern (für andere Gäste in der Nähe). */
function figur(daten, p, richtung, jacke, faehrt) {
  const vor = [Math.cos(richtung), 0, Math.sin(richtung)];
  const seite = [-vor[2], 0, vor[0]];
  const oben = [0, 1, 0];
  const box = (m, halb, farbe, a = vor, b = oben, c = seite) => {
    const ecke = (sx, sy, sz) => v3.add(m, v3.add(v3.mul(a, sx * halb[0]), v3.add(v3.mul(b, sy * halb[1]), v3.mul(c, sz * halb[2]))));
    const fl = [
      [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1], a], [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1], v3.mul(a, -1)],
      [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1], b], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1], c], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1], v3.mul(c, -1)],
    ];
    for (const [p1, p2, p3, p4, nn] of fl) {
      const q = [p1, p2, p3, p4].map((pp) => ecke(...pp));
      for (const i of [0, 1, 2, 0, 2, 3]) daten.push(...q[i], ...nn, ...farbe);
    }
  };
  const auf = (d, h) => v3.add(p, v3.add(v3.mul(oben, h), d));
  const hocke = faehrt ? 0.12 : 0;
  for (const s of [-0.15, 0.15]) box(auf(v3.mul(seite, s), 0.04), [0.85, 0.025, 0.05], [0.2, 0.22, 0.28]);
  for (const s of [-0.12, 0.12]) box(auf(v3.mul(seite, s), 0.45 - hocke / 2), [0.08, 0.45 - hocke / 2, 0.075], [0.22, 0.25, 0.32]);
  box(auf(v3.mul(vor, hocke), 1.2 - hocke), [0.13, 0.3, 0.2], jacke);
  box(auf(v3.mul(vor, hocke * 1.3), 1.65 - hocke), [0.11, 0.12, 0.1], [0.15, 0.16, 0.2]);
}

function abstandZuStrecke(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function zufall(x, y) {
  let h = Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function wertRauschen(x, y) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = (x - x0) * (x - x0) * (3 - 2 * (x - x0));
  const ty = (y - y0) * (y - y0) * (3 - 2 * (y - y0));
  const a = zufall(x0, y0);
  const b = zufall(x0 + 1, y0);
  const c = zufall(x0, y0 + 1);
  const d = zufall(x0 + 1, y0 + 1);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}

