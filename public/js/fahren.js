// Selbst fahren: Physik eines Skifahrers auf dem Höhenmodell.
// Reine Rechnung ohne Grafik, damit sie sich testen lässt.
//
// Modell (Einheiten: Meter, Sekunden, Kilogramm):
// - Schwerkraft wirkt entlang der Hangoberfläche.
// - Schneereibung (Gleitreibung) und Luftwiderstand bremsen, in der Hocke weniger.
// - Die Ski haben eine Richtung. Die Kante lenkt die Geschwindigkeit in Skirichtung,
//   ohne Tempo zu verlieren (Carven), solange die Kante hält. Steht der Ski quer zur Fahrt,
//   rutscht er und bremst (Driften, Pflug).
// - Fällt das Gelände schneller ab, als die Schwerkraft den Fahrer nach unten zieht, hebt er ab.
//   Harte Landungen und Bäume führen zum Sturz.

const G = 9.81;
const MASSE = 80;
const LUFT = 1.2; // Luftdichte kg/m³
const SCHRITT = 1 / 120;

export const FAHR_WERTE = {
  reibungPiste: 0.045,
  reibungTiefschnee: 0.16,
  tiefschneeWiderstand: 0.012, // zusätzlich pro (m/s), Schnee bremst mit dem Tempo
  cdaAufrecht: 0.55,
  cdaHocke: 0.24,
  kantenGriff: 1.05, // maximale Querbeschleunigung in g beim Carven
  kantenGriffTiefschnee: 0.6,
  radiusMin: 9, // engster Kurvenradius in Metern
  bremsReibung: 0.55,
  sprungTempo: 3.2,
  harteLandung: 11, // m/s senkrecht zur Oberfläche
  baumTempo: 6, // ab diesem Tempo ist ein Baum ein Sturz
};

/**
 * gelaende: { hoehe(x, y), imGebiet(x, y), aufPiste(x, y), baum(x, y) }
 * baum liefert true, wenn an der Stelle ein Stamm steht.
 */
export class Fahrer {
  constructor(gelaende, start, richtung) {
    this.gelaende = gelaende;
    this.setze(start, richtung);
  }

  setze(start, richtung) {
    this.x = start.x;
    this.y = start.y;
    this.z = this.gelaende.hoehe(start.x, start.y);
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.richtung = richtung; // Winkel der Ski in der Ebene (Bogenmaß, 0 = +x)
    this.amBoden = true;
    this.luftzeit = 0;
    this.sturz = 0; // Sekunden, die der Sturz noch dauert
    this.sturzGrund = null;
    this.quer = 0; // Querbeschleunigung in g, für Neigung und Effekte
    this.rutschen = 0; // 0 bis 1: wie stark die Ski gerade quer rutschen
    this.hocke = 0;
    this.strecke = 0;
    this.hoechstTempo = 0;
    this.letzteSichere = { x: start.x, y: start.y, richtung };
  }

  /** Tempo entlang der Oberfläche in m/s. */
  get tempo() {
    const { hx, hy } = this.gefaelle(this.x, this.y);
    const vz = this.amBoden ? hx * this.vx + hy * this.vy : this.vz;
    return Math.hypot(this.vx, this.vy, vz);
  }

  gefaelle(x, y) {
    const d = 1.5;
    const h = this.gelaende.hoehe;
    return { hx: (h(x + d, y) - h(x - d, y)) / (2 * d), hy: (h(x, y + d) - h(x, y - d)) / (2 * d) };
  }

  /**
   * eingabe: { lenken: -1 bis 1 (positiv = rechts herum), hocke: 0 bis 1, bremse: 0 bis 1, sprung: bool }
   * Liefert Ereignisse dieses Schritts, z. B. ['landung'] oder ['sturz'].
   */
  schritt(dt, eingabe) {
    const ereignisse = [];
    let rest = Math.min(dt, 0.1);
    while (rest > 1e-9) {
      const h = Math.min(SCHRITT, rest);
      this.teilschritt(h, eingabe, ereignisse);
      rest -= h;
    }
    return ereignisse;
  }

  teilschritt(dt, e, ereignisse) {
    const W = FAHR_WERTE;
    if (this.sturz > 0) {
      this.sturz -= dt;
      // Nach dem Sturz rutscht man noch ein Stück und bleibt liegen
      const f = Math.exp(-dt * 3);
      this.vx *= f;
      this.vy *= f;
      this.z = this.gelaende.hoehe(this.x, this.y);
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      if (this.sturz <= 0) {
        this.setze(this.letzteSichere, this.letzteSichere.richtung);
        ereignisse.push('weiter');
      }
      return;
    }
    const lenken = Math.max(-1, Math.min(1, e.lenken || 0));
    this.hocke += ((e.hocke ? 1 : 0) - this.hocke) * Math.min(1, dt * 6);
    const bremse = Math.max(0, Math.min(1, e.bremse || 0));
    const v = Math.hypot(this.vx, this.vy);
    const piste = this.gelaende.aufPiste(this.x, this.y);

    // Ski drehen: so schnell, wie die Kante die Fahrt mitnehmen kann (sauberes Carven).
    // Mit gedrückter Bremse dreht man schneller und rutscht dafür (enger Schwung).
    const griffJetzt = (piste ? W.kantenGriff : W.kantenGriffTiefschnee) * G;
    const carveRate = v > 0.5 ? (griffJetzt / v) * 1.05 : 2.6;
    const drehMax = Math.max(0.9, Math.min(2.6, Math.max(carveRate, v / (W.radiusMin * 4)))) * (1 + bremse * 0.9);
    this.richtung += lenken * drehMax * dt;
    // Ohne Eingabe richten sich die Ski langsam in Fahrtrichtung aus.
    if (!lenken && v > 1.5) {
      const fahrt = Math.atan2(this.vy, this.vx);
      this.richtung += winkelDiff(fahrt, this.richtung) * Math.min(1, dt * 1.2);
    }

    if (this.amBoden) {
      const { hx, hy } = this.gefaelle(this.x, this.y);
      const n2 = 1 + hx * hx + hy * hy;
      const cos = 1 / Math.sqrt(n2);
      // Hangabtrieb (waagerechter Anteil)
      let ax = (-G * hx) / n2;
      let ay = (-G * hy) / n2;

      // Kante: Geschwindigkeit in Skirichtung drehen, soweit der Griff reicht
      this.quer = 0;
      this.rutschen = 0;
      if (v > 0.3) {
        const fahrt = Math.atan2(this.vy, this.vx);
        // Ski zeigen vorwärts oder rückwärts, je nachdem was näher an der Fahrt liegt
        let ziel = this.richtung;
        if (Math.abs(winkelDiff(ziel, fahrt)) > Math.PI / 2) ziel += Math.PI;
        const fehler = winkelDiff(ziel, fahrt);
        const griff = (piste ? W.kantenGriff : W.kantenGriffTiefschnee) * G * cos;
        const maxDreh = (griff / v) * dt;
        const dreh = Math.max(-maxDreh, Math.min(maxDreh, fehler));
        const c = Math.cos(dreh);
        const s = Math.sin(dreh);
        const nvx = this.vx * c - this.vy * s;
        const nvy = this.vx * s + this.vy * c;
        this.vx = nvx;
        this.vy = nvy;
        this.quer = (Math.sign(dreh) * Math.abs(dreh / dt) * v) / G;
        // Was die Kante nicht schafft, wird gerutscht und bremst
        this.rutschen = Math.min(1, Math.abs(Math.sin(fehler - dreh)) * 1.6);
      }

      // Reibung und Luftwiderstand (entgegen der Fahrt)
      const vz = hx * this.vx + hy * this.vy;
      const tempo = Math.hypot(this.vx, this.vy, vz);
      if (tempo > 1e-6) {
        const mu = (piste ? W.reibungPiste : W.reibungTiefschnee) + this.rutschen * 0.6 + bremse * W.bremsReibung;
        const cda = W.cdaAufrecht + (W.cdaHocke - W.cdaAufrecht) * this.hocke + bremse * 0.15;
        let brems = mu * G * cos + (0.5 * LUFT * cda * tempo * tempo) / MASSE;
        if (!piste) brems += W.tiefschneeWiderstand * tempo * G * 0.1;
        // Bremsen darf nur bis zum Stillstand wirken
        brems = Math.min(brems, tempo / dt);
        ax -= (brems * this.vx) / tempo;
        ay -= (brems * this.vy) / tempo;
      }
      // Im Stand mit Bremse: Haftreibung hält den Fahrer am Hang
      if (bremse > 0.5 && v < 0.6 && Math.hypot(ax, ay) < 0.9 * G * cos) {
        ax = 0;
        ay = 0;
        this.vx *= 0.5;
        this.vy *= 0.5;
      }

      const zAlt = this.z;
      const vzAlt = this.vz;
      this.vx += ax * dt;
      this.vy += ay * dt;
      this.bewege(dt, ereignisse);
      if (this.sturz > 0) return;
      const zNeu = this.gelaende.hoehe(this.x, this.y);
      const vzBoden = (zNeu - zAlt) / dt;
      if (e.sprung && !this.sprungGedrueckt) {
        // Abdruck: kleiner Sprung senkrecht zur Oberfläche
        this.amBoden = false;
        this.vz = vzBoden + W.sprungTempo;
        this.z = zNeu + 0.05;
        this.luftzeit = 0;
        ereignisse.push('sprung');
      } else if (v > 7 && this.hebtAb(zNeu, vzBoden)) {
        // Das Gelände fällt schneller weg als man fällt: Abheben über die Kuppe
        this.amBoden = false;
        this.vz = vzBoden;
        this.z = zNeu;
        this.luftzeit = 0;
        ereignisse.push('abheben');
      } else {
        this.z = zNeu;
        this.vz = vzBoden;
      }
      this.sprungGedrueckt = !!e.sprung;
      if (piste && v < 25) this.letzteSichere = { x: this.x, y: this.y, richtung: this.richtung };
    } else {
      // In der Luft: nur Luftwiderstand und Schwerkraft
      this.luftzeit += dt;
      const tempo = Math.hypot(this.vx, this.vy, this.vz);
      const cda = W.cdaAufrecht + (W.cdaHocke - W.cdaAufrecht) * this.hocke;
      const brems = (0.5 * LUFT * cda * tempo * tempo) / MASSE;
      if (tempo > 1e-6) {
        this.vx -= ((brems * this.vx) / tempo) * dt;
        this.vy -= ((brems * this.vy) / tempo) * dt;
        this.vz -= ((brems * this.vz) / tempo) * dt;
      }
      this.vz -= G * dt;
      this.bewege(dt, ereignisse);
      if (this.sturz > 0) return;
      this.z += this.vz * dt;
      const boden = this.gelaende.hoehe(this.x, this.y);
      if (this.z <= boden) {
        // Landung: Anteil senkrecht zur Oberfläche entscheidet über Sturz
        const { hx, hy } = this.gefaelle(this.x, this.y);
        const n = Math.sqrt(1 + hx * hx + hy * hy);
        const senkrecht = (this.vz - hx * this.vx - hy * this.vy) / n;
        this.z = boden;
        this.amBoden = true;
        this.vz = hx * this.vx + hy * this.vy;
        const schraeg = Math.abs(winkelDiff(this.richtung, Math.atan2(this.vy, this.vx)));
        const quer = Math.min(schraeg, Math.PI - schraeg);
        if (-senkrecht > W.harteLandung || (quer > 1.0 && Math.hypot(this.vx, this.vy) > 8)) {
          this.stuerze('landung', ereignisse);
        } else {
          ereignisse.push('landung');
        }
      }
      this.sprungGedrueckt = !!e.sprung;
    }
    const tempo = this.tempo;
    if (tempo > this.hoechstTempo) this.hoechstTempo = tempo;
  }

  /**
   * Abheben über eine Kuppe: Wo wäre der Fahrer in 0,15 s im freien Flug, wo der Boden?
   * Liegt der Boden dann deutlich tiefer, fliegt er. So lösen kleine Knicke im Höhenmodell nichts aus.
   */
  hebtAb(z, vz) {
    const t = 0.15;
    const flug = z + vz * t - 0.5 * G * t * t;
    const boden = this.gelaende.hoehe(this.x + this.vx * t, this.y + this.vy * t);
    return boden < flug - 0.35;
  }

  bewege(dt, ereignisse) {
    const nx = this.x + this.vx * dt;
    const ny = this.y + this.vy * dt;
    if (!this.gelaende.imGebiet(nx, ny)) {
      // Rand des Gebiets: anhalten
      this.vx = 0;
      this.vy = 0;
      return;
    }
    const v = Math.hypot(this.vx, this.vy);
    if (this.amBoden && this.gelaende.baum(nx, ny)) {
      if (v > FAHR_WERTE.baumTempo) {
        this.stuerze('baum', ereignisse);
        return;
      }
      this.vx = -this.vx * 0.2;
      this.vy = -this.vy * 0.2;
      return;
    }
    this.strecke += Math.hypot(nx - this.x, ny - this.y);
    this.x = nx;
    this.y = ny;
  }

  stuerze(grund, ereignisse) {
    this.sturz = 1.8;
    this.sturzGrund = grund;
    this.amBoden = true;
    this.vz = 0;
    if (grund === 'baum') {
      this.vx *= -0.1;
      this.vy *= -0.1;
    }
    ereignisse.push('sturz');
  }
}

/** Kleinster Winkel von b nach a (−π bis π). */
export function winkelDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
