// Produktfoto-Look für ein freigestelltes Teil: Weißabgleich, Falten glätten, weiches Studiolicht.
// Prints bleiben unverändert. Arbeitet direkt auf den RGBA-Pixeln (p), Deckkraft = Teil.
//
// Die Idee (Frequenztrennung): Die Helligkeit des Fotos wird in Schichten zerlegt.
//   fein    = Webstruktur, Kanten vom Print            → bleibt immer
//   knitter = feine Knitterlinien                      → auf das Maß der Webstruktur gebracht
//   falten = weiche Hell-Dunkel-Wellen (Falten)         → wird stark gedämpft
//   licht  = große Schatten, ungleichmäßiges Licht      → wird gedämpft
// Prints sind geschützt, weil sie (a) scharfe Kanten haben, (b) oft die Farbe wechseln und
// (c) viel stärker hell/dunkel sind als eine Falte. Dort wird nichts geglättet.
// Nur die Helligkeit wird verändert, nie der Farbton.

const ST = {
  knitterWeg: 0.9,     // so viel der feinen Knitterlinien verschwindet
  knitterEps: 0.03,    // Knitter-Schwelle: schwächere Hell-Dunkel-Linien werden geglättet (log², ~17 %)
  faltenWeg: 0.85,     // so viel der Falten verschwindet
  lichtWeg: 0.6,       // so viel der großen Schatten verschwindet
  verlaufWeg: 0.8,     // so viel vom Licht-Verlauf über das ganze Teil verschwindet
  faltenTiefe: 0.32,   // stärkere Hell-Dunkel-Sprünge (log) gelten als Print, nicht als Falte
  randSchatten: 0.07,  // Studiolicht: Kante leicht dunkler (wirkt plastisch)
  oberlicht: 0.03,     // Studiolicht: oben einen Hauch heller
  weissStaerke: 0.75,  // Weißabgleich: so stark wird der Farbstich korrigiert
};

export function produktfoto(p, W, H, hinten) {
  const N = W * H;
  const m = new Float32Array(N);
  let n = 0;
  for (let i = 0; i < N; i++) { m[i] = p[i * 4 + 3] / 255; if (m[i] > 0.5) n++; }
  if (n < 500) return null;
  const gr = Math.sqrt(n);              // typische Größe des Teils in Pixeln

  const weiss = hinten ? weissabgleich(p, m, N, hinten) : null;

  // Helligkeit (log, damit „doppelt so hell“ überall gleich viel zählt)
  const L = new Float32Array(N);
  for (let i = 0; i < N; i++) L[i] = Math.log(0.299 * p[i * 4] + 0.587 * p[i * 4 + 1] + 0.114 * p[i * 4 + 2] + 4);
  const c1 = new Float32Array(N), c2 = new Float32Array(N);   // Farbton ohne Helligkeit
  for (let i = 0; i < N; i++) {
    const r = p[i * 4], g = p[i * 4 + 1], b = p[i * 4 + 2], s = r + g + b + 12;
    c1[i] = (r - g) / s; c2[i] = (r + g - 2 * b) / s;
  }

  const r0 = Math.max(1.2, gr * 0.003), r1 = Math.max(2, gr * 0.012), r2 = gr * 0.08, r3 = gr * 0.35;
  const f0 = weichzeichnen(L, m, W, H, r0);
  const feinL = weichzeichnen(L, m, W, H, r1);

  // ---- Print-Schutz ----
  // (a) Druckfarbe ist viel heller/dunkler als der Stoff drumherum (eine Falte nur ein bisschen)
  const umfeld = weichzeichnen(L, m, W, H, r2);
  // (b) Farbwechsel: Farbton weicht vom Umfeld ab
  const c1f = weichzeichnen(c1, m, W, H, r0), c2f = weichzeichnen(c2, m, W, H, r0);
  const c1g = weichzeichnen(c1, m, W, H, r2), c2g = weichzeichnen(c2, m, W, H, r2);
  const roh = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const kontrast = glatt(0.28, 0.5, Math.abs(f0[i] - umfeld[i]));
    const farbe = glatt(0.03, 0.07, Math.hypot(c1f[i] - c1g[i], c2f[i] - c2g[i]));
    roh[i] = Math.max(kontrast, farbe) * m[i];
  }
  // etwas ausweiten, damit Kanten und das Innere von Buchstaben geschützt sind
  const breit = weichzeichnen(roh, m, W, H, r1 * 1.5);
  const schutz = new Float32Array(N);
  for (let i = 0; i < N; i++) schutz[i] = Math.min(1, Math.max(roh[i], breit[i] * 3));

  // Glatter Stoff ohne Print bestimmt, wie hell „der Stoff an sich“ hier ist
  const w = new Float32Array(N);
  for (let i = 0; i < N; i++) w[i] = m[i] * (1 - schutz[i]) + 1e-3 * m[i];
  // ohne Print weichzeichnen: sonst „blutet“ die Druckfarbe in den Stoff daneben (heller Schein)
  const feinW = weichzeichnen(L, w, W, H, r1);
  // Knitter: kantenerhaltendes Weichzeichnen (wie Haut-Retusche). Schwache Hell-Dunkel-Linien
  // (Knitter) werden glatt, starke Kanten (Print, Nähte) bleiben. Danach kommt die allerfeinste
  // Stoffstruktur (Korn, Rippen) wieder drauf, damit der Stoff nicht nach Plastik aussieht.
  const rk = Math.max(2.5, gr * 0.012);
  const mL = weichzeichnen(L, w, W, H, rk);
  const L2 = new Float32Array(N);
  for (let i = 0; i < N; i++) L2[i] = L[i] * L[i];
  const mL2 = weichzeichnen(L2, w, W, H, rk);
  const ga = new Float32Array(N), gb = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const v = Math.max(0, mL2[i] - mL[i] * mL[i]);
    ga[i] = v / (v + ST.knitterEps);
    gb[i] = mL[i] - ga[i] * mL[i];
  }
  const ma = weichzeichnen(ga, w, W, H, rk), mb = weichzeichnen(gb, w, W, H, rk);
  const korn = weichzeichnen(L, m, W, H, 1.1);
  const ohneKnitter = new Float32Array(N);
  for (let i = 0; i < N; i++) ohneKnitter[i] = ma[i] * L[i] + mb[i] + (L[i] - korn[i]) * 0.9 - (L[i] - korn[i]) * ma[i] * 0.9;

  const grobL = weichzeichnen(feinW, w, W, H, r2);
  const basisL = weichzeichnen(feinW, w, W, H, r3);
  let summe = 0, gew = 0;
  for (let i = 0; i < N; i++) { summe += basisL[i] * w[i]; gew += w[i]; }
  const mittel = summe / gew;

  // Studiolicht: Abstand zur Kante (weichgezeichnete Maske) und Höhe im Bild
  const randNah = weichzeichnen(m, null, W, H, gr * 0.035);
  let oben = H, unten = 0;
  for (let i = 0; i < N; i++) if (m[i] > 0.5) { const y = (i / W) | 0; if (y < oben) oben = y; if (y > unten) unten = y; }
  const hoehe = Math.max(1, unten - oben);

  const tiefe = ST.faltenTiefe;
  const neu = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    if (m[i] === 0) continue;
    const frei = 1 - schutz[i];
    const falten = feinW[i] - grobL[i], licht = grobL[i] - basisL[i], verlauf = basisL[i] - mittel;
    // Je tiefer der Hell-Dunkel-Sprung, desto eher Print: dann weniger glätten
    const kf = ST.faltenWeg * frei * Math.exp(-((falten / tiefe) ** 2));
    const kl = ST.lichtWeg * frei * Math.exp(-((licht / (tiefe * 1.5)) ** 2));
    let d = (ohneKnitter[i] - L[i]) * ST.knitterWeg * frei - (falten * kf + licht * kl + verlauf * ST.verlaufWeg);
    const y = ((i / W) | 0) - oben;
    d += ST.oberlicht * (0.5 - y / hoehe) * 2;
    d -= ST.randSchatten * (1 - glatt(0.5, 0.98, randNah[i]));
    neu[i] = d;
  }

  for (let i = 0; i < N; i++) {
    if (m[i] === 0) continue;
    const f = Math.exp(neu[i]);
    p[i * 4] = Math.min(255, p[i * 4] * f);
    p[i * 4 + 1] = Math.min(255, p[i * 4 + 1] * f);
    p[i * 4 + 2] = Math.min(255, p[i * 4 + 2] * f);
  }
  const neutral = weissUndGrau(p, m, N, schutz, !!(weiss && weiss.fr));
  leuchten(p, m, N, !neutral || !!neutral.farbig);
  return { weiss, neutral, schutzAnteil: +mittelWert(schutz, m).toFixed(2), gr: Math.round(gr) };
}

// Hintergrund als Farbkarte: Boden, Bett, Papier sind meist farblos (weiß/grau).
// Hat der Hintergrund einen Stich (gelbes Lampenlicht), wird er auch aus dem Teil herausgerechnet.
function weissabgleich(p, m, N, hinten) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < N; i++) {
    if (!hinten[i] || m[i] > 0) continue;
    const R = p[i * 4], G = p[i * 4 + 1], B = p[i * 4 + 2];
    const l = (R + G + B) / 3;
    if (l < 40 || l > 250) continue;            // zu dunkel oder ausgebrannt: nichts zu messen
    r += R; g += G; b += B; n++;
  }
  if (n < 2000) return null;
  r /= n; g /= n; b /= n;
  const grau = (r + g + b) / 3;
  const abw = Math.max(Math.abs(r / grau - 1), Math.abs(g / grau - 1), Math.abs(b / grau - 1));
  if (abw > 0.2) return { uebersprungen: 'bunter Hintergrund', r, g, b };  // z. B. Holzboden, buntes Laken
  const k = ST.weissStaerke;
  const fr = 1 + (grau / r - 1) * k, fg = 1 + (grau / g - 1) * k, fb = 1 + (grau / b - 1) * k;
  for (let i = 0; i < N; i++) {
    if (m[i] === 0) continue;
    p[i * 4] = Math.min(255, p[i * 4] * fr);
    p[i * 4 + 1] = Math.min(255, p[i * 4 + 1] * fg);
    p[i * 4 + 2] = Math.min(255, p[i * 4 + 2] * fb);
  }
  return { fr, fg, fb };
}

// Weiße und graue Teile unter Lampenlicht werden gelblich und wirken grau.
// Ist das Teil fast farblos (Stoff ohne Print), wird der Stich entfernt; helle Teile werden auf Weiß gehoben.
// Kräftig farbige oder beige Teile (deutlicher Farbton) bleiben, wie sie sind.
function weissUndGrau(p, m, N, schutz, schonAbgeglichen) {
  let r = 0, g = 0, b = 0, n = 0;
  const hell = [];
  for (let i = 0; i < N; i += 2) {
    if (m[i] < 0.95 || schutz[i] > 0.3) continue;
    r += p[i * 4]; g += p[i * 4 + 1]; b += p[i * 4 + 2]; n++;
    hell.push(0.299 * p[i * 4] + 0.587 * p[i * 4 + 1] + 0.114 * p[i * 4 + 2]);
  }
  if (n < 300) return null;
  r /= n; g /= n; b /= n;
  const s = r + g + b + 12;
  const stich = Math.hypot((r - g) / s, (r + g - 2 * b) / s);
  if (stich > 0.1) return { farbig: +stich.toFixed(3) };
  const grau = (r + g + b) / 3;
  const k = schonAbgeglichen ? 0 : 0.85;
  let fr = 1 + (grau / r - 1) * k, fg = 1 + (grau / g - 1) * k, fb = 1 + (grau / b - 1) * k;
  hell.sort((x, y) => x - y);
  const p50 = hell[hell.length >> 1];
  // hell und farblos = weißes Teil: auf Studio-Weiß heben
  const heben = p50 > 185 ? Math.min(1.22, 238 / p50) : 1;
  fr *= heben; fg *= heben; fb *= heben;
  for (let i = 0; i < N; i++) {
    if (m[i] === 0) continue;
    p[i * 4] = Math.min(255, p[i * 4] * fr);
    p[i * 4 + 1] = Math.min(255, p[i * 4 + 1] * fg);
    p[i * 4 + 2] = Math.min(255, p[i * 4 + 2] * fb);
  }
  return { stich: +stich.toFixed(3), heben: +heben.toFixed(2) };
}

// Shooting-Look: Farben kräftiger (blasse mehr als schon kräftige), leichte S-Kurve für Brillanz,
// tiefe Schatten etwas aufhellen (schwarze Jeans sollen nicht absaufen). Graue Teile bleiben farblos.
function leuchten(p, m, N, farbig) {
  for (let i = 0; i < N; i++) {
    if (m[i] === 0) continue;
    let r = p[i * 4] / 255, g = p[i * 4 + 1] / 255, b = p[i * 4 + 2] / 255;
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    if (farbig) {
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const sat = mx > 0 ? (mx - mn) / mx : 0;
      const k = 1 + 0.22 * (1 - sat);           // Vibrance: blasse Farben stärker
      r = y + (r - y) * k; g = y + (g - y) * k; b = y + (b - y) * k;
    }
    // Tonkurve auf die Helligkeit: sanftes S plus Schatten-Aufhellung
    const s = y * y * (3 - 2 * y);
    let y2 = y + (s - y) * 0.18;
    y2 += 0.035 * Math.pow(1 - y2, 4);
    const f = y > 0.004 ? y2 / y : 1;
    p[i * 4] = Math.max(0, Math.min(255, r * f * 255));
    p[i * 4 + 1] = Math.max(0, Math.min(255, g * f * 255));
    p[i * 4 + 2] = Math.max(0, Math.min(255, b * f * 255));
  }
}

// ---- Hilfen ----
export const glatt = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function median(werte, m) {
  const a = [];
  for (let i = 0; i < werte.length; i += 5) if (m[i] > 0.9) a.push(werte[i]);
  a.sort((x, y) => x - y);
  return a[a.length >> 1] || 1e-3;
}
function mittelWert(werte, m) {
  let s = 0, n = 0;
  for (let i = 0; i < werte.length; i++) if (m[i] > 0.5) { s += werte[i]; n++; }
  return n ? s / n : 0;
}

// Weichzeichnen nur innerhalb des Teils (gewichtet): Hintergrund färbt nicht ab.
export function weichzeichnen(v, w, W, H, r) {
  const N = W * H;
  if (!w) return kasten3(Float32Array.from(v), W, H, r);
  const vw = new Float32Array(N);
  for (let i = 0; i < N; i++) vw[i] = v[i] * w[i];
  const a = kasten3(vw, W, H, r), b = kasten3(Float32Array.from(w), W, H, r);
  for (let i = 0; i < N; i++) a[i] = b[i] > 1e-5 ? a[i] / b[i] : v[i];
  return a;
}

// 3× Kastenfilter ≈ Gaußscher Weichzeichner, in beide Richtungen
function kasten3(a, W, H, r) {
  r = Math.max(1, Math.round(r / 1.7));
  const t = new Float32Array(Math.max(W, H));
  for (let k = 0; k < 3; k++) {
    for (let y = 0; y < H; y++) zeile(a, y * W, 1, W, r, t);
    for (let x = 0; x < W; x++) zeile(a, x, W, H, r, t);
  }
  return a;
}
function zeile(a, start, schritt, n, r, t) {
  let s = 0;
  const d = 2 * r + 1;
  for (let i = -r; i <= r; i++) if (i >= 0 && i < n) s += a[start + i * schritt];
  for (let i = 0; i < n; i++) {
    t[i] = s / d;
    const raus = i - r, rein = i + r + 1;
    if (raus >= 0) s -= a[start + raus * schritt];
    if (rein < n) s += a[start + rein * schritt];
  }
  for (let i = 0; i < n; i++) a[start + i * schritt] = t[i];
}

// Für schon gespeicherte Teile (vor dem Produktfoto-Look gescannt): einmal nachträglich verschönern.
// Ohne Hintergrund gibt es keinen Weißabgleich am Untergrund, der Rest (Glätten, Licht, Weiß) klappt.
export async function teilVerschoenern(bildUrl) {
  const bild = new Image();
  bild.src = bildUrl;
  await bild.decode();
  const c = document.createElement('canvas');
  c.width = bild.naturalWidth; c.height = bild.naturalHeight;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bild, 0, 0);
  const d = ctx.getImageData(0, 0, c.width, c.height);
  produktfoto(d.data, c.width, c.height, null);
  ctx.putImageData(d, 0, 0);
  return c.toDataURL('image/png');
}

// ---- Form idealisieren ----
// Flach fotografierte Teile liegen nie perfekt: schief, Seiten gewellt, links breiter als rechts.
// Hier wird jede Bildzeile sanft verschoben/gestreckt, sodass
//   - die Mittelachse gerade ist,
//   - linke und rechte Seite (fast) gleich weit von der Mitte sind,
//   - die Seitenkanten von oben nach unten glatt verlaufen (keine Knitter-Dellen im Umriss).
// Prints werden nur mitbewegt, nie neu gemalt. Jede Zeile wird höchstens ±12 % gestreckt.
export function formIdealisieren(c, { symmetrie = 0.75 } = {}) {
  const W = c.width, H = c.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const quelle = ctx.getImageData(0, 0, W, H);
  const p = quelle.data;
  const L = new Float32Array(H).fill(NaN), R = new Float32Array(H).fill(NaN);
  let y0 = -1, y1 = -1;
  for (let y = 0; y < H; y++) {
    let l = -1, r = -1;
    for (let x = 0; x < W; x++) if (p[(y * W + x) * 4 + 3] > 128) { l = x; break; }
    if (l < 0) continue;
    for (let x = W - 1; x >= 0; x--) if (p[(y * W + x) * 4 + 3] > 128) { r = x; break; }
    L[y] = l; R[y] = r;
    if (y0 < 0) y0 = y;
    y1 = y;
  }
  const hoehe = y1 - y0;
  if (y0 < 0 || hoehe < 40) return null;

  // Gerade Mittelachse: Ausgleichsgerade durch die Zeilenmitten
  let sy = 0, sc = 0, syy = 0, syc = 0, n = 0;
  for (let y = y0; y <= y1; y++) if (!isNaN(L[y])) { const cm = (L[y] + R[y]) / 2; sy += y; sc += cm; syy += y * y; syc += y * cm; n++; }
  const steig = (n * syc - sy * sc) / (n * syy - sy * sy || 1);
  const achse = (y) => (sc - steig * sy) / n + steig * y;

  // Halbe Breiten je Seite, angeglichen und entlang der Höhe geglättet
  const ziel = new Float32Array(H).fill(NaN), hl = new Float32Array(H), hr = new Float32Array(H);
  for (let y = y0; y <= y1; y++) {
    if (isNaN(L[y])) continue;
    hl[y] = achse(y) - L[y]; hr[y] = R[y] - achse(y);
    ziel[y] = (hl[y] + hr[y]) / 2;
  }
  const fenster = Math.max(2, Math.round(hoehe * 0.025));
  const glatt = new Float32Array(H).fill(NaN);
  for (let y = y0; y <= y1; y++) {
    if (isNaN(ziel[y])) continue;
    let s = 0, k = 0;
    for (let d = -fenster; d <= fenster; d++) { const v = ziel[y + d]; if (v === v && y + d >= y0 && y + d <= y1) { s += v; k++; } }
    glatt[y] = s / k;
  }
  // Ganz oben/unten (Schulter, Saum) nicht glätten: dort ändert sich die Breite absichtlich schnell
  const neu = new Uint8ClampedArray(p.length);
  for (let y = 0; y < H; y++) {
    const zeile = y * W * 4;
    if (isNaN(L[y])) { neu.set(p.subarray(zeile, zeile + W * 4), zeile); continue; }
    const rand = Math.min(y - y0, y1 - y) / (hoehe * 0.04);
    const g = Math.min(1, rand);
    const a = achse(y);
    const zielL = (glatt[y] * symmetrie + hl[y] * (1 - symmetrie)) * g + hl[y] * (1 - g);
    const zielR = (glatt[y] * symmetrie + hr[y] * (1 - symmetrie)) * g + hr[y] * (1 - g);
    const sL = Math.max(0.88, Math.min(1.12, zielL / (hl[y] || 1)));
    const sR = Math.max(0.88, Math.min(1.12, zielR / (hr[y] || 1)));
    for (let x = 0; x < W; x++) {
      // rückwärts: woher kommt der Pixel an Stelle x? (Achse bleibt, nur die Seiten werden angeglichen)
      const d = x - a;
      const xs = a + (d < 0 ? d / sL : d / sR);
      const x0 = Math.floor(xs), t = xs - x0;
      const o = zeile + x * 4;
      if (x0 < 0 || x0 + 1 >= W) { neu[o + 3] = 0; continue; }
      const i0 = zeile + x0 * 4, i1 = i0 + 4;
      // mit Deckkraft gewichtet mischen, sonst färbt der (unsichtbare) Untergrund die Kante
      const a0 = p[i0 + 3] * (1 - t), a1 = p[i1 + 3] * t, as = a0 + a1;
      neu[o + 3] = as;
      if (as > 0) for (let k = 0; k < 3; k++) neu[o + k] = (p[i0 + k] * a0 + p[i1 + k] * a1) / as;
    }
  }
  quelle.data.set(neu);
  ctx.putImageData(quelle, 0, 0);
  return { steig: +steig.toFixed(3) };
}
