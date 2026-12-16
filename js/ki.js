// KI-Kleidungserkennung im Browser. Läuft komplett auf dem Gerät, ohne Server und ohne Kosten.
// Modell: SegFormer „clothes" (MIT-Lizenz). Es sagt für jeden Pixel, ob er zu Oberteil, Hose, Rock, Kleid,
// Schuhen, Haut, Haaren … oder zum Hintergrund gehört. Liegt in modelle/ und wird erst beim ersten Foto geladen.
import { pipeline, env, AutoProcessor, AutoModel, Tensor } from '../lib/transformers.min.js';
import { protokoll } from './hinzufuegen.js';

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = new URL('../modelle/', import.meta.url).href;
// Die schlanke Rechenkern-Variante (14 MB statt 27 MB) und nur ein Rechen-Faden:
// braucht deutlich weniger Arbeitsspeicher, damit Safari auf dem iPhone die App nicht abbricht.
env.backends.onnx.wasm.wasmPaths = {
  mjs: new URL('../lib/ort/ort-wasm-simd-threaded.mjs', import.meta.url).href,
  wasm: new URL('../lib/ort/ort-wasm-simd-threaded.wasm', import.meta.url).href,
};
env.backends.onnx.wasm.numThreads = 1;

const MODELL = 'Xenova/segformer_b2_clothes';
let kleidung;

export function kleidungsModell() {
  kleidung ??= (async () => {
    // auf dem Prozessor (WASM): läuft überall gleich, auch wo die Grafikkarte Grenzen hat
    const p = await pipeline('image-segmentation', MODELL, { dtype: 'q8', device: 'wasm' });
    // bei lokalen Modellen lädt die Bibliothek den Bild-Vorverarbeiter nicht mit, deshalb hier von Hand
    if (typeof p.processor !== 'function') p.processor = await AutoProcessor.from_pretrained(MODELL);
    return p;
  })();
  kleidung.catch(() => { kleidung = null; });
  return kleidung;
}

// Liefert für ein Bild (URL oder Canvas-Daten-URL) die Masken je Klasse: { 'Pants': Uint8Array, … }, Breite, Höhe
export async function erkennen(quelle) {
  protokoll('KI laden');
  const modell = await kleidungsModell();
  protokoll('KI erkennt das Teil');
  const ergebnis = await modell(quelle);
  const masken = {};
  for (const s of ergebnis) masken[s.label] = s.mask.data;
  return { masken, breite: ergebnis[0].mask.width, hoehe: ergebnis[0].mask.height };
}

// Zweite KI nur fürs saubere Ausschneiden: RMBG-1.4 (BRIA, frei für nicht-kommerzielle Nutzung).
// Sie weiß nicht, was Kleidung ist, findet aber sehr genaue Kanten. Wir lassen sie mit 512 Pixeln laufen:
// schnell, wenig Arbeitsspeicher und in Tests sogar mit weniger Krümeln als in voller Größe.
const FREISTELLER = 'briaai/RMBG-1.4';
const GROESSE = 512;
let freisteller;
function freistellModell() {
  freisteller ??= AutoModel.from_pretrained(FREISTELLER, { config: { model_type: 'custom' }, dtype: 'q8', device: 'wasm' });
  freisteller.catch(() => { freisteller = null; });
  return freisteller;
}

// Liefert für eine Leinwand die Deckkraft je Pixel (Uint8Array, 0 = Hintergrund, 255 = Teil)
export async function freistellMaske(leinwand) {
  const modell = await freistellModell();
  const S = GROESSE;
  const c = document.createElement('canvas'); c.width = S; c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(leinwand, 0, 0, S, S);
  const px = g.getImageData(0, 0, S, S).data;
  const daten = new Float32Array(3 * S * S);
  for (let i = 0; i < S * S; i++) for (let k = 0; k < 3; k++) daten[k * S * S + i] = px[i * 4 + k] / 255 - 0.5;
  const { output } = await modell({ input: new Tensor('float32', daten, [1, 3, S, S]) });
  const werte = output.data;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < werte.length; i++) { if (werte[i] < lo) lo = werte[i]; if (werte[i] > hi) hi = werte[i]; }
  const klein = g.createImageData(S, S);
  for (let i = 0; i < S * S; i++) klein.data[i * 4 + 3] = Math.round(((werte[i] - lo) / (hi - lo || 1)) * 255);
  g.clearRect(0, 0, S, S); g.putImageData(klein, 0, 0);
  const W = leinwand.width, H = leinwand.height;
  const z = document.createElement('canvas'); z.width = W; z.height = H;
  const zg = z.getContext('2d', { willReadFrequently: true });
  zg.imageSmoothingQuality = 'high'; zg.drawImage(c, 0, 0, W, H);
  const a = zg.getImageData(0, 0, W, H).data;
  const alpha = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) alpha[i] = a[i * 4 + 3];
  return alpha;
}
