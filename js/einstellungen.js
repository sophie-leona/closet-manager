// ✏️ EINSTELLUNGEN – Kategorien, Farben, Puppe und alle Texte der App.

// Kategorien im Schrank und beim Hinzufügen (Reihenfolge = Reihenfolge in der App)
export const KATEGORIEN = [
  { id: 'oberteile',   name: 'Oberteile',     einzahl: 'Oberteil',    symbol: '👕' },
  { id: 'hosen',       name: 'Hosen & Röcke', einzahl: 'Hose / Rock', symbol: '👖' },
  { id: 'kleider',     name: 'Kleider',       einzahl: 'Kleid',       symbol: '👗' },
  { id: 'jacken',      name: 'Jacken',        einzahl: 'Jacke',       symbol: '🧥' },
  { id: 'schuhe',      name: 'Schuhe',        einzahl: 'Schuhe',      symbol: '👟' },
  { id: 'accessoires', name: 'Accessoires',   einzahl: 'Accessoire',  symbol: '👜' },
];

// Farben zum Auswählen. Die App schlägt automatisch die passendste vor.
export const FARBEN = [
  { id: 'schwarz',  name: 'Schwarz',  hex: '#1F1F1F' },
  { id: 'anthrazit', name: 'Anthrazit', hex: '#45464A' },
  { id: 'weiss',    name: 'Weiß',     hex: '#F3F1EC' },
  { id: 'grau',     name: 'Grau',     hex: '#9B9B9B' },
  { id: 'beige',    name: 'Beige',    hex: '#D6C4A3' },
  { id: 'braun',    name: 'Braun',    hex: '#7A5236' },
  { id: 'rot',      name: 'Rot',      hex: '#B23A3A' },
  { id: 'rosa',     name: 'Rosa',     hex: '#E3A3B5' },
  { id: 'orange',   name: 'Orange',   hex: '#DE7A33' },
  { id: 'gelb',     name: 'Gelb',     hex: '#E2C04A' },
  { id: 'gruen',    name: 'Grün',     hex: '#4E7A47' },
  { id: 'blau',     name: 'Blau',     hex: '#3D5D94' },
  { id: 'hellblau', name: 'Hellblau', hex: '#8DB3D8' },
  { id: 'lila',     name: 'Lila',     hex: '#7B5B94' },
];

// Die Puppe. Andere Figur = andere Datei mit gleichem Seitenverhältnis.
export const PUPPE = {
  bild: 'bilder/puppe.svg',
  kopf: 'bilder/puppe-kopf.svg',   // liegt über dem Oberteil (Hals)
  arme: 'bilder/puppe-arme.svg',   // liegen über dem Oberteil, unter den Ärmeln
  breite: 200,                // Größe der Puppen-Grafik (viewBox)
  hoehe: 500,
  seitenverhaeltnis: '2 / 5', // Breite / Höhe

  // Ankerpunkte: wo und wie breit die Kleidung an der Puppe sitzt (in Einheiten der Grafik).
  // Die App misst an jedem Teil die passende Stelle (Rumpf, Taille, Bund) und skaliert es auf diese Breite.
  // y = Oberkante des Teils (bei Schuhen: Unterkante). Größer = weiter unten.
  // streckung = flach fotografierte Kleidung ist breiter als am Körper; so viel wird sie in die Länge gezogen,
  //             damit sie angezogen wirkt (1 = gar nicht).
  anker: {
    mitteX: 100,
    oberteil: { y: 88,  breite: 86, streckung: 1.15 },   // Rumpfbreite des Oberteils
    kleid:    { y: 90,  breite: 64, streckung: 1.15 },  // Taille des Kleids
    hose:     { y: 204, breite: 74, streckung: 1.25 },  // Bund der Hose / des Rocks
    schuhe:   { y: 490, breite: 74, streckung: 1 },     // Breite des Schuhpaars
  },
};

// Welche Kategorie wie an der Puppe sitzt
export const SITZ = { oberteile: 'oberteil', kleider: 'kleid', hosen: 'hose', schuhe: 'schuhe' };

// Die drei Reihen an der Puppe.
// pfeil = auf welcher Höhe (in %) die Reihe liegt (Wischen in dieser Höhe wechselt sie).
// ebene = was oben drüber liegt (höher = weiter vorne).
// zone = Notlösung für Teile, die (noch) nicht vermessen sind, in % der Puppe.
export const REIHEN = [
  {
    id: 'oben', titel: 'Oberteil oder Kleid', kurz: 'Oberteil',
    kategorien: ['oberteile', 'kleider'], ebene: 3, pfeil: 30,
    zone: { oben: 15, links: 12, breite: 76, hoehe: 35, ausrichtung: 'top' },
  },
  {
    id: 'hose', titel: 'Hose oder Rock', kurz: 'Hose',
    kategorien: ['hosen'], ebene: 2, pfeil: 62,
    zone: { oben: 38, links: 22, breite: 56, hoehe: 52, ausrichtung: 'top' },
  },
  {
    id: 'schuhe', titel: 'Schuhe', kurz: 'Schuhe',
    kategorien: ['schuhe'], ebene: 1, pfeil: 93,
    zone: { oben: 88, links: 25, breite: 50, hoehe: 8, ausrichtung: 'bottom' },
  },
];

// Mit eigenem Foto (avatar.js): Tippflächen und Platzhalter je Reihe, in % des Fotos (Ganzkörper, 2:3)
export const AVATAR_ZONEN = {
  oben:   { oben: 13, links: 18, breite: 64, hoehe: 33 },
  hose:   { oben: 44, links: 20, breite: 60, hoehe: 44 },
  schuhe: { oben: 88, links: 22, breite: 56, hoehe: 12 },
};

// Wo ein Kleid an der Puppe liegt (ersetzt Oberteil + Hose)
export const KLEID_ZONE = { oben: 15, links: 10, breite: 80, hoehe: 64, ausrichtung: 'top' };

// Alle Texte der App
export const TEXTE = {
  tabOutfit: 'Outfit',
  tabHinzufuegen: 'Hinzufügen',
  tabSchrank: 'Schrank',

  outfitTitel: 'Closet Manager',
  zufall: 'Zufall',
  speichern: 'Speichern',
  outfitGespeichert: 'Outfit gespeichert ✓',
  schonGespeichert: 'Dieses Outfit hast du schon gespeichert',
  ansehen: 'Ansehen',
  kleidGewaehlt: 'Kleid',
  wischHinweis: '‹  wischen zum Wechseln  ›',
  leerTitel: 'Dein Schrank ist noch leer',
  leerText: 'Füge dein erstes Teil hinzu, dann kannst du hier Outfits zusammenstellen.',
  leerKnopf: '+ Erstes Teil hinzufügen',
  neuesTeil: 'Neues Teil',

  schrankTitel: 'Mein Schrank',
  teile: 'Teile',
  outfits: 'Outfits',
  alle: 'Alle',
  keineTeile: 'Noch keine Teile in dieser Kategorie.',
  keineOutfits: 'Noch keine Outfits. Stell dir im Outfit-Tab eins zusammen und tippe auf Speichern.',
  zumOutfit: 'Outfit zusammenstellen',
  hinzufuegen: '+ Hinzufügen',

  anziehen: 'Anziehen',
  bearbeiten: 'Bearbeiten',
  loeschen: 'Löschen',
  geloescht: 'Gelöscht',
  rueckgaengig: 'Rückgängig',
  farbe: 'Farbe',
  hinzugefuegtAm: 'Hinzugefügt',
  nochNichtAnPuppe: 'Diese Kategorie kann man an der Puppe noch nicht anziehen.',

  hinzufuegenTitel: 'Teil hinzufügen',
  bearbeitenTitel: 'Teil bearbeiten',
  fotoMachen: 'Foto machen',
  ausGalerie: 'Aus Galerie wählen',
  fotoTipp: 'Leg das Teil glatt und gerade auf einen hellen, ruhigen Untergrund. Ärmel leicht schräg nach unten, Hosenbeine gerade. Dann genau von oben fotografieren, mit etwas Abstand.',
  laden: 'Wir schneiden dein Teil aus …',
  kiLaedt: 'Beim ersten Mal lädt die KI. Das dauert einen Moment.',
  wasIstDas: 'Was ist das?',
  nochmal: 'Nochmal fotografieren',
  teilSpeichern: 'Speichern',
  passtSpeichern: 'Passt, speichern',
  pruefText: 'Stimmt das so? Tippe zum Ändern, sonst einfach „Passt“.',
  pruefWiderspruch: (erkannt, feld) => `Erkannt wurde: ${erkannt} (du hattest ${feld} gewählt). Stimmt das?`,
  aenderungenSpeichern: 'Änderungen speichern',
  aenderungenGespeichert: 'Änderungen gespeichert ✓',
  teilGespeichert: 'Gespeichert!',
  teilGespeichertText: 'Dein Teil liegt jetzt im Schrank.',
  nochEinTeil: 'Noch ein Teil',
  fertig: 'Fertig',
  fotoFehler: 'Das Foto konnte nicht geladen werden. Versuch es nochmal.',

  einstellungen: 'Einstellungen',
  einstellungenText: 'Das ist ein Prototyp. Du kannst den Schrank jederzeit auf die Beispiel-Kleidung zurücksetzen, zum Beispiel vor einer Präsentation.',
  zuruecksetzen: 'Schrank leeren',
  zuruecksetzenSicher: 'Alle Teile und Outfits löschen? Nochmal tippen',
  zurueckgesetzt: 'Schrank geleert ✓',
  schliessen: 'Schließen',
  einraeumen: 'Schrank wird eingeräumt …',
};
