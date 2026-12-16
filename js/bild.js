// Bereitet ein Foto auf: verkleinern, hellen Hintergrund entfernen,
// auf das Teil zuschneiden und die Hauptfarbe erkennen.
// (Einfaches Freistellen ohne KI. Echtes KI-Freistellen kommt später.)
import { FARBEN } from './einstellungen.js';

const MAX_GROESSE = 800;

export function ladeBild(quelle) {
  return new Promise((ok, fehler) => {
    const bild = new Image();
    bild.onload = () => ok(bild);
    bild.onerror = fehler;
    bild.src = quelle;
  });
}

export async function aufbereiten(quelle) {
  const bild = await ladeBild(quelle);
  const istSvg = /\.svg($|\?)/i.test(quelle);
  let b = bild.naturalWidth || 400;
  let h = bild.naturalHeight || 400;
  const faktor = Math.min(MAX_GROESSE / Math.max(b, h), istSvg ? 10 : 1);
  b = Math.round(b * faktor);
  h = Math.round(h * faktor);

  const leinwand = document.createElement('canvas');
  leinwand.width = b;
  leinwand.height = h;
  const ctx = leinwand.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bild, 0, 0, b, h);
  const daten = ctx.getImageData(0, 0, b, h);

  hintergrundEntfernen(daten, b, h);
  ctx.putImageData(daten, 0, 0);

  const fertig = zuschneiden(leinwand, daten);
  const fertigDaten = fertig.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, fertig.width, fertig.height);
  return { bild: fertig.toDataURL('image/png'), farbe: farbeErkennen(daten), mass: vermessen(fertigDaten) };
}

// Für Teile, die schon gespeichert sind, aber noch keine Maße haben
export async function vermessenAusBild(quelle) {
  const bild = await ladeBild(quelle);
  const leinwand = document.createElement('canvas');
  leinwand.width = bild.naturalWidth;
  leinwand.height = bild.naturalHeight;
  const ctx = leinwand.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bild, 0, 0);
  return vermessen(ctx.getImageData(0, 0, leinwand.width, leinwand.height));
}

// Wenn sich das Messen ändert, Zahl erhöhen: dann werden alle Teile beim Start neu vermessen
export const MASS_VERSION = 2;

// Misst am freigestellten Teil die Stellen, mit denen es an der Puppe ausgerichtet wird.
// Alle Werte in Pixeln des Bildes. x = Mitte, w = Breite.
//   bund:   ganz oben (Hosenbund)
//   rumpf:  typische Breite im unteren Teil (Oberteil ohne Ärmel)
//   taille: schmalste Stelle im oberen Teil (Kleid)
function vermessen(daten) {
  const { width: b, height: h, data: p } = daten;
  const deckend = (x, y) => p[(y * b + x) * 4 + 3] > 128;

  // zusammenhängendes Stück einer Zeile, das bei der Bildmitte liegt
  function stueck(y) {
    const mitte = Math.floor(b / 2);
    let x = -1;
    for (let d = 0; d < b / 2; d++) {
      if (mitte - d >= 0 && deckend(mitte - d, y)) { x = mitte - d; break; }
      if (mitte + d < b && deckend(mitte + d, y)) { x = mitte + d; break; }
    }
    if (x < 0) return null;
    let l = x, r = x;
    while (l > 0 && deckend(l - 1, y)) l--;
    while (r < b - 1 && deckend(r + 1, y)) r++;
    return { x: (l + r + 1) / 2, w: r - l + 1 };
  }

  function stuecke(von, bis) {
    const liste = [];
    for (let y = Math.floor(h * von); y < Math.floor(h * bis); y += 2) {
      const s = stueck(y);
      if (s) liste.push(s);
    }
    return liste;
  }

  const ganz = { x: b / 2, w: b };
  const mittelwert = (liste) => {
    if (!liste.length) return ganz;
    const sortiert = [...liste].sort((a, c) => a.w - c.w);
    return sortiert[Math.floor(sortiert.length / 2)];
  };
  const schmalste = (liste) => (liste.length ? liste.reduce((a, c) => (c.w < a.w ? c : a)) : ganz);

  return {
    b, h,
    bund: mittelwert(stuecke(0.02, 0.06)),
    rumpf: mittelwert(stuecke(0.5, 0.9)),
    taille: schmalste(stuecke(0.25, 0.5)),
    v: MASS_VERSION,
  };
}

const abstand = (p, o, r, g, b) => Math.hypot(p[o] - r, p[o + 1] - g, p[o + 2] - b);

// Entfernt den Hintergrund, der vom Bildrand aus zusammenhängt und ähnlich gefärbt ist.
function hintergrundEntfernen(daten, b, h) {
  const p = daten.data;
  const rand = [];
  for (let x = 0; x < b; x++) rand.push(x, (h - 1) * b + x);
  for (let y = 0; y < h; y++) rand.push(y * b, y * b + b - 1);

  let r = 0, g = 0, bl = 0, n = 0, durchsichtig = 0;
  for (const i of rand) {
    const o = i * 4;
    if (p[o + 3] < 10) { durchsichtig++; continue; }
    r += p[o]; g += p[o + 1]; bl += p[o + 2]; n++;
  }
  if (durchsichtig > rand.length / 2 || n === 0) return; // ist schon freigestellt
  r /= n; g /= n; bl /= n;

  let streuung = 0;
  for (const i of rand) streuung += abstand(p, i * 4, r, g, bl);
  streuung /= rand.length;
  if (streuung > 45) return; // Hintergrund zu unruhig, lieber nichts entfernen

  const toleranz = Math.max(32, streuung * 2.2 + 20);
  const besucht = new Uint8Array(b * h);
  const stapel = rand.slice();
  while (stapel.length) {
    const i = stapel.pop();
    if (besucht[i]) continue;
    besucht[i] = 1;
    const o = i * 4;
    const d = abstand(p, o, r, g, bl);
    if (d > toleranz) continue;
    // weiche Kante: fast gleiche Farbe → ganz weg, am Übergang → halb durchsichtig
    const grenze = toleranz * 0.7;
    p[o + 3] = d < grenze ? 0 : Math.min(p[o + 3], Math.round((255 * (d - grenze)) / (toleranz - grenze)));
    const x = i % b, y = (i - x) / b;
    if (x > 0) stapel.push(i - 1);
    if (x < b - 1) stapel.push(i + 1);
    if (y > 0) stapel.push(i - b);
    if (y < h - 1) stapel.push(i + b);
  }
}

// Schneidet leere (durchsichtige) Ränder ab
export function zuschneiden(leinwand, daten) {
  const { width: b, height: h, data: p } = daten;
  let x0 = b, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < b; x++) {
      if (p[(y * b + x) * 4 + 3] > 24) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return leinwand;
  const rand = Math.round(Math.max(x1 - x0, y1 - y0) * 0.02);
  x0 = Math.max(0, x0 - rand); y0 = Math.max(0, y0 - rand);
  x1 = Math.min(b - 1, x1 + rand); y1 = Math.min(h - 1, y1 + rand);
  const neu = document.createElement('canvas');
  neu.width = x1 - x0 + 1;
  neu.height = y1 - y0 + 1;
  neu.getContext('2d').drawImage(leinwand, x0, y0, neu.width, neu.height, 0, 0, neu.width, neu.height);
  return neu;
}

// Zählt, welcher Farbe aus der Liste die meisten Pixel am nächsten sind
export function farbeErkennen(daten) {
  const p = daten.data;
  const palette = FARBEN.map((f) => ({
    id: f.id,
    r: parseInt(f.hex.slice(1, 3), 16),
    g: parseInt(f.hex.slice(3, 5), 16),
    b: parseInt(f.hex.slice(5, 7), 16),
  }));
  const zaehler = {};
  for (let o = 0; o < p.length; o += 4 * 7) {
    if (p[o + 3] < 200) continue;
    let beste = palette[0], kleinster = Infinity;
    for (const f of palette) {
      const d = abstand(p, o, f.r, f.g, f.b);
      if (d < kleinster) { kleinster = d; beste = f; }
    }
    zaehler[beste.id] = (zaehler[beste.id] || 0) + 1;
  }
  const sortiert = Object.entries(zaehler).sort((a, b) => b[1] - a[1]);
  return sortiert.length ? sortiert[0][0] : FARBEN[0].id;
}
