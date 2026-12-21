// Ablage: Der Schrank liegt fest auf dem Mac (Ordner „Closet Manager/schrank/“), nicht nur im Browser.
//
// - Läuft die App über den Mac (localhost:8080 oder die Mac-Adresse im WLAN), wird jede Änderung sofort
//   dorthin geschickt, und beim Öffnen holt sich jeder Browser den aktuellen Stand. So sind Mac, Handy und
//   jeder neue Chat auf demselben Stand, und ein geleerter Browser verliert nichts mehr.
// - Online (GitHub Pages) kann die App den Mac nicht erreichen. Sie liest dann den zuletzt hochgeladenen
//   Schrank aus schrank-online/ (nur lesen). Was man dort neu einscannt, bleibt auf dem Gerät.
//
// Jeder Eintrag trägt einen Zeitstempel (_geaendert). Beim Abgleich gewinnt immer der neuere Stand.
import * as speicher from './speicher.js';

const FAECHER = ['meta', 'teile', 'outfits'];  // meta zuerst: die Figur muss vor den Teilen da sein
const WEG_MERKEN = 'closet-ablage-weg';           // im Browser gelöschte Einträge (auch offline gelöscht)

let quelleVersprechen;
// Woher der Schrank kommt: { basis, schreiben } oder null (dann nur der Browser-Speicher)
export function quelle() {
  if (!quelleVersprechen) {
    quelleVersprechen = (async () => {
      if (location.hostname.endsWith('github.io')) return { basis: 'schrank-online/', schreiben: false, name: 'online' };
      try {
        const a = await fetch('ablage/index.json', { cache: 'no-store' });
        if (a.ok) return { basis: 'ablage/', schreiben: true, name: 'mac' };
      } catch {}
      return null;
    })();
  }
  return quelleVersprechen;
}

const adresse = (q, fach, id) => `${q.basis}${fach}/${encodeURIComponent(id)}.json`;

// ---------- Bilder als Blob in Text umwandeln und zurück (JSON kann keine Blobs) ----------
const blobZuText = (blob) => new Promise((ok, nein) => {
  const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = nein; r.readAsDataURL(blob);
});
async function zuJson(wert) {
  if (wert instanceof Blob) return { __blob: await blobZuText(wert) };
  if (Array.isArray(wert)) return Promise.all(wert.map(zuJson));
  if (wert && typeof wert === 'object') {
    const aus = {};
    for (const [k, v] of Object.entries(wert)) aus[k] = await zuJson(v);
    return aus;
  }
  return wert;
}
async function ausJson(wert) {
  if (wert && typeof wert === 'object' && !Array.isArray(wert) && typeof wert.__blob === 'string') {
    return (await fetch(wert.__blob)).blob();
  }
  if (Array.isArray(wert)) return Promise.all(wert.map(ausJson));
  if (wert && typeof wert === 'object') {
    const aus = {};
    for (const [k, v] of Object.entries(wert)) aus[k] = await ausJson(v);
    return aus;
  }
  return wert;
}

// ---------- Senden ----------
async function senden(q, fach, eintrag) {
  const id = speicher.schluesselVon(fach, eintrag);
  const antwort = await fetch(adresse(q, fach, id), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ geaendert: eintrag._geaendert, daten: await zuJson(eintrag) }),
  });
  if (!antwort.ok) throw new Error(`Ablage: ${fach}/${id} nicht gespeichert (${antwort.status})`);
}

// Kurz sammeln: Ein Teil wird beim Anziehen oft mehrmals hintereinander gespeichert, geschickt wird nur der letzte Stand
const wartend = new Map();
export function hoch(fach, eintrag) {
  const k = `${fach}/${speicher.schluesselVon(fach, eintrag)}`;
  clearTimeout(wartend.get(k)?.uhr);
  wartend.set(k, {
    eintrag,
    uhr: setTimeout(async () => {
      wartend.delete(k);
      const q = await quelle();
      if (!q?.schreiben) return;
      // Klappt es nicht (Mac aus, kein WLAN), holt der nächste Abgleich es nach: Der Browser-Stand ist dann neuer
      senden(q, fach, eintrag).catch((f) => console.warn(f));
    }, 400),
  });
}

const wegListe = () => { try { return JSON.parse(localStorage.getItem(WEG_MERKEN)) || {}; } catch { return {}; } };
const wegListeSchreiben = (liste) => localStorage.setItem(WEG_MERKEN, JSON.stringify(liste));

export function weg(fach, id) {
  const k = `${fach}/${id}`;
  const zeit = Date.now();
  clearTimeout(wartend.get(k)?.uhr);
  wartend.delete(k);
  const liste = wegListe();
  liste[k] = zeit;
  wegListeSchreiben(liste);
  wegSenden(k, zeit).catch(() => {});
}
async function wegSenden(k, zeit) {
  const q = await quelle();
  if (!q?.schreiben) return false;
  const [fach, id] = k.split('/');
  const antwort = await fetch(`${adresse(q, fach, id)}?zeit=${zeit}`, { method: 'DELETE' });
  if (!antwort.ok) return false;
  const liste = wegListe();
  if (liste[k] === zeit) { delete liste[k]; wegListeSchreiben(liste); }
  return true;
}

// ---------- Abgleich beim Öffnen ----------
// Holt alles, was in der Ablage neuer ist, schickt alles, was im Browser neuer ist, und löscht, was woanders gelöscht wurde.
export async function abgleichen() {
  const ergebnis = { geholt: 0, geschickt: 0, geloescht: 0, quelle: null, fehler: null };
  const q = await quelle();
  if (!q) return ergebnis;
  ergebnis.quelle = q.name;
  try {
    // Zuerst nachschicken, was dieser Browser gelöscht hat, als der Mac nicht erreichbar war
    if (q.schreiben) for (const [k, zeit] of Object.entries(wegListe())) await wegSenden(k, zeit).catch(() => {});
    const antwort = await fetch(`${q.basis}index.json`, { cache: 'no-store' });
    if (!antwort.ok) return ergebnis;  // online noch kein Schrank hochgeladen: nichts zu tun
    const verz = await antwort.json();
    const lokalWeg = wegListe();
    const geloescht = verz.geloescht || {};

    for (const fach of FAECHER) {
      const lokal = new Map((await speicher.alle(fach)).map((e) => [speicher.schluesselVon(fach, e), e]));
      const dort = verz[fach] || {};
      const holen = [];
      for (const [id, zeit] of Object.entries(dort)) {
        if ((lokalWeg[`${fach}/${id}`] || 0) >= zeit) continue;  // hier gelöscht, nachdem es dort zuletzt geändert wurde
        const e = lokal.get(id);
        if (!e || (e._geaendert || 0) < zeit) holen.push(id);
      }
      // Höchstens vier gleichzeitig holen
      for (let i = 0; i < holen.length; i += 4) {
        await Promise.all(holen.slice(i, i + 4).map(async (id) => {
          const roh = await (await fetch(adresse(q, fach, id), { cache: 'no-store' })).json();
          const eintrag = await ausJson(roh.daten);
          eintrag._geaendert = roh.geaendert;
          await speicher.lokalSpeichern(fach, eintrag);
          ergebnis.geholt++;
        }));
      }
      for (const [id, e] of lokal) {
        if (id in dort) {
          if (q.schreiben && (e._geaendert || 0) > dort[id]) { await senden(q, fach, e); ergebnis.geschickt++; }
          continue;
        }
        const wann = geloescht[`${fach}/${id}`];
        if (wann !== undefined && wann >= (e._geaendert || 0)) {
          await speicher.lokalLoeschen(fach, id);
          ergebnis.geloescht++;
        } else if (q.schreiben) {
          // Nur im Browser vorhanden (z. B. eingelesen, als der Mac nicht erreichbar war): jetzt nachschicken
          if (!e._geaendert) { e._geaendert = Date.now(); await speicher.lokalSpeichern(fach, e); }
          await senden(q, fach, e);
          ergebnis.geschickt++;
        }
      }
    }
  } catch (f) {
    console.warn('Abgleich mit der Ablage fehlgeschlagen', f);
    ergebnis.fehler = String(f?.message || f);
  }
  return ergebnis;
}
