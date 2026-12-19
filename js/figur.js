// Zeichnet die Puppe mit der gewählten Kleidung „angezogen" (Ebenen aus anziehen.js).
// Wird im Outfit-Tab (groß, antippbar) und bei den gespeicherten Outfits (klein) benutzt.
import { REIHEN, KLEID_ZONE, PUPPE, AVATAR_ZONEN } from './einstellungen.js';
import { teilMitId, app } from './zustand.js';
import { kannAnziehen, ebenenFuer, ebenenSofort } from './anziehen.js';
import { schuheAnzeige } from './schuhe.js';
import { bauchEbene } from './haut.js';
import { avatarAktiv, avatarDaten, ebeneVon, hoseAnzeige, avatarKannAnziehen, avatarStatus, AW, AH } from './avatar.js';

export const istKleid = (teil) => teil?.kategorie === 'kleider';

// Teile, deren Ebenen gerade berechnet werden: danach einmal neu zeichnen
let neuGeplant = false;
const wartend = new Set();
function spaeterNeu(teil) {
  if (wartend.has(teil)) return;
  wartend.add(teil);
  ebenenFuer(teil).finally(() => {
    wartend.delete(teil);
    if (neuGeplant) return;
    neuGeplant = true;
    setTimeout(() => { neuGeplant = false; app.neuZeichnen?.(); }, 30);
  });
}

// Regel H2 (19.12.): Die Hände der Hose liegen über aller Kleidung (sonst verschwinden sie hinter der Hose).
// Ein Oberteil mit Ärmeln muss aber über ihnen liegen: Wo das Oberteil Stoff hat, wird die Hand-Ebene
// ausgeschnitten. Einmal je Paar Hose + Oberteil berechnet, bis dahin bleibt die Hand-Ebene unter dem Oberteil.
const handCache = new Map();
const bildLaden = (url) => new Promise((ok, f) => { const i = new Image(); i.onload = () => ok(i); i.onerror = f; i.src = url; });
function haendeUnterOberteil(hd, oben) {
  const k = hd.url.length + ':' + hd.url.slice(-40) + '|' + oben.url.length + ':' + oben.url.slice(-40);
  if (handCache.has(k)) return handCache.get(k);
  handCache.set(k, null);
  (async () => {
    const [h, o] = await Promise.all([bildLaden(hd.url), bildLaden(oben.url)]);
    const c = document.createElement('canvas'); c.width = AW; c.height = AH;
    const g = c.getContext('2d');
    const px = (e) => [e.x / 100 * AW, e.y / 100 * AH, e.b / 100 * AW, e.h / 100 * AH];
    g.drawImage(h, ...px(hd));
    g.globalCompositeOperation = 'destination-out';
    g.drawImage(o, ...px(oben));
    handCache.set(k, { url: c.toDataURL('image/png'), x: 0, y: 0, b: 100, h: 100 });
    app.neuZeichnen?.();
  })().catch((f) => console.warn('Hände bleiben', f));
  return null;
}

// Mit eigenem Foto: Foto + fertige Ebenen übereinander (siehe avatar.js)
function avatarFigurHTML(auswahl, { interaktiv, animation, leereReihen }) {
  const av = avatarDaten();
  const kleid = istKleid(teilMitId(auswahl.oben));
  // Oberteil in die Hose gesteckt: liegt unter der Hose und wird an deren Bund abgeschnitten
  const gesteckt = !kleid && auswahl.stecken ? hoseAnzeige(teilMitId(auswahl.hose)) : null;
  // Regel „drüber“: Ein Oberteil über der Hose verdeckt sie bis zu seinem Saum ganz. Seitlich darf oberhalb des
  // Saums keine Hose herausschauen (unrealistisch). Hose und ihre Füllung beginnen deshalb erst am Saum.
  const obenE = !kleid && !auswahl.stecken && auswahl.hose ? ebeneVon(teilMitId(auswahl.oben)) : null;
  const ueberSaum = (ebene) => {
    if (!obenE || !ebene) return '';
    const weg = (((obenE.saum ?? obenE.y + obenE.h) - 0.6) - ebene.y) / ebene.h * 100;
    return weg > 0 ? `clip-path:inset(${Math.min(100, weg)}% 0 0 0);` : '';
  };
  let bilder = '';
  const zonen = REIHEN.map((reihe) => {
    if (reihe.id === 'hose' && kleid) return '';
    const zone = AVATAR_ZONEN[reihe.id];
    const flaeche = `top:${zone.oben}%;left:${zone.links}%;width:${zone.breite}%;height:${zone.hoehe}%;`;
    const teil = teilMitId(auswahl[reihe.id]);
    if (!teil) {
      if (interaktiv && leereReihen.includes(reihe.id)) {
        return `<button type="button" class="zone zone-leer" style="${flaeche}z-index:20" data-aktion="leere-zone" data-reihe="${reihe.id}">+ ${reihe.kurz}</button>`;
      }
      return '';
    }
    const anim = animation[reihe.id] ? ` rein-${animation[reihe.id]}` : '';
    // Hosen: auf die Soll-Bundhöhe gesetzt (Regel S7)
    const e = reihe.id === 'hose' ? hoseAnzeige(teil) : ebeneVon(teil);
    if (e) {
      let z = reihe.ebene + 1, schnitt = '';
      if (reihe.id === 'oben' && gesteckt) {
        z = 2;
        const weg = Math.max(0, ((e.y + e.h) - (gesteckt.y + 1.5)) / e.h * 100);
        schnitt = `clip-path:inset(0 0 ${weg}% 0);`;
      }
      if (reihe.id === 'hose') schnitt = ueberSaum(e);
      bilder += `<img class="av-ebene${anim}" src="${e.url}" alt="" draggable="false" style="left:${e.x}%;top:${e.y}%;width:${e.b}%;height:${e.h}%;z-index:${z};${schnitt}">`;
      // Hautfüllung: deckt die Platzhalter-Kleidung der Figur ab, liegt unter aller Kleidung (die der Hose über der des Oberteils)
      const f = e.fuellung;
      if (f) bilder += `<img class="av-ebene${anim}" src="${f.url}" alt="" draggable="false" style="left:${f.x}%;top:${f.y}%;width:${f.b}%;height:${f.h}%;z-index:${reihe.id === 'hose' ? 1 : 0};${reihe.id === 'hose' ? ueberSaum(f) : ''}">`;
      // Regel S8: Bauchhaut zwischen Oberteil-Saum und tiefer gesetztem Bund (über der Füllung, unter Hose und Oberteil)
      const obenFuerBauch = reihe.id === 'hose' && !kleid ? ebeneVon(teilMitId(auswahl.oben)) : null;
      const bauch = obenFuerBauch && e.tief && !gesteckt ? bauchEbene(obenFuerBauch, e) : null;   // haut.js
      if (bauch) bilder += `<img class="av-ebene${anim}" src="${bauch.url}" alt="" draggable="false" style="left:0;top:0;width:100%;height:100%;z-index:1">`;
      // Hände, die über dem Teil liegen: über aller Kleidung, ohne Farbangleich
      let hd = e.haende;
      const obenTeilE = !kleid && reihe.id === 'hose' ? ebeneVon(teilMitId(auswahl.oben)) : null;
      if (hd && obenTeilE) hd = haendeUnterOberteil(hd, obenTeilE) || { ...hd, unter: true };
      if (hd) bilder += `<img class="av-ebene${anim}" src="${hd.url}" alt="" draggable="false" style="left:${hd.x}%;top:${hd.y}%;width:${hd.b}%;height:${hd.h}%;z-index:${hd.unter ? 3 : 9}">`;
    } else if (reihe.id === 'schuhe') {
      // Regel F1 (schuhe.js): jeder Schuh einzeln auf seinen Fuß, Schaft am Bein. Ebene 2: über Haut und Füßen,
      // unter der Hose (z 3), damit lange Hosen über den Schuh fallen.
      const sc = schuheAnzeige(teil);
      // Unter einer langen Hose steckt der Schaft in der Hose: nur was unter dem Saum liegt, ist zu sehen
      // (sonst sieht man ihn im Spalt zwischen den Hosenbeinen)
      const hoseE = !kleid ? hoseAnzeige(teilMitId(auswahl.hose)) : null;
      const saumHose = hoseE ? hoseE.y + hoseE.h - 2.5 : 0;
      const schnittS = saumHose > 0 ? `clip-path:inset(${saumHose}% 0 0 0);` : '';
      if (sc) bilder += `<img class="av-ebene${anim}" src="${sc.url}" alt="" draggable="false" style="left:0;top:0;width:100%;height:100%;z-index:2;${schnittS}">`;
    } else if (interaktiv && avatarKannAnziehen(teil.kategorie)) {
      // noch nicht an dir angezogen: kleines Vorschaubild mit Hinweis
      const laeuft = avatarStatus(teil.id);
      bilder += `<div class="av-fehlt${anim}" style="${flaeche}z-index:6"><img src="${teil.bild}" alt="" draggable="false"><span>${laeuft ? 'wird angezogen …' : 'noch nicht angezogen'}</span></div>`;
    }
    if (!interaktiv) return '';
    return `<button type="button" class="zone tippflaeche" style="${flaeche}z-index:${20 - reihe.ebene}" data-aktion="auswahl" data-reihe="${reihe.id}" aria-label="${reihe.titel} auswählen"></button>`;
  }).join('');
  return `
    <div class="figur avatar-figur" style="aspect-ratio:${AW} / ${AH}">
      <img class="puppe" src="${av.url}" alt="Dein Foto" draggable="false">
      ${bilder}
      ${zonen}
    </div>`;
}

export function figurHTML(auswahl, { interaktiv = false, animation = {}, leereReihen = [] } = {}) {
  if (avatarAktiv()) return avatarFigurHTML(auswahl, { interaktiv, animation, leereReihen });
  const kleid = istKleid(teilMitId(auswahl.oben));
  let bilder = '';
  const zusammen = zusammenspiel(auswahl, kleid);

  const zonen = REIHEN.map((reihe) => {
    if (reihe.id === 'hose' && kleid) return '';
    const zone = reihe.id === 'oben' && kleid ? KLEID_ZONE : reihe.zone;
    const flaeche = `top:${zone.oben}%;left:${zone.links}%;width:${zone.breite}%;height:${zone.hoehe}%;`;
    const teil = teilMitId(auswahl[reihe.id]);

    if (!teil) {
      if (interaktiv && leereReihen.includes(reihe.id)) {
        return `<button type="button" class="zone zone-leer" style="${flaeche}z-index:20" data-aktion="leere-zone" data-reihe="${reihe.id}">+ ${reihe.kurz}</button>`;
      }
      return '';
    }

    const anim = animation[reihe.id] ? ` rein-${animation[reihe.id]}` : '';
    const ebenen = kannAnziehen(teil.kategorie) ? ebenenSofort(teil) : [];
    if (ebenen === null) spaeterNeu(teil);              // wird noch angezogen
    if (ebenen?.length) {
      // lange Hose drüber: vom Stiefelschaft nur den Fuß zeigen (der Rest steckt in der Hose)
      const schnitt = reihe.id === 'schuhe' && !kleid && teilMitId(auswahl.hose) ? 'clip-path:inset(89% 0 0 0);' : '';
      bilder += ebenen.map((e) => {
        const z = zusammen.z[e.url] ?? e.z, clip = zusammen.clip[e.url] || schnitt;
        return `<img class="ebene${anim}" src="${e.url}" alt="" draggable="false" style="z-index:${z};${clip}">`;
      }).join('');
    } else if (ebenen) {
      // kann nicht angezogen werden: flach in den Bereich legen
      bilder += `<div class="zone${anim}" style="${flaeche}z-index:${reihe.ebene + 3}"><img src="${teil.bild}" alt="" draggable="false" style="object-position:center ${zone.ausrichtung}"></div>`;
    }
    if (!interaktiv) return '';
    // unsichtbare Tippfläche über der Reihe
    return `<button type="button" class="zone tippflaeche" style="${flaeche}z-index:${20 - reihe.ebene}" data-aktion="auswahl" data-reihe="${reihe.id}" aria-label="${reihe.titel} auswählen"></button>`;
  }).join('');

  return `
    <div class="figur" style="aspect-ratio:${PUPPE.seitenverhaeltnis}">
      <img class="puppe" src="${PUPPE.bild}" alt="Schaufensterpuppe" draggable="false">
      <img class="puppe" src="${PUPPE.kopf}" alt="" draggable="false" style="z-index:4">
      <img class="puppe" src="${PUPPE.arme}" alt="" draggable="false" style="z-index:5">
      ${bilder}
      ${zonen}
    </div>`;
}

// Oberteil + Hose sollen zusammenpassen, ohne unechte Überlappung:
//  drüber (Standard): Von der Hose ist oberhalb des Oberteil-Saums nichts zu sehen.
//  reingesteckt:      Das Oberteil endet unter dem Hosenbund, die Hose liegt darüber.
function zusammenspiel(auswahl, kleid) {
  const leer = { z: {}, clip: {} };
  const oben = teilMitId(auswahl.oben), hose = teilMitId(auswahl.hose);
  if (kleid || !oben || !hose || !kannAnziehen(oben.kategorie) || !kannAnziehen(hose.kategorie)) return leer;
  const eo = ebenenSofort(oben), eh = ebenenSofort(hose);
  const rumpf = eo?.find((e) => e.saum), unten = eh?.find((e) => e.bund != null);
  if (!rumpf?.saum || unten?.bund == null) return leer;
  const B = 200, H = 500, pz = (v, g) => `${((v / g) * 100).toFixed(2)}%`;

  if (auswahl.stecken && oben.kategorie === 'oberteile') {
    // Oberteil nur bis knapp unter den Bund zeigen; die Hose kommt darüber
    // Oberteil endet genau am Bund: so überlappen sich die beiden nirgends
    // Liegt die Hose darüber, darf das Oberteil ein Stück unter den Bund reichen (kein Spalt)
    const drunter = rumpf.name === 'rumpf';
    // Nur im Bereich des Hosenbunds abschneiden: Ärmel und Bündchen neben der Hüfte bleiben
    // nur Spalten, in denen der Bund wirklich oben liegt (Taille), nicht die Hüftrundung darunter
    const linie = (unten.bundLinie || []).map((v) => (v !== null && v < unten.bund + 8 ? v : null));
    const erste = linie.findIndex((v) => v !== null), letzte = linie.length - 1 - [...linie].reverse().findIndex((v) => v !== null);
    if (erste < 0) return leer;
    const b = auffuellen(linie, unten.bund);
    const punkte = [];
    for (let i = letzte; i >= erste; i--) punkte.push(`${pz(i * 2, B)} ${pz(b[i] + (drunter ? 4 : 0.5), H)}`);
    const z = drunter ? { [rumpf.url]: 2, [unten.url]: 3 } : {};
    // Eigener Rumpf (Ärmel sind eine eigene Ebene): unter dem Bund komplett weg, über die ganze Breite.
    // Fertige Bilder mit Ärmeln: nur im Bereich des Bunds, damit Ärmel neben der Hüfte bleiben.
    const poly = drunter
      ? `0 0,100% 0,100% ${pz(b[letzte] + 4, H)},${punkte.join(',')},0 ${pz(b[erste] + 4, H)}`
      : `0 0,100% 0,100% 100%,${pz(letzte * 2, B)} 100%,${punkte.join(',')},${pz(erste * 2, B)} 100%,0 100%`;
    return { z, clip: { [rumpf.url]: `clip-path:polygon(${poly});` } };
  }
  // Saumlinie: wo das Oberteil keine Spalte hat (neben dem Körper), gilt der äußerste Saumwert
  // Unter dem Saum: Die Hose darf nicht schlagartig breiter sein als das Oberteil (das sähe eingeschnitten aus).
  // Ihre Kante wächst weich vom Saum-Eck zur eigenen Hüftbreite (wie Stoff, der über die Hüfte fällt).
  const roh = rumpf.saum;
  const erste = roh.findIndex((v) => v !== null), letzte = roh.length - 1 - [...roh].reverse().findIndex((v) => v !== null);
  if (erste < 0) return leer;
  const s = auffuellen(roh);
  const oL = erste * 2, oR = letzte * 2, yL = s[erste], yR = s[letzte];
  const UEBERGANG = 16;                                   // Puppen-Einheiten bis zur vollen Hüftbreite
  const kante = (y) => unten.kanten?.[Math.max(0, Math.min(250, Math.round(y / 2)))] || null;
  const weich = (t) => t * t * (3 - 2 * t);
  const links = [], rechts = [];
  for (let d = 0; d <= UEBERGANG; d += 2) {
    const t = weich(d / UEBERGANG);
    const kl = kante(yL + d), kr = kante(yR + d);
    // nach außen höchstens bis zur Hosenkante, nie über sie hinaus
    links.push([kl ? Math.min(oL, kl[0]) + Math.max(0, oL - kl[0]) * (1 - t) : oL, yL + d]);
    rechts.push([kr ? Math.max(oR, kr[1]) - (Math.max(0, kr[1] - oR)) * (1 - t) : oR, yR + d]);
  }
  const P = (x, y) => `${pz(x, B)} ${pz(y, H)}`;
  const saumPunkte = [];
  for (let i = erste; i <= letzte; i++) saumPunkte.push(P(i * 2, s[i] - 1.5));
  const poly = [
    ...saumPunkte,
    ...rechts.map(([x, y]) => P(x + 0.5, y)), P(B, yR + UEBERGANG), `100% 100%`, `0 100%`, P(0, yL + UEBERGANG),
    ...links.reverse().map(([x, y]) => P(x - 0.5, y)),
  ];
  return { z: {}, clip: { [unten.url]: `clip-path:polygon(${poly.join(',')});` } };
}

// Lücken in einer Spalten-Linie füllen: außen mit dem äußersten Wert, innen mit dem Nachbarn
function auffuellen(linie, ersatz = 0) {
  const s = linie.slice();
  const erste = s.findIndex((v) => v !== null), letzte = s.length - 1 - [...s].reverse().findIndex((v) => v !== null);
  if (erste < 0) return s.map(() => ersatz);
  for (let i = 0; i < s.length; i++) s[i] = i < erste ? s[erste] : i > letzte ? s[letzte] : (s[i] ?? s[i - 1]);
  return s;
}
