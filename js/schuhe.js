// Schuhe an der Figur (Regel F1, 19.12.)
// Die Anprobe-KI kann keine Schuhe (Test: aus Sneakern wurden Shorts). Darum werden sie hier aufgesetzt, aber nicht
// als ganzes Foto, sondern so, dass sie getragen wirken:
//   1. Das Paar-Foto wird an der Lücke zwischen den Schuhen in zwei einzelne Schuhe geteilt.
//   2. Jeder Schuh kommt auf seinen Fuß: Breite des Fußteils = Fußbreite der Figur × FUSS_ZU_SCHUH,
//      daraus der Maßstab (so werden Sneaker klein und Stiefel lang, je nach Foto).
//   3. Schaft (alles über dem Fußteil) folgt Zeile für Zeile dem Bein: Mitte = Beinmitte, Breite liegt zwischen
//      SCHAFT_MIN und SCHAFT_MAX × Beinbreite (eng anliegend, Slouch-Stiefel bleiben etwas weiter).
//   4. Weicher Schatten unter jeder Sohle.
// Ergebnis: eine Ebene über die ganze Bühne, einmal je Figur und Schuh berechnet.
import { avatarDaten, platzhalterMasken, AW, AH } from './avatar.js';
import { app } from './zustand.js';

const FUSS_ZU_SCHUH = 1.12;   // Schuh von vorn etwas breiter als der nackte Fuß
const FUSS_ANTEIL = 0.22;     // unterster Teil des Schuhs, der als Fuß gilt (darüber: Schaft)
const SCHAFT_MIN = 1.06, SCHAFT_MAX = 1.3;
const SOHLE = 0.004;          // Sohle sitzt so viel (Anteil der Bühnenhöhe) unter der Fußsohle der Figur

const cache = new Map();
const bildLaden = (src) => new Promise((ok, f) => { const b = new Image(); b.onload = () => ok(b); b.onerror = f; b.src = src; });
const leinwand = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

export function schuheAnzeige(teil) {
  const av = avatarDaten();
  if (!av || !teil) return null;
  const k = av.id + '|' + teil.id + '|' + teil.bild.length;
  if (cache.has(k)) return cache.get(k);
  cache.set(k, null);
  berechnen(teil, av).then((e) => { cache.set(k, e); app.neuZeichnen?.(); }).catch((f) => console.warn('Schuhe nicht aufgesetzt', f));
  return null;
}

// Beine der Figur: je Seite pro Bühnenzeile Mitte und Breite (in Bühnenpixeln), dazu Sohle und Fuß
async function beineMessen(av) {
  const p = await platzhalterMasken(av);
  if (!p) throw new Error('Figur nicht erkannt');
  const { masken, breite: mb, hoehe: mh } = p;
  const sx = AW / mb, sy = AH / mh;
  const seiten = [['Left-leg', 'Left-shoe'], ['Right-leg', 'Right-shoe']].map((namen) => {
    const m = new Uint8Array(mb * mh);
    for (const n of namen) { const q = masken[n]; if (q) for (let i = 0; i < m.length; i++) if (q[i]) m[i] = 1; }
    const zeilen = new Array(mh).fill(null);
    let sohle = -1, summe = 0, anz = 0;
    for (let y = 0; y < mh; y++) {
      let l = -1, r = -1;
      for (let x = 0; x < mb; x++) if (m[y * mb + x]) { if (l < 0) l = x; r = x; summe += x; anz++; }
      if (l >= 0) { zeilen[y] = [l, r]; sohle = y; }
    }
    return { zeilen, sohle, mitteX: anz ? summe / anz : 0 };
  }).filter((s) => s.sohle >= 0).sort((a, z) => a.mitteX - z.mitteX);   // Bildseite links zuerst
  if (seiten.length < 2) throw new Error('Beine nicht gefunden');
  return seiten.map((s) => {
    // Fuß: unterste 3 % der Bühne
    const von = s.sohle - Math.round(mh * 0.03);
    let fl = mb, fr = -1;
    for (let y = von; y <= s.sohle; y++) if (s.zeilen[y]) { fl = Math.min(fl, s.zeilen[y][0]); fr = Math.max(fr, s.zeilen[y][1]); }
    const bein = (Y) => { const z = s.zeilen[Math.min(mh - 1, Math.max(0, Math.floor(Y / sy)))]; return z ? { mitte: ((z[0] + z[1] + 1) / 2) * sx, breite: (z[1] - z[0] + 1) * sx } : null; };
    return { sohle: (s.sohle + 1) * sy, fussMitte: ((fl + fr + 1) / 2) * sx, fussBreite: (fr - fl + 1) * sx, bein };
  });
}

// Paar-Foto → zwei einzelne Schuhe (je Spalten-/Zeilengrenzen im Foto)
function teilen(bild) {
  const W = bild.naturalWidth, H = bild.naturalHeight;
  const c = leinwand(W, H), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bild, 0, 0);
  const d = g.getImageData(0, 0, W, H).data;
  const a = (x, y) => d[(y * W + x) * 4 + 3] > 100;
  const spalte = new Array(W).fill(0);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (a(x, y)) spalte[x]++;
  let x0 = spalte.findIndex((v) => v > 0), x1 = W - 1 - [...spalte].reverse().findIndex((v) => v > 0);
  // Trennspalte: die leerste im mittleren Bereich
  let trenn = Math.round((x0 + x1) / 2), min = Infinity;
  for (let x = Math.round(x0 + (x1 - x0) * 0.3); x <= x0 + (x1 - x0) * 0.7; x++) if (spalte[x] < min) { min = spalte[x]; trenn = x; }
  const stueck = (l, r) => {
    let t = H, b = -1;
    for (let y = 0; y < H; y++) for (let x = l; x <= r; x++) if (a(x, y)) { t = Math.min(t, y); b = Math.max(b, y); break; }
    // je Zeile die linke und rechte Kante (für die Breite pro Zeile)
    const kanten = [];
    for (let y = t; y <= b; y++) {
      let kl = -1, kr = -1;
      for (let x = l; x <= r; x++) if (a(x, y)) { if (kl < 0) kl = x; kr = x; }
      kanten.push(kl < 0 ? null : [kl, kr]);
    }
    return { oben: t, unten: b, kanten };
  };
  return { quelle: c, stuecke: [stueck(x0, trenn), stueck(trenn + 1, x1)] };
}

async function berechnen(teil, av) {
  const [beine, bild] = await Promise.all([beineMessen(av), bildLaden(teil.bild)]);
  const { quelle, stuecke } = teilen(bild);
  const out = leinwand(AW, AH), g = out.getContext('2d');
  g.imageSmoothingQuality = 'high';
  stuecke.forEach((st, seite) => {
    const b = beine[seite], H = st.unten - st.oben + 1;
    // Breite des Fußteils im Foto
    let fussFoto = 0;
    for (let i = Math.floor(H * (1 - FUSS_ANTEIL)); i < H; i++) { const k = st.kanten[i]; if (k) fussFoto = Math.max(fussFoto, k[1] - k[0] + 1); }
    if (!fussFoto) return;
    const s = (b.fussBreite * FUSS_ZU_SCHUH) / fussFoto;
    const hoehe = H * s, unten = b.sohle + SOHLE * AH, oben = unten - hoehe;
    // Schatten
    const sg = g.createRadialGradient(b.fussMitte, unten, 0, b.fussMitte, unten, b.fussBreite * 0.9);
    sg.addColorStop(0, 'rgba(0,0,0,0.28)'); sg.addColorStop(1, 'rgba(0,0,0,0)');
    g.save(); g.translate(0, unten); g.scale(1, 0.18); g.translate(0, -unten);
    g.fillStyle = sg; g.fillRect(b.fussMitte - b.fussBreite, unten - b.fussBreite, b.fussBreite * 2, b.fussBreite * 2);
    g.restore();
    // Zeilen: Ziel-Mitte und -Breite, dann geglättet
    const reihen = [];
    for (let Y = Math.floor(oben); Y <= Math.ceil(unten); Y++) {
      const i = Math.min(H - 1, Math.max(0, Math.round((Y - oben) / s)));
      const k = st.kanten[i];
      if (!k) { reihen.push(null); continue; }
      const breiteFoto = (k[1] - k[0] + 1) * s;
      const anteil = i / H;   // 0 oben … 1 Sohle
      // Fußteil: Foto-Breite um die Fußmitte. Schaft: am Bein. Dazwischen weich überblenden.
      const t = Math.min(1, Math.max(0, (anteil - (1 - FUSS_ANTEIL - 0.15)) / 0.15));
      const bein = b.bein(Y);
      let mitte = b.fussMitte, breite = breiteFoto;
      if (bein) {
        const schaftB = Math.min(bein.breite * SCHAFT_MAX, Math.max(bein.breite * SCHAFT_MIN, breiteFoto));
        mitte = bein.mitte + (b.fussMitte - bein.mitte) * t;
        breite = schaftB + (breiteFoto - schaftB) * t;
      }
      // Fußteil deckt den nackten Fuß immer ganz (sonst schaut neben schmalen Stiefelspitzen Haut heraus)
      if (anteil > 1 - FUSS_ANTEIL && Y > b.sohle - 0.03 * AH) { breite = Math.max(breite, b.fussBreite * 1.04); mitte = b.fussMitte; }
      // Lage innerhalb der Foto-Zeile: relative Mitte der Zeile zur Mitte des ganzen Schuhs bleibt erhalten
      reihen.push({ Y, i, k, mitte, breite });
    }
    const glatt = (feld) => reihen.map((r, n) => {
      if (!r) return null;
      let su = 0, an = 0;
      for (let j = Math.max(0, n - 3); j <= Math.min(reihen.length - 1, n + 3); j++) if (reihen[j]) { su += reihen[j][feld]; an++; }
      return su / an;
    });
    const mG = glatt('mitte'), bG = glatt('breite');
    reihen.forEach((r, n) => {
      if (!r) return;
      g.drawImage(quelle, r.k[0], st.oben + r.i, r.k[1] - r.k[0] + 1, 1, mG[n] - bG[n] / 2, r.Y, bG[n], 1.6);
    });
  });
  return { url: out.toDataURL('image/png'), x: 0, y: 0, b: 100, h: 100 };
}
