// Schneidet ein Kleidungsstück aus einem Foto aus – mit der KI-Kleidungserkennung (ki.js).
// Klappt bei flach gelegten Teilen, Produktfotos und Fotos, auf denen jemand das Teil trägt
// (Haut, Hände und andere Kleidung werden dann weggelassen).
import { erkennen, freistellMaske, artErkennen } from './ki.js';
import { ladeBild, zuschneiden } from './bild.js';
import { feinschnitt, abstimmen, formErkennen, farbeErkennen, hintergrundAbschaelen } from './schnitt.js';
import { protokoll } from './hinzufuegen.js';
import { produktfoto, formIdealisieren } from './produktfoto.js';

const MAX_GROESSE = 900;
const KATEGORIE_VON = { rock: 'hosen', hose: 'hosen', oberteil: 'oberteile', kleid: 'kleider', jacke: 'jacken', schuhe: 'schuhe', accessoire: 'accessoires' };
const OBEN = ['Upper-clothes', 'Scarf'];
const UNTEN = ['Pants', 'Skirt', 'Belt'];
const KLEID = ['Dress'];
const SCHUHE = ['Left-shoe', 'Right-shoe'];
const MENSCH = ['Face', 'Hair', 'Left-arm', 'Right-arm', 'Left-leg', 'Right-leg'];

export async function freistellen(quelle, { glaetten = true } = {}) {
  const bild = await ladeBild(quelle);
  const f = Math.min(1, MAX_GROESSE / Math.max(bild.naturalWidth, bild.naturalHeight));
  const W = Math.round(bild.naturalWidth * f), H = Math.round(bild.naturalHeight * f);
  const leinwand = document.createElement('canvas');
  leinwand.width = W; leinwand.height = H;
  const ctx = leinwand.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bild, 0, 0, W, H);

  bild.src = ''; // großes Originalfoto freigeben, ab hier reicht die verkleinerte Leinwand
  const { masken } = await erkennen(leinwand.toDataURL('image/jpeg', 0.92));
  protokoll('Teil ausschneiden');
  const N = W * H;
  const anteil = (namen) => {
    let n = 0;
    for (const name of namen) { const m = masken[name]; if (m) for (let i = 0; i < N; i++) if (m[i] > 127) n++; }
    return n / N;
  };

  // Was ist es hauptsächlich? (Stiefel erkennt das Modell oft als „Hose“ – das korrigiert unten die Form)
  const anteile = { oberteile: anteil(OBEN), hosen: anteil(UNTEN), kleider: anteil(KLEID), schuhe: anteil(SCHUHE) };
  let kategorie = Object.entries(anteile).sort((a, b) => b[1] - a[1])[0][0];
  const getragen = anteil(MENSCH) > 0.015;

  // Welche Klassen gehören zum Teil? Trägt es jemand, nur die passende Kleidungsart.
  let klassen = [...OBEN, ...UNTEN, ...KLEID, ...SCHUHE];
  if (getragen) klassen = { oberteile: OBEN, hosen: UNTEN, kleider: [...KLEID, ...OBEN], schuhe: SCHUHE }[kategorie];
  const maske = new Uint8Array(N);
  for (const name of klassen) { const m = masken[name]; if (m) for (let i = 0; i < N; i++) if (m[i] > 127) maske[i] = 1; }

  const stuecke = grosseStuecke(maske, W, H);
  if (kategorie === 'hosen' && !getragen && stuecke === 2 && sindNebeneinander(maske, W, H)) kategorie = 'schuhe';
  loecherFuellen(maske, W, H);

  const daten = ctx.getImageData(0, 0, W, H);
  const haut = new Uint8Array(N);
  for (const name of MENSCH) { const mm = masken[name]; if (mm) for (let i = 0; i < N; i++) if (mm[i] > 127) haut[i] = 1; }
  // Genaue Kanten von der Freistell-KI; klappt das nicht (z. B. zu wenig Speicher), der bisherige Farbvergleich
  let hintenF1 = null;
  try {
    protokoll('Kanten genau ausschneiden');
    const alpha = await freistellMaske(leinwand);
    // Regel F1: Schritt 1 ist immer ein sauberer weißer Hintergrund – erst Untergrund (Decke, Schatten) abschälen
    const f1 = hintergrundAbschaelen(daten.data, alpha, W, H);
    hintenF1 = f1.hinten;
    console.info('F1 Hintergrund abgeschält', (f1.entfernt * 100).toFixed(1) + ' %');
    const genau = abstimmen(daten.data, alpha, maske, haut, getragen, W, H);
    maske.set(genau);
  } catch (e) {
    console.warn('Freistell-KI nicht verfügbar, nehme Farbvergleich', e);
    feinschnitt(daten.data, maske, haut, W, H);
  }
  // Produktfoto-Look: Weißabgleich am Hintergrund, Falten glätten, Studiolicht (Prints bleiben)
  if (glaetten) {
    try {
      protokoll('glätten');
      // Weißabgleich am echten Hintergrund aus F1 (sonst an der Schätzung der Kleidungs-KI)
      const hg = masken.Background, hinten = new Uint8Array(N);
      if (hintenF1) for (let i = 0; i < N; i++) hinten[i] = hintenF1[i] && !haut[i] ? 1 : 0;
      else if (hg) for (let i = 0; i < N; i++) hinten[i] = hg[i] > 127 && !haut[i] ? 1 : 0;
      const info = produktfoto(daten.data, W, H, hintenF1 || hg ? hinten : null);
      console.info('Produktfoto', info);
    } catch (e) { console.warn('Glätten übersprungen', e); }
  }
  ctx.putImageData(daten, 0, 0);

  // Flach gelegt? Dann entscheidet die Umrissform, was es ist (die KI kennt nur Kleidung an Menschen)
  // Vorsichtig: die KI-Einschätzung bleibt die Grundlage, die Form korrigiert nur klare Fälle.
  let form = null;
  const { werte } = formErkennen(maske, W, H);
  if (kategorie === 'kleider' && !getragen && werte && werte.verhaeltnis < 1.0) kategorie = 'hosen'; // breiter als hoch: kein Kleid, sondern Rock
  if (kategorie === 'hosen') {
    if (getragen) form = anteil(['Skirt']) > anteil(['Pants']) ? 'rock' : 'hose';
    else form = werte && werte.beine > 0.5 ? 'hose' : (anteil(['Pants']) > anteil(['Skirt', 'Dress', ...OBEN]) * 1.5 ? 'hose' : 'rock');
  }

  const fertig = zuschneiden(leinwand, daten);

  // Merkmal-Sheet: Die Bild-KI vergleicht das freigestellte Teil mit den Beschreibungen in merkmale.js.
  // Rock oder Hose? Da helfen zusätzlich zwei Form-Merkmale: Beinlücke und Seitenverhältnis.
  try {
    protokoll('Art erkennen');
    const p = await artErkennen(fertig);
    let art = Object.entries(p).sort((a, b) => b[1] - a[1])[0][0];
    // Nur wenn es Rock oder Hose ist, entscheiden die Form-Merkmale zwischen beiden
    // (Ärmel oder zwei Schuhe sähen sonst auch wie „zwei Beine“ aus)
    if (art === 'rock' || art === 'hose') {
      if (getragen) art = anteil(['Skirt']) > anteil(['Pants']) ? 'rock' : 'hose';
      else if (werte && werte.beine > 0.5) art = 'hose';                 // zwei getrennte Beine
      else if (werte && werte.verhaeltnis < 1.1) art = 'rock';           // breiter als hoch, keine Beine
      else art = p.rock > p.hose ? 'rock' : 'hose';
    }
    kategorie = KATEGORIE_VON[art];
    form = art === 'rock' || art === 'hose' ? art : null;
  } catch (e) {
    console.warn('Bild-KI nicht verfügbar, nehme Kleidungs-KI', e);
  }
  // Form idealisieren (gerade, symmetrisch, glatte Seiten) – nur bei flach gelegten Kleidungsstücken
  if (glaetten && !getragen && ['oberteile', 'hosen', 'kleider', 'jacken'].includes(kategorie)) {
    try { formIdealisieren(fertig); } catch (e) { console.warn('Form idealisieren übersprungen', e); }
  }
  return { bild: fertig.toDataURL('image/png'), kategorie, form, farbe: farbeErkennen(daten), getragen };
}

// Behält nur die großen zusammenhängenden Stücke (Krümel weg). Gibt zurück, wie viele es sind.
function grosseStuecke(m, W, H) {
  const marke = new Int32Array(W * H);
  const groessen = [0];
  const stapel = [];
  for (let i = 0; i < W * H; i++) {
    if (!m[i] || marke[i]) continue;
    const nr = groessen.length; let n = 0;
    stapel.push(i); marke[i] = nr;
    while (stapel.length) {
      const j = stapel.pop(); n++;
      const x = j % W;
      for (const k of [x > 0 ? j - 1 : -1, x < W - 1 ? j + 1 : -1, j - W, j + W]) {
        if (k >= 0 && k < W * H && m[k] && !marke[k]) { marke[k] = nr; stapel.push(k); }
      }
    }
    groessen.push(n);
  }
  const groesste = Math.max(...groessen);
  const behalten = groessen.map((g) => g >= groesste * 0.15);
  for (let i = 0; i < W * H; i++) if (m[i] && !behalten[marke[i]]) m[i] = 0;
  return behalten.filter((b, i) => i > 0 && b).length;
}

// zwei Stücke nebeneinander, die sich oben nicht berühren = ein Paar Schuhe/Stiefel
function sindNebeneinander(m, W, H) {
  let zweiReihen = 0, zeilen = 0;
  for (let y = 0; y < H; y += 4) {
    let laeufe = 0, drin = false, irgendwas = false;
    for (let x = 0; x < W; x++) {
      const an = m[y * W + x] === 1;
      if (an) irgendwas = true;
      if (an && !drin) laeufe++;
      drin = an;
    }
    if (irgendwas) { zeilen++; if (laeufe >= 2) zweiReihen++; }
  }
  return zeilen > 0 && zweiReihen / zeilen > 0.9;
}

// Kleine Löcher im Teil schließen (z. B. Knopf oder Aufdruck, den die KI als Hintergrund sieht)
function loecherFuellen(m, W, H) {
  const aussen = new Uint8Array(W * H);
  const stapel = [];
  for (let x = 0; x < W; x++) { stapel.push(x, (H - 1) * W + x); }
  for (let y = 0; y < H; y++) { stapel.push(y * W, y * W + W - 1); }
  while (stapel.length) {
    const j = stapel.pop();
    if (aussen[j] || m[j]) continue;
    aussen[j] = 1;
    const x = j % W;
    if (x > 0) stapel.push(j - 1);
    if (x < W - 1) stapel.push(j + 1);
    if (j >= W) stapel.push(j - W);
    if (j < W * (H - 1)) stapel.push(j + W);
  }
  // Löcher, die nicht mit außen verbunden sind und klein sind, füllen
  const grenze = W * H * 0.004;
  const marke = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (m[i] || aussen[i] || marke[i]) continue;
    const loch = []; stapel.push(i); marke[i] = 1;
    while (stapel.length) {
      const j = stapel.pop(); loch.push(j);
      const x = j % W;
      for (const k of [x > 0 ? j - 1 : -1, x < W - 1 ? j + 1 : -1, j - W, j + W]) {
        if (k >= 0 && k < W * H && !m[k] && !aussen[k] && !marke[k]) { marke[k] = 1; stapel.push(k); }
      }
    }
    if (loch.length < grenze) for (const j of loch) m[j] = 1;
  }
}
