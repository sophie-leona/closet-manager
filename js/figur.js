// Zeichnet die Puppe mit der gewählten Kleidung „angezogen" (Ebenen aus anziehen.js).
// Wird im Outfit-Tab (groß, antippbar) und bei den gespeicherten Outfits (klein) benutzt.
import { REIHEN, KLEID_ZONE, PUPPE } from './einstellungen.js';
import { teilMitId, app } from './zustand.js';
import { kannAnziehen, ebenenFuer, ebenenSofort } from './anziehen.js';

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

export function figurHTML(auswahl, { interaktiv = false, animation = {}, leereReihen = [] } = {}) {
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
    const poly = `0 0,100% 0,100% 100%,${pz(letzte * 2, B)} 100%,${punkte.join(',')},${pz(erste * 2, B)} 100%,0 100%`;
    return { z, clip: { [rumpf.url]: `clip-path:polygon(${poly});` } };
  }
  // Saumlinie: wo das Oberteil keine Spalte hat (neben dem Körper), gilt der äußerste Saumwert
  if (!rumpf.saum.some((v) => v !== null)) return leer;
  const s = auffuellen(rumpf.saum);
  const punkte = s.map((y, i) => `${pz(i * 2, B)} ${pz(y - 1.5, H)}`);
  return { z: {}, clip: { [unten.url]: `clip-path:polygon(${punkte.join(',')},100% 100%,0 100%);` } };
}

// Lücken in einer Spalten-Linie füllen: außen mit dem äußersten Wert, innen mit dem Nachbarn
function auffuellen(linie, ersatz = 0) {
  const s = linie.slice();
  const erste = s.findIndex((v) => v !== null), letzte = s.length - 1 - [...s].reverse().findIndex((v) => v !== null);
  if (erste < 0) return s.map(() => ersatz);
  for (let i = 0; i < s.length; i++) s[i] = i < erste ? s[erste] : i > letzte ? s[letzte] : (s[i] ?? s[i - 1]);
  return s;
}
