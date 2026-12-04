// Geo-Rechnungen: Kachel-Koordinaten (Web-Mercator), Höhen-Dekodierung, lokale Meter.
// Reine Funktionen, laufen im Browser und in den Node-Tests.

export const ERDE_UMFANG = 40075016.686; // Meter am Äquator
export const METER_PRO_GRAD_LAT = 111320;

/** Längen-/Breitengrad -> globale Kachel-Koordinaten (Bruchteile) bei Zoom z. */
export function lonLatZuKachel(lon, lat, z) {
  const n = 2 ** z;
  const rad = (lat * Math.PI) / 180;
  const x = ((lon + 180) / 360) * n;
  const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  return { x, y };
}

/** Globale Kachel-Koordinaten -> Längen-/Breitengrad. */
export function kachelZuLonLat(x, y, z) {
  const n = 2 ** z;
  const lon = (x / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return { lon, lat };
}

/** Bodenauflösung (Meter pro Pixel) einer 256er-Kachel bei Zoom z und Breite lat. */
export function meterProPixel(z, lat) {
  return (ERDE_UMFANG * Math.cos((lat * Math.PI) / 180)) / (256 * 2 ** z);
}

/** Kleinster Zoom (höchstens maxZoom), dessen Auflösung mindestens so fein ist wie zielMeter. */
export function passenderZoom(zielMeter, lat, maxZoom = 14) {
  for (let z = 1; z <= maxZoom; z++) {
    if (meterProPixel(z, lat) <= zielMeter) return z;
  }
  return maxZoom;
}

/** Terrarium-Kodierung (Mapzen/AWS Terrain Tiles): Höhe in Metern aus RGB. */
export function terrariumHoehe(r, g, b) {
  return r * 256 + g + b / 256 - 32768;
}

/** Meter pro Längengrad an einer Breite. */
export function meterProGradLon(lat) {
  return METER_PRO_GRAD_LAT * Math.cos((lat * Math.PI) / 180);
}

/**
 * Begrenzung eines quadratischen Gebiets (Seitenlänge groesse Meter) um einen Mittelpunkt.
 * Liefert Längen-/Breitengrade der Ecken.
 */
export function gebietsGrenzen(mitte, groesse) {
  const halbLat = groesse / 2 / METER_PRO_GRAD_LAT;
  const halbLon = groesse / 2 / meterProGradLon(mitte.lat);
  return {
    west: mitte.lon - halbLon,
    ost: mitte.lon + halbLon,
    nord: mitte.lat + halbLat,
    sued: mitte.lat - halbLat,
  };
}

/** Liste der Kacheln (x, y) bei Zoom z, die die Grenzen abdecken. */
export function kachelnFuer(grenzen, z) {
  const a = lonLatZuKachel(grenzen.west, grenzen.nord, z);
  const b = lonLatZuKachel(grenzen.ost, grenzen.sued, z);
  const liste = [];
  for (let y = Math.floor(a.y); y <= Math.floor(b.y); y++) {
    for (let x = Math.floor(a.x); x <= Math.floor(b.x); x++) liste.push({ x, y, z });
  }
  return liste;
}

/** Abstand zweier Punkte in Metern (lokale Ebene). */
export function abstand(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}
