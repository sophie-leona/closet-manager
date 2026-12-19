// Leitbild für Hosen (Lösung A, 18.12.)
// Problem: Die Anprobe-KI kopiert gern die Form dessen, was die Person schon trägt („garment shape leakage“).
// Die Figur trägt enge Shorts und hat nackte Beine, deshalb wurde jede Hose schmal.
// Lösung: Vor der Anprobe bekommt die Figur einen schlichten Umriss der Hose in der echten Weite „angezogen“.
// Die KI übernimmt diese Form und malt die echte Hose (Stoff, Waschung, Details) aus dem Kleidungsfoto hinein.
//
// Schutzregeln, damit die KI den Umriss nicht zu wörtlich nimmt und nichts unsauber wird:
//   1. Nur die FORM kommt aus dem Leitbild: einfarbige Fläche in der Durchschnittsfarbe der Hose, mit sanftem
//      Licht von oben. Keine Nähte, Taschen oder Falten, alle Details kommen aus dem Kleidungsfoto.
//   2. Glatte Kanten: Der Umriss wird geglättet und symmetrisch gemacht (keine Knitter-Dellen vom Flachlegen).
//   3. Hände und Arme bleiben oben: Was die Figur vor der Hose hat (Hände, Arme), wird wieder darübergelegt.
//   4. Lange Hosen gehen immer bis zum Boden: Der Saum liegt über dem Fuß, nur die Zehen (bzw. die Schuhspitzen)
//      schauen heraus. Flach gelegt wirken weite Hosen oft kürzer, darum wird die Länge nicht aus dem Foto
//      übernommen, sondern auf den Boden gestreckt. Kurze Hosen (Shorts, 3/4) behalten ihre gemessene Länge.
//   6. Beine hängen gerade: Flach gelegt liegen die Hosenbeine gespreizt. Jedes Bein behält seine Breite,
//      wird aber vom Schritt aus zu den Füßen der Figur hin ausgerichtet (wie beim Stehen).
//   7. Zwei Beine, kein Rock: Die Beine überlappen sich nie (zwei Stoffröhren können nur aneinanderliegen),
//      und zwischen ihnen bleibt ein schmaler Spalt, der nach unten etwas breiter wird.
//   8. Stoff fällt von der Hüfte: Die Außenkante darf nach unten nur sanft breiter werden (keine Stufe an der
//      Hüfte, wenn die Hose flach gelegt direkt unter dem Bund ausladend liegt). Gilt nach außen, nie nach innen.
//   5. Reste fallen nicht auf: Weil die Fläche die Farbe der Hose hat, verschwindet ein übrig gebliebener
//      Rand im Ergebnis, statt als graue Kante zu stehen.
import { AW, AH, platzhalterMasken, avatarDaten } from './avatar.js';

const bildLaden = (src) => new Promise((ok, fehler) => { const b = new Image(); b.onload = () => ok(b); b.onerror = fehler; b.src = src; });
const leinwand = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

// Schnitt aus dem freigestellten Foto: Breite je Zeile, Bundbreite, Länge, Saumbreite
export async function schnittMessen(teilBild) {
  const b = await bildLaden(teilBild);
  const W = b.naturalWidth, H = b.naturalHeight;
  const c = leinwand(W, H), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(b, 0, 0);
  const d = g.getImageData(0, 0, W, H).data;
  const maske = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) maske[i] = d[i * 4 + 3] > 128 ? 1 : 0;
  let oben = -1, unten = -1;
  for (let y = 0; y < H; y++) { let n = 0; for (let x = 0; x < W; x++) n += maske[y * W + x]; if (n > W * 0.05) { if (oben < 0) oben = y; unten = y; } }
  if (oben < 0) return null;
  const zeile = (y) => { let l = -1, r = -1; for (let x = 0; x < W; x++) if (maske[y * W + x]) { if (l < 0) l = x; r = x; } return [l, r]; };
  const bundY = Math.round(oben + (unten - oben) * 0.03);
  const [bl, br] = zeile(bundY);
  const saumY = Math.round(unten - (unten - oben) * 0.02);
  const [sl, sr] = zeile(saumY);
  // Durchschnittsfarbe des Stoffs
  let r = 0, gr = 0, bl2 = 0, n = 0;
  for (let i = 0; i < W * H; i++) if (maske[i]) { r += d[i * 4]; gr += d[i * 4 + 1]; bl2 += d[i * 4 + 2]; n++; }
  return {
    W, H, maske, oben, unten,
    bund: br - bl, bundMitte: (bl + br) / 2,
    laenge: unten - oben,
    saum: sr - sl,
    farbe: [r / n, gr / n, bl2 / n],
    weite: (sr - sl) / Math.max(1, br - bl),          // > 1: nach unten weiter (weit, ausgestellt)
  };
}

// Ab diesem Verhältnis Länge : Bundbreite gilt eine Hose als lang (Shorts ≈ 0,7, 3/4-Hosen ≈ 1,6, lange ≥ 2).
const LANG_AB = 1.9;
// Wie weit der Saum langer Hosen über der Fußsohle endet (in % der Bildhöhe): deckt den Fuß, Zehen bleiben frei.
const SAUM_UEBER_SOHLE = 1.3;

// Baut das Leitbild: Figur + schlichter Hosen-Umriss in der echten Weite. Liefert eine JPEG-Daten-URL.
export async function hosenLeitbild(teil, figur = avatarDaten()) {
  const schnitt = await schnittMessen(teil.bild);
  const platz = await platzhalterMasken(figur);
  if (!schnitt || !platz) return null;
  const { masken, breite: mb, hoehe: mh } = platz;
  const sx = AW / mb, sy = AH / mh;

  // Wo sitzt der Bund der Figur? Oberkante und Breite der Platzhalter-Shorts
  const shorts = new Uint8Array(mb * mh);
  for (const k of ['Pants', 'Skirt', 'Belt']) { const m = masken[k]; if (m) for (let i = 0; i < shorts.length; i++) if (m[i]) shorts[i] = 1; }
  let sOben = -1;
  for (let y = 0; y < mh && sOben < 0; y++) for (let x = 0; x < mb; x++) if (shorts[y * mb + x]) { sOben = y; break; }
  if (sOben < 0) return null;
  const messY = Math.min(mh - 1, sOben + Math.round(mh * 0.02));
  let hl = mb, hr = -1;
  for (let x = 0; x < mb; x++) if (shorts[messY * mb + x]) { hl = Math.min(hl, x); hr = Math.max(hr, x); }
  const hueftBreite = (hr - hl) * sx, hueftMitte = ((hl + hr) / 2) * sx, bundY = sOben * sy;

  // Hose so skalieren, dass ihr Bund so breit ist wie die Hüfte der Figur
  const f = hueftBreite / schnitt.bund;
  // Regel 4: lange Hosen bis zum Boden, Zehen schauen heraus
  const fu = figur.fuesse || { x: 43, b: 14, y: 95 };
  const lang = schnitt.laenge / schnitt.bund >= LANG_AB;
  const saumBoden = ((fu.y - SAUM_UEBER_SOHLE) / 100) * AH;
  const fy = lang ? (saumBoden - bundY) / (schnitt.unten - schnitt.oben) : f;
  const boden = lang ? saumBoden + fy : ((fu.y - 2.5) / 100) * AH;
  const fussL = ((fu.x + fu.b * 0.25) / 100) * AW, fussR = ((fu.x + fu.b * 0.75) / 100) * AW;

  // Regel 6: Zeile für Zeile neu aufbauen. Über dem Schritt mittig, darunter zwei Beine zu den Füßen hin.
  const { W: sw, maske: sm, oben: so, unten: su } = schnitt;
  const stuecke = (y) => {
    const teile = []; let start = -1;
    for (let x = 0; x <= sw; x++) {
      const an = x < sw && sm[y * sw + x];
      if (an && start < 0) start = x;
      if (!an && start >= 0) { if (x - start > sw * 0.03) teile.push([start, x - 1]); start = -1; }
    }
    return teile;
  };
  let schritt = -1;
  for (let y = Math.round(so + (su - so) * 0.15); y <= su && schritt < 0; y++) if (stuecke(y).length >= 2) schritt = y;
  if (schritt < 0) schritt = Math.round(so + (su - so) * 0.35);
  const sc = stuecke(schritt);
  const mitteFoto = schnitt.bundMitte;
  // Beinmitten am Schritt (auf der Bühne) – von dort laufen sie zu den Füßen
  const startL = hueftMitte + (((sc[0]?.[0] ?? 0) + (sc[0]?.[1] ?? 0)) / 2 - mitteFoto) * f;
  const startR = hueftMitte + (((sc.at(-1)?.[0] ?? 0) + (sc.at(-1)?.[1] ?? 0)) / 2 - mitteFoto) * f;
  const um = leinwand(AW, AH), ug = um.getContext('2d', { willReadFrequently: true });
  ug.fillStyle = '#000';
  for (let y = so; y <= su; y++) {
    const Y = bundY + (y - so) * fy;
    if (Y > boden) break;
    const teile = stuecke(y);
    if (!teile.length) continue;
    if (y < schritt || teile.length < 2) {
      const l = teile[0][0], r = teile.at(-1)[1];
      ug.fillRect(hueftMitte + (l - mitteFoto) * f, Y, (r - l + 1) * f, fy + 1);
    } else {
      const t = Math.min(1, (y - schritt) / Math.max(1, su - schritt));
      const [a, b] = [teile[0], teile.at(-1)];
      const wl = (a[1] - a[0] + 1) * f, wr = (b[1] - b[0] + 1) * f;
      let cl = startL + (fussL - startL) * t, cr = startR + (fussR - startR) * t;
      // Regel 7: nicht überlappen, höchstens aneinanderliegen, dazu ein Spalt
      const spalt = AW * (0.004 + 0.018 * t);
      const noetig = (wl + wr) / 2 + spalt;
      if (cr - cl < noetig) { const m = (cl + cr) / 2; cl = m - noetig / 2; cr = m + noetig / 2; }
      ug.fillRect(cl - wl / 2, Y, wl, fy + 1);
      ug.fillRect(cr - wr / 2, Y, wr, fy + 1);
    }
  }

  // Regel 8: Außenkante darf je Zeile höchstens um STEIGUNG Pixel nach außen wandern
  {
    const STEIGUNG = 0.28;
    const roh = ug.getImageData(0, 0, AW, AH);
    const p = roh.data;
    let altL = null, altR = null;
    for (let y = 0; y < AH; y++) {
      let l = -1, r = -1;
      for (let x = 0; x < AW; x++) if (p[(y * AW + x) * 4 + 3] > 128) { if (l < 0) l = x; r = x; }
      if (l < 0) { continue; }
      // erst ab dem vollen Bund vergleichen (die obersten Zeilen sind nur angeschnitten)
      if (altL === null && r - l < hueftBreite * 0.8) continue;
      if (altL !== null) {
        const minL = altL - STEIGUNG, maxR = altR + STEIGUNG;
        if (l < minL) { for (let x = l; x < Math.floor(minL); x++) p[(y * AW + x) * 4 + 3] = 0; l = minL; }
        if (r > maxR) { for (let x = Math.ceil(maxR) + 1; x <= r; x++) p[(y * AW + x) * 4 + 3] = 0; r = maxR; }
      }
      altL = l; altR = r;
    }
    ug.putImageData(roh, 0, 0);
  }

  // Regel 2: glätten (weichzeichnen + Schwelle) und links/rechts angleichen
  const glatt = leinwand(AW, AH), gg = glatt.getContext('2d', { willReadFrequently: true });
  gg.filter = 'blur(3px)';
  gg.drawImage(um, 0, 0);
  gg.filter = 'none';
  const a = gg.getImageData(0, 0, AW, AH).data;
  const form = new Uint8Array(AW * AH);
  const mitte = Math.round(hueftMitte);
  for (let y = 0; y < AH; y++) for (let x = 0; x < AW; x++) {
    const spiegel = 2 * mitte - x;
    const v = a[(y * AW + x) * 4 + 3];
    const w = spiegel >= 0 && spiegel < AW ? a[(y * AW + spiegel) * 4 + 3] : v;
    form[y * AW + x] = (v + w) / 2 > 128 ? 1 : 0;
  }

  // Regel 1: einfarbige Fläche in der Stofffarbe, sanftes Licht von oben, weiche Kante
  const fl = leinwand(AW, AH), fg = fl.getContext('2d');
  const fd = fg.createImageData(AW, AH);
  const [r, g, b] = schnitt.farbe;
  for (let y = 0; y < AH; y++) {
    const licht = 1.06 - 0.12 * Math.min(1, Math.max(0, (y - bundY) / Math.max(1, boden - bundY)));
    for (let x = 0; x < AW; x++) {
      const i = y * AW + x;
      if (!form[i]) continue;
      fd.data[i * 4] = Math.min(255, r * licht); fd.data[i * 4 + 1] = Math.min(255, g * licht); fd.data[i * 4 + 2] = Math.min(255, b * licht);
      fd.data[i * 4 + 3] = 255;
    }
  }
  fg.putImageData(fd, 0, 0);

  // Figur + Fläche (mit 1 px weicher Kante)
  const bild = await bildLaden(figur.url);
  const c = leinwand(AW, AH), g2 = c.getContext('2d');
  g2.drawImage(bild, 0, 0, AW, AH);
  g2.filter = 'blur(0.8px)';
  g2.drawImage(fl, 0, 0);
  g2.filter = 'none';

  // Regel 3: Hände und Arme der Figur wieder obendrauf
  const arme = leinwand(mb, mh), ag = arme.getContext('2d');
  const ad = ag.createImageData(mb, mh);
  for (const k of ['Left-arm', 'Right-arm']) { const m = masken[k]; if (m) for (let i = 0; i < mb * mh; i++) if (m[i]) ad.data[i * 4 + 3] = 255; }
  ag.putImageData(ad, 0, 0);
  const oben = leinwand(AW, AH), og = oben.getContext('2d');
  og.drawImage(bild, 0, 0, AW, AH);
  og.globalCompositeOperation = 'destination-in';
  og.filter = 'blur(1px)';
  og.drawImage(arme, 0, 0, AW, AH);
  g2.drawImage(oben, 0, 0);

  return { url: c.toDataURL('image/jpeg', 0.93), schnitt: { weite: schnitt.weite, laenge: schnitt.laenge * fy / AH, lang } };
}
