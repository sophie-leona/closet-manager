// „+ Hinzufügen": Foto → Ausschneiden → Einordnen → Fertig. Wird auch zum Bearbeiten benutzt.
import { zustand, app, teilMitId, neueId, farbeMitId } from './zustand.js';
import { KATEGORIEN, FARBEN, TEXTE, PUPPE } from './einstellungen.js';
import { freistellen } from './freistellen.js';
import { kannAnziehen, ebenenFuer, STANDARD_ANPASSUNG } from './anziehen.js';
import { toast } from './ui.js';
import * as speicher from './speicher.js';

let s = {}; // aktueller Zustand: schritt, bild, kategorie, farbe, bearbeitenId, vorKategorie, letzteId

const fenster = () => document.getElementById('hinzufuegen');

export function oeffnen({ kategorie = null } = {}) {
  s = { schritt: 'start', vorKategorie: kategorie };
  zeichnen();
  fenster().classList.add('offen');
}

export function bearbeiten(teil) {
  s = { schritt: 'einordnen', bearbeitenId: teil.id, bild: teil.bild, kategorie: teil.kategorie, farbe: teil.farbe,
    getragen: !!teil.getragen, anpassung: { ...STANDARD_ANPASSUNG, ...(teil.anpassung || {}) } };
  zeichnen();
  fenster().classList.add('offen');
}

function schliessen() {
  fenster().classList.remove('offen');
}

function zeichnen() {
  const titel = s.bearbeitenId ? TEXTE.bearbeitenTitel : TEXTE.hinzufuegenTitel;
  fenster().innerHTML = `
    <header class="kopf kopf-mitte">
      <button type="button" class="symbol-knopf" data-aktion="schliessen" aria-label="${TEXTE.schliessen}">✕</button>
      <h1 class="klein">${titel}</h1>
      <span class="platzhalter"></span>
    </header>
    ${({ start: startHTML, laden: ladenHTML, einordnen: einordnenHTML, fertig: fertigHTML })[s.schritt]()}`;
  if (s.schritt === 'einordnen') anprobeZeichnen();
}

// ---- Anprobe: das Teil an der Puppe, mit Reglern zum Anpassen ----
const REGLER = [
  { id: 'breite', name: 'Breite', min: 0.8, max: 1.25, schritt: 0.01 },
  { id: 'laenge', name: 'Länge',  min: 0.8, max: 1.25, schritt: 0.01 },
  { id: 'hoehe',  name: 'Höhe',   min: -12, max: 12,   schritt: 0.5 },
];
let anprobeNr = 0;
async function anprobeZeichnen() {
  const ort = fenster().querySelector('[data-anprobe]');
  if (!ort) return;
  const nr = ++anprobeNr;
  const teil = { id: 'neu', bild: s.bild, kategorie: s.kategorie, getragen: s.getragen, anpassung: s.anpassung };
  const ebenen = await ebenenFuer(teil);
  if (nr !== anprobeNr || !ebenen) return;
  ort.innerHTML = `
    <img class="puppe" src="${PUPPE.bild}" alt="" draggable="false">
    <img class="puppe" src="${PUPPE.kopf}" alt="" draggable="false" style="z-index:4">
    <img class="puppe" src="${PUPPE.arme}" alt="" draggable="false" style="z-index:5">
    ${ebenen.map((e) => `<img class="ebene" src="${e.url}" alt="" draggable="false" style="z-index:${e.z}">`).join('')}`;
}

const startHTML = () => `
  <div class="schritt">
    <div class="schritt-oben">
      <div class="foto-rahmen" aria-hidden="true"><span>👕</span></div>
      <p class="tipp">${TEXTE.fotoTipp}</p>
    </div>
    <div class="schritt-unten">
      <label class="knopf haupt breit gross">
        <input type="file" accept="image/*" capture="environment" data-datei hidden>${TEXTE.fotoMachen}
      </label>
      <label class="knopf zweit breit gross">
        <input type="file" accept="image/*" data-datei hidden>${TEXTE.ausGalerie}
      </label>
    </div>
  </div>`;

const ladenHTML = () => `
  <div class="schritt mitte">
    <div class="lader" aria-hidden="true"></div>
    <p class="lade-text" role="status">${TEXTE.laden}</p>
    <p class="lade-hinweis" data-hinweis></p>
  </div>`;

function einordnenHTML() {
  const f = farbeMitId(s.farbe);
  return `
  <div class="schritt">
    <div class="scroll schritt-oben">
      ${kannAnziehen(s.kategorie) ? `
      <div class="vorschau anprobe"><div class="figur" data-anprobe style="aspect-ratio:${PUPPE.seitenverhaeltnis}"></div></div>
      <div class="regler">
        ${REGLER.map((r) => `
          <label><span>${r.name}</span>
            <input type="range" data-regler="${r.id}" min="${r.min}" max="${r.max}" step="${r.schritt}" value="${s.anpassung[r.id]}">
          </label>`).join('')}
      </div>` : `<div class="vorschau"><img src="${s.bild}" alt=""></div>`}
      ${s.bearbeitenId ? '' : `<button type="button" class="link" data-aktion="nochmal">↺ ${TEXTE.nochmal}</button>`}
      <h2>${TEXTE.wasIstDas}</h2>
      <div class="kacheln">
        ${KATEGORIEN.map((k) => `
          <button type="button" class="kachel ${k.id === s.kategorie ? 'gewaehlt' : ''}" data-kategorie="${k.id}" aria-pressed="${k.id === s.kategorie}">
            <span class="symbol">${k.symbol}</span><span>${k.einzahl}</span>
          </button>`).join('')}
      </div>
      <h2>${TEXTE.farbe}: <span class="farbname">${f.name}</span></h2>
      <div class="farben">
        ${FARBEN.map((x) => `
          <button type="button" class="farbe ${x.id === s.farbe ? 'gewaehlt' : ''}" data-farbe="${x.id}" aria-label="${x.name}" aria-pressed="${x.id === s.farbe}">
            <i style="background:${x.hex}"></i>
          </button>`).join('')}
      </div>
    </div>
    <div class="schritt-unten">
      <button type="button" class="knopf haupt breit" data-aktion="speichern" ${s.kategorie ? '' : 'disabled'}>
        ${s.bearbeitenId ? TEXTE.aenderungenSpeichern : TEXTE.teilSpeichern}
      </button>
    </div>
  </div>`;
}

const fertigHTML = () => `
  <div class="schritt">
    <div class="schritt-oben mitte">
      <div class="haken" aria-hidden="true">✓</div>
      <h2>${TEXTE.teilGespeichert}</h2>
      <p>${TEXTE.teilGespeichertText}</p>
      <div class="vorschau klein"><img src="${s.bild}" alt=""></div>
    </div>
    <div class="schritt-unten">
      <button type="button" class="knopf haupt breit" data-aktion="noch-eins">+ ${TEXTE.nochEinTeil}</button>
      <button type="button" class="knopf zweit breit" data-aktion="fertig">${TEXTE.fertig}</button>
    </div>
  </div>`;

// Merkt sich, bei welchem Schritt die Foto-Verarbeitung gerade ist. Stürzt Safari ab (z. B. zu wenig
// Arbeitsspeicher auf dem iPhone), steht der Schritt beim nächsten Öffnen noch da und wird angezeigt.
const PROTOKOLL = 'closet-foto-protokoll';
export function protokoll(schritt) {
  try { schritt ? localStorage.setItem(PROTOKOLL, JSON.stringify({ schritt, zeit: Date.now() })) : localStorage.removeItem(PROTOKOLL); } catch {}
}
export function letzterAbsturz() {
  try { const p = JSON.parse(localStorage.getItem(PROTOKOLL)); protokoll(null); return p; } catch { return null; }
}

async function fotoVerarbeiten(datei) {
  s.schritt = 'laden';
  zeichnen();
  protokoll(`Foto erhalten (${Math.round(datei.size / 1024)} KB, ${datei.type || 'unbekannt'})`);
  const adresse = URL.createObjectURL(datei);
  try {
    // Beim ersten Mal muss die KI (ca. 30 MB) geladen werden, danach geht es schnell
    const hinweis = setTimeout(() => {
      const h = fenster().querySelector('[data-hinweis]');
      if (h) h.textContent = TEXTE.kiLaedt;
    }, 2500);
    const ergebnis = await freistellen(adresse).finally(() => clearTimeout(hinweis));
    s.bild = ergebnis.bild;
    s.farbe = ergebnis.farbe;
    s.getragen = ergebnis.getragen;
    s.anpassung = { ...STANDARD_ANPASSUNG };
    s.kategorie = s.vorKategorie || ergebnis.kategorie;
    protokoll('an die Puppe anziehen');
    if (kannAnziehen(s.kategorie)) await ebenenFuer({ id: 'neu', bild: s.bild, kategorie: s.kategorie, getragen: s.getragen, anpassung: s.anpassung });
    s.schritt = 'einordnen';
    protokoll(null);
  } catch (fehler) {
    console.error(fehler);
    protokoll(null);
    toast(`${TEXTE.fotoFehler} (${String(fehler?.message || fehler).slice(0, 80)})`);
    s.schritt = 'start';
  } finally {
    URL.revokeObjectURL(adresse);
  }
  zeichnen();
}

async function speichern() {
  if (!s.kategorie) return;
  if (s.bearbeitenId) {
    const teil = teilMitId(s.bearbeitenId);
    if (teil) {
      teil.kategorie = s.kategorie;
      teil.farbe = s.farbe;
      teil.anpassung = s.anpassung;
      await speicher.speichere('teile', teil);
    }
    schliessen();
    app.neuZeichnen();
    toast(TEXTE.aenderungenGespeichert);
    return;
  }
  const teil = { id: neueId(), bild: s.bild, kategorie: s.kategorie, farbe: s.farbe, getragen: !!s.getragen, anpassung: s.anpassung, datum: Date.now() };
  zustand.teile.push(teil);
  s.letzteId = teil.id;
  s.schritt = 'fertig';
  zeichnen();
  app.neuZeichnen();
  await speicher.speichere('teile', teil);
}

export function start() {
  const el = fenster();

  el.addEventListener('change', (e) => {
    if (!e.target.matches('[data-datei]')) return;
    const datei = e.target.files?.[0];
    e.target.value = '';
    if (datei) fotoVerarbeiten(datei);
  });

  let warteRegler = null;
  el.addEventListener('input', (e) => {
    if (!e.target.matches('[data-regler]')) return;
    s.anpassung = { ...s.anpassung, [e.target.dataset.regler]: Number(e.target.value) };
    clearTimeout(warteRegler);
    warteRegler = setTimeout(anprobeZeichnen, 60);
  });

  el.addEventListener('click', (e) => {
    const k = e.target.closest('button');
    if (!k || k.disabled) return;

    if (k.dataset.kategorie) {
      s.kategorie = k.dataset.kategorie;
      el.querySelectorAll('.kachel').forEach((x) => {
        const an = x === k;
        x.classList.toggle('gewaehlt', an);
        x.setAttribute('aria-pressed', an);
      });
      // Vorschau an der Puppe neu (Oberteil ↔ Hose sitzen anders)
      return zeichnen();
    }
    if (k.dataset.farbe) {
      s.farbe = k.dataset.farbe;
      el.querySelectorAll('.farbe').forEach((x) => {
        const an = x === k;
        x.classList.toggle('gewaehlt', an);
        x.setAttribute('aria-pressed', an);
      });
      el.querySelector('.farbname').textContent = farbeMitId(s.farbe).name;
      return;
    }

    switch (k.dataset.aktion) {
      case 'schliessen': return schliessen();
      case 'nochmal': s.schritt = 'start'; return zeichnen();
      case 'speichern': return speichern();
      case 'noch-eins': s = { schritt: 'start', vorKategorie: s.vorKategorie }; return zeichnen();
      case 'fertig':
        schliessen();
        return app.zeigeSchrank('teile', { neuesTeil: s.letzteId });
    }
  });
}
