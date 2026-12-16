// Kleine Bausteine, die überall gebraucht werden: Hinweis unten (Toast) und Fenster von unten (Blatt).
import { TEXTE } from './einstellungen.js';

let toastZeit;
export function toast(text, { aktion, beiAktion } = {}) {
  const t = document.getElementById('toast');
  t.innerHTML = `<span>${text}</span>${aktion ? `<button type="button">${aktion}</button>` : ''}`;
  if (aktion) {
    t.querySelector('button').onclick = () => {
      t.classList.remove('sichtbar');
      beiAktion();
    };
  }
  t.classList.add('sichtbar');
  clearTimeout(toastZeit);
  toastZeit = setTimeout(() => t.classList.remove('sichtbar'), aktion ? 5000 : 2500);
}

let blattAktion = null;
export function blattOeffnen(titel, inhalt, beiKlick) {
  const blatt = document.getElementById('blatt');
  blatt.querySelector('.blatt-inhalt').innerHTML = `
    <div class="blatt-kopf">
      <h2>${titel}</h2>
      <button type="button" class="symbol-knopf" data-schliessen aria-label="${TEXTE.schliessen}">✕</button>
    </div>
    ${inhalt}`;
  blattAktion = beiKlick;
  document.getElementById('toast').classList.remove('sichtbar');
  blatt.classList.add('offen');
}

export function blattSchliessen() {
  document.getElementById('blatt').classList.remove('offen');
  blattAktion = null;
}

export function uiStart() {
  const blatt = document.getElementById('blatt');
  blatt.addEventListener('click', (e) => {
    if (e.target === blatt || e.target.closest('[data-schliessen]')) return blattSchliessen();
    if (blattAktion) blattAktion(e);
  });
}
