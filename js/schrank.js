// Tab „Schrank": Teile und Outfits als Raster, Kategorien als Reiter, Detailseite.
import { zustand, app, teilMitId, kategorieMitId, farbeMitId, datumText } from './zustand.js';
import { KATEGORIEN, REIHEN, TEXTE } from './einstellungen.js';
import { figurHTML } from './figur.js';
import { toast } from './ui.js';
import * as speicher from './speicher.js';
import { avatarAktiv, schnittVeraltet, wirdAngezogen, anziehenLassen } from './avatar.js';
import { steckbriefHTML, steckbriefSichern, merkmalWeiter, hatSteckbrief } from './steckbrief.js';

let modus = 'teile';     // 'teile' oder 'outfits'
let filter = 'alle';     // 'alle' oder eine Kategorie-id
let hervorheben = null;  // id eines neuen Teils, das kurz aufleuchtet
let detailId = null;

const ansicht = () => document.getElementById('ansicht-schrank');
const detail = () => document.getElementById('detail');

export function setze(neuerModus, { neuesTeil } = {}) {
  modus = neuerModus;
  if (neuesTeil) { filter = 'alle'; hervorheben = neuesTeil; }
}

export function zeichnen() {
  const alteScroll = ansicht().querySelector('.scroll')?.scrollTop || 0;
  ansicht().innerHTML = `
    <header class="kopf"><h1>${TEXTE.schrankTitel}</h1></header>
    <div class="umschalter" role="tablist">
      <button type="button" role="tab" data-modus="teile" aria-selected="${modus === 'teile'}">${TEXTE.teile}</button>
      <button type="button" role="tab" data-modus="outfits" aria-selected="${modus === 'outfits'}">${TEXTE.outfits}</button>
    </div>
    ${modus === 'teile' ? reiterHTML() : ''}
    <div class="scroll">${modus === 'teile' ? teileHTML() : outfitsHTML()}</div>`;

  // Nur die Liste selbst scrollen (scrollIntoView würde die ganze App verschieben)
  const scroll = ansicht().querySelector('.scroll');
  const neu = hervorheben && ansicht().querySelector(`[data-teil="${hervorheben}"]`);
  if (neu) {
    const a = scroll.getBoundingClientRect();
    const b = neu.getBoundingClientRect();
    scroll.scrollTop += b.top - a.top - (a.height - b.height) / 2;
  } else {
    scroll.scrollTop = alteScroll;
  }
  hervorheben = null;

  const reiter = ansicht().querySelector('.reiter');
  const aktiv = reiter?.querySelector('.aktiv');
  if (aktiv) {
    const a = reiter.getBoundingClientRect();
    const b = aktiv.getBoundingClientRect();
    if (b.right > a.right) reiter.scrollLeft += b.right - a.right + 16;
    if (b.left < a.left) reiter.scrollLeft -= a.left - b.left + 16;
  }
  if (detailId) detailZeichnen();
}

function reiterHTML() {
  const anzahl = (id) => zustand.teile.filter((t) => t.kategorie === id).length;
  const reiter = [{ id: 'alle', name: TEXTE.alle, n: zustand.teile.length },
    ...KATEGORIEN.map((k) => ({ id: k.id, name: k.name, n: anzahl(k.id) }))];
  return `<div class="reiter">${reiter.map((r) => `
    <button type="button" class="reiter-knopf ${r.id === filter ? 'aktiv' : ''}" data-filter="${r.id}">
      ${r.name} <span class="anzahl">${r.n}</span>
    </button>`).join('')}</div>`;
}

// „Alle" ist nach Kategorie sortiert (wie in einem Schrank), darin das Neueste zuerst
const reihenfolge = (t) => KATEGORIEN.findIndex((k) => k.id === t.kategorie);

function teileHTML() {
  const liste = zustand.teile
    .filter((t) => filter === 'alle' || t.kategorie === filter)
    .sort((a, b) => reihenfolge(a) - reihenfolge(b) || b.datum - a.datum);

  if (!liste.length) {
    const text = filter === 'alle' ? TEXTE.leerTitel : `Noch keine ${kategorieMitId(filter).name}.`;
    return `<div class="leer"><p>${text}</p>
      <button type="button" class="knopf haupt" data-aktion="hinzufuegen">${TEXTE.hinzufuegen}</button></div>`;
  }

  return `<div class="raster">${liste.map((t) => {
    const k = kategorieMitId(t.kategorie);
    const f = farbeMitId(t.farbe);
    return `
      <button type="button" class="karte ${t.id === hervorheben ? 'neu' : ''}" data-teil="${t.id}">
        <span class="karte-bild"><img src="${t.bild}" alt="${k.einzahl}, ${f.name}" loading="lazy"></span>
        <span class="karte-text"><i class="punkt" style="background:${f.hex}"></i>${k.einzahl} · ${f.name}</span>
      </button>`;
  }).join('')}</div>`;
}

function outfitsHTML() {
  if (!zustand.outfits.length) {
    return `<div class="leer"><p>${TEXTE.keineOutfits}</p>
      <button type="button" class="knopf haupt" data-aktion="zum-outfit">${TEXTE.zumOutfit}</button></div>`;
  }
  const liste = [...zustand.outfits].sort((a, b) => b.datum - a.datum);
  return `<div class="raster">${liste.map((o) => `
    <button type="button" class="karte outfit-karte" data-outfit="${o.id}">
      <span class="karte-bild">${figurHTML(o)}</span>
      <span class="karte-text">${datumText(o.datum)}</span>
    </button>`).join('')}</div>`;
}

// ---------- Detailseite ----------

function detailOeffnen(id) {
  detailId = id;
  detailZeichnen();
  // Ältere Teile ohne Steckbrief: einmal nachmessen, dann Chips zeigen
  const t = teilMitId(id);
  if (hatSteckbrief(t) && !t.steckbrief) steckbriefSichern(t).then(() => detailId === id && detailZeichnen()).catch(() => {});
  detail().classList.add('offen');
}

function detailSchliessen() {
  detailId = null;
  detail().classList.remove('offen');
}

function detailZeichnen() {
  const t = teilMitId(detailId);
  if (!t) return detailSchliessen();
  const k = kategorieMitId(t.kategorie);
  const f = farbeMitId(t.farbe);
  const anziehbar = REIHEN.some((r) => r.kategorien.includes(t.kategorie));
  detail().innerHTML = `
    <header class="kopf">
      <button type="button" class="zurueck" data-aktion="zurueck">‹ ${TEXTE.schrankTitel}</button>
    </header>
    <div class="scroll detail-inhalt">
      <div class="detail-bild"><img src="${t.bild}" alt="${k.einzahl}, ${f.name}"></div>
      <h2>${k.einzahl}</h2>
      <dl class="angaben">
        <div><dt>${TEXTE.farbe}</dt><dd><i class="punkt" style="background:${f.hex}"></i>${f.name}</dd></div>
        <div><dt>${TEXTE.hinzugefuegtAm}</dt><dd>${datumText(t.datum)}</dd></div>
      </dl>
      ${steckbriefHTML(t, { veraltet: avatarAktiv() && schnittVeraltet(t), laeuft: wirdAngezogen(t) })}
      ${anziehbar
        ? `<button type="button" class="knopf haupt breit" data-aktion="anziehen">${TEXTE.anziehen}</button>`
        : `<p class="hinweis">${TEXTE.nochNichtAnPuppe}</p>`}
      <div class="knopf-reihe">
        <button type="button" class="knopf zweit" data-aktion="bearbeiten">${TEXTE.bearbeiten}</button>
        <button type="button" class="knopf zweit gefahr" data-aktion="loeschen">${TEXTE.loeschen}</button>
      </div>
    </div>`;
}

async function teilLoeschen(id) {
  const teil = teilMitId(id);
  const betroffen = zustand.outfits.filter((o) => [o.oben, o.hose, o.schuhe].includes(id));
  zustand.teile = zustand.teile.filter((t) => t.id !== id);
  zustand.outfits = zustand.outfits.filter((o) => !betroffen.includes(o));
  detailSchliessen();
  app.neuZeichnen();
  await speicher.loesche('teile', id);
  for (const o of betroffen) await speicher.loesche('outfits', o.id);

  toast(TEXTE.geloescht, {
    aktion: TEXTE.rueckgaengig,
    beiAktion: async () => {
      zustand.teile.push(teil);
      zustand.outfits.push(...betroffen);
      app.neuZeichnen();
      await speicher.speichere('teile', teil);
      for (const o of betroffen) await speicher.speichere('outfits', o);
    },
  });
}

// ---------- Bedienung ----------

export function start() {
  ansicht().addEventListener('click', (e) => {
    const knopf = e.target.closest('button');
    if (!knopf) return;
    if (knopf.dataset.modus) { modus = knopf.dataset.modus; zeichnen(); return; }
    if (knopf.dataset.filter) { filter = knopf.dataset.filter; zeichnen(); ansicht().querySelector('.scroll').scrollTop = 0; return; }
    if (knopf.dataset.teil) return detailOeffnen(knopf.dataset.teil);
    if (knopf.dataset.outfit) return app.outfitLaden(zustand.outfits.find((o) => o.id === knopf.dataset.outfit));
    if (knopf.dataset.aktion === 'hinzufuegen') return app.hinzufuegen({ kategorie: filter === 'alle' ? null : filter });
    if (knopf.dataset.aktion === 'zum-outfit') return app.zeigeTab('outfit');
  });

  detail().addEventListener('click', (e) => {
    const aktion = e.target.closest('[data-aktion]')?.dataset.aktion;
    const teil = teilMitId(detailId);
    if (aktion === 'zurueck') detailSchliessen();
    if (!teil) return;
    const chip = e.target.closest('[data-merkmal]');
    if (chip) { merkmalWeiter(teil, chip.dataset.merkmal).then(detailZeichnen); return; }
    if (aktion === 'schnitt-anziehen') {
      anziehenLassen(teil, () => {}, { neu: true }).then(() => { toast('Mit neuem Schnitt angezogen ✨'); if (detailId === teil.id) detailZeichnen(); })
        .catch((f) => toast(String(f?.message || f).slice(0, 140)));
      return detailZeichnen();
    }
    if (aktion === 'anziehen') { detailSchliessen(); app.anziehen(teil); }
    if (aktion === 'bearbeiten') app.bearbeiten(teil);
    if (aktion === 'loeschen') teilLoeschen(teil.id);
  });
}

export function detailZu() { detailSchliessen(); }
