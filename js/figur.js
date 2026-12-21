// Zeichnet die Puppe mit der gewählten Kleidung „angezogen" (Ebenen aus anziehen.js).
// Wird im Outfit-Tab (groß, antippbar) und bei den gespeicherten Outfits (klein) benutzt.
import { REIHEN, KLEID_ZONE, PUPPE, AVATAR_ZONEN } from './einstellungen.js';
import { teilMitId, app } from './zustand.js';
import { kannAnziehen, ebenenFuer, ebenenSofort } from './anziehen.js';
import { schuheAnzeige } from './schuhe.js';
import { bauchEbene } from './haut.js';
import { avatarAktiv, avatarDaten, ebeneVon, hoseAnzeige, avatarKannAnziehen, avatarStatus, anprobeFortschritt, armEbene, AW, AH } from './avatar.js';

const BAUCH_S8 = false;   // 21.12.: aus (Hautklotz), siehe Schnelllösung B1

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

// Regel F2 (21.12.): Unter einer langen Hose ist der Schuh ab dem echten Hosensaum zu sehen. Vorher galt die
// Unterkante der Hosen-Ebene (tiefster Punkt, meist hinten an der Ferse); vorn endet der Saum höher, dazwischen
// schauten die nackten Zehen der Figur heraus (Schuh wirkte wie eine Sandale). Gemessen wird die höchste Stelle des
// Saums an den Beinen (10. Perzentil der untersten Stoffzeile je Spalte), einmal je Hosen-Ebene.
const saumCache = new Map();
function hosenSaum(e) {
  const k = e.url.length + ':' + e.url.slice(-40) + '|' + e.y + '|' + e.h;
  if (saumCache.has(k)) return saumCache.get(k);
  saumCache.set(k, null);
  bildLaden(e.url).then((b) => {
    const W = b.naturalWidth, H = b.naturalHeight;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0);
    const d = g.getImageData(0, 0, W, H).data;
    const unten = [];
    for (let x = 0; x < W; x++) {
      let u = -1; for (let y = H - 1; y >= 0; y--) if (d[(y * W + x) * 4 + 3] > 128) { u = y; break; }
      if (u >= H * 0.85) unten.push(u);   // nur Spalten, in denen das Bein bis nach unten reicht
    }
    if (unten.length < 4) return;
    unten.sort((p, q) => p - q);
    saumCache.set(k, e.y + (unten[Math.floor(unten.length * 0.1)] / H) * e.h);
    app.neuZeichnen?.();
  }).catch((f) => console.warn('Hosensaum nicht gemessen', f));
  return null;
}

// Regel F3 (21.12.): Die Anprobe-KI malt unter langen Hosen oft nackte Zehen, und die stecken in der Hosen-Ebene.
// Mit Schuhen lagen sie über dem Schuh (wirkte wie eine Sandale). Darum werden mit Schuhen im untersten Streifen der
// Hosen-Ebene (4 % der Bühne) die Pixel durchsichtig, die wie die Haut der Figur aussehen und nicht wie der Stoff.
const zehenCache = new Map();
function hoseOhneZehen(e, av) {
  const k = e.url.length + ':' + e.url.slice(-40) + '|' + av.id;
  if (zehenCache.has(k)) return zehenCache.get(k);
  zehenCache.set(k, null);
  Promise.all([bildLaden(e.url), bildLaden(av.url)]).then(([b, foto]) => {
    const W = b.naturalWidth, H = b.naturalHeight;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0);
    const daten = g.getImageData(0, 0, W, H), d = daten.data;
    const haut = (r, gr, bl) => r > 80 && r - bl > 30 && r > gr + 6 && gr >= bl;
    const med = (a) => (a.sort((p, q) => p - q), a[a.length >> 1]);
    // Hautfarbe der Füße aus dem Foto
    const fc = document.createElement('canvas'); fc.width = AW; fc.height = AH;
    const fg = fc.getContext('2d', { willReadFrequently: true }); fg.drawImage(foto, 0, 0, AW, AH);
    const fd = fg.getImageData(Math.round(AW * 0.35), Math.round(AH * 0.9), Math.round(AW * 0.3), Math.round(AH * 0.07)).data;
    const hr = [], hg = [], hb = [];
    for (let i = 0; i < fd.length; i += 4) if (haut(fd[i], fd[i + 1], fd[i + 2])) { hr.push(fd[i]); hg.push(fd[i + 1]); hb.push(fd[i + 2]); }
    // Stofffarbe der Hose (ganze Ebene)
    const sr = [], sg = [], sb = [];
    for (let i = 0; i < d.length; i += 16) if (d[i + 3] > 200) { sr.push(d[i]); sg.push(d[i + 1]); sb.push(d[i + 2]); }
    if (hr.length < 30 || sr.length < 30) { zehenCache.set(k, e); return; }
    const H0 = [med(hr), med(hg), med(hb)], S0 = [med(sr), med(sg), med(sb)];
    const ab = (j, f) => Math.hypot(d[j] - f[0], d[j + 1] - f[1], d[j + 2] - f[2]);
    // Haut ist röter als der Stoff (Rot minus Grün), auch bei beigen Hosen: Stoffrot + Abstand als Grenze
    const rot = S0[0] - S0[1] + 15;
    const y0 = Math.max(0, Math.round(H - (4 / e.h) * H));
    // Zehen: hautfarben wie die Füße im Foto. Dazu ihre Schatten (warm, dunkler), aber nur, wenn sie an Zehen
    // grenzen. Jeans und dunkle Hosen sind nicht warm und bleiben.
    const weg = new Uint8Array(W * H);
    for (let y = y0; y < H; y++) for (let x = 0; x < W; x++) {
      const j = (y * W + x) * 4;
      if (d[j + 3] > 0 && haut(d[j], d[j + 1], d[j + 2]) && ab(j, H0) < 70 && d[j] - d[j + 1] >= rot) weg[y * W + x] = 1;
    }
    const warm = (j) => d[j + 3] > 0 && d[j] - d[j + 2] > 12 && d[j] >= d[j + 1] - 5 && d[j] - d[j + 1] >= rot - 5;
    for (let r = 0; r < 6; r++) {
      const neu = [];
      for (let y = y0; y < H; y++) for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (weg[i] || !warm(i * 4)) continue;
        if (weg[i - 1] || weg[i + 1] || (y > y0 && weg[i - W]) || (y < H - 1 && weg[i + W])) neu.push(i);
      }
      if (!neu.length) break;
      for (const i of neu) weg[i] = 1;
    }
    let n = 0;
    for (let i = 0; i < weg.length; i++) if (weg[i]) { d[i * 4 + 3] = 0; n++; }
    if (!n) { zehenCache.set(k, e); return; }
    g.putImageData(daten, 0, 0);
    zehenCache.set(k, { ...e, url: c.toDataURL('image/png') });
    app.neuZeichnen?.();
  }).catch((f) => { console.warn('Zehen bleiben', f); zehenCache.set(k, e); });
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
    // Regel O13: Wurde der Saum sauber geschnitten (Ecken), beginnt die Hose schon an der höchsten Schnittstelle
    const ab = Math.min(obenE.saum ?? obenE.y + obenE.h, obenE.saumOben ?? Infinity);
    const weg = ((ab - 0.6) - ebene.y) / ebene.h * 100;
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
        return `<button type="button" class="zone zone-leer" style="${flaeche}z-index:20" data-aktion="leere-zone" data-reihe="${reihe.id}"><span class="zone-knopf">+ ${reihe.kurz}</span></button>`;
      }
      return '';
    }
    const anim = animation[reihe.id] ? ` rein-${animation[reihe.id]}` : '';
    // Hosen: auf die Soll-Bundhöhe gesetzt (Regel S7)
    let e = reihe.id === 'hose' ? hoseAnzeige(teil) : ebeneVon(teil);
    // Regel F3: mit Schuhen keine gemalten Zehen in der Hose
    if (e && reihe.id === 'hose' && !kleid && teilMitId(auswahl.schuhe) && e.y + e.h > 85) e = hoseOhneZehen(e, av) || e;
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
      // Schnelllösung B1 (21.12., Präsentation): Endet ein kurzes Oberteil über dem Bauch der Figur (Saum über dem Ende
      // ihres schwarzen Tops), schien dazwischen das schwarze Top durch. Der echte Bauch wird darum ein zweites Mal,
      // in den Streifen zwischen Saum und Bauchanfang gezogen.
      const obenB = reihe.id === 'hose' && !kleid && f && av.topSaum != null ? ebeneVon(teilMitId(auswahl.oben)) : null;
      if (obenB) {
        const saumO = obenB.saum ?? obenB.y + obenB.h, start = av.topSaum + 0.1;
        if (saumO < start + 0.3) {
          // saubere Bauchhaut knapp unter dem Bauchanfang senkrecht in die Lücke gezogen; liegt über der Naht (dort ist
          // die oberste Zeile der Haut-Ebene dunkel), Hose und Oberteil liegen darüber
          const zielO = saumO - 1, zielU = start + 0.45, quelleO = start + 0.35, quelleU = start + 0.75;
          const s = (zielU - zielO) / (quelleU - quelleO), kH = f.h * s, kY = zielO - (quelleO - f.y) * s;
          const von = (zielO - kY) / kH * 100, bis = (kY + kH - zielU) / kH * 100;
          bilder += `<img class="av-ebene${anim}" src="${f.url}" alt="" draggable="false" style="left:${f.x}%;top:${kY}%;width:${f.b}%;height:${kH}%;z-index:1;clip-path:inset(${Math.max(0, von)}% 0 ${Math.max(0, bis)}% 0)">`;
        }
      }
      // Regel S8: Bauchhaut zwischen Oberteil-Saum und tiefer gesetztem Bund (über der Füllung, unter Hose und Oberteil)
      const obenFuerBauch = reihe.id === 'hose' && !kleid ? ebeneVon(teilMitId(auswahl.oben)) : null;
      // Schnelllösung B1: der selbst gebaute Bauch (S8) wirkte wie ein Hautklotz; der echte Bauch der Haut-Ebene reicht
      const bauch = BAUCH_S8 && obenFuerBauch && e.tief && !gesteckt ? bauchEbene(obenFuerBauch, e) : null;   // haut.js
      if (bauch) bilder += `<img class="av-ebene${anim}" src="${bauch.url}" alt="" draggable="false" style="left:0;top:0;width:100%;height:100%;z-index:1">`;
      // Hände, die über dem Teil liegen: über aller Kleidung, ohne Farbangleich
      let hd = e.haende;
      const obenTeilE = !kleid && reihe.id === 'hose' ? ebeneVon(teilMitId(auswahl.oben)) : null;
      if (hd && obenTeilE) hd = haendeUnterOberteil(hd, obenTeilE) || { ...hd, unter: true };
      // Regel S12.1 (20.12.): In der Taillenzone liegen die echten Arme aus dem Foto vorne (Umriss von Arm und Taille
      // nur aus einer Quelle). Nur mit dem eigenen Top der Figur, nicht unter einem Oberteil aus dem Schrank (sonst
      // lägen nackte Arme über Ärmeln). Darunter übernehmen die Hände der Anprobe, mit weichem Übergang.
      const arm = reihe.id === 'hose' && !obenTeilE && e.tief && av.shortsOben != null ? armEbene() : null;
      let handSchnitt = '';
      if (arm) {
        const oben = av.shortsOben - 4, unten = e.y + 5;
        bilder += `<img class="av-ebene${anim}" src="${arm.url}" alt="" draggable="false" style="left:0;top:0;width:100%;height:100%;z-index:10;-webkit-mask-image:linear-gradient(to bottom,transparent ${oben - 1}%,#000 ${oben}%,#000 ${unten - 1.5}%,transparent ${unten}%);mask-image:linear-gradient(to bottom,transparent ${oben - 1}%,#000 ${oben}%,#000 ${unten - 1.5}%,transparent ${unten}%)">`;
        if (hd) handSchnitt = `clip-path:inset(${Math.max(0, ((unten - 1.5) - hd.y) / hd.h * 100)}% 0 0 0);`;
      }
      if (hd) bilder += `<img class="av-ebene${anim}" src="${hd.url}" alt="" draggable="false" style="left:${hd.x}%;top:${hd.y}%;width:${hd.b}%;height:${hd.h}%;z-index:${hd.unter ? 3 : 9};${handSchnitt}">`;
    } else if (reihe.id === 'schuhe') {
      // Regel F1 (schuhe.js): jeder Schuh einzeln auf seinen Fuß, Schaft am Bein. Ebene 2: über Haut und Füßen,
      // unter der Hose (z 3), damit lange Hosen über den Schuh fallen.
      const sc = schuheAnzeige(teil);
      // Unter einer langen Hose steckt der Schaft in der Hose: nur was unter dem Saum liegt, ist zu sehen
      // (sonst sieht man ihn im Spalt zwischen den Hosenbeinen)
      const hoseE = !kleid ? hoseAnzeige(teilMitId(auswahl.hose)) : null;
      const saumHose = hoseE ? Math.min(hoseE.y + hoseE.h - 2.5, (hosenSaum(hoseE) ?? Infinity) - 0.5) : 0;
      const schnittS = saumHose > 0 ? `clip-path:inset(${saumHose}% 0 0 0);` : '';
      if (sc) bilder += `<img class="av-ebene${anim}" src="${sc.url}" alt="" draggable="false" style="left:0;top:0;width:100%;height:100%;z-index:2;${schnittS}">`;
    } else if (interaktiv && avatarKannAnziehen(teil.kategorie)) {
      // noch nicht an dir angezogen: kleines Vorschaubild mit Hinweis
      const laeuft = avatarStatus(teil.id);
      // Während der Anprobe: Balken mit Prozent und Restzeit (avatar.js frischt ihn auf, ohne neu zu zeichnen)
      const f = laeuft ? anprobeFortschritt(teil.id) : null;
      const unterschrift = f
        ? `<div class="av-laden" data-teil="${teil.id}"><span class="av-laden-titel">wird angezogen</span><div class="av-balken"><i style="width:${f.prozent}%"></i></div><span class="av-laden-text">${f.text}</span></div>`
        : `<span>noch nicht angezogen</span>`;
      bilder += `<div class="av-fehlt${anim}" style="${flaeche}z-index:6"><img src="${teil.bild}" alt="" draggable="false">${unterschrift}</div>`;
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
        return `<button type="button" class="zone zone-leer" style="${flaeche}z-index:20" data-aktion="leere-zone" data-reihe="${reihe.id}"><span class="zone-knopf">+ ${reihe.kurz}</span></button>`;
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
