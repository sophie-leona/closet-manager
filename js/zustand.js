// Gemeinsamer Zustand der App: alle Teile und Outfits, plus Hilfsfunktionen.
import { KATEGORIEN, FARBEN } from './einstellungen.js';

export const zustand = {
  teile: [],    // { id, bild, kategorie, farbe, datum }
  outfits: [],  // { id, oben, hose, schuhe, datum }
  tab: 'outfit',
};

// Funktionen zum Wechseln zwischen Bereichen; werden in app.js gefüllt.
export const app = {};

export const teilMitId = (id) => zustand.teile.find((t) => t.id === id) || null;
export const kategorieMitId = (id) => KATEGORIEN.find((k) => k.id === id) || KATEGORIEN[0];
export const farbeMitId = (id) => FARBEN.find((f) => f.id === id) || FARBEN[0];

// crypto.randomUUID gibt es im WLAN-Test (http) nicht, deshalb selbst gebaut
export const neueId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export const datumText = (ms) =>
  new Date(ms).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
