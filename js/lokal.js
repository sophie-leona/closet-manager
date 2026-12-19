// Lokale Anprobe-KI auf dem Mac (server.py + lokal-ki/, FASHN VTON 1.5): kein Tageslimit, dauert aber einige Minuten.
// Läuft die App von GitHub Pages oder ist der Mac aus, gibt es /anprobe nicht, dann nimmt die App Hugging Face.
let status = null;
export function lokalVerfuegbar() {
  status ??= (async () => {
    try {
      const steuer = new AbortController();
      const zeit = setTimeout(() => steuer.abort(), 2000);
      const r = await fetch('anprobe/status', { signal: steuer.signal, cache: 'no-store' });
      clearTimeout(zeit);
      return r.ok && (await r.json()).verfuegbar === true;
    } catch { return false; }
  })();
  return status;
}

const alsDaten = (blob) => new Promise((ok, nein) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = nein; r.readAsDataURL(blob); });

// Liefert das Ergebnisbild als Blob. melden(anteil 0..1) zeigt den Fortschritt.
export async function lokalAnprobieren(person, kleid, { kategorie, schritte = 30, guidance = 1.5, seed = 42, frei = true, maske = null }, melden = () => {}) {
  const start = await fetch('anprobe', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ person: await alsDaten(person), kleid: await alsDaten(kleid), kategorie, schritte, guidance, seed, frei, maske }),
  });
  if (!start.ok) throw new Error('Lokale KI nicht erreichbar');
  const { id } = await start.json();
  for (;;) {
    await new Promise((r) => setTimeout(r, 3000));
    const a = await (await fetch(`anprobe/auftrag?id=${id}`, { cache: 'no-store' })).json();
    if (a.status === 'fertig') break;
    if (a.status === 'fehler' || a.status === 'unbekannt') throw new Error(`Lokale KI: ${a.fehler || 'Auftrag verloren'}`);
    melden(a.status === 'laeuft' ? a.fortschritt : null);
  }
  const r = await fetch(`anprobe/bild?id=${id}`, { cache: 'no-store' });
  if (!r.ok) throw new Error('Ergebnis der lokalen KI fehlt');
  return r.blob();
}
