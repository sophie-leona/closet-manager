// Zieht ein freigestelltes Kleidungsstück der Puppe an, so dass es getragen wirkt und nicht aufgeklebt:
//  1. Verformen: Rumpf, Hosenbeine und Ärmel einzeln auf das Skelett der Puppe (js/puppe-rig.js) ziehen
//  2. Rundung: zur Mitte breiter, zu den Seiten gestaucht – wie Stoff um einen runden Körper
//  3. Gebogene Kanten: Saum, Bund und Hosenenden leicht gebogen (man sieht den Körper etwas von oben)
//  4. Schattierung: Seiten dunkler, Mitte heller, weich abgedunkelte Ränder
//  5. Ebenen: Rumpf liegt unter Kopf/Hals und den Armen der Puppe, Ärmel darüber
// Ergebnis: durchsichtige Bilder in Puppengröße, die nur noch übereinander gelegt werden.
import { RIG } from './puppe-rig.js';
import { ladeBild } from './bild.js';

const A = 3;                                   // Pixel pro Puppen-Einheit
const BW = RIG.breite * A, BH = RIG.hoehe * A;

// Ebenen von hinten nach vorn (Puppe = 0, Kopf/Hals und Arme der Puppe liegen dazwischen)
export const EBENE = { puppe: 0, schuhe: 1, hose: 2, rumpf: 3, kopf: 4, arme: 5, aermel: 6 };

export const STANDARD_ANPASSUNG = { breite: 1, laenge: 1, hoehe: 0 };

const ART = { oberteile: 'oben', jacken: 'oben', kleider: 'kleid', hosen: 'hose', schuhe: 'schuhe' };
export const kannAnziehen = (kategorie) => !!ART[kategorie];

// ---------------- Puppe ----------------

const rigZeile = (y) => RIG.zeilen[Math.max(0, Math.min(500, Math.round(y / 2) * 2))] || { k: [], a: [] };
function koerper(y) {
  const k = rigZeile(y).k;
  return k.length ? [k[0][0], k[k.length - 1][1]] : null;
}
// Oberkante der Schultern bei x (erste Zeile unter dem Hals, in der die Puppe bei x ist)
const schulterOben = (() => {
  const t = new Float32Array(201).fill(NaN);
  for (let x = 0; x <= 200; x++) {
    for (let y = 84; y < 200; y += 2) {
      const z = rigZeile(y);
      if ([...z.k, ...z.a].some(([l, r]) => x >= l && x <= r)) { t[x] = y; break; }
    }
  }
  return (x) => t[Math.max(0, Math.min(200, Math.round(x)))];
})();
const ARM_RICHTUNG = (() => {
  const [sx, sy] = RIG.arm.schulter, [hx, hy] = RIG.arm.handgelenk;
  const l = Math.hypot(hx - sx, hy - sy);
  return { x: (hx - sx) / l, y: (hy - sy) / l, laenge: l };
})();

// ---------------- Quelle (freigestelltes Bild) ----------------

export async function quelleLaden(url) {
  const bild = await ladeBild(url);
  const W = bild.naturalWidth, H = bild.naturalHeight;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bild, 0, 0);
  const p = ctx.getImageData(0, 0, W, H).data;
  const a = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) a[i] = p[i * 4 + 3];
  const cache = new Map();
  // zusammenhängende Stücke einer Zeile [links, rechts) – kleine Lücken werden überbrückt
  function laeufe(y) {
    y = Math.max(0, Math.min(H - 1, Math.round(y)));
    if (cache.has(y)) return cache.get(y);
    const out = [];
    let x = 0;
    while (x < W) {
      if (a[y * W + x] > 110) {
        const s = x;
        while (x < W && a[y * W + x] > 110) x++;
        const letzte = out[out.length - 1];
        if (letzte && s - letzte[1] <= 3) letzte[1] = x; else out.push([s, x]);
      }
      x++;
    }
    const gefiltert = out.filter(([l, r]) => r - l >= 3);
    cache.set(y, gefiltert);
    return gefiltert;
  }
  let oben = 0, unten = H - 1;
  while (oben < H - 1 && !laeufe(oben).length) oben++;
  while (unten > oben && !laeufe(unten).length) unten--;
  return { c, W, H, a, laeufe, oben, unten };
}

const median = (l) => { const s = [...l].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const klemme = (v, a, b) => Math.max(a, Math.min(b, v));
const glatt = (t) => t * t * (3 - 2 * t);

// ---------------- Zeichen-Werkzeuge ----------------

function leinwand() {
  const c = document.createElement('canvas');
  c.width = BW; c.height = BH;
  return c;
}

// Rundung: u ∈ [-1, 1] quer über das Stück → gestauchte Seiten, breitere Mitte
const RUND = 0.9;
const rund = (u) => Math.sin(u * RUND) / Math.sin(RUND);

// Zeichnet eine Quellzeile (Stück [sl, sr)) auf eine Zielzeile ([tl, tr) in Pixeln) mit Rundung und Biegung.
// spanne = [ql, qr) in der Quelle, [zl, zr) im Ziel: Bezug für die Rundung (kann breiter sein als das Stück)
function zeile(ctx, q, ys, sl, sr, spanne, ziel, py, dy, zylinder = true) {
  const [ql, qr] = spanne, [zl, zr] = ziel;
  const qm = (ql + qr) / 2, qh = (qr - ql) / 2 || 1, zm = (zl + zr) / 2, zh = (zr - zl) / 2;
  const nach = (x) => {
    const u = klemme((x - qm) / qh, -1, 1);
    return { x: zm + zh * (zylinder ? rund(u) : u), u };
  };
  const schritte = Math.max(2, Math.min(14, Math.ceil((sr - sl) / 6)));
  for (let k = 0; k < schritte; k++) {
    const x0 = sl + ((sr - sl) * k) / schritte, x1 = sl + ((sr - sl) * (k + 1)) / schritte;
    const a = nach(x0), b = nach(x1);
    const versatz = dy((a.u + b.u) / 2);
    ctx.drawImage(q.c, x0, ys, x1 - x0, 1, a.x, py + versatz, b.x - a.x + 0.6, 1.8);
  }
}

function zeileMit(ctx, q, ys, sl, sr, nach, py, dy) {
  const schritte = Math.max(2, Math.min(14, Math.ceil((sr - sl) / 6)));
  for (let k = 0; k < schritte; k++) {
    const x0 = sl + ((sr - sl) * k) / schritte, x1 = sl + ((sr - sl) * (k + 1)) / schritte;
    const a = nach(x0), b = nach(x1);
    ctx.drawImage(q.c, x0, ys, x1 - x0, 1, a.x, py + dy((a.u + b.u) / 2), b.x - a.x + 0.6, 1.8);
  }
}

// Dreieck mit Bildinhalt verformt zeichnen (für die Ärmel)
function dreieck(ctx, bild, s0, s1, s2, d0, d1, d2) {
  const mx = (d0.x + d1.x + d2.x) / 3, my = (d0.y + d1.y + d2.y) / 3;
  const weiter = (d) => { const dx = d.x - mx, dy = d.y - my, l = Math.hypot(dx, dy) || 1; return { x: d.x + (dx / l) * 0.8, y: d.y + (dy / l) * 0.8 }; };
  const e0 = weiter(d0), e1 = weiter(d1), e2 = weiter(d2);
  const den = (s1.x - s0.x) * (s2.y - s0.y) - (s2.x - s0.x) * (s1.y - s0.y);
  if (Math.abs(den) < 1e-6) return;
  const a = ((d1.x - d0.x) * (s2.y - s0.y) - (d2.x - d0.x) * (s1.y - s0.y)) / den;
  const b = ((d1.y - d0.y) * (s2.y - s0.y) - (d2.y - d0.y) * (s1.y - s0.y)) / den;
  const c = ((d2.x - d0.x) * (s1.x - s0.x) - (d1.x - d0.x) * (s2.x - s0.x)) / den;
  const d = ((d2.y - d0.y) * (s1.x - s0.x) - (d1.y - d0.y) * (s2.x - s0.x)) / den;
  ctx.save();
  ctx.beginPath(); ctx.moveTo(e0.x, e0.y); ctx.lineTo(e1.x, e1.y); ctx.lineTo(e2.x, e2.y); ctx.closePath(); ctx.clip();
  ctx.setTransform(a, b, c, d, d0.x - a * s0.x - c * s0.y, d0.y - b * s0.x - d * s0.y);
  ctx.drawImage(bild, 0, 0);
  ctx.restore();
}

// Schattierung: quer zur Rundung (u von -1 bis 1) Seiten dunkler, Mitte leicht heller;
// dazu weich abgedunkelte Ränder (wie bei der Puppe). uVon(x, y) liefert u oder null.
function schattieren(c, uVon, staerke = 1) {
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const bild = ctx.getImageData(0, 0, BW, BH);
  const p = bild.data;
  const a = new Uint8Array(BW * BH);
  for (let i = 0; i < BW * BH; i++) a[i] = p[i * 4 + 3];
  const rand = boxWeich(boxWeich(a, 9), 9);
  for (let y = 0; y < BH; y++) {
    for (let x = 0; x < BW; x++) {
      const i = y * BW + x;
      if (!a[i]) continue;
      const u = uVon(x, y);
      let f = 1;
      // Shooting-Licht: weich und frontal, die Seiten laufen nur sanft ins Dunkle
      if (u !== null) f = 1.05 - 0.2 * Math.pow(Math.min(1, Math.abs(u)), 2.4);
      f *= 1 - 0.16 * (1 - rand[i] / 255);
      f = 1 + (f - 1) * staerke;
      const heben = f > 1 ? (f - 1) * 70 : 0;   // dunkle Stoffe in der Mitte etwas aufhellen
      p[i * 4] = Math.min(255, p[i * 4] * f + heben);
      p[i * 4 + 1] = Math.min(255, p[i * 4 + 1] * f + heben);
      p[i * 4 + 2] = Math.min(255, p[i * 4 + 2] * f + heben);
    }
  }
  ctx.putImageData(bild, 0, 0);
}

function boxWeich(a, r) {
  const zw = new Uint8Array(BW * BH), aus = new Uint8Array(BW * BH);
  const n = 2 * r + 1;
  for (let y = 0; y < BH; y++) {
    let s = 0;
    for (let x = -r; x < BW; x++) {
      if (x + r < BW) s += a[y * BW + x + r];
      if (x - r - 1 >= 0) s -= a[y * BW + x - r - 1];
      if (x >= 0) zw[y * BW + x] = s / n;
    }
  }
  for (let x = 0; x < BW; x++) {
    let s = 0;
    for (let y = -r; y < BH; y++) {
      if (y + r < BH) s += zw[(y + r) * BW + x];
      if (y - r - 1 >= 0) s -= zw[(y - r - 1) * BW + x];
      if (y >= 0) aus[y * BW + x] = s / n;
    }
  }
  return aus;
}

// Legt die Oberkante des Rumpfs auf die Schulterlinie der Puppe: jede Spalte wird oben angehoben,
// nach unten läuft das weich aus. So liegt der Stoff auf der Schulter auf, statt eine Lücke zu lassen.
function schulterAnheben(c) {
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const bild = ctx.getImageData(0, 0, BW, BH);
  const p = bild.data;
  const oben = new Float32Array(BW).fill(NaN), hub = new Float32Array(BW);
  const grenze = 150 * A;
  for (let x = 0; x < BW; x++) {
    for (let y = 0; y < grenze; y++) if (p[(y * BW + x) * 4 + 3] > 128) { oben[x] = y; break; }
    const xu = x / A;
    if (Number.isNaN(oben[x]) || Math.abs(xu - RIG.mitteX) < 14) continue;
    const ziel = ((schulterOben(xu) || 999) - 0.8) * A;
    hub[x] = klemme(oben[x] - ziel, 0, 16 * A);
  }
  // glätten, damit keine Treppen entstehen
  const r = 6 * A, weich_ = new Float32Array(BW);
  for (let x = 0; x < BW; x++) {
    let s = 0, n = 0;
    for (let d = -r; d <= r; d++) { const xx = x + d; if (xx >= 0 && xx < BW && !Number.isNaN(oben[xx])) { s += hub[xx]; n++; } }
    weich_[x] = n ? s / n : 0;
  }
  const tiefe = 26 * A;
  const neu = new Uint8ClampedArray(p);
  for (let x = 0; x < BW; x++) {
    const h = weich_[x];
    if (h < 0.5 || Number.isNaN(oben[x])) continue;
    const t0 = oben[x];
    for (let y = Math.max(0, Math.floor(t0 - h)); y < Math.min(BH, t0 + tiefe); y++) {
      // neue Zeile y kommt von y' mit  y = y' − h·(1 − (y' − t0) / tiefe)
      const ys = (y + h + (h * t0) / tiefe) / (1 + h / tiefe);
      const y0 = Math.floor(ys), f = ys - y0;
      const o = (y * BW + x) * 4;
      for (let k = 0; k < 4; k++) {
        const a_ = y0 >= 0 && y0 < BH ? p[(y0 * BW + x) * 4 + k] : 0, b_ = y0 + 1 >= 0 && y0 + 1 < BH ? p[((y0 + 1) * BW + x) * 4 + k] : 0;
        neu[o + k] = a_ * (1 - f) + b_ * f;
      }
    }
  }
  bild.data.set(neu);
  ctx.putImageData(bild, 0, 0);
}

// Spannen pro Zielzeile merken, damit die Schattierung weiß, wo „Mitte“ und „Seite“ ist
function spannenSpeicher() {
  const zeilen = new Map();
  return {
    merke(py, zl, zr) { const k = Math.round(py); if (!zeilen.has(k)) zeilen.set(k, []); zeilen.get(k).push([zl, zr]); },
    u(x, y) {
      for (const d of [0, -1, 1, -2, 2]) {
        const l = zeilen.get(y + d);
        if (!l) continue;
        for (const [zl, zr] of l) if (x >= zl - 2 && x <= zr + 2) return (2 * x - zl - zr) / (zr - zl || 1);
      }
      return null;
    },
  };
}

// ---------------- Hosen und Röcke ----------------

function hoseAnziehen(q, { getragen }, anp) {
  const hoehe = q.unten - q.oben;
  // Bund: oberste Zeilen
  const bundZeilen = [];
  for (let y = q.oben + hoehe * 0.015; y < q.oben + hoehe * 0.06; y++) {
    const l = q.laeufe(y);
    if (l.length) bundZeilen.push([l[0][0], l[l.length - 1][1]]);
  }
  const bundB = median(bundZeilen.map(([l, r]) => r - l));
  const mitte = median(bundZeilen.map(([l, r]) => (l + r) / 2));
  // Schritt: erste Zeile, ab der es dauerhaft zwei Beine gibt
  const zweiBeine = (y) => {
    const l = q.laeufe(y).filter(([a, b]) => b - a > bundB * 0.08);
    return l.length >= 2 && l.some(([a, b]) => (a + b) / 2 < mitte) && l.some(([a, b]) => (a + b) / 2 > mitte);
  };
  let schritt = null;
  for (let y = Math.round(q.oben + hoehe * 0.12); y < q.unten - 10; y++) {
    let ok = true;
    for (let k = 0; k < 8; k += 2) if (!zweiBeine(y + k)) { ok = false; break; }
    if (ok) { schritt = y; break; }
  }
  const istRock = schritt === null || schritt > q.oben + hoehe * 0.7;

  const flach = getragen ? 1 : 0.84;           // flach fotografiert wirkt breiter als am Körper
  const zielSchritt = RIG.schrittY + 3 + anp.hoehe;
  let sx = 74 / bundB, s = sx / flach, bundY = 196;
  for (let i = 0; i < 3; i++) {
    s = (sx / flach) * anp.laenge;
    bundY = istRock ? 194 + anp.hoehe : zielSchritt - (schritt - q.oben) * s;
    const kb = koerper(Math.max(bundY, 150)) || [62, 138];
    sx = ((kb[1] - kb[0]) * 1.06 * anp.breite) / bundB;
  }
  s = (sx / flach) * anp.laenge;
  const obenTeil = istRock ? hoehe : schritt - q.oben;
  const obenEnde = istRock ? Math.min(bundY + hoehe * s, RIG.bodenY + 3) : zielSchritt;
  let beinLaenge = istRock ? 0 : (q.unten - schritt) * s;
  beinLaenge = Math.min(beinLaenge, RIG.bodenY + 4 - zielSchritt);
  const obenSkala = (obenEnde - bundY) / obenTeil;

  const c = leinwand();
  const ctx = c.getContext('2d');
  const sp = spannenSpeicher();
  const nachX = (x) => RIG.mitteX + (x - mitte) * sx;

  for (let py = Math.floor(bundY * A); py < BH; py++) {
    const yt = py / A;
    let ys, imOberteil;
    if (yt <= obenEnde) { ys = q.oben + (yt - bundY) / obenSkala; imOberteil = true; }
    else if (!istRock && yt <= zielSchritt + beinLaenge) { ys = schritt + ((yt - zielSchritt) / beinLaenge) * (q.unten - schritt); imOberteil = false; }
    else break;
    const laeufe = q.laeufe(ys);
    if (!laeufe.length) continue;

    if (imOberteil) {
      const ql = laeufe[0][0], qr = laeufe[laeufe.length - 1][1];
      let zl = nachX(ql), zr = nachX(qr);
      const kb = koerper(yt);
      if (kb) { zl = Math.min(zl, kb[0] - 1); zr = Math.max(zr, kb[1] + 1); }
      const w = 1 - (yt - bundY) / Math.max(1, obenEnde - bundY);       // Bund biegt sich, nach unten weniger
      const bogen = (zr - zl) * 0.035 * A * (istRock ? 0.5 + 0.5 * (1 - w) * (1 - w) + w * w : w);
      for (const [l, r] of laeufe) {
        zeile(ctx, q, ys, l - 1, r + 1, [ql, qr], [zl * A, zr * A], py, (u) => bogen * (1 - u * u));
      }
      sp.merke(py, zl * A, zr * A);
    } else {
      // zwei Beine: jedes für sich, um das Bein der Puppe herum (kurz unter dem Schritt weich überblenden)
      const geteilt = [];
      for (const [l, r] of laeufe) {
        if (l < mitte - 2 && r > mitte + 2) geteilt.push([l, mitte], [mitte, r]); else geteilt.push([l, r]);
      }
      const links = geteilt.filter(([a, b]) => (a + b) / 2 < mitte), rechts = geteilt.filter(([a, b]) => (a + b) / 2 >= mitte);
      const beine = rigZeile(yt).k;
      const w = glatt(klemme((yt - zielSchritt) / beinLaenge, 0, 1));
      const ueber = glatt(klemme((yt - zielSchritt) / 22, 0, 1));            // 0 am Schritt → 1 nach 22 Einheiten
      const gl = geteilt[0][0], gr = geteilt[geteilt.length - 1][1];
      const ganzL = nachX(gl), ganzR = nachX(gr);
      const ganz = (x) => { const u = klemme((x - (gl + gr) / 2) / ((gr - gl) / 2), -1, 1); return (ganzL + ganzR) / 2 + ((ganzR - ganzL) / 2) * rund(u); };
      [links, rechts].forEach((gruppe, i) => {
        if (!gruppe.length) return;
        const ql = gruppe[0][0], qr = gruppe[gruppe.length - 1][1];
        let zl = nachX(ql), zr = nachX(qr);
        const bein = beine.length >= 2 ? beine[i === 0 ? 0 : beine.length - 1] : null;
        if (bein) { zl = Math.min(zl, bein[0] - 1.5 * ueber); zr = Math.max(zr, bein[1] + 1.5 * ueber); }
        const bogen = (zr - zl) * 0.05 * A * w;
        const nach = (x) => {
          const u = klemme((x - (ql + qr) / 2) / ((qr - ql) / 2 || 1), -1, 1);
          const bx = (zl + zr) / 2 + ((zr - zl) / 2) * rund(u);
          return { x: (ganz(x) * (1 - ueber) + bx * ueber) * A, u };
        };
        for (const [l, r] of gruppe) zeileMit(ctx, q, ys, l - (l === mitte ? 0 : 1), r + (r === mitte ? 0 : 1), nach, py, (u) => bogen * (1 - u * u));
        sp.merke(py, nach(ql).x, nach(qr).x);
      });
    }
  }
  schattieren(c, sp.u);
  return [{ name: 'hose', c, z: EBENE.hose }];
}

// ---------------- Oberteile und Kleider ----------------

export function oberteilAnalysieren(q) {
  const hoehe = q.unten - q.oben;
  // unterste Stoffzeile je Spalte
  const untenBei = new Int32Array(q.W).fill(-1);
  let minX = q.W, maxX = 0;
  for (let x = 0; x < q.W; x++) {
    for (let y = q.unten; y >= q.oben; y--) if (q.a[y * q.W + x] > 110) { untenBei[x] = y; break; }
    if (untenBei[x] >= 0) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
  }
  const cx = Math.round((minX + maxX) / 2);
  const mitteListe = [];
  for (let x = Math.round(cx - q.W * 0.08); x <= cx + q.W * 0.08; x++) if (untenBei[x] >= 0) mitteListe.push(untenBei[x]);
  const saum = median(mitteListe);
  // Saum nach außen verfolgen: solange die Unterkante ruhig weiterläuft, ist es Rumpf.
  // Ein Sprung (Spalt zum Ärmel oder Bündchen, das tiefer hängt) = Ende des Rumpfs.
  const erlaubt = hoehe * 0.045, sprung = hoehe * 0.02;
  const ecke = (richtung) => {
    let x = cx;
    while (true) {
      const n = x + richtung;
      if (n < 0 || n >= q.W || untenBei[n] < 0) break;
      if (Math.abs(untenBei[n] - saum) > erlaubt || Math.abs(untenBei[n] - untenBei[x]) > sprung) break;
      x = n;
    }
    return x;
  };
  const kl = ecke(-1), kr = ecke(1);
  const mitte = (kl + kr) / 2, saumB = kr - kl;
  const rumpf = saum - q.oben;
  // Achsel: über dem Spalt zwischen Ärmel und Rumpf; liegt der Ärmel an, typische Höhe annehmen
  const achsel = (x) => {
    for (let y = saum - 2; y > q.oben; y--) if (q.a[y * q.W + x] > 110) return y;
    return q.oben;
  };
  const passt = (y) => (y > q.oben + rumpf * 0.15 && y < q.oben + rumpf * 0.5 ? y : q.oben + rumpf * 0.32);
  const achselL = passt(achsel(Math.max(0, Math.round(kl - 4)))), achselR = passt(achsel(Math.min(q.W - 1, Math.round(kr + 4))));
  const kante = (y, seite) => (seite < 0 ? kl : kr);
  const obenBei = (x) => { x = Math.round(x); for (let y = q.oben; y < saum; y++) if (q.a[y * q.W + x] > 110) return y; return null; };
  const schulterL = { x: kl, y: obenBei(kl + 2) ?? q.oben };
  const schulterR = { x: kr, y: obenBei(kr - 2) ?? q.oben };
  return { mitte, saum, saumB, achselL, achselR, kante, obenBei, schulterL, schulterR, brustB: saumB };
}

// Ankerpunkte am flach liegenden Oberteil: Saum, Seitenkanten, Achseln, Schultern, Träger/Ärmel.
export function oberteilPunkte(q) {
  const t = oberteilAnalysieren(q);
  const cx = Math.round(t.mitte);
  // Rumpfbreite je Zeile: das Stück, das die Mitte enthält (bzw. am Ausschnitt die äußersten Stücke)
  const rumpfZeile = (y) => {
    const l = q.laeufe(y);
    if (!l.length) return null;
    const mit = l.find(([a, b]) => a <= cx && b >= cx);
    return mit || [l[0][0], l[l.length - 1][1]];
  };
  const rumpfH = t.saum - q.oben;
  // Grundbreite unten am Rumpf
  const breiten = [];
  for (let y = t.saum - rumpfH * 0.35; y < t.saum - rumpfH * 0.08; y++) { const z = rumpfZeile(y); if (z) breiten.push(z[1] - z[0]); }
  const grund = median(breiten) || t.saumB;
  // Achsel: von unten nach oben, bis die Breite deutlich abweicht (Ärmel kommt dazu oder Armloch beginnt)
  let achsel = q.oben + rumpfH * 0.35;
  for (let y = Math.round(t.saum - rumpfH * 0.3); y > q.oben + rumpfH * 0.12; y--) {
    const z = rumpfZeile(y);
    if (!z) continue;
    const w = z[1] - z[0];
    if (w > grund * 1.08 || w < grund * 0.86) { achsel = y; break; }
  }
  // Liegt der Treffer tief, berühren nur lange Ärmel den Rumpf: Achsel in typischer Höhe
  if (achsel > q.oben + rumpfH * 0.45) achsel = q.oben + rumpfH * 0.3;
  achsel = klemme(achsel, q.oben + rumpfH * 0.15, q.oben + rumpfH * 0.55);
  // Seitenkanten von unten nach oben verfolgen (geglättet); springt die Breite (Ärmel liegt an), Kante halten
  const kanten = new Map();
  // Start am Saum: die Saumecken (t.saumB) sind sicher Rumpf, auch wenn unten Bündchen danebenliegen
  let letzte = [t.mitte - t.saumB / 2, t.mitte + t.saumB / 2];
  for (let y = t.saum; y >= Math.round(achsel); y--) {
    const z = rumpfZeile(y);
    // jede Kante einzeln: langsames Ausstellen mitgehen, plötzliche Sprünge (Ärmel liegt an) ignorieren
    if (z) letzte = [Math.abs(z[0] - letzte[0]) < grund * 0.03 ? (letzte[0] + z[0]) / 2 : letzte[0],
      Math.abs(z[1] - letzte[1]) < grund * 0.03 ? (letzte[1] + z[1]) / 2 : letzte[1]];
    kanten.set(y, letzte.slice());
  }
  // an der Achsel selbst setzt der Ärmel schon an: Kante von knapp darunter nehmen
  const unterAchsel = Math.round(achsel + rumpfH * 0.05);
  let kA = kanten.get(unterAchsel) || kanten.get(Math.round(achsel));
  for (let y = Math.round(achsel); y < unterAchsel; y++) kanten.set(y, kA.slice());
  // Ärmel? = Stoff außerhalb der Achsel-Seitenkanten oberhalb der Achsel
  let aussen = 0, alle = 0;
  for (let y = q.oben; y < achsel; y += 2) for (const [a, b] of q.laeufe(y)) for (let x = a; x < b; x += 2) { alle++; if (x < kA[0] - 3 || x > kA[1] + 3) aussen++; }
  let mitAermeln = aussen > alle * 0.08;
  // Lange Ärmel liegen flach direkt am Rumpf an: dann ist die Zeile viel breiter als der Saum.
  // Rumpf = Saumbreite (Saumecken), Achsel in typischer Höhe, Rest sind Ärmel.
  if (grund > t.saumB * 1.15) {
    const halb = t.saumB / 2;
    kA = [t.mitte - halb, t.mitte + halb];
    achsel = klemme((t.achselL + t.achselR) / 2, q.oben + rumpfH * 0.2, q.oben + rumpfH * 0.42);
    kanten.clear();
    for (let y = Math.round(achsel); y <= t.saum; y++) kanten.set(y, kA.slice());
    mitAermeln = true;
  }
  // Schulterpunkte: mit Ärmeln über der Seitenkante, ohne Ärmel = Außenkante der Träger oben
  const obenStreifen = [];
  for (let y = q.oben; y < q.oben + rumpfH * 0.08; y++) obenStreifen.push(...q.laeufe(y));
  const schulterX = mitAermeln
    ? [kA[0] + grund * 0.03, kA[1] - grund * 0.03]
    : [Math.min(...obenStreifen.map(([a]) => a)), Math.max(...obenStreifen.map(([, b]) => b))];
  const randBei = (y) => {
    if (y >= achsel) return kanten.get(Math.round(klemme(y, achsel, t.saum))) || kA;
    const f = (y - q.oben) / Math.max(1, achsel - q.oben);
    return [schulterX[0] + (kA[0] - schulterX[0]) * f, schulterX[1] + (kA[1] - schulterX[1]) * f];
  };
  return { ...t, cx, achsel, kanten, kA, mitAermeln, schulterX, grund, randBei,
    kante: (y, seite) => (seite < 0 ? kA[0] : kA[1]),
    schulterL: { x: kA[0], y: t.obenBei(kA[0] + 2) ?? q.oben }, schulterR: { x: kA[1], y: t.obenBei(kA[1] - 2) ?? q.oben },
    achselL: achsel, achselR: achsel, brustB: kA[1] - kA[0] };
}

// Puppe: Achselhöhe und Rumpfbreite
const PUPPE_ACHSEL = (() => { for (let y = 104; y < 200; y += 2) if (rigZeile(y).a.length >= 2) return y; return 128; })();
const halsOben = (x) => (Math.abs(x - RIG.mitteX) < 15 ? RIG.halsY + 4 : (schulterOben(x) || RIG.schulterY) - 0.5);

function oberteilAnziehen(q, { getragen, kleid }, anp) {
  const t = oberteilPunkte(q);
  const flach = getragen ? 1 : 0.9;
  const kbA = koerper(PUPPE_ACHSEL + 4) || [68, 132];
  // Breite an der Achsel: Körper der Puppe plus etwas Luft. Dehnbare Tops, die flach schmaler liegen,
  // werden so auf Körperbreite gebracht; weite Teile dürfen breiter bleiben.
  const luft = 3.5 * anp.breite;
  const zielA = (kbA[1] - kbA[0]) + luft;
  const sx = zielA / (t.kA[1] - t.kA[0]);
  const sv = (sx / flach) * anp.laenge;                          // Längenmaßstab
  const yA = PUPPE_ACHSEL + 2 + anp.hoehe;
  const saumZiel = Math.min(yA + (t.saum - t.achsel) * sv, kleid ? RIG.bodenY - 6 : 330);

  // Quellrand je Zeile: oben von Schulterpunkt zu Achsel, darunter die Seitenkanten
  const quelleRand = (ys) => {
    if (ys >= t.achsel) return t.kanten.get(Math.round(klemme(ys, t.achsel, t.saum))) || t.kA;
    const f = (ys - q.oben) / Math.max(1, t.achsel - q.oben);
    return [t.schulterX[0] + (t.kA[0] - t.schulterX[0]) * f, t.schulterX[1] + (t.kA[1] - t.schulterX[1]) * f];
  };
  // Zielrand je Zielzeile
  const zielSchulter = t.mitAermeln
    ? [RIG.arm.schulter[0] + 2, 200 - RIG.arm.schulter[0] - 2]
    : [RIG.mitteX - (t.cx - t.schulterX[0]) * sx, RIG.mitteX + (t.schulterX[1] - t.cx) * sx];
  const zielRand = (ys, yt) => {
    if (ys < t.achsel) {
      const f = (ys - q.oben) / Math.max(1, t.achsel - q.oben);
      return [zielSchulter[0] + (kbA[0] - luft / 2 - zielSchulter[0]) * f, zielSchulter[1] + (kbA[1] + luft / 2 - zielSchulter[1]) * f];
    }
    const [l, r] = quelleRand(ys);
    const wQ = (r - l) / (t.kA[1] - t.kA[0]);                      // Form des Teils (z. B. ausgestellt) bleibt
    const kb = koerper(yt) || kbA;
    const breit = Math.max((kb[1] - kb[0]) + luft, wQ * zielA);
    const m = (kb[0] + kb[1]) / 2;
    return [m - breit / 2, m + breit / 2];
  };
  // Zielhöhe: oben auf der Schulterlinie der Puppe, Achsel auf Achsel, darunter im Längenmaßstab
  // Oberkante je Spalte in der Quelle: dort liegt der Stoff auf der Schulter auf. Am Ausschnitt gilt die
  // Linie zwischen den beiden Schulterpunkten (sonst würde ein tiefer Ausschnitt zum Hals hochgezogen).
  const sTopL = t.obenBei(t.schulterX[0] + 3) ?? q.oben, sTopR = t.obenBei(t.schulterX[1] - 3) ?? q.oben;
  const linie = (xs) => sTopL + (sTopR - sTopL) * klemme((xs - t.schulterX[0]) / Math.max(1, t.schulterX[1] - t.schulterX[0]), 0, 1);
  const topS = (xs) => Math.min(t.obenBei(xs) ?? linie(xs), linie(xs));
  const zielY = (ys, xt, xs) => {
    if (ys < t.achsel) {
      const top = xs === undefined ? q.oben : topS(xs);
      const f = (ys - top) / Math.max(1, t.achsel - top);
      return halsOben(xt) + (yA - halsOben(xt)) * f;
    }
    return yA + ((ys - t.achsel) / (t.saum - t.achsel)) * (saumZiel - yA);
  };

  // Gitter über das Teil legen und Dreieck für Dreieck verformen (Gummituch)
  const NI = 30, NJ = 12;
  const zeilenQ = [];
  for (let i = 0; i <= NI; i++) {
    // oben dichter (Schultern), unten gleichmäßig
    const f = i / NI;
    zeilenQ.push(q.oben + (t.saum + 2 - q.oben) * f);
  }
  const gitterQ = [], gitterZ = [];
  for (const ys of zeilenQ) {
    const [l, r] = quelleRand(ys);
    const qZeile = [], zZeile = [];
    // grobe Zielzeile für die Körperbreite
    const ytGrob = zielY(ys, RIG.mitteX);
    const [zl, zr] = zielRand(ys, ytGrob);
    const unten = ys > t.achsel ? glatt(klemme((ys - (t.achsel + (t.saum - t.achsel) * 0.6)) / ((t.saum - t.achsel) * 0.4), 0, 1)) : 0;
    for (let j = 0; j <= NJ; j++) {
      const v = j / NJ, u = 2 * v - 1;
      const xs = l + (r - l) * v;
      const xt = (zl + zr) / 2 + ((zr - zl) / 2) * rund(u);           // Rundung wie Stoff um den Körper
      const yt = zielY(ys, xt, xs) + (zr - zl) * 0.035 * unten * (1 - u * u); // Saum leicht gebogen
      qZeile.push({ x: xs, y: ys });
      zZeile.push({ x: xt * A, y: yt * A });
    }
    gitterQ.push(qZeile); gitterZ.push(zZeile);
  }
  const rumpf = leinwand();
  const ctx = rumpf.getContext('2d');
  const sp = spannenSpeicher();
  for (let i = 0; i < NI; i++) {
    for (let j = 0; j < NJ; j++) {
      const s00 = gitterQ[i][j], s10 = gitterQ[i][j + 1], s11 = gitterQ[i + 1][j + 1], s01 = gitterQ[i + 1][j];
      const d00 = gitterZ[i][j], d10 = gitterZ[i][j + 1], d11 = gitterZ[i + 1][j + 1], d01 = gitterZ[i + 1][j];
      dreieck(ctx, q.c, s00, s10, s11, d00, d10, d11);
      dreieck(ctx, q.c, s00, s11, s01, d00, d11, d01);
    }
    const y0 = Math.round(gitterZ[i][Math.floor(NJ / 2)].y), y1 = Math.round(gitterZ[i + 1][Math.floor(NJ / 2)].y);
    for (let py = Math.min(y0, y1) - 2; py <= Math.max(y0, y1) + 2; py++) sp.merke(py, gitterZ[i][0].x, gitterZ[i][NJ].x);
  }
  schattieren(rumpf, sp.u);
  const ebenen = [{ name: 'rumpf', c: rumpf, z: EBENE.rumpf }];

  // ---- Ärmel ----
  if (t.mitAermeln) {
    const aermel = leinwand();
    const actx = aermel.getContext('2d');
    const achsen = [];
    for (const seite of [-1, 1]) {
      const a = aermelAnziehen(q, t, seite, { s: sv, hoehe: anp.hoehe, rumpfLaenge: (t.saum - q.oben) * sv }, actx);
      if (a) achsen.push(a);
    }
    if (achsen.length) {
      schattieren(aermel, (x, y) => {
        for (const r of achsen) {
          const dx = x / A - r.S.x, dy = y / A - r.S.y;
          const t_ = dx * r.ad.x + dy * r.ad.y;
          if (t_ < -10 || t_ > r.Ls + 4) continue;
          const halb = (r.wOben + (r.wEnde - r.wOben) * klemme(t_ / r.Ls, 0, 1)) / 2;
          const quer = dx * r.nAus.x + dy * r.nAus.y;
          if (Math.abs(quer) < halb * 1.3) return quer / halb;
        }
        return null;
      });
      ebenen.push({ name: 'aermel', c: aermel, z: EBENE.aermel });
    }
  }
  return ebenen;
}

// Ärmel: als Viereck erkannt (Schulter, Bündchen außen, Bündchen innen, Achsel) und als Röhre auf den Arm gelegt.
// So fällt ein flach liegender Ärmel am Körper nach unten, der Stoff unter der Achsel verschwindet hinter dem Arm.
function aermelAnziehen(q, t, seite, m, ctx) {
  const links = seite < 0;
  const kx = links ? t.kante(0, -1) : t.kante(0, 1);
  // Ärmel = Stoff außerhalb des Rumpfs: oben außerhalb der Linie Schulter–Achsel, unten außerhalb der Seitenkante
  const randX = t.randBei ? (y) => t.randBei(y)[links ? 0 : 1] + (links ? -4 : 4) : () => kx;
  const ist = (x, y) => q.a[y * q.W + x] > 110 && (links ? x < randX(y) : x > randX(y));
  const punkte = [];
  for (let y = q.oben; y <= q.unten; y += 2) for (let x = 0; x < q.W; x += 2) if (ist(x, y)) punkte.push([x, y]);
  if (punkte.length * 4 < t.brustB * (t.saum - q.oben) * 0.012) return null;     // ärmellos

  // Wurzel des Ärmels an der Rumpfkante: oben Schulter (Q0), unten Achsel (Q3)
  const Q0 = links ? t.schulterL : t.schulterR;
  const Q3 = { x: kx, y: Math.max(Q0.y + 8, links ? t.achselL : t.achselR) };
  const R = { x: kx, y: (Q0.y + Q3.y) / 2 };
  // Bündchen = am weitesten von der Ansatzlinie (Schulter–Achsel) entfernt
  const wl = Q3.y - Q0.y;
  const d = punkte.map(([x, y]) => {
    const t_ = klemme((y - Q0.y) / wl, 0, 1);
    return Math.hypot(x - (Q0.x + (Q3.x - Q0.x) * t_), y - (Q0.y + wl * t_));
  });
  const dmax = Math.max(...d);
  const ende = punkte.filter((_, i) => d[i] > dmax * 0.9);
  const ex = ende.reduce((s, p) => s + p[0], 0) / ende.length, ey = ende.reduce((s, p) => s + p[1], 0) / ende.length;
  const al = Math.hypot(ex - R.x, ey - R.y) || 1;
  const nx = -(ey - R.y) / al, ny = (ex - R.x) / al;
  const seiteQ0 = Math.sign((Q0.x - R.x) * nx + (Q0.y - R.y) * ny) || 1;
  let Q1 = null, Q2 = null, best1 = -Infinity, best2 = Infinity;
  for (const [x, y] of ende) {
    const v = ((x - R.x) * nx + (y - R.y) * ny) * seiteQ0;
    if (v > best1) { best1 = v; Q1 = { x, y }; }
    if (v < best2) { best2 = v; Q2 = { x, y }; }
  }
  const lAussen = Math.hypot(Q1.x - Q0.x, Q1.y - Q0.y) * m.s, lInnen = Math.hypot(Q2.x - Q3.x, Q2.y - Q3.y) * m.s;
  const bEnde = Math.hypot(Q1.x - Q2.x, Q1.y - Q2.y) * m.s * 0.85;

  // Ziel: Röhre entlang des Arms der Puppe
  const S = { x: links ? RIG.arm.schulter[0] : 200 - RIG.arm.schulter[0], y: RIG.arm.schulter[1] + m.hoehe };
  const ad = { x: links ? ARM_RICHTUNG.x : -ARM_RICHTUNG.x, y: ARM_RICHTUNG.y };
  const nAus = links ? { x: -ad.y, y: ad.x } : { x: ad.y, y: -ad.x };     // zeigt vom Körper weg
  const wArm = RIG.arm.breite;
  const wOben = wArm * 1.22;
  const wEnde = klemme(bEnde, wArm * 1.12, wArm * 1.7);
  // lange Ärmel (fast so lang wie der Rumpf) gehen bis zum Handgelenk, kurze behalten ihre Länge
  const lang = lAussen > m.rumpfLaenge * 0.75;
  const Ls = lang ? ARM_RICHTUNG.laenge - 3 : klemme(Math.max(lAussen * 0.97, lInnen + 18), 14, ARM_RICHTUNG.laenge - 3);
  const pkt = (t_, quer) => ({ x: S.x + ad.x * t_ + nAus.x * quer, y: S.y + ad.y * t_ + nAus.y * quer });
  const T0 = pkt(-6, wOben / 2 - 0.5);
  T0.y = Math.max(T0.y, (schulterOben(T0.x) || T0.y) - 0.5);
  const T3 = pkt(Math.min(4, Ls * 0.3), -wOben / 2 - 1), T1 = pkt(Ls, wEnde / 2), T2 = pkt(Ls - 1, -wEnde / 2);

  // nur Ärmel-Pixel als Quelle
  const nur = document.createElement('canvas');
  nur.width = q.W; nur.height = q.H;
  const nctx = nur.getContext('2d');
  nctx.drawImage(q.c, 0, 0);
  nctx.globalCompositeOperation = 'destination-in';
  nctx.beginPath();
  for (let y = 0; y <= q.H; y += 4) { const x = randX(y); if (y === 0) nctx.moveTo(x, y); else nctx.lineTo(x, y); }
  nctx.lineTo(links ? 0 : q.W, q.H); nctx.lineTo(links ? 0 : q.W, 0); nctx.closePath(); nctx.fill();

  const bl = (P, u, v) => ({
    x: (1 - u) * (1 - v) * P[0].x + u * (1 - v) * P[1].x + u * v * P[2].x + (1 - u) * v * P[3].x,
    y: (1 - u) * (1 - v) * P[0].y + u * (1 - v) * P[1].y + u * v * P[2].y + (1 - u) * v * P[3].y,
  });
  const Qs = [Q0, Q1, Q2, Q3], Ts = [T0, T1, T2, T3].map((p) => ({ x: p.x * A, y: p.y * A }));
  // Ärmelkugel: der Ansatz wölbt sich über das Schultergelenk nach oben (statt gerader Kante)
  const kugel = Math.min(9, Ls * 0.35) * A, lAchse = Ls + 6;
  const ziel = (u, v) => {
    const p = bl(Ts, u, v);
    const w = Math.max(0, 1 - (u * lAchse) / 16) ** 2 * Math.max(0, 1 - ((2 * v - 1) * (v < 0.5 ? 0.55 : 0.9)) ** 2);
    return { x: p.x - ad.x * kugel * w, y: p.y - ad.y * kugel * w };
  };
  const NU = 16, NV = 6, rand = 0.08;
  for (let i = 0; i < NU; i++) {
    for (let j = 0; j < NV; j++) {
      const u0 = -rand + ((1 + 2 * rand) * i) / NU, u1 = -rand + ((1 + 2 * rand) * (i + 1)) / NU;
      const v0 = -rand + ((1 + 2 * rand) * j) / NV, v1 = -rand + ((1 + 2 * rand) * (j + 1)) / NV;
      const s00 = bl(Qs, u0, v0), s10 = bl(Qs, u1, v0), s11 = bl(Qs, u1, v1), s01 = bl(Qs, u0, v1);
      const d00 = ziel(u0, v0), d10 = ziel(u1, v0), d11 = ziel(u1, v1), d01 = ziel(u0, v1);
      dreieck(ctx, nur, s00, s10, s11, d00, d10, d11);
      dreieck(ctx, nur, s00, s11, s01, d00, d11, d01);
    }
  }
  return { S, ad, nAus, wOben, wEnde, Ls };
}

// ---------------- Schuhe ----------------

function schuheAnziehen(q, opt, anp) {
  // Stücke = einzelne Schuhe (nach Spalten getrennt)
  const spalten = new Uint8Array(q.W);
  for (let y = q.oben; y <= q.unten; y++) for (const [l, r] of q.laeufe(y)) for (let x = l; x < r; x++) spalten[x] = 1;
  const stuecke = [];
  for (let x = 0; x < q.W; x++) {
    if (spalten[x] && (x === 0 || !spalten[x - 1])) stuecke.push([x, x]);
    if (spalten[x]) stuecke[stuecke.length - 1][1] = x + 1;
  }
  const gross = stuecke.filter(([l, r]) => r - l > q.W * 0.12);
  const fuesse = rigZeile(482).k;
  const paarZiel = (fuesse.length >= 2 ? fuesse[fuesse.length - 1][1] - fuesse[0][0] : 72) * 1.12 * anp.breite;
  const links = gross[0]?.[0] ?? 0, rechts = gross[gross.length - 1]?.[1] ?? q.W;
  // Maßstab am einzelnen Fuß: ein Schuh ist (von vorne) etwas breiter als der Fuß der Puppe
  const fussB = fuesse.length >= 2 ? (fuesse[0][1] - fuesse[0][0] + fuesse[fuesse.length - 1][1] - fuesse[fuesse.length - 1][0]) / 2 : 0;
  const sy0 = gross.length === 2 && fussB > 0
    ? (fussB * 1.3) / ((gross[0][1] - gross[0][0] + gross[1][1] - gross[1][0]) / 2)
    : paarZiel / (rechts - links);
  // höchstens bis knapp unters Knie (hohe Stiefel), dann nur noch wenig schmaler werden
  const maxH = 135, roh = (q.unten - q.oben + 1) * sy0;
  const syH = roh > maxH ? sy0 * (maxH / roh) : sy0;
  const s = Math.max(syH, sy0 * 0.8) * anp.breite;
  const c = leinwand();
  const ctx = c.getContext('2d');
  const boden = (RIG.bodenY + 2 + anp.hoehe) * A;
  const hoehe = (q.unten - q.oben + 1) * syH * anp.laenge * A;
  const sp = spannenSpeicher();
  if (gross.length === 2 && fuesse.length >= 2) {
    // jeder Schuh auf seinen Fuß
    gross.forEach(([l, r], i) => {
      const fuss = fuesse[i === 0 ? 0 : fuesse.length - 1];
      const fm = (fuss[0] + fuss[1]) / 2, b = (r - l) * s;
      const zl = (fm - b / 2) * A;
      ctx.drawImage(q.c, l, q.oben, r - l, q.unten - q.oben + 1, zl, boden - hoehe, b * A, hoehe);
      for (let py = Math.floor(boden - hoehe); py < boden; py++) sp.merke(py, zl, zl + b * A);
    });
  } else {
    const b = (rechts - links) * s;
    const zl = (RIG.mitteX - b / 2) * A;
    ctx.drawImage(q.c, links, q.oben, rechts - links, q.unten - q.oben + 1, zl, boden - hoehe, b * A, hoehe);
  }
  schattieren(c, sp.u, 0.6);
  return [{ name: 'schuhe', c, z: EBENE.schuhe }];
}

// ---------------- Passform-Regelwerk ----------------
// Damit nie komische Kanten, Dellen oder Einschnitte entstehen, gilt für JEDES angezogene Teil dieselbe Maßtabelle.
// Ankerlinien der Puppe (y in Puppen-Einheiten) und erlaubte Zugabe je Seite über die Körperkante hinaus.
// Nach dem Anziehen wird jede Zeile gemessen, in den erlaubten Bereich geschoben und die Seitenkanten
// werden von oben nach unten geglättet. Das Bild wird dafür nur zeilenweise sanft gestreckt (Print bleibt).
const ANKER = (() => {
  const breite = (y) => { const k = koerper(y); return k ? k[1] - k[0] : 0; };
  let taille = 170, tB = 1e9, huefte = 250, hB = 0;
  for (let y = 150; y <= 230; y += 2) if (breite(y) > 0 && breite(y) < tB) { tB = breite(y); taille = y; }
  for (let y = taille; y <= RIG.schrittY; y += 2) if (breite(y) > hB) { hB = breite(y); huefte = y; }
  return { achsel: PUPPE_ACHSEL_Y(), taille, huefte, schritt: RIG.schrittY };
})();
function PUPPE_ACHSEL_Y() { for (let y = 104; y < 200; y += 2) if (rigZeile(y).a.length >= 2) return y; return 128; }

// Zugabe [min, max] je Seite (Puppen-Einheiten)
//   oben: Oberteile/Jacken/Kleider (Rumpf ohne Ärmel), hose: Hosen und Röcke
export const MASSE = {
  oben: [
    { y: 'achsel', min: 0.5, max: 10 },
    { y: 'taille', min: 4, max: 14 },      // ab der Taille deckt ein Oberteil jeden Hosenbund ab (Bund max 3.5)
    { y: 'huefte', min: 4, max: 16 },
    { y: 'unten', min: 4, max: 22 },       // Kleider/lange Teile dürfen unten ausstellen
  ],
  hose: [
    { y: 'bund', min: 0, max: 3.5 },       // Bund sitzt an der Taille an
    { y: 'huefte', min: 0.5, max: 10 },
    { y: 'schritt', min: 0.5, max: 12 },
  ],
};

function zugabe(tabelle, y, ankerY) {
  const pkt = tabelle.map((t) => ({ ...t, yy: ankerY[t.y] })).filter((t) => t.yy != null).sort((a, b) => a.yy - b.yy);
  if (y <= pkt[0].yy) return pkt[0];
  for (let i = 1; i < pkt.length; i++) {
    if (y <= pkt[i].yy) {
      const t = (y - pkt[i - 1].yy) / Math.max(1, pkt[i].yy - pkt[i - 1].yy);
      return { min: pkt[i - 1].min + (pkt[i].min - pkt[i - 1].min) * t, max: pkt[i - 1].max + (pkt[i].max - pkt[i - 1].max) * t };
    }
  }
  return pkt[pkt.length - 1];
}

// art: 'oben' oder 'hose'. Gibt zurück, wie stark korrigiert wurde (für Tests).
function passformPruefen(c, art) {
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const bild = ctx.getImageData(0, 0, BW, BH);
  const p = bild.data;
  const L = new Float32Array(BH).fill(NaN), R = new Float32Array(BH).fill(NaN);
  let erste = -1, letzte = -1;
  for (let py = 0; py < BH; py++) {
    const o = py * BW * 4;
    let l = -1, r = -1;
    for (let x = 0; x < BW; x++) if (p[o + x * 4 + 3] > 100) { l = x; break; }
    if (l < 0) continue;
    for (let x = BW - 1; x >= 0; x--) if (p[o + x * 4 + 3] > 100) { r = x; break; }
    L[py] = l; R[py] = r;
    if (erste < 0) erste = py;
    letzte = py;
  }
  if (erste < 0) return null;
  const ankerY = { ...ANKER, bund: erste / A, unten: letzte / A };
  const tabelle = MASSE[art];
  // Bereich, in dem die Regeln gelten: Oberteil ab der Achsel (darüber Träger/Schultern), Hose bis zum Schritt (darunter Beine)
  const von = art === 'oben' ? Math.max(erste, Math.round((ANKER.achsel + 4) * A)) : erste;
  const bis = art === 'oben' ? letzte : Math.min(letzte, Math.round((ANKER.schritt + 2) * A));
  const nL = Float32Array.from(L), nR = Float32Array.from(R);
  const aktiv = new Uint8Array(BH);
  for (let py = von; py <= bis; py++) {
    if (isNaN(L[py])) continue;
    const k = koerper(py / A);
    if (!k) continue;
    const z = zugabe(tabelle, py / A, ankerY);
    const kb = (k[1] - k[0]) * A, breit = R[py] - L[py];
    if (breit < kb * 0.25) continue;                       // Randzeile (Saumkante, Bundrundung): nicht anfassen
    aktiv[py] = 1;
    const weiten = breit > kb * 0.75;                      // nur fast körperbreite Zeilen dürfen breiter werden
    nL[py] = Math.min(L[py], (k[0] - z.min) * A);
    nR[py] = Math.max(R[py], (k[1] + z.min) * A);
    if (!weiten) { nL[py] = L[py]; nR[py] = R[py]; }
    nL[py] = Math.max(nL[py], (k[0] - z.max) * A);
    nR[py] = Math.min(nR[py], (k[1] + z.max) * A);
  }
  // Seitenkanten glätten (keine Dellen/Sprünge); an Anfang und Ende des Bereichs weich auslaufen
  const fenster = Math.round(5 * A);
  const glatt = (arr) => {
    const out = Float32Array.from(arr);
    for (let py = von; py <= bis; py++) {
      if (!aktiv[py]) continue;
      let s = 0, n = 0;
      for (let d = -fenster; d <= fenster; d++) { if (py + d >= von && py + d <= bis && aktiv[py + d]) { s += arr[py + d]; n++; } }
      const rand = Math.min(py - von, bis - py) / fenster;
      out[py] = arr[py] + (s / n - arr[py]) * Math.min(1, rand);
    }
    return out;
  };
  const gL = glatt(nL), gR = glatt(nR);
  let maxKorr = 0;
  const zeile = new Uint8ClampedArray(BW * 4);
  for (let py = von; py <= bis; py++) {
    if (!aktiv[py]) continue;
    const l0 = L[py], r0 = R[py], l1 = gL[py], r1 = gR[py];
    const korr = Math.max(Math.abs(l1 - l0), Math.abs(r1 - r0));
    maxKorr = Math.max(maxKorr, korr);
    if (korr < 0.3) continue;
    const cx = (l0 + r0) / 2, o = py * BW * 4;
    zeile.fill(0);
    for (let x = 0; x < BW; x++) {
      // rückwärts abbilden: neue Kante l1/r1 ← alte Kante l0/r0, Mitte bleibt
      const xs = x < cx ? cx - ((cx - x) * (cx - l0)) / Math.max(1, cx - l1) : cx + ((x - cx) * (r0 - cx)) / Math.max(1, r1 - cx);
      const x0 = Math.floor(xs), t = xs - x0;
      if (x0 < 0 || x0 + 1 >= BW) continue;
      const i0 = o + x0 * 4, i1 = i0 + 4;
      const a0 = p[i0 + 3] * (1 - t), a1 = p[i1 + 3] * t, as = a0 + a1;
      if (as <= 0) continue;
      zeile[x * 4] = (p[i0] * a0 + p[i1] * a1) / as;
      zeile[x * 4 + 1] = (p[i0 + 1] * a0 + p[i1 + 1] * a1) / as;
      zeile[x * 4 + 2] = (p[i0 + 2] * a0 + p[i1 + 2] * a1) / as;
      zeile[x * 4 + 3] = as;
    }
    p.set(zeile, o);
  }
  ctx.putImageData(bild, 0, 0);
  return { maxKorr: +(maxKorr / A).toFixed(1) };
}

// ---------------- von außen ----------------

const cache = new Map();
const schluessel = (teil) => `${teil.id}|${teil.kategorie}|${teil.bild.length}|${JSON.stringify(teil.anpassung || {})}|${teil.getragen ? 1 : 0}`;

// Liefert die Ebenen eines Teils: [{ name, url, z }] (url = Bild in Puppengröße)
export function ebenenFuer(teil) {
  const art = ART[teil?.kategorie];
  if (!art) return Promise.resolve(null);
  // Teil wurde schon von der KI an der Puppe angezogen: fertige Ebene benutzen
  if (teil.ki) {
    const kk = 'ki|' + teil.id + '|' + teil.ki.length;
    if (!cache.has(kk)) {
      const fertig = [{ name: 'ki', url: teil.ki, z: art === 'hose' ? EBENE.hose : art === 'schuhe' ? EBENE.schuhe : EBENE.aermel }];
      // Saum bzw. Bund auch bei fertigen Bildern messen (für das Zusammenspiel im Outfit)
      const v = (async () => {
        if (art === 'oben' || art === 'hose') {
          try {
            const bild = new Image(); bild.src = teil.ki; await bild.decode();
            const c = leinwand(); c.getContext('2d').drawImage(bild, 0, 0, BW, BH);
            if (art === 'hose') {
              // auch fertige Hosen-Bilder durchs Passform-Regelwerk
              fertig[0].pruefung = passformPruefen(c, 'hose');
              const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
              fertig[0].url = URL.createObjectURL(blob);
            }
            Object.assign(fertig[0], kantenMessen({ name: art === 'hose' ? 'hose' : 'rumpf', c }));
          } catch {}
        }
        v.fertig = fertig;
        return fertig;
      })();
      v.fertig = art === 'oben' || art === 'hose' ? null : fertig;
      cache.set(kk, v);
    }
    return cache.get(kk);
  }
  const k = schluessel(teil);
  if (!cache.has(k)) {
    const versprechen = (async () => {
      const q = await quelleLaden(teil.bild);
      const anp = { ...STANDARD_ANPASSUNG, ...(teil.anpassung || {}) };
      const opt = { getragen: !!teil.getragen, kleid: art === 'kleid' };
      const ebenen = art === 'hose' ? hoseAnziehen(q, opt, anp)
        : art === 'schuhe' ? schuheAnziehen(q, opt, anp)
        : oberteilAnziehen(q, opt, anp);
      // Passform-Regelwerk: jedes Teil in die erlaubten Maße bringen
      for (const e of ebenen) {
        if (e.name === 'rumpf' || e.name === 'hose') e.pruefung = passformPruefen(e.c, e.name === 'hose' ? 'hose' : 'oben');
      }
      return Promise.all(ebenen.map(async (e) => {
        const blob = await new Promise((ok) => e.c.toBlob(ok, 'image/png'));
        return { name: e.name, z: e.z, url: URL.createObjectURL(blob), pruefung: e.pruefung, ...kantenMessen(e) };
      }));
    })();
    versprechen.fertig = null;
    versprechen.then((e) => { versprechen.fertig = e; }, (f) => { console.warn('Anziehen fehlgeschlagen', f); versprechen.fertig = []; });
    cache.set(k, versprechen);
  }
  return cache.get(k);
}

// Für das Zusammenspiel im Outfit: Wo endet das Oberteil unten (je Spalte), wo beginnt die Hose oben?
// Angaben in Puppen-Einheiten (RIG: 200 breit, 500 hoch), Spalten im Abstand von 2.
function kantenMessen(e) {
  if (e.name !== 'rumpf' && e.name !== 'hose') return {};
  const { data } = e.c.getContext('2d').getImageData(0, 0, BW, BH);
  const spalten = [];
  for (let x = 0; x <= RIG.breite; x += 2) {
    const px = Math.min(BW - 1, Math.round(x * A));
    let wert = null;
    if (e.name === 'rumpf') { for (let py = BH - 1; py >= 0; py--) if (data[(py * BW + px) * 4 + 3] > 128) { wert = py / A; break; } }
    else { for (let py = 0; py < BH; py++) if (data[(py * BW + px) * 4 + 3] > 128) { wert = py / A; break; } }
    spalten.push(wert);
  }
  if (e.name === 'rumpf') return { saum: spalten };
  // Hose: zusätzlich je Zeile (Abstand 2) die äußeren Kanten, für einen weichen Übergang unter dem Oberteil
  const kanten = [];
  for (let y = 0; y <= RIG.hoehe; y += 2) {
    const py = Math.min(BH - 1, Math.round(y * A));
    let l = null, r = null;
    for (let px = 0; px < BW; px++) if (data[(py * BW + px) * 4 + 3] > 128) { l = px / A; break; }
    for (let px = BW - 1; px >= 0; px--) if (data[(py * BW + px) * 4 + 3] > 128) { r = px / A; break; }
    kanten.push(l === null ? null : [l, r]);
  }
  return { bund: Math.min(...spalten.filter((v) => v !== null)), bundLinie: spalten, kanten };
}

// Schon fertige Ebenen (ohne zu warten) oder null
export const ebenenSofort = (teil) => (!ART[teil?.kategorie] ? null : teil.ki ? ebenenFuer(teil).fertig ?? null : cache.get(schluessel(teil))?.fertig ?? null);

export const alleVorbereiten = (teile) => Promise.all(teile.map((t) => ebenenFuer(t).catch(() => null)));
