// „Mein Foto": Statt der Puppe trägt dein eigenes Foto die Kleidung.
//   1. Du lädst einmal ein Ganzkörperfoto von dir hoch (eng anliegende Kleidung, frontal, ruhiger Hintergrund).
//   2. Jedes Teil wird EINMAL von der Anprobe-KI (FASHN VTON 1.5, Hugging Face) an dir angezogen.
//   3. Aus dem Ergebnis schneidet die Kleidungs-KI im Browser nur das Teil aus und speichert es als Ebene.
//   4. Beim Swipen werden nur noch fertige Ebenen übereinandergelegt: Foto → Hose → Oberteil → Schuhe. Das geht sofort.
//   5. Automatisch für jedes Foto: Figur vermessen und Hautfüllung zwischen Oberteil und Unterteil (haut.js),
//      Schuhe an Füße und Beine anpassen (schuhe.js).
// Gesicht, Haare, Haut und Licht kommen immer aus deinem Originalfoto, deshalb passen alle Ebenen genau zusammen.
import { metaLesen, metaSchreiben } from './speicher.js';
import { speichere } from './speicher.js';
import { hochladen, rufen, ergebnisLaden } from './hf.js';
import { kleidBlob, RAUM } from './anprobe.js';
import { erkennen, freistellMaske } from './ki.js';
import { app, zustand } from './zustand.js';
import { hosenLeitbild, oberteilLeitbild, aermelAnlegen } from './leitbild.js';
import { lokalVerfuegbar, lokalAnprobieren } from './lokal.js';
import { steckbriefSichern, wert } from './steckbrief.js';
import { figurVermessen } from './haut.js';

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
// Eigenes Foto (nicht die Standardfigur der App)
export const eigenesFoto = () => !!avatar && !String(avatar.id).startsWith('standard');

// Standardfigur: so startet die App, solange du kein eigenes Foto gesetzt hast.
// Schon freigestellt und auf Weiß (mit personAufWeiss erstellt). Neue Figur: Datei ersetzen und id hochzählen.
const STANDARD = { id: 'standard-3', url: 'bilder/standardfigur.jpg', fuesse: { x: 43.2, b: 13.8, y: 94.9 } };

async function standardfigur() {
  let fuesse = STANDARD.fuesse;
  if (!fuesse) try { fuesse = await fuesseFinden(STANDARD.url); } catch (e) { console.warn('Füße nicht gefunden', e); }
  return { ...STANDARD, fuesse };
}

export async function avatarLaden() {
  try {
    avatar = (await metaLesen('avatar')) || null;
    // Neue Standardfigur einmal übernehmen – aber nur, wenn gerade die Standardfigur (oder keine Figur) drin ist.
    // Ein eigenes Foto bleibt immer, bis man es selbst herausnimmt (Regel zur Figur, 20.12.).
    if ((await metaLesen('standardfigur')) !== STANDARD.id) {
      if (!avatar || String(avatar.id).startsWith('standard')) {
        avatar = await standardfigur();
        await metaSchreiben('avatar', avatar);
      }
      await metaSchreiben('standardfigur', STANDARD.id);
    }
    // Keine Figur gespeichert (z. B. ältere Version „Zurück zur Puppe“): wieder die Standardfigur
    if (!avatar) {
      avatar = await standardfigur();
      await metaSchreiben('avatar', avatar);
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
  // fester Schritt: Figur vermessen (Körperform, Hautton, Oberkante der Unterteile) für die Hautfüllung (haut.js)
  figurVermessen(avatar);
  return avatar;
}

// Eigenes Foto herausnehmen: Es gilt wieder die Standardfigur (nie „keine Figur“)
export async function avatarEntfernen() {
  avatar = await standardfigur();
  await metaSchreiben('avatar', avatar);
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

// Fortschritt der Anprobe je Teil (20.12.): Balken mit Prozent und geschätzter Restzeit an der Figur.
// anteil = Fortschritt der KI (0..1, von der lokalen KI gemeldet), start = Beginn der KI-Rechnung
const fortschritt = new Map();   // teil.id → { anteil, start, phase }
const LOKAL_DAUER = 5 * 60 * 1000;   // Erfahrungswert lokale KI auf dem Mac
export function anprobeFortschritt(id) {
  if (!status.has(id)) return null;
  const f = fortschritt.get(id);
  if (!f) return { prozent: 0, text: 'wartet auf die KI …' };
  if (f.phase === 'danach') return { prozent: 97, text: 'fast fertig …' };
  if (f.phase === 'vorher' || f.anteil == null) return { prozent: 3, text: 'wird vorbereitet · ca. 5 Min.' };
  const vergangen = Date.now() - f.start;
  const rest = f.anteil > 0.04 ? (vergangen / f.anteil) * (1 - f.anteil) : LOKAL_DAUER - vergangen;
  const min = Math.max(1, Math.round(rest / 60000));
  return { prozent: Math.round(5 + f.anteil * 90), text: `${Math.round(f.anteil * 100)} % · noch ca. ${min} Min.` };
}
// Nur den Balken im Bild auffrischen (ohne alles neu zu zeichnen, sonst ruckelt das Swipen)
function fortschrittAnzeigen(id) {
  const info = anprobeFortschritt(id);
  if (!info) return;
  document.querySelectorAll(`.av-laden[data-teil="${id}"]`).forEach((el) => {
    const i = el.querySelector('.av-balken i'), t = el.querySelector('.av-laden-text');
    if (i) i.style.width = info.prozent + '%';
    if (t) t.textContent = info.text;
  });
}
export const avatarBeschaeftigt = () => status.size > 0;

export function anziehenLassen(teil, melden = () => {}, { neu = false, kiBild = null } = {}) {
  if (!avatar || !ART[teil.kategorie] || (!neu && ebeneVon(teil)) || status.has(teil.id)) return Promise.resolve(ebeneVon(teil));
  status.set(teil.id, 'wartet …');
  const auftrag = kette.then(() => ebeneErstellen(teil, (t) => { status.set(teil.id, t); melden(t); }, { kiBild }));
  kette = auftrag.catch(() => {});
  return auftrag.finally(() => { status.delete(teil.id); fortschritt.delete(teil.id); app.neuZeichnen?.(); });
}

// Wurde die Ebene an der Figur mit einem anderen Schnitt-Steckbrief angezogen, als jetzt eingestellt ist?
export function schnittVeraltet(teil) {
  const e = ebeneVon(teil), sb = teil?.steckbrief;
  if (!e || !sb) return false;
  return JSON.stringify(e.steckbrief ?? sb.gemessen) !== JSON.stringify(sb.werte);
}
export const wirdAngezogen = (teil) => status.has(teil?.id);

// kiBild (21.12.): vorhandenes KI-Bild (Blob) übernehmen statt neu anzuziehen, z. B. um nach einer Änderung an der
// Nachbearbeitung neu zu schneiden. Dann gibt es keinen zweiten Versuch (O11).
async function ebeneErstellen(teil, melden, { kiBild = null } = {}) {
  const art = ART[teil.kategorie];
  // Schnitt-Steckbrief (steckbrief.js) steuert das Leitbild; ältere Teile werden hier nachgemessen
  try { await steckbriefSichern(teil); } catch (e) { console.warn('Steckbrief nicht gemessen', e); }
  const fuer = avatar;
  const was = teil.kategorie === 'hosen' ? 'Hose' : teil.kategorie === 'kleider' ? 'Kleid' : 'Oberteil';
  fortschritt.set(teil.id, { phase: 'vorher', anteil: null, start: Date.now() });
  fortschrittAnzeigen(teil.id);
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
  // Regel O8 (Ärmel im Kleidungsfoto nach unten drehen) ist seit 21.12. standardmäßig AUS: Das Ausschneiden und
  // Drehen hat beim weißen T-Shirt Lappen und Löcher unter den Achseln erzeugt, die die KI als abstehende Schleife
  // und Knickfalten nachmalte. Test (gleiches Shirt, gleicher Zufallswert): unverändertes Foto = sauberes Shirt.
  // FASHN ist für normale, flach gelegte Produktfotos gebaut. Nur noch auf Wunsch je Teil: teil.aermelDrehen === true.
  let kleidTeil = teil;
  if (teil.kategorie === 'oberteile' || teil.kategorie === 'jacken') {
    if (teil.aermelDrehen === true) try { kleidTeil = { ...teil, bild: await aermelAnlegen(teil.bild) }; } catch (e) { console.warn('Ärmel bleiben', e); }
  }
  const kleid = await kleidBlob(kleidTeil);
  const lokal = await lokalVerfuegbar();
  const oben = teil.kategorie === 'oberteile' || teil.kategorie === 'jacken';
  // Ein Durchlauf der KI mit festem Zufallswert. Zuerst die lokale KI auf dem Mac (kein Tageslimit), sonst Hugging Face.
  const anziehen = async (seed, nr) => {
    const zusatz = nr > 1 ? ' (2. Versuch)' : '';
    if (lokal) {
      melden(`${was} wird an dir angezogen …${zusatz} (lokal auf dem Mac, etwa 5 Minuten)`);
      const kiStart = Date.now();
      return lokalAnprobieren(person, kleid, { kategorie: art.fashn, frei: art.frei ?? true, seed },
        (anteil) => {
          fortschritt.set(teil.id, { phase: 'ki', anteil, start: kiStart });
          fortschrittAnzeigen(teil.id);
          melden(anteil == null ? `${was}: lokale KI startet …${zusatz}` : `${was} wird an dir angezogen …${zusatz} ${Math.round(anteil * 100)} %`);
        });
    }
    melden(`${was} wird an dir angezogen …${zusatz} (etwa 30 Sekunden)`);
    const [p, k] = await Promise.all([hochladen(RAUM, person, 'person.jpg'), hochladen(RAUM, kleid, 'teil.jpg')]);
    const aus = await rufen(RAUM, '/try_on', [p, k, art.fashn, 'flat-lay', 50, 1.5, seed, art.frei ?? true],
      (t) => melden(t || `${was} wird an dir angezogen …`));
    return ergebnisLaden(aus[0]);
  };
  // Aus dem KI-Bild die Ebene schneiden.
  // Mit verlängertem Oberteil: Füllung = Top und Shorts, aber nur bis zum Saum. Darunter liegen die im Leitbild hell
  // gemachten Shorts (nicht übernehmen); darüber hat die KI neben dem Shirt Hintergrund/Arm gemalt (Regel „drüber“).
  // Oberteile (20.12.): ganzer Oberkörper aus dem KI-Bild (ganz), Farbangleich nur auf dem Stoff und ohne Korn
  const schneiden = async (ergebnis) => {
    fortschritt.set(teil.id, { phase: 'danach' });
    fortschrittAnzeigen(teil.id);
    melden(`${was} wird ausgeschnitten …`);
    const e = await ebeneAusErgebnis(ergebnis, teil.kategorie, await platzhalterMasken(fuer),
      { ...(saum ? { klassen: [...OBEN, 'Pants', 'Skirt', 'Belt'], bis: saum } : {}), ganz: oben, aermelLang: oben && wert(teil, 'aermel') === 'lang' });
    e.stoffH = e.h;   // Höhe der Stoff-Maske (bleibt beim Kappen der Ebene gleich)
    if (saum) Object.assign(e, await ebeneKappen(e, saum * 100));
    // Regel O12 (21.12.): Die Ebene endet, wo der gemalte Stoff endet. Die KI malt Oberteile oft kürzer als das
    // Leitbild und darunter die Platzhalter-Shorts; bis zum Soll-Saum übernommen, lag ein dunkler Streifen zwischen
    // Shirt und Jeans (weißes T-Shirt 21.12.). Die Hose beginnt dann direkt am echten Saum.
    if (oben && saum && e.stoff) {
      try {
        const stoffSaum = await saumMessen({ ...e, url: e.stoff, h: e.stoffH });
        if (stoffSaum < saum * 100 - 0.5) Object.assign(e, await ebeneKappen(e, stoffSaum + 0.4));
      } catch (f) { console.warn('Regel O12 übersprungen', f); }
      try { Object.assign(e, await saumSchneiden(e)); } catch (f) { console.warn('Regel O13 übersprungen', f); }
      try { Object.assign(e, await kanteGlaetten(e)); } catch (f) { console.warn('Regel O14 übersprungen', f); }
      // Regel O15: lange Ärmel unterhalb des Saums wieder dazu (Bild und Stoff-Maske, damit der Farbangleich passt)
      if (e.aermelUnten) try { Object.assign(e, await ebenenVereinen(e, e.aermelUnten)); } catch (f) { console.warn('Regel O15 übersprungen', f); }
    }
    delete e.aermelUnten;
    return e;
  };
  let ebene = await schneiden(kiBild || await anziehen(42, 1));
  // Regel O11 (21.12.): Oberteile prüfen. Fällt der erste Versuch durch (abstehende Seite, falsche Länge), zieht die
  // App einmal mit anderem Zufallswert neu an und nimmt den besseren. Nur lokal (Hugging Face kostet Tageskontingent).
  if (oben) {
    try {
      let pruefung = await oberteilPruefen(ebene, saum);
      if (!pruefung.ok) {
        console.warn(`Regel O11: ${was} fällt durch (${pruefung.gruende.join('; ')})`);
        if (lokal && !kiBild) {
          const zweite = await schneiden(await anziehen(7, 2));
          const p2 = await oberteilPruefen(zweite, saum);
          console.info(`Regel O11: 2. Versuch ${p2.ok ? 'besteht' : 'fällt durch (' + p2.gruende.join('; ') + ')'}, Wert ${p2.wert} statt ${pruefung.wert}`);
          if (p2.wert < pruefung.wert) { ebene = zweite; pruefung = p2; }
        }
      }
      ebene.pruefung = { ok: pruefung.ok, gruende: pruefung.gruende };
    } catch (e) { console.warn('Regel O11: Prüfung übersprungen', e); }
  }
  if (avatar?.id !== fuer.id) throw new Error('Dein Foto wurde inzwischen geändert.');
  melden(`${was}: Farbe wird angeglichen …`);
  try { Object.assign(ebene, await farbeAngleichen(ebene.url, teil.bild, oben ? { stoff: ebene.stoff, struktur: 0 } : {})); } catch (e) { console.warn('Farbangleich übersprungen', e); }
  delete ebene.stoff;
  delete ebene.stoffH;
  if (oben) ebene.ganz = 1;
  if (teil.kategorie === 'oberteile' || teil.kategorie === 'jacken') ebene.saum = await saumMessen(ebene);
  if (teil.kategorie === 'hosen') ebene.bundOben = await bundMessen(ebene);
  if (teil.steckbrief) ebene.steckbrief = { ...teil.steckbrief.werte };
  teil.avatarEbene = { ...ebene, avatar: fuer.id, kategorie: teil.kategorie, bildLaenge: teil.bild.length };
  // Wurde das Teil während der Anprobe gelöscht, nicht wieder speichern (sonst kam es zurück, 20.12.)
  if (!zustand.teile.some((t) => t.id === teil.id)) return null;
  await speichere('teile', teil);
  return teil.avatarEbene;
}

// Aus dem fertigen Anprobe-Bild nur das Teil ausschneiden (durchsichtig, auf die Bühne bezogen).
// Liefert { url, x, y, b, h } – Lage in % der Bühne. Auch zum Testen mit vorhandenen Bildern nutzbar.
// ganz (Oberteile, 20.12.): nicht nur den Stoff ausschneiden, sondern den ganzen Oberkörper-Bereich aus dem KI-Bild
// übernehmen (Stoff + Bereich des Platzhalters bis zum Saum). Stoff, Haut am Ausschnitt und Schatten kommen dann aus
// einem Bild: keine Fransen am Saum, keine Löcher am Ausschnitt, die Körperform bleibt. `stoff` = Maske nur des Stoffs
// in derselben Lage (für den Farbangleich).
// Arme (20.12.): Mit `ganz` kommen auch die Arme bis zum Saum aus dem KI-Bild. Im Foto liegt ein Arm eng am Top an
// (dunkle Knickfalte), im KI-Bild passen Arm und Top zusammen. Gemischt (KI-Top neben Foto-Arm) sah es an der Achsel
// wie eine Falte aus. Der KI-Arm liegt fast deckungsgleich mit dem Foto-Arm; an der Taille übernimmt die Arm-Ebene (S12).
export async function ebeneAusErgebnis(blob, kategorie, platzhalter = null, { klassen = null, bis = null, ganz = false, aermelLang = false } = {}) {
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
    let stoffM = null, armM = null, unten = null;
    if (ganz && platzhalter && platzhalter.breite === breite && platzhalter.hoehe === hoehe) {
      stoffM = new Uint8Array(m);
      // ohne Saum nur das Platzhalter-Top (sonst kämen die ganzen Shorts mit)
      for (const name of bis != null ? (klassen || art.platzhalter) : OBEN) { const mk = platzhalter.masken[name]; if (mk) for (let i = 0; i < m.length; i++) if (mk[i]) m[i] = 1; }
      armM = new Uint8Array(m.length);
      for (const name of ['Left-arm', 'Right-arm']) { const mk = masken[name]; if (mk) for (let i = 0; i < m.length; i++) if (mk[i]) { m[i] = 1; if (!stoffM[i]) armM[i] = 1; } }
      lueckenSchliessen(m, breite, hoehe, Math.max(3, Math.round(breite / 50)));
      // Regel O15 (21.12.): Lange Ärmel reichen unter den Saum. Unterhalb des Saums ist nur noch Ärmel Stoff (der
      // Rumpf darunter ist Platzhalter), darum dort alles übernehmen, was die Erkennung als Oberteil sieht. Beginnt 3 %
      // über dem Saum und liegt unter der Ebene, sonst bleibt am weichen Rand der Ebene eine helle Linie.
      if (aermelLang && bis != null) { unten = new Uint8Array(m.length); for (let i = Math.max(0, Math.round((bis - 0.03) * hoehe)) * breite; i < m.length; i++) if (stoffM[i]) unten[i] = 1; }
      if (bis != null) { m.fill(0, Math.max(0, Math.round(bis * hoehe) + 2) * breite); stoffM.fill(0, Math.max(0, Math.round(bis * hoehe) + 2) * breite); }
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
    // KI-Arme im Farbton an die Arme im Foto angleichen (je Arm Mittelwert je Kanal), sonst Farbsprung zum Foto-Arm
    if (armM && avatar?.url) {
      try {
        const foto = await bildLaden(avatar.url);
        const fc = leinwand(breite, hoehe), fcg = fc.getContext('2d', { willReadFrequently: true });
        fcg.drawImage(foto, 0, 0, breite, hoehe);
        const fp = fcg.getImageData(0, 0, breite, hoehe).data;
        const kc = leinwand(breite, hoehe), kcg = kc.getContext('2d', { willReadFrequently: true });
        kcg.drawImage(c, 0, 0, breite, hoehe);
        const kp = kcg.getImageData(0, 0, breite, hoehe).data;
        const grenze = bis != null ? Math.round(bis * hoehe) : hoehe;
        const faktoren = [];
        for (const name of ['Left-arm', 'Right-arm']) {
          const mk = masken[name], mf = platzhalter.masken[name];
          if (!mk || !mf) continue;
          const sk = [0, 0, 0], sf = [0, 0, 0]; let nk = 0, nf = 0;
          for (let i = 0; i < grenze * breite; i++) {
            if (mk[i] && armM[i]) { sk[0] += kp[i * 4]; sk[1] += kp[i * 4 + 1]; sk[2] += kp[i * 4 + 2]; nk++; }
            if (mf[i]) { sf[0] += fp[i * 4]; sf[1] += fp[i * 4 + 1]; sf[2] += fp[i * 4 + 2]; nf++; }
          }
          if (nk > 200 && nf > 200) faktoren.push([mk, sk.map((v, k) => Math.min(1.4, Math.max(0.7, (sf[k] / nf) / Math.max(1, v / nk))))]);
        }
        if (faktoren.length) {
          const daten = g.getImageData(0, 0, AW, AH), d = daten.data, fx = breite / AW, fy = hoehe / AH;
          for (let y = 0; y < AH; y++) for (let x = 0; x < AW; x++) {
            const i = Math.floor(y * fy) * breite + Math.floor(x * fx);
            if (!armM[i]) continue;
            for (const [mk, f] of faktoren) if (mk[i]) { const o = (y * AW + x) * 4; d[o] = Math.min(255, d[o] * f[0]); d[o + 1] = Math.min(255, d[o + 1] * f[1]); d[o + 2] = Math.min(255, d[o + 2] * f[2]); }
          }
          g.putImageData(daten, 0, 0);
        }
      } catch (f) { console.warn('Armfarbe nicht angeglichen', f); }
    }
    // KI-Arm zum Saum hin lang ausblenden (darunter der Arm aus dem Foto, Farbton etwas anders: sonst harte Naht)
    if (armM && bis != null) {
      const ac = leinwand(breite, hoehe), acg = ac.getContext('2d'), acd = acg.createImageData(breite, hoehe);
      for (let i = 0; i < armM.length; i++) acd.data[i * 4 + 3] = armM[i] ? 255 : 0;
      acg.putImageData(acd, 0, 0);
      const af = leinwand(AW, AH), afg = af.getContext('2d');
      afg.drawImage(ac, 0, 0, AW, AH);
      afg.globalCompositeOperation = 'source-in';
      const verlauf = afg.createLinearGradient(0, (bis - 0.06) * AH, 0, bis * AH);
      verlauf.addColorStop(0, 'rgba(0,0,0,0)'); verlauf.addColorStop(1, 'rgba(0,0,0,1)');
      afg.fillStyle = verlauf; afg.fillRect(0, 0, AW, AH);
      afg.fillStyle = '#000'; afg.fillRect(0, bis * AH, AW, AH);
      g.globalCompositeOperation = 'destination-out';
      g.drawImage(af, 0, 0);
    }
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
    let stoff = null;
    if (stoffM) {
      const sc = leinwand(breite, hoehe), sg = sc.getContext('2d'), sd = sg.createImageData(breite, hoehe);
      for (let i = 0; i < stoffM.length; i++) sd.data[i * 4 + 3] = stoffM[i] ? 255 : 0;
      sg.putImageData(sd, 0, 0);
      const voll = leinwand(AW, AH), vg = voll.getContext('2d');
      vg.filter = 'blur(1.2px)'; vg.drawImage(sc, 0, 0, AW, AH);
      const sz = leinwand(W, H);
      sz.getContext('2d').drawImage(voll, X, Y, W, H, 0, 0, W, H);
      stoff = sz.toDataURL('image/png');
    }
    const aermelUnten = unten ? ausMaske(bild, unten, breite, hoehe, 1, 1.2) : null;
    return { url: z.toDataURL('image/png'), x: (X / AW) * 100, y: (Y / AH) * 100, b: (W / AW) * 100, h: (H / AH) * 100, fuellung, haende, stoff, aermelUnten };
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

// Regel O15: Zwei Ebenen (Prozent der Bühne) zu einer vereinen, Bild und Stoff-Maske. Die Ärmel liegen unter dem Rumpf.
async function ebenenVereinen(e, z) {
  const X = Math.min(e.x, z.x), Y = Math.min(e.y, z.y);
  const R = Math.max(e.x + e.b, z.x + z.b), U = Math.max(e.y + e.h, z.y + z.h);
  const W = Math.round((R - X) / 100 * AW), H = Math.round((U - Y) / 100 * AH);
  const zeichnen = async (teile) => {
    const c = leinwand(W, H), g = c.getContext('2d');
    for (const [url, t, h] of teile) if (url) g.drawImage(await bildLaden(url), (t.x - X) / 100 * AW, (t.y - Y) / 100 * AH, t.b / 100 * AW, h / 100 * AH);
    return c.toDataURL('image/png');
  };
  const neu = { url: await zeichnen([[z.url, z, z.h], [e.url, e, e.h]]), x: X, y: Y, b: (W / AW) * 100, h: (H / AH) * 100 };
  if (e.stoff) { neu.stoff = await zeichnen([[z.url, z, z.h], [e.stoff, e, e.stoffH ?? e.h]]); neu.stoffH = neu.h; }
  return neu;
}

// Hautähnlich (Arme, Hals): rötlicher als grün, grün über blau, nicht zu dunkel
const hautAehnlich = (r, g, b) => r > 80 && r - b > 30 && r > g + 6 && g >= b;

// Regel O13 (21.12., Sophie) – Saum sauber abschneiden statt füllen. Mit `ganz` reicht die Oberteil-Ebene bis zur
// geraden Saumlinie; wo der gemalte Stoff höher endet (Saum leicht gewellt, Ecken), lag darunter, was die KI dort
// gemalt hat: dunkle Platzhalter-Shorts als schwarze Dreiecke. Im Saumbereich (unterste 4 %) bleibt darum nur, was
// Stoff oder Haut ist; der Rest wird durchsichtig. Die Hose liegt darunter und beginnt ab der höchsten Schnittstelle
// (saumOben, höchstens 2 % über dem Saum, damit seitlich keine Hose herausschaut). Füllen mit Stoff von darüber
// (erste Fassung) gab senkrechte Streifen.
export async function saumSchneiden(ebene) {
  if (!ebene.stoff) return {};
  const [b, sb] = await Promise.all([bildLaden(ebene.url), bildLaden(ebene.stoff)]);
  const W = b.naturalWidth, H = b.naturalHeight;
  if (sb.naturalWidth !== W) return {};
  const c = leinwand(W, H), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(b, 0, 0);
  const s = leinwand(W, sb.naturalHeight), sg = s.getContext('2d', { willReadFrequently: true });
  sg.drawImage(sb, 0, 0);
  const hs = Math.min(H, sb.naturalHeight);
  const d = g.getImageData(0, 0, W, H), sd = sg.getImageData(0, 0, W, hs).data;
  const zeileProProzent = H / ebene.h;
  const y0 = Math.max(0, Math.round(H - 4 * zeileProProzent));
  // Breite des Stoffs im Saumbereich (breiteste Zeile): nur dazwischen wird geschnitten, Arme daneben bleiben
  let L = W, R = -1;
  for (let y = y0; y < hs; y++) for (let x = 0; x < W; x++) if (sd[(y * W + x) * 4 + 3] > 128) { if (x < L) L = x; if (x > R) R = x; }
  if (R < L) return {};
  let hoechste = H, n = 0;
  for (let y = y0; y < H; y++) for (let x = L; x <= R; x++) {
    const i = (y * W + x) * 4;
    if (d.data[i + 3] === 0) continue;
    if (y < hs && sd[i + 3] > 128) continue;
    if (hautAehnlich(d.data[i], d.data[i + 1], d.data[i + 2])) continue;
    d.data[i + 3] = 0; n++;
    if (y < hoechste) hoechste = y;
  }
  if (!n) return {};
  g.putImageData(d, 0, 0);
  const saumLinie = ebene.y + ebene.h;
  const saumOben = Math.max(saumLinie - 2, ebene.y + (hoechste / H) * ebene.h);
  return { url: c.toDataURL('image/png'), saumOben: +saumOben.toFixed(2) };
}

// Regel O14 (21.12., Sophie) – Saubere Kante an Hals und Schultern. Im oberen Drittel der Oberteil-Ebene rutschen
// am Rand Haar- und Hintergrundpixel mit hinein (dunkle Fransen am Kragen, heller Schleier an der Schulter).
// Randpixel (bis 4 px vom durchsichtigen Bereich), die weder dem Stoff ähneln noch Haut sind, werden durchsichtig;
// danach wird die Kante dort um 1 px weich gerundet.
export async function kanteGlaetten(ebene) {
  if (!ebene.stoff) return {};
  const [b, sb] = await Promise.all([bildLaden(ebene.url), bildLaden(ebene.stoff)]);
  const W = b.naturalWidth, H = b.naturalHeight;
  if (sb.naturalWidth !== W) return {};
  const c = leinwand(W, H), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(b, 0, 0);
  const s = leinwand(W, sb.naturalHeight), sg = s.getContext('2d', { willReadFrequently: true });
  sg.drawImage(sb, 0, 0);
  const oben = Math.round(H * 0.35), hs = Math.min(oben, sb.naturalHeight);
  const d = g.getImageData(0, 0, W, H), sd = sg.getImageData(0, 0, W, hs).data;
  // Stofffarbe oben (Median je Kanal)
  const rr = [], gg = [], bb = [];
  for (let i = 0; i < W * hs; i += 3) if (sd[i * 4 + 3] > 128 && d.data[i * 4 + 3] > 200) { rr.push(d.data[i * 4]); gg.push(d.data[i * 4 + 1]); bb.push(d.data[i * 4 + 2]); }
  if (rr.length < 50) return {};
  const med = (a) => a.sort((x, z) => x - z)[a.length >> 1];
  const [mr, mg, mb] = [med(rr), med(gg), med(bb)];
  // Abstand zum durchsichtigen Bereich (bis 4 px)
  const aussen = (x, y) => x < 0 || y < 0 || x >= W || y >= H || d.data[(y * W + x) * 4 + 3] < 40;
  const amRand = (x, y) => { for (let k = 1; k <= 4; k++) if (aussen(x - k, y) || aussen(x + k, y) || aussen(x, y - k)) return true; return false; };
  let n = 0;
  const weg = [];
  for (let y = 0; y < oben; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    if (d.data[i + 3] === 0 || !amRand(x, y)) continue;
    const [r, gr, bl] = [d.data[i], d.data[i + 1], d.data[i + 2]];
    if (hautAehnlich(r, gr, bl)) continue;
    if (Math.hypot(r - mr, gr - mg, bl - mb) > 45) weg.push(i);
  }
  for (const i of weg) { d.data[i + 3] = 0; n++; }
  // Kante oben weich runden: Alpha über 3×3 mitteln (nur Randpixel)
  const alpha = new Uint8ClampedArray(W * H);
  for (let i = 0; i < W * H; i++) alpha[i] = d.data[i * 4 + 3];
  for (let y = 1; y < oben; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (alpha[i] === 0 || !amRand(x, y)) continue;
    let sum = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += alpha[i + dy * W + dx];
    d.data[i * 4 + 3] = Math.min(alpha[i], Math.round(sum / 9));
    n++;
  }
  if (!n) return {};
  g.putImageData(d, 0, 0);
  return { url: c.toDataURL('image/png') };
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
// stoff (Oberteile, 20.12.): Maske nur des Stoffs in derselben Lage. Gemessen und angeglichen wird dann nur dort,
// Haut am Ausschnitt und Armen bleibt wie gemalt. struktur 0 = kein künstliches Korn (sah wie Rauschen aus).
export async function farbeAngleichen(ebenenUrl, teilBildUrl, { stoff = null, struktur = ANGLEICH.struktur } = {}) {
  const { c, g, daten } = await pixel(ebenenUrl, 4096);
  let gewicht = null;
  if (stoff) {
    const sb = await bildLaden(stoff);
    const sc = leinwand(c.width, c.height), sg = sc.getContext('2d', { willReadFrequently: true });
    sg.drawImage(sb, 0, 0);
    const sd = sg.getImageData(0, 0, c.width, c.height).data;
    gewicht = new Uint8Array(c.width * c.height);
    for (let i = 0; i < gewicht.length; i++) gewicht[i] = sd[i * 4 + 3];
  }
  // Foto des Teils etwa auf die Größe der Ebene bringen, damit die Struktur vergleichbar ist
  const foto = (await pixel(teilBildUrl, Math.max(c.width, c.height))).daten;
  const ziel = labWerte(foto);
  // nur Stoff messen: Pixel außerhalb der Stoff-Maske für die Messung ausblenden
  let messen = daten;
  if (gewicht) { messen = new ImageData(new Uint8ClampedArray(daten.data), daten.width, daten.height); for (let i = 0; i < gewicht.length; i++) if (gewicht[i] < 200) messen.data[i * 4 + 3] = 0; }
  const ist = labWerte(messen);
  const fehlt = struktur ? Math.sqrt(Math.max(0, feinStruktur(foto) ** 2 - feinStruktur(messen) ** 2)) * struktur : 0;
  if (!ziel || !ist) return { url: ebenenUrl, urlRoh: ebenenUrl, farbangleich: FARB_VERSION };
  const staerke = [ANGLEICH.helligkeit, ANGLEICH.farbe, ANGLEICH.farbe];
  const faktor = [0, 1, 2].map((k) => {
    const voll = ist.streuung[k] > 0.5 ? ziel.streuung[k] / ist.streuung[k] : 1;
    return 1 + (Math.min(2, Math.max(0.5, voll)) - 1) * ANGLEICH.kontrast;
  });
  const d = daten.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const anteil = gewicht ? gewicht[i / 4] / 255 : 1;
    if (!anteil) continue;
    const alt = [d[i], d[i + 1], d[i + 2]];
    const lab = zuLab(d[i], d[i + 1], d[i + 2]);
    for (let k = 0; k < 3; k++) {
      const mitte = ist.mittel[k] + (ziel.mittel[k] - ist.mittel[k]) * staerke[k];
      lab[k] = mitte + (lab[k] - ist.mittel[k]) * faktor[k];
    }
    // fehlende Stoffstruktur als feines Korn zurückgeben (Melierung, Denim)
    if (fehlt > 0) lab[0] += (Math.random() + Math.random() + Math.random() - 1.5) * 2 * fehlt;
    lab[0] = Math.max(0, Math.min(100, lab[0]));
    const [r, gr, b] = vonLab(...lab);
    d[i] = Math.round(alt[0] + (r - alt[0]) * anteil); d[i + 1] = Math.round(alt[1] + (gr - alt[1]) * anteil); d[i + 2] = Math.round(alt[2] + (b - alt[2]) * anteil);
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
// Version der Berechnung: ältere gespeicherte Ergebnisse werden beim Anzeigen neu berechnet (kostet keine Anprobe)
// v2 (20.12.): dunkle Oberkante (Schatten unter dem Top) wird übersprungen, die Oberkante blendet weich aus
// v3 (20.12.): die Hautfüllung wird mit angepasst (Regel S7c, fuellungTiefer)
// v6 (20.12.): Bund nach Farbton gemessen, Top-Rest über dem Bund weggeschnitten (Regel S7d)
// v9 (20.12.): Haut aus dem Bauchstreifen der Figur gestreckt, sah blockig aus (flache Farbflächen) -> wieder aus
// v11 (20.12.): Haut über der Hosenkante aus der Bauch-Vorlage der Figur (Regel S7e)
// v12 (20.12.): Regeln S9 (Höhe nach Taille/Schritt, Bund als Bogen), S10 (scharfe Kante), S11 (Selbstprüfung)
const TIEF_VERSION = 37;   // v21: Regel S12 (Rumpf aus dem Foto)   // v17: S10c (Ecken lückenlos), S10d (Kante = Bogen, Dellen gefüllt)
// alt:   // v13 stärkerer Bogen, v14 Prüfung über der Kante, v15 Prüfung auf Hautfarbe
const FUELLUNG_ANPASSEN = true;
const bauchKennung = () => avatar?.bauch?.zeit ?? 0;   // neue Vorlage → Hosen neu berechnen

// Regel S9 (20.12.): Der Bund sitzt am Körper, nicht irgendwo im Bild.
// Höhe = Anteil der Strecke Taille (schmalste Stelle des Rumpfs) → Schritt (wo sich die Beine trennen), gemessen
// an der Figur. So sitzt jede Bundhöhe an jeder Figur gleich, egal wie groß das Foto ist. Kalibriert an der
// Standardfigur (Taille 36,3 %, Schritt 53,3 %): Mid = die Höhe, die Sophie bei Hose 1 bestätigt hat.
export const BUND_ANTEIL = { high: 0.28, mid: 0.45, low: 0.62 };
// Der Bund ist nie gerade: von vorne ein flacher Bogen, Mitte am tiefsten, Seiten höher (Körper ist rund).
// Tiefe des Bogens in % der Bühne; je tiefer die Hose sitzt, desto stärker.
export const BUND_BOGEN = { high: 1.0, mid: 1.6, low: 2.2 };
const bundArt = (teil) => (BUND_ANTEIL[teil.steckbrief?.werte?.bund] != null ? teil.steckbrief.werte.bund : 'mid');
function bundZiel(teil) {
  const mk = avatar?.marken;
  if (mk?.v === MARKEN_VERSION && mk.taille != null && mk.schritt > mk.taille) return +(mk.taille + BUND_ANTEIL[bundArt(teil)] * (mk.schritt - mk.taille)).toFixed(2);
  markenAnfordern();
  if (avatar?.shortsOben == null) return null;
  return +(avatar.shortsOben + (BUND_ZIEL[teil.steckbrief?.werte?.bund] ?? BUND_ZIEL.mid)).toFixed(2);
}

// Regel S12 (20.12.): Ein Körper, eine Quelle. An der Taille lagen drei Bilder mit je eigenem Körperumriss übereinander
// (Foto der Figur, Haut-Ebene der Anprobe-KI mit eigenem KI-Arm, Hose mit KI-Ecken). Wo Arm und Taille fast
// aneinanderstoßen, gab das doppelte Kanten und Splitter. Darum gilt: Umriss von Rumpf und Armen kommt nur aus dem Foto.
//   1. Die echten Arme aus dem Foto liegen in der Taillenzone als eigene Ebene vorne (figur.js, armEbene).
//   2. Haut-Ebene und Hosen-Bund liegen nur innerhalb des Rumpfs aus dem Foto (rumpfMaske).
//   3. Die Selbstprüfung (S11) prüft, dass außerhalb des Rumpfs nichts davon liegt.
// Spiel um den Rumpf (Pixel): schließt die schmale Lücke zwischen Rumpf-Erkennung und Arm, in der sonst die alten
// Shorts des Fotos als dunkle Linie durchschauen
const RUMPF_SPIEL = 6;
// rumpfMaske: je Zeile die Spanne von Top/Shorts der Figur (ohne Arme). Zeilen ohne Kleidung (Hautstreifen zwischen
// Top und Shorts) übernehmen die Spanne der nächsten Zeilen darüber und darunter.
const rumpfCache = new Map();
export function rumpfMaske(fuer = avatar) {
  if (!fuer) return Promise.resolve(null);
  if (!rumpfCache.has(fuer.id)) rumpfCache.set(fuer.id, (async () => {
    const p = await platzhalterMasken(fuer);
    if (!p) return null;
    const { masken, breite: W, hoehe: H } = p;
    const teile = ['Upper-clothes', 'Pants', 'Skirt', 'Belt', 'Dress'].map((n) => masken[n]).filter(Boolean);
    const l = new Int32Array(AH).fill(-1), r = new Int32Array(AH).fill(-1);
    for (let y = 0; y < AH; y++) {
      const my = Math.floor(y * H / AH);
      for (let x = 0; x < AW; x++) {
        const i = my * W + Math.floor(x * W / AW);
        if (teile.some((q) => q[i])) { if (l[y] < 0) l[y] = x; r[y] = x; }
      }
    }
    // Lücken (Hautstreifen) aus den Nachbarzeilen füllen
    for (let y = 0; y < AH; y++) if (l[y] < 0) {
      let a = y - 1, b = y + 1;
      while (a >= 0 && l[a] < 0) a--;
      while (b < AH && l[b] < 0) b++;
      if (a >= 0 && b < AH && b - a < AH * 0.05) { l[y] = Math.min(l[a], l[b]); r[y] = Math.max(r[a], r[b]); }
    }
    const fc = leinwand(AW, AH), fg = fc.getContext('2d');
    fg.drawImage(await bildLaden(fuer.url), 0, 0, AW, AH);
    const F = fg.getImageData(0, 0, AW, AH).data;
    const armRoh = (x, y) => { const i = Math.floor(y * H / AH) * W + Math.floor(x * W / AW); return !!(masken['Left-arm']?.[i] || masken['Right-arm']?.[i]); };
    const arm = armRoh;
    return { l, r, arm, F, drin: (x, y, rand = 0) => y >= 0 && y < AH && l[y] >= 0 && x >= l[y] - rand && x <= r[y] + rand };
  })().catch((f) => { console.warn('Rumpf nicht gemessen', f); rumpfCache.delete(fuer.id); return null; }));
  return rumpfCache.get(fuer.id);
}
// Arme aus dem Foto als eigene Ebene (ganze Bühne, durchsichtig außer an den Armen). figur.js blendet nur die
// Taillenzone ein. Einmal pro Figur, nur im Speicher.
const armCache = new Map();
export function armEbene() {
  if (!avatar) return null;
  const fuer = avatar;
  if (armCache.has(fuer.id)) return armCache.get(fuer.id);
  armCache.set(fuer.id, null);
  (async () => {
    const rumpf = await rumpfMaske(fuer);
    if (!rumpf) return;
    // Regel S12.4: Im Foto liegen Kleidungsstücke der Figur (schwarze Shorts) direkt am Arm an; die Armkante ist ein
    // weicher Verlauf von Haut zu Schwarz über mehrere Pixel. Umriss bleibt der aus dem Foto, aber die 8 Pixel am
    // Rand zum Körper hin bekommen die Farbe des Arms 8 Pixel weiter innen (nur wo sie dunkler sind als die).
    const F = rumpf.F, RAND = 8;
    const c = leinwand(AW, AH), g = c.getContext('2d'), d = g.createImageData(AW, AH), o = d.data;
    const lum = (j) => (F[j] + F[j + 1] + F[j + 2]) / 3;
    const ersetzt = new Uint8Array(AW * AH);
    for (let y = 0; y < AH; y++) {
      for (let x = 0; x < AW; x++) if (rumpf.arm(x, y)) { const j = (y * AW + x) * 4; o[j] = F[j]; o[j + 1] = F[j + 1]; o[j + 2] = F[j + 2]; o[j + 3] = 255; }
      // Arm-Läufe in dieser Zeile; Seite zum Körper = die, an der kein Hintergrund liegt (näher an der Bildmitte)
      let x = 0;
      while (x < AW) {
        if (!rumpf.arm(x, y)) { x++; continue; }
        let b = x; while (b + 1 < AW && rumpf.arm(b + 1, y)) b++;
        const innenRechts = Math.abs(b - AW / 2) < Math.abs(x - AW / 2);
        if (b - x > RAND * 2) for (let k = 0; k < RAND; k++) {
          const px = innenRechts ? b - k : x + k, rx = innenRechts ? b - RAND - 1 : x + RAND + 1;
          const j = (y * AW + px) * 4, q = (y * AW + rx) * 4;
          if (lum(j) < lum(q)) { o[j] = F[q]; o[j + 1] = F[q + 1]; o[j + 2] = F[q + 2]; ersetzt[y * AW + px] = 1; }
        }
        x = b + 1;
      }
    }
    // ersetzte Randpixel senkrecht über 9 Zeilen mitteln (sonst waagerechte Streifen, jede Zeile hat ihre eigene Farbe)
    const roh = new Uint8ClampedArray(o);
    for (let y = 0; y < AH; y++) for (let x = 0; x < AW; x++) {
      if (!ersetzt[y * AW + x]) continue;
      let r = 0, gg = 0, bb = 0, n = 0;
      for (let dy = -4; dy <= 4; dy++) { const yy = y + dy; if (yy < 0 || yy >= AH || !rumpf.arm(x, yy)) continue; const q = (yy * AW + x) * 4; r += roh[q]; gg += roh[q + 1]; bb += roh[q + 2]; n++; }
      const j = (y * AW + x) * 4; o[j] = r / n; o[j + 1] = gg / n; o[j + 2] = bb / n;
    }
    g.putImageData(d, 0, 0);
    // 1 Pixel weiche Kante
    const c2 = leinwand(AW, AH), g2 = c2.getContext('2d');
    g2.filter = 'blur(0.5px)'; g2.drawImage(c, 0, 0);
    armCache.set(fuer.id, { url: c2.toDataURL('image/png') });
    app.neuZeichnen?.();
  })().catch((f) => { console.warn('Arm-Ebene fehlt', f); armCache.delete(fuer.id); });
  return null;
}

// Taille und Schritt der Figur messen (einmal pro Figur, aus der Kleidungs-Erkennung der Figur)
// v2: Schritt erst, wenn die Beine über 1,5 % der Höhe durchgehend getrennt sind (v1 fand eine dünne Lücke am Top-Saum)
// v3: Schritt von den Beinen aus nach oben gesucht (v2 fand die Träger des Tops)
const MARKEN_VERSION = 3;
let markenLaeuft = null;
function markenAnfordern() {
  if (!avatar || avatar.marken?.v === MARKEN_VERSION || markenLaeuft) return;
  const fuer = avatar;
  markenLaeuft = (async () => {
    const p = await platzhalterMasken(fuer);
    if (!p) return;
    const { masken, breite: W, hoehe: H } = p;
    const k = new Uint8Array(W * H);
    for (const [name, q] of Object.entries(masken)) {
      if (/arm|Background|Bag|Hair|Face/i.test(name) || !q) continue;
      for (let i = 0; i < q.length; i++) if (q[i]) k[i] = 1;
    }
    const zeile = (y) => {   // Breite und Anzahl der Teilstücke einer Zeile
      let teile = 0, l = -1, r = -1, an = false, st = 0;
      for (let x = 0; x <= W; x++) {
        const v = x < W && k[y * W + x];
        if (v && !an) { an = true; st = x; }
        if (!v && an) { an = false; if (x - st > 2) { teile++; if (l < 0) l = st; r = x - 1; } }
      }
      return { teile, breite: l < 0 ? 0 : r - l + 1 };
    };
    // Schritt: erste Zeile unterhalb der Brust, in der der Körper in zwei Beine zerfällt
    let schritt = -1;
    // Von den Beinen (70 % der Höhe) nach oben gehen, bis der Körper über 1,5 % der Höhe ein Stück ist.
    // (Von oben gesucht hielt v1/v2 die Träger des Tops oder die Hautlücke am Saum für den Schritt.)
    const folge = Math.round(H * 0.015);
    let y = Math.round(H * 0.7);
    while (y > H * 0.3 && zeile(y).teile < 2) y--;   // falls dort die Beine verdeckt sind
    for (; y > H * 0.3; y--) {
      let n = 0;
      while (n < folge && zeile(y - n).teile < 2) n++;
      if (n >= folge) { schritt = y + 1; break; }
    }
    if (schritt < 0) return;
    // Taille: schmalste Stelle im Rumpf zwischen 55 % und 90 % des Wegs vom Kopf bis zum Schritt
    let taille = -1, best = Infinity;
    const oben = Math.round(schritt * 0.55), unten = Math.round(schritt * 0.9);
    for (let y = oben; y <= unten; y++) { const b = zeile(y).breite; if (b > 0 && b < best) { best = b; taille = y; } }
    if (taille < 0 || avatar?.id !== fuer.id) return;
    avatar.marken = { v: MARKEN_VERSION, taille: +(taille / H * 100).toFixed(2), schritt: +(schritt / H * 100).toFixed(2) };
    await metaSchreiben('avatar', avatar);
    app.neuZeichnen?.();
  })().catch((f) => console.warn('Taille/Schritt nicht gemessen', f)).finally(() => { markenLaeuft = null; });
}

export function hoseAnzeige(teil) {
  const e = ebeneVon(teil);
  if (!e || teil.kategorie !== 'hosen') return e;
  const ziel = bundZiel(teil);
  if (ziel == null) return e;
  bauchAnfordern();
  const art = bundArt(teil);
  if (e.tief?.ziel === ziel && e.tief.art === art && e.tief.v === TIEF_VERSION && (e.tief.bauch ?? 0) === bauchKennung()) {
    // Regel S11: nur zeigen, was die Selbstprüfung bestanden hat; sonst die unveränderte Anprobe (ein Bund, nur höher)
    if (e.tief.pruefung && !e.tief.pruefung.ok) return e;
    return { ...e, ...e.tief.lage, url: e.tief.url, fuellung: e.tief.fuellung || e.fuellung };
  }
  // Regel S11: Nie eine halbe Lösung zeigen. Wird die Bauch-Vorlage gerade gemalt (ca. 30 s), darauf warten.
  if (!avatar.bauch && bauchLaeuft) return e;
  // noch nicht berechnet: im Hintergrund nachholen und dann neu zeichnen
  if (!tiefLaeuft.has(teil.id)) {
    tiefLaeuft.add(teil.id);
    hoseTiefer(e, ziel, art).then(async (t) => {
      e.tief = t;
      if (t.pruefung && !t.pruefung.ok) console.warn('Bund-Selbstprüfung (S11) nicht bestanden', teil.id, t.pruefung.fehler);
      await speichere('teile', teil); app.neuZeichnen?.();
    })
      .catch((f) => console.warn('Bund nicht versetzt', f)).finally(() => tiefLaeuft.delete(teil.id));
  }
  return e;
}
const tiefLaeuft = new Set();


export async function hoseTiefer(e, ziel, art = 'mid') {
  // Bund immer neu nach Farbe messen (Regel S7d), ältere Messungen nach Deckung waren oft zu hoch
  const bund = await bundMessen(e);
  e.bundOben = bund;
  const b = await bildLaden(e.url);
  const W = b.naturalWidth, H = b.naturalHeight;
  const py = (prozent) => Math.round(((prozent - e.y) / e.h) * H);   // Bühnen-% → Pixelzeile der Ebene
  const quelle = leinwand(W, H), qg = quelle.getContext('2d', { willReadFrequently: true });
  qg.drawImage(b, 0, 0);
  // Regel S7d: Top-Rest über dem Bund wegschneiden
  qg.clearRect(0, 0, W, Math.max(0, Math.min(H, py(bund))));
  const d = qg.getImageData(0, 0, W, H).data;
  const spanne = (y) => { let l = -1, r = -1; for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 128) { if (l < 0) l = x; r = x; } return [l, r]; };
  let b0 = Math.max(0, py(bund));
  const bs = Math.max(4, py(bund + BUND_STREIFEN) - b0);
  // Regel S7b: dunkle Zeilen oben (Schatten unter dem Top) überspringen, höchstens ein halber Streifen
  const hell = (y) => {
    let s = 0, n = 0;
    for (let x = Math.round(W * 0.3); x < W * 0.7; x++) { const j = (y * W + x) * 4; if (d[j + 3] > 100) { s += d[j] + d[j + 1] + d[j + 2]; n++; } }
    return n ? s / n / 3 : 0;
  };
  const proben = [];
  for (let y = b0 + Math.round(bs * 0.4); y <= Math.min(H - 1, b0 + bs); y++) proben.push(hell(y));
  proben.sort((a, q) => a - q);
  const bezug = proben[Math.floor(proben.length / 2)] || 0;
  const grenze = b0 + Math.round(bs / 2);
  while (b0 < grenze && hell(b0) < bezug * 0.85) b0++;
  // Regel S9: Bogen. Die Seiten liegen einen halben Bogen über dem Soll, die Mitte einen halben darunter.
  // Höher als die KI ihn gemalt hat, kann der Bund nicht (darüber gibt es keinen Stoff).
  const bogen = (BUND_BOGEN[art] ?? BUND_BOGEN.mid);
  const bogenPx = Math.max(2, Math.round((bogen / e.h) * H));
  const z = Math.max(b0, py(ziel - bogen / 2));
  // Breite des Streifens (Mitte des Bunds) und der Hose direkt unter dem neuen Bund
  const [sl, sr] = spanne(Math.min(H - 1, b0 + Math.round(bs / 2)));
  const [zl, zr] = spanne(Math.min(H - 1, z + bs + 2));
  const flach = leinwand(W, H - z), fg = flach.getContext('2d', { willReadFrequently: true });
  // unverändert: alles ab neuem Bund + Streifenhöhe
  fg.drawImage(quelle, 0, z + bs, W, H - z - bs, 0, bs, W, H - z - bs);
  // Bund-Streifen auf die Breite darunter ziehen; nach unten blendet er weich in die Hose aus (Nahtstelle),
  // die OBERKANTE bleibt scharf (Regel S10: Stoff hat eine klare Kante)
  if (z > b0 || sl < 0 || zl < 0) {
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
    fg.clearRect(0, 0, W, bs);
    fg.drawImage(streifen, 0, 0);
  } else {
    fg.clearRect(0, 0, W, bs);
    fg.drawImage(quelle, 0, z, W, bs, 0, 0, W, bs);
  }
  // Regel S9: Bogen. Jede Spalte wird im oberen Bereich (3 Streifenhöhen) nach unten gestaucht, in der Mitte um
  // bogenPx, zu den Seiten hin weniger (Parabel). Darunter bleibt alles unverändert.
  const hN = H - z, L = Math.min(hN, bs * 3);
  const [ml, mr] = spanne(Math.min(H - 1, z + bs + 2));
  const cx = ml >= 0 ? (ml + mr) / 2 : W / 2, hw = ml >= 0 ? Math.max(8, (mr - ml) / 2) : W / 2;
  const flachD = fg.getImageData(0, 0, W, hN), fd = flachD.data;
  const aus = new ImageData(W, hN), ad = aus.data;
  ad.set(fd);
  for (let x = 0; x < W; x++) {
    const t = (x - cx) / hw, tief = bogenPx * Math.max(0, 1 - t * t);
    if (tief <= 0) continue;
    for (let y = 0; y < L; y++) {
      const j = (y * W + x) * 4;
      if (y < tief - 1) { ad[j + 3] = 0; continue; }
      const sy = Math.max(0, ((y - tief) * L) / (L - tief));
      const y0 = Math.floor(sy), f = sy - y0, y1 = Math.min(hN - 1, y0 + 1);
      const j0 = (y0 * W + x) * 4, j1 = (y1 * W + x) * 4;
      for (let c = 0; c < 4; c++) ad[j + c] = fd[j0 + c] * (1 - f) + fd[j1 + c] * f;
      if (y < tief) ad[j + 3] *= 1 - (tief - y);   // nur 1 Pixel Kantenglättung, sonst scharf (S10)
    }
  }
  // Regel S10d (20.12.): Die Oberkante gehört der Regel, nicht der KI. Ist der KI-Bund irgendwo tiefer (Delle),
  // wird er bis zum Bogen mit dem Stoff direkt darunter aufgefüllt (gespiegelt, damit die Struktur weiterläuft).
  // Auch Löcher im Bund-Streifen werden gefüllt. Sonst sieht man durch die Lücke die Haut „auf“ der Jeans.
  const bogenTief = (x) => { const t = (x - cx) / hw; return bogenPx * Math.max(0, 1 - t * t); };
  if (ml >= 0) for (let x = Math.max(0, ml); x <= Math.min(W - 1, mr); x++) {
    const start = Math.ceil(bogenTief(x));
    let yOp = -1;
    for (let y = start; y < Math.min(hN, L + bs); y++) if (ad[(y * W + x) * 4 + 3] > 200) { yOp = y; break; }
    if (yOp < 0) continue;
    const kopie = (von, nach) => { const a = (von * W + x) * 4, b2 = (nach * W + x) * 4; ad[b2] = ad[a]; ad[b2 + 1] = ad[a + 1]; ad[b2 + 2] = ad[a + 2]; ad[b2 + 3] = 255; };
    for (let y = yOp - 1; y >= start; y--) kopie(Math.min(hN - 1, yOp + (yOp - y)), y);
    for (let y = yOp + 1; y < Math.min(hN, start + bs * 2); y++) if (ad[(y * W + x) * 4 + 3] < 200) kopie(y - 1, y);
  }
  // Regel S12.2: Der Bund liegt am Körper an. Im Bund-Streifen wird die Hose seitlich auf den Rumpf aus dem Foto
  // zugeschnitten (2 Pixel Spiel), darunter darf sie über eine Streifenhöhe hinweg wieder ihre eigene Weite annehmen.
  const rumpf = await rumpfMaske(avatar);
  if (rumpf) {
    const yStart = e.y + (z / H) * e.h;   // Bühnen-% der Oberkante dieser Ebene
    for (let y = 0; y < Math.min(hN, bs * 2); y++) {
      const sy = Math.round(((yStart + (y / H) * e.h) / 100) * AH);
      if (sy < 0 || sy >= AH || rumpf.l[sy] < 0) continue;
      const spiel = 2 + (y < bs ? 0 : ((y - bs) / bs) * 80);
      for (let x = 0; x < W; x++) {
        const sx = ((e.x + (x / W) * e.b) / 100) * AW;
        if (sx < rumpf.l[sy] - spiel || sx > rumpf.r[sy] + spiel) ad[(y * W + x) * 4 + 3] = 0;
      }
    }
  }
  // S12.3: Die Seitenkanten des Bunds kommen aus dem Stoff, nicht vom Rand des KI-Bilds (dort weiße Glanzpunkte
  // und Hintergrund-Saum): je Zeile die äußersten 6 Pixel durch Stoff 7 Pixel weiter innen ersetzen.
  for (let y = 0; y < Math.min(hN, bs * 2); y++) {
    let l = -1, r = -1;
    for (let x = 0; x < W; x++) if (ad[(y * W + x) * 4 + 3] > 30) { if (l < 0) l = x; r = x; }
    if (l < 0 || r - l < 30) continue;
    for (let d = 0; d < 6; d++) for (const [x, q] of [[l + d, l + d + 7], [r - d, r - d - 7]]) {
      const j = (y * W + x) * 4, k = (y * W + q) * 4;
      if (ad[j + 3] > 0) { ad[j] = ad[k]; ad[j + 1] = ad[k + 1]; ad[j + 2] = ad[k + 2]; }
    }
    // Glanzpunkte bis 14 px vom Rand: deutlich heller als der Stoff weiter innen → Stoff von innen
    const hell = (j) => (ad[j] + ad[j + 1] + ad[j + 2]) / 3;
    for (let d = 6; d < 14; d++) for (const [x, q] of [[l + d, l + d + 14], [r - d, r - d - 14]]) {
      if (q < 0 || q >= W) continue;
      const j = (y * W + x) * 4, k = (y * W + q) * 4;
      if (ad[j + 3] > 0 && hell(j) > hell(k) + 25) { ad[j] = ad[k]; ad[j + 1] = ad[k + 1]; ad[j + 2] = ad[k + 2]; }
    }
  }
  const neu = leinwand(W, hN);
  neu.getContext('2d').putImageData(aus, 0, 0);
  const yNeu = e.y + (z / H) * e.h;
  const lage = { y: yNeu, h: e.y + e.h - yNeu };
  const url = neu.toDataURL('image/png');
  let fuellung = null;
  if (FUELLUNG_ANPASSEN) try { fuellung = await fuellungTiefer(e, { ...e, ...lage, url }); } catch (f) { console.warn('Hautfüllung nicht angepasst', f); }
  // Regel S11: Selbstprüfung, bevor die Hose gezeigt wird
  const pruefung = bundPruefen({ aus: ad, W, hN, cx, hw, z, H, e, ziel, bogen, fuellung, bogenTief });
  return { ziel, art, v: TIEF_VERSION, bauch: fuellung ? bauchKennung() : 0, url, lage, fuellung, pruefung };
}

// Regel S11 (20.12.): Selbstprüfung jeder Hose vor dem Anzeigen.
// 1. Bund-Oberkante in der Mitte liegt auf der Soll-Höhe (Toleranz 0,8 % der Bühne, oder höher ging nicht).
// 2. Die Kante ist ein Bogen: Mitte tiefer als die Seiten.
// 3. Über der Kante ist Haut aus der Bauch-Vorlage (keine alte KI-Jeans = kein doppelter Bund), wenn es eine gibt.
// 4. (S10c/S10d) Auch an den Ecken ist über dem Bund Haut, und die Kante folgt überall dem Bogen (keine Dellen).
// Besteht eine Hose nicht, zeigt die App die unveränderte Anprobe (ein Bund, nur höher) und meldet es in der Konsole.
function bundPruefen({ aus, W, hN, cx, hw, z, H, e, ziel, bogen, fuellung, bogenTief }) {
  const fehler = [];
  const kante = (x) => { for (let y = 0; y < hN; y++) if (aus[(y * W + Math.round(x)) * 4 + 3] > 128) return y; return -1; };
  const prozent = (y) => e.y + ((z + y) / H) * e.h;
  const mitte = kante(cx), links = kante(cx - hw * 0.8), rechts = kante(cx + hw * 0.8);
  if (mitte < 0) fehler.push('keine Bund-Kante gefunden');
  else {
    const ist = prozent(mitte), soll = ziel + bogen / 2;
    if (ist - soll > 0.8) fehler.push(`Bund bei ${ist.toFixed(1)} %, Soll ${soll.toFixed(1)} %`);
    if (links >= 0 && rechts >= 0 && mitte <= Math.min(links, rechts)) fehler.push('Bund-Kante ist gerade, kein Bogen');
    // S10d: Die Kante folgt in jeder Spalte dem Bogen (keine Dellen über 2 Pixel)
    let n = 0, dellen = 0;
    for (let x = Math.round(cx - hw * 0.8); x <= cx + hw * 0.8; x++) {   // Ränder: dort schneidet S12 zu
      if (x < 0 || x >= W) continue;
      const k = kante(x);
      if (k < 0) continue;   // seitlich auf den Rumpf zugeschnitten (S12)
      n++;
      if (Math.abs(k - Math.round(bogenTief(x))) > 2) dellen++;
    }
    if (n && dellen / n > 0.02) fehler.push(`Bund-Kante hat Dellen (${Math.round(dellen / n * 100)} % der Spalten)`);
  }
  // S12: In der Taillenzone liegt außerhalb des Rumpfs nichts von Haut-Ebene oder Hose (dort gilt nur das Foto)
  if (fuellung?.aussen > 0) fehler.push(`Haut-Ebene ragt an ${fuellung.aussen} Pixeln über den Rumpf hinaus`);
  // S10c: auch an den Seiten (Ecken) ist über dem Bund nur Haut
  if (fuellung?.ecken > 0.03) fehler.push(`an den Ecken über dem Bund ${Math.round(fuellung.ecken * 100)} % keine Haut`);
  if (avatar?.bauch && !fuellung) fehler.push('Haut über dem Bund fehlt (doppelter Bund möglich)');
  // Direkt über der Kante muss Haut sein, kein Stoff aus der Vorlage (die KI malt unten manchmal Shorts)
  if (fuellung?.dunkel > 0.03) fehler.push(`über dem Bund ${Math.round(fuellung.dunkel * 100)} % Pixel, die keine Haut sind`);
  return { ok: !fehler.length, fehler };
}

// Regel S7c (20.12.): Die Haut liegt immer UNTER der Hose. Oberhalb der neuen Hosenkante nur Haut, darunter nur Hose.
// Problem: Die KI malt die Hose bis zur Taille hoch, S7 setzt den Bund tiefer. Die Hautfüllung (KI-Bild an der alten
// Stelle) zeigte darüber die alte KI-Jeans: doppelter Bund (bei Low Waist besonders stark).
// Lösung (S7e): Haut kommt aus der Bauch-Vorlage der Figur (einmal pro Figur, bauchAnfordern). In der Hautfüllung wird
// je Spalte alles über der neuen Hosenkante durch diese Haut ersetzt; ohne Vorlage-Haut wird die alte Jeans dort
// entfernt. Unter der Kante bleibt die Füllung unverändert. Regel S10: Haut endet an der Stoffkante, ohne Verlauf.
// Verworfen (20.12.): gemalte Bauchhaut (Block), KI-Haut strecken (gibt es nicht), Bauchstreifen der Figur strecken
// (blockig), LaMa (malt Jeans weiter statt Haut).
// S12: zählt nach dem Zuschneiden, ob in der Taillenzone noch Haut-Pixel außerhalb des Rumpfs liegen (soll 0 sein)
function aussenNachher(o, rumpf, zOben, zUnten, flanke) {
  let n = 0;
  // erlaubt: Rumpf + Spiel, und die Flanke (Verlauf zum Arm, S12.5); nie unter dem Arm
  for (let y = zOben; y <= zUnten; y++) for (let x = 0; x < AW; x++) if (o[(y * AW + x) * 4 + 3] > 0 && ((!rumpf.drin(x, y, RUMPF_SPIEL) && !flanke?.[y * AW + x]) || rumpf.arm(x, y))) n++;
  return n;
}
async function fuellungTiefer(e, hose) {
  const f = e.fuellung, bauch = avatar?.bauch;
  if (!f || !bauch) return null;
  const [fb, nb, bb] = await Promise.all([bildLaden(f.url), bildLaden(hose.url), bildLaden(bauch.url)]);
  const pos = (l) => [l.x / 100 * AW, l.y / 100 * AH, l.b / 100 * AW, l.h / 100 * AH];
  const pixel = (b, l) => { const c = leinwand(AW, AH), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, ...pos(l)); return g.getImageData(0, 0, AW, AH); };
  const out = pixel(fb, f), o = out.data;           // Hautfüllung (wird verändert)
  const N = pixel(nb, hose).data;                    // Hose an neuer Stelle
  let B = pixel(bb, bauch).data;                     // Bauch-Vorlage
  const F = pixel(await bildLaden(avatar.url), { x: 0, y: 0, b: 100, h: 100 }).data;   // Foto der Figur
  // Masken der Figur (Shorts, Arme, Top), auf Bühnenpixel umgerechnet
  const pm = await platzhalterMasken(avatar);
  const maske = (namen) => (x, y) => {
    if (!pm) return false;
    const i = Math.floor(y * pm.hoehe / AH) * pm.breite + Math.floor(x * pm.breite / AW);
    return namen.some((n) => pm.masken[n]?.[i]);
  };
  const istArm = maske(['Left-arm', 'Right-arm']), istShorts = maske(['Pants', 'Skirt', 'Belt']), istTop = maske(['Upper-clothes']);
  // echte Haut: nicht zu dunkel und warm (Rot deutlich über Blau)
  const hautOk = (P, j) => (P[j] + P[j + 1] + P[j + 2]) / 3 >= 75 && P[j] - P[j + 2] >= 18;
  const zeile = (p) => Math.max(0, Math.min(AH - 1, Math.round(p / 100 * AH)));
  const y0 = zeile(hose.y), spanne = Math.round(AH * 0.06);
  const kante = new Array(AW).fill(-1);
  for (let x = 0; x < AW; x++) for (let y = y0; y < Math.min(AH, y0 + spanne); y++) if (N[(y * AW + x) * 4 + 3] > 128) { kante[x] = y; break; }
  const mit = kante.map((v, x) => (v >= 0 ? x : -1)).filter((x) => x >= 0);
  if (!mit.length) return null;
  const kn = (x) => { if (kante[x] >= 0) return kante[x]; let b = mit[0]; for (const q of mit) if (Math.abs(q - x) < Math.abs(b - x)) b = q; return kante[b]; };
  const mitteX = (mit[0] + mit[mit.length - 1]) / 2, halbX = Math.max(1, (mit[mit.length - 1] - mit[0]) / 2);
  // Regel S13 (20.12.): Low ohne KI. Die Bauch-Vorlage zeigt nur bis knapp über Mid Haut, darunter malt die KI
  // wieder Stoff. Sitzt der Bund tiefer, wird die Haut je Spalte bis 2 Pixel unter den Bund verlängert: die Haut
  // direkt über dem Ende wird nach unten gespiegelt (Struktur läuft weiter) und zum Bund hin leicht abgedunkelt.
  // Höchstens 6 % der Bildhöhe; reicht das nicht, bleibt die Selbstprüfung (S11) zuständig.
  {
    const E = new Uint8ClampedArray(B);
    const saumY = zeile((avatar.topSaum ?? avatar.shortsOben ?? 0) + 1.5), maxVerl = Math.round(AH * 0.06);
    const hautB = (x, y) => { const j = (y * AW + x) * 4; return B[j + 3] > 200 && hautOk(B, j); };
    const ende = new Int32Array(AW).fill(-1);
    for (const x of mit) {
      const k = kante[x];
      if (!hautB(x, Math.min(saumY, k - 1))) continue;          // oben keine Haut (Arm, Rand): nicht verlängern
      let y = saumY;
      while (y < k + 2 && !(!hautB(x, y) && !hautB(x, y + 1) && !hautB(x, y + 2))) y++;
      if (y < k + 2) ende[x] = y;
    }
    // Ende über ±6 Spalten glätten (Median), sonst zackige Grenze
    const glatt = new Int32Array(AW).fill(-1);
    for (const x of mit) {
      if (ende[x] < 0) continue;
      const w = []; for (let d = -6; d <= 6; d++) if (ende[x + d] >= 0) w.push(ende[x + d]);
      w.sort((a, b) => a - b); glatt[x] = w[w.length >> 1];
    }
    for (const x of mit) {
      const e0 = glatt[x], k = kante[x];
      if (e0 < 0 || k + 2 - e0 > maxVerl) continue;
      for (let y = e0; y <= Math.min(AH - 1, k + 2); y++) {
        if (istArm(x, y)) continue;
        const src = Math.max(saumY, 2 * e0 - y - 1), q = (src * AW + x) * 4, j = (y * AW + x) * 4;
        if (!(B[q + 3] > 200 && hautOk(B, q))) continue;
        const t = (y - e0) / Math.max(1, k + 2 - e0), f = 1 - 0.06 * t;
        E[j] = B[q] * f; E[j + 1] = B[q + 1] * f; E[j + 2] = B[q + 2] * f; E[j + 3] = 255;
      }
    }
    // Übergang an der Grenze weich machen (senkrecht 5 Zeilen mitteln)
    const R = new Uint8ClampedArray(E);
    for (const x of mit) {
      const e0 = glatt[x]; if (e0 < 0) continue;
      for (let y = e0 - 3; y <= e0 + 3; y++) {
        if (y < 2 || y >= AH - 2) continue;
        const j = (y * AW + x) * 4; if (R[j + 3] < 200) continue;
        for (let c = 0; c < 3; c++) { let sm = 0; for (let d = -2; d <= 2; d++) sm += R[((y + d) * AW + x) * 4 + c]; E[j + c] = sm / 5; }
      }
    }
    B = E;
  }
  let dunkelN = 0, nahN = 0;   // für die Selbstprüfung (S11): dunkle Vorlage-Pixel direkt über der Kante
  const untenStart = zeile(avatar.shortsOben ?? 0) - 2;
  const gefuellt = [];   // S10c: aufgefüllte Pixel (werden danach geglättet, sonst Treppenstufen)   // S10c füllt nur ab der Shorts-Oberkante (nicht ins Top)
  for (let x = 0; x < AW; x++) {
    const k = kn(x), ende = Math.min(AH - 1, k + 2);
    // nur die Mitte prüfen (Ränder: Schatten neben dem Arm); die Haut wird trotzdem in jeder Spalte eingesetzt
    if (Math.abs(x - mitteX) <= halbX * 0.7) for (let y = Math.max(0, k - 8); y < k; y++) {
      const j = (y * AW + x) * 4;
      // keine Haut: dunkel, oder nicht warm (Haut: Rot deutlich über Blau; Jeans, Stoff, Grau nicht)
      if (B[j + 3] > 200) { nahN++; if (B[j] + B[j + 1] + B[j + 2] < 3 * 70 || B[j] - B[j + 2] < 18) dunkelN++; }
    }
    for (let y = 0; y <= ende; y++) {
      const j = (y * AW + x) * 4, a = B[j + 3] / 255;
      // Regel S10c (20.12.): Lückenlos. Im Eckbereich (ab Shorts-Oberkante, innerhalb der Hosenbreite, kein Arm)
      // muss über dem Bund echte Haut sein. Fehlt dort die Vorlage (darunter lägen Shorts der Figur) oder ist die
      // Vorlage selbst dunkel/nicht hautfarben (mitgemalter Schatten neben dem Arm), wird die nächste echte Haut
      // derselben Zeile seitlich weitergeführt. Arme, Top und heller Hintergrund bleiben, wie sie sind.
      const ecke = y >= untenStart && x >= mit[0] && x <= mit[mit.length - 1] && !istArm(x, y);
      // Nur dort, wo im Foto die Shorts der Figur liegen (sonst verschmiert es Haut und Top-Saum zu Streifen)
      if (ecke && istShorts(x, y) && !(a > 0.8 && hautOk(B, j))) {
        {
          let gefunden = false;
          for (let d = 1; d < 120 && !gefunden; d++) for (const xx of [x + (x < mitteX ? d : -d), x - (x < mitteX ? d : -d)]) {
            if (xx < 0 || xx >= AW) continue;
            const q = (y * AW + xx) * 4;
            if (B[q + 3] > 200 && hautOk(B, q)) { o[j] = B[q]; o[j + 1] = B[q + 1]; o[j + 2] = B[q + 2]; o[j + 3] = 255; gefunden = true; gefuellt.push(j); break; }
          }
          if (gefunden) continue;
        }
      }
      if (a <= 0) { o[j + 3] = 0; continue; }   // keine Vorlage-Haut: alte KI-Jeans über der Kante entfernen
      // Regel S10: kein Schatten, kein Verlauf auf der Haut. Die Haut reicht 2 Pixel unter die Hose (dort deckt
      // die Hose sie ganz ab), damit an der scharfen Stoffkante keine Lücke entsteht.
      for (let c = 0; c < 3; c++) o[j + c] = B[j + c];
      o[j + 3] = 255 * a;
    }
  }
  // Regel S12.2: In der Taillenzone (4 % über der Shorts-Oberkante bis 6 % unter dem Bund) liegt die Haut-Ebene nur
  // innerhalb des Rumpfs aus dem Foto. Alles andere (KI-Arm, KI-Taille, Hintergrund) kommt aus dem Foto.
  const rumpf = await rumpfMaske(avatar);
  let aussenN = 0, zOben = 0, zUnten = -1;
  if (rumpf) {
    zOben = Math.max(0, zeile((avatar.shortsOben ?? 40) - 4)); zUnten = Math.min(AH - 1, Math.max(...mit.map((x) => kante[x])) + Math.round(AH * 0.06));
    // Regel S12.6 (21.12., Jeansrock): Die Zone endet über dem Saum des Teils. Bei kurzen Röcken und Shorts reichte
    // sie sonst bis auf die Oberschenkel; dort liegt kein Rumpf, die Haut-Ebene wurde gelöscht und unter dem Saum
    // erschien ein harter Streifen (Lücke, darin die Shorts der Figur). Lange Hosen: Saum weit unten, keine Änderung.
    {
      let saumOben = AH;
      for (let x = Math.round(mitteX - halbX * 0.5); x <= mitteX + halbX * 0.5; x++) {
        let u = -1; for (let y = AH - 1; y >= 0; y--) if (N[(y * AW + x) * 4 + 3] > 128) { u = y; break; }
        if (u >= 0 && u < saumOben) saumOben = u;
      }
      zUnten = Math.min(zUnten, saumOben - 4);
    }
    for (let y = zOben; y <= zUnten; y++) for (let x = 0; x < AW; x++) {
      const j = (y * AW + x) * 4;
      // Spiel nur unter dem Top-Saum (dort wird danach Haut ergänzt), darüber streng der Rumpf
      const spiel = y >= zeile((avatar.topSaum ?? avatar.shortsOben ?? 0) + 0.4) ? RUMPF_SPIEL : 0;
      if (o[j + 3] > 0 && (!rumpf.drin(x, y, spiel) || rumpf.arm(x, y))) { o[j + 3] = 0; aussenN++; }
    }
  }
  let saumSpalte = new Int32Array(AW).fill(AH), flanke = null;
  // S12.3: Ränder aus der Quelle nicht übernehmen. Zwischen Top-Saum und Bund ist im Rumpf jedes Pixel echte Haut:
  // was dort nicht hautfarben ist (dunkle Punkte am Rand der Bauch-Vorlage), wird durch die nächste Haut weiter innen
  // derselben Zeile ersetzt.
  if (rumpf) {
    const saumZ = zeile((avatar.topSaum ?? avatar.shortsOben ?? 0) + 0.4);
    // Top-Saum je Spalte: Das Top hängt an den Seiten oft tiefer oder höher als in der Mitte. Unterste Zeile mit
    // Top-Stoff in dieser Spalte (Bereich ±4 % um den Saum in der Mitte), +2 Zeilen.
    saumSpalte = new Int32Array(AW).fill(saumZ);
    for (let x = 0; x < AW; x++) {
      let u = -1;
      for (let y = Math.max(0, saumZ - Math.round(AH * 0.04)); y < Math.min(AH, saumZ + Math.round(AH * 0.03)); y++) if (istTop(x, y)) u = y;
      if (u >= 0) saumSpalte[x] = u + 2; else saumSpalte[x] = -1;
    }
    // Spalten ohne Top (neben dem Rumpf, am Arm): Saum der nächsten Spalte mit Top (nach innen)
    for (let x = 0; x < AW; x++) if (saumSpalte[x] < 0) {
      const schritt = x < mitteX ? 1 : -1; let q = x;
      while (q >= 0 && q < AW && saumSpalte[q] < 0 && Math.abs(q - x) < 80) q += schritt;
      saumSpalte[x] = q >= 0 && q < AW && saumSpalte[q] >= 0 ? saumSpalte[q] : saumZ;
    }
    const echteHaut = (j) => hautOk(o, j);
    for (let x = 0; x < AW; x++) for (let y = Math.min(saumZ, saumSpalte[x]); y < (kante[x] >= 0 ? kante[x] : kn(x)); y++) {
      if (y < saumSpalte[x]) continue;
      if (!rumpf.drin(x, y, RUMPF_SPIEL) || rumpf.arm(x, y)) continue;
      // im Spiel außerhalb des Rumpfs nur füllen, wo im Foto Shorts oder dunkler Schatten liegen (nicht Hintergrund)
      const j = (y * AW + x) * 4;
      if (!rumpf.drin(x, y)) {
        const jf = (y * AW + x) * 4;
        // Hintergrund oder hautfarben im Foto: das Foto zeigt es richtig, Haut-Ebene dort durchsichtig
        if (!istShorts(x, y) && (F[jf] + F[jf + 1] + F[jf + 2]) / 3 >= 90) { o[j + 3] = 0; continue; }
      }
      if (o[j + 3] > 200 && echteHaut(j)) continue;
      const nachInnen = x < mitteX ? 1 : -1;
      for (let d = 1; d < 60; d++) {
        const q = (y * AW + x + nachInnen * d) * 4;
        if (o[q + 3] > 200 && echteHaut(q)) { o[j] = o[q]; o[j + 1] = o[q + 1]; o[j + 2] = o[q + 2]; o[j + 3] = 255; gefuellt.push(j); break; }
      }
    }
  }
  // Regel S12.5: Flanke = Verlauf. Wo der Arm am Rumpf anliegt, lag im Foto zwischen Bauch und Arm nur Fremdes
  // (Shorts, Saum, Schatten). Dieser Streifen wird je Zeile als glatter Verlauf gemalt: von der Bauchhaut 14 Pixel
  // vor dem Arm bis zur Armfarbe (9 Pixel im Arm, wie der Armrand in der Arm-Ebene, S12.4). Keine Linie möglich.
  if (rumpf) {
    const BREIT = 14;
    flanke = new Uint8Array(AW * AH);
    const yBis = Math.min(AH, Math.max(...mit.map((x) => kante[x])) + 2);
    for (let y = Math.max(0, Math.min(...saumSpalte) - Math.round(AH * 0.02)); y < yBis; y++) {
      if (rumpf.l[y] < 0) continue;
      for (const seite of [-1, 1]) {
        // Arm von der Rumpfkante aus suchen (±12 px)
        const kanteR = seite < 0 ? rumpf.l[y] : rumpf.r[y];
        let ax = -1;
        for (let d = -12; d <= 12 && ax < 0; d++) { const x = kanteR - seite * 12 + seite * (d + 12); if (x >= 0 && x < AW && rumpf.arm(x, y)) ax = x; }
        if (ax < 0) continue;
        // Startpunkt: erste echte Bauchhaut ab 14 px vor dem Arm nach innen (unter dem Top-Saum dieser Spalte)
        let breit = -1;
        const startOk = (d) => {
          const x = ax - seite * d; if (x < 0 || x >= AW) return false;
          const j = (y * AW + x) * 4;
          return !istTop(x, y) && y < kn(x) && o[j + 3] > 200 && hautOk(o, j);
        };
        for (let d = BREIT; d <= 30 && breit < 0; d++) if (startOk(d)) breit = d;
        for (let d = BREIT - 1; d >= 4 && breit < 0; d--) if (startOk(d)) breit = d;   // Top reicht weit herunter: näher am Arm
        const xa = ax + seite * 9;
        if (xa < 0 || xa >= AW) continue;
        const ja = (y * AW + xa) * 4;
        if (breit >= 0) {
          const xb = ax - seite * breit, jb = (y * AW + xb) * 4;
          for (let k = 1; k < breit; k++) {
            const x = xb + seite * k;
            if (y >= kn(x) || istTop(x, y)) continue;
            const t = k / breit, j = (y * AW + x) * 4;
            o[j] = o[jb] * (1 - t) + F[ja] * t; o[j + 1] = o[jb + 1] * (1 - t) + F[ja + 1] * t; o[j + 2] = o[jb + 2] * (1 - t) + F[ja + 2] * t; o[j + 3] = 255;
            gefuellt.push(j); flanke[y * AW + x] = 1;
          }
        } else {
          // Auf Höhe des Tops: echte Lücke (Haut-Ebene leer, Foto zeigt Spalt/Schatten) zwischen Rumpf und Arm.
          // Verlauf von der Farbe, die direkt innen neben der Lücke zu sehen ist, zur Armfarbe. Vorhandenes bleibt.
          const leer = (x) => o[(y * AW + x) * 4 + 3] < 200 && !istTop(x, y) && !rumpf.arm(x, y);
          let x1 = ax - seite;
          if (x1 < 0 || x1 >= AW || !leer(x1)) continue;
          let x0 = x1;
          while (x0 - seite >= 0 && x0 - seite < AW && leer(x0 - seite) && Math.abs(x0 - ax) < 12) x0 -= seite;
          const xb = x0 - seite; if (xb < 0 || xb >= AW) continue;
          const jb = (y * AW + xb) * 4, Q = o[jb + 3] > 200 ? o : F;
          const n = Math.abs(ax - xb);
          for (let k = 1; k < n; k++) {
            const x = xb + seite * k, t = k / n, j = (y * AW + x) * 4;
            if (y >= kn(x)) continue;
            o[j] = Q[jb] * (1 - t) + F[ja] * t; o[j + 1] = Q[jb + 1] * (1 - t) + F[ja + 1] * t; o[j + 2] = Q[jb + 2] * (1 - t) + F[ja + 2] * t; o[j + 3] = 255;
            flanke[y * AW + x] = 1;
          }
        }
      }
    }
  }
  // S10c: aufgefüllte Pixel zweimal mit ihren hautfarbenen Nachbarn mitteln (5×5), damit sie weich übergehen
  for (let runde = 0; runde < 2; runde++) {
    const neuW = gefuellt.map((j) => {
      const p = j / 4, x = p % AW, y = (p - x) / AW, sum = [0, 0, 0];
      let n = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || xx >= AW || yy < 0 || yy >= AH) continue;
        const q = (yy * AW + xx) * 4;
        if (o[q + 3] > 200 && hautOk(o, q)) { sum[0] += o[q]; sum[1] += o[q + 1]; sum[2] += o[q + 2]; n++; }
      }
      return n ? sum.map((v) => v / n) : null;
    });
    gefuellt.forEach((j, i) => { if (neuW[i]) { o[j] = neuW[i][0]; o[j + 1] = neuW[i][1]; o[j + 2] = neuW[i][2]; } });
  }
  // S11 (S10c): über die ganze Breite prüfen, was man direkt über der Kante wirklich sieht (Füllung oder Figur)
  let eckN = 0, eckSchlecht = 0;
  const saumZeile = zeile((avatar.topSaum ?? avatar.shortsOben ?? 0) + 0.3);
  for (const x of mit) {
    const k = kante[x];
    for (let y = Math.max(untenStart, k - 6); y < k; y++) {
      const j = (y * AW + x) * 4;
      // Arm, oder das eigene Top der Figur samt Saum (ein High-Bund sitzt darunter; der Saum fehlt oft in der Erkennung)
      if (istArm(x, y) || (o[j + 3] <= 200 && (istTop(x, y) || y <= saumZeile))) continue;
      const P = o[j + 3] > 200 ? o : F;
      const lum = (P[j] + P[j + 1] + P[j + 2]) / 3;
      if (lum > 225) continue;   // heller Hintergrund neben dem Körper
      eckN++;
      if (lum < 70 || P[j] - P[j + 2] < 18) eckSchlecht++;
    }
  }
  let x0 = AW, ya = AH, x1 = -1, y1 = -1;
  for (let y = 0; y < AH; y++) for (let x = 0; x < AW; x++) if (o[(y * AW + x) * 4 + 3] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < ya) ya = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const c = leinwand(AW, AH); c.getContext('2d').putImageData(out, 0, 0);
  const W = x1 - x0 + 1, H = y1 - ya + 1, z = leinwand(W, H);
  z.getContext('2d').drawImage(c, x0, ya, W, H, 0, 0, W, H);
  return { url: z.toDataURL('image/png'), x: x0 / AW * 100, y: ya / AH * 100, b: W / AW * 100, h: H / AH * 100, dunkel: nahN ? dunkelN / nahN : 0, ecken: eckN ? eckSchlecht / eckN : 0, aussen: rumpf ? aussenNachher(o, rumpf, zOben, zUnten, flanke) : 0 };
}

// Regel S7e (20.12.): Bauch-Vorlage, einmal pro Figur. Die Shorts-Gegend der Figur (seitlich etwas breiter) wird auf
// dem Mac einmal als freier Bauch gemalt (lokal-ki/bauch.py, Stable Diffusion Inpainting mit festem Befehl, 4 Versuche,
// der mit der meisten Haut im Hautton der Figur gewinnt). Gespeichert in der Figur (avatar.bauch).
// Ohne Mac (Online-Version) gibt es keine Vorlage, dann bleibt es beim bisherigen Stand.
// v2 (20.12.): Maske reicht bis an den Saum des Tops (vorher blieb dort ein heller Streifen alter Haut, Regel S10)
// v3: 6 Versuche, Flecken (Tattoo-artige Fehler der KI) fließen in die Auswahl ein
// v4: Grenze zum Top-Saum bei Helligkeit 55 statt 90 (Haut im Schatten gab eine Kerbe, dort schaute alte Haut durch)
// v5: Maske nach oben nur bis zu Top/Arm laut Erkennung (v4 lief über die Arme, die KI malte Jeans)
// v6: Bewertung nur im oberen Teil (unten malt die KI Shorts, das verdeckt die Hose)
// v7: Grenze nach oben = Top/Arm laut Erkennung ODER dunkel (v5/v6 berührten den Top-Saum, die KI malte Stoffbänder)
// v8: zweiter Durchgang malt Haut bis zur tiefsten Low-Bundhöhe (vorher Shorts ab ~46 %)
// v9: zurück auf einen Durchgang (= v7)
const BAUCH_VERSION = 9;
let bauchLaeuft = null;
export function bauchAnfordern() {
  if (!avatar || avatar.bauch?.v === BAUCH_VERSION || bauchLaeuft) return;
  const fuer = avatar;
  bauchLaeuft = (async () => {
    if (!(await lokalVerfuegbar())) return;
    const koerper = await figurVermessen(fuer);
    const p = await platzhalterMasken(fuer);
    if (!p || !koerper || fuer.shortsOben == null) return;
    const { masken, breite: mb, hoehe: mh } = p;
    // Maske: Unterteile der Figur bis knapp unter die tiefste Bundhöhe, seitlich breiter (sonst bleiben schwarze Ränder)
    const m = new Uint8Array(mb * mh);
    for (const n of ['Pants', 'Skirt', 'Belt']) { const q = masken[n]; if (q) for (let i = 0; i < m.length; i++) if (q[i]) m[i] = 1; }
    const yMax = Math.min(mh, Math.round((fuer.shortsOben + BUND_ZIEL.low + BUND_STREIFEN + 3) / 100 * mh));
    m.fill(0, yMax * mb);
    // Hautstreifen zwischen Top-Saum und Shorts mit dazunehmen: je Spalte von der Shorts-Oberkante nach oben bis
    // zum Top oder Arm (laut Erkennung), höchstens 3 % der Höhe. Nur Spalten innerhalb des Rumpfs.
    {
      const top = masken['Upper-clothes'], armL = masken['Left-arm'], armR = masken['Right-arm'];
      const fc = leinwand(mb, mh), fgc = fc.getContext('2d', { willReadFrequently: true });
      fgc.drawImage(await bildLaden(fuer.url), 0, 0, mb, mh);
      const fd = fgc.getImageData(0, 0, mb, mh).data;
      const dunkel = (i) => (fd[i * 4] + fd[i * 4 + 1] + fd[i * 4 + 2]) / 3 < 70;   // Saum des Tops (Haut im Schatten ~90)
      const halt = (i) => (top && top[i]) || (armL && armL[i]) || (armR && armR[i]) || dunkel(i);
      const maxH = Math.round(mh * 0.03);
      for (let x = 0; x < mb; x++) {
        let y0 = -1;
        for (let y = 0; y < yMax; y++) if (m[y * mb + x]) { y0 = y; break; }
        if (y0 < 0) continue;
        let y = y0 - 1;
        for (; y >= Math.max(0, y0 - maxH) && !halt(y * mb + x); y--) m[y * mb + x] = 1;
        if (y < y0 - maxH) for (let q = y0 - 1; q >= y0 - maxH; q--) m[q * mb + x] = 0;   // kein Top gefunden: Außenseite, nichts nehmen
      }
    }
    const rx = Math.max(2, Math.round(mb * 0.018)), breit = new Uint8Array(m);
    for (let y = 0; y < mh; y++) for (let x = 0; x < mb; x++) if (m[y * mb + x]) for (let d = -rx; d <= rx; d++) { const xx = x + d; if (xx >= 0 && xx < mb) breit[y * mb + xx] = 1; }
    const mc = leinwand(mb, mh), mg = mc.getContext('2d'), md = mg.createImageData(mb, mh);
    for (let i = 0; i < breit.length; i++) { const v = breit[i] ? 255 : 0; md.data[i * 4] = md.data[i * 4 + 1] = md.data[i * 4 + 2] = v; md.data[i * 4 + 3] = 255; }
    mg.putImageData(md, 0, 0);
    const maske = leinwand(AW, AH), mk = maske.getContext('2d');
    mk.imageSmoothingEnabled = false; mk.drawImage(mc, 0, 0, AW, AH);
    const figur = leinwand(AW, AH);
    figur.getContext('2d').drawImage(await bildLaden(fuer.url), 0, 0, AW, AH);
    const antwort = await fetch('bauch', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      // bis: tiefste Stelle, an der Haut sein muss (Mitte eines Low-Bunds + Rand), Regel S9/S11
      body: JSON.stringify({ figur: figur.toDataURL('image/png'), maske: maske.toDataURL('image/png'), haut: koerper.haut,
        bis: null }),   // zweiter Durchgang (bis) ist aus: die KI malte dort Jeans und Piercings (v8, 20.12.)
    });
    const r = await antwort.json();
    if (!antwort.ok || !r.bild) throw new Error(r.fehler || 'Bauch-KI fehlgeschlagen');
    // nur den Masken-Bereich behalten (weiche Kante), zugeschnitten
    const erg = await bildLaden(r.bild);
    const c = leinwand(AW, AH), g = c.getContext('2d');
    g.drawImage(erg, 0, 0, AW, AH);
    g.globalCompositeOperation = 'destination-in';
    g.filter = 'blur(1.5px)';
    g.drawImage(maske, 0, 0);
    g.filter = 'none';
    // weiße Maske hat überall Deckkraft 255: Alpha aus der Helligkeit der Maske übernehmen
    const d = g.getImageData(0, 0, AW, AH), mdat = mk.getImageData(0, 0, AW, AH).data;
    let x0 = AW, y0 = AH, x1 = -1, y1 = -1;
    for (let i = 0, y = 0; y < AH; y++) for (let x = 0; x < AW; x++, i += 4) {
      d.data[i + 3] = mdat[i];
      if (mdat[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) return;
    g.globalCompositeOperation = 'source-over';
    g.putImageData(d, 0, 0);
    const W = x1 - x0 + 1, H = y1 - y0 + 1, z = leinwand(W, H);
    z.getContext('2d').drawImage(c, x0, y0, W, H, 0, 0, W, H);
    if (avatar?.id !== fuer.id) return;
    avatar.bauch = { v: BAUCH_VERSION, zeit: Date.now(), url: z.toDataURL('image/png'), x: x0 / AW * 100, y: y0 / AH * 100, b: W / AW * 100, h: H / AH * 100, gewaehlt: r.gewaehlt, bewertung: r.bewertung };
    await metaSchreiben('avatar', avatar);
    app.neuZeichnen?.();
  })().catch((f) => console.warn('Bauch-Vorlage fehlt', f)).finally(() => { bauchLaeuft = null; });
}

// Oberkante des Bunds einer fertigen Hose (in % der Bühne): erste Zeile, in der die mittlere Hälfte überwiegend deckt
// UND den Farbton der Hose hat (Regel S7d, 20.12.): Die ausgeschnittene Hosen-Ebene enthält oben oft noch ein Stück
// vom Top der Figur. Nur nach Deckung gemessen galt dieser Top-Rest als Bund (gemessen 39,4 % statt echter 43,4 %),
// die Hose wurde viel zu weit verschoben: schwarzer Streifen, doppelter Bund.
// Farbton = Anteile von Rot/Grün/Blau unabhängig von der Helligkeit, Bezug: Mitte der Hose (25–60 % der Höhe).
// Unterscheidet sich die Hose im Farbton nicht vom Top (z. B. Schwarz auf Schwarz), gilt die Deckung wie bisher.
// Gemessen wird am Rohbild vor dem Farbangleich (urlRoh): Der Angleich färbt den schwarzen Top-Rest sonst jeansblau.
export async function bundMessen(ebene) {
  const b = await bildLaden(ebene.urlRoh || ebene.url);
  const W = b.naturalWidth, H = b.naturalHeight;
  const c = leinwand(W, H), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(b, 0, 0);
  const d = g.getImageData(0, 0, W, H).data;
  const x0 = Math.round(W / 4), x1 = Math.round((3 * W) / 4);
  const ton = (j) => { const s = d[j] + d[j + 1] + d[j + 2] + 1; return [d[j] / s, d[j + 1] / s, d[j + 2] / s]; };
  const proben = [[], [], []];
  for (let y = Math.round(H * 0.25); y < H * 0.6; y += 2) for (let x = x0; x < x1; x += 2) {
    const j = (y * W + x) * 4;
    if (d[j + 3] > 200) { const t = ton(j); for (let k = 0; k < 3; k++) proben[k].push(t[k]); }
  }
  const bezug = proben.map((p) => { p.sort((a, z) => a - z); return p.length ? p[Math.floor(p.length / 2)] : 1 / 3; });
  const neutral = Math.max(...bezug) - Math.min(...bezug) < 0.03;   // grau/schwarz/weiß: Farbton taugt nicht
  const passt = (j) => { const t = ton(j); return Math.hypot(t[0] - bezug[0], t[1] - bezug[1], t[2] - bezug[2]) < 0.04; };
  const zeileOk = (y) => {
    let n = 0, m = 0;
    for (let x = x0; x < x1; x++) { const j = (y * W + x) * 4; if (d[j + 3] > 128) { n++; if (neutral || passt(j)) m++; } }
    return n > (x1 - x0) * 0.35 && m > (x1 - x0) * 0.3;
  };
  for (let y = 0; y < H - 2; y++) if (zeileOk(y) && zeileOk(y + 1) && zeileOk(y + 2)) return ebene.y + (y / H) * ebene.h;
  return ebene.y;
}

// Regel O11 (21.12.) – Selbstprüfung für Oberteile, wie S11 bei Hosen. Geprüft wird die fertige Ebene:
//   1. Symmetrie: Ein getragenes Oberteil ist links und rechts der Körpermitte etwa gleich breit. Ein abstehender
//      Lappen (weißes T-Shirt 21.12.: Schleife an der Taille) macht eine Seite deutlich breiter.
//   2. Länge: Der Saum liegt in der Nähe der Vorgabe (sonst hat die KI ein Crop-Top gemalt).
// Liefert { ok, gruende, wert } – wert = Summe der Abweichungen, kleiner ist besser (für die Wahl zwischen Versuchen).
export const OBERTEIL_PRUEFUNG = { seite: 1.0, anteil: 0.15, saum: 3 };   // % der Bühnenbreite, Zeilenanteil, % der Höhe
// Geprüft wird die Stoff-Maske (`ebene.stoff`, nur was die KI als Stoff gemalt hat). Die fertige Ebene selbst taugt
// nicht: Mit `ganz` hat sie immer den Umriss der Figur bis zum Saum.
export async function oberteilPruefen(ebene, zielSaum = null) {
  const quelle = ebene.stoff || ebene.url;
  const hoehe = ebene.stoff ? (ebene.stoffH ?? ebene.h) : ebene.h;   // die Stoff-Maske wird beim Kappen nicht gekürzt
  const b = await bildLaden(quelle);
  const W = b.naturalWidth, H = b.naturalHeight;
  const c = leinwand(W, H), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(b, 0, 0);
  const d = g.getImageData(0, 0, W, H).data;
  const pxZuProzent = ebene.b / W;   // ein Pixel der Ebene in % der Bühnenbreite
  const zeilen = [];
  for (let y = 0; y < H; y++) {
    let l = -1, r = -1;
    for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 128) { if (l < 0) l = x; r = x; }
    if (l >= 0) zeilen.push([y, l, r]);
  }
  const gruende = [];
  let wert = 0;
  // Nur der Rumpf: unterhalb der Ärmel (breiteste Zeilen in den oberen 60 %) bis 75 % der Höhe. Ärmel und Arme sind
  // je nach Haltung ungleich und zählen nicht. Kalibriert 21.12.: kaputtes Shirt 32 % schiefe Zeilen, saubere 5 %.
  if (zeilen.length > 10) {
    const maxB = Math.max(...zeilen.map(([, l, r]) => r - l));
    let aermelEnde = 0;
    for (const [y, l, r] of zeilen) if (r - l > 0.9 * maxB && y < H * 0.6) aermelEnde = y;
    const rumpf = zeilen.filter(([y]) => y > aermelEnde + H * 0.03 && y < H * 0.75);
    if (rumpf.length > 10) {
      const mitten = rumpf.map(([, l, r]) => (l + r) / 2).sort((a, z) => a - z);
      const cx = mitten[Math.floor(mitten.length / 2)];
      const schief = rumpf.map(([, l, r]) => Math.abs((cx - l) - (r - cx)) * pxZuProzent);
      const anteil = schief.filter((s) => s > OBERTEIL_PRUEFUNG.seite).length / rumpf.length;
      wert += anteil * 10;
      if (anteil > OBERTEIL_PRUEFUNG.anteil) gruende.push(`Seite steht ab (${Math.round(anteil * 100)} % der Rumpfzeilen schief)`);
    }
  }
  if (zielSaum != null) {
    const ist = await saumMessen({ ...ebene, url: quelle, h: hoehe });
    const ab = Math.abs(ist - zielSaum * 100);
    wert += ab / OBERTEIL_PRUEFUNG.saum;
    if (ab > OBERTEIL_PRUEFUNG.saum) gruende.push(`Saum bei ${ist.toFixed(1)} % statt ${(zielSaum * 100).toFixed(1)} %`);
  }
  return { ok: !gruende.length, gruende, wert: +wert.toFixed(2) };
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
  // fester Schritt für jedes Foto: Figur vermessen (haut.js); ältere Figuren werden hier nachgemessen
  if (avatar && !avatar.koerper) await figurVermessen(avatar);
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
  // Regel S7c: Saum des Platzhalter-Tops der Figur (Median der Spalten im mittleren Drittel), Grenze für die Haut
  if (avatar && avatar.topSaum == null) {
    try {
      const p = await platzhalterMasken(avatar);
      const m = p?.masken?.['Upper-clothes'];
      if (m) {
        const tiefen = [];
        for (let x = Math.round(p.breite / 3); x < (2 * p.breite) / 3; x++) for (let y = p.hoehe - 1; y >= 0; y--) if (m[y * p.breite + x]) { tiefen.push(y); break; }
        if (tiefen.length) {
          tiefen.sort((a, z) => a - z);
          avatar.topSaum = +((tiefen[Math.floor(tiefen.length / 2)] + 1) / p.hoehe * 100).toFixed(2);
          await metaSchreiben('avatar', avatar);
        }
      }
    } catch (f) { console.warn('Top-Saum nicht gemessen', f); }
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
