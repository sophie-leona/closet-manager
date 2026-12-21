// Speichert Teile und Outfits im Browser (IndexedDB) – als schnelle Kopie.
// Die feste Ablage ist der Schrank-Ordner auf dem Mac (ablage.js): Jede Änderung geht automatisch auch dorthin.
import { hoch, weg } from './ablage.js';

const DB_NAME = 'closet-manager';
const VERSION = 1;
let verbindung;

function db() {
  if (!verbindung) {
    verbindung = new Promise((ok, fehler) => {
      const anfrage = indexedDB.open(DB_NAME, VERSION);
      anfrage.onupgradeneeded = () => {
        const d = anfrage.result;
        d.createObjectStore('teile', { keyPath: 'id' });
        d.createObjectStore('outfits', { keyPath: 'id' });
        d.createObjectStore('meta', { keyPath: 'schluessel' });
      };
      anfrage.onsuccess = () => {
        // Wenn ein anderer Tab den Speicher löschen/umbauen will, Verbindung freigeben statt zu blockieren
        anfrage.result.onversionchange = () => anfrage.result.close();
        ok(anfrage.result);
      };
      anfrage.onerror = () => fehler(anfrage.error);
    });
  }
  return verbindung;
}

async function vorgang(fach, modus, aufgabe) {
  const d = await db();
  return new Promise((ok, fehler) => {
    const t = d.transaction(fach, modus);
    const anfrage = aufgabe(t.objectStore(fach));
    t.oncomplete = () => ok(anfrage ? anfrage.result : undefined);
    t.onerror = () => fehler(t.error);
  });
}

// Schlüssel eines Eintrags: Teile und Outfits haben eine id, Figur-Daten (meta) einen schluessel
export const schluesselVon = (fach, eintrag) => (fach === 'meta' ? eintrag.schluessel : eintrag.id);

export const alle = (fach) => vorgang(fach, 'readonly', (s) => s.getAll());

// Normales Speichern: Zeitstempel setzen, im Browser ablegen und in die Ablage auf dem Mac schicken
export async function speichere(fach, eintrag) {
  eintrag._geaendert = Date.now();
  await vorgang(fach, 'readwrite', (s) => s.put(eintrag));
  hoch(fach, eintrag);
}
export async function loesche(fach, id) {
  await vorgang(fach, 'readwrite', (s) => s.delete(id));
  weg(fach, id);
}
// Nur im Browser leeren – geht bewusst NICHT an die Ablage (sonst wäre der Schrank überall weg)
export const leere = (fach) => vorgang(fach, 'readwrite', (s) => s.clear());

// Für den Abgleich: nur im Browser, ohne den Zeitstempel zu ändern und ohne zurückzuschicken
export const lokalSpeichern = (fach, eintrag) => vorgang(fach, 'readwrite', (s) => s.put(eintrag));
export const lokalLoeschen = (fach, id) => vorgang(fach, 'readwrite', (s) => s.delete(id));

export async function metaLesen(schluessel) {
  const eintrag = await vorgang('meta', 'readonly', (s) => s.get(schluessel));
  return eintrag ? eintrag.wert : undefined;
}
export const metaSchreiben = (schluessel, wert) => speichere('meta', { schluessel, wert });
