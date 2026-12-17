// Gemeinsamer Zugang zu den Gratis-KIs auf Hugging Face (Gradio-„Spaces").
// Optional mit eigenem Hugging-Face-Zugang (Token, nur auf diesem Gerät gespeichert): dann gibt es mehr Gratis-Rechenzeit.
const TOKEN_SCHLUESSEL = 'closet-hf-token';

export const hfToken = () => { try { return localStorage.getItem(TOKEN_SCHLUESSEL) || ''; } catch { return ''; } };
export function hfTokenSetzen(t) {
  try { t ? localStorage.setItem(TOKEN_SCHLUESSEL, t.trim()) : localStorage.removeItem(TOKEN_SCHLUESSEL); } catch {}
}
const kopf = () => (hfToken() ? { Authorization: `Bearer ${hfToken()}` } : {});

export async function hochladen(raum, blob, name = 'bild.jpg') {
  const form = new FormData();
  form.append('files', blob, name);
  const r = await fetch(`${raum}/gradio_api/upload`, { method: 'POST', body: form, headers: kopf() });
  if (!r.ok) throw new Error(`Hochladen fehlgeschlagen (${r.status})`);
  const [pfad] = await r.json();
  return { path: pfad, meta: { _type: 'gradio.FileData' } };
}

const konfig = new Map();
// Ruft eine Funktion des Space auf (über die Warteschlange, so kommen echte Fehlermeldungen zurück)
export async function rufen(raum, apiName, daten, melden = () => {}) {
  if (!konfig.has(raum)) konfig.set(raum, fetch(`${raum}/config`, { headers: kopf() }).then((r) => r.json()));
  const cfg = await konfig.get(raum);
  const fn = cfg.dependencies.findIndex((d) => d.api_name === apiName.replace(/^\//, ''));
  if (fn < 0) throw new Error('KI-Schnittstelle hat sich geändert');
  const sitzung = Math.random().toString(36).slice(2, 12);
  const start = await fetch(`${raum}/gradio_api/queue/join`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...kopf() },
    body: JSON.stringify({ data: daten, fn_index: cfg.dependencies[fn].id ?? fn, session_hash: sitzung, trigger_id: null }),
  });
  if (!start.ok) throw new Error(`KI nicht erreichbar (${start.status})`);
  const strom = await fetch(`${raum}/gradio_api/queue/data?session_hash=${sitzung}`, { headers: kopf() });
  const leser = strom.body.getReader(), dek = new TextDecoder();
  let puffer = '';
  for (;;) {
    const { value, done } = await leser.read();
    if (done) break;
    puffer += dek.decode(value, { stream: true });
    let ende;
    while ((ende = puffer.indexOf('\n\n')) >= 0) {
      const zeile = puffer.slice(0, ende).replace(/^data:\s*/, '');
      puffer = puffer.slice(ende + 2);
      let m;
      try { m = JSON.parse(zeile); } catch { continue; }
      if (m.msg === 'estimation' && m.rank > 0) melden(`In der Warteschlange: Platz ${m.rank + 1}`);
      if (m.msg === 'process_starts') melden(null);
      if (m.msg === 'process_completed') {
        leser.cancel().catch(() => {});
        if (m.success) return m.output.data;
        const text = m.output?.error || m.title || '';
        if (/quota|runs limit/i.test(text)) {
          throw new Error(hfToken()
            ? 'Die Gratis-Rechenzeit deines Hugging-Face-Kontos ist für heute aufgebraucht. Morgen geht es wieder.'
            : 'Das Gratis-Kontingent ist für heute aufgebraucht. Mit Hugging-Face-Zugang (Einstellungen) gibt es mehr.');
        }
        throw new Error('Die KI hat einen Fehler gemeldet' + (text ? `: ${String(text).slice(0, 90)}` : '.'));
      }
    }
  }
  throw new Error('Die Verbindung zur KI ist abgebrochen.');
}

export async function ergebnisLaden(datei) {
  const url = datei.url || datei;
  const r = await fetch(url, { headers: kopf() });
  if (!r.ok) throw new Error('Ergebnis konnte nicht geladen werden');
  return r.blob();
}
