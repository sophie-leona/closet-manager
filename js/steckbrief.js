// Schnitt-Steckbrief (19.12.): Beim Einlesen misst die App den Schnitt aus dem flach gelegten Foto (A),
// zeigt ihn als antippbare Chips zum Bestätigen oder Korrigieren (C), und das Leitbild der Anprobe richtet sich
// danach (D, siehe leitbild.js). Im flachen Foto gibt es keinen Maßstab, nur Verhältnisse. Die täuschen manchmal
// (dehnbarer Stoff, gespreizte Beine, abstehende Ärmel), darum hat die Person mit einem Tipp das letzte Wort.
import { schnittMessen } from './leitbild.js';
import { speichere } from './speicher.js';

export const MERKMALE = {
  hosen: [
    { id: 'bund', titel: 'Bund', werte: [['low', 'Low Waist'], ['mid', 'Mid Waist'], ['high', 'High Waist']] },
    { id: 'bein', titel: 'Bein', werte: [['skinny', 'Skinny'], ['gerade', 'Gerade'], ['weit', 'Weit'], ['ausgestellt', 'Ausgestellt'], ['baggy', 'Baggy']] },
    { id: 'laenge', titel: 'Länge', werte: [['kurz', 'Shorts'], ['dreiviertel', '3/4'], ['knoechel', 'Knöchellang'], ['boden', 'Bodenlang']] },
  ],
  oberteile: [
    // Länge am Körper (20.12.): wo das Teil an der Figur endet. Ein flaches Foto verrät nicht, wie stark ein
    // Teil sich dehnt (Ripp-Tanktop), darum wird die Länge in der Bestätigung angetippt (vorausgewählt = gemessen).
    { id: 'laenge', titel: 'Länge', werte: [['crop', 'Crop'], ['nabel', 'Bis Nabel'], ['huefte', 'Bis Hüfte'], ['po', 'Über den Po']] },
    { id: 'aermel', titel: 'Ärmel', werte: [['ohne', 'Ärmellos'], ['kurz', 'Kurzarm'], ['halb', 'Halbarm'], ['lang', 'Langarm']] },
    { id: 'weite', titel: 'Weite', werte: [['eng', 'Eng'], ['normal', 'Gerade'], ['oversized', 'Oversized']] },
  ],
};
MERKMALE.jacken = MERKMALE.oberteile;
MERKMALE.kleider = null;

export const hatSteckbrief = (teil) => !!MERKMALE[teil?.kategorie];
// Ältere Oberteile hatten Normal/Lang als Länge: auf die neuen Werte abbilden (ohne Speichern)
const ALTE_LAENGE = { normal: 'huefte', lang: 'po' };
function altAbbilden(teil) {
  const sb = teil?.steckbrief;
  if (!sb || teil.kategorie === 'hosen') return;
  for (const t of [sb.werte, sb.gemessen]) if (t && ALTE_LAENGE[t.laenge]) t.laenge = ALTE_LAENGE[t.laenge];
}
// Röcke haben kein Bein (und keinen Schritt, an dem sich die Bundhöhe messen ließe)
const merkmaleFuer = (teil) => {
  const m = MERKMALE[teil?.kategorie];
  return m && teil.form === 'rock' ? m.filter((x) => x.id !== 'bein') : m;
};

// Grenzwerte (Verhältnisse im flachen Foto). Kalibriert an Jeans, Camo-Hose, T-Shirt, Tanktop (19.12.).
const GRENZEN = {
  bundHoch: 0.34, bundMitte: 0.27,          // Leibhöhe (Bund bis Schritt) : Gesamtlänge
  beinSkinny: 0.7, beinGerade: 0.95, beinWeit: 1.2, baggyOberschenkel: 0.7, // Saum : Oberschenkel je Bein
  hoseKurz: 1.0, hoseDreiviertel: 1.55, hoseKnoechel: 1.85,                 // Länge : Bundbreite
  topCrop: 1.15, topNabel: 1.45, topHuefte: 2.3,   // Länge : Körperbreite (nur Vorschlag, die Person bestätigt)
  aermelKurz: 0.75, aermelHalb: 1.1,         // Ärmelkante : Körperbreite
  weiteOversized: 0.85, weiteEng: 0.58,     // Körperbreite : Länge
};

const median = (a) => { const s = a.filter((v) => v > 0).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

// A: messen. Liefert { werte, gemessen, zahlen } – werte = was gilt (anfangs = gemessen), zahlen = Rohmaße
export async function steckbriefMessen(teil) {
  if (!hatSteckbrief(teil)) return null;
  const s = await schnittMessen(teil.bild);
  if (!s) return null;
  const { W, maske, oben, unten } = s;
  const L = unten - oben;
  const stuecke = (y) => {
    const t = []; let a = -1;
    for (let x = 0; x <= W; x++) {
      const an = x < W && maske[y * W + x];
      if (an && a < 0) a = x;
      if (!an && a >= 0) { if (x - a > W * 0.03) t.push([a, x - 1]); a = -1; }
    }
    return t;
  };
  const spanne = (y) => { const t = stuecke(y); return t.length ? [t[0][0], t.at(-1)[1]] : [-1, -1]; };
  const z = {}, w = {};

  if (teil.kategorie === 'hosen') {
    let schritt = -1;
    for (let y = Math.round(oben + L * 0.15); y <= unten && schritt < 0; y++) if (stuecke(y).length >= 2) schritt = y;
    if (schritt < 0) schritt = Math.round(oben + L * 0.35);
    const beinBreite = (y) => { const t = stuecke(Math.min(unten, Math.max(oben, Math.round(y)))); return t.length >= 2 ? (t[0][1] - t[0][0] + t.at(-1)[1] - t.at(-1)[0]) / 2 : (t[0] ? (t[0][1] - t[0][0]) / 2 : 0); };
    z.leib = (schritt - oben) / L;
    z.oberschenkel = median(Array.from({ length: 5 }, (_, k) => beinBreite(schritt + L * (0.04 + k * 0.01))));
    z.saum = median(Array.from({ length: 5 }, (_, k) => beinBreite(unten - L * (0.02 + k * 0.01))));
    z.beinVerhaeltnis = z.saum / Math.max(1, z.oberschenkel);
    z.oberschenkelZuBund = z.oberschenkel / Math.max(1, s.bund);
    z.laengeZuBund = L / Math.max(1, s.bund);
    // Baggy-Hosen haben einen tiefen Schritt: der lange Leib heißt dort nicht High Waist
    const leib = z.leib - (z.oberschenkelZuBund >= GRENZEN.baggyOberschenkel ? 0.06 : 0);
    w.bund = leib >= GRENZEN.bundHoch ? 'high' : leib >= GRENZEN.bundMitte ? 'mid' : 'low';
    const r = z.beinVerhaeltnis, baggy = z.oberschenkelZuBund >= GRENZEN.baggyOberschenkel;
    w.bein = r < GRENZEN.beinSkinny ? 'skinny' : r < GRENZEN.beinGerade ? (baggy ? 'baggy' : 'gerade') : r < GRENZEN.beinWeit ? (baggy ? 'baggy' : 'weit') : 'ausgestellt';
    // Rock: ohne Schritt ist die Leibhöhe bedeutungslos (gab immer High Waist), Beinform entfällt
    if (teil.form === 'rock') { w.bund = 'mid'; delete w.bein; }
    w.laenge = z.laengeZuBund < GRENZEN.hoseKurz ? 'kurz' : z.laengeZuBund < GRENZEN.hoseDreiviertel ? 'dreiviertel' : z.laengeZuBund < GRENZEN.hoseKnoechel ? 'knoechel' : 'boden';
  } else {
    // mittleres zusammenhängendes Stück (Langarm: Ärmel hängen daneben und zählen nicht mit)
    const mx = Math.round(W / 2);
    const mittel = (y) => { const z = y * W; if (!maske[z + mx]) return 0; let l = mx, r = mx; while (l > 0 && maske[z + l - 1]) l--; while (r < W - 1 && maske[z + r + 1]) r++; return r - l; };
    const koerper = median(Array.from({ length: Math.round(L * 0.35) }, (_, k) => mittel(oben + Math.round(L * 0.45) + k)));
    let aermelEnde = -1, breitMax = 0;
    for (let y = oben; y < oben + L * 0.5; y++) { const [l, r] = spanne(y); if (l >= 0 && r - l > koerper * 1.3) { aermelEnde = y; breitMax = Math.max(breitMax, r - l); } }
    z.laengeZuKoerper = L / Math.max(1, koerper);
    z.aermel = aermelEnde > oben ? Math.hypot(aermelEnde - oben, (breitMax - koerper) / 2) / Math.max(1, koerper) : 0;
    z.koerperZuLaenge = koerper / Math.max(1, L);
    w.laenge = z.laengeZuKoerper < GRENZEN.topCrop ? 'crop' : z.laengeZuKoerper < GRENZEN.topNabel ? 'nabel' : z.laengeZuKoerper < GRENZEN.topHuefte ? 'huefte' : 'po';
    w.aermel = !z.aermel ? 'ohne' : z.aermel < GRENZEN.aermelKurz ? 'kurz' : z.aermel < GRENZEN.aermelHalb ? 'halb' : 'lang';
    w.weite = z.koerperZuLaenge >= GRENZEN.weiteOversized ? 'oversized' : z.koerperZuLaenge < GRENZEN.weiteEng ? 'eng' : 'normal';
  }
  return { werte: { ...w }, gemessen: { ...w }, zahlen: z };
}

// Bei Bedarf nachmessen (ältere Teile ohne Steckbrief)
export async function steckbriefSichern(teil) {
  if (!hatSteckbrief(teil) || teil.steckbrief) return teil.steckbrief || null;
  teil.steckbrief = await steckbriefMessen(teil);
  if (teil.steckbrief) await speichere('teile', teil);
  return teil.steckbrief;
}

// C: Chips. Ein Tipp schaltet zum nächsten Wert. Korrigierte Werte sind markiert.
// veraltet: Die Ebene an der Figur wurde mit einem anderen Schnitt angezogen → Knopf zum neu Anziehen
export function steckbriefHTML(teil, { veraltet = false, laeuft = false } = {}) {
  altAbbilden(teil);
  const m = merkmaleFuer(teil), sb = teil?.steckbrief;
  if (!m || !sb) return '';
  return `
    <div class="steckbrief" aria-label="Schnitt">
      <p class="steckbrief-titel">Schnitt <span>· stimmt's? Tippen zum Ändern</span></p>
      <div class="steckbrief-chips">
        ${m.map((x) => {
          const wert = sb.werte[x.id], name = x.werte.find(([id]) => id === wert)?.[1] || '–';
          const geaendert = wert !== sb.gemessen[x.id];
          return `<button type="button" class="steckbrief-chip${geaendert ? ' geaendert' : ''}" data-merkmal="${x.id}" data-teil="${teil.id}"
            aria-label="${x.titel}: ${name}, tippen zum Ändern"><small>${x.titel}</small>${name}</button>`;
        }).join('')}
      </div>
      ${laeuft ? '<p class="steckbrief-hinweis">Wird mit neuem Schnitt angezogen …</p>'
        : veraltet ? `<button type="button" class="knopf zweit breit" data-aktion="schnitt-anziehen" data-teil="${teil.id}">Mit neuem Schnitt neu anziehen</button>
      <p class="steckbrief-hinweis">Lokal etwa 5 Minuten, läuft im Hintergrund.</p>` : ''}
    </div>`;
}

// Nächster Wert für ein Merkmal. Gibt true zurück, wenn sich etwas geändert hat.
export async function merkmalWeiter(teil, merkmal) {
  altAbbilden(teil);
  const m = merkmaleFuer(teil)?.find((x) => x.id === merkmal);
  if (!m || !teil.steckbrief) return false;
  const ids = m.werte.map(([id]) => id);
  teil.steckbrief.werte[merkmal] = ids[(ids.indexOf(teil.steckbrief.werte[merkmal]) + 1) % ids.length];
  await speichere('teile', teil);
  return true;
}

// Für das Leitbild: gilt ein Wert, der vom Gemessenen abweicht? (Dann nicht der Messung, sondern dem Wert folgen)
export const korrigiert = (teil, merkmal) => !!teil?.steckbrief && teil.steckbrief.werte[merkmal] !== teil.steckbrief.gemessen[merkmal];
export const wert = (teil, merkmal) => { altAbbilden(teil); return teil?.steckbrief?.werte?.[merkmal] ?? null; };
