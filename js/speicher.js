// Speichert Teile und Outfits dauerhaft im Browser (IndexedDB).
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

export const alle = (fach) => vorgang(fach, 'readonly', (s) => s.getAll());
export const speichere = (fach, eintrag) => vorgang(fach, 'readwrite', (s) => s.put(eintrag));
export const loesche = (fach, id) => vorgang(fach, 'readwrite', (s) => s.delete(id));
export const leere = (fach) => vorgang(fach, 'readwrite', (s) => s.clear());

export async function metaLesen(schluessel) {
  const eintrag = await vorgang('meta', 'readonly', (s) => s.get(schluessel));
  return eintrag ? eintrag.wert : undefined;
}
export const metaSchreiben = (schluessel, wert) =>
  vorgang('meta', 'readwrite', (s) => s.put({ schluessel, wert }));
