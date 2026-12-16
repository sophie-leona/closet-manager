// MERKMAL-SHEET: Woran erkennt man, was ein Teil ist?
// Jede Art hat Beschreibungen ihrer Erkennungsmerkmale. Die Bild-KI (MobileCLIP) vergleicht das Foto
// mit jeder Beschreibung und sagt, wie gut es passt. Die Beschreibungen sind auf Englisch,
// weil die KI auf Englisch gelernt hat. Neue Merkmale einfach ergänzen und danach
// werkstatt/merkmale-berechnen.html einmal öffnen; die Ergebnisse landen in modelle/merkmale.json.
//
// Dazu kommen Form-Regeln (in schnitt.js), z. B.:
//   Hose  = unten zwei Beine mit Lücke dazwischen
//   Rock  = oben ein gerader Bund, unten eine Öffnung ohne Lücke, breiter als hoch
//   Oberteil = Ärmel oder Träger oben, Ausschnitt in der Mitte
//   Kleid = wie ein Oberteil, aber deutlich länger als breit
//   Schuhe = zwei gleiche Stücke nebeneinander

export const MERKMALE = [
  { art: 'rock', kategorie: 'hosen', saetze: [
    'a photo of a skirt',
    'a mini skirt lying flat',
    'a denim skirt with a waistband, button and front pockets, no legs',
    'a pleated skirt',
    'a long maxi skirt',
    'a pencil skirt',
  ] },
  { art: 'hose', kategorie: 'hosen', saetze: [
    'a photo of trousers',
    'a pair of jeans with two legs',
    'pants lying flat, two separate legs',
    'a pair of shorts',
    'sweatpants',
    'leggings',
  ] },
  { art: 'oberteil', kategorie: 'oberteile', saetze: [
    'a photo of a t-shirt',
    'a t-shirt with a print',
    'a tank top with straps',
    'a blouse',
    'a shirt with collar and buttons',
    'a knitted sweater',
    'a hoodie',
    'a crop top',
    'a long sleeve top',
  ] },
  { art: 'kleid', kategorie: 'kleider', saetze: [
    'a photo of a dress',
    'a long dress',
    'a summer dress with straps',
    'a mini dress',
  ] },
  { art: 'jacke', kategorie: 'jacken', saetze: [
    'a photo of a jacket',
    'a coat',
    'a denim jacket',
    'a leather jacket',
    'a blazer',
    'a puffer jacket',
  ] },
  { art: 'schuhe', kategorie: 'schuhe', saetze: [
    'a photo of shoes',
    'a pair of sneakers',
    'a pair of boots',
    'high heels',
    'sandals',
  ] },
  { art: 'accessoire', kategorie: 'accessoires', saetze: [
    'a photo of a handbag',
    'a belt',
    'a hat',
    'a scarf',
    'jewelry',
    'sunglasses',
  ] },
];
