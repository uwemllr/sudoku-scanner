// Ziffern-KI: kleines neuronales Netz (2 Faltungsschichten + 2 vollverbundene),
// trainiert mit training/train.py. Läuft komplett im Browser.

const SHAPES = [
  ["c1w", 16 * 1 * 9], ["c1b", 16],
  ["c2w", 32 * 16 * 9], ["c2b", 32],
  ["f1w", 64 * 32 * 7 * 7], ["f1b", 64],
  ["f2w", 9 * 64], ["f2b", 9],
];

export function parseWeights(buffer) {
  const all = new Float32Array(buffer);
  const w = {};
  let off = 0;
  for (const [name, n] of SHAPES) { w[name] = all.subarray(off, off + n); off += n; }
  if (off !== all.length) throw new Error(`Modellgröße passt nicht: ${all.length} statt ${off}`);
  return w;
}

// 3×3-Faltung mit Rand 1, danach ReLU und 2×2-Max-Pooling
function convReluPool(input, inC, size, weight, bias, outC) {
  const conv = new Float32Array(outC * size * size);
  for (let o = 0; o < outC; o++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let acc = bias[o];
        for (let i = 0; i < inC; i++) {
          const wBase = (o * inC + i) * 9, inBase = i * size * size;
          for (let ky = 0; ky < 3; ky++) {
            const yy = y + ky - 1;
            if (yy < 0 || yy >= size) continue;
            for (let kx = 0; kx < 3; kx++) {
              const xx = x + kx - 1;
              if (xx < 0 || xx >= size) continue;
              acc += weight[wBase + ky * 3 + kx] * input[inBase + yy * size + xx];
            }
          }
        }
        conv[(o * size + y) * size + x] = acc > 0 ? acc : 0;
      }
    }
  }
  const half = size / 2;
  const out = new Float32Array(outC * half * half);
  for (let o = 0; o < outC; o++) {
    for (let y = 0; y < half; y++) {
      for (let x = 0; x < half; x++) {
        const b = (o * size + 2 * y) * size + 2 * x;
        out[(o * half + y) * half + x] = Math.max(conv[b], conv[b + 1], conv[b + size], conv[b + size + 1]);
      }
    }
  }
  return out;
}

function dense(input, weight, bias, outN, relu) {
  const inN = input.length;
  const out = new Float32Array(outN);
  for (let o = 0; o < outN; o++) {
    let acc = bias[o];
    const base = o * inN;
    for (let i = 0; i < inN; i++) acc += weight[base + i] * input[i];
    out[o] = relu && acc < 0 ? 0 : acc;
  }
  return out;
}

/** Rohwerte (Logits) für die Ziffern 1..9. */
export function logits(w, pixels) {
  let x = convReluPool(pixels, 1, 28, w.c1w, w.c1b, 16);
  x = convReluPool(x, 16, 14, w.c2w, w.c2b, 32);
  x = dense(x, w.f1w, w.f1b, 64, true);
  return dense(x, w.f2w, w.f2b, 9, false);
}

/**
 * Erkennt eine Ziffer. Rückgabe: { digit, confidence, second } – `second` ist
 * die zweitwahrscheinlichste Ziffer (für die automatische Korrektur).
 */
export function classify(w, pixels) {
  const z = logits(w, pixels);
  const m = Math.max(...z);
  const e = Array.from(z, (v) => Math.exp(v - m));
  const sum = e.reduce((a, b) => a + b, 0);
  const order = [...e.keys()].sort((a, b) => e[b] - e[a]);
  return { digit: order[0] + 1, confidence: e[order[0]] / sum, second: order[1] + 1 };
}

export async function loadModel(url = new URL("../model/digits.bin", import.meta.url)) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("Ziffern-Modell konnte nicht geladen werden");
  return parseWeights(await res.arrayBuffer());
}
