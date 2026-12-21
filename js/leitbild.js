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
import { AW, AH, platzhalterMasken, avatarDaten, BUND_ANTEIL, BUND_BOGEN } from './avatar.js';
import { wert, korrigiert } from './steckbrief.js';

// Regel S (Schnitt-Steckbrief, 19.12.): Der beim Einlesen gemessene und ggf. per Chip korrigierte Steckbrief steuert
// das Leitbild. Bundhöhe gilt immer. Weite und Länge folgen der Messung aus dem Foto; nur wenn die Person einen
// Wert umgetippt hat, wird um das Verhältnis Soll/Gemessen umgerechnet (die Messung bleibt die Grundlage).
// Bundhöhe im Leitbild: Die KI setzt den Bund frei gemalt trotzdem immer an die natürliche Taille (19.12. getestet:
// tieferer Leitbild-Bund, Shorts darüber als Haut, eigene Maske – nichts davon hilft, die Maske verliert dazu die
// weite Form). Die echte Bundhöhe stellt deshalb Regel S7 nach der Anprobe her (avatar.js, hoseTiefer).
const BUND_HOEHE = { high: -0.03, mid: 0, low: 0.025 };
const BEIN_WEITE = { skinny: 0.75, gerade: 0.9, weit: 1.1, ausgestellt: 1.1, baggy: 1.25 };
const TOP_LAENGE = { crop: 0.75, normal: 1, lang: 1.25 };
// Länge am Körper (20.12.): Saum als Anteil der Strecke Schulter → Schritt der Figur. Gilt für jede Figur gleich.
// Kalibriert an der Standardfigur: ihr eigenes enges Tanktop endet bei 0,73 (Sophie: so soll ein normales Top sitzen).
export const TOP_ANTEIL = { crop: 0.42, nabel: 0.6, huefte: 0.75, po: 0.93 };
const TOP_WEITE = { eng: 0.95, normal: 1, oversized: 1.18 };
const AERMEL_LAENGE = { ohne: 0, kurz: 0.07, halb: 0.14, lang: 0.3 };  // getragen, in Bühnenhöhe
const umrechnen = (teil, merkmal, tabelle) => korrigiert(teil, merkmal)
  ? (tabelle[wert(teil, merkmal)] ?? 1) / (tabelle[teil.steckbrief.gemessen[merkmal]] || 1) : 1;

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
  const hueftBreite = (hr - hl) * sx, hueftMitte = ((hl + hr) / 2) * sx;
  // Regel S1: Bundhöhe. High Waist sitzt höher (Richtung Bauchnabel), Low Waist tiefer auf der Hüfte
  const bundY = sOben * sy + (BUND_HOEHE[wert(teil, 'bund')] ?? 0) * AH;

  // Hose so skalieren, dass ihr Bund so breit ist wie die Hüfte der Figur
  const f = hueftBreite / schnitt.bund;
  // Regel 4: lange Hosen bis zum Boden, Zehen schauen heraus
  const fu = figur.fuesse || { x: 43, b: 14, y: 95 };
  // Regel S3: Länge aus dem Steckbrief. Bodenlang = Regel 4; knöchellang endet über dem Fuß; kürzere nach Foto-Maßstab
  const laengeW = wert(teil, 'laenge');
  const lang = laengeW ? laengeW === 'boden' || laengeW === 'knoechel' : schnitt.laenge / schnitt.bund >= LANG_AB;
  const saumBoden = ((fu.y - (laengeW === 'knoechel' ? 5 : SAUM_UEBER_SOHLE)) / 100) * AH;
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
  const beinFaktor = umrechnen(teil, 'bein', BEIN_WEITE);
  // Schmalere Beine rücken zur Mitte (sonst bleibt am Schritt eine Kerbe)
  const startL = hueftMitte + (((sc[0]?.[0] ?? 0) + (sc[0]?.[1] ?? 0)) / 2 - mitteFoto) * f * Math.min(1, beinFaktor);
  const startR = hueftMitte + (((sc.at(-1)?.[0] ?? 0) + (sc.at(-1)?.[1] ?? 0)) / 2 - mitteFoto) * f * Math.min(1, beinFaktor);

  const um = leinwand(AW, AH), ug = um.getContext('2d', { willReadFrequently: true });
  ug.fillStyle = '#000';
  for (let y = so; y <= su; y++) {
    const Y = bundY + (y - so) * fy;
    if (Y > boden) break;
    const teile = stuecke(y);
    if (!teile.length) continue;
    if (y < schritt || teile.length < 2) {
      const l = teile[0][0], r = teile.at(-1)[1];
      // Regel S2 auch über dem Schritt: zum Schritt hin in die neue Beinweite übergehen, nie schmaler als die Hüfte
      const tl = Math.min(1, Math.max(0, (y - so) / Math.max(1, schritt - so)));
      const breit = Math.max(Math.min(hueftBreite, (r - l + 1) * f), (r - l + 1) * f * (1 + (beinFaktor - 1) * tl));
      const mx = hueftMitte + ((l + r) / 2 - mitteFoto) * f;
      ug.fillRect(mx - breit / 2, Y, breit, fy + 1);
    } else {
      const t = Math.min(1, (y - schritt) / Math.max(1, su - schritt));
      const [a, b] = [teile[0], teile.at(-1)];
      // Regel S2: umgetippte Beinform (ausgestellt: nach unten zunehmend weiter)
      const kb = beinFaktor * (wert(teil, 'bein') === 'ausgestellt' && korrigiert(teil, 'bein') ? 0.8 + 0.4 * t : 1);
      const wl = (a[1] - a[0] + 1) * f * kb, wr = (b[1] - b[0] + 1) * f * kb;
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

// ---------- Leitbild für Oberteile (19.12.) ----------
// Problem: Ein normales T-Shirt kam als Crop-Top heraus. Die KI liest die Länge schlecht aus dem flach gelegten Foto
// und orientiert sich am kurzen Platzhalter-Top der Figur.
// Lösung wie bei Hosen: Die Länge wird aus den Proportionen des Fotos gemessen (Länge : Körperbreite) und vor der
// Anprobe als schlichte Verlängerung in der Stofffarbe auf die Figur gelegt.
// Regeln:
//   O1. Maßstab: Flach gelegt ist ein Oberteil etwa 1,3-mal so breit wie der Körper von vorn (halber Umfang).
//       Gemessen wird die Breite unterhalb der Ärmel (45–80 % der Länge), Länge = Schulter bis Saum.
//   O2. Grenzen: höchstens bis kurz über den Schritt (längere Oberteile sind Kleider), und nur wenn das Oberteil
//       länger als das Platzhalter-Top ist. Crop-Tops bekommen kein Leitbild.
//   O3. Nur Form und Farbe, glatte Kanten, Arme und Hände der Figur bleiben vorne (wie bei Hosen).
//   O4. Die Fläche setzt in der Mitte des Platzhalter-Tops an (kein loser Kasten) und ist nie schmaler als der
//       Körper der Figur in dieser Höhe.
//   O5. Die Platzhalter-Shorts unter dem Saum werden hell, damit die KI Oberteil und Hose trennt.
//   O7. Ärmel hängen mit dem Arm: Flach gelegt stehen Ärmel waagerecht ab, getragen fallen sie mit der Schulter
//       nach unten. Die Ärmellänge wird im Foto gemessen (Ärmelkante von der Schulter bis zum Saum) und als
//       anliegender Ärmel über den Oberarm der Figur gelegt. Erst unterhalb des Ärmels kommt der nackte Arm.
// Kalibriert am 19.12. an Sophies Rückmeldung: 1,4 machte das schwarze T-Shirt einen Ticken zu lang (weit über
// die Hüfte), ein normales Shirt endet knapp über der Hüfte. Nur in kleinen Schritten ändern (±0,05 ≈ ±1 % Höhe).
const FLACH_ZU_VORN = 1.3;
const VORLAUF = 0.04;

export async function oberteilLeitbild(teil, figur = avatarDaten(), { kontrast = false } = {}) {
  const schnitt = await schnittMessen(teil.bild);
  const platz = await platzhalterMasken(figur);
  if (!schnitt || !platz) return null;
  const { masken, breite: mb, hoehe: mh } = platz;
  const sx = AW / mb, sy = AH / mh;
  const median = (a) => { const s = a.filter((v) => v > 0).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
  const spanne = (m, W, y) => { let l = -1, r = -1; for (let x = 0; x < W; x++) if (m[y * W + x]) { if (l < 0) l = x; r = x; } return [l, r]; };

  // Foto: Länge und Körperbreite unterhalb der Ärmel
  const { W: fw, maske: fm, oben: fo, unten: fu } = schnitt;
  const L = fu - fo;
  // Körperbreite = das mittlere zusammenhängende Stück der Zeile. Bei Langarm hängen die Ärmel daneben und
  // zählten sonst mit (Longsleeve wurde dadurch als Crop gelesen, 19.12.).
  const mitteFoto = (() => { let l = fw, r = -1; for (let y = fo; y < fu; y++) { const [a1, b1] = spanne(fm, fw, y); if (a1 >= 0) { l = Math.min(l, a1); r = Math.max(r, b1); } } return Math.round((l + r) / 2); })();
  const mittelSpanne = (y) => { const z = y * fw; if (!fm[z + mitteFoto]) return [-1, -1]; let l = mitteFoto, r = mitteFoto; while (l > 0 && fm[z + l - 1]) l--; while (r < fw - 1 && fm[z + r + 1]) r++; return [l, r]; };
  const mittelStueck = (y) => { const [l, r] = mittelSpanne(y); return r - l; };
  const koerperFoto = median(Array.from({ length: Math.round(L * 0.35) }, (_, k) => mittelStueck(fo + Math.round(L * 0.45) + k)));
  if (!koerperFoto) return null;

  // Figur: Platzhalter-Top (Schulter, Saum, Körperbreite, Mitte) und Schritt
  const top = masken['Upper-clothes'];
  if (!top) return null;
  let tO = -1, tU = -1;
  for (let y = 0; y < mh; y++) { let n = 0; for (let x = 0; x < mb; x++) n += top[y * mb + x]; if (n > 3) { if (tO < 0) tO = y; tU = y; } }
  if (tO < 0) return null;
  const tL = tU - tO;
  const zeilen = Array.from({ length: Math.round(tL * 0.35) }, (_, k) => spanne(top, mb, tO + Math.round(tL * 0.45) + k));
  const koerperFig = median(zeilen.map(([l, r]) => r - l)) * sx;
  const mitte = (median(zeilen.map(([l, r]) => l + r)) / 2) * sx;
  const hose = masken.Pants;
  let schritt = mh * 0.55;
  if (hose) { const xm = Math.round(mitte / sx); for (let y = mh - 1; y > 0; y--) if (hose[y * mb + xm]) { schritt = y; break; } }

  // Regel O1/O2: Saum auf der Bühne
  const f = (koerperFig * FLACH_ZU_VORN) / koerperFoto;
  const schulter = tO * sy;
  // Länge am Körper (20.12.): angetippte bzw. gemessene Länge statt Schätzung aus der Flachbreite (die täuscht bei
  // dehnbaren Teilen). Ohne Wert (sehr alte Teile) gilt die alte Schätzung (O1).
  const anteil = TOP_ANTEIL[wert(teil, 'laenge')];
  let saum = Math.min(anteil != null ? schulter + anteil * (schritt * sy - schulter) : schulter + L * f * umrechnen(teil, 'laenge', TOP_LAENGE), schritt * sy - AH * 0.012);
  // Regel O10 (21.12.): Ein Oberteil „Bis Hüfte“ oder „Über den Po“ wird über der Hose getragen und reicht immer
  // mindestens knapp unter die tiefste Stelle eines Low-Bunds (Mitte des Bogens, S9). Sonst blieb zwischen Saum und
  // tief sitzender Jeans ein flacher Hautstreifen (weißes T-Shirt + dunkle Jeans). Crop und Bis Nabel bleiben kurz.
  const mk = figur?.marken;
  if (anteil != null && ['huefte', 'po'].includes(wert(teil, 'laenge')) && mk?.taille != null && mk.schritt > mk.taille) {
    const lowMitte = (mk.taille + BUND_ANTEIL.low * (mk.schritt - mk.taille) + BUND_BOGEN.low / 2 + 0.6) / 100 * AH;
    saum = Math.min(Math.max(saum, lowMitte), schritt * sy - AH * 0.012);
  }
  // Die KI macht Oberteile etwas kürzer als das Leitbild (gemessen 19.12.: ca. 4 % der Höhe). Darum geht die Fläche
  // um VORLAUF über den Ziel-Saum hinaus; die fertige Ebene wird danach genau am Ziel-Saum abgeschnitten (O6).
  const flaecheBis = Math.min(saum + AH * VORLAUF, schritt * sy - AH * 0.005);
  const platzSaum = tU * sy;
  // Mit Länge am Körper wird immer bis zum Saum vorgegeben (die KI malt ohne Vorgabe gern ein Crop-Top, 6 Tests 20.12.),
  // kürzer als das Platzhalter-Top heißt Kürzen
  const verlaengern = anteil != null ? saum >= platzSaum - AH * 0.01 : saum >= platzSaum + AH * 0.01;
  const kuerzen = !verlaengern && (anteil != null || korrigiert(teil, 'laenge'));

  // Regel O7: Ärmel im Foto messen. Ärmelzeilen = mindestens 1,3-mal so breit wie der Körper (obere Hälfte); die breitere Brust eines Tanktops zählt nicht.
  let aermelEnde = -1, breitMax = 0;
  for (let y = fo; y < fo + L * 0.5; y++) {
    const [l, r] = spanne(fm, fw, y);
    if (l < 0) continue;
    if (r - l > koerperFoto * 1.3) { aermelEnde = y; breitMax = Math.max(breitMax, r - l); }
  }
  // Länge der Ärmelkante: von der Schulterecke (Körperrand oben) bis zum Ärmelsaum
  const aermelFoto = aermelEnde > fo ? Math.hypot(aermelEnde - fo, (breitMax - koerperFoto) / 2) : 0;
  let aermel = aermelFoto * f * 0.8;
  if (korrigiert(teil, 'aermel')) aermel = (AERMEL_LAENGE[wert(teil, 'aermel')] ?? 0) * AH;  // Regel S5   // getragen etwas kürzer als die flache Kante (Stoff liegt in der Achsel)
  // Regel O9 (19.12.): Nicht-schwarze Oberteile färben das ganze (schwarze) Platzhalter-Top ein. Sonst bleibt die schwarze
  // Brust stehen und die KI malt ein Shirt ÜBER einem Top (Adidas-Shirt: zerknittert, zwei Lagen, falscher Kragen).
  // gilt für jede Farbe, die sich deutlich vom schwarzen Platzhalter unterscheidet (auch Dunkelblau, Jeansweste)
  const [fr, fg2, fb] = schnitt.farbe;
  const hell = Math.hypot(fr - 30, fg2 - 30, fb - 30) > 35;
  if (!verlaengern && !kuerzen && !hell && aermel < AH * 0.02) return null;
  const weiteFaktor = umrechnen(teil, 'weite', TOP_WEITE);  // Regel S6

  // Verlängerung zeichnen: ab etwas über dem Platzhalter-Saum bis zum gemessenen Saum, Breite aus dem Foto
  const um = leinwand(AW, AH), ug = um.getContext('2d', { willReadFrequently: true });
  ug.fillStyle = '#000';
  // Körper der Figur je Zeile (Platzhalter-Top + Shorts, ohne Arme): Das Oberteil bedeckt ihn immer ganz
  const koerper = new Uint8Array(mb * mh);
  for (const k of ['Upper-clothes', 'Pants', 'Skirt', 'Belt']) { const m = masken[k]; if (m) for (let i = 0; i < koerper.length; i++) if (m[i]) koerper[i] = 1; }
  for (let Y = Math.round(schulter + (platzSaum - schulter) * 0.55); verlaengern && Y <= flaecheBis; Y++) {
    const yp = Math.min(fu, Math.round(fo + (Y - schulter) / f));
    let [l, r] = mittelSpanne(yp);   // ohne danebenhängende Ärmel
    // wo Ärmel und Körper sich berühren, wäre das Stück zu breit (Querstrich): auf Körperbreite begrenzen
    if (r - l > koerperFoto * 1.25) { const m = (l + r) / 2; l = m - koerperFoto / 2; r = m + koerperFoto / 2; }
    let links = l < 0 ? mitte : mitte - ((r - l) * f * weiteFaktor) / FLACH_ZU_VORN / 2, rechts = l < 0 ? mitte : mitte + ((r - l) * f * weiteFaktor) / FLACH_ZU_VORN / 2;
    const [kl, kr] = spanne(koerper, mb, Math.min(mh - 1, Math.round(Y / sy)));
    if (kl >= 0) { links = Math.min(links, kl * sx - 3); rechts = Math.max(rechts, (kr + 1) * sx + 3); }
    if (rechts > links) ug.fillRect(links, Y, rechts - links, 1.5);
  }
  if (hell) {
    const mk = leinwand(mb, mh), mkg = mk.getContext('2d'), md = mkg.createImageData(mb, mh);
    for (let i = 0; i < mb * mh; i++) if (top[i]) md.data[i * 4 + 3] = 255;
    mkg.putImageData(md, 0, 0);
    ug.filter = 'blur(1px)'; ug.drawImage(mk, 0, 0, AW, AH); ug.drawImage(mk, 0, 0, AW, AH); ug.filter = 'none';
  }
  // glätten
  const glatt = leinwand(AW, AH), gg = glatt.getContext('2d', { willReadFrequently: true });
  gg.filter = 'blur(3px)'; gg.drawImage(um, 0, 0); gg.filter = 'none';
  const a = gg.getImageData(0, 0, AW, AH);
  const [r0, g0, b0] = schnitt.farbe;
  for (let i = 0; i < AW * AH; i++) {
    const an = a.data[i * 4 + 3] > 128;
    const licht = 1.04 - 0.08 * Math.min(1, Math.max(0, (Math.floor(i / AW) - platzSaum) / Math.max(1, saum - platzSaum)));
    a.data[i * 4] = Math.min(255, r0 * licht); a.data[i * 4 + 1] = Math.min(255, g0 * licht); a.data[i * 4 + 2] = Math.min(255, b0 * licht);
    a.data[i * 4 + 3] = an ? 255 : 0;
  }
  gg.putImageData(a, 0, 0);

  const bild = await bildLaden(figur.url);
  const c = leinwand(AW, AH), g2 = c.getContext('2d');
  g2.drawImage(bild, 0, 0, AW, AH);
  g2.filter = 'blur(0.8px)'; g2.drawImage(glatt, 0, 0); g2.filter = 'none';
  // Ausschnitt frei (20.12.): Das eingefärbte Platzhalter-Top hat den Ausschnitt der Figur. Hat das Teil einen tieferen
  // Ausschnitt, malte die KI halb den einen, halb den anderen (Hautfleck unter dem Hals). Die KI kann Stoff gut
  // hinzumalen, aber schlecht wegnehmen. Darum bleibt die Halsgegend Haut, den Ausschnitt malt die KI aus dem Foto.
  if (hell) {
    const haut = figur?.koerper?.haut || [196, 152, 122];
    const hc = leinwand(AW, AH), hg = hc.getContext('2d');
    hg.fillStyle = `rgb(${haut[0]},${haut[1]},${haut[2]})`;
    hg.beginPath(); hg.ellipse(mitte, schulter, koerperFig * 0.34, (platzSaum - schulter) * 0.42, 0, 0, Math.PI * 2); hg.fill();
    hg.globalCompositeOperation = 'destination-in'; hg.drawImage(glatt, 0, 0);
    g2.filter = 'blur(3px)'; g2.drawImage(hc, 0, 0); g2.filter = 'none';
  }
  // Regel O7: anliegende Ärmel über die Oberarme
  const armeOben = new Uint8Array(mb * mh), armeUnten = new Uint8Array(mb * mh);
  for (const k of ['Left-arm', 'Right-arm']) {
    const m = masken[k]; if (!m) continue;
    let top = -1;
    for (let i = 0; i < mb * mh && top < 0; i++) if (m[i]) top = Math.floor(i / mb);
    const ende = top + aermel / sy;
    for (let i = 0; i < mb * mh; i++) if (m[i]) { if (Math.floor(i / mb) < ende) armeOben[i] = 1; else armeUnten[i] = 1; }
  }
  if (aermel > 0) {
    const ac = leinwand(mb, mh), acg = ac.getContext('2d');
    const acd = acg.createImageData(mb, mh);
    for (let i = 0; i < mb * mh; i++) if (armeOben[i]) { acd.data[i * 4] = r0; acd.data[i * 4 + 1] = g0; acd.data[i * 4 + 2] = b0; acd.data[i * 4 + 3] = 255; }
    acg.putImageData(acd, 0, 0);
    // Ärmel etwas weiter als der Arm (Stoff liegt locker an)
    g2.filter = 'blur(2px)';
    for (const [dx, dy] of [[-3, 0], [3, 0], [0, 0]]) g2.drawImage(ac, dx, dy, AW, AH);
    g2.filter = 'none';
  }
  // Test O5: Shorts unterhalb des Saums hell machen, damit die KI Oberteil und Hose klar unterscheidet
  if (kontrast && verlaengern) {
    const sh = leinwand(mb, mh), shg = sh.getContext('2d');
    const sd = shg.createImageData(mb, mh);
    // Gegenfarbe zum Oberteil (20.12.): fest Hellbeige war bei hellen Tops fast die Stofffarbe, Top und Shorts verliefen
    const [r0, g0, b0] = (fr + fg2 + fb) / 3 > 150 ? [95, 92, 88] : [205, 200, 192];
    for (const k of ['Pants', 'Skirt', 'Belt']) { const m = masken[k]; if (m) for (let i = 0; i < mb * mh; i++) if (m[i] && Math.floor(i / mb) * sy > flaecheBis) { sd.data[i * 4] = r0; sd.data[i * 4 + 1] = g0; sd.data[i * 4 + 2] = b0; sd.data[i * 4 + 3] = 255; } }
    shg.putImageData(sd, 0, 0);
    g2.filter = 'blur(1px)'; g2.drawImage(sh, 0, 0, AW, AH); g2.filter = 'none';
  }
  // Regel O3: Arme und Hände wieder nach vorn
  const arme = leinwand(mb, mh), ag = arme.getContext('2d');
  const ad = ag.createImageData(mb, mh);
  for (let i = 0; i < mb * mh; i++) if (armeUnten[i]) ad.data[i * 4 + 3] = 255;
  ag.putImageData(ad, 0, 0);
  const vorn = leinwand(AW, AH), vg = vorn.getContext('2d');
  vg.drawImage(bild, 0, 0, AW, AH);
  vg.globalCompositeOperation = 'destination-in';
  vg.filter = 'blur(1px)'; vg.drawImage(arme, 0, 0, AW, AH);
  g2.drawImage(vorn, 0, 0);
  return { url: c.toDataURL('image/jpeg', 0.93), schnitt: { saum: verlaengern || kuerzen ? saum / AH : null, aermel: aermel / AH, verhaeltnis: L / koerperFoto } };
}

// Regel O8 (Kleidungsfoto): Ärmel anlegen. Die KI übernimmt die Ärmelform vor allem aus dem Kleidungsfoto. Flach
// gelegt stehen Ärmel fast waagerecht ab, getragen fallen sie mit der Schulter. Darum werden die Ärmel im Foto vor
// der Anprobe um die Schulterecke nach unten gedreht. Oberteile ohne Ärmel (Tanktops) bleiben unverändert.
const AERMEL_WINKEL = 32;   // Grad nach unten
export async function aermelAnlegen(teilBild) {
  const schnitt = await schnittMessen(teilBild);
  if (!schnitt) return teilBild;
  const { W, H, maske, oben: fo, unten: fu } = schnitt;
  const L = fu - fo;
  const spanne = (y) => { let l = -1, r = -1; for (let x = 0; x < W; x++) if (maske[y * W + x]) { if (l < 0) l = x; r = x; } return [l, r]; };
  const median = (a) => { const s = a.filter((v) => v != null).sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const unterAermel = Array.from({ length: Math.round(L * 0.35) }, (_, k) => spanne(fo + Math.round(L * 0.45) + k));
  const koerper = median(unterAermel.map(([l, r]) => r - l));
  let aermelEnde = -1;
  for (let y = fo; y < fo + L * 0.5; y++) { const [l, r] = spanne(y); if (l >= 0 && r - l > koerper * 1.3) aermelEnde = y; }
  if (aermelEnde < 0) return teilBild;
  // Körperband: Breite knapp unter den Ärmeln (Brust)
  const brust = Array.from({ length: Math.max(1, Math.round(L * 0.06)) }, (_, k) => spanne(Math.min(fu, aermelEnde + Math.round(L * 0.03) + k)));
  const kl = median(brust.map(([l]) => l)), kr = median(brust.map(([, r]) => r));
  const unterkante = aermelEnde + Math.round(L * 0.05);
  const b = await bildLaden(teilBild);
  const rumpf = leinwand(W, H), rg = rumpf.getContext('2d');
  rg.drawImage(b, 0, 0);
  const seite = (links) => {
    const c = leinwand(W, H), g = c.getContext('2d');
    g.drawImage(b, 0, 0);
    const d = g.getImageData(0, 0, W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const drin = y <= unterkante && (links ? x < kl - 1 : x > kr + 1);
      if (!drin) d.data[(y * W + x) * 4 + 3] = 0;
    }
    g.putImageData(d, 0, 0);
    return c;
  };
  // Ärmel aus dem Rumpf entfernen
  const rd = rg.getImageData(0, 0, W, H);
  for (let y = 0; y <= unterkante; y++) for (let x = 0; x < W; x++) if (x < kl - 1 || x > kr + 1) rd.data[(y * W + x) * 4 + 3] = 0;
  rg.putImageData(rd, 0, 0);
  // mit Rand, damit gedrehte Ärmel nicht abgeschnitten werden
  const R = Math.round(Math.max(W, H) * 0.1);
  const aus = leinwand(W + 2 * R, H + 2 * R), ag = aus.getContext('2d');
  ag.translate(R, R);
  ag.drawImage(rumpf, 0, 0);
  const drehY = fo + L * 0.06, w = (AERMEL_WINKEL * Math.PI) / 180;
  for (const links of [true, false]) {
    ag.save();
    ag.translate(links ? kl : kr, drehY);
    ag.rotate(links ? -w : w);   // links gegen den Uhrzeigersinn = Ärmelende nach unten
    ag.translate(-(links ? kl : kr), -drehY);
    ag.drawImage(seite(links), 0, 0);
    ag.restore();
  }
  return aus.toDataURL('image/png');
}
