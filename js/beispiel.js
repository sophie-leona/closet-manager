// ✏️ BEISPIEL-KLEIDUNG – damit der Prototyp nicht leer ist.
// Die Bilder in bilder/teile/ sind schon freigestellt (mit der KI der App).
// getragen = das Foto zeigt das Teil am Körper (nicht flach hingelegt).
// ki = Ebene, die die KI-Anprobe (IDM-VTON) schon an der Puppe erzeugt hat (bilder/teile/ki/).
// Neue Beispiele: Zeile ergänzen und BEISPIEL_VERSION hochzählen.

export const BEISPIEL_VERSION = 16;

export const BEISPIEL_TEILE = [
  { id: 'b-longsleeve', datum: '2026-06-08', datei: 'bilder/teile/schwarzes-longsleeve.png', kategorie: 'oberteile', farbe: 'schwarz' , ki: 'bilder/teile/ki/schwarzes-longsleeve.png' },
  { id: 'b-pullover', datum: '2026-06-21',   datei: 'bilder/teile/pullover-grau.png',        kategorie: 'oberteile', farbe: 'grau', ki: 'bilder/teile/ki/pullover-grau.png' },
  { id: 'b-bluse', datum: '2026-07-03',      datei: 'bilder/teile/bluse-weiss.png',          kategorie: 'oberteile', farbe: 'weiss' , ki: 'bilder/teile/ki/bluse-weiss.png' },
  { id: 'b-jeans-hell', datum: '2026-06-15', datei: 'bilder/teile/jeans-hell.png',           kategorie: 'hosen',     farbe: 'hellblau', getragen: true, ki: 'bilder/teile/ki/jeans-hell.png' },
  { id: 'b-jeans', datum: '2026-07-10',      datei: 'bilder/teile/jeans-dunkel.png',         kategorie: 'hosen',     farbe: 'blau', ki: 'bilder/teile/ki/jeans-dunkel.png' },
  { id: 'b-stoffhose', datum: '2026-08-02',  datei: 'bilder/teile/stoffhose-schwarz.png',    kategorie: 'hosen',     farbe: 'schwarz',  getragen: true, ki: 'bilder/teile/ki/stoffhose-schwarz.png' },
  { id: 'b-stiefel', datum: '2026-09-27',    datei: 'bilder/teile/stiefel-schwarz.png',      kategorie: 'schuhe',    farbe: 'schwarz' },
  { id: 'b-sneaker', datum: '2026-06-30',    datei: 'bilder/teile/sneaker-schwarz.png',      kategorie: 'schuhe',    farbe: 'schwarz' },
];

export const BEISPIEL_OUTFITS = [
  { id: 'bo-1', datum: '2026-07-14', oben: 'b-pullover',   hose: 'b-jeans-hell', schuhe: 'b-sneaker' },
  { id: 'bo-2', datum: '2026-08-23', oben: 'b-pullover',   hose: 'b-stoffhose',  schuhe: 'b-stiefel' },
  { id: 'bo-3', datum: '2026-10-05', oben: 'b-bluse',      hose: 'b-jeans',      schuhe: 'b-stiefel' },
  { id: 'bo-4', datum: '2026-11-18', oben: 'b-longsleeve', hose: 'b-jeans-hell', schuhe: 'b-sneaker' },
];
