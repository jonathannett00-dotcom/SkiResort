// Gebietsauswahl: verschiebbare Reliefkarte der Welt aus Höhenkacheln.

import { lonLatZuKachel, kachelZuLonLat, meterProPixel } from './geo.js';
import { ladeKachel, reliefKachel } from './kacheln.js';

export const VORSCHLAEGE = [
  { name: 'Arlberg', lon: 10.21, lat: 47.15 },
  { name: 'Zermatt', lon: 7.73, lat: 45.99 },
  { name: 'Kitzbühel', lon: 12.37, lat: 47.43 },
  { name: 'Zugspitze', lon: 10.99, lat: 47.42 },
  { name: 'Feldberg', lon: 8.0, lat: 47.87 },
  { name: 'Chamonix', lon: 6.9, lat: 45.93 },
  { name: 'Sella (Dolomiten)', lon: 11.82, lat: 46.52 },
  { name: 'Harz (Wurmberg)', lon: 10.62, lat: 51.76 },
];

export class Auswahl {
  constructor(canvas, { beiAenderung = () => {} } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.lon = 10.6;
    this.lat = 47.2;
    this.zoom = 7;
    this.groesse = 6000;
    this.beiAenderung = beiAenderung;
    this.reliefs = new Map();
    this.zeigerListe = new Map();
    this.geplant = false;
    this.verbinde();
    new ResizeObserver(() => this.zeichne()).observe(canvas);
  }

  setze(lon, lat, zoom = this.zoom) {
    this.lon = lon;
    this.lat = Math.max(-80, Math.min(80, lat));
    this.zoom = Math.max(2, Math.min(14, zoom));
    this.zeichne();
    this.beiAenderung();
  }

  /** Bildschirmpixel pro Weltpixel (bei Kachelzoom kz). */
  get kachelZoom() {
    return Math.max(2, Math.min(12, Math.round(this.zoom)));
  }

  meterProBildschirmPixel() {
    return meterProPixel(this.zoom, this.lat);
  }

  /** Seitenlänge des Auswahlquadrats in Bildschirmpixeln. */
  quadratPixel() {
    return this.groesse / this.meterProBildschirmPixel();
  }

  /** Ausreichend nah: Das Quadrat ist groß genug zu sehen. */
  bereit() {
    return this.quadratPixel() >= 70;
  }

  /** Zoomstufe, bei der das Gebiet etwa die Hälfte der kürzeren Bildschirmseite füllt. */
  passenderZoom() {
    const c = this.canvas;
    const ziel = Math.max(120, Math.min(c.clientWidth, c.clientHeight) * 0.5);
    const z = this.zoom + Math.log2(ziel / this.quadratPixel());
    return Math.max(4, Math.min(14, z));
  }

  verbinde() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this.zeigerListe.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    c.addEventListener('pointermove', (e) => {
      const alt = this.zeigerListe.get(e.pointerId);
      if (!alt) return;
      if (this.zeigerListe.size === 1) {
        this.verschiebe(e.clientX - alt.x, e.clientY - alt.y);
      } else if (this.zeigerListe.size === 2) {
        const [a, b] = [...this.zeigerListe.values()];
        const vorher = Math.hypot(a.x - b.x, a.y - b.y);
        this.zeigerListe.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const [a2, b2] = [...this.zeigerListe.values()];
        const nachher = Math.hypot(a2.x - b2.x, a2.y - b2.y);
        if (vorher > 0) this.setze(this.lon, this.lat, this.zoom + Math.log2(nachher / vorher));
        return;
      }
      this.zeigerListe.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    const ende = (e) => this.zeigerListe.delete(e.pointerId);
    c.addEventListener('pointerup', ende);
    c.addEventListener('pointercancel', ende);
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        // Zoomen zum Mauszeiger hin
        const r = c.getBoundingClientRect();
        const dx = e.clientX - r.left - r.width / 2;
        const dy = e.clientY - r.top - r.height / 2;
        const rad = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
        const neu = Math.max(2, Math.min(14, this.zoom - Math.max(-0.35, Math.min(0.35, rad * 0.0016))));
        const f = 1 - 2 ** (this.zoom - neu);
        this.verschiebe(-dx * f, -dy * f, false);
        this.setze(this.lon, this.lat, neu);
      },
      { passive: false },
    );
  }

  verschiebe(dx, dy, melden = true) {
    const k = lonLatZuKachel(this.lon, this.lat, this.zoom);
    const p = kachelZuLonLat(k.x - dx / 256, k.y - dy / 256, this.zoom);
    if (!melden) {
      this.lon = ((p.lon + 540) % 360) - 180;
      this.lat = Math.max(-80, Math.min(80, p.lat));
      return;
    }
    this.setze(((p.lon + 540) % 360) - 180, p.lat);
  }

  zeichne() {
    if (this.geplant) return;
    this.geplant = true;
    requestAnimationFrame(() => {
      this.geplant = false;
      this.zeichneJetzt();
    });
  }

  zeichneJetzt() {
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
    ctx.fillStyle = '#d5dfeb';
    ctx.fillRect(0, 0, w, h);

    const kz = this.kachelZoom;
    const skala = 2 ** (this.zoom - kz); // Bildschirmpixel pro Kachelpixel
    const mitte = lonLatZuKachel(this.lon, this.lat, kz);
    const groesse = 256 * skala;
    const x0 = Math.floor(mitte.x - w / 2 / groesse);
    const x1 = Math.floor(mitte.x + w / 2 / groesse);
    const y0 = Math.max(0, Math.floor(mitte.y - h / 2 / groesse));
    const y1 = Math.min(2 ** kz - 1, Math.floor(mitte.y + h / 2 / groesse));
    ctx.imageSmoothingEnabled = true;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = w / 2 + (x - mitte.x) * groesse;
        const py = h / 2 + (y - mitte.y) * groesse;
        const bild = this.relief(kz, x, y);
        if (bild) ctx.drawImage(bild, px, py, groesse + 0.5, groesse + 0.5);
      }
    }

    // Auswahlquadrat mit abgedunkelter Umgebung, runden Ecken und Größenangabe
    const q = this.quadratPixel();
    const x = w / 2 - q / 2;
    const y = h / 2 - q / 2;
    const r = Math.min(14, q / 8);
    ctx.save();
    ctx.fillStyle = `rgba(28, 36, 54, ${Math.min(0.28, Math.max(0, (q - 30) / 200))})`;
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.roundRect(x, y, q, q, r);
    ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash(this.bereit() ? [] : [5, 5]);
    ctx.beginPath();
    ctx.roundRect(x, y, q, q, r);
    ctx.stroke();
    ctx.setLineDash([]);
    if (q >= 70) {
      const text = `${(this.groesse / 1000).toLocaleString('de-DE')} km`;
      ctx.font = '600 12px system-ui, sans-serif';
      const tb = ctx.measureText(text).width + 20;
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath();
      ctx.roundRect(w / 2 - tb / 2, y + q - 13, tb, 26, 13);
      ctx.fill();
      ctx.fillStyle = '#1c2436';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, w / 2, y + q);
    } else {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  relief(z, x, y) {
    const n = 2 ** z;
    const xx = ((x % n) + n) % n;
    const key = `${z}/${xx}/${y}`;
    const eintrag = this.reliefs.get(key);
    if (eintrag) return eintrag.bild;
    const neu = { bild: null };
    this.reliefs.set(key, neu);
    if (this.reliefs.size > 300) this.reliefs.delete(this.reliefs.keys().next().value);
    const lat = kachelZuLonLat(xx + 0.5, y + 0.5, z).lat;
    ladeKachel(z, xx, y)
      .then((h) => {
        neu.bild = reliefKachel(h, z, lat);
        this.zeichne();
      })
      .catch(() => this.reliefs.delete(key));
    // Solange die Kachel lädt: gröbere Kachel zeigen, falls vorhanden.
    if (z > 2) {
      const grob = this.reliefs.get(`${z - 1}/${xx >> 1}/${y >> 1}`);
      if (grob?.bild) {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 256;
        c.getContext('2d').drawImage(grob.bild, (xx & 1) * 128, (y & 1) * 128, 128, 128, 0, 0, 256, 256);
        return c;
      }
    }
    return null;
  }
}
