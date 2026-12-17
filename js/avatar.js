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
import { erkennen } from './ki.js';
import { app } from './zustand.js';

// Bühne: 2:3-Hochformat (so arbeitet die Anprobe-KI am besten)
export const AW = 768, AH = 1152;

// Welche Kategorie die KI wie anzieht und welche erkannten Bereiche danach zum Teil gehören
const ART = {
  oberteile: { fashn: 'tops',       teile: ['Upper-clothes', 'Dress', 'Scarf'] },
  jacken:    { fashn: 'tops',       teile: ['Upper-clothes', 'Dress', 'Scarf'] },
  hosen:     { fashn: 'bottoms',    teile: ['Pants', 'Skirt', 'Belt'] },
  kleider:   { fashn: 'one-pieces', teile: ['Dress', 'Upper-clothes', 'Skirt', 'Pants', 'Belt'] },
};
export const avatarKannAnziehen = (kategorie) => !!ART[kategorie];

let avatar = null;   // { id, url, fuesse: { x, y, b } in % }
export const avatarDaten = () => avatar;
export const avatarAktiv = () => !!avatar;

export async function avatarLaden() {
  try { avatar = (await metaLesen('avatar')) || null; } catch { avatar = null; }
  return avatar;
}

const bildLaden = (src) => new Promise((ok, fehler) => { const b = new Image(); b.crossOrigin = 'anonymous'; b.onload = () => ok(b); b.onerror = fehler; b.src = src; });
const leinwand = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

// Foto (Datei) auf die 2:3-Bühne bringen: ganz sichtbar, mittig, Rand mit der Hintergrundfarbe des Fotos auffüllen
export async function avatarSetzen(datei) {
  const adresse = URL.createObjectURL(datei);
  try {
    const b = await bildLaden(adresse);
    const c = leinwand(AW, AH), g = c.getContext('2d', { willReadFrequently: true });
    // Randfarbe: Mittelwert der obersten Bildzeile (meist Wand)
    const probe = leinwand(b.naturalWidth, 4), pg = probe.getContext('2d', { willReadFrequently: true });
    pg.drawImage(b, 0, 0);
    const z = pg.getImageData(0, 0, b.naturalWidth, 1).data;
    let r = 0, gr = 0, bl = 0;
    for (let i = 0; i < z.length; i += 4) { r += z[i]; gr += z[i + 1]; bl += z[i + 2]; }
    const n = z.length / 4;
    g.fillStyle = `rgb(${r / n | 0},${gr / n | 0},${bl / n | 0})`;
    g.fillRect(0, 0, AW, AH);
    const f = Math.min(AW / b.naturalWidth, AH / b.naturalHeight);
    const w = b.naturalWidth * f, h = b.naturalHeight * f;
    g.imageSmoothingQuality = 'high';
    g.drawImage(b, (AW - w) / 2, (AH - h) / 2, w, h);
    const url = c.toDataURL('image/jpeg', 0.92);
    let fuesse = null;
    try { fuesse = await fuesseFinden(url); } catch (e) { console.warn('Füße nicht gefunden', e); }
    avatar = { id: Date.now().toString(36), url, fuesse };
    await metaSchreiben('avatar', avatar);
    return avatar;
  } finally {
    URL.revokeObjectURL(adresse);
  }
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
  const aus = await rufen(RAUM, '/try_on', [p, k, art.fashn, 'flat-lay', 50, 1.5, 42, true],
    (t) => melden(t || `${was} wird an dir angezogen …`));
  const ergebnis = await ergebnisLaden(aus[0]);
  melden(`${was} wird ausgeschnitten …`);
  const ebene = await ebeneAusErgebnis(ergebnis, teil.kategorie);
  if (avatar?.id !== fuer.id) throw new Error('Dein Foto wurde inzwischen geändert.');
  teil.avatarEbene = { ...ebene, avatar: fuer.id, kategorie: teil.kategorie, bildLaenge: teil.bild.length };
  await speichere('teile', teil);
  return teil.avatarEbene;
}

// Aus dem fertigen Anprobe-Bild nur das Teil ausschneiden (durchsichtig, auf die Bühne bezogen).
// Liefert { url, x, y, b, h } – Lage in % der Bühne. Auch zum Testen mit vorhandenen Bildern nutzbar.
export async function ebeneAusErgebnis(blob, kategorie) {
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
    return { url: z.toDataURL('image/png'), x: (X / AW) * 100, y: (Y / AH) * 100, b: (W / AW) * 100, h: (H / AH) * 100 };
  } finally {
    URL.revokeObjectURL(adresse);
  }
}
