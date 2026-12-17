// „Echt anprobieren": Eine Anprobe-KI (FASHN VTON 1.5 auf Hugging Face) zieht der Puppe das Outfit an,
// mit echtem Stoff-Fall, Falten und Schatten statt verbogener Bilder.
//   Puppe (als Foto auf Weiß) + Oberteil → Zwischenbild, + Hose → fertiges Bild.
// Danach prüft die App Farbe (an das echte Teil angleichen) und setzt bei Prints den echten Print ein.
import { PUPPE } from './einstellungen.js';
import { teilMitId, app } from './zustand.js';
import { metaLesen, metaSchreiben } from './speicher.js';
import { hochladen, rufen, ergebnisLaden } from './hf.js';
import { printZurueck } from './fotolook.js';
import { erkennen } from './ki.js';

export const RAUM = 'https://fashn-ai-fashn-vton-1-5.hf.space';
// Bühne für die KI: 2:3-Hochformat, die Puppe mittig. Das Ergebnis wird später wieder auf die Puppe zugeschnitten.
const BW = 768, BH = 1152, PH = 1120, PW = PH * (PUPPE.breite / PUPPE.hoehe), PX = (BW - PW) / 2, PY = (BH - PH) / 2;

const bildLaden = (src) => new Promise((ok, fehler) => { const b = new Image(); b.crossOrigin = 'anonymous'; b.onload = () => ok(b); b.onerror = fehler; b.src = src; });
const alsBlob = (c, typ = 'image/jpeg') => new Promise((ok) => c.toBlob(ok, typ, 0.93));

let puppeBlob;
async function puppe() {
  if (puppeBlob) return puppeBlob;
  const c = document.createElement('canvas');
  c.width = BW; c.height = BH;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, BW, BH);
  for (const src of [PUPPE.bild, PUPPE.kopf, PUPPE.arme]) ctx.drawImage(await bildLaden(src), PX, PY, PW, PH);
  return (puppeBlob = await alsBlob(c));
}

// Kleidungsstück freigestellt auf Weiß (so erwartet es die KI bei „flat-lay")
export async function kleidBlob(teil) {
  const b = await bildLaden(teil.bild);
  const f = Math.min(1, 1024 / Math.max(b.naturalWidth, b.naturalHeight));
  const W = Math.round(b.naturalWidth * f), H = Math.round(b.naturalHeight * f), rand = Math.round(Math.max(W, H) * 0.06);
  const c = document.createElement('canvas');
  c.width = W + 2 * rand; c.height = H + 2 * rand;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(b, rand, rand, W, H);
  return alsBlob(c);
}

const KATEGORIE = { oberteile: 'tops', jacken: 'tops', kleider: 'one-pieces', hosen: 'bottoms' };

// Fertige Bilder bleiben gespeichert (in der Geräte-Datenbank, die letzten 12), damit nichts doppelt Rechenzeit kostet.
// Der Schlüssel enthält die Bildgröße der Teile: Wird ein Foto geändert (z. B. Foto-Look), wird neu angezogen.
const fertig = new Map();
metaLesen('anprobe').then((liste) => {
  if (!Array.isArray(liste) || !liste.length) return;
  for (const [k, v] of liste) if (!fertig.has(k)) fertig.set(k, v);
  app.neuZeichnen?.();
}).catch(() => {});
function merken(schluessel, url) {
  fertig.delete(schluessel);
  fertig.set(schluessel, url);
  metaSchreiben('anprobe', [...fertig].slice(-12)).catch((e) => console.warn('Anprobe merken', e));
}
const teilKenn = (id) => { const t = teilMitId(id); return t ? `${t.id}:${t.bild.length}` : ''; };
export const anprobeSchluessel = (a) => [teilKenn(a.oben), teilKenn(a.hose), a.stecken ? 's' : ''].join('|');
export const anprobeFertig = (a) => fertig.get(anprobeSchluessel(a)) || null;

export function kannAnprobieren(auswahl) {
  const o = teilMitId(auswahl.oben), h = teilMitId(auswahl.hose);
  return !!((o && KATEGORIE[o.kategorie]) || (h && KATEGORIE[h.kategorie]));
}

export async function anprobieren(auswahl, melden = () => {}, { vorgabe = null } = {}) {
  const schluessel = anprobeSchluessel(auswahl);
  if (fertig.has(schluessel)) return fertig.get(schluessel);
  const oben = teilMitId(auswahl.oben), hose = teilMitId(auswahl.hose);
  const schritte = [];
  if (oben && KATEGORIE[oben.kategorie]) schritte.push(oben);
  if (hose && KATEGORIE[hose.kategorie] && oben?.kategorie !== 'kleider') schritte.push(hose);
  // Reihenfolge = was obenauf liegt: drüber → Hose zuerst, Oberteil zuletzt. Reingesteckt → Hose zuletzt (Bund liegt über dem Oberteil).
  if (!auswahl.stecken && schritte.length === 2) schritte.reverse();

  let person = await puppe();
  let n = 0;
  if (vorgabe) { person = await (await fetch(vorgabe)).blob(); schritte.length && (n = schritte.length); }
  for (const teil of vorgabe ? [] : schritte) {
    n++;
    const was = teil.kategorie === 'hosen' ? 'Hose' : teil.kategorie === 'kleider' ? 'Kleid' : 'Oberteil';
    melden(`${was} wird angezogen … (${n}/${schritte.length}, je etwa 30 Sekunden)`);
    const [p, k] = await Promise.all([hochladen(RAUM, person, 'person.jpg'), hochladen(RAUM, await kleidBlob(teil), 'teil.jpg')]);
    const aus = await rufen(RAUM, '/try_on', [p, k, KATEGORIE[teil.kategorie], 'flat-lay', 50, 1.5, 42, true],
      (t) => melden(t || `${was} wird angezogen … (${n}/${schritte.length})`));
    person = await ergebnisLaden(aus[0]);
  }

  melden('Feinschliff: Farben und Print …');
  const bild = await bildLaden(URL.createObjectURL(person));
  const c = document.createElement('canvas');
  // auf den Puppen-Ausschnitt zurückschneiden (gleiches Seitenverhältnis wie die Figur in der App)
  const sx = bild.naturalWidth / BW, sy = bild.naturalHeight / BH;
  c.width = Math.round(PW * sx); c.height = Math.round(PH * sy);
  c.getContext('2d', { willReadFrequently: true }).drawImage(bild, PX * sx, PY * sy, PW * sx, PH * sy, 0, 0, c.width, c.height);
  for (const teil of schritte) {
    try { await printZurueck(c, teil); } catch (e) { console.warn('Print/Farbe', e); }
  }
  try { await hautZuPuppe(c); } catch (e) { console.warn('Puppe', e); }
  try { await hintergrundWeiss(c); } catch (e) { console.warn('Hintergrund', e); }
  const url = c.toDataURL('image/jpeg', 0.92);
  merken(schluessel, url);
  return url;
}

// Die KI hält die Puppe für einen Menschen und malt Arme, Hals und Beine hautfarben.
// Alles, was die Kleidungs-KI als Haut erkennt, bekommt wieder das Puppen-Grau, Licht und Schatten bleiben.
const HAUT = ['Left-arm', 'Right-arm', 'Left-leg', 'Right-leg', 'Face', 'Hair'];
async function hautZuPuppe(c) {
  const W = c.width, H = c.height;
  const { masken, breite, hoehe } = await erkennen(c.toDataURL('image/jpeg', 0.92));
  const m = new Uint8ClampedArray(breite * hoehe * 4);
  for (const name of HAUT) {
    const mk = masken[name];
    if (mk) for (let i = 0; i < breite * hoehe; i++) if (mk[i]) m[i * 4 + 3] = 255;
  }
  const mc = document.createElement('canvas');
  mc.width = breite; mc.height = hoehe;
  mc.getContext('2d').putImageData(new ImageData(m, breite, hoehe), 0, 0);
  const gc = document.createElement('canvas');
  gc.width = W; gc.height = H;
  const g = gc.getContext('2d', { willReadFrequently: true });
  g.filter = 'blur(2.5px)';
  g.drawImage(mc, 0, 0, W, H);
  const a = g.getImageData(0, 0, W, H).data;
  for (let i = 3; i < a.length; i += 4) a[i] = Math.min(255, a[i] * 1.8);   // etwas über den Rand hinaus (kein Haut-Saum)
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const d = ctx.getImageData(0, 0, W, H), p = d.data;
  // Helligkeit der Haut: Mittelwert als „Puppen-Grau", Abweichungen = Schatten/Licht (abgeschwächt)
  let s = 0, n = 0;
  for (let i = 0; i < W * H; i++) if (a[i * 4 + 3] > 200) { s += p[i * 4] * 0.3 + p[i * 4 + 1] * 0.59 + p[i * 4 + 2] * 0.11; n++; }
  if (n < W * H * 0.005) return;
  const mittel = s / n;
  for (let i = 0; i < W * H; i++) {
    const w = a[i * 4 + 3] / 255;
    if (w <= 0) continue;
    const L = p[i * 4] * 0.3 + p[i * 4 + 1] * 0.59 + p[i * 4 + 2] * 0.11;
    const grau = Math.max(150, Math.min(250, 236 + (L - mittel) * 0.45));
    for (let ch = 0; ch < 3; ch++) p[i * 4 + ch] = p[i * 4 + ch] * (1 - w) + grau * w;
  }
  ctx.putImageData(d, 0, 0);
}

// Streifen und Krümel neben der Figur (die KI malt manchmal Reste der Puppen-Kontur): Alles, was die Kleidungs-KI
// als Hintergrund erkennt UND außerhalb der Puppe liegt, wird reines Weiß. Kopf und Körper der Puppe bleiben unberührt.
async function hintergrundWeiss(c) {
  const W = c.width, H = c.height;
  const { masken, breite, hoehe } = await erkennen(c.toDataURL('image/jpeg', 0.92));
  const bg = masken.Background;
  if (!bg) return;
  const m = new Uint8ClampedArray(breite * hoehe * 4);
  for (let i = 0; i < breite * hoehe; i++) if (bg[i]) m[i * 4 + 3] = 255;
  const mc = document.createElement('canvas');
  mc.width = breite; mc.height = hoehe;
  mc.getContext('2d').putImageData(new ImageData(m, breite, hoehe), 0, 0);
  // Puppen-Umriss (leicht vergrößert) in derselben Größe
  const pc = document.createElement('canvas');
  pc.width = W; pc.height = H;
  const p = pc.getContext('2d', { willReadFrequently: true });
  p.filter = 'blur(4px)';
  for (const src of [PUPPE.bild, PUPPE.kopf, PUPPE.arme]) p.drawImage(await bildLaden(src), 0, 0, W, H);
  const puppeA = p.getImageData(0, 0, W, H).data;
  const gc = document.createElement('canvas');
  gc.width = W; gc.height = H;
  const g = gc.getContext('2d', { willReadFrequently: true });
  g.filter = 'blur(1px)';
  g.drawImage(mc, 0, 0, W, H);
  const a = g.getImageData(0, 0, W, H).data;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const d = ctx.getImageData(0, 0, W, H), px = d.data;
  const hell = (i) => {
    const r = px[i * 4], gg = px[i * 4 + 1], b = px[i * 4 + 2];
    return { L: r * 0.3 + gg * 0.59 + b * 0.11, bunt: Math.max(r, gg, b) - Math.min(r, gg, b) };
  };
  // Dunkle Kleidung (z. B. Jeans): helle, graue Säume daneben hat die KI dazugemalt → weg
  const kleid = new Uint8Array(W * H);
  const sx = breite / W, sy = hoehe / H;
  for (const name of ['Pants', 'Skirt', 'Upper-clothes', 'Dress']) {
    const mk = masken[name];
    if (!mk) continue;
    const werte = [];
    for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) if (mk[Math.floor(y * sy) * breite + Math.floor(x * sx)]) werte.push(hell(y * W + x).L);
    werte.sort((u, v) => u - v);
    if (!werte.length || werte[werte.length >> 1] > 140) continue;   // helle Kleidung: nichts anfassen
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mk[Math.floor(y * sy) * breite + Math.floor(x * sx)]) kleid[y * W + x] = 1;
  }
  for (let i = 0; i < W * H; i++) {
    // Oberkörper und Kopf der Puppe bleiben unberührt. Im Beinbereich ist alles „Hintergrund" ein Rest des alten Puppen-Umrisses
    // (z. B. neben weiten Hosen); sichtbare Beine erkennt die Kleidungs-KI als Bein und sie bleiben.
    if (puppeA[i * 4 + 3] > 8) {
      const x = i % W, y = (i / W) | 0;
      const beinBand = x > W * 0.28 && x < W * 0.72;
      if (y < H * 0.45 || (y < H * 0.62 && !beinBand)) continue;     // Oberkörper, Kopf, Arme und Hände
    }
    let w = a[i * 4 + 3] / 255;
    if (kleid[i] || w > 0) {
      const h = hell(i);
      if (h.L > 140 && h.bunt < 22) w = Math.max(w, Math.min(1, (h.L - 140) / 50));
    }
    if (w <= 0) continue;
    for (let ch = 0; ch < 3; ch++) px[i * 4 + ch] = px[i * 4 + ch] * (1 - w) + 255 * w;
  }
  ctx.putImageData(d, 0, 0);
}
