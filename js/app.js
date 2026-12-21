// Startpunkt der App: lädt die Daten und verbindet die drei Bereiche.
import { zustand, app } from './zustand.js';
import { TEXTE } from './einstellungen.js';
import { BEISPIEL_TEILE, BEISPIEL_OUTFITS, BEISPIEL_VERSION } from './beispiel.js';
import { alleVorbereiten } from './anziehen.js';
import { teilVerschoenern } from './produktfoto.js';
import { uiStart, toast } from './ui.js';
import * as speicher from './speicher.js';
import * as outfit from './outfit.js';
import * as schrank from './schrank.js';
import * as hinzufuegen from './hinzufuegen.js';
import { avatarLaden, avatarAktiv, alteEbenenAngleichen, avatarKannAnziehen, ebeneVon, anziehenLassen } from './avatar.js';
import { lokalVerfuegbar } from './lokal.js';
import { abgleichen } from './ablage.js';

// ---------- Wege zwischen den Bereichen ----------

app.zeigeTab = (tab) => {
  zustand.tab = tab;
  document.querySelectorAll('.ansicht').forEach((a) => a.classList.toggle('aktiv', a.id === `ansicht-${tab}`));
  document.querySelectorAll('.tab').forEach((t) => {
    const an = t.dataset.tab === tab;
    t.classList.toggle('aktiv', an);
    if (an) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
  });
  if (tab !== 'schrank') schrank.detailZu();
  if (tab === 'outfit') outfit.zeichnen(); else schrank.zeichnen();
};

app.neuZeichnen = () => {
  outfit.zeichnen();
  schrank.zeichnen();
};

app.zeigeSchrank = (modus, optionen) => {
  schrank.setze(modus, optionen);
  app.zeigeTab('schrank');
};

app.anziehen = (teil) => {
  outfit.anziehen(teil);
  app.zeigeTab('outfit');
};

app.outfitLaden = (o) => {
  if (!o) return;
  outfit.outfitLaden(o);
  app.zeigeTab('outfit');
};

app.hinzufuegen = (optionen) => hinzufuegen.oeffnen(optionen);
app.bearbeiten = (teil) => hinzufuegen.bearbeiten(teil);

app.beispielLaden = async () => {
  await speicher.leere('teile');
  await speicher.leere('outfits');
  const jetzt = Date.now();
  const teile = [];
  for (const [i, b] of BEISPIEL_TEILE.entries()) {
    try {
      // Beispielbilder sind schon freigestellt: direkt als Bild speichern
      const blob = await (await fetch(b.datei)).blob();
      const alsDaten = (bl) => new Promise((ok, nein) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = nein; r.readAsDataURL(bl); });
      const bild = await alsDaten(blob);
      const ki = b.ki ? await alsDaten(await (await fetch(b.ki)).blob()) : undefined;
      teile.push({ id: b.id, bild, ki, kategorie: b.kategorie, farbe: b.farbe, getragen: !!b.getragen, datum: b.datum ? Date.parse(b.datum + 'T12:00') : jetzt + i });
    } catch (fehler) {
      console.warn('Beispielbild fehlt:', b.datei, fehler);
    }
  }
  const outfits = BEISPIEL_OUTFITS
    .filter((o) => [o.oben, o.hose, o.schuhe].every((id) => !id || teile.some((t) => t.id === id)))
    .map((o, i) => ({ ...o, datum: o.datum ? Date.parse(o.datum + 'T12:00') : jetzt + i }));
  for (const t of teile) await speicher.speichere('teile', t);
  for (const o of outfits) await speicher.speichere('outfits', o);
  await speicher.metaSchreiben('eingerichtet', BEISPIEL_VERSION);

  zustand.teile = teile;
  zustand.outfits = outfits;
  outfit.zuruecksetzen();
  app.neuZeichnen();
};

// „Schrank leeren“ in den Einstellungen: löscht alle Teile und Outfits wirklich, auch in der Ablage auf dem Mac
// (dort landen sie im Papierkorb). Die Figur bleibt.
app.schrankLeeren = async () => {
  for (const t of await speicher.alle('teile')) await speicher.loesche('teile', t.id);
  for (const o of await speicher.alle('outfits')) await speicher.loesche('outfits', o.id);
  zustand.teile = [];
  zustand.outfits = [];
  outfit.zuruecksetzen();
  app.neuZeichnen();
};

// ---------- Start ----------

async function start() {
  uiStart();
  outfit.start();
  schrank.start();
  hinzufuegen.start();
  // Ist beim letzten Foto die App abgestürzt? Dann sagen, bei welchem Schritt (hilft bei der Fehlersuche)
  const absturz = hinzufuegen.letzterAbsturz();
  if (absturz) setTimeout(() => toast(`Beim letzten Foto ist die App abgebrochen, Schritt: ${absturz.schritt}`), 800);

  document.querySelector('.tabs').addEventListener('click', (e) => {
    const knopf = e.target.closest('button');
    if (!knopf) return;
    if (knopf.dataset.tab) app.zeigeTab(knopf.dataset.tab);
    else if (knopf.dataset.aktion === 'hinzufuegen') app.hinzufuegen();
  });

  navigator.storage?.persist?.().catch(() => {});

  try {
    // Zuerst den Schrank aus der Ablage auf dem Mac holen (bzw. online den hochgeladenen Stand),
    // damit ein leerer oder neuer Browser sofort alles hat
    const abgleich = await abgleichen();
    if (abgleich.geholt) setTimeout(() => toast(abgleich.quelle === 'mac' ? 'Schrank vom Mac geladen' : 'Schrank aktualisiert'), 900);
    if (abgleich.fehler) setTimeout(() => toast('Schrank konnte nicht abgeglichen werden'), 900);
    await avatarLaden();
    if ((await speicher.metaLesen('eingerichtet')) === BEISPIEL_VERSION) {
      zustand.teile = await speicher.alle('teile');
      zustand.outfits = await speicher.alle('outfits');
    } else {
      await app.beispielLaden();
    }
    // ältere eigene Scans bekommen einmal den Produktfoto-Look (geglättet, Licht, Weiß)
    for (const teil of zustand.teile) {
      if (avatarAktiv() || teil.look || teil.ki || String(teil.id).startsWith('b-')) continue;
      try {
        teil.bild = await teilVerschoenern(teil.bild);
        teil.look = 1;
        await speicher.speichere('teile', teil);
      } catch (e) { console.warn('Verschönern übersprungen', e); }
    }
    // alle Teile einmal an die Puppe anziehen, damit das Swipen danach sofort geht
    await alleVorbereiten(zustand.teile);
    if (avatarAktiv()) await alteEbenenAngleichen(zustand.teile);
  } catch (fehler) {
    console.error('Speicher nicht verfügbar:', fehler);
  }

  document.getElementById('laden')?.remove();
  app.zeigeTab('outfit');
  nochNichtAngezogeneAnziehen();
}

// Die Warteschlange der Anprobe lebt in der Seite: Wird das Fenster geschlossen, bricht sie ab. Darum beim Öffnen
// alle Teile, die noch nicht an der Figur sind, wieder einreihen – aber nur mit der lokalen KI (kein Tageslimit).
async function nochNichtAngezogeneAnziehen() {
  if (!avatarAktiv() || !(await lokalVerfuegbar())) return;
  const offen = zustand.teile.filter((t) => avatarKannAnziehen(t.kategorie) && !ebeneVon(t));
  if (!offen.length) return;
  toast(`${offen.length} ${offen.length === 1 ? 'Teil wird' : 'Teile werden'} im Hintergrund an dir angezogen …`);
  for (const t of offen) anziehenLassen(t).catch((f) => console.warn('Anziehen fehlgeschlagen', f));
}

document.getElementById('laden-text').textContent = TEXTE.einraeumen;
start();

// ---------- Aktualisieren ----------
// Der Service Worker (sw.js) holt App-Dateien immer frisch. Zusätzlich prüft die App beim Start und
// jedes Mal, wenn man sie wieder nach vorne holt, ob es einen neuen Stand gibt, und lädt dann neu.
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

let geladenerStand = null;
async function standHolen() {
  try { return (await (await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' })).json()).stand; } catch { return null; }
}
(async () => {
  geladenerStand = await standHolen();
  if (!geladenerStand) return;
  const vorher = localStorage.getItem('closet-stand');
  localStorage.setItem('closet-stand', geladenerStand);
  if (vorher && vorher !== geladenerStand) setTimeout(() => toast(`Neue Version geladen · Stand ${geladenerStand}`), 1200);
})();
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !geladenerStand) return;
  if (document.getElementById('hinzufuegen')?.classList.contains('offen')) return; // nicht mitten im Hinzufügen
  const neu = await standHolen();
  if (neu && neu !== geladenerStand) location.reload();
});

// ---------- Abgleich, wenn man die App wieder nach vorne holt ----------
// Hat inzwischen ein anderes Gerät (z. B. das Handy) etwas eingelesen oder gelöscht, erscheint es hier ohne Neuladen.
// (Kein Neuladen, damit eine laufende Anprobe-Warteschlange nicht abbricht.)
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible') return;
  if (document.getElementById('hinzufuegen')?.classList.contains('offen')) return;
  const abgleich = await abgleichen();
  if (!abgleich.geholt && !abgleich.geloescht) return;
  zustand.teile = await speicher.alle('teile');
  zustand.outfits = await speicher.alle('outfits');
  await alleVorbereiten(zustand.teile);
  app.neuZeichnen();
  toast('Schrank aktualisiert');
});
