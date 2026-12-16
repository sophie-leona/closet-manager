// KI-Kleidungserkennung im Browser. Läuft komplett auf dem Gerät, ohne Server und ohne Kosten.
// Modell: SegFormer „clothes" (MIT-Lizenz). Es sagt für jeden Pixel, ob er zu Oberteil, Hose, Rock, Kleid,
// Schuhen, Haut, Haaren … oder zum Hintergrund gehört. Liegt in modelle/ und wird erst beim ersten Foto geladen.
import { pipeline, env, AutoProcessor } from '../lib/transformers.min.js';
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
