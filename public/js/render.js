// Zeichnet das Skigebiet: Gelände, Höhenlinien, Pisten, Lifte, Hütten, Gäste, Vorschau.

import { hoeheBei, hoehenlinien, SCHWIERIGKEITEN } from './terrain.js';
import { schattierung } from './kacheln.js';
import { LIFT_TYPEN, knotenById } from './game.js';
import { gastPosition } from './sim.js';

export const BAUMGRENZE = 1900;

/** Vorberechnetes Geländebild (Schnee, Wald, Fels, Schatten). */
export function gelaendeBild(gel, aufloesung = 1024) {
  const c = document.createElement('canvas');
  c.width = aufloesung;
  c.height = aufloesung;
  const ctx = c.getContext('2d');
  const bild = ctx.createImageData(aufloesung, aufloesung);
  const d = bild.data;
  const m = gel.groesse / aufloesung;
  const schritt = Math.max(m, gel.zelle * 0.75);
  for (let py = 0; py < aufloesung; py++) {
    for (let px = 0; px < aufloesung; px++) {
      const x = (px + 0.5) * m;
      const y = (py + 0.5) * m;
      const h = hoeheBei(gel, x, y);
      const dx = (hoeheBei(gel, x + schritt, y) - hoeheBei(gel, x - schritt, y)) / (2 * schritt);
      const dy = (hoeheBei(gel, x, y + schritt) - hoeheBei(gel, x, y - schritt)) / (2 * schritt);
      const neigung = Math.hypot(dx, dy) * 100;
      const licht = schattierung(dx * 1.3, dy * 1.3);
      const rausch = rauschen(px, py);
      let r = 246;
      let g = 249;
      let b = 255;
      if (neigung > 90) {
        // Fels: zu steil für Schnee
        const t = Math.min(1, (neigung - 90) / 60) * (0.75 + rausch * 0.25);
        r = 246 - 95 * t;
        g = 249 - 100 * t;
        b = 255 - 105 * t;
      } else if (neigung < 80) {
        // Wald in Gruppen mit Lichtungen, oben lichter; Bäume tragen Schnee.
        const flecken = fbm(px, py);
        const grenze = BAUMGRENZE + (flecken - 0.5) * 220;
        if (h < grenze) {
          const dichte = Math.min(1, (grenze - h) / 220);
          const schwelle = 0.3 + dichte * 0.32;
          if (flecken < schwelle) {
            const tiefe = Math.min(1, (schwelle - flecken) * 8) * (0.8 + rausch * 0.2);
            r = 246 + (54 - 246) * tiefe * 0.8;
            g = 249 + (96 - 249) * tiefe * 0.8;
            b = 255 + (70 - 255) * tiefe * 0.8;
          }
        }
      }
      if (h <= 0) {
        r = 160;
        g = 200;
        b = 235;
      }
      const f = 0.5 + 0.62 * licht;
      const i = (py * aufloesung + px) * 4;
      d[i] = Math.min(255, r * f);
      d[i + 1] = Math.min(255, g * f);
      d[i + 2] = Math.min(255, b * (0.08 + f));
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(bild, 0, 0);
  return c;
}

/** Weiches Rauschen (Wertrauschen, zwei Oktaven) in [0, 1]. */
function fbm(x, y) {
  return wert(x / 70, y / 70) * 0.6 + wert(x / 20, y / 20) * 0.3 + wert(x / 6, y / 6) * 0.1;
}

function wert(x, y) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = glatt(x - x0);
  const ty = glatt(y - y0);
  const a = rauschen(x0, y0);
  const b = rauschen(x0 + 1, y0);
  const c = rauschen(x0, y0 + 1);
  const d = rauschen(x0 + 1, y0 + 1);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}

function glatt(t) {
  return t * t * (3 - 2 * t);
}

function rauschen(x, y) {
  let h = Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export class Zeichner {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.skala = 1; // Bildschirmpixel pro Meter
    this.ox = 0;
    this.oy = 0;
    this.gel = null;
  }

  setzeGelaende(gel) {
    this.gel = gel;
    this.bild = gelaendeBild(gel);
    this.linien = hoehenlinien(gel, 50).map((l) => {
      const p = new Path2D();
      const s = l.strecken;
      for (let i = 0; i < s.length; i += 4) {
        p.moveTo(s[i], s[i + 1]);
        p.lineTo(s[i + 2], s[i + 3]);
      }
      return { hoehe: l.hoehe, pfad: p, dick: l.hoehe % 250 === 0, mitte: beschriftungsPunkt(s) };
    });
    this.einpassen();
  }

  einpassen() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const g = this.gel.groesse;
    this.skala = Math.min(w, h) / g * 0.95;
    this.ox = (w - g * this.skala) / 2;
    this.oy = (h - g * this.skala) / 2;
  }

  zuWelt(sx, sy) {
    return { x: (sx - this.ox) / this.skala, y: (sy - this.oy) / this.skala };
  }

  zuBild(p) {
    return { x: p.x * this.skala + this.ox, y: p.y * this.skala + this.oy };
  }

  verschiebe(dx, dy) {
    this.ox += dx;
    this.oy += dy;
  }

  zoome(faktor, sx, sy) {
    const alt = this.skala;
    const g = this.gel.groesse;
    const min = (Math.min(this.canvas.clientWidth, this.canvas.clientHeight) / g) * 0.5;
    this.skala = Math.max(min, Math.min(8, this.skala * faktor));
    const f = this.skala / alt;
    this.ox = sx - (sx - this.ox) * f;
    this.oy = sy - (sy - this.oy) * f;
  }

  zeichne(state, tag, ui) {
    const c = this.canvas;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#26323f';
    ctx.fillRect(0, 0, w, h);
    if (!this.gel) return;
    const g = this.gel.groesse;
    const welt = () => ctx.setTransform(dpr * this.skala, 0, 0, dpr * this.skala, dpr * this.ox, dpr * this.oy);
    const bildschirm = () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    welt();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.bild, 0, 0, g, g);

    // Höhenlinien
    for (const l of this.linien) {
      ctx.strokeStyle = l.dick ? 'rgba(120, 90, 60, 0.55)' : 'rgba(120, 90, 60, 0.25)';
      ctx.lineWidth = (l.dick ? 1.2 : 0.7) / this.skala;
      ctx.stroke(l.pfad);
    }
    bildschirm();
    if (this.skala > 0.25) {
      ctx.font = '10px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(110, 80, 50, 0.9)';
      for (const l of this.linien) {
        if (!l.dick || !l.mitte) continue;
        const p = this.zuBild(l.mitte);
        ctx.fillText(`${l.hoehe}`, p.x + 2, p.y - 2);
      }
    }

    // Pisten
    for (const p of state.pisten) {
      this.zeichnePiste(p.punkte, SCHWIERIGKEITEN[p.schwierigkeit].farbe, ui.auswahl?.art === 'piste' && ui.auswahl.id === p.id);
    }
    // Lifte
    for (const l of state.lifte) {
      const a = knotenById(state, l.von);
      const b = knotenById(state, l.nach);
      this.zeichneLift(a, b, LIFT_TYPEN[l.typ].farbe, ui.auswahl?.art === 'lift' && ui.auswahl.id === l.id);
    }
    // Knoten, Eingang, Hütten
    for (const k of state.knoten) {
      const p = this.zuBild(k);
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#333';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    for (const hu of state.huetten) {
      const k = knotenById(state, hu.knoten);
      if (k) this.zeichneHuette(this.zuBild(k), ui.auswahl?.art === 'huette' && ui.auswahl.id === hu.id);
    }
    if (state.eingang !== null) {
      const k = knotenById(state, state.eingang);
      if (k) this.zeichneEingang(this.zuBild(k));
    }

    // Namen
    ctx.font = '600 12px system-ui, sans-serif';
    for (const p of state.pisten) {
      const m = p.punkte[Math.floor(p.punkte.length / 2)];
      const a = p.punkte[Math.max(0, Math.floor(p.punkte.length / 2) - 1)];
      const q = this.zuBild({ x: (a.x + m.x) / 2, y: (a.y + m.y) / 2 });
      this.etikett(p.name, q.x, q.y, SCHWIERIGKEITEN[p.schwierigkeit].farbe);
    }
    for (const l of state.lifte) {
      const a = knotenById(state, l.von);
      const b = knotenById(state, l.nach);
      const q = this.zuBild({ x: a.x + (b.x - a.x) * 0.5, y: a.y + (b.y - a.y) * 0.5 });
      this.etikett(l.name, q.x + 10, q.y, '#333');
    }

    // Gäste
    if (tag) {
      const farben = ['#2fb344', '#1f6fd1', '#f08c00'];
      for (const gast of tag.gaeste) {
        if (gast.zustand === 'weg' || gast.zustand === 'unterwegs' || gast.zustand === 'huette') continue;
        const pos = gastPosition(state, tag, gast);
        if (!pos) continue;
        const p = this.zuBild(pos);
        let x = p.x;
        let y = p.y;
        if (gast.zustand === 'warten' || gast.zustand === 'knoten' || gast.zustand === 'pause') {
          // Wartende als Traube um die Station
          const winkel = gast.id * 2.399;
          const r = 6 + Math.sqrt(gast.id % 60) * 2.2;
          x += Math.cos(winkel) * r;
          y += Math.sin(winkel) * r;
        }
        ctx.fillStyle = gast.zustand === 'lift' ? '#222' : farben[gast.koennen];
        ctx.beginPath();
        ctx.arc(x, y, gast.zustand === 'lift' ? 2 : 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Vorschau beim Bauen
    if (ui.vorschau) {
      const v = ui.vorschau;
      if (v.art === 'lift' && v.tal) {
        this.zeichneLift(v.tal, v.berg, v.fehler ? '#e03131' : '#2b8a3e', false, true);
      } else if (v.art === 'piste' && v.punkte?.length) {
        const farbe = v.fehler ? '#e03131' : SCHWIERIGKEITEN[v.schwierigkeit].farbe;
        this.zeichnePiste(v.punkte, farbe, false, true);
        for (const q of v.punkte) {
          const p = this.zuBild(q);
          ctx.fillStyle = '#fff';
          ctx.strokeStyle = farbe;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
    }
    if (ui.zeiger && ui.einrasten) {
      const p = this.zuBild(ui.einrasten);
      ctx.strokeStyle = '#ffd43b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  zeichnePiste(punkte, farbe, markiert, vorschau = false) {
    const ctx = this.ctx;
    const pfad = new Path2D();
    punkte.forEach((q, i) => {
      const p = this.zuBild(q);
      if (i === 0) pfad.moveTo(p.x, p.y);
      else pfad.lineTo(p.x, p.y);
    });
    const breite = Math.max(4, Math.min(12, this.skala * 25));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (markiert) {
      ctx.strokeStyle = '#ffd43b';
      ctx.lineWidth = breite + 8;
      ctx.stroke(pfad);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = breite + 3;
    ctx.stroke(pfad);
    ctx.strokeStyle = farbe;
    ctx.lineWidth = breite;
    ctx.globalAlpha = vorschau ? 0.75 : 0.9;
    ctx.stroke(pfad);
    ctx.globalAlpha = 1;
  }

  zeichneLift(a, b, farbe, markiert, vorschau = false) {
    const ctx = this.ctx;
    const pa = this.zuBild(a);
    const pb = this.zuBild(b);
    if (markiert) {
      ctx.strokeStyle = '#ffd43b';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }
    ctx.strokeStyle = farbe;
    ctx.lineWidth = 2.5;
    ctx.setLineDash(vorschau ? [8, 6] : []);
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();
    ctx.setLineDash([]);
    // Stützen alle ~150 m
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const anzahl = Math.floor(len / 150);
    const nx = -(pb.y - pa.y) / (Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1);
    const ny = (pb.x - pa.x) / (Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1);
    ctx.lineWidth = 2;
    for (let i = 1; i <= anzahl; i++) {
      const t = i / (anzahl + 1);
      const x = pa.x + (pb.x - pa.x) * t;
      const y = pa.y + (pb.y - pa.y) * t;
      ctx.beginPath();
      ctx.moveTo(x - nx * 4, y - ny * 4);
      ctx.lineTo(x + nx * 4, y + ny * 4);
      ctx.stroke();
    }
    for (const p of [pa, pb]) {
      ctx.fillStyle = farbe;
      ctx.fillRect(p.x - 5, p.y - 5, 10, 10);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(p.x - 5, p.y - 5, 10, 10);
    }
  }

  zeichneHuette(p, markiert) {
    const ctx = this.ctx;
    const x = p.x + 12;
    const y = p.y - 12;
    if (markiert) {
      ctx.fillStyle = '#ffd43b';
      ctx.beginPath();
      ctx.arc(x, y, 14, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#8d5a2b';
    ctx.fillRect(x - 8, y - 2, 16, 10);
    ctx.fillStyle = '#c0392b';
    ctx.beginPath();
    ctx.moveTo(x - 11, y - 1);
    ctx.lineTo(x, y - 11);
    ctx.lineTo(x + 11, y - 1);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffe8a3';
    ctx.fillRect(x - 2, y + 2, 4, 6);
  }

  zeichneEingang(p) {
    const ctx = this.ctx;
    const x = p.x - 22;
    const y = p.y + 4;
    ctx.fillStyle = '#1c7ed6';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x - 10, y - 10, 20, 20, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('P', x, y + 1);
    ctx.textAlign = 'start';
    ctx.textBaseline = 'alphabetic';
  }

  etikett(text, x, y, farbe) {
    const ctx = this.ctx;
    const w = ctx.measureText(text).width + 8;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - 9, w, 18, 4);
    ctx.fill();
    ctx.fillStyle = farbe;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
    ctx.textAlign = 'start';
    ctx.textBaseline = 'alphabetic';
  }

  /** Findet die Anlage unter einem Bildschirmpunkt. */
  treffer(state, sx, sy) {
    const nah = (p, q, r) => abstandZuStrecke({ x: sx, y: sy }, this.zuBild(p), this.zuBild(q)) <= r;
    for (const hu of state.huetten) {
      const k = knotenById(state, hu.knoten);
      if (!k) continue;
      const p = this.zuBild(k);
      if (Math.hypot(sx - (p.x + 12), sy - (p.y - 8)) < 14) return { art: 'huette', id: hu.id };
    }
    for (const l of state.lifte) {
      if (nah(knotenById(state, l.von), knotenById(state, l.nach), 8)) return { art: 'lift', id: l.id };
    }
    for (const p of state.pisten) {
      for (let i = 1; i < p.punkte.length; i++) if (nah(p.punkte[i - 1], p.punkte[i], 9)) return { art: 'piste', id: p.id };
    }
    return null;
  }
}

function abstandZuStrecke(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function beschriftungsPunkt(s) {
  if (s.length < 4) return null;
  const i = Math.floor(s.length / 8) * 4;
  return { x: s[i], y: s[i + 1] };
}
