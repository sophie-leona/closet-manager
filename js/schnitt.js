// Feinschnitt, Form- und Farberkennung für frisch fotografierte Teile.
//  1. Kanten: Die KI-Maske ist grob. Am Rand entscheidet die Farbe: Sieht ein Pixel eher aus wie der Stoff
//     oder eher wie der Untergrund? Schatten zählen dabei zum Untergrund (gleiche Farbe, nur dunkler).
//  2. Form: Rock, Hose, Oberteil oder Kleid an der Umrissform erkennen (die KI kennt nur Menschen,
//     flach gelegte Teile verwechselt sie oft).
//  3. Farbe: im Lab-Farbraum, der dem menschlichen Sehen entspricht; warmes Licht macht Weiß nicht zu Beige.
import { FARBEN } from './einstellungen.js';

// ---------- Farbraum ----------
const LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) { const c = i / 255; LIN[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
export function lab(r, g, b) {
  const R = LIN[r], G = LIN[g], B = LIN[b];
  const x = f((R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047);
  const y = f(R * 0.2126 + G * 0.7152 + B * 0.0722);
  const z = f((R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
// Abstand mit weniger Gewicht auf Helligkeit: Schatten und Falten ändern vor allem die Helligkeit
const abstand = (p, q) => Math.hypot((p[0] - q[0]) * 0.55, p[1] - q[1], p[2] - q[2]);

function kmeans(punkte, k, runden = 8) {
  if (punkte.length <= k) return punkte.slice();
  let zentren = [];
  for (let i = 0; i < k; i++) zentren.push(punkte[Math.floor((i + 0.5) * punkte.length / k)].slice());
  for (let r = 0; r < runden; r++) {
    const summe = zentren.map(() => [0, 0, 0, 0]);
    for (const p of punkte) {
      let beste = 0, d = Infinity;
      zentren.forEach((z, i) => { const e = abstand(p, z); if (e < d) { d = e; beste = i; } });
      const s = summe[beste]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    }
    zentren = summe.map((s, i) => (s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : zentren[i]));
  }
  return zentren;
}
const naechster = (p, zentren) => { let d = Infinity; for (const z of zentren) { const e = abstand(p, z); if (e < d) d = e; } return d; };

// Kastensumme (Radius r) über eine 0/1-Maske
function kastensumme(m, W, H, r) {
  const zw = new Uint16Array(W * H), aus = new Uint16Array(W * H);
  for (let y = 0; y < H; y++) {
    let s = 0;
    for (let x = -r; x < W; x++) {
      if (x + r < W) s += m[y * W + x + r];
      if (x - r - 1 >= 0) s -= m[y * W + x - r - 1];
      if (x >= 0) zw[y * W + x] = s;
    }
  }
  for (let x = 0; x < W; x++) {
    let s = 0;
    for (let y = -r; y < H; y++) {
      if (y + r < H) s += zw[(y + r) * W + x];
      if (y - r - 1 >= 0) s -= zw[(y - r - 1) * W + x];
      if (y >= 0) aus[y * W + x] = s;
    }
  }
  return aus;
}

// ---------- 1. Kanten ----------
// p: RGBA-Daten, m: grobe Maske (0/1, wird angepasst), haut: 0/1. Schreibt den Alphakanal in p.
export function feinschnitt(p, m, haut, W, H) {
  const N = W * H;
  const pix = (i) => lab(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]);

  // Untergrund: Pixel am Bildrand, die nicht zum Teil gehören
  const randPunkte = [], randRGB = [];
  const RAND = 8;
  for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) {
    if (x >= RAND && x < W - RAND && y >= RAND && y < H - RAND) continue;
    const i = y * W + x;
    if (m[i]) continue;
    randPunkte.push(pix(i)); randRGB.push([p[i * 4], p[i * 4 + 1], p[i * 4 + 2]]);
  }
  // Stoff: sicher innen liegende Pixel
  const R0 = 7, voll0 = (2 * R0 + 1) ** 2;
  const innen = kastensumme(m, W, H, R0);
  const stoff = [];
  const schritt = Math.max(1, Math.floor(N / 6000));
  for (let i = 0; i < N; i += schritt) if (innen[i] === voll0 && !haut[i]) stoff.push(pix(i));

  const ruhig = randPunkte.length > 50 && stoff.length > 50 &&
    randPunkte.reduce((s, q) => s + abstand(q, randPunkte[0]), 0) / randPunkte.length < 30;

  const R = 14, voll = (2 * R + 1) ** 2;
  const band = kastensumme(m, W, H, R);
  const alpha = new Uint8Array(N);

  if (!ruhig) {
    // unruhiger Untergrund: nur die KI-Maske, weich gemacht
    for (let i = 0; i < N; i++) alpha[i] = m[i] && !haut[i] ? 255 : 0;
  } else {
    // Untergrund-Farben plus ihre Schatten- und Lichtvarianten
    const unterProben = [];
    for (let k = 0; k < randRGB.length; k += Math.max(1, Math.floor(randRGB.length / 400))) {
      const [r, g, b] = randRGB[k];
      for (const s of [0.25, 0.4, 0.55, 0.7, 0.85, 1, 1.12]) {
        unterProben.push(lab(Math.min(255, Math.round(r * s)), Math.min(255, Math.round(g * s)), Math.min(255, Math.round(b * s))));
      }
    }
    const unter = kmeans(unterProben, 8);
    const oben = kmeans(stoff, 6);
    for (let i = 0; i < N; i++) {
      const s = band[i];
      if (haut[i]) { alpha[i] = 0; continue; }
      if (s === 0) { alpha[i] = 0; continue; }
      if (s === voll && innen[i] === voll0) { alpha[i] = 255; continue; }
      const q = pix(i);
      const dS = naechster(q, oben), dU = naechster(q, unter);
      // weicher Übergang: deutlich näher am Stoff = ganz sichtbar
      const t = (dU - dS) / 6;
      alpha[i] = Math.round(255 / (1 + Math.exp(-t)));
    }
  }

  // nur das zusammenhängende Teil behalten (Krümel und lose Schattenstücke weg), kleine Löcher zu
  const bin = new Uint8Array(N);
  for (let i = 0; i < N; i++) bin[i] = alpha[i] > 127 ? 1 : 0;
  groessteBehalten(bin, W, H);
  loecherFuellen(bin, W, H);
  // ausfransende Kanten glätten: einmal schließen und öffnen (Radius 2)
  glaetten(bin, W, H, 2);
  for (let i = 0; i < N; i++) {
    if (!bin[i]) alpha[i] = 0;
    else if (ganzInnen(bin, i, W, H)) alpha[i] = 255;
    else alpha[i] = Math.max(alpha[i], 140);   // Randpixel behalten ihre weiche Kante
    m[i] = bin[i];
  }
  const weichA = weich(alpha, W, H);
  for (let i = 0; i < N; i++) p[i * 4 + 3] = weichA[i];
}
// ist der Pixel ganz von Teil umgeben (innen)?
function ganzInnen(bin, i, W, H) {
  const x = i % W, y = (i - x) / W;
  if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return false;
  return bin[i - 1] && bin[i + 1] && bin[i - W] && bin[i + W];
}

function groessteBehalten(m, W, H) {
  const marke = new Int32Array(W * H), groessen = [0], stapel = [];
  for (let i = 0; i < W * H; i++) {
    if (!m[i] || marke[i]) continue;
    const nr = groessen.length; let n = 0;
    stapel.push(i); marke[i] = nr;
    while (stapel.length) {
      const j = stapel.pop(); n++;
      const x = j % W;
      for (const k of [x > 0 ? j - 1 : -1, x < W - 1 ? j + 1 : -1, j - W, j + W]) {
        if (k >= 0 && k < W * H && m[k] && !marke[k]) { marke[k] = nr; stapel.push(k); }
      }
    }
    groessen.push(n);
  }
  const groesste = Math.max(...groessen);
  for (let i = 0; i < W * H; i++) if (m[i] && groessen[marke[i]] < groesste * 0.15) m[i] = 0;
}

function loecherFuellen(m, W, H) {
  const aussen = new Uint8Array(W * H), stapel = [];
  for (let x = 0; x < W; x++) stapel.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y++) stapel.push(y * W, y * W + W - 1);
  while (stapel.length) {
    const j = stapel.pop();
    if (aussen[j] || m[j]) continue;
    aussen[j] = 1;
    const x = j % W;
    if (x > 0) stapel.push(j - 1);
    if (x < W - 1) stapel.push(j + 1);
    if (j >= W) stapel.push(j - W);
    if (j < W * (H - 1)) stapel.push(j + W);
  }
  const grenze = W * H * 0.004, marke = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (m[i] || aussen[i] || marke[i]) continue;
    const loch = []; stapel.push(i); marke[i] = 1;
    while (stapel.length) {
      const j = stapel.pop(); loch.push(j);
      const x = j % W;
      for (const k of [x > 0 ? j - 1 : -1, x < W - 1 ? j + 1 : -1, j - W, j + W]) {
        if (k >= 0 && k < W * H && !m[k] && !aussen[k] && !marke[k]) { marke[k] = 1; stapel.push(k); }
      }
    }
    if (loch.length < grenze) for (const j of loch) m[j] = 1;
  }
}

// Schließen (Lücken zu) und Öffnen (Zacken weg) mit Kastenradius r
function glaetten(m, W, H, r) {
  const voll = (2 * r + 1) ** 2;
  const dehnen = (a) => { const s = kastensumme(a, W, H, r); for (let i = 0; i < W * H; i++) a[i] = s[i] > 0 ? 1 : 0; };
  const schrumpfen = (a) => { const s = kastensumme(a, W, H, r); for (let i = 0; i < W * H; i++) a[i] = s[i] === voll ? 1 : 0; };
  dehnen(m); schrumpfen(m); schrumpfen(m); dehnen(m);
}

function weich(a, W, H) {
  const aus = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0, c = 0;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy; if (yy < 0 || yy >= H) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx; if (xx < 0 || xx >= W) continue;
        s += a[yy * W + xx]; c++;
      }
    }
    aus[y * W + x] = s / c;
  }
  return aus;
}

// ---------- 1b. Abstimmung: Freistell-KI + Kleidungs-KI ----------
// alpha: Deckkraft der Freistell-KI (genaue Kanten). seg: grobe Maske der Kleidungs-KI (weiß, was Kleidung ist).
// Schreibt den fertigen Alphakanal und entfärbte Ränder in p und gibt die 0/1-Maske des Teils zurück.
// Regel F1 (20.12.): Hintergrund abschälen. Die Freistell-KI hält bei unruhigem Untergrund (zerknitterte Decke)
// Teile davon für das Motiv. Darum: Farbe des freien Hintergrunds am Bildrand messen und von außen alles abschälen,
// was diese Farbe hat – oder (nur wenn sich das Teil im Farbton klar vom Hintergrund unterscheidet) deren Schatten:
// Farbton deutlich näher am Hintergrund als am Teil. Nur von außen, damit Aufdrucke innen erhalten bleiben.
// Setzt alpha dort auf 0 und gibt die Hintergrund-Maske zurück (für den Weißabgleich beim Glätten).
export function hintergrundAbschaelen(p, alpha, W, H) {
  const N = W * H, rand = Math.round(Math.min(W, H) * 0.05);
  const probe = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x >= rand && x < W - rand && y >= rand && y < H - rand) continue;
    const i = y * W + x; if (alpha[i] < 30) probe.push(i);
  }
  const hinten = new Uint8Array(N);
  if (probe.length < 50) { for (let i = 0; i < N; i++) hinten[i] = alpha[i] < 128 ? 1 : 0; return { hinten, entfernt: 0 }; }
  const med = (a) => a.sort((x, y) => x - y)[a.length >> 1];
  const bg = [0, 1, 2].map((k) => med(probe.map((i) => p[i * 4 + k])));
  const chr = (r, g, b) => { const s = r + g + b + 1; return [r / s, g / s]; };
  const cb = chr(bg[0], bg[1], bg[2]), bgL = (bg[0] + bg[1] + bg[2]) / 3;
  const tr = [], tg = [];
  for (let i = 0; i < N; i += 5) if (alpha[i] > 240) { const q = chr(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]); tr.push(q[0]); tg.push(q[1]); }
  const ct = tr.length ? [med(tr), med(tg)] : cb;
  const schatten = Math.hypot(ct[0] - cb[0], ct[1] - cb[1]) > 0.03;
  const wieHinten = (i) => {
    const r = p[i * 4], g = p[i * 4 + 1], b = p[i * 4 + 2];
    if (Math.hypot(r - bg[0], g - bg[1], b - bg[2]) < 70) return true;
    if (!schatten) return false;
    const L = (r + g + b) / 3; if (L < 25 || L > bgL * 1.1) return false;
    const q = chr(r, g, b);
    return Math.hypot(q[0] - cb[0], q[1] - cb[1]) < 0.6 * Math.hypot(q[0] - ct[0], q[1] - ct[1]);
  };
  const stapel = [];
  for (let i = 0; i < N; i++) if (alpha[i] < 128) { hinten[i] = 1; stapel.push(i); }
  let entfernt = 0;
  while (stapel.length) {
    const j = stapel.pop(), x = j % W;
    for (const k of [x > 0 ? j - 1 : -1, x < W - 1 ? j + 1 : -1, j - W, j + W]) {
      if (k >= 0 && k < N && !hinten[k] && wieHinten(k)) { hinten[k] = 1; stapel.push(k); entfernt++; }
    }
  }
  for (let i = 0; i < N; i++) if (hinten[i]) alpha[i] = 0;
  return { hinten, entfernt: entfernt / N, bg };
}

export function abstimmen(p, alpha, seg, haut, getragen, W, H) {
  const N = W * H;
  const a = Uint8Array.from(alpha);
  if (getragen) {
    // Jemand trägt es: nur dort, wo die Kleidungs-KI das gesuchte Teil sieht, ohne Haut
    const bereich = kastensumme(seg, W, H, 8);
    for (let i = 0; i < N; i++) if (!bereich[i] || haut[i]) a[i] = 0;
  }
  const bin = new Uint8Array(N);
  for (let i = 0; i < N; i++) bin[i] = a[i] > 128 ? 1 : 0;
  // Stückweise entscheiden: Stücke, die die Kleidungs-KI kaum als Kleidung sieht (Schuhkarton, Kissen), fliegen raus.
  // Die Kanten bestimmt aber allein die Freistell-KI.
  nurKleidungsStuecke(bin, kastensumme(seg, W, H, 6), W, H);
  // Krümel weg, nur das Teil (oder ein Schuhpaar) behalten, kleine Löcher zu
  groessteBehalten(bin, W, H);
  const vorher = Uint8Array.from(bin);
  loecherFuellen(bin, W, H);
  const nah = kastensumme(bin, W, H, 2);
  for (let i = 0; i < N; i++) {
    if (!nah[i]) a[i] = 0;                       // weit weg vom Teil: sicher Hintergrund
    else if (bin[i] && !vorher[i]) a[i] = 255;   // gefülltes Loch (Knopf, Print)
    // Kante straffen: halbdurchsichtige Schatten-Säume verschwinden, das Teil bleibt satt
    const v = (a[i] - 40) / 175;
    a[i] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255);
  }
  randEntfaerben(p, a, W, H);
  for (let i = 0; i < N; i++) p[i * 4 + 3] = a[i];
  return bin;
}

function nurKleidungsStuecke(bin, bereich, W, H) {
  const N = W * H, marke = new Int32Array(N), stapel = [];
  const groesse = [0], drin = [0];
  for (let i = 0; i < N; i++) {
    if (!bin[i] || marke[i]) continue;
    const nr = groesse.length; let n = 0, d = 0;
    stapel.push(i); marke[i] = nr;
    while (stapel.length) {
      const j = stapel.pop(); n++; if (bereich[j]) d++;
      const x = j % W;
      for (const k of [x > 0 ? j - 1 : -1, x < W - 1 ? j + 1 : -1, j - W, j + W]) {
        if (k >= 0 && k < N && bin[k] && !marke[k]) { marke[k] = nr; stapel.push(k); }
      }
    }
    groesse.push(n); drin.push(d);
  }
  const behalten = groesse.map((g, k) => k > 0 && drin[k] / g > 0.3);
  if (!behalten.some(Boolean)) return; // Kleidungs-KI sieht gar nichts: lieber alles lassen
  for (let i = 0; i < N; i++) if (bin[i] && !behalten[marke[i]]) bin[i] = 0;
}

// Randpixel tragen oft noch Farbe vom Untergrund (dunkler Saum). Sie bekommen die Farbe
// des nächsten vollen Stoffpixels; die Deckkraft bleibt, so bleibt die Kante weich.
function randEntfaerben(p, a, W, H) {
  const N = W * H;
  const fertig = new Uint8Array(N);
  for (let i = 0; i < N; i++) fertig[i] = a[i] > 235 ? 1 : 0;
  for (let runde = 0; runde < 6; runde++) {
    const neu = [];
    for (let i = 0; i < N; i++) {
      if (fertig[i] || !a[i]) continue;
      const x = i % W;
      let r = 0, g = 0, b = 0, n = 0;
      for (const k of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
        if (k >= 0 && k < N && fertig[k]) { r += p[k * 4]; g += p[k * 4 + 1]; b += p[k * 4 + 2]; n++; }
      }
      if (n) neu.push(i, r / n, g / n, b / n);
    }
    if (!neu.length) break;
    for (let j = 0; j < neu.length; j += 4) {
      const i = neu[j];
      p[i * 4] = neu[j + 1]; p[i * 4 + 1] = neu[j + 2]; p[i * 4 + 2] = neu[j + 3];
      fertig[i] = 1;
    }
  }
}

// ---------- 2. Form ----------
// m: 0/1-Maske des Teils. Liefert { art: 'rock'|'hose'|'oberteil'|'kleid'|null, werte } (null = unsicher)
export function formErkennen(m, W, H) {
  let x0 = W, x1 = -1, y0 = H, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (m[y * W + x]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return { art: null };
  const b = x1 - x0 + 1, h = y1 - y0 + 1;
  const laeufe = (y) => {
    const out = []; let drin = false, s = 0;
    for (let x = x0; x <= x1 + 1; x++) {
      const an = x <= x1 && m[y * W + x];
      if (an && !drin) { s = x; drin = true; } else if (!an && drin) { out.push([s, x]); drin = false; }
    }
    return out.filter(([l, r]) => r - l > b * 0.04);
  };
  const breite = (t) => { const l = laeufe(Math.round(y0 + t * (h - 1))); return l.length ? (l[l.length - 1][1] - l[0][0]) / b : 0; };

  // Beinlücke: zwei Stücke mit echter Lücke in der unteren Hälfte
  let luecke = 0, zeilen = 0;
  for (let t = 0.55; t <= 0.95; t += 0.02) {
    const l = laeufe(Math.round(y0 + t * (h - 1)));
    if (!l.length) continue;
    zeilen++;
    if (l.length >= 2 && l[1][0] - l[0][1] > b * 0.03) luecke++;
  }
  const beine = zeilen ? luecke / zeilen : 0;

  // Halsausschnitt: Oberkante in der Mitte tiefer als links/rechts davon
  const oberkante = (t) => { const x = Math.round(x0 + t * (b - 1)); for (let y = y0; y <= y1; y++) if (m[y * W + x]) return (y - y0) / h; return 1; };
  const mitteOben = Math.min(oberkante(0.47), oberkante(0.5), oberkante(0.53));
  const seitenOben = Math.min(oberkante(0.3), oberkante(0.7));
  const ausschnitt = mitteOben - seitenOben;

  // Ärmel: oben deutlich breiter als in der Mitte
  const aermel = Math.max(breite(0.2), breite(0.3)) / Math.max(0.01, breite(0.65));
  const verhaeltnis = h / b;
  const werte = { beine, ausschnitt, aermel, verhaeltnis, unten: breite(0.9), oben: breite(0.08) };

  let art = null;
  if (beine > 0.5) art = 'hose';
  else if (ausschnitt > 0.035 || aermel > 1.25) art = verhaeltnis > 1.55 ? 'kleid' : 'oberteil';
  else if (verhaeltnis < 1.35 && werte.unten >= werte.oben * 0.85) art = 'rock';
  else if (verhaeltnis >= 1.35) art = 'kleid';
  return { art, werte };
}

// ---------- 3. Farbe ----------
// Eine Entscheidung für das ganze Teil aus robusten Mittelwerten (Schatten, Nähte und Glanzlichter
// fallen dabei nicht ins Gewicht). Helligkeit: 70-%-Wert, weil Stoff im Schatten dunkler aussieht als er ist.
export function farbeErkennen(daten) {
  const p = daten.data;
  const L = [], A = [], B = [];
  for (let o = 0; o < p.length; o += 4 * 5) {
    if (p[o + 3] < 230) continue;
    const [l, a, b] = lab(p[o], p[o + 1], p[o + 2]);
    L.push(l); A.push(a); B.push(b);
  }
  if (!L.length) return FARBEN[0].id;
  const wert = (liste, q) => { const s = [...liste].sort((x, y) => x - y); return s[Math.floor((s.length - 1) * q)]; };
  return farbname(wert(L, 0.7), wert(A, 0.5), wert(B, 0.5));
}

export function farbname(L, a, b) {
  const C = Math.hypot(a, b);
  let h = (Math.atan2(b, a) * 180) / Math.PI; if (h < 0) h += 360;
  const warm = h > 40 && h < 110;
  // sehr dunkel, aber deutlich blau getönt (dunkles Denim): Blau, nicht Schwarz. Anthrazit/Schwarz liegen woanders im Farbton.
  if (L < 24 && h >= 200 && h < 300 && C >= 4.5) return 'blau';
  if (L < 24 && C < 25) return 'schwarz';
  // Jeans und andere gedeckte Blautöne haben wenig Farbsättigung, sind aber trotzdem blau
  if (h >= 180 && h < 290 && C >= 5) return L > 45 ? 'hellblau' : 'blau';
  // Unbunt (auch leicht warm getöntes Weiß durch Raumlicht)
  if (C < 8 || (L > 74 && warm && C < 15)) {
    if (L >= 91) return 'weiss';   // 20.12.: vorher 83 – hellgrau melierte Tops (L ~88) wurden Weiß; echtes Weiß liegt bei ~95
    if (L < 24) return 'schwarz';
    if (L < 40) return 'anthrazit';   // sehr dunkle, fast farblose Teile (z. B. dunkle Vintage-Waschung), 20.12.
    return 'grau';
  }
  if (h >= 40 && h < 100) {
    if (L < 48) return 'braun';
    if (C < 32) return L > 58 ? 'beige' : 'braun';
    return h < 68 ? 'orange' : 'gelb';
  }
  if (h >= 20 && h < 40) {
    if (L < 45) return 'braun';
    if (C > 38) return 'orange';
    return L > 62 ? 'rosa' : 'braun';
  }
  if (h >= 100 && h < 180) return 'gruen';
  if (h >= 180 && h < 290) return L > 60 ? 'hellblau' : 'blau';
  if (h >= 290 && h < 330) return L > 70 ? 'rosa' : 'lila';
  return L > 64 ? 'rosa' : 'rot';
}
