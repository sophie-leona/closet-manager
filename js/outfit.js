// Tab „Outfit": Puppe mit drei Reihen zum Durchwischen, Zufall und Speichern.
import { zustand, app, teilMitId, neueId } from './zustand.js';
import { REIHEN, TEXTE } from './einstellungen.js';
import { figurHTML, istKleid } from './figur.js';
import { toast, blattOeffnen, blattSchliessen } from './ui.js';
import * as speicher from './speicher.js';
import { anprobieren, anprobeFertig, kannAnprobieren } from './anprobe.js';
import { ebenenSofort } from './anziehen.js';
import { hfToken, hfTokenSetzen } from './hf.js';
import { avatarAktiv, avatarDaten, avatarSetzen, avatarEntfernen, ebeneVon, avatarKannAnziehen, anziehenLassen, avatarStatus } from './avatar.js';

const auswahl = { oben: null, hose: null, schuhe: null, stecken: false };
let animation = {};       // reihe → 'links' oder 'rechts'
let gewischt = false;     // verhindert, dass nach dem Wischen auch noch „Antippen" ausgelöst wird
let hinweisWeg = false;   // Wisch-Hinweis nur kurz am Anfang, bis zur ersten Berührung
let kiAnsicht = true;     // fertiges KI-Anprobe-Foto zeigen (statt Puppe), wenn es für dieses Outfit eins gibt
let kiStatus = null;      // Text, solange die KI arbeitet

function hinweisAusblenden() {
  if (hinweisWeg) return;
  hinweisWeg = true;
  document.querySelector('.wisch-hinweis')?.classList.add('weg');
}

const ansicht = () => document.getElementById('ansicht-outfit');
const reiheMitId = (id) => REIHEN.find((r) => r.id === id);

export const liste = (reihe) =>
  zustand.teile.filter((t) => reihe.kategorien.includes(t.kategorie)).sort((a, b) => a.datum - b.datum);

// Sorgt dafür, dass jede Reihe ein gültiges Teil gewählt hat
function bereinigen() {
  for (const r of REIHEN) {
    const l = liste(r);
    if (!l.some((t) => t.id === auswahl[r.id])) auswahl[r.id] = l[0]?.id ?? null;
  }
}

const kopfHTML = () => `
  <header class="kopf">
    <h1 class="nur-vorlesen">${TEXTE.outfitTitel}</h1>
    <button type="button" class="symbol-knopf" data-aktion="einstellungen" aria-label="${TEXTE.einstellungen}">⚙</button>
  </header>`;

export function zeichnen() {
  bereinigen();
  if (!zustand.teile.length) {
    ansicht().innerHTML = kopfHTML() + `
      <div class="leer gross">
        ${avatarAktiv()
          ? `<img class="leer-figur" src="${avatarDaten().url}" alt="Deine Figur" draggable="false">`
          : '<img class="leer-puppe" src="bilder/puppe.svg" alt="">'}
        <h2>${TEXTE.leerTitel}</h2>
        <p>${TEXTE.leerText}</p>
        <button type="button" class="knopf haupt" data-aktion="leer-hinzufuegen">${TEXTE.leerKnopf}</button>
      </div>`;
    return;
  }

  const leereReihen = REIHEN.filter((r) => !liste(r).length).map((r) => r.id);
  ansicht().innerHTML = kopfHTML() + `
    <div class="buehne">
      <div class="buehne-innen">
        ${figurHTML(auswahl, { interaktiv: true, animation, leereReihen })}
      </div>
      <p class="wisch-hinweis${hinweisWeg ? ' weg' : ''}" aria-hidden="true">${TEXTE.wischHinweis}</p>
      ${kiStatus ? `<p class="ki-status" role="status"><span class="dreh" aria-hidden="true"></span><span>${kiStatus}</span></p>` : ''}
    </div>
    <div class="aktionen-rund">
      <button type="button" class="knopf-rund${istGespeichert() ? ' an' : ''}" data-aktion="speichern" aria-label="${TEXTE.speichern}" title="${TEXTE.speichern}">${HERZ}</button>
      <button type="button" class="knopf-rund" data-aktion="zufall" aria-label="${TEXTE.zufall}" title="${TEXTE.zufall}">${SHUFFLE}</button>
      ${!avatarAktiv() && kannStecken() ? `<button type="button" class="knopf-rund stecken${auswahl.stecken ? ' an' : ''}" data-aktion="stecken" aria-pressed="${auswahl.stecken}"
        aria-label="${auswahl.stecken ? 'Oberteil drüber tragen' : 'Oberteil in die Hose stecken'}" title="${auswahl.stecken ? 'Drüber tragen' : 'In die Hose stecken'}">${STECKEN}</button>` : ''}
      ${avatarFehlt().length ? `<button type="button" class="knopf-rund ki" data-aktion="avatar-anziehen" ${kiStatus ? 'disabled' : ''}
        aria-label="An mir anziehen (KI)" title="An mir anziehen (KI)">${FUNKELN}</button>` : ''}
      ${!avatarAktiv() && kannAnprobieren(auswahl) ? `<button type="button" class="knopf-rund ki${kiZeigen() ? ' an' : ''}" data-aktion="anprobe" ${kiStatus ? 'disabled' : ''}
        aria-label="${kiZeigen() ? 'Puppe zeigen' : 'Echt anprobieren (KI)'}" title="${kiZeigen() ? 'Puppe zeigen' : 'Echt anprobieren (KI)'}">${FUNKELN}</button>` : ''}
    </div>`;
  // KI-Foto genau über die Puppe legen (gleiches Seitenverhältnis)
  const foto = kiZeigen();
  if (foto) {
    // Schuhe zieht die Anprobe-KI nicht an: die Schuhe aus der App kommen obendrauf (bei langer Hose nur der Fuß)
    const schuh = teilMitId(auswahl.schuhe), hose = teilMitId(auswahl.hose);
    const schnitt = hose && !istKleid(teilMitId(auswahl.oben)) ? 'clip-path:inset(89% 0 0 0);' : '';
    const schuhe = (schuh ? ebenenSofort(schuh) || [] : [])
      .map((e) => `<img class="ebene ki-schuh" src="${e.url}" alt="" draggable="false" style="z-index:31;${schnitt}">`).join('');
    ansicht().querySelector('.figur')?.insertAdjacentHTML('beforeend', `<img class="ki-foto" src="${foto}" alt="Outfit angezogen (KI)" draggable="false">${schuhe}`);
  }
  animation = {};
}

const kiZeigen = () => (kiAnsicht && !avatarAktiv() ? anprobeFertig(auswahl) : null);

// Mit eigenem Foto: gewählte Teile, die noch keine Ebene an dir haben
function avatarFehlt() {
  if (!avatarAktiv()) return [];
  const kleid = istKleid(teilMitId(auswahl.oben));
  return [auswahl.oben, kleid ? null : auswahl.hose].map(teilMitId)
    .filter((t) => t && avatarKannAnziehen(t.kategorie) && !ebeneVon(t));
}

async function avatarAnziehen(teile = avatarFehlt()) {
  if (kiStatus || !teile.length) return;
  kiStatus = 'Anprobe startet …';
  zeichnen();
  const melden = (t) => {
    kiStatus = t;
    const el = ansicht().querySelector('.ki-status span:last-child');
    if (el) el.textContent = t;
  };
  let fehler = null;
  for (const teil of teile) {
    try { await anziehenLassen(teil, melden); } catch (e) { console.error(e); fehler = e; break; }
  }
  kiStatus = null;
  zeichnen();
  if (fehler) toast(String(fehler?.message || fehler).slice(0, 160));
  else toast(teile.length > 1 ? 'Alle Teile angezogen ✨' : 'Angezogen ✨');
}

async function anprobeStarten() {
  if (kiStatus) return;
  if (anprobeFertig(auswahl)) { kiAnsicht = !kiAnsicht; return zeichnen(); }
  const fuer = { ...auswahl };
  kiStatus = 'Anprobe startet …';
  zeichnen();
  try {
    await anprobieren(fuer, (t) => {
      kiStatus = t;
      const el = ansicht().querySelector('.ki-status span:last-child');
      if (el) el.textContent = t;
    });
    kiAnsicht = true;
    if (!anprobeFertig(auswahl)) toast('Anprobe fertig. Wisch zurück zum Outfit, um sie zu sehen.');
  } catch (fehler) {
    console.error(fehler);
    toast(String(fehler?.message || fehler).slice(0, 160));
  } finally {
    kiStatus = null;
    zeichnen();
  }
}

// Symbole für die runden Knöpfe (Herz = Speichern, gekreuzte Pfeile = Zufall)
const HERZ = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>`;
const FUNKELN = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8Z"/></svg>`;
const SHUFFLE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22"/><path d="m18 2 4 4-4 4"/><path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2"/><path d="M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8"/><path d="m18 14 4 4-4 4"/></svg>`;

// Oberteil in die Hose stecken: ein Shirt mit Hosenbund-Linie
const STECKEN = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3 3 6l2 4 3-1.5V20h8V8.5l3 1.5 2-4-5-3c0 1.7-1.8 3-4 3S8 4.7 8 3Z"/><path d="M5 15h14"/></svg>`;
const kannStecken = () => teilMitId(auswahl.oben)?.kategorie === 'oberteile' && !!auswahl.hose && !!teilMitId(auswahl.hose);

// Ist das gerade angezeigte Outfit schon gespeichert? (dann ist das Herz gefüllt)
function aktuellesOutfit() {
  const kleid = istKleid(teilMitId(auswahl.oben));
  const hose = kleid ? null : auswahl.hose;
  return { oben: auswahl.oben, hose, schuhe: auswahl.schuhe, stecken: !!(hose && auswahl.stecken && kannStecken()) };
}
const gleich = (x, o) => x.oben === o.oben && x.hose === o.hose && x.schuhe === o.schuhe && !!x.stecken === o.stecken;
function istGespeichert() {
  const o = aktuellesOutfit();
  return zustand.outfits.some((x) => gleich(x, o));
}

function blaettern(reiheId, richtung) {
  const l = liste(reiheMitId(reiheId));
  if (l.length < 2) return;
  const i = l.findIndex((t) => t.id === auswahl[reiheId]);
  auswahl[reiheId] = l[(i + richtung + l.length) % l.length].id;
  animation[reiheId] = richtung > 0 ? 'rechts' : 'links';
  zeichnen();
}

function zufall() {
  for (const r of REIHEN) {
    const l = liste(r).filter((t) => t.id !== auswahl[r.id]);
    if (!l.length) continue;
    auswahl[r.id] = l[Math.floor(Math.random() * l.length)].id;
    animation[r.id] = 'rechts';
  }
  zeichnen();
}

async function speichern() {
  const o = aktuellesOutfit();
  if (!o.oben && !o.hose && !o.schuhe) return;
  if (zustand.outfits.some((x) => gleich(x, o))) {
    toast(TEXTE.schonGespeichert);
    return;
  }
  const neu = { id: neueId(), ...o, datum: Date.now() };
  zustand.outfits.push(neu);
  app.neuZeichnen();
  ansicht().querySelector('[data-aktion="speichern"]')?.classList.add('puls');
  toast(TEXTE.outfitGespeichert, { aktion: TEXTE.ansehen, beiAktion: () => app.zeigeSchrank('outfits') });
  await speicher.speichere('outfits', neu);
}

function auswahlOeffnen(reiheId) {
  const reihe = reiheMitId(reiheId);
  const l = liste(reihe);
  blattOeffnen(reihe.titel, `
    <div class="raster raster-3">
      ${l.map((t) => `
        <button type="button" class="karte ${t.id === auswahl[reiheId] ? 'gewaehlt' : ''}" data-id="${t.id}" aria-pressed="${t.id === auswahl[reiheId]}">
          <span class="karte-bild"><img src="${t.bild}" alt=""></span>
        </button>`).join('')}
      <button type="button" class="karte karte-neu" data-neu>
        <span class="plus">+</span><span>${TEXTE.neuesTeil}</span>
      </button>
    </div>`,
  (e) => {
    const k = e.target.closest('[data-id],[data-neu]');
    if (!k) return;
    blattSchliessen();
    if (k.dataset.id) {
      if (k.dataset.id !== auswahl[reiheId]) animation[reiheId] = 'rechts';
      auswahl[reiheId] = k.dataset.id;
      zeichnen();
    } else {
      app.hinzufuegen({ kategorie: reihe.kategorien[0] });
    }
  });
}

const avatarOffen = () => zustand.teile.filter((t) => avatarKannAnziehen(t.kategorie) && !ebeneVon(t));

// Foto auswählen: das Datei-Feld meldet sich über „change", nicht über Klick
document.addEventListener('change', async (e) => {
  const feld = e.target.closest?.('[data-avatar]');
  if (!feld?.files?.[0]) return;
  blattSchliessen();
  toast('Dein Foto wird vorbereitet …');
  try {
    await avatarSetzen(feld.files[0]);
    app.neuZeichnen();
    toast('Dein Foto ist jetzt die Figur ✓');
  } catch (fehler) {
    console.error(fehler);
    toast('Das Foto konnte nicht geladen werden.');
  }
});

function einstellungenOeffnen() {
  blattOeffnen(TEXTE.einstellungen, `
    <p class="blatt-text">${TEXTE.einstellungenText}</p>
    <h3 class="blatt-titel-klein">Mein Foto</h3>
    <p class="blatt-text">Statt der Puppe trägst du die Kleidung selbst. Ganzkörperfoto, frontal, eng anliegende dunkle Kleidung, Arme leicht vom Körper weg. Der Hintergrund wird automatisch entfernt.
      Jedes Teil wird einmal per KI an dir angezogen (etwa 30 Sekunden, gratis mit Tageslimit), danach geht das Wechseln sofort.</p>
    <div class="einstellung-avatar">
      ${avatarAktiv() ? `<img src="${avatarDaten().url}" alt="Dein Foto">` : ''}
      <div class="spalte">
        <label class="knopf zweit">${avatarAktiv() ? 'Foto ändern' : 'Foto auswählen'}<input type="file" accept="image/*" data-avatar hidden></label>
        ${avatarAktiv() ? '<button type="button" class="link" data-avatar-weg>Zurück zur Puppe</button>' : ''}
      </div>
    </div>
    ${avatarAktiv() ? `<button type="button" class="knopf zweit breit" data-avatar-alle>Alle Teile an mir anziehen (${avatarOffen().length} fehlen)</button>
      <p class="blatt-text" style="margin-top:6px">Das Gratis-Kontingent reicht für etwa 5–7 Teile am Tag.</p>` : ''}
    <h3 class="blatt-titel-klein">KI-Anprobe: Hugging-Face-Zugang</h3>
    <p class="blatt-text">Die KI-Anprobe ist gratis, aber begrenzt. Mit deinem eigenen kostenlosen Hugging-Face-Zugang gibt es mehr Versuche pro Tag.
      Token erstellen auf huggingface.co/settings/tokens (Art „Read"). Er bleibt nur auf diesem Gerät.</p>
    <input class="eingabe" type="password" autocomplete="off" placeholder="${hfToken() ? 'Zugang ist gespeichert ✓' : 'hf_…'}" data-token>
    <div class="zeile-knoepfe">
      <button type="button" class="knopf zweit" data-token-speichern>Speichern</button>
      ${hfToken() ? '<button type="button" class="link" data-token-weg>Zugang entfernen</button>' : ''}
    </div>
    <button type="button" class="knopf zweit breit" data-zuruecksetzen style="margin-top:18px">${TEXTE.zuruecksetzen}</button>
    <p class="blatt-text" style="margin-top:14px;text-align:center">App-Version: Stand ${localStorage.getItem('closet-stand') || '–'}</p>`,
  async (e) => {
    if (e.target.closest('[data-avatar-weg]')) {
      await avatarEntfernen();
      blattSchliessen();
      app.neuZeichnen();
      return toast('Wieder mit Puppe');
    }
    if (e.target.closest('[data-avatar-alle]')) {
      blattSchliessen();
      app.zeigeTab('outfit');
      return avatarAnziehen(avatarOffen());
    }
    if (e.target.closest('[data-token-speichern]')) {
      const wert = e.target.closest('.blatt, body').querySelector('[data-token]')?.value.trim();
      if (!wert) return toast('Bitte erst den Zugang einfügen.');
      hfTokenSetzen(wert);
      blattSchliessen();
      return toast('Hugging-Face-Zugang gespeichert ✓');
    }
    if (e.target.closest('[data-token-weg]')) {
      hfTokenSetzen('');
      blattSchliessen();
      return toast('Zugang entfernt');
    }
    const k = e.target.closest('[data-zuruecksetzen]');
    if (!k) return;
    if (!k.classList.contains('warnung')) {
      k.classList.add('warnung');
      k.textContent = TEXTE.zuruecksetzenSicher;
      return;
    }
    k.disabled = true;
    k.textContent = TEXTE.einraeumen;
    await app.beispielLaden();
    blattSchliessen();
    toast(TEXTE.zurueckgesetzt);
  });
}

// ---------- von außen aufrufbar ----------

export function anziehen(teil) {
  const reihe = REIHEN.find((r) => r.kategorien.includes(teil.kategorie));
  if (!reihe) return;
  auswahl[reihe.id] = teil.id;
  animation[reihe.id] = 'rechts';
}

export function outfitLaden(o) {
  for (const r of REIHEN) {
    if (o[r.id]) { auswahl[r.id] = o[r.id]; animation[r.id] = 'rechts'; }
  }
  auswahl.stecken = !!o.stecken;
}

export function zuruecksetzen() {
  auswahl.oben = auswahl.hose = auswahl.schuhe = null;
  auswahl.stecken = false;
}

// ---------- Bedienung ----------

export function start() {
  const el = ansicht();

  el.addEventListener('click', (e) => {
    if (gewischt) return;
    const k = e.target.closest('[data-aktion]');
    if (!k || k.disabled) return;
    const reihe = k.dataset.reihe;
    switch (k.dataset.aktion) {
      case 'auswahl': return auswahlOeffnen(reihe);
      case 'leere-zone': return app.hinzufuegen({ kategorie: reiheMitId(reihe).kategorien[0] });
      case 'leer-hinzufuegen': return app.hinzufuegen();
      case 'zufall': return zufall();
      case 'stecken': auswahl.stecken = !auswahl.stecken; return zeichnen();
      case 'anprobe': return anprobeStarten();
      case 'avatar-anziehen': return avatarAnziehen();
      case 'speichern': return speichern();
      case 'einstellungen': return einstellungenOeffnen();
    }
  });

  // Hinweis verschwindet beim ersten Tippen/Wischen irgendwo, spätestens nach 6 Sekunden
  document.addEventListener('pointerdown', hinweisAusblenden, { once: true });
  setTimeout(hinweisAusblenden, 6000);

  // Wischen (Finger oder Maus) auf der ganzen Bühne: die Höhe, auf der man wischt, bestimmt die Reihe
  let startPunkt = null;
  el.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.buehne')) return;
    const figur = el.querySelector('.figur');
    if (!figur) return;
    const rect = figur.getBoundingClientRect();
    startPunkt = { x: e.clientX, y: e.clientY, prozent: ((e.clientY - rect.top) / rect.height) * 100 };
  });
  el.addEventListener('pointerup', (e) => {
    if (!startPunkt) return;
    const dx = e.clientX - startPunkt.x;
    const dy = e.clientY - startPunkt.y;
    const prozent = startPunkt.prozent;
    startPunkt = null;
    if (Math.abs(dx) < 30 || Math.abs(dx) < Math.abs(dy)) return;

    let reihe = REIHEN.reduce((beste, r) =>
      Math.abs(r.pfeil - prozent) < Math.abs(beste.pfeil - prozent) ? r : beste);
    if (reihe.id === 'hose' && istKleid(teilMitId(auswahl.oben))) reihe = REIHEN[0];
    blaettern(reihe.id, dx < 0 ? 1 : -1);
    gewischt = true;
    setTimeout(() => { gewischt = false; }, 80);
  });
  el.addEventListener('pointercancel', () => { startPunkt = null; });
}
