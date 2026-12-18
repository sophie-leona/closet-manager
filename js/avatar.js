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

// Bühne: 2:3-Hochformat (so arbeitet die Anprobe-KI am besten)
export const AW = 768, AH = 1152;

// Welche Kategorie die KI wie anzieht und welche erkannten Bereiche danach zum Teil gehören
// platzhalter: Welche Kleidung der Figur das neue Teil ersetzt. Die Figur trägt sie nur, damit sie nicht nackt
// dasteht. Wo das neue Teil weniger bedeckt, kommt aus dem Anprobe-Bild Haut statt der alten Kleidung (Hautfüllung).
const OBEN = ['Upper-clothes', 'Dress'], UNTEN = ['Pants', 'Skirt', 'Belt'];
const ART = {
  oberteile: { fashn: 'tops',       teile: ['Upper-clothes', 'Dress', 'Scarf'], platzhalter: OBEN },
  jacken:    { fashn: 'tops',       teile: ['Upper-clothes', 'Dress', 'Scarf'], platzhalter: OBEN },
  // frei: segmentation_free der Anprobe-KI. Getestet 18.12.: false macht Hosen noch enger und lässt Reste
  // der alten Kleidung stehen, deshalb überall true.
  hosen:     { fashn: 'bottoms',    teile: ['Pants', 'Skirt', 'Belt'], platzhalter: UNTEN },
  kleider:   { fashn: 'one-pieces', teile: ['Dress', 'Upper-clothes', 'Skirt', 'Pants', 'Belt'], platzhalter: [...OBEN, ...UNTEN] },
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

export function anziehenLassen(teil, melden = () => {}) {
  if (!avatar || !ART[teil.kategorie] || ebeneVon(teil) || status.has(teil.id)) return Promise.resolve(ebeneVon(teil));
  status.set(teil.id, 'wartet …');
  const auftrag = kette.then(() => ebeneErstellen(teil, (t) => { status.set(teil.id, t); melden(t); }));
  kette = auftrag.catch(() => {});
  return auftrag.finally(() => { status.delete(teil.id); app.neuZeichnen?.(); });
}

async function ebeneErstellen(teil, melden) {
  const art = ART[teil.kategorie];
  const fuer = avatar;
  const was = teil.kategorie === 'hosen' ? 'Hose' : teil.kategorie === 'kleider' ? 'Kleid' : 'Oberteil';
  melden(`${was} wird an dir angezogen … (etwa 30 Sekunden)`);
  const person = await (await fetch(fuer.url)).blob();
  const [p, k] = await Promise.all([hochladen(RAUM, person, 'person.jpg'), hochladen(RAUM, await kleidBlob(teil), 'teil.jpg')]);
  const aus = await rufen(RAUM, '/try_on', [p, k, art.fashn, 'flat-lay', 50, 1.5, 42, art.frei ?? true],
    (t) => melden(t || `${was} wird an dir angezogen …`));
  const ergebnis = await ergebnisLaden(aus[0]);
  melden(`${was} wird ausgeschnitten …`);
  const ebene = await ebeneAusErgebnis(ergebnis, teil.kategorie, await platzhalterMasken(fuer));
  if (avatar?.id !== fuer.id) throw new Error('Dein Foto wurde inzwischen geändert.');
  teil.avatarEbene = { ...ebene, avatar: fuer.id, kategorie: teil.kategorie, bildLaenge: teil.bild.length };
  await speichere('teile', teil);
  return teil.avatarEbene;
}

// Aus dem fertigen Anprobe-Bild nur das Teil ausschneiden (durchsichtig, auf die Bühne bezogen).
// Liefert { url, x, y, b, h } – Lage in % der Bühne. Auch zum Testen mit vorhandenen Bildern nutzbar.
export async function ebeneAusErgebnis(blob, kategorie, platzhalter = null) {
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
    const fuellung = platzhalter ? fuellungAus(bild, platzhalter, art.platzhalter) : null;
    return { url: z.toDataURL('image/png'), x: (X / AW) * 100, y: (Y / AH) * 100, b: (W / AW) * 100, h: (H / AH) * 100, fuellung };
  } finally {
    URL.revokeObjectURL(adresse);
  }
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
function fuellungAus(bild, platzhalter, klassen) {
  const { masken, breite, hoehe } = platzhalter;
  const m = new Uint8Array(breite * hoehe);
  for (const name of klassen) { const mk = masken[name]; if (mk) for (let i = 0; i < m.length; i++) if (mk[i]) m[i] = 1; }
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
