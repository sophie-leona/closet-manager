// Sorgt dafür, dass die App auf dem Handy immer die neueste Version holt.
// GitHub lässt Dateien sonst bis zu 10 Minuten im Zwischenspeicher des Handys liegen.
// - App-Dateien (HTML, JS, CSS, Bilder): immer frisch aus dem Netz, nur offline aus dem Speicher
// - Große KI-Dateien (modelle/, lib/): ändern sich nie, deshalb aus dem Speicher (spart Zeit und Daten)
const SPEICHER = 'closet-v1';
const GROSS = ['/modelle/', '/lib/'];

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const anfrage = e.request;
  if (anfrage.method !== 'GET' || new URL(anfrage.url).origin !== location.origin) return;
  const gross = GROSS.some((teil) => new URL(anfrage.url).pathname.includes(teil));
  e.respondWith(gross ? ausSpeicher(anfrage) : frisch(anfrage));
});

async function frisch(anfrage) {
  const speicher = await caches.open(SPEICHER);
  try {
    const antwort = await fetch(anfrage, { cache: 'no-store' });
    if (antwort.ok) speicher.put(anfrage, antwort.clone());
    return antwort;
  } catch (fehler) {
    const alt = await speicher.match(anfrage, { ignoreSearch: true });
    if (alt) return alt;
    throw fehler;
  }
}

async function ausSpeicher(anfrage) {
  const speicher = await caches.open(SPEICHER);
  const alt = await speicher.match(anfrage);
  if (alt) return alt;
  const antwort = await fetch(anfrage);
  if (antwort.ok) speicher.put(anfrage, antwort.clone());
  return antwort;
}
