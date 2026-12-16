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
      bilder += ebenen.map((e) => `<img class="ebene${anim}" src="${e.url}" alt="" draggable="false" style="z-index:${e.z};${schnitt}">`).join('');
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
