// „Foto-Look": Eine große Bild-KI (FLUX.1 Kontext auf Hugging Face, gratis mit Tageslimit) bügelt das Teil
// komplett glatt und macht ein Produktfoto daraus. Weil solche KIs Schrift und Prints neu malen (und dabei
// verfälschen), setzt die App danach den ECHTEN Print aus dem eigenen Foto wieder ein („Print-Transplantat"):
//   1. KI-Bild ausschneiden (dieselbe Freistell-KI wie beim Scannen)
//   2. Print im Original finden (viel dunkler/heller oder andere Farbe als der Stoff)
//   3. Original und KI-Bild aufeinander ausrichten (Umriss, dann Feinsuche am Print)
//   4. Im KI-Bild den Print-Bereich mit glattem KI-Stoff füllen und die Original-Druckfarbe darauf legen
//      (als Verhältnis Druck/Stoff, so passt sie sich dem neuen Licht an und es gibt keine Ränder)
import { freistellMaske, erkennen } from './ki.js';
import { weichzeichnen, glatt } from './produktfoto.js';
import { hochladen, rufen, ergebnisLaden } from './hf.js';

const RAUM = 'https://black-forest-labs-flux-1-kontext-dev.hf.space';
const NOMEN = { oberteile: 'top', jacken: 'jacket', kleider: 'dress', hosen: 'pants', rock: 'skirt', schuhe: 'pair of shoes', accessoires: 'accessory' };

export async function fotoLook(teil, melden = () => {}, { kiBildUrl = null } = {}) {
  const original = await bildLaden(teil.bild);
  const nomen = teil.form === 'rock' ? NOMEN.rock : NOMEN[teil.kategorie] || 'garment';

  melden('Foto wird an die Bild-KI geschickt …');
  const eingabe = aufWeiss(original, 1024);
  const kiBild = kiBildUrl ? await bildLaden(kiBildUrl) : await kontext(eingabe, nomen, melden);
  globalThis.flLetztesKiBild = kiBild.src;

  melden('Ergebnis ausschneiden …');
  const ki = await ausschneiden(kiBild);

  melden('Echten Print einsetzen …');
  const o = pixel(original);
  const fertig = transplantieren(o, ki);
  return fertig.toDataURL('image/png');
}

// ---------- KI aufrufen ----------
async function kontext(leinwand, nomen, melden) {
  const blob = await new Promise((ok) => leinwand.toBlob(ok, 'image/jpeg', 0.92));
  const bild = await hochladen(RAUM, blob, 'teil.jpg');
  const prompt = `Make this a professional e-commerce product photo of the same ${nomen}, laid flat on a pure white background: `
    + 'remove all wrinkles and creases as if freshly ironed, neat symmetric shape, soft even studio lighting, natural fabric texture. '
    + 'Keep the exact color, the print, all text and every detail unchanged.';
  melden('Die KI bügelt … (dauert etwa 30–60 Sekunden)');
  const aus = await rufen(RAUM, '/infer', [bild, prompt, 0, true, 2.5, 28], (t) => melden(t || 'Die KI bügelt …'));
  const datei = Array.isArray(aus[0]) ? aus[0][0] : aus[0];
  return bildLaden(URL.createObjectURL(await ergebnisLaden(datei)));
}

// ---------- Hilfen: Bilder ----------
function bildLaden(src) {
  return new Promise((ok, fehler) => { const b = new Image(); b.crossOrigin = 'anonymous'; b.onload = () => ok(b); b.onerror = fehler; b.src = src; });
}
function aufWeiss(bild, max) {
  const f = Math.min(1, max / Math.max(bild.naturalWidth, bild.naturalHeight));
  const W = Math.round(bild.naturalWidth * f), H = Math.round(bild.naturalHeight * f);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.drawImage(bild, 0, 0, W, H);
  return c;
}
function pixel(bild, W = bild.naturalWidth, H = bild.naturalHeight) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bild, 0, 0, W, H);
  return { c, W, H, d: ctx.getImageData(0, 0, W, H) };
}
async function ausschneiden(bild) {
  const k = pixel(bild);
  const alpha = await freistellMaske(k.c);
  const p = k.d.data;
  for (let i = 0; i < k.W * k.H; i++) p[i * 4 + 3] = alpha[i] < 60 ? 0 : alpha[i] > 200 ? 255 : alpha[i];
  return k;
}
// Umriss-Rahmen, robust: Zeilen/Spalten mit nur ein paar Pixeln (Schatten, Krümel) zählen nicht
function rahmen(p, W, H) {
  const zs = new Int32Array(H), ss = new Int32Array(W);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (p[(y * W + x) * 4 + 3] > 200) { zs[y]++; ss[x]++; }
  const mz = Math.max(...zs), ms = Math.max(...ss);
  let y0 = 0, y1 = H - 1, x0 = 0, x1 = W - 1;
  while (y0 < H - 1 && zs[y0] < mz * 0.06) y0++;
  while (y1 > 0 && zs[y1] < mz * 0.06) y1--;
  while (x0 < W - 1 && ss[x0] < ms * 0.06) x0++;
  while (x1 > 0 && ss[x1] < ms * 0.06) x1--;
  return { x0, y0, x1, y1, b: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// ---------- Print finden ----------
function printMaske(p, W, H) {
  const N = W * H, m = new Float32Array(N), L = new Float32Array(N), c1 = new Float32Array(N), c2 = new Float32Array(N);
  let n = 0;
  for (let i = 0; i < N; i++) {
    m[i] = p[i * 4 + 3] > 200 ? 1 : 0; n += m[i];
    const r = p[i * 4], g = p[i * 4 + 1], b = p[i * 4 + 2], s = r + g + b + 12;
    L[i] = Math.log(0.299 * r + 0.587 * g + 0.114 * b + 4);
    c1[i] = (r - g) / s; c2[i] = (r + g - 2 * b) / s;
  }
  const gr = Math.sqrt(n);
  const f0 = weichzeichnen(L, m, W, H, Math.max(1.2, gr * 0.003));
  const umfeld = weichzeichnen(L, m, W, H, gr * 0.08);
  const a1 = weichzeichnen(c1, m, W, H, 1.5), a2 = weichzeichnen(c2, m, W, H, 1.5);
  const b1 = weichzeichnen(c1, m, W, H, gr * 0.08), b2 = weichzeichnen(c2, m, W, H, gr * 0.08);
  const roh = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    if (!m[i]) continue;
    roh[i] = Math.max(
      glatt(0.32, 0.55, Math.abs(f0[i] - umfeld[i])),
      glatt(0.45, 0.7, Math.abs(L[i] - umfeld[i])),            // dünne Schrift (wird beim Weichzeichnen zu blass)
      glatt(0.045, 0.09, Math.hypot(a1[i] - b1[i], a2[i] - b2[i])));
  }
  // zusammenhängende Druckfläche: ausweiten, kleine Krümel (Nähte, Schatten) fallen durch die Schwelle
  // Rand des Teils (Saum, Kragen, Ärmelkanten) ist nie Print: dort sind Schatten und Nähte
  const innen = weichzeichnen(m, null, W, H, gr * 0.03);
  const breit = weichzeichnen(roh, m, W, H, gr * 0.008);
  const maske = new Float32Array(N);
  let anteil = 0;
  for (let i = 0; i < N; i++) {
    maske[i] = Math.min(1, Math.max(roh[i], breit[i] * 1.6)) * m[i] * glatt(0.9, 0.98, innen[i]);
    anteil += maske[i] > 0.5 ? 1 : 0;
  }
  return { maske, m, gr, anteil: anteil / Math.max(1, n) };
}

// ---------- Print-Transplantat ----------
// getragen = true: Das KI-Bild zeigt das Teil am Körper (Anprobe). Dann passen die Umrisse nicht aufeinander
// (Ärmel hängen, Saum steckt). Ausgerichtet wird an der Rumpfbreite, Größe gleichmäßig, oben bündig.
function transplantieren(o, k, getragen = false, ohnePrint = false) {
  const po = o.d.data, pk = k.d.data;
  const ro = rahmen(po, o.W, o.H), rk = rahmen(pk, k.W, k.H);
  const pm = printMaske(po, o.W, o.H);
  const ctx = k.c.getContext('2d');
  const N = k.W * k.H;

  // Grob: Umrisse aufeinander legen. Abbildung KI-Pixel → Original-Pixel
  let sx = ro.b / rk.b, sy = ro.h / rk.h, dx = 0, dy = 0;
  if (getragen) {
    const ruo = rumpf(po, o.W, ro), ruk = rumpf(pk, k.W, rk);
    sx = sy = ruo.breite / Math.max(1, ruk.breite);
    dx = ruo.mitte - ro.x0 - (ruk.mitte - rk.x0) * sx;
  }
  const nachO = (x, y) => [ro.x0 + (x - rk.x0) * sx + dx, ro.y0 + (y - rk.y0) * sy + dy];

  // Stoff-Farbe angleichen: Die KI verschiebt Farben manchmal leicht, das Original ist die Wahrheit
  const mittel = (p, W, H, gewicht) => {
    let r = 0, g = 0, b = 0, s = 0;
    for (let i = 0; i < W * H; i += 3) { const w = gewicht(i); if (w > 0) { r += p[i * 4] * w; g += p[i * 4 + 1] * w; b += p[i * 4 + 2] * w; s += w; } }
    return [r / s, g / s, b / s];
  };
  const fo = mittel(po, o.W, o.H, (i) => (pm.m[i] ? 1 - pm.maske[i] : 0));
  const pmK = printMaske(pk, k.W, k.H);
  const fk = mittel(pk, k.W, k.H, (i) => (pmK.m[i] ? 1 - pmK.maske[i] : 0));
  const gain = fo.map((v, c) => (getragen ? Math.max(0.45, Math.min(1.8, v / fk[c])) : Math.max(0.8, Math.min(1.25, v / fk[c]))));
  for (let i = 0; i < N; i++) if (pk[i * 4 + 3]) for (let c = 0; c < 3; c++) pk[i * 4 + c] = Math.min(255, pk[i * 4 + c] * gain[c]);

  koernungAngleichen(po, o.W, o.H, pm, pk, k.W, k.H, pmK);
  if (pm.anteil < 0.01 || ohnePrint) { ctx.putImageData(k.d, 0, 0); return getragen ? k.c : zuschneiden(k.c, rk); }   // kein Print: KI-Bild reicht

  // Fein: am Print ausrichten (Verschiebung und Größe in kleinen Schritten durchprobieren)
  // Print-Rahmen ohne Ausreißer (2 %–98 % der Druckpixel)
  const xs = [], ys = [];
  for (let y = 0; y < o.H; y++) for (let x = 0; x < o.W; x++) if (pm.maske[y * o.W + x] > 0.5) { xs.push(x); ys.push(y); }
  xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
  const q = (a, t) => a[Math.min(a.length - 1, Math.floor(a.length * t))];
  const px0 = q(xs, 0.03), px1 = q(xs, 0.97), py0 = q(ys, 0.03), py1 = q(ys, 0.97);
  // nur die Druckfläche selbst: vereinzelte Treffer außerhalb (Knitter-Schatten am Rand) zählen nicht
  const rnd = pm.gr * 0.02;
  for (let y = 0; y < o.H; y++) for (let x = 0; x < o.W; x++) {
    if (x < px0 - rnd || x > px1 + rnd || y < py0 - rnd || y > py1 + rnd) pm.maske[y * o.W + x] = 0;
  }
  // Dichte: echter Druck liegt zusammen (Schriftzug, Motiv), einzelne Knitter-Schatten liegen vereinzelt
  const dichte = weichzeichnen(pm.maske, null, o.W, o.H, pm.gr * 0.06);
  // Druck dunkler als der Stoff (wie hier) oder heller (helle Schrift auf dunklem Stoff)?
  let dunkler = 0, gesamt = 0;
  for (let i = 0; i < o.W * o.H; i += 3) if (pm.maske[i] > 0.7) { gesamt++; if (po[i * 4] + po[i * 4 + 1] + po[i * 4 + 2] < fo[0] + fo[1] + fo[2]) dunkler++; }
  const druckDunkel = dunkler > gesamt * 0.6;
  const lumO = (x, y) => { const i = (Math.round(y) * o.W + Math.round(x)) * 4; return po[i] * 0.3 + po[i + 1] * 0.59 + po[i + 2] * 0.11; };
  const lumK = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= k.W || y >= k.H) return 255; const i = (y * k.W + x) * 4; return pk[i] * 0.3 + pk[i + 1] * 0.59 + pk[i + 2] * 0.11; };
  const proben = [];
  const schritt = Math.max(2, Math.round(Math.max(px1 - px0, py1 - py0) / 70));
  for (let y = py0; y <= py1; y += schritt) for (let x = px0; x <= px1; x += schritt) proben.push([x, y, lumO(x, y)]);
  const mo = proben.reduce((s, q) => s + q[2], 0) / proben.length;
  const passung = (sx2, sy2, ddx, ddy) => {
    // Original-Punkt → KI-Punkt (Umkehrung von nachO)
    let s1 = 0, s2 = 0, s3 = 0, mk = 0;
    const werte = proben.map(([x, y]) => lumK(rk.x0 + (x - ro.x0 - ddx) / sx2, rk.y0 + (y - ro.y0 - ddy) / sy2));
    for (const v of werte) mk += v;
    mk /= werte.length;
    proben.forEach((q, i) => { const a = q[2] - mo, b = werte[i] - mk; s1 += a * b; s2 += a * a; s3 += b * b; });
    return s1 / Math.sqrt(s2 * s3 + 1e-6);
  };
  let best = { s: passung(sx, sy, 0, 0), sx, sy, dx: 0, dy: 0 };
  const weit = Math.max(px1 - px0, py1 - py0);
  for (const stufe of getragen ? [0.16, 0.08, 0.04, 0.016, 0.006] : [0.1, 0.05, 0.02, 0.008]) {
    const ausgang = { ...best };
    for (const fs of [-1, 0, 1]) for (const ex of [-2, -1, 0, 1, 2]) for (const ey of [-2, -1, 0, 1, 2]) {
      const sx2 = ausgang.sx * (1 + fs * stufe), sy2 = ausgang.sy * (1 + fs * stufe);
      const ddx = ausgang.dx + ex * stufe * weit * 0.5, ddy = ausgang.dy + ey * stufe * weit * 0.5;
      const s = passung(sx2, sy2, ddx, ddy);
      if (s > best.s) best = { s, sx: sx2, sy: sy2, dx: ddx, dy: ddy };
    }
  }
  // Am Körper nur einsetzen, wenn der Print sicher gefunden wurde; sonst bleibt der KI-Print (besser als ein verrutschter)
  if (getragen && best.s < 0.6) { ctx.putImageData(k.d, 0, 0); return k.c; }
  sx = best.sx; sy = best.sy; dx = best.dx; dy = best.dy;

  // Print-Bereich im KI-Bild (aus dem Original abgebildet), großzügig erweitert, damit auch der neu gemalte KI-Print verschwindet
  const bereich = new Float32Array(N), mk = new Float32Array(N);
  const oIndex = new Int32Array(N).fill(-1), oX = new Float32Array(N), oY = new Float32Array(N);
  for (let y = 0; y < k.H; y++) for (let x = 0; x < k.W; x++) {
    const i = y * k.W + x;
    mk[i] = pk[i * 4 + 3] > 200 ? 1 : 0;
    const [xo, yo] = nachO(x, y);
    const xi = Math.round(xo), yi = Math.round(yo);
    if (xi < 0 || yi < 0 || xi >= o.W || yi >= o.H) continue;
    const j = yi * o.W + xi;
    oIndex[i] = j; oX[i] = xo; oY[i] = yo;
    bereich[i] = pm.maske[j];
  }
  const grK = Math.sqrt(mk.reduce((s, v) => s + v, 0));
  const weich = weichzeichnen(bereich, null, k.W, k.H, grK * 0.012);
  const loch = new Float32Array(N);
  // Auch den (neu gemalten) KI-Print im Druckbereich entfernen, falls er etwas anders liegt
  const kx0 = rk.x0 + (px0 - rnd - ro.x0 - dx) / sx, kx1 = rk.x0 + (px1 + rnd - ro.x0 - dx) / sx;
  const ky0 = rk.y0 + (py0 - rnd - ro.y0 - dy) / sy, ky1 = rk.y0 + (py1 + rnd - ro.y0 - dy) / sy;
  const kiDruck = new Float32Array(N);
  for (let y = 0; y < k.H; y++) for (let x = 0; x < k.W; x++) {
    const i = y * k.W + x;
    kiDruck[i] = x >= kx0 && x <= kx1 && y >= ky0 && y <= ky1 ? pmK.maske[i] : 0;
    loch[i] = Math.min(1, Math.max(bereich[i], weich[i] * 2, kiDruck[i])) * mk[i];
  }
  // KI-Druck etwas ausweiten (Kantensaum), nur dort wird der KI-Stoff ersetzt
  const kiWeit = weichzeichnen(kiDruck, null, k.W, k.H, grK * 0.006);
  for (let i = 0; i < N; i++) kiDruck[i] = Math.min(1, Math.max(kiDruck[i], kiWeit[i] * 2.5));

  // Glatter KI-Stoff im Loch: „Push-Pull"-Füllung (Bildpyramide), übernimmt Helligkeit und Verlauf vom Rand
  const fK = [0, 1, 2].map((c) => {
    const v = new Float32Array(N), w = new Float32Array(N);
    for (let i = 0; i < N; i++) { w[i] = mk[i] && kiDruck[i] < 0.05 ? 1 : 0; v[i] = pk[i * 4 + c] * w[i]; }
    return pushPull(v, w, k.W, k.H);
  });
  const kanal = (c, p, W, H) => { const a = new Float32Array(W * H); for (let i = 0; i < W * H; i++) a[i] = p[i * 4 + c]; return a; };
  // Stoff im Original (ohne Print) – Bezug für die Druckfarbe
  const stoffO = new Float32Array(o.W * o.H);
  for (let i = 0; i < o.W * o.H; i++) stoffO[i] = pm.m[i] * (1 - pm.maske[i]) + 1e-4 * pm.m[i];
  const fO = [0, 1, 2].map((c) => {
    const v = kanal(c, po, o.W, o.H);
    const klein = weichzeichnen(v, stoffO, o.W, o.H, pm.gr * 0.05), gross = weichzeichnen(v, stoffO, o.W, o.H, pm.gr * 0.3);
    const wk = weichzeichnen(stoffO, null, o.W, o.H, pm.gr * 0.05);
    for (let i = 0; i < o.W * o.H; i++) klein[i] = wk[i] > 0.25 ? klein[i] : gross[i];
    return klein;
  });

  // Stoffstruktur (feines Korn) der KI von nebenan übernehmen, sonst wirkt die Füllung wie ein glatter Fleck
  const korn = [0, 1, 2].map((c) => {
    const v = kanal(c, pk, k.W, k.H), w = new Float32Array(N);
    for (let i = 0; i < N; i++) w[i] = mk[i] * (kiDruck[i] < 0.05 ? 1 : 0) + 1e-5;
    const b = weichzeichnen(v, w, k.W, k.H, 1.5);
    for (let i = 0; i < N; i++) v[i] = w[i] > 0.5 ? Math.max(-5, Math.min(5, v[i] - b[i])) : 0;
    return v;
  });
  const hoeheK = Math.round(ky1 - ky0 + grK * 0.05), breiteK = Math.round(kx1 - kx0 + grK * 0.05);
  const versatz = [[0, hoeheK], [0, -hoeheK], [breiteK, 0], [-breiteK, 0], [0, Math.round(hoeheK / 2)], [0, -Math.round(hoeheK / 2)]];
  const kornAn = (i, c) => {
    const x = i % k.W, y = (i / k.W) | 0;
    for (const [vx, vy] of versatz) {
      const x2 = x + vx, y2 = y + vy;
      if (x2 < 0 || y2 < 0 || x2 >= k.W || y2 >= k.H) continue;
      const j = y2 * k.W + x2;
      if (mk[j] && kiDruck[j] < 0.05) return korn[c][j];
    }
    return 0;
  };

  // Original weich abtasten (bilinear), damit feine Schrift scharf bleibt
  const bil = (get, x, y) => {
    const x0 = Math.max(0, Math.min(o.W - 2, Math.floor(x))), y0 = Math.max(0, Math.min(o.H - 2, Math.floor(y)));
    const ax = Math.min(1, Math.max(0, x - x0)), ay = Math.min(1, Math.max(0, y - y0)), j = y0 * o.W + x0;
    return (get(j) * (1 - ax) + get(j + 1) * ax) * (1 - ay) + (get(j + o.W) * (1 - ax) + get(j + o.W + 1) * ax) * ay;
  };
  for (let i = 0; i < N; i++) {
    const f = loch[i];
    if (f <= 0.01 || oIndex[i] < 0) continue;
    const x = oX[i], y = oY[i];
    const pO = [0, 1, 2].map((c) => bil((j) => po[j * 4 + c], x, y));
    const sO = [0, 1, 2].map((c) => bil((j) => fO[c][j], x, y));
    // Wie sicher ist hier Druck? Tinte ist deutlich dunkler (bzw. heller) als der Stoff, ein Knitter-Schatten nur etwas
    const lo = pO[0] * 0.3 + pO[1] * 0.59 + pO[2] * 0.11;
    const lf = sO[0] * 0.3 + sO[1] * 0.59 + sO[2] * 0.11;
    const rl = lo / Math.max(4, lf);
    const sicher = (druckDunkel ? 1 - glatt(0.75, 0.93, rl) : glatt(1.05, 1.25, rl)) * glatt(0.04, 0.1, bil((j) => dichte[j], x, y));
    for (let c = 0; c < 3; c++) {
      let tinte = pO[c] / Math.max(4, sO[c]);   // Druck relativ zum Stoff
      tinte = druckDunkel ? Math.min(1.02, tinte) : Math.max(0.98, Math.min(1.6, tinte));
      tinte = 1 + (tinte - 1) * sicher;
      // Grundlage: der glatte KI-Stoff; nur wo die KI selbst Druck gemalt hat, der aufgefüllte Stoff
      const basis = pk[i * 4 + c] * (1 - kiDruck[i]) + (fK[c][i] + kornAn(i, c)) * kiDruck[i];
      const neu = basis * tinte;
      pk[i * 4 + c] = Math.max(0, Math.min(255, pk[i * 4 + c] * (1 - f) + neu * f));
    }
  }
  ctx.putImageData(k.d, 0, 0);
  return getragen ? k.c : zuschneiden(k.c, rk);
}

// Rumpf eines Teils: Breite und Mitte im Bereich 35–60 % der Höhe (unter den Ärmeln, über dem Saum)
function rumpf(p, W, r) {
  const breiten = [], mitten = [];
  for (let y = Math.round(r.y0 + r.h * 0.35); y <= r.y0 + r.h * 0.6; y += 2) {
    let a = -1, b = -1;
    for (let x = r.x0; x <= r.x1; x++) if (p[(y * W + x) * 4 + 3] > 200) { if (a < 0) a = x; b = x; }
    if (a >= 0) { breiten.push(b - a); mitten.push((a + b) / 2); }
  }
  const med = (v) => (v.sort((x, y) => x - y), v[v.length >> 1] || 0);
  return { breite: med(breiten), mitte: med(mitten) };
}

// Anprobe-Bild nachbessern: Teil im Bild finden (Kleidungs-KI auf dem Gerät), Farbe aufs echte Teil angleichen,
// echten Print einsetzen. Schreibt direkt in die Leinwand c.
const ETIKETTEN = { oberteile: ['Upper-clothes'], jacken: ['Upper-clothes'], kleider: ['Dress', 'Upper-clothes', 'Skirt'], hosen: ['Pants', 'Skirt'] };
export async function printZurueck(c, teil) {
  const W = c.width, H = c.height;
  const { masken, breite, hoehe } = await erkennen(c.toDataURL('image/jpeg', 0.92));
  const m = new Uint8ClampedArray(breite * hoehe * 4);
  let treffer = 0;
  for (const name of ETIKETTEN[teil.kategorie] || []) {
    const mk = masken[name];
    if (!mk) continue;
    for (let i = 0; i < breite * hoehe; i++) if (mk[i]) { m[i * 4 + 3] = 255; treffer++; }
  }
  if (treffer < breite * hoehe * 0.01) return;
  // Maske auf Bildgröße bringen, Kante leicht weich
  const mc = document.createElement('canvas');
  mc.width = breite; mc.height = hoehe;
  mc.getContext('2d').putImageData(new ImageData(m, breite, hoehe), 0, 0);
  const gross = document.createElement('canvas');
  gross.width = W; gross.height = H;
  const gctx = gross.getContext('2d', { willReadFrequently: true });
  gctx.filter = 'blur(1px)';
  gctx.drawImage(mc, 0, 0, W, H);
  const alpha = gctx.getImageData(0, 0, W, H).data;

  const ctx = c.getContext('2d', { willReadFrequently: true });
  const ziel = ctx.getImageData(0, 0, W, H);
  const k = { c: document.createElement('canvas'), W, H, d: new ImageData(new Uint8ClampedArray(ziel.data), W, H) };
  k.c.width = W; k.c.height = H;
  for (let i = 0; i < W * H; i++) k.d.data[i * 4 + 3] = alpha[i * 4 + 3];
  const o = pixel(await bildLaden(teil.bild));
  transplantieren(o, k, true, teil.kategorie === 'hosen');
  const z = ziel.data, n = k.d.data;
  for (let i = 0; i < W * H; i++) {
    const a = alpha[i * 4 + 3] / 255;
    if (a <= 0) continue;
    for (let ch = 0; ch < 3; ch++) z[i * 4 + ch] = z[i * 4 + ch] * (1 - a) + n[i * 4 + ch] * a;
  }
  ctx.putImageData(ziel, 0, 0);
}

// Körnung (Stoffstruktur, Melange, Rippen): Die KI übertreibt sie manchmal. Ist sie deutlich stärker als im Original,
// wird sie auf das Original-Maß gedämpft. Nur Feines wird angefasst, Form und Licht der KI bleiben.
function koernungAngleichen(po, oW, oH, pm, pk, kW, kH, pmK) {
  const fein = (p, W, H, m, maske) => {
    const L = new Float32Array(W * H), w = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) { L[i] = p[i * 4] * 0.3 + p[i * 4 + 1] * 0.59 + p[i * 4 + 2] * 0.11; w[i] = m[i] * (1 - maske[i]); }
    const b = weichzeichnen(L, w, W, H, Math.max(3, Math.sqrt(W * H) * 0.012));
    let s = 0, n = 0;
    for (let i = 0; i < W * H; i += 2) if (w[i] > 0.9) { const d = L[i] - b[i]; s += d * d; n++; }
    return { b, L, w, sd: Math.sqrt(s / Math.max(1, n)) };
  };
  const o = fein(po, oW, oH, pm.m, pm.maske);
  const k = fein(pk, kW, kH, pmK.m, pmK.maske);
  const ziel = o.sd;
  if (k.sd < ziel * 1.12) return;
  const f = Math.max(0.35, ziel / k.sd);
  for (let i = 0; i < kW * kH; i++) {
    if (k.w[i] < 0.5) continue;
    const d = (k.L[i] - k.b[i]) * (f - 1);
    for (let c = 0; c < 3; c++) pk[i * 4 + c] = Math.max(0, Math.min(255, pk[i * 4 + c] + d));
  }
}

// Lücken füllen: gewichtete Bildpyramide runter (Mittel der bekannten Pixel), dann wieder hoch und nur Lücken auffüllen
function pushPull(v, w, W, H) {
  if (W <= 2 || H <= 2) {
    let s = 0, n = 0;
    for (let i = 0; i < W * H; i++) { s += v[i]; n += w[i]; }
    return v.map((x, i) => (w[i] > 0 ? x / w[i] : s / Math.max(1e-6, n)));
  }
  const W2 = Math.ceil(W / 2), H2 = Math.ceil(H / 2);
  const v2 = new Float32Array(W2 * H2), w2 = new Float32Array(W2 * H2);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, j = (y >> 1) * W2 + (x >> 1);
    v2[j] += v[i]; w2[j] += w[i];
  }
  for (let j = 0; j < W2 * H2; j++) { if (w2[j] > 1) { v2[j] /= w2[j]; w2[j] = 1; } }
  const grob = pushPull(v2, w2, W2, H2);
  const aus = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    // grobe Stufe weich (bilinear) hochholen
    const gx = Math.min(W2 - 1, Math.max(0, (x - 0.5) / 2)), gy = Math.min(H2 - 1, Math.max(0, (y - 0.5) / 2));
    const x0 = Math.floor(gx), y0 = Math.floor(gy), x1 = Math.min(W2 - 1, x0 + 1), y1 = Math.min(H2 - 1, y0 + 1), ax = gx - x0, ay = gy - y0;
    const g = (grob[y0 * W2 + x0] * (1 - ax) + grob[y0 * W2 + x1] * ax) * (1 - ay) + (grob[y1 * W2 + x0] * (1 - ax) + grob[y1 * W2 + x1] * ax) * ay;
    const ww = Math.min(1, w[i]);
    aus[i] = ww > 0 ? (v[i] / Math.max(w[i], 1e-6)) * ww + g * (1 - ww) : g;
  }
  return aus;
}

function zuschneiden(c, r) {
  const rand = Math.round(Math.max(r.b, r.h) * 0.02);
  const x0 = Math.max(0, r.x0 - rand), y0 = Math.max(0, r.y0 - rand);
  const neu = document.createElement('canvas');
  neu.width = Math.min(c.width - x0, r.b + 2 * rand); neu.height = Math.min(c.height - y0, r.h + 2 * rand);
  neu.getContext('2d').drawImage(c, x0, y0, neu.width, neu.height, 0, 0, neu.width, neu.height);
  return neu;
}
