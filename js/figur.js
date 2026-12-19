// Zeichnet die Puppe mit der gewählten Kleidung „angezogen" (Ebenen aus anziehen.js).
// Wird im Outfit-Tab (groß, antippbar) und bei den gespeicherten Outfits (klein) benutzt.
import { REIHEN, KLEID_ZONE, PUPPE, AVATAR_ZONEN } from './einstellungen.js';
import { teilMitId, app } from './zustand.js';
import { kannAnziehen, ebenenFuer, ebenenSofort } from './anziehen.js';
import { schuheAnzeige } from './schuhe.js';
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

// Regel S8 v2 (19.12.): Bauch zwischen Oberteil-Saum und tiefer gesetztem Bund.
// Die echte Haut dafür hat die KI bei der Anprobe des OBERTEILS gemalt (in dessen Hautfüllung): unter dem Saum
// Bauch mit Nabel, darunter die Taille der Platzhalter-Shorts. Dieser Hautstreifen wird senkrecht bis zum neuen Bund
// gestreckt. (v1 mit künstlicher Haut aus den Oberschenkeln sah unecht aus: Streifen in der Mitte, falscher Ton.)
const bauchCache = new Map();
function bauchAusOberteil(oben, bund) {
  const f = oben.fuellung;
  if (!f) return null;
  const saum = oben.saum ?? oben.y + oben.h;
  const k = f.url.length + ':' + f.url.slice(-40) + '|' + saum.toFixed(2) + '|' + bund.toFixed(2);
  if (bauchCache.has(k)) return bauchCache.get(k);
  bauchCache.set(k, null);
  (async () => {
    const i = await bildLaden(f.url);
    const c = document.createElement('canvas'); c.width = AW; c.height = AH;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(i, f.x / 100 * AW, f.y / 100 * AH, f.b / 100 * AW, f.h / 100 * AH);
    const zeile = (p) => Math.max(0, Math.min(AH - 1, Math.round(p / 100 * AH)));
    const img = g.getImageData(0, 0, AW, AH), d = img.data;
    const haut = (j) => d[j + 3] > 200 && d[j] >= 70 && d[j] <= 250 && d[j] > d[j + 1] && d[j + 1] > d[j + 2] && d[j] - d[j + 2] >= 20;
    // Suchfenster: vom Saum bis knapp unter die Taille der Platzhalter-Shorts (darunter malt die KI nie Haut)
    const yA = zeile(saum - 1.5), yB = zeile(Math.min(bund, (avatarDaten().shortsOben ?? bund) + 0.8));
    const ziel = zeile(bund + 1.5);
    const x0 = Math.max(0, Math.floor(f.x / 100 * AW)), x1 = Math.min(AW - 1, Math.ceil((f.x + f.b) / 100 * AW));
    // je Spalte: tiefste echte Hautzeile (2 Zeilen Abstand zum Schatten des Bunds) und ihr Farbton
    const tief = new Array(AW).fill(null), ton = new Array(AW).fill(null);
    for (let x = x0; x <= x1; x++) {
      let y = -1;
      for (let yy = yB; yy >= yA; yy--) if (haut((yy * AW + x) * 4)) { y = yy; break; }
      if (y < 0) continue;
      // Ton: die kräftigste Hautzeile der Spalte (nicht der graue Übergang am Saum oder der Schatten am Bund)
      let best = -1, bj = -1;
      for (let yy = yA; yy <= y; yy++) { const j = (yy * AW + x) * 4; if (haut(j) && d[j] - d[j + 2] > best) { best = d[j] - d[j + 2]; bj = j; } }
      tief[x] = Math.max(yA, y - 2); ton[x] = [d[bj], d[bj + 1], d[bj + 2]];
    }
    const da = []; for (let x = x0; x <= x1; x++) if (ton[x]) da.push(x);
    if (da.length < 10) return;
    let l = da[0], r = da[da.length - 1];
    // Lücken überbrücken und quer glätten (sonst Streifen)
    for (let x = l; x <= r; x++) if (!ton[x]) {
      let a = x - 1; while (!ton[a]) a--;
      let z = x + 1; while (!ton[z]) z++;
      const t = (x - a) / (z - a);
      ton[x] = ton[a].map((v, k) => v + (ton[z][k] - v) * t); tief[x] = Math.round(tief[a] + (tief[z] - tief[a]) * t);
    }
    const glatt = (arr, w) => arr.map((_, x) => { if (x < l || x > r) return null; let s = null, n = 0; for (let k = Math.max(l, x - w); k <= Math.min(r, x + w); k++) { const v = arr[k]; s = s ? (Array.isArray(v) ? s.map((q, j) => q + v[j]) : s + v) : v; n++; } return Array.isArray(s) ? s.map((q) => q / n) : s / n; });
    let tonG = glatt(ton, 8), tiefG = glatt(tief, 8);
    // auf die ganze Körperbreite ausdehnen (Breite der Füllung an der Taille), Seiten etwas dunkler
    const zb = zeile(Math.min(bund, (avatarDaten().shortsOben ?? bund) + 1.5));
    let tl = -1, tr = -1;
    for (let x = x0; x <= x1; x++) if (d[(zb * AW + x) * 4 + 3] > 128) { if (tl < 0) tl = x; tr = x; }
    if (tl >= 0 && tl < l) { for (let x = tl; x < l; x++) { const t = 0.86 + 0.14 * (x - tl) / (l - tl); tonG[x] = tonG[l].map((v) => v * t); tiefG[x] = tiefG[l]; } l = tl; }
    if (tr > r) { for (let x = r + 1; x <= tr; x++) { const t = 0.86 + 0.14 * (tr - x) / (tr - r); tonG[x] = tonG[r].map((v) => v * t); tiefG[x] = tiefG[r]; } r = tr; }
    // Der Hautstreifen unter einem Saum liegt im Schatten (zu dunkel, grau). Helligkeit und Farbe deshalb von den
    // beleuchteten Oberschenkeln der Figur (Zeile 55 %), quer gewölbt: Mitte hell, Seiten dunkler wie ein Körper.
    const foto = await bildLaden(avatarDaten().url);
    const fc = document.createElement('canvas'); fc.width = AW; fc.height = 1; const fg = fc.getContext('2d', { willReadFrequently: true });
    fg.drawImage(foto, 0, zeile(55), AW, 1, 0, 0, AW, 1);
    const fd = fg.getImageData(0, 0, AW, 1).data, proben = [];
    for (let x = 0; x < AW; x++) { const j = x * 4; if (fd[j] > fd[j + 1] && fd[j + 1] > fd[j + 2] && fd[j] - fd[j + 2] >= 25 && fd[j] < 245) proben.push([fd[j], fd[j + 1], fd[j + 2]]); }
    proben.sort((a, z) => (z[0] + z[1] + z[2]) - (a[0] + a[1] + a[2]));
    const hell = proben.slice(0, Math.max(1, Math.round(proben.length * 0.4)));
    const licht = hell.length ? [0, 1, 2].map((k) => hell.reduce((q, v) => q + v[k], 0) / hell.length) : null;
    if (licht) {
      const m = (l + r) / 2, hb = (r - l) / 2;
      // Übergang: oben echter Ton der Spalte, nach 40 % der Strecke ganz der Oberschenkel-Ton mit Wölbung
      for (let x = l; x <= r; x++) {
        const w = 0.78 + 0.22 * Math.cos(Math.min(1, Math.abs(x - m) / hb) * Math.PI / 2);
        tonG[x] = { oben: tonG[x], unten: licht.map((v) => v * w) };
      }
    }
    // unterhalb der echten Haut je Spalte mit ihrem eigenen Ton weiter, zum Bund hin leicht dunkler, feines Korn
    for (let x = l; x <= r; x++) {
      const y0 = Math.round(tiefG[x]), tn = tonG[x], o = tn.oben ?? tn, u = tn.unten ?? tn;
      for (let y = y0 + 1; y <= ziel; y++) {
        const j = (y * AW + x) * 4;
        const t = (y - y0) / Math.max(1, ziel - y0), mix = Math.min(1, t / 0.4), k = 1 - 0.08 * t, rausch = (Math.random() - 0.5) * 3;
        for (let c2 = 0; c2 < 3; c2++) d[j + c2] = (o[c2] + (u[c2] - o[c2]) * mix) * k + rausch;
        d[j + 3] = 255;
      }
    }
    // außerhalb der Hautspalten nichts zeigen (dort läge die von der KI gemalte Shorts)
    for (let y = yA; y <= ziel; y++) for (let x = 0; x < AW; x++) if (x < l || x > r) d[(y * AW + x) * 4 + 3] = 0;
    // an den Seiten weich auslaufen
    for (let y = yA; y <= ziel; y++) for (let x = l; x <= r; x++) {
      const rand = Math.min(x - l, r - x); if (rand < 6) d[(y * AW + x) * 4 + 3] *= rand / 6;
    }
    g.putImageData(img, 0, 0);
    bauchCache.set(k, { url: c.toDataURL('image/png'), von: saum - 1.5, bis: bund + 1.5 });
    app.neuZeichnen?.();
  })().catch((x) => console.warn('Bauch fehlt', x));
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
      const bauch = obenFuerBauch && e.tief && !gesteckt ? bauchAusOberteil(obenFuerBauch, e.y) : null;
      if (bauch) bilder += `<img class="av-ebene${anim}" src="${bauch.url}" alt="" draggable="false" style="left:0;top:0;width:100%;height:100%;z-index:1;clip-path:inset(${bauch.von}% 0 ${100 - bauch.bis}% 0)">`;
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
