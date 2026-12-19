// Hautfüllung zwischen Oberteil und Unterteil (Regel S8 v3, 19.12.)
// Fester Schritt für JEDES hochgeladene Foto, ohne Zutun:
//   A. Figur vermessen (einmal je Foto, gespeichert): Körperbreite je Zeile an Taille und Hüfte (aus den erkannten
//      Bereichen der Kleidung, die die Person auf dem Foto trägt = Platzhalter) und der Hautton der beleuchteten
//      Oberschenkel. Dazu die Oberkante der Platzhalter-Unterteile (Bezug für die Bundhöhe, Regel S7).
//   B. Bauch je Kombination aus Oberteil und tiefer sitzendem Unterteil (beim Anzeigen, im Speicher gemerkt):
//      - oben: die echte Haut, die die KI bei der Oberteil-Anprobe unter dem Saum gemalt hat (mit Nabel, Schatten)
//      - darunter: je Spalte mit ihrem eigenen Ton weiter, weich übergehend in den Oberschenkel-Ton, quer gewölbt
//        nach der Körperform der Zeile (Mitte hell, Seiten dunkler), mit feinem Korn
//      - Form: genau die Körperbreite jeder Zeile (Taille schmaler als Hüfte), weiche Seitenkanten
//      - unten: endet je Spalte an der echten Oberkante des Unterteils. Die Haut liegt nie über oder neben dem
//        Unterteil (v2 war ein Rechteck und stand seitlich über den Rock hinaus).
import { avatarDaten, platzhalterMasken, AW, AH } from './avatar.js';
import { metaSchreiben } from './speicher.js';
import { app } from './zustand.js';

const bildLaden = (src) => new Promise((ok, f) => { const b = new Image(); b.onload = () => ok(b); b.onerror = f; b.src = src; });
const leinwand = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const istHaut = (r, g, b) => r >= 70 && r <= 250 && r > g && g > b && r - b >= 20;

// ---------- A. Figur vermessen ----------
const vermessen = new Map();
export function figurVermessen(av = avatarDaten()) {
  if (!av) return Promise.resolve(null);
  if (av.koerper) return Promise.resolve(av.koerper);
  if (!vermessen.has(av.id)) vermessen.set(av.id, (async () => {
    const p = await platzhalterMasken(av);
    if (!p) return null;
    const { masken, breite: mb, hoehe: mh } = p;
    const vereint = (namen) => { const m = new Uint8Array(mb * mh); for (const n of namen) { const q = masken[n]; if (q) for (let i = 0; i < m.length; i++) if (q[i]) m[i] = 1; } return m; };
    const rumpf = vereint(['Upper-clothes', 'Dress', 'Pants', 'Skirt', 'Belt']);
    const unten = vereint(['Pants', 'Skirt']);
    const beine = vereint(['Left-leg', 'Right-leg']);
    const spanne = (m, y) => { let l = -1, r = -1; for (let x = 0; x < mb; x++) if (m[y * mb + x]) { if (l < 0) l = x; r = x; } return [l, r]; };
    let untenOben = -1, untenUnten = -1;
    for (let y = 0; y < mh; y++) if (spanne(unten, y)[0] >= 0) { if (untenOben < 0) untenOben = y; untenUnten = y; }
    // Körperbreite je Zeile (in % der Bühnenbreite), von der Brust bis unter die Hüfte
    const zeilen = [];
    for (let y = 0; y < mh; y++) { const [l, r] = spanne(rumpf, y); zeilen.push(l < 0 ? null : [+(l / mb * 100).toFixed(2), +((r + 1) / mb * 100).toFixed(2)]); }
    // Hautton: hellste 40 % der Beinpixel knapp unter den Platzhalter-Unterteilen
    const bild = await bildLaden(av.url);
    const c = leinwand(mb, mh), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(bild, 0, 0, mb, mh);
    const d = g.getImageData(0, 0, mb, mh).data, proben = [];
    const y0 = untenUnten >= 0 ? untenUnten + Math.round(mh * 0.02) : Math.round(mh * 0.55);
    for (let y = y0; y < Math.min(mh, y0 + Math.round(mh * 0.05)); y++) for (let x = 0; x < mb; x++) {
      const i = y * mb + x, j = i * 4;
      if (beine[i] && istHaut(d[j], d[j + 1], d[j + 2])) proben.push([d[j], d[j + 1], d[j + 2]]);
    }
    proben.sort((a, z) => (z[0] + z[1] + z[2]) - (a[0] + a[1] + a[2]));
    const hell = proben.slice(0, Math.max(1, Math.round(proben.length * 0.4)));
    const haut = hell.length ? [0, 1, 2].map((k) => Math.round(hell.reduce((q, v) => q + v[k], 0) / hell.length)) : [190, 150, 120];
    const k = { mh, zeilen, haut };
    av.koerper = k;
    if (av.shortsOben == null && untenOben >= 0) av.shortsOben = (untenOben / mh) * 100;
    if (avatarDaten()?.id === av.id) await metaSchreiben('avatar', av);
    return k;
  })().catch((f) => { console.warn('Figur nicht vermessen', f); vermessen.delete(av.id); return null; }));
  return vermessen.get(av.id);
}

// ---------- B. Bauch je Kombination ----------
const cache = new Map();
const schluessel = (u) => u.length + ':' + u.slice(-48);

// oben: Ebene des Oberteils (mit fuellung, saum). hose: angezeigte Ebene des Unterteils (nach Regel S7)
export function bauchEbene(oben, hose) {
  const av = avatarDaten();
  if (!av || !oben?.fuellung || !hose) return null;
  const k = av.id + '|' + schluessel(oben.fuellung.url) + '|' + schluessel(hose.url) + '|' + hose.y.toFixed(2);
  if (cache.has(k)) return cache.get(k);
  cache.set(k, null);
  berechnen(av, oben, hose).then((e) => { cache.set(k, e); if (e) app.neuZeichnen?.(); }).catch((f) => console.warn('Bauch fehlt', f));
  return null;
}

async function berechnen(av, oben, hose) {
  const koerper = await figurVermessen(av);
  if (!koerper) return null;
  const f = oben.fuellung, saum = oben.saum ?? oben.y + oben.h;
  const [fb, hb] = await Promise.all([bildLaden(f.url), bildLaden(hose.url)]);
  const zeile = (p) => Math.max(0, Math.min(AH - 1, Math.round(p / 100 * AH)));
  const yA = zeile(saum - 1.5);
  // Oberkante des Unterteils je Spalte (aus der angezeigten Ebene)
  const hc = leinwand(AW, AH), hg = hc.getContext('2d', { willReadFrequently: true });
  hg.drawImage(hb, hose.x / 100 * AW, hose.y / 100 * AH, hose.b / 100 * AW, hose.h / 100 * AH);
  const hy0 = zeile(hose.y), hy1 = zeile(hose.y + 12);
  const hd = hg.getImageData(0, hy0, AW, hy1 - hy0 + 1).data;
  const kante = new Array(AW).fill(-1);
  for (let x = 0; x < AW; x++) for (let y = 0; y <= hy1 - hy0; y++) if (hd[(y * AW + x) * 4 + 3] > 160) { kante[x] = hy0 + y; break; }
  // Ende je Spalte: 2 px unter der Oberkante des Unterteils; ohne Unterteil in der Spalte: am Bund
  const bundZ = zeile(hose.y);
  const ende = kante.map((y) => (y >= 0 ? y + 2 : bundZ));
  const yE = Math.max(...ende.filter((v, x) => v > 0));
  if (yE <= yA) return null;
  // Körperform je Bühnenzeile
  const form = (Y) => { const z = koerper.zeilen[Math.min(koerper.mh - 1, Math.floor(Y / AH * koerper.mh))]; return z ? [z[0] / 100 * AW + 1, z[1] / 100 * AW - 1] : null; };
  // echte Haut aus der Oberteil-Anprobe
  const fc = leinwand(AW, AH), fg = fc.getContext('2d', { willReadFrequently: true });
  fg.drawImage(fb, f.x / 100 * AW, f.y / 100 * AH, f.b / 100 * AW, f.h / 100 * AH);
  const fd = fg.getImageData(0, 0, AW, AH).data;
  const out = leinwand(AW, AH), og = out.getContext('2d'), od = og.createImageData(AW, AH), d = od.data;
  const yB = zeile(Math.min(hose.y, (av.shortsOben ?? hose.y) + 0.8));   // darunter malt die KI nie Haut
  // je Spalte: tiefste echte Hautzeile und ihr kräftigster Ton
  const tief = new Array(AW).fill(null), ton = new Array(AW).fill(null);
  for (let x = 0; x < AW; x++) {
    let y = -1;
    for (let yy = Math.min(yB, ende[x]); yy >= yA; yy--) { const j = (yy * AW + x) * 4; if (fd[j + 3] > 200 && istHaut(fd[j], fd[j + 1], fd[j + 2])) { y = yy; break; } }
    if (y < 0) continue;
    let best = -1, bj = -1;
    for (let yy = yA; yy <= y; yy++) { const j = (yy * AW + x) * 4; if (fd[j + 3] > 200 && istHaut(fd[j], fd[j + 1], fd[j + 2]) && fd[j] - fd[j + 2] > best) { best = fd[j] - fd[j + 2]; bj = j; } }
    tief[x] = Math.max(yA, y - 2); ton[x] = [fd[bj], fd[bj + 1], fd[bj + 2]];
  }
  // quer glätten; Spalten ohne echte Haut übernehmen den Nachbarn bzw. starten direkt am Saum
  const glatt = (arr, w) => arr.map((_, x) => { let s = null, n = 0; for (let q = Math.max(0, x - w); q <= Math.min(AW - 1, x + w); q++) { const v = arr[q]; if (v == null) continue; s = s ? (Array.isArray(v) ? s.map((a, i) => a + v[i]) : s + v) : (Array.isArray(v) ? [...v] : v); n++; } return n ? (Array.isArray(s) ? s.map((a) => a / n) : s / n) : null; });
  // Spalten ohne echte Haut: vom nächsten Nachbarn übernehmen (sonst entsteht am Rand der echten Haut eine Stufe)
  const auffuellen = (arr) => { const da = arr.map((v, x) => (v == null ? -1 : x)).filter((x) => x >= 0); if (!da.length) return arr; return arr.map((v, x) => { if (v != null) return v; let best = da[0]; for (const q of da) if (Math.abs(q - x) < Math.abs(best - x)) best = q; return arr[best]; }); };
  const tonG = glatt(auffuellen(ton), 18), tiefG = glatt(auffuellen(tief), 18);
  const licht = koerper.haut;
  const glaetten = (t) => t * t * (3 - 2 * t);
  for (let Y = yA; Y <= yE; Y++) {
    const fm = form(Y);
    if (!fm) continue;
    const [l, r] = fm, mitte = (l + r) / 2, halb = (r - l) / 2;
    for (let x = Math.max(0, Math.floor(l)); x <= Math.min(AW - 1, Math.ceil(r)); x++) {
      if (Y > ende[x]) continue;
      const j = (Y * AW + x) * 4;
      const y0 = tiefG[x] != null ? Math.round(tiefG[x]) : yA;
      // Rand weich (4 px), Wölbung quer zur Körperform
      const rand = Math.min(1, Math.min(x - l, r - x) / 4);
      if (rand <= 0) continue;
      const wolb = 0.8 + 0.2 * Math.cos(Math.min(1, Math.abs(x - mitte) / halb) * Math.PI / 2);
      if (Y <= y0 && fd[j + 3] > 200) {
        // echte Haut der Anprobe
        d[j] = fd[j]; d[j + 1] = fd[j + 1]; d[j + 2] = fd[j + 2]; d[j + 3] = 255 * rand;
        continue;
      }
      const o = tonG[x] ?? licht.map((v) => v * wolb), u = licht.map((v) => v * wolb);
      const t = glaetten(Math.min(1, (Y - y0) / (AH * 0.018)));   // nach ~2 % der Höhe ganz im Licht-Ton
      const tiefe = (Y - y0) / Math.max(1, yE - y0), schatten = 1 - 0.06 * tiefe;
      const korn = (Math.random() - 0.5) * 3;
      for (let c = 0; c < 3; c++) d[j + c] = (o[c] + (u[c] - o[c]) * t) * schatten + korn;
      d[j + 3] = 255 * rand;
    }
  }
  og.putImageData(od, 0, 0);
  // leicht weichzeichnen (Korn bleibt, Kanten werden ruhig)
  const w = leinwand(AW, AH), wg = w.getContext('2d');
  wg.filter = 'blur(0.6px)'; wg.drawImage(out, 0, 0);
  return { url: w.toDataURL('image/png') };
}
