// Zeichnet das Skigebiet: Gelände, Höhenlinien, Pisten, Lifte, Hütten, Gäste, Vorschau.

import { zeichneSymbol } from './symbole.js';
import { hoeheBei, hoehenlinien, SCHWIERIGKEITEN } from './terrain.js';
import { schattierung } from './kacheln.js';
import { LIFT_TYPEN, GEBAEUDE, knotenById } from './game.js';
import { gastPosition, TAG_DAUER } from './sim.js';
import { Effekte, tageslicht, tiltShift, easing } from './effekte.js';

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
            r = 246 + (92 - 246) * tiefe * 0.62;
            g = 249 + (122 - 249) * tiefe * 0.62;
            b = 255 + (128 - 255) * tiefe * 0.62;
          }
        }
      }
      if (h <= 0) {
        r = 205;
        g = 218;
        b = 232;
      }
      const f = 0.7 + 0.38 * licht;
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
    this.effekte = new Effekte();
    this.optionen = { tiltShift: false, tageslicht: true, wetter: true };
    this.zoomZiel = null;
    this.flug = null;
    this.geldSammler = new Map();
    this.geldUhr = 0;
    this.bauAnimationen = new Map(); // Schlüssel -> Startzeit, für das Aufploppen neuer Anlagen
    this.uhr = 0;
  }

  /** Neue Anlage kurz aufploppen lassen. */
  ploppe(schluessel) {
    this.bauAnimationen.set(schluessel, this.uhr);
  }

  ploppSkala(schluessel) {
    const t0 = this.bauAnimationen.get(schluessel);
    if (t0 === undefined) return 1;
    const t = (this.uhr - t0) / 0.45;
    if (t >= 1) {
      this.bauAnimationen.delete(schluessel);
      return 1;
    }
    return easing.ausZurueck(t);
  }

  /** Kamera weich zu einem Weltpunkt fliegen lassen. */
  fliegeZu(p, skala = this.skala, dauer = 0.6) {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    this.flug = {
      von: { skala: this.skala, ox: this.ox, oy: this.oy },
      nach: { skala, ox: w / 2 - p.x * skala, oy: h / 2 - p.y * skala },
      t: 0, dauer,
    };
    this.zoomZiel = null;
  }

  /** Pro Bild: Kamera-Animationen und Effekte fortschreiben. */
  animiere(dt) {
    this.uhr += dt;
    this.effekte.aktualisiere(dt);
    if (this.flug) {
      const f = this.flug;
      f.t += dt;
      const k = easing.einAus(Math.min(1, f.t / f.dauer));
      this.skala = f.von.skala + (f.nach.skala - f.von.skala) * k;
      this.ox = f.von.ox + (f.nach.ox - f.von.ox) * k;
      this.oy = f.von.oy + (f.nach.oy - f.von.oy) * k;
      if (f.t >= f.dauer) this.flug = null;
    } else if (this.zoomZiel) {
      const z = this.zoomZiel;
      const neu = this.skala + (z.skala - this.skala) * (1 - Math.exp(-dt * 16));
      const faktor = neu / this.skala;
      this.skala = neu;
      this.ox = z.sx - (z.sx - this.ox) * faktor;
      this.oy = z.sy - (z.sy - this.oy) * faktor;
      if (Math.abs(this.skala - z.skala) / z.skala < 0.002) this.zoomZiel = null;
    }
  }

  /** Weiches Zoomen (Mausrad): Ziel setzen, die Bewegung folgt mit Easing. */
  zoomeWeich(faktor, sx, sy) {
    const basis = this.zoomZiel?.skala ?? this.skala;
    this.flug = null;
    this.zoomZiel = { skala: this.grenzeSkala(basis * faktor), sx, sy };
  }

  grenzeSkala(s) {
    const min = (Math.min(this.canvas.clientWidth, this.canvas.clientHeight) / this.gel.groesse) * 0.5;
    return Math.max(min, Math.min(8, s));
  }

  setzeGelaende(gel) {
    this.gel = gel;
    this.geldSammler.clear();
    this.effekte = new Effekte();
    this.bauAnimationen.clear();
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
    this.flug = null;
    this.zoomZiel = null;
    this.ox += dx;
    this.oy += dy;
  }

  zoome(faktor, sx, sy) {
    const alt = this.skala;
    const g = this.gel.groesse;
    this.flug = null;
    this.zoomZiel = null;
    this.skala = this.grenzeSkala(this.skala * faktor);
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
    ctx.clearRect(0, 0, w, h);
    if (!this.gel) return;
    const g = this.gel.groesse;
    // Wackeln nach Abriss: Kamera kurz versetzen.
    const wack = this.effekte.versatz();
    this.ox += wack.x;
    this.oy += wack.y;
    try {
      this.zeichneInhalt(state, tag, ui, ctx, dpr, w, h, g);
    } finally {
      this.ox -= wack.x;
      this.oy -= wack.y;
    }
  }

  zeichneInhalt(state, tag, ui, ctx, dpr, w, h, g) {
    const welt = () => ctx.setTransform(dpr * this.skala, 0, 0, dpr * this.skala, dpr * this.ox, dpr * this.oy);
    const bildschirm = () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    welt();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.bild, 0, 0, g, g);

    // Höhenlinien
    for (const l of this.linien) {
      ctx.strokeStyle = l.dick ? 'rgba(28, 36, 54, 0.22)' : 'rgba(28, 36, 54, 0.09)';
      ctx.lineWidth = (l.dick ? 1.2 : 0.7) / this.skala;
      ctx.stroke(l.pfad);
    }
    bildschirm();
    if (this.skala > 0.25) {
      ctx.font = '10px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(28, 36, 54, 0.4)';
      for (const l of this.linien) {
        if (!l.dick || !l.mitte) continue;
        const p = this.zuBild(l.mitte);
        ctx.fillText(`${l.hoehe}`, p.x + 2, p.y - 2);
      }
    }

    // Pisten
    for (const p of state.pisten) {
      this.zeichnePiste(p.punkte, SCHWIERIGKEITEN[p.schwierigkeit].farbe, ui.auswahl?.art === 'piste' && ui.auswahl.id === p.id, false, this.ploppSkala(`p${p.id}`));
    }
    // Lifte
    for (const l of state.lifte) {
      const a = knotenById(state, l.von);
      const b = knotenById(state, l.nach);
      this.zeichneLift(a, b, '#1c2436', ui.auswahl?.art === 'lift' && ui.auswahl.id === l.id, false, this.ploppSkala(`l${l.id}`), l.typ);
    }
    // Knoten, Eingang, Hütten
    for (const k of state.knoten) {
      const p = this.zuBild(k);
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#1c2436';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    const proKnoten = new Map();
    for (const hu of state.gebaeude) {
      const k = knotenById(state, hu.knoten);
      if (!k) continue;
      const i = proKnoten.get(k.id) || 0;
      proKnoten.set(k.id, i + 1);
      const p = this.zuBild(k);
      const markiert = ui.auswahl?.art === 'gebaeude' && ui.auswahl.id === hu.id;
      const skala = this.ploppSkala(`g${hu.id}`);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(skala, skala);
      this.zeichneGebaeude(hu.typ, { x: 0, y: 0 }, i, markiert);
      ctx.restore();
    }
    if (state.eingang !== null) {
      const k = knotenById(state, state.eingang);
      if (k) this.zeichneEingang(this.zuBild(k));
    }

    // Nummernmarken der Pisten statt langer Namen
    ctx.font = '700 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    state.pisten.forEach((p, k) => {
      const m = this.zuBild(p.punkte[Math.floor(p.punkte.length * 0.4)] || p.punkte[0]);
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(m.x, m.y, 10.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = SCHWIERIGKEITEN[p.schwierigkeit].farbe;
      ctx.beginPath();
      ctx.arc(m.x, m.y, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillText(String(k + 1), m.x, m.y + 0.5);
    });
    ctx.textAlign = 'start';
    ctx.textBaseline = 'alphabetic';

    // Gäste
    if (tag) {
      const farben = ['#94a0bf', '#526184', '#1c2436'];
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
        if (gast.zustand === 'piste') {
          // Kleine Spur hinter dem Skifahrer zeigt die Fahrtrichtung.
          const vorher = gastPosition(state, tag, { ...gast, fortschritt: Math.max(0, gast.fortschritt - 0.025) });
          if (vorher) {
            const q = this.zuBild(vorher);
            ctx.strokeStyle = 'rgba(255,255,255,0.8)';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(q.x, q.y);
            ctx.lineTo(x, y);
            ctx.stroke();
          }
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
        this.zeichneLift(v.tal, v.berg, v.fehler ? '#c4453f' : '#1c2436', false, true);
      } else if (v.art === 'piste' && v.abschnitte?.length) {
        for (const t of v.abschnitte) this.zeichnePiste(t.punkte, t.art === 'bergauf' ? '#c4453f' : SCHWIERIGKEITEN[t.art].farbe, false, true);
      } else if (v.art === 'piste' && v.punkte?.length) {
        const farbe = v.fehler ? '#c4453f' : SCHWIERIGKEITEN[v.schwierigkeit].farbe;
        this.zeichnePiste(v.punkte, farbe, false, true);
        for (const q of v.zeichnet ? [] : v.punkte) {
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
      ctx.strokeStyle = '#b48c4f';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 9 + Math.sin(this.uhr * 6) * 1.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Beträge über Kassen und Hütten (gesammelt, damit es bei hohem Tempo nicht flimmert)
    if (tag) {
      for (const e of tag.ereignisse.splice(0)) {
        if (e.art === 'geld') this.geldSammler.set(e.knoten, (this.geldSammler.get(e.knoten) || 0) + e.betrag);
      }
      if (this.uhr - this.geldUhr > 0.4) {
        this.geldUhr = this.uhr;
        for (const [knoten, betrag] of this.geldSammler) {
          const k = knotenById(state, knoten);
          if (!k) continue;
          const p = this.zuBild(k);
          this.effekte.betrag(p.x + (Math.random() - 0.5) * 16, p.y - 16, `+${Math.round(betrag).toLocaleString('de-DE')} €`);
          ui.beiGeld?.();
        }
        this.geldSammler.clear();
      }
    }

    // Tageslicht: kühler Morgen, goldener Abend, Dämmerung
    if (this.optionen.tageslicht && tag) {
      const licht = tageslicht(tag.zeit / TAG_DAUER);
      if (licht.staerke > 0) {
        ctx.fillStyle = `rgba(${licht.farbe}, ${licht.staerke})`;
        ctx.fillRect(0, 0, w, h);
      }
    }
    // Wetter: Schneefall bei Neuschnee, Schneetreiben bei Sturm
    if (this.optionen.wetter) {
      const staerke = { neuschnee: 0.8, sturm: 1, wolken: 0.1 }[state.wetter] ?? 0;
      this.effekte.zeichneSchnee(ctx, w, h, ui.bildDt ?? 0.016, staerke, state.wetter === 'sturm' ? 160 : 10);
      if (state.wetter === 'sturm') {
        ctx.fillStyle = 'rgba(200, 210, 225, 0.18)';
        ctx.fillRect(0, 0, w, h);
      }
    }
    if (this.optionen.tiltShift) tiltShift(ctx, this.canvas, dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.effekte.zeichne(ctx);
  }

  zeichnePiste(punkte, farbe, markiert, vorschau = false, plopp = 1) {
    const ctx = this.ctx;
    const pfad = new Path2D();
    punkte.forEach((q, i) => {
      const p = this.zuBild(q);
      if (i === 0) pfad.moveTo(p.x, p.y);
      else pfad.lineTo(p.x, p.y);
    });
    const breite = Math.max(4, Math.min(12, this.skala * 25)) * plopp;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (markiert) {
      ctx.strokeStyle = 'rgba(180,140,79,0.75)';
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

  zeichneLift(a, b, farbe, markiert, vorschau = false, plopp = 1, typ = null) {
    const ctx = this.ctx;
    const pa = this.zuBild(a);
    const pbVoll = this.zuBild(b);
    // Beim Bauen wächst das Seil von der Tal- zur Bergstation.
    const pb = { x: pa.x + (pbVoll.x - pa.x) * Math.min(1, plopp), y: pa.y + (pbVoll.y - pa.y) * Math.min(1, plopp) };
    if (markiert) {
      ctx.strokeStyle = 'rgba(180,140,79,0.75)';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }
    ctx.strokeStyle = farbe;
    ctx.lineWidth = 1.6;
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
    if (typ && !vorschau) {
      // Umlaufende Sessel/Kabinen als kleine Rechtecke
      const abstandPx = typ === 'gondel' ? 26 : 16;
      const lenPx = Math.hypot(pb.x - pa.x, pb.y - pa.y);
      const tempo = LIFT_TYPEN[typ].tempo * this.skala;
      const versatz = (this.uhr * tempo) % abstandPx;
      ctx.fillStyle = '#3a4357';
      for (let d = versatz; d < lenPx; d += abstandPx) {
        const t = d / lenPx;
        const x = pa.x + (pb.x - pa.x) * t + nx * 3;
        const y = pa.y + (pb.y - pa.y) * t + ny * 3;
        const s = typ === 'gondel' ? 3.2 : 2;
        ctx.fillRect(x - s, y - s, s * 2, s * 2);
      }
    }
    for (const p of [pa, pb]) {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = farbe;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  zeichneGebaeude(typ, p, index, markiert) {
    const x = p.x + 14 + index * 26;
    const y = p.y - 14;
    this.marke(x, y, GEBAEUDE[typ].symbol, markiert);
  }

  zeichneEingang(p) {
    this.marke(p.x - 24, p.y + 6, 'eingang', false);
  }

  /** Runde dunkle Marke mit eigenem Symbol. */
  marke(x, y, sym, markiert) {
    const ctx = this.ctx;
    ctx.save();
    if (markiert) {
      ctx.fillStyle = 'rgba(180,140,79,0.45)';
      ctx.beginPath();
      ctx.arc(x, y, 18, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.shadowColor = 'rgba(28,36,54,0.2)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = '#1c2436';
    ctx.beginPath();
    ctx.arc(x, y, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    zeichneSymbol(ctx, sym, x, y, 15, '#fff', 2);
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
    const proKnoten = new Map();
    for (const hu of state.gebaeude) {
      const k = knotenById(state, hu.knoten);
      if (!k) continue;
      const i = proKnoten.get(k.id) || 0;
      proKnoten.set(k.id, i + 1);
      const p = this.zuBild(k);
      if (Math.hypot(sx - (p.x + 14 + i * 26), sy - (p.y - 14)) < 15) return { art: 'gebaeude', id: hu.id };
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
