// „Mein Foto": Statt der Puppe trägt dein eigenes Foto die Kleidung.
//   1. Du lädst einmal ein Ganzkörperfoto von dir hoch (eng anliegende Kleidung, frontal, ruhiger Hintergrund).
//   2. Jedes Teil wird EINMAL von der Anprobe-KI (FASHN VTON 1.5, Hugging Face) an dir angezogen.
//   3. Aus dem Ergebnis schneidet die Kleidungs-KI im Browser nur das Teil aus und speichert es als Ebene.
//   4. Beim Swipen werden nur noch fertige Ebenen übereinandergelegt: Foto → Hose → Oberteil → Schuhe. Das geht sofort.
// Gesicht, Haare, Haut und Licht kommen immer aus deinem Originalfoto, deshalb passen alle Ebenen genau zusammen.
import { metaLesen, metaSchreiben } from './speicher.js';
import { speichere } from './speicher.js';
import { hochladen, rufen, ergebnisLaden } from './hf.js';
import { kleidBlob, RAUM } from './anprobe.js';
import { erkennen, freistellMaske } from './ki.js';
import { app } from './zustand.js';
import { hosenLeitbild, oberteilLeitbild, aermelAnlegen } from './leitbild.js';
import { lokalVerfuegbar, lokalAnprobieren } from './lokal.js';
import { steckbriefSichern } from './steckbrief.js';

// Bühne: 2:3-Hochformat (so arbeitet die Anprobe-KI am besten)
export const AW = 768, AH = 1152;

// Welche Kategorie die KI wie anzieht und welche erkannten Bereiche danach zum Teil gehören
// platzhalter: Welche Kleidung der Figur das neue Teil ersetzt. Die Figur trägt sie nur, damit sie nicht nackt
// dasteht. Wo das neue Teil weniger bedeckt, kommt aus dem Anprobe-Bild Haut statt der alten Kleidung (Hautfüllung).
// Bei Hosen und Kleidern gehören auch die Beine der Figur dazu: Bei weiten Hosen sähe man sonst zwischen den
// Hosenbeinen die nackten Beine der Figur statt Hintergrund. Die Anprobe-KI hat dort das Richtige gemalt.
const OBEN = ['Upper-clothes', 'Dress'], UNTEN = ['Pants', 'Skirt', 'Belt', 'Left-leg', 'Right-leg'];
const ART = {
  // Oberteile: Die KI malt oft auch die Platzhalter-Shorts neu (z. B. höher, ohne Bauchstreifen). Darum gehören die
  // Shorts mit zur Füllung, sonst entsteht ohne Hose ein Bruch unter dem Saum. Diese Füllung liegt unter der der Hose.
  oberteile: { fashn: 'tops',       teile: ['Upper-clothes', 'Dress', 'Scarf'], platzhalter: [...OBEN, 'Pants', 'Skirt', 'Belt'] },
  jacken:    { fashn: 'tops',       teile: ['Upper-clothes', 'Dress', 'Scarf'], platzhalter: [...OBEN, 'Pants', 'Skirt', 'Belt'] },
  // frei: segmentation_free der Anprobe-KI. Getestet 18.12.: false macht Hosen noch enger und lässt Reste
  // der alten Kleidung stehen, deshalb überall true.
  // haende: Hände, die über dem Teil liegen, gehören mit in die Ebene (siehe Regel unten)
  // Hosen frei (die Maske verliert die weite Form); Bundhöhe über den Vorlauf im Leitbild (Regel 9)
  hosen:     { fashn: 'bottoms',    teile: ['Pants', 'Skirt', 'Belt'], platzhalter: UNTEN, haende: true },
  kleider:   { fashn: 'one-pieces', teile: ['Dress', 'Upper-clothes', 'Skirt', 'Pants', 'Belt'], platzhalter: [...OBEN, ...UNTEN], haende: true },
};
export const avatarKannAnziehen = (kategorie) => !!ART[kategorie];

let avatar = null;   // { id, url, fuesse: { x, y, b } in % }
export const avatarDaten = () => avatar;
export const avatarAktiv = () => !!avatar;

// Standardfigur: so startet die App, solange du kein eigenes Foto gesetzt hast.
// Schon freigestellt und auf Weiß (mit personAufWeiss erstellt). Neue Figur: Datei ersetzen und id hochzählen.
const STANDARD = { id: 'standard-3', url: 'bilder/standardfigur.jpg', fuesse: { x: 43.2, b: 13.8, y: 94.9 } };

export async function avatarLaden() {
  try {
    avatar = (await metaLesen('avatar')) || null;
    // neue Standardfigur einmal übernehmen (ersetzt auch ein älteres Test-Foto)
    if ((await metaLesen('standardfigur')) !== STANDARD.id) {
      let fuesse = STANDARD.fuesse;
      if (!fuesse) try { fuesse = await fuesseFinden(STANDARD.url); } catch (e) { console.warn('Füße nicht gefunden', e); }
      avatar = { ...STANDARD, fuesse };
      await metaSchreiben('avatar', avatar);
      await metaSchreiben('standardfigur', STANDARD.id);
    }
  } catch { avatar = null; }
  return avatar;
}

const bildLaden = (src) => new Promise((ok, fehler) => { const b = new Image(); b.crossOrigin = 'anonymous'; b.onload = () => ok(b); b.onerror = fehler; b.src = src; });
const leinwand = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

// Person freistellen und auf die 2:3-Bühne stellen: rein weißer Hintergrund, Figur mittig,
// immer gleich groß (Kopf bis Fuß 90 % der Höhe), damit Anprobe und Schuhe überall gleich sitzen.
// Liefert eine JPEG-Daten-URL.
export async function personAufWeiss(datei) {
  const adresse = URL.createObjectURL(datei);
  try {
    const b = await bildLaden(adresse);
    // Arbeitsgröße begrenzen (Arbeitsspeicher am Handy)
    const s = Math.min(1, 1600 / Math.max(b.naturalWidth, b.naturalHeight));
    const W = Math.round(b.naturalWidth * s), H = Math.round(b.naturalHeight * s);
    const quelle = leinwand(W, H), qg = quelle.getContext('2d', { willReadFrequently: true });
    qg.imageSmoothingQuality = 'high';
    qg.drawImage(b, 0, 0, W, H);
    const alpha = await freistellMaske(quelle);
    // Umriss der Person (sicher erkannte Pixel)
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (alpha[y * W + x] > 128) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (x1 < 0) throw new Error('Auf dem Foto wurde keine Person gefunden.');
    // Hintergrund durchsichtig machen
    const px = qg.getImageData(0, 0, W, H);
    for (let i = 0; i < W * H; i++) px.data[i * 4 + 3] = alpha[i];
    qg.putImageData(px, 0, 0);
    // auf Weiß setzen
    const c = leinwand(AW, AH), g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, AW, AH);
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    const f = Math.min((AH * 0.9) / bh, (AW * 0.94) / bw);
    const w = bw * f, h = bh * f;
    g.imageSmoothingQuality = 'high';
    g.drawImage(quelle, x0, y0, bw, bh, (AW - w) / 2, AH * 0.05, w, h);
    return c.toDataURL('image/jpeg', 0.92);
  } finally {
    URL.revokeObjectURL(adresse);
  }
}

// Eigenes Foto als Figur setzen: wird automatisch freigestellt und auf Weiß gestellt
export async function avatarSetzen(datei) {
  const url = await personAufWeiss(datei);
  let fuesse = null;
  try { fuesse = await fuesseFinden(url); } catch (e) { console.warn('Füße nicht gefunden', e); }
  avatar = { id: Date.now().toString(36), url, fuesse };
  await metaSchreiben('avatar', avatar);
  return avatar;
}

export async function avatarEntfernen() {
  avatar = null;
  await metaSchreiben('avatar', null);
}

// Wo stehen die Füße? (für die Schuhe, die die Anprobe-KI nicht anziehen kann)
async function fuesseFinden(url) {
  const { masken, breite, hoehe } = await erkennen(url);
  const namen = ['Left-shoe', 'Right-shoe', 'Left-leg', 'Right-leg'];
  let unten = -1;
  for (let y = hoehe - 1; y >= 0 && unten < 0; y--) {
    for (let x = 0; x < breite; x++) if (namen.some((n) => masken[n]?.[y * breite + x])) { unten = y; break; }
  }
  if (unten < 0) return null;
  const oben = Math.max(0, unten - Math.round(hoehe * 0.06));
  let l = breite, r = -1;
  for (let y = oben; y <= unten; y++) for (let x = 0; x < breite; x++) {
    if (namen.some((n) => masken[n]?.[y * breite + x])) { l = Math.min(l, x); r = Math.max(r, x); }
  }
  if (r < l) return null;
  return { x: (l / breite) * 100, b: ((r - l) / breite) * 100, y: ((unten + 1) / hoehe) * 100 };
}

// ---------- Ebenen ----------

// Eine Ebene gilt nur, solange Foto, Teil-Bild und Kategorie gleich sind
export function ebeneVon(teil) {
  const e = teil?.avatarEbene;
  if (!e || !avatar || e.avatar !== avatar.id || e.kategorie !== teil.kategorie || e.bildLaenge !== teil.bild.length) return null;
  return e;
}

// Warteschlange: immer nur ein Teil gleichzeitig (schont das Tageslimit und den Arbeitsspeicher)
const status = new Map();   // teil.id → Text
let kette = Promise.resolve();
export const avatarStatus = (id) => status.get(id) || null;
export const avatarBeschaeftigt = () => status.size > 0;

export function anziehenLassen(teil, melden = () => {}, { neu = false } = {}) {
  if (!avatar || !ART[teil.kategorie] || (!neu && ebeneVon(teil)) || status.has(teil.id)) return Promise.resolve(ebeneVon(teil));
  status.set(teil.id, 'wartet …');
  const auftrag = kette.then(() => ebeneErstellen(teil, (t) => { status.set(teil.id, t); melden(t); }));
  kette = auftrag.catch(() => {});
  return auftrag.finally(() => { status.delete(teil.id); app.neuZeichnen?.(); });
}

// Wurde die Ebene an der Figur mit einem anderen Schnitt-Steckbrief angezogen, als jetzt eingestellt ist?
export function schnittVeraltet(teil) {
  const e = ebeneVon(teil), sb = teil?.steckbrief;
  if (!e || !sb) return false;
  return JSON.stringify(e.steckbrief ?? sb.gemessen) !== JSON.stringify(sb.werte);
}
export const wirdAngezogen = (teil) => status.has(teil?.id);

async function ebeneErstellen(teil, melden) {
  const art = ART[teil.kategorie];
  // Schnitt-Steckbrief (steckbrief.js) steuert das Leitbild; ältere Teile werden hier nachgemessen
  try { await steckbriefSichern(teil); } catch (e) { console.warn('Steckbrief nicht gemessen', e); }
  const fuer = avatar;
  const was = teil.kategorie === 'hosen' ? 'Hose' : teil.kategorie === 'kleider' ? 'Kleid' : 'Oberteil';
  // Hosen: Die Figur bekommt vorher einen schlichten Umriss in der echten Weite (leitbild.js), sonst wird jede Hose eng
  let personUrl = fuer.url;
  if (teil.kategorie === 'hosen') {
    try { const lb = await hosenLeitbild(teil, fuer); if (lb) personUrl = lb.url; } catch (e) { console.warn('Leitbild übersprungen', e); }
  }
  // Oberteile: echte Länge aus den Proportionen des Fotos (sonst wird ein normales Shirt zum Crop-Top)
  let saum = null;
  if (teil.kategorie === 'oberteile' || teil.kategorie === 'jacken') {
    try {
      const lb = await oberteilLeitbild(teil, fuer, { kontrast: true });
      if (lb) { personUrl = lb.url; saum = lb.schnitt.saum; }
    } catch (e) { console.warn('Leitbild übersprungen', e); }
  }
  const person = await (await fetch(personUrl)).blob();
  // Regel O8: Ärmel im Kleidungsfoto nach unten drehen (getragen fallen sie mit der Schulter)
  let kleidTeil = teil;
  if (teil.kategorie === 'oberteile' || teil.kategorie === 'jacken') {
    // teil.aermelDrehen === false: Kappenärmel o. Ä., die das Drehen zerschneidet (Jeansweste 19.12.)
    if (teil.aermelDrehen !== false) try { kleidTeil = { ...teil, bild: await aermelAnlegen(teil.bild) }; } catch (e) { console.warn('Ärmel bleiben', e); }
  }
  const kleid = await kleidBlob(kleidTeil);
  let ergebnis;
  // Zuerst die lokale KI auf dem Mac (kein Tageslimit), sonst Hugging Face
  if (await lokalVerfuegbar()) {
    melden(`${was} wird an dir angezogen … (lokal auf dem Mac, etwa 5 Minuten)`);
    ergebnis = await lokalAnprobieren(person, kleid, { kategorie: art.fashn, frei: art.frei ?? true },
      (anteil) => melden(anteil == null ? `${was}: lokale KI startet …` : `${was} wird an dir angezogen … ${Math.round(anteil * 100)} %`));
  } else {
    melden(`${was} wird an dir angezogen … (etwa 30 Sekunden)`);
    const [p, k] = await Promise.all([hochladen(RAUM, person, 'person.jpg'), hochladen(RAUM, kleid, 'teil.jpg')]);
    const aus = await rufen(RAUM, '/try_on', [p, k, art.fashn, 'flat-lay', 50, 1.5, 42, art.frei ?? true],
      (t) => melden(t || `${was} wird an dir angezogen …`));
    ergebnis = await ergebnisLaden(aus[0]);
  }
  melden(`${was} wird ausgeschnitten …`);
  // Mit verlängertem Oberteil: Füllung = Top und Shorts, aber nur bis zum Saum. Darunter liegen die im Leitbild hell
  // gemachten Shorts (nicht übernehmen); darüber hat die KI neben dem Shirt Hintergrund/Arm gemalt (Regel „drüber“).
  const ebene = await ebeneAusErgebnis(ergebnis, teil.kategorie, await platzhalterMasken(fuer), saum ? { klassen: [...OBEN, 'Pants', 'Skirt', 'Belt'], bis: saum } : {});
  if (saum) Object.assign(ebene, await ebeneKappen(ebene, saum * 100));
  if (avatar?.id !== fuer.id) throw new Error('Dein Foto wurde inzwischen geändert.');
  melden(`${was}: Farbe wird angeglichen …`);
  try { Object.assign(ebene, await farbeAngleichen(ebene.url, teil.bild)); } catch (e) { console.warn('Farbangleich übersprungen', e); }
  if (teil.kategorie === 'oberteile' || teil.kategorie === 'jacken') ebene.saum = await saumMessen(ebene);
  if (teil.kategorie === 'hosen') ebene.bundOben = await bundMessen(ebene);
  if (teil.steckbrief) ebene.steckbrief = { ...teil.steckbrief.werte };
  teil.avatarEbene = { ...ebene, avatar: fuer.id, kategorie: teil.kategorie, bildLaenge: teil.bild.length };
  await speichere('teile', teil);
  return teil.avatarEbene;
}

// Aus dem fertigen Anprobe-Bild nur das Teil ausschneiden (durchsichtig, auf die Bühne bezogen).
// Liefert { url, x, y, b, h } – Lage in % der Bühne. Auch zum Testen mit vorhandenen Bildern nutzbar.
export async function ebeneAusErgebnis(blob, kategorie, platzhalter = null, { klassen = null, bis = null } = {}) {
  const art = ART[kategorie];
  const adresse = URL.createObjectURL(blob);
  try {
    const bild = await bildLaden(adresse);
    const c = leinwand(AW, AH), g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(bild, 0, 0, AW, AH);
    const { masken, breite, hoehe } = await erkennen(c.toDataURL('image/jpeg', 0.95));
    // Maske: alle Bereiche, die zum Teil gehören, einen Pixel ausgedehnt (kein heller Saum)
    const m = new Uint8Array(breite * hoehe);
    for (const name of art.teile) { const mk = masken[name]; if (mk) for (let i = 0; i < m.length; i++) if (mk[i]) m[i] = 1; }
    // Regel Hände: Hängen die Arme neben dem Körper, liegen die Hände oft über der Hose. Die Hosen-Ebene hätte dort
    // ein Loch in Handform, und weil die Hose breiter ist als der Körper der Figur, schiene daneben der weiße
    // Hintergrund durch (Delle). Darum:
    //   – Arme und Hände unterhalb des Bunds werden so, wie die Anprobe-KI sie gemalt hat, eine eigene Ebene
    //     „haende“. Sie liegt über aller Kleidung und bekommt keinen Farbangleich (sonst würden die Hände blau).
    //   – Lücken zwischen Hand und Stoff werden geschlossen und gehören zur Hose.
    //   – Der Bund ist die erste Zeile mit nennenswert Stoff (einzelne Fehlpixel weiter oben zählen nicht,
    //     sonst entstünden Doppel-Arme neben dem Oberteil).
    let haende = null;
    if (art.haende) {
      let bund = -1;
      for (let y = 0; y < hoehe && bund < 0; y++) {
        let n = 0; for (let x = 0; x < breite; x++) n += m[y * breite + x];
        if (n > breite * 0.05) bund = y;
      }
      if (bund >= 0) {
        const hand = new Uint8Array(m.length);
        for (const name of ['Left-arm', 'Right-arm']) {
          const mk = masken[name]; if (!mk) continue;
          for (let i = (bund + 2) * breite; i < m.length; i++) if (mk[i]) hand[i] = 1;
        }
        const alles = new Uint8Array(m);
        for (let i = 0; i < m.length; i++) if (hand[i]) alles[i] = 1;
        lueckenSchliessen(alles, breite, hoehe, Math.max(2, Math.round(breite / 150)));
        for (let i = 0; i < m.length; i++) m[i] = alles[i] && !hand[i] ? 1 : 0;
        haende = ausMaske(bild, hand, breite, hoehe, 1, 1.0);
      }
    }
    const gross = new Uint8Array(m);
    for (let y = 1; y < hoehe - 1; y++) for (let x = 1; x < breite - 1; x++) {
      const i = y * breite + x;
      if (!m[i] && (m[i - 1] || m[i + 1] || m[i - breite] || m[i + breite])) gross[i] = 1;
    }
    let anzahl = 0;
    for (const v of gross) anzahl += v;
    if (anzahl < breite * hoehe * 0.01) throw new Error('Die KI hat das Teil am Körper nicht gefunden. Versuch ein anderes Foto vom Teil.');
    const mc = leinwand(breite, hoehe), mg = mc.getContext('2d');
    const md = mg.createImageData(breite, hoehe);
    for (let i = 0; i < gross.length; i++) md.data[i * 4 + 3] = gross[i] ? 255 : 0;
    mg.putImageData(md, 0, 0);
    // Teil behalten, Rest durchsichtig, Kante weich
    g.globalCompositeOperation = 'destination-in';
    g.filter = 'blur(1.2px)';
    g.drawImage(mc, 0, 0, AW, AH);
    g.filter = 'none';
    g.globalCompositeOperation = 'source-over';
    // auf das Teil zuschneiden (spart Speicher)
    let x0 = breite, y0 = hoehe, x1 = -1, y1 = -1;
    for (let y = 0; y < hoehe; y++) for (let x = 0; x < breite; x++) if (gross[y * breite + x]) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    const sx = AW / breite, sy = AH / hoehe, rand = 3;
    const X = Math.max(0, Math.floor(x0 * sx) - rand), Y = Math.max(0, Math.floor(y0 * sy) - rand);
    const W = Math.min(AW, Math.ceil((x1 + 1) * sx) + rand) - X, H = Math.min(AH, Math.ceil((y1 + 1) * sy) + rand) - Y;
    const z = leinwand(W, H);
    z.getContext('2d').drawImage(c, X, Y, W, H, 0, 0, W, H);
    const fuellung = platzhalter ? fuellungAus(bild, platzhalter, klassen || art.platzhalter, bis) : null;
    return { url: z.toDataURL('image/png'), x: (X / AW) * 100, y: (Y / AH) * 100, b: (W / AW) * 100, h: (H / AH) * 100, fuellung, haende };
  } finally {
    URL.revokeObjectURL(adresse);
  }
}

// Einen Bereich (Maske in Erkennungsgröße) aus dem Bild ausschneiden: um `ausdehnen` Pixel größer, Kante weich
function ausMaske(bild, maske, breite, hoehe, ausdehnen = 0, weich = 1.2) {
  let m = maske;
  for (let k = 0; k < ausdehnen; k++) {
    const neu = new Uint8Array(m);
    for (let y = 1; y < hoehe - 1; y++) for (let x = 1; x < breite - 1; x++) {
      const i = y * breite + x;
      if (!m[i] && (m[i - 1] || m[i + 1] || m[i - breite] || m[i + breite])) neu[i] = 1;
    }
    m = neu;
  }
  let x0 = breite, y0 = hoehe, x1 = -1, y1 = -1;
  for (let y = 0; y < hoehe; y++) for (let x = 0; x < breite; x++) if (m[y * breite + x]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const mc = leinwand(breite, hoehe), mg = mc.getContext('2d');
  const md = mg.createImageData(breite, hoehe);
  for (let i = 0; i < m.length; i++) md.data[i * 4 + 3] = m[i] ? 255 : 0;
  mg.putImageData(md, 0, 0);
  const c = leinwand(AW, AH), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(bild, 0, 0, AW, AH);
  g.globalCompositeOperation = 'destination-in';
  g.filter = `blur(${weich}px)`;
  g.drawImage(mc, 0, 0, AW, AH);
  const sx = AW / breite, sy = AH / hoehe, r = 3;
  const X = Math.max(0, Math.floor(x0 * sx) - r), Y = Math.max(0, Math.floor(y0 * sy) - r);
  const W = Math.min(AW, Math.ceil((x1 + 1) * sx) + r) - X, H = Math.min(AH, Math.ceil((y1 + 1) * sy) + r) - Y;
  const z = leinwand(W, H);
  z.getContext('2d').drawImage(c, X, Y, W, H, 0, 0, W, H);
  return { url: z.toDataURL('image/png'), x: (X / AW) * 100, y: (Y / AH) * 100, b: (W / AW) * 100, h: (H / AH) * 100 };
}

// Regel O6: Eine Oberteil-Ebene endet am gemessenen Saum (in % der Bühne). Bei gleicher Farbe von Oberteil und
// Platzhalter-Shorts (Schwarz auf Schwarz) zählt die Erkennung sonst die Shorts zum Oberteil, und es hängt bis
// in den Schritt. Die Kante wird über wenige Pixel weich ausgeblendet.
export async function ebeneKappen(ebene, untenProzent) {
  const b = await bildLaden(ebene.url);
  const c = leinwand(b.naturalWidth, b.naturalHeight), g = c.getContext('2d');
  g.drawImage(b, 0, 0);
  const grenze = ((untenProzent - ebene.y) / ebene.h) * c.height;
  if (grenze >= c.height) return {};
  const weich = 6;
  const v = g.createLinearGradient(0, grenze - weich, 0, grenze);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,1)');
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = v; g.fillRect(0, grenze - weich, c.width, weich);
  g.fillStyle = '#000'; g.fillRect(0, grenze, c.width, c.height - grenze);
  const neu = leinwand(c.width, Math.max(1, Math.ceil(grenze)));
  neu.getContext('2d').drawImage(c, 0, 0);
  return { url: neu.toDataURL('image/png'), h: ebene.h * (neu.height / c.height) };
}

// Kleine Lücken in einer Maske schließen (ausdehnen, dann wieder schrumpfen), r = Radius in Pixeln
function lueckenSchliessen(m, b, h, r) {
  const schritt = (quelle, wert) => {
    const ziel = new Uint8Array(quelle);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < b - 1; x++) {
      const i = y * b + x;
      if (quelle[i] !== wert && (quelle[i - 1] === wert || quelle[i + 1] === wert || quelle[i - b] === wert || quelle[i + b] === wert)) ziel[i] = wert;
    }
    return ziel;
  };
  let a = m;
  for (let k = 0; k < r; k++) a = schritt(a, 1);
  for (let k = 0; k < r; k++) a = schritt(a, 0);
  m.set(a);
}

// ---------- Hautfüllung ----------

// Wo trägt die Figur ihre Platzhalter-Kleidung? Einmal je Figur erkannt und gemerkt.
const platzhalterCache = new Map();
export function platzhalterMasken(fuer = avatar) {
  if (!fuer) return Promise.resolve(null);
  if (!platzhalterCache.has(fuer.id)) {
    const auftrag = erkennen(fuer.url).catch((e) => { console.warn('Platzhalter nicht erkannt', e); platzhalterCache.delete(fuer.id); return null; });
    platzhalterCache.set(fuer.id, auftrag);
  }
  return platzhalterCache.get(fuer.id);
}

// Aus dem Anprobe-Bild den ganzen Bereich der alten Platzhalter-Kleidung nehmen (etwas größer, weiche Kante).
// Dort hat die KI entweder das neue Teil oder Haut gemalt. Diese Ebene liegt UNTER aller Kleidung.
function fuellungAus(bild, platzhalter, klassen, bis = null) {
  const { masken, breite, hoehe } = platzhalter;
  const m = new Uint8Array(breite * hoehe);
  for (const name of klassen) { const mk = masken[name]; if (mk) for (let i = 0; i < m.length; i++) if (mk[i]) m[i] = 1; }
  // Lücken zwischen den Bereichen schließen (z. B. der Bauchstreifen zwischen Platzhalter-Top und -Shorts)
  lueckenSchliessen(m, breite, hoehe, Math.max(3, Math.round(breite / 50)));
  if (bis != null) m.fill(0, Math.max(0, Math.round(bis * hoehe)) * breite);
  // um 3 Pixel ausdehnen, damit kein dunkler Saum der alten Kleidung bleibt
  let rand = m;
  for (let schritt = 0; schritt < 3; schritt++) {
    const neu = new Uint8Array(rand);
    for (let y = 1; y < hoehe - 1; y++) for (let x = 1; x < breite - 1; x++) {
      const i = y * breite + x;
      if (!rand[i] && (rand[i - 1] || rand[i + 1] || rand[i - breite] || rand[i + breite])) neu[i] = 1;
    }
    rand = neu;
  }
  let x0 = breite, y0 = hoehe, x1 = -1, y1 = -1;
  for (let y = 0; y < hoehe; y++) for (let x = 0; x < breite; x++) if (rand[y * breite + x]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const mc = leinwand(breite, hoehe), mg = mc.getContext('2d');
  const md = mg.createImageData(breite, hoehe);
  for (let i = 0; i < rand.length; i++) md.data[i * 4 + 3] = rand[i] ? 255 : 0;
  mg.putImageData(md, 0, 0);
  const c = leinwand(AW, AH), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(bild, 0, 0, AW, AH);
  g.globalCompositeOperation = 'destination-in';
  g.filter = 'blur(1.5px)';
  g.drawImage(mc, 0, 0, AW, AH);
  const sx = AW / breite, sy = AH / hoehe, r = 4;
  const X = Math.max(0, Math.floor(x0 * sx) - r), Y = Math.max(0, Math.floor(y0 * sy) - r);
  const W = Math.min(AW, Math.ceil((x1 + 1) * sx) + r) - X, H = Math.min(AH, Math.ceil((y1 + 1) * sy) + r) - Y;
  const z = leinwand(W, H);
  z.getContext('2d').drawImage(c, X, Y, W, H, 0, 0, W, H);
  return { url: z.toDataURL('image/png'), x: (X / AW) * 100, y: (Y / AH) * 100, b: (W / AW) * 100, h: (H / AH) * 100 };
}

// ---------- Farbangleich ----------
// Die Anprobe-KI macht Farben oft heller und gleichmäßiger (hellgrau → weiß, Jeans blasser).
// Hier wird die fertige Ebene an die Farbe aus dem Foto des Teils angeglichen (im Lab-Farbraum):
// Mittelwert von Helligkeit und Farbton wird übernommen, der Kontrast nur zum Teil.
// Licht, Schatten und Falten aus der Anprobe bleiben dabei erhalten.
export const FARB_VERSION = 2;
// struktur: wie viel der feinen Stoffstruktur (Melierung, Denim-Körnung) aus dem Foto wieder hinzukommt
const ANGLEICH = { helligkeit: 1, farbe: 0.9, kontrast: 0.5, struktur: 0.9 };

const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const gam = (v) => { v = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055; return Math.max(0, Math.min(255, Math.round(v * 255))); };
const fLab = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
const fInv = (t) => (t > 0.206893 ? t * t * t : (t - 16 / 116) / 7.787);
function zuLab(r, g, b) {
  r = lin(r); g = lin(g); b = lin(b);
  const x = fLab((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = fLab(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = fLab((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
function vonLab(L, A, B) {
  const y = (L + 16) / 116, x = A / 500 + y, z = y - B / 200;
  const X = fInv(x) * 0.95047, Y = fInv(y), Z = fInv(z) * 1.08883;
  return [gam(3.2406 * X - 1.5372 * Y - 0.4986 * Z), gam(-0.9689 * X + 1.8758 * Y + 0.0415 * Z), gam(0.0557 * X - 0.204 * Y + 1.057 * Z)];
}
// Feine Struktur: wie stark schwankt die Helligkeit von Pixel zu Nachbar (ohne große Schatten/Falten)
function feinStruktur(daten) {
  const { width: W, height: H, data: d } = daten;
  const L = new Float32Array(W * H), ok = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) { L[i] = zuLab(d[i * 4], d[i * 4 + 1], d[i * 4 + 2])[0]; ok[i] = d[i * 4 + 3] >= 250 ? 1 : 0; }
  let summe = 0, n = 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (!ok[i] || !ok[i - 1] || !ok[i + 1] || !ok[i - W] || !ok[i + W]) continue;
    const v = L[i] - (L[i - 1] + L[i + 1] + L[i - W] + L[i + W]) / 4;
    summe += v * v; n++;
  }
  return n > 100 ? Math.sqrt(summe / n) : 0;
}
// Mittelwert und Streuung je Lab-Kanal über alle deckenden Pixel
function labWerte(daten) {
  const d = daten.data, summe = [0, 0, 0], quadrat = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 200) continue;
    const lab = zuLab(d[i], d[i + 1], d[i + 2]);
    for (let k = 0; k < 3; k++) { summe[k] += lab[k]; quadrat[k] += lab[k] * lab[k]; }
    n++;
  }
  if (n < 100) return null;
  const mittel = summe.map((v) => v / n);
  return { mittel, streuung: quadrat.map((v, k) => Math.sqrt(Math.max(0, v / n - mittel[k] ** 2))) };
}
async function pixel(url, max = 512) {
  const b = await bildLaden(url);
  const f = Math.min(1, max / Math.max(b.naturalWidth, b.naturalHeight));
  const c = leinwand(Math.round(b.naturalWidth * f), Math.round(b.naturalHeight * f));
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(b, 0, 0, c.width, c.height);
  return { c, g, daten: g.getImageData(0, 0, c.width, c.height) };
}

// Liefert { url, urlRoh, farbangleich } – urlRoh ist die unveränderte Ebene (zum späteren Neu-Angleichen)
export async function farbeAngleichen(ebenenUrl, teilBildUrl) {
  const { c, g, daten } = await pixel(ebenenUrl, 4096);
  // Foto des Teils etwa auf die Größe der Ebene bringen, damit die Struktur vergleichbar ist
  const foto = (await pixel(teilBildUrl, Math.max(c.width, c.height))).daten;
  const ziel = labWerte(foto);
  const ist = labWerte(daten);
  const fehlt = Math.sqrt(Math.max(0, feinStruktur(foto) ** 2 - feinStruktur(daten) ** 2)) * ANGLEICH.struktur;
  if (!ziel || !ist) return { url: ebenenUrl, urlRoh: ebenenUrl, farbangleich: FARB_VERSION };
  const staerke = [ANGLEICH.helligkeit, ANGLEICH.farbe, ANGLEICH.farbe];
  const faktor = [0, 1, 2].map((k) => {
    const voll = ist.streuung[k] > 0.5 ? ziel.streuung[k] / ist.streuung[k] : 1;
    return 1 + (Math.min(2, Math.max(0.5, voll)) - 1) * ANGLEICH.kontrast;
  });
  const d = daten.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const lab = zuLab(d[i], d[i + 1], d[i + 2]);
    for (let k = 0; k < 3; k++) {
      const mitte = ist.mittel[k] + (ziel.mittel[k] - ist.mittel[k]) * staerke[k];
      lab[k] = mitte + (lab[k] - ist.mittel[k]) * faktor[k];
    }
    // fehlende Stoffstruktur als feines Korn zurückgeben (Melierung, Denim)
    if (fehlt > 0) lab[0] += (Math.random() + Math.random() + Math.random() - 1.5) * 2 * fehlt;
    lab[0] = Math.max(0, Math.min(100, lab[0]));
    const [r, gr, b] = vonLab(...lab);
    d[i] = r; d[i + 1] = gr; d[i + 2] = b;
  }
  g.putImageData(daten, 0, 0);
  return { url: c.toDataURL('image/png'), urlRoh: ebenenUrl, farbangleich: FARB_VERSION };
}

// Schon angezogene Teile einmal nachträglich angleichen (kostet keine Anprobe)
// Regel S7 (19.12.): Die KI malt den Bund frei immer an die natürliche Taille (37–38 %), jede Hose wirkte High Waist.
// Lösung: Das Stück zwischen Taille und Soll-Bund wird herausgeschnitten. Nur der Bund-Streifen (Knopf, Schlaufen)
// wandert nach unten und wird auf die Breite der Hose darunter gezogen; alles darunter bleibt unverändert
// (so liegen Hüfte und Hand-Aussparungen weiter genau an der Figur).
// Verworfen: ganze Hose stauchen (Taillen-Partie lag nicht an der Hüfte an, Risse unter den Händen), Leitbild-Bund
// tiefer / Shorts als Haut (KI ignoriert es), Maskenmodus (weite Form geht verloren).
// Soll-Bund in % der Bühnenhöhe relativ zur Oberkante der Platzhalter-Shorts (Mid leicht darunter, Sophie 19.12.)
export const BUND_ZIEL = { high: -1.2, mid: 1.8, low: 4.3 };
const BUND_STREIFEN = 2.4;   // Höhe des Bund-Streifens in % der Bühne

function bundZiel(teil) {
  if (avatar?.shortsOben == null) return null;
  return +(avatar.shortsOben + (BUND_ZIEL[teil.steckbrief?.werte?.bund] ?? BUND_ZIEL.mid)).toFixed(2);
}

export function hoseAnzeige(teil) {
  const e = ebeneVon(teil);
  if (!e || teil.kategorie !== 'hosen') return e;
  const ziel = bundZiel(teil);
  if (ziel == null) return e;
  if (e.tief?.ziel === ziel) return { ...e, ...e.tief.lage, url: e.tief.url };
  // noch nicht berechnet: im Hintergrund nachholen und dann neu zeichnen
  if (!tiefLaeuft.has(teil.id)) {
    tiefLaeuft.add(teil.id);
    hoseTiefer(e, ziel).then(async (t) => { e.tief = t; await speichere('teile', teil); app.neuZeichnen?.(); })
      .catch((f) => console.warn('Bund nicht versetzt', f)).finally(() => tiefLaeuft.delete(teil.id));
  }
  return e;
}
const tiefLaeuft = new Set();

// Regel S8 (19.12.): Bauchhaut zwischen Oberteil-Saum und tiefer gesetztem Bund.
// Seit S7 liegt dort weder Hose noch Oberteil: man sah den schwarzen Platzhalter bzw. die von der KI gemalte Taille.
// Die KI malt an dieser Stelle nie Haut (sie zieht Hosen immer bis zur Taille). Darum wird die Haut einmal je Figur
// erzeugt: Farbverlauf quer über den Körper, genommen aus einer Zeile der Oberschenkel knapp unter den Shorts
// (gleiches Licht, Seiten dunkler als die Mitte), auf die Körperbreite jeder Zeile gezogen.
let bauchCache = null;
export function bauchHaut() {
  if (!avatar || avatar.shortsOben == null) return null;
  if (bauchCache?.id === avatar.id) return bauchCache.wert;
  bauchCache = { id: avatar.id, wert: null };
  const fuer = avatar;
  (async () => {
    const p = await platzhalterMasken(fuer);
    const { masken, breite: mb, hoehe: mh } = p;
    const koerper = new Uint8Array(mb * mh);
    for (const k of ['Upper-clothes', 'Pants', 'Skirt', 'Belt']) { const m = masken[k]; if (m) for (let i = 0; i < koerper.length; i++) if (m[i]) koerper[i] = 1; }
    const beine = new Uint8Array(mb * mh);
    for (const k of ['Left-leg', 'Right-leg']) { const m = masken[k]; if (m) for (let i = 0; i < beine.length; i++) if (m[i]) beine[i] = 1; }
    const spanne = (m, y) => { let l = -1, r = -1; for (let x = 0; x < mb; x++) if (m[y * mb + x]) { if (l < 0) l = x; r = x; } return [l, r]; };
    // Unterkante der Shorts, dann 4 % tiefer die Oberschenkel-Zeile
    let shortsUnten = -1;
    const pm = masken.Pants;
    for (let y = mh - 1; y >= 0 && shortsUnten < 0; y--) for (let x = 0; x < mb; x++) if (pm?.[y * mb + x]) { shortsUnten = y; break; }
    const yB = Math.min(mh - 1, shortsUnten + Math.round(mh * 0.04));
    const bild = await bildLaden(fuer.url);
    const q = leinwand(mb, mh), qg = q.getContext('2d', { willReadFrequently: true });
    qg.drawImage(bild, 0, 0, mb, mh);
    const d = qg.getImageData(0, 0, mb, mh).data;
    // Farbprofil über die Beine (5 Zeilen gemittelt), die Lücke zwischen den Beinen wird überbrückt
    const [bl, br] = spanne(beine, yB);
    if (bl < 0) return;
    const prof = [];
    for (let x = bl; x <= br; x++) {
      let n = 0, rr = 0, gg = 0, bb = 0;
      for (let y = yB - 2; y <= yB + 2; y++) { const i = y * mb + x; if (beine[i]) { rr += d[i * 4]; gg += d[i * 4 + 1]; bb += d[i * 4 + 2]; n++; } }
      prof.push(n ? [rr / n, gg / n, bb / n] : null);
    }
    for (let k = 0; k < prof.length; k++) if (!prof[k]) {
      let a = k - 1; while (a >= 0 && !prof[a]) a--;
      let z = k + 1; while (z < prof.length && !prof[z]) z++;
      const A = prof[a] ?? prof[z], Z = prof[z] ?? prof[a], t = (k - a) / Math.max(1, z - a);
      prof[k] = A.map((v, j) => v + (Z[j] - v) * t);
    }
    // Bauch: von 10 % über bis 8 % unter der Shorts-Oberkante, jede Zeile auf die Körperbreite (etwas schmaler)
    const y0 = Math.max(0, Math.round(((fuer.shortsOben - 10) / 100) * mh)), y1 = Math.min(mh - 1, Math.round(((fuer.shortsOben + 8) / 100) * mh));
    const out = leinwand(mb, mh), og = out.getContext('2d'), od = og.createImageData(mb, mh);
    for (let y = y0; y <= y1; y++) {
      const [l, r] = spanne(koerper, y);
      if (l < 0) continue;
      for (let x = l + 1; x < r; x++) {
        const c = prof[Math.round(((x - l) / (r - l)) * (prof.length - 1))];
        const i = (y * mb + x) * 4;
        // Bauch liegt im Licht etwas heller als die Oberschenkel
        od.data[i] = Math.min(255, c[0] * 1.08); od.data[i + 1] = Math.min(255, c[1] * 1.08); od.data[i + 2] = Math.min(255, c[2] * 1.08); od.data[i + 3] = 255;
      }
    }
    og.putImageData(od, 0, 0);
    const c = leinwand(AW, AH), g = c.getContext('2d');
    g.filter = 'blur(2px)'; g.drawImage(out, 0, 0, AW, AH); g.filter = 'none';
    if (avatar?.id !== fuer.id) return;
    bauchCache = { id: fuer.id, wert: { url: c.toDataURL('image/png'), x: 0, y: 0, b: 100, h: 100 } };
    app.neuZeichnen?.();
  })().catch((f) => console.warn('Bauchhaut fehlt', f));
  return null;
}

export async function hoseTiefer(e, ziel) {
  const bund = e.bundOben ?? await bundMessen(e);
  if (ziel <= bund + 0.3) return { ziel, url: e.url, lage: {} };
  const b = await bildLaden(e.url);
  const W = b.naturalWidth, H = b.naturalHeight;
  const py = (prozent) => Math.round(((prozent - e.y) / e.h) * H);   // Bühnen-% → Pixelzeile der Ebene
  const quelle = leinwand(W, H), qg = quelle.getContext('2d', { willReadFrequently: true });
  qg.drawImage(b, 0, 0);
  const d = qg.getImageData(0, 0, W, H).data;
  const spanne = (y) => { let l = -1, r = -1; for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 128) { if (l < 0) l = x; r = x; } return [l, r]; };
  const b0 = py(bund), bs = Math.max(4, py(bund + BUND_STREIFEN) - b0), z = py(ziel);
  // Breite des Streifens (Mitte des Bunds) und der Hose direkt unter dem neuen Bund
  const [sl, sr] = spanne(Math.min(H - 1, b0 + Math.round(bs / 2)));
  const [zl, zr] = spanne(Math.min(H - 1, z + bs + 2));
  const neu = leinwand(W, H - z), ng = neu.getContext('2d');
  // unverändert: alles ab neuem Bund + Streifenhöhe
  ng.drawImage(quelle, 0, z + bs, W, H - z - bs, 0, bs, W, H - z - bs);
  // Bund-Streifen auf die Breite darunter ziehen; er reicht etwas weiter nach unten und blendet dort weich aus
  // (sonst sieht man an der Nahtstelle eine Helligkeitskante)
  const weich = Math.max(3, Math.round(bs * 0.6)), hs = Math.min(bs + weich, H - b0);
  const streifen = leinwand(W, hs), sg = streifen.getContext('2d');
  if (sl >= 0 && zl >= 0) sg.drawImage(quelle, sl, b0, sr - sl + 1, hs, zl, 0, zr - zl + 1, hs);
  else sg.drawImage(quelle, 0, b0, W, hs, 0, 0, W, hs);
  const maske = leinwand(W, hs), mg = maske.getContext('2d');
  const verlauf = mg.createLinearGradient(0, bs - 1, 0, hs);
  verlauf.addColorStop(0, 'rgba(0,0,0,1)'); verlauf.addColorStop(1, 'rgba(0,0,0,0)');
  mg.fillStyle = '#000'; mg.fillRect(0, 0, W, bs - 1);
  mg.fillStyle = verlauf; mg.fillRect(0, bs - 1, W, hs - bs + 1);
  sg.globalCompositeOperation = 'destination-in';
  sg.drawImage(maske, 0, 0);
  ng.clearRect(0, 0, W, bs);
  ng.drawImage(streifen, 0, 0);
  const yNeu = e.y + (z / H) * e.h;
  return { ziel, url: neu.toDataURL('image/png'), lage: { y: yNeu, h: e.y + e.h - yNeu } };
}

// Oberkante des Bunds einer fertigen Hose (in % der Bühne): erste Zeile, in der die mittlere Hälfte überwiegend deckt
export async function bundMessen(ebene) {
  const b = await bildLaden(ebene.url);
  const W = b.naturalWidth, H = b.naturalHeight;
  const c = leinwand(W, H), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(b, 0, 0);
  const d = g.getImageData(0, 0, W, H).data;
  const x0 = Math.round(W / 4), x1 = Math.round((3 * W) / 4);
  for (let y = 0; y < H; y++) {
    let n = 0;
    for (let x = x0; x < x1; x++) if (d[(y * W + x) * 4 + 3] > 128) n++;
    if (n > (x1 - x0) * 0.35) return ebene.y + (y / H) * ebene.h;
  }
  return ebene.y;
}

// Echter Saum eines Oberteils (in % der Bühne): tiefste deckende Zeile im mittleren Drittel, als Median der Spalten.
// Der Bildausschnitt selbst reicht oft durch einzelne Fehlpixel tiefer und taugt nicht als Grenze.
export async function saumMessen(ebene) {
  const b = await bildLaden(ebene.url);
  const W = b.naturalWidth, H = b.naturalHeight;
  const c = leinwand(W, H), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(b, 0, 0);
  const d = g.getImageData(0, 0, W, H).data;
  const tiefen = [];
  for (let x = Math.round(W / 3); x < (2 * W) / 3; x += 2) {
    let t = -1;
    for (let y = H - 1; y >= 0; y--) if (d[(y * W + x) * 4 + 3] > 128) { t = y; break; }
    if (t >= 0) tiefen.push(t);
  }
  if (!tiefen.length) return ebene.y + ebene.h;
  tiefen.sort((a, z) => a - z);
  return ebene.y + (tiefen[Math.floor(tiefen.length / 2)] / H) * ebene.h;
}

export async function alteEbenenAngleichen(teile) {
  // Regel S7: Oberkante der Platzhalter-Shorts der Figur einmal messen (Bezug für die Bundhöhe)
  if (avatar && avatar.shortsOben == null) {
    try {
      const p = await platzhalterMasken(avatar);
      const m = p?.masken?.Pants;
      if (m) {
        let y0 = -1;
        for (let y = 0; y < p.hoehe && y0 < 0; y++) for (let x = 0; x < p.breite; x++) if (m[y * p.breite + x]) { y0 = y; break; }
        if (y0 >= 0) { avatar.shortsOben = (y0 / p.hoehe) * 100; await metaSchreiben('avatar', avatar); }
      }
    } catch (f) { console.warn('Shorts nicht gemessen', f); }
  }
  for (const teil of teile) {
    const e = ebeneVon(teil);
    if (e && teil.kategorie === 'hosen' && e.bundOben == null) {
      try { e.bundOben = await bundMessen(e); await speichere('teile', teil); } catch (f) { console.warn('Bund nicht gemessen', f); }
    }
    if (e && (teil.kategorie === 'oberteile' || teil.kategorie === 'jacken') && e.saum == null) {
      try { e.saum = await saumMessen(e); await speichere('teile', teil); } catch (f) { console.warn('Saum nicht gemessen', f); }
    }
    if (!e || e.farbangleich === FARB_VERSION) continue;
    try {
      Object.assign(e, await farbeAngleichen(e.urlRoh || e.url, teil.bild));
      delete e.tief;  // Regel S7 neu berechnen
      await speichere('teile', teil);
    } catch (fehler) { console.warn('Farbangleich übersprungen', fehler); }
  }
}
