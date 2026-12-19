// „+ Hinzufügen": Foto → Ausschneiden und Erkennen → direkt gespeichert (Ändern danach möglich). Wird auch zum Bearbeiten benutzt.
import { zustand, app, teilMitId, neueId, farbeMitId } from './zustand.js';
import { KATEGORIEN, FARBEN, TEXTE } from './einstellungen.js';
import { freistellen } from './freistellen.js';
import { kannAnziehen, ebenenFuer, STANDARD_ANPASSUNG } from './anziehen.js';
import { avatarAktiv, avatarKannAnziehen, anziehenLassen, schnittVeraltet, wirdAngezogen } from './avatar.js';
import { steckbriefMessen, steckbriefHTML, merkmalWeiter } from './steckbrief.js';
import { toast } from './ui.js';
import * as speicher from './speicher.js';
import { fotoLook } from './fotolook.js';

let s = {}; // aktueller Zustand: schritt, bild, kategorie, farbe, bearbeitenId, vorKategorie, letzteId

const fenster = () => document.getElementById('hinzufuegen');

export function oeffnen({ kategorie = null } = {}) {
  s = { schritt: 'start', vorKategorie: kategorie };
  zeichnen();
  fenster().classList.add('offen');
}

export function bearbeiten(teil) {
  s = { schritt: 'einordnen', bearbeitenId: teil.id, bild: teil.bild, kategorie: teil.kategorie, farbe: teil.farbe,
    getragen: !!teil.getragen, form: teil.form || null, anpassung: { ...STANDARD_ANPASSUNG, ...(teil.anpassung || {}) } };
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
      <div class="vorschau"><img src="${s.bild}" alt=""></div>
      ${s.bearbeitenId ? fotoLookHTML(s.bearbeitenId) : `<button type="button" class="link" data-aktion="nochmal">↺ ${TEXTE.nochmal}</button>`}
      ${s.bearbeitenId ? schnittHTML(s.bearbeitenId) : ''}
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

// Schnitt-Steckbrief als Chips (Tippen = nächster Wert)
const schnittHTML = (id) => {
  const teil = teilMitId(id);
  return teil ? steckbriefHTML(teil, { veraltet: avatarAktiv() && schnittVeraltet(teil), laeuft: wirdAngezogen(teil) }) : '';
};
function schnittNeuZeichnen() {
  const alt = fenster().querySelector('.steckbrief');
  if (alt) alt.outerHTML = schnittHTML(s.bearbeitenId || s.letzteId);
}

const erkanntText = () => {
  const k = KATEGORIEN.find((x) => x.id === s.kategorie);
  const art = s.form === 'rock' ? 'Rock' : s.form === 'hose' ? 'Hose' : k?.einzahl || '';
  return `Erkannt: ${art} · ${farbeMitId(s.farbe)?.name || ''}`;
};

// „Foto-Look": KI bügelt das Teil zu einem Produktfoto, der echte Print wird danach wieder eingesetzt
const kannFotoLook = (teil) => teil && !teil.ki && !String(teil.id).startsWith('b-') && teil.kategorie !== 'schuhe' && teil.kategorie !== 'accessoires';
function fotoLookHTML(id) {
  const teil = teilMitId(id);
  if (!kannFotoLook(teil)) return '';
  if (s.fotoLookLaeuft) return `<p class="fotolook-status" role="status"><span class="dreh" aria-hidden="true"></span> ${s.fotoLookText || 'Bild-KI arbeitet …'}</p>`;
  return `
    <div class="fotolook">
      <button type="button" class="knopf zweit" data-aktion="fotolook">✨ Foto-Look (KI)</button>
      ${teil.bildOriginal ? '<button type="button" class="link" data-aktion="original">↺ Original-Foto zurück</button>' : ''}
      <p class="fotolook-hinweis">Bügelt das Teil glatt wie im Online-Shop. Prints bleiben echt. Das Foto wird dafür an Hugging Face geschickt, gratis mit Tageslimit, dauert etwa eine Minute.</p>
    </div>`;
}

async function fotoLookStarten(id) {
  const teil = teilMitId(id);
  if (!teil || s.fotoLookLaeuft) return;
  s.fotoLookLaeuft = true;
  s.fotoLookText = 'Foto wird vorbereitet …';
  zeichnen();
  try {
    const neu = await fotoLook({ ...teil, bild: teil.bildOriginal || teil.bild }, (t) => {
      s.fotoLookText = t;
      const el = fenster().querySelector('.fotolook-status');
      if (el) el.lastChild.textContent = ' ' + t;
    });
    if (!teil.bildOriginal) teil.bildOriginal = teil.bild;
    teil.bild = neu;
    s.bild = neu;
    await speicher.speichere('teile', teil);
    app.neuZeichnen();
    if (kannAnziehen(teil.kategorie)) ebenenFuer(teil).catch(() => {});
    toast('Foto-Look fertig ✨');
  } catch (fehler) {
    console.error(fehler);
    toast(String(fehler?.message || fehler).slice(0, 140));
  } finally {
    s.fotoLookLaeuft = false;
    if (fenster().classList.contains('offen')) zeichnen();
  }
}

async function originalZurueck(id) {
  const teil = teilMitId(id);
  if (!teil?.bildOriginal) return;
  teil.bild = teil.bildOriginal;
  delete teil.bildOriginal;
  s.bild = teil.bild;
  await speicher.speichere('teile', teil);
  app.neuZeichnen();
  zeichnen();
}

const fertigHTML = () => `
  <div class="schritt">
    <div class="schritt-oben mitte">
      <div class="haken" aria-hidden="true">✓</div>
      <h2>${TEXTE.teilGespeichert}</h2>
      <p>${TEXTE.teilGespeichertText}</p>
      <div class="vorschau klein"><img src="${s.bild}" alt=""></div>
      <p class="erkannt">${erkanntText()}</p>
      ${schnittHTML(s.letzteId)}
      <button type="button" class="link" data-aktion="aendern">${TEXTE.aendern || 'Ändern'}</button>
      ${fotoLookHTML(s.letzteId)}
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
    // Mit eigener Figur zieht die Anprobe-KI das Teil an: dann NICHT glätten, sonst gehen Waschung, Struktur und Schnitt verloren
    const ergebnis = await freistellen(adresse, { glaetten: !avatarAktiv() }).finally(() => clearTimeout(hinweis));
    s.bild = ergebnis.bild;
    s.farbe = ergebnis.farbe;
    s.getragen = ergebnis.getragen;
    s.form = ergebnis.form;
    s.anpassung = { ...STANDARD_ANPASSUNG };
    s.kategorie = s.vorKategorie || ergebnis.kategorie;
    protokoll(null);
    // Alles wurde automatisch erkannt: direkt speichern (Ändern geht danach über „Ändern“)
    await speichern();
    return;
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
      teil.form = s.form || null;
      teil.farbe = s.farbe;
      teil.anpassung = s.anpassung;
      await speicher.speichere('teile', teil);
    }
    schliessen();
    app.neuZeichnen();
    toast(TEXTE.aenderungenGespeichert);
    return;
  }
  const teil = { id: neueId(), look: 1, bild: s.bild, kategorie: s.kategorie, form: s.form || null, farbe: s.farbe, getragen: !!s.getragen, anpassung: s.anpassung, datum: Date.now() };
  // A: Schnitt messen, bevor es an die Figur geht (das Leitbild richtet sich danach)
  try { teil.steckbrief = await steckbriefMessen(teil); } catch (f) { console.warn('Steckbrief nicht gemessen', f); }
  zustand.teile.push(teil);
  s.letzteId = teil.id;
  s.schritt = 'fertig';
  zeichnen();
  app.neuZeichnen();
  await speicher.speichere('teile', teil);
  if (kannAnziehen(teil.kategorie)) ebenenFuer(teil).catch(() => {});
  // Mit eigenem Foto: das neue Teil gleich im Hintergrund an dir anziehen (einmal, dann ist es fürs Swipen fertig)
  if (avatarAktiv() && avatarKannAnziehen(teil.kategorie)) {
    toast('Wird im Hintergrund an dir angezogen …');
    anziehenLassen(teil)
      .then(() => toast('Neues Teil an dir angezogen ✨'))
      .catch((fehler) => toast(String(fehler?.message || fehler).slice(0, 140)));
  }
}

export function start() {
  const el = fenster();

  el.addEventListener('change', (e) => {
    if (!e.target.matches('[data-datei]')) return;
    const datei = e.target.files?.[0];
    e.target.value = '';
    if (datei) fotoVerarbeiten(datei);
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
      if (s.kategorie !== 'hosen') s.form = null;
      return;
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

    if (k.dataset.merkmal) {
      const teil = teilMitId(k.dataset.teil);
      merkmalWeiter(teil, k.dataset.merkmal).then(schnittNeuZeichnen);
      return;
    }

    switch (k.dataset.aktion) {
      case 'schliessen': return schliessen();
      case 'schnitt-anziehen': {
        const teil = teilMitId(k.dataset.teil);
        anziehenLassen(teil, () => {}, { neu: true }).then(() => { toast('Mit neuem Schnitt angezogen ✨'); schnittNeuZeichnen(); })
          .catch((f) => toast(String(f?.message || f).slice(0, 140)));
        return schnittNeuZeichnen();
      }
      case 'nochmal': s.schritt = 'start'; return zeichnen();
      case 'aendern': {
        const teil = teilMitId(s.letzteId);
        if (teil) bearbeiten(teil);
        return;
      }
      case 'speichern': return speichern();
      case 'fotolook': return fotoLookStarten(s.bearbeitenId || s.letzteId);
      case 'original': return originalZurueck(s.bearbeitenId || s.letzteId);
      case 'noch-eins': s = { schritt: 'start', vorKategorie: s.vorKategorie }; return zeichnen();
      case 'fertig':
        schliessen();
        return app.zeigeSchrank('teile', { neuesTeil: s.letzteId });
    }
  });
}
