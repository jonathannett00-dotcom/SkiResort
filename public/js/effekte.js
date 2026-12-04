// Effekte für das Spielgefühl: Partikel, schwebende Beträge, Wackeln, Tageslicht, Tilt-Shift.
// Alles in Bildschirmkoordinaten, unabhängig von der Spiellogik.

export const easing = {
  ausQuad: (t) => 1 - (1 - t) * (1 - t),
  ausKubisch: (t) => 1 - (1 - t) ** 3,
  ausZurueck: (t) => {
    const c = 1.70158;
    return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
  },
  einAus: (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
};

export class Effekte {
  constructor() {
    this.partikel = [];
    this.texte = [];
    this.ringe = [];
    this.schnee = [];
    this.wackeln = 0;
    this.zeit = 0;
  }

  aktualisiere(dt) {
    this.zeit += dt;
    for (const p of this.partikel) {
      p.alter += dt;
      p.vy += (p.schwerkraft ?? 0) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.drehung = (p.drehung ?? 0) + (p.drehrate ?? 0) * dt;
    }
    this.partikel = this.partikel.filter((p) => p.alter < p.leben);
    for (const t of this.texte) t.alter += dt;
    this.texte = this.texte.filter((t) => t.alter < t.leben);
    for (const r of this.ringe) r.alter += dt;
    this.ringe = this.ringe.filter((r) => r.alter < r.leben);
    this.wackeln = Math.max(0, this.wackeln - dt * 2.5);
  }

  /** Versatz für das Bildschirmwackeln. */
  versatz() {
    if (this.wackeln <= 0) return { x: 0, y: 0 };
    const s = this.wackeln * 8;
    return { x: Math.sin(this.zeit * 70) * s, y: Math.cos(this.zeit * 55) * s };
  }

  /** Staubwolke und Ring beim Bauen (Welt-Position wird vorher in Bildschirmkoordinaten umgerechnet). */
  bauen(x, y, farbe = '#ffffff') {
    this.ringe.push({ x, y, alter: 0, leben: 0.6, farbe });
    for (let i = 0; i < 18; i++) {
      const w = Math.random() * Math.PI * 2;
      const v = 40 + Math.random() * 90;
      this.partikel.push({
        x, y, vx: Math.cos(w) * v, vy: Math.sin(w) * v - 20, schwerkraft: 120,
        alter: 0, leben: 0.5 + Math.random() * 0.4, groesse: 2 + Math.random() * 3, farbe: 'rgba(255,255,255,0.95)',
      });
    }
  }

  abriss(x, y) {
    this.wackeln = 1;
    for (let i = 0; i < 26; i++) {
      const w = Math.random() * Math.PI * 2;
      const v = 60 + Math.random() * 140;
      this.partikel.push({
        x, y, vx: Math.cos(w) * v, vy: Math.sin(w) * v - 60, schwerkraft: 260,
        alter: 0, leben: 0.7 + Math.random() * 0.5, groesse: 2 + Math.random() * 3.5,
        farbe: Math.random() < 0.5 ? '#8d5a2b' : '#9aa3ad', eckig: true, drehrate: (Math.random() - 0.5) * 10,
      });
    }
  }

  konfetti(breite) {
    const farben = ['#b48c4f', '#efe4d1', '#1c2436', '#ffffff', '#8b93a5', '#d9c19a'];
    for (let i = 0; i < 140; i++) {
      this.partikel.push({
        x: Math.random() * breite, y: -10 - Math.random() * 120, vx: (Math.random() - 0.5) * 80, vy: 60 + Math.random() * 120,
        schwerkraft: 30, alter: 0, leben: 3 + Math.random() * 1.5, groesse: 4 + Math.random() * 4,
        farbe: farben[i % farben.length], eckig: true, drehung: Math.random() * 6, drehrate: (Math.random() - 0.5) * 12,
      });
    }
  }

  betrag(x, y, text, farbe = '#1c2436') {
    if (this.texte.length > 40) return;
    this.texte.push({ x, y, text, farbe, alter: 0, leben: 1.3 });
  }

  /** Zeichnet Ringe, Partikel und Texte. */
  zeichne(ctx) {
    for (const r of this.ringe) {
      const t = easing.ausKubisch(r.alter / r.leben);
      ctx.strokeStyle = r.farbe;
      ctx.globalAlpha = 1 - t;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 6 + t * 34, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (const p of this.partikel) {
      ctx.globalAlpha = Math.max(0, 1 - p.alter / p.leben);
      ctx.fillStyle = p.farbe;
      if (p.eckig) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.drehung ?? 0);
        ctx.fillRect(-p.groesse / 2, -p.groesse / 4, p.groesse, p.groesse / 2);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.groesse, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (const t of this.texte) {
      const f = t.alter / t.leben;
      const y = t.y - easing.ausKubisch(f) * 36;
      const skala = f < 0.15 ? easing.ausZurueck(f / 0.15) : 1;
      ctx.save();
      ctx.translate(t.x, y);
      ctx.scale(skala, skala);
      ctx.globalAlpha = f > 0.7 ? 1 - (f - 0.7) / 0.3 : 1;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.strokeText(t.text, 0, 0);
      ctx.fillStyle = t.farbe;
      ctx.fillText(t.text, 0, 0);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'start';
  }

  /** Schneefall über den ganzen Bildschirm; staerke 0 bis 1, wind in px/s. */
  zeichneSchnee(ctx, w, h, dt, staerke, wind, farbe = 'rgba(255,255,255,0.85)') {
    const ziel = Math.round(staerke * 260 * Math.min(2, (w * h) / 900_000));
    if (this.schneeFlaeche && Math.abs(this.schneeFlaeche - w) > 50) {
      for (const s of this.schnee) s.x = Math.random() * w;
    }
    this.schneeFlaeche = w;
    while (this.schnee.length < ziel) {
      this.schnee.push({ x: Math.random() * w, y: Math.random() * h, v: 30 + Math.random() * 50, r: 0.8 + Math.random() * 2, phase: Math.random() * 6 });
    }
    if (this.schnee.length > ziel) this.schnee.length = ziel;
    ctx.fillStyle = farbe;
    for (const s of this.schnee) {
      s.y += s.v * dt;
      s.x += (wind + Math.sin(this.zeit * 1.5 + s.phase) * 12) * dt;
      if (s.y > h + 5) {
        s.y = -5;
        s.x = Math.random() * w;
      }
      if (s.x > w + 5) s.x = -5;
      if (s.x < -5) s.x = w + 5;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * Lichtstimmung nach Uhrzeit (Anteil des Tages 0 bis 1): Farbe und Stärke einer Überlagerung.
 * Morgens kühl, mittags klar, abends goldenes Licht und Dämmerung.
 */
export function tageslicht(anteil) {
  if (anteil < 0.1) return { farbe: '120, 140, 200', staerke: 0.07 * (1 - anteil / 0.1) };
  if (anteil < 0.72) return { farbe: '255, 255, 255', staerke: 0 };
  if (anteil < 0.9) return { farbe: '230, 170, 110', staerke: ((anteil - 0.72) / 0.18) * 0.08 };
  return { farbe: '70, 60, 120', staerke: 0.08 + ((anteil - 0.9) / 0.1) * 0.1 };
}

/**
 * Tilt-Shift: oberen und unteren Rand weichzeichnen, damit das Gelände wie eine Miniatur wirkt.
 * Zeichnet die Canvas in Streifen mit zunehmender Unschärfe auf sich selbst.
 */
export function tiltShift(ctx, canvas, dpr) {
  const w = canvas.width;
  const h = canvas.height;
  if (!tiltShift.puffer) tiltShift.puffer = document.createElement('canvas');
  const p = tiltShift.puffer;
  if (p.width !== w || p.height !== h) {
    p.width = w;
    p.height = h;
  }
  const pc = p.getContext('2d');
  pc.clearRect(0, 0, w, h);
  pc.drawImage(canvas, 0, 0);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const streifen = 6;
  const rand = h * 0.3;
  for (let i = 0; i < streifen; i++) {
    const staerke = ((streifen - i) / streifen) * 4 * dpr;
    const hoehe = rand / streifen;
    ctx.filter = `blur(${staerke.toFixed(1)}px)`;
    for (const y of [i * hoehe, h - (i + 1) * hoehe]) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, y, w, hoehe + 1);
      ctx.clip();
      ctx.clearRect(0, y, w, hoehe + 1);
      ctx.drawImage(p, 0, 0);
      ctx.restore();
    }
  }
  ctx.filter = 'none';
  // Leicht kräftigere Farben in der Mitte verstärken die Miniatur-Wirkung.
  ctx.restore();
}
