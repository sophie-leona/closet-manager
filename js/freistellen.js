// Schneidet ein Kleidungsstück aus einem Foto aus – mit der KI-Kleidungserkennung (ki.js).
// Klappt bei flach gelegten Teilen, Produktfotos und Fotos, auf denen jemand das Teil trägt
// (Haut, Hände und andere Kleidung werden dann weggelassen).
import { erkennen } from './ki.js';
import { ladeBild, zuschneiden, farbeErkennen } from './bild.js';
import { protokoll } from './hinzufuegen.js';

const MAX_GROESSE = 900;
const OBEN = ['Upper-clothes', 'Scarf'];
const UNTEN = ['Pants', 'Skirt', 'Belt'];
const KLEID = ['Dress'];
const SCHUHE = ['Left-shoe', 'Right-shoe'];
const MENSCH = ['Face', 'Hair', 'Left-arm', 'Right-arm', 'Left-leg', 'Right-leg'];

export async function freistellen(quelle) {
  const bild = await ladeBild(quelle);
  const f = Math.min(1, MAX_GROESSE / Math.max(bild.naturalWidth, bild.naturalHeight));
  const W = Math.round(bild.naturalWidth * f), H = Math.round(bild.naturalHeight * f);
  const leinwand = document.createElement('canvas');
  leinwand.width = W; leinwand.height = H;
  const ctx = leinwand.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bild, 0, 0, W, H);

  bild.src = ''; // großes Originalfoto freigeben, ab hier reicht die verkleinerte Leinwand
  const { masken } = await erkennen(leinwand.toDataURL('image/jpeg', 0.92));
  protokoll('Teil ausschneiden');
  const N = W * H;
  const anteil = (namen) => {
    let n = 0;
    for (const name of namen) { const m = masken[name]; if (m) for (let i = 0; i < N; i++) if (m[i] > 127) n++; }
    return n / N;
  };

  // Was ist es hauptsächlich? (Stiefel erkennt das Modell oft als „Hose“ – das korrigiert unten die Form)
  const anteile = { oberteile: anteil(OBEN), hosen: anteil(UNTEN), kleider: anteil(KLEID), schuhe: anteil(SCHUHE) };
  let kategorie = Object.entries(anteile).sort((a, b) => b[1] - a[1])[0][0];
  const getragen = anteil(MENSCH) > 0.015;

  // Welche Klassen gehören zum Teil? Trägt es jemand, nur die passende Kleidungsart.
  let klassen = [...OBEN, ...UNTEN, ...KLEID, ...SCHUHE];
  if (getragen) klassen = { oberteile: OBEN, hosen: UNTEN, kleider: [...KLEID, ...OBEN], schuhe: SCHUHE }[kategorie];
  const maske = new Uint8Array(N);
  for (const name of klassen) { const m = masken[name]; if (m) for (let i = 0; i < N; i++) if (m[i] > 127) maske[i] = 1; }

  const stuecke = grosseStuecke(maske, W, H);
  if (kategorie === 'hosen' && !getragen && stuecke === 2 && sindNebeneinander(maske, W, H)) kategorie = 'schuhe';
  loecherFuellen(maske, W, H);

  const daten = ctx.getImageData(0, 0, W, H);
  kantenVerfeinern(daten, maske, masken, W, H);
  ctx.putImageData(daten, 0, 0);

  const fertig = zuschneiden(leinwand, daten);
  return { bild: fertig.toDataURL('image/png'), kategorie, farbe: farbeErkennen(daten), getragen };
}

// Behält nur die großen zusammenhängenden Stücke (Krümel weg). Gibt zurück, wie viele es sind.
function grosseStuecke(m, W, H) {
  const marke = new Int32Array(W * H);
  const groessen = [0];
  const stapel = [];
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
  const behalten = groessen.map((g) => g >= groesste * 0.15);
  for (let i = 0; i < W * H; i++) if (m[i] && !behalten[marke[i]]) m[i] = 0;
  return behalten.filter((b, i) => i > 0 && b).length;
}

// zwei Stücke nebeneinander, die sich oben nicht berühren = ein Paar Schuhe/Stiefel
function sindNebeneinander(m, W, H) {
  let zweiReihen = 0, zeilen = 0;
  for (let y = 0; y < H; y += 4) {
    let laeufe = 0, drin = false, irgendwas = false;
    for (let x = 0; x < W; x++) {
      const an = m[y * W + x] === 1;
      if (an) irgendwas = true;
      if (an && !drin) laeufe++;
      drin = an;
    }
    if (irgendwas) { zeilen++; if (laeufe >= 2) zweiReihen++; }
  }
  return zeilen > 0 && zweiReihen / zeilen > 0.9;
}

// Kleine Löcher im Teil schließen (z. B. Knopf oder Aufdruck, den die KI als Hintergrund sieht)
function loecherFuellen(m, W, H) {
  const aussen = new Uint8Array(W * H);
  const stapel = [];
  for (let x = 0; x < W; x++) { stapel.push(x, (H - 1) * W + x); }
  for (let y = 0; y < H; y++) { stapel.push(y * W, y * W + W - 1); }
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
  // Löcher, die nicht mit außen verbunden sind und klein sind, füllen
  const grenze = W * H * 0.004;
  const marke = new Uint8Array(W * H);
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

// Kastensumme (Radius r) über eine 0/1-Maske → wie viele Nachbarn gesetzt sind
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

// Die KI-Maske ist an den Kanten grob. Bei ruhigem Hintergrund entscheidet am Rand die Farbe,
// sonst wird die Kante nur weich gemacht. Haut am Rand fliegt immer raus.
function kantenVerfeinern(daten, m, masken, W, H) {
  const p = daten.data;
  const R = 6, voll = (2 * R + 1) ** 2;
  const summe = kastensumme(m, W, H, R);

  // Hintergrundfarbe vom Bildrand
  let r = 0, g = 0, b = 0, n = 0;
  const rand = [];
  for (let x = 0; x < W; x += 2) rand.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y += 2) rand.push(y * W, y * W + W - 1);
  for (const i of rand) { if (m[i]) continue; r += p[i * 4]; g += p[i * 4 + 1]; b += p[i * 4 + 2]; n++; }
  if (n) { r /= n; g /= n; b /= n; }
  const abstand = (i) => Math.hypot(p[i * 4] - r, p[i * 4 + 1] - g, p[i * 4 + 2] - b);
  let streuung = 0;
  for (const i of rand) if (!m[i]) streuung += abstand(i);
  streuung = n ? streuung / n : 99;
  // Wie stark hebt sich das Teil vom Hintergrund ab?
  let kontrast = 0, k = 0;
  for (let i = 0; i < W * H; i += 13) if (summe[i] === voll) { kontrast += abstand(i); k++; }
  kontrast = k ? kontrast / k : 0;
  const farbeHilft = n > 0 && streuung < 28 && kontrast > 70;
  const tief = streuung * 1.5 + 12, hoch = tief + 28;

  const haut = new Uint8Array(W * H);
  for (const name of MENSCH) { const mm = masken[name]; if (mm) for (let i = 0; i < W * H; i++) if (mm[i] > 127) haut[i] = 1; }

  const alpha = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const s = summe[i];
    if (s === 0) alpha[i] = 0;
    else if (s === voll) alpha[i] = 255;
    else if (haut[i]) alpha[i] = 0;
    else if (farbeHilft) alpha[i] = Math.max(0, Math.min(255, ((abstand(i) - tief) / (hoch - tief)) * 255));
    else alpha[i] = m[i] ? 255 : 0;
  }
  // weich zeichnen (2× kleiner Kastenfilter)
  const a2 = weich(weich(alpha, W, H), W, H);
  for (let i = 0; i < W * H; i++) p[i * 4 + 3] = a2[i];
}

function weich(a, W, H) {
  const aus = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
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
  }
  return aus;
}
