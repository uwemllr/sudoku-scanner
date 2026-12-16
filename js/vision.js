// Bildverarbeitung ohne externe Bibliotheken: Sudoku-Feld im Foto finden,
// entzerren und die 81 Zellen für die Ziffernerkennung vorbereiten.
// Arbeitet mit Graustufenbildern { width, height, data: Uint8Array|Float32Array }.

export const CELL = 40; // Pixel pro Zelle im entzerrten Bild
export const WARP = CELL * 9;
export const DIGIT = 28; // Eingabegröße der Ziffern-KI (28×28)

/** RGBA-ImageData → Graustufen */
export function toGray(img) {
  const { width, height, data } = img;
  const out = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < out.length; i++, j += 4) {
    out[i] = (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8;
  }
  return { width, height, data: out };
}

/** Verkleinert ein Graustufenbild (Box-Filter), so dass die längere Seite ≤ maxSide ist. */
export function downscale(gray, maxSide) {
  const s = Math.max(gray.width, gray.height) / maxSide;
  if (s <= 1) return { img: gray, scale: 1 };
  const w = Math.round(gray.width / s), h = Math.round(gray.height / s);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * s), y1 = Math.max(y0 + 1, Math.floor((y + 1) * s));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * s), x1 = Math.max(x0 + 1, Math.floor((x + 1) * s));
      let sum = 0;
      for (let yy = y0; yy < y1; yy++) {
        const row = yy * gray.width;
        for (let xx = x0; xx < x1; xx++) sum += gray.data[row + xx];
      }
      out[y * w + x] = sum / ((y1 - y0) * (x1 - x0));
    }
  }
  return { img: { width: w, height: h, data: out }, scale: gray.width / w };
}

/**
 * Adaptiver Schwellwert nach Bradley: Pixel ist "Tinte", wenn er deutlich
 * dunkler ist als der Mittelwert seiner Umgebung. Robust gegen Schatten.
 */
export function threshold(gray, win, t = 0.15) {
  const { width: w, height: h, data } = gray;
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    for (let x = 0; x < w; x++) {
      rowSum += data[y * w + x];
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + rowSum;
    }
  }
  const r = Math.floor(win / 2);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const sum = integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1] - integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
      const mean = sum / ((x1 - x0) * (y1 - y0));
      out[y * w + x] = data[y * w + x] < mean * (1 - t) ? 1 : 0;
    }
  }
  return { width: w, height: h, data: out };
}

/** Zusammenhängende Tinte-Bereiche (8er-Nachbarschaft). */
export function components(bin, minPixels = 1, eight = true) {
  const { width: w, height: h, data } = bin;
  const labels = new Int32Array(w * h);
  const comps = [];
  const stack = new Int32Array(w * h);
  let next = 1;
  for (let start = 0; start < w * h; start++) {
    if (!data[start] || labels[start]) continue;
    let sp = 0;
    stack[sp++] = start;
    labels[start] = next;
    let n = 0, minX = w, minY = h, maxX = 0, maxY = 0, sx = 0, sy = 0;
    while (sp) {
      const p = stack[--sp];
      const x = p % w, y = (p / w) | 0;
      n++; sx += x; sy += y;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w || (!eight && dx && dy)) continue;
          const q = yy * w + xx;
          if (data[q] && !labels[q]) { labels[q] = next; stack[sp++] = q; }
        }
      }
    }
    if (n >= minPixels) comps.push({ label: next, n, minX, minY, maxX, maxY, cx: sx / n, cy: sy / n });
    next++;
  }
  return { labels, comps };
}

/** Erweitert Tinte um 1 Pixel (macht die Linienprüfung toleranter). */
function dilate(bin) {
  const { width: w, height: h, data } = bin;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!data[y * w + x]) continue;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < w) out[yy * w + xx] = 1;
        }
      }
    }
  }
  return { width: w, height: h, data: out };
}

/**
 * Wie gut passt ein Viereck auf ein Sudoku-Gitter? Prüft, ob entlang der
 * 10 waagrechten und 10 senkrechten Soll-Linien Tinte liegt, und bestraft
 * Tinte genau zwischen den Linien.
 */
export function gridScore(bin, corners) {
  const H = homography([[0, 0], [9, 0], [9, 9], [0, 9]], corners);
  const { width: w, height: h, data } = bin;
  const N = 60;
  const at = (u, v) => {
    const [x, y] = applyH(H, u, v);
    const xi = Math.round(x), yi = Math.round(y);
    return xi >= 0 && yi >= 0 && xi < w && yi < h ? data[yi * w + xi] : 0;
  };
  let on = 0, off = 0;
  for (let k = 0; k <= 9; k++) {
    for (let j = 0; j < N; j++) {
      const t = ((j + 0.5) / N) * 9;
      on += at(k, t) + at(t, k);
      if (k < 9) off += at(k + 0.5, t) + at(t, k + 0.5);
    }
  }
  return on / (20 * N) - 0.5 * (off / (18 * N));
}

/** Verschiebt die Ecken schrittweise, solange das Gitter dadurch besser passt. */
function refineCorners(bin, corners) {
  let best = corners.map((p) => p.slice());
  let bestScore = gridScore(bin, best);
  const span = Math.hypot(corners[0][0] - corners[2][0], corners[0][1] - corners[2][1]);
  for (let step = Math.max(1, Math.round(span / 60)); step >= 1; step = step > 1 ? Math.floor(step / 2) : 0) {
    let improved = true, rounds = 0;
    while (improved && rounds++ < 40) {
      improved = false;
      for (let i = 0; i < 4; i++) {
        for (const [dx, dy] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
          const cand = best.map((p) => p.slice());
          cand[i][0] += dx; cand[i][1] += dy;
          const sc = gridScore(bin, cand);
          if (sc > bestScore + 1e-6) { best = cand; bestScore = sc; improved = true; }
        }
      }
    }
  }
  return { corners: best, score: bestScore };
}

function extremeCorners(labels, w, comp) {
  let tl, tr, br, bl;
  let minS = Infinity, maxS = -Infinity, minD = Infinity, maxD = -Infinity;
  for (let y = comp.minY; y <= comp.maxY; y++) {
    for (let x = comp.minX; x <= comp.maxX; x++) {
      if (labels[y * w + x] !== comp.label) continue;
      const s = x + y, d = x - y;
      if (s < minS) { minS = s; tl = [x, y]; }
      if (s > maxS) { maxS = s; br = [x, y]; }
      if (d > maxD) { maxD = d; tr = [x, y]; }
      if (d < minD) { minD = d; bl = [x, y]; }
    }
  }
  return [tl, tr, br, bl];
}

/**
 * Zweiter Weg zum Gitter: Die 81 Kästchen sind weiße Flächen ähnlicher Größe.
 * Findet die größte Gruppe gleich großer, quadratischer weißer Flächen und
 * nimmt deren äußere Ecken. Funktioniert auch, wenn eine fremde Linie oder
 * der Papierrand das Gitter berührt.
 */
function cellClusterCorners(bin) {
  const { width: w, height: h, data } = bin;
  const inv = new Uint8Array(w * h);
  for (let i = 0; i < inv.length; i++) inv[i] = data[i] ? 0 : 1;
  const { labels, comps } = components({ width: w, height: h, data: inv }, 20, false);
  const imgArea = w * h;
  const boxes = comps.filter((c) => {
    const bw = c.maxX - c.minX + 1, bh = c.maxY - c.minY + 1;
    const a = bw * bh;
    return a > imgArea * 0.0004 && a < imgArea * 0.02 && bw / bh > 0.6 && bw / bh < 1.6 && c.n / a > 0.45;
  });
  if (boxes.length < 20) return null;
  // Größte Gruppe mit ähnlicher Fläche (Faktor 1.8)
  const logs = boxes.map((c) => Math.log(c.n)).sort((a, b) => a - b);
  let bestLo = 0, bestCount = 0;
  for (let i = 0, j = 0; i < logs.length; i++) {
    while (j < logs.length && logs[j] - logs[i] <= Math.log(1.8)) j++;
    if (j - i > bestCount) { bestCount = j - i; bestLo = logs[i]; }
  }
  if (bestCount < 20) return null;
  const group = boxes.filter((c) => Math.log(c.n) >= bestLo && Math.log(c.n) <= bestLo + Math.log(1.8));
  // Ausreißer weit weg vom Schwerpunkt der Gruppe entfernen
  const mx = group.reduce((a, c) => a + c.cx, 0) / group.length;
  const my = group.reduce((a, c) => a + c.cy, 0) / group.length;
  const cellSize = Math.sqrt(group.reduce((a, c) => a + c.n, 0) / group.length);
  const near = group.filter((c) => Math.abs(c.cx - mx) < cellSize * 6.5 && Math.abs(c.cy - my) < cellSize * 6.5);
  if (near.length < 20) return null;
  const keep = new Set(near.map((c) => c.label));
  let tl, tr, br, bl;
  let minS = Infinity, maxS = -Infinity, minD = Infinity, maxD = -Infinity;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!keep.has(labels[y * w + x])) continue;
      const s = x + y, d = x - y;
      if (s < minS) { minS = s; tl = [x, y]; }
      if (s > maxS) { maxS = s; br = [x, y]; }
      if (d > maxD) { maxD = d; tr = [x, y]; }
      if (d < minD) { minD = d; bl = [x, y]; }
    }
  }
  return [tl, tr, br, bl];
}

/** Schiebt eine Seite (0 oben, 1 rechts, 2 unten, 3 links) um `ext` Zellen nach außen. */
function extendSide(corners, side, ext) {
  const H = homography([[0, 0], [9, 0], [9, 9], [0, 9]], corners);
  const q = [[0, 0], [9, 0], [9, 9], [0, 9]];
  if (side === 0) { q[0][1] -= ext; q[1][1] -= ext; }
  if (side === 1) { q[1][0] += ext; q[2][0] += ext; }
  if (side === 2) { q[2][1] += ext; q[3][1] += ext; }
  if (side === 3) { q[0][0] -= ext; q[3][0] -= ext; }
  return q.map(([u, v]) => applyH(H, u, v));
}

/**
 * Sucht das Sudoku-Gitter. Kandidaten sind große, ungefähr quadratische,
 * eher "dünne" Tinte-Bereiche (alle Gitterlinien hängen zusammen). Der
 * Kandidat, der am besten wie ein 9×9-Gitter aussieht, gewinnt.
 * Rückgabe: 4 Ecken [oben-links, oben-rechts, unten-rechts, unten-links] oder null.
 */
export function findGrid(gray) {
  const { width: w, height: h } = gray;
  const win = Math.max(15, (Math.min(w, h) / 25) | 1);
  const bin = threshold(gray, win, 0.12);
  const { labels, comps } = components(bin, 50);
  const imgArea = w * h;
  const cands = comps
    .filter((c) => {
      const bw = c.maxX - c.minX + 1, bh = c.maxY - c.minY + 1;
      const area = bw * bh, aspect = bw / bh;
      return area >= imgArea * 0.04 && aspect >= 0.5 && aspect <= 2 && c.n / area <= 0.6;
    })
    .sort((a, b) => (b.maxX - b.minX) * (b.maxY - b.minY) - (a.maxX - a.minX) * (a.maxY - a.minY))
    .slice(0, 4);
  const starts = cands.map((c) => extremeCorners(labels, w, c));
  const cellQuad = cellClusterCorners(bin);
  if (cellQuad) starts.push(cellQuad);
  if (!starts.length) return null;

  const thick = dilate(bin);
  let best = null;
  for (const corners of starts) {
    const side = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const sides = [side(corners[0], corners[1]), side(corners[1], corners[2]), side(corners[2], corners[3]), side(corners[3], corners[0])];
    if (Math.min(...sides) < Math.max(...sides) * 0.5) continue;
    const r = refineCorners(thick, corners);
    if (!best || r.score > best.score) best = r;
  }
  if (!best) return null;

  // Wurde eine Randreihe übersehen (z. B. weil eine fremde Linie sie
  // abschneidet), passt das Gitter schlecht. Dann jede Seite probeweise um
  // eine Zelle nach außen schieben und nochmal anpassen.
  for (let round = 0; round < 2 && best.score < 0.75; round++) {
    let improved = false;
    for (let side = 0; side < 4; side++) {
      for (const ext of [9 / 8, 1]) {
        const cand = extendSide(best.corners, side, ext);
        const r = refineCorners(thick, cand);
        if (r.score > best.score + 0.02) { best = r; improved = true; }
      }
    }
    if (!improved) break;
  }
  if (best.score < 0.35) return null;
  return best.corners;
}

/** Löst ein lineares Gleichungssystem (Gauß mit Pivotsuche). */
function solveLinear(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/** Homographie, die Punkte src[i] auf dst[i] abbildet (je 4 Punkte). */
export function homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const hm = solveLinear(A, b);
  return [...hm, 1];
}

export function applyH(H, x, y) {
  const d = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / d, (H[3] * x + H[4] * y + H[5]) / d];
}

/** Entzerrt das Viereck `corners` aus `gray` zu einem WARP×WARP-Quadrat. */
export function warp(gray, corners, size = WARP) {
  const dst = [[0, 0], [size, 0], [size, size], [0, size]];
  const H = homography(dst, corners); // Zielpixel → Quellpixel
  const { width: w, height: h, data } = gray;
  const out = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let [sx, sy] = applyH(H, x + 0.5, y + 0.5);
      sx -= 0.5; sy -= 0.5;
      const x0 = Math.floor(sx), y0 = Math.floor(sy);
      if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) { out[y * size + x] = 255; continue; }
      const fx = sx - x0, fy = sy - y0, i = y0 * w + x0;
      out[y * size + x] =
        data[i] * (1 - fx) * (1 - fy) + data[i + 1] * fx * (1 - fy) +
        data[i + w] * (1 - fx) * fy + data[i + w + 1] * fx * fy;
    }
  }
  return { width: size, height: size, data: out };
}

/**
 * Bereitet eine Ziffer als 28×28-Bild vor (wie MNIST: Ziffer in 20×20-Box,
 * zentriert). `mask` ist ein binäres Bild, `box` der Ausschnitt.
 */
function normalizeDigit(mask, mw, box) {
  const bw = box.maxX - box.minX + 1, bh = box.maxY - box.minY + 1;
  const s = 20 / Math.max(bw, bh);
  const tw = bw * s, th = bh * s;
  const ox = (DIGIT - tw) / 2, oy = (DIGIT - th) / 2;
  const out = new Float32Array(DIGIT * DIGIT);
  const SUB = 4; // Unterabtastung für weiche Kanten
  for (let y = 0; y < DIGIT; y++) {
    for (let x = 0; x < DIGIT; x++) {
      let acc = 0;
      for (let sy = 0; sy < SUB; sy++) {
        for (let sx = 0; sx < SUB; sx++) {
          const px = (x + (sx + 0.5) / SUB - ox) / s + box.minX;
          const py = (y + (sy + 0.5) / SUB - oy) / s + box.minY;
          const ix = Math.floor(px), iy = Math.floor(py);
          if (ix >= box.minX && ix <= box.maxX && iy >= box.minY && iy <= box.maxY && mask[iy * mw + ix]) acc++;
        }
      }
      out[y * DIGIT + x] = acc / (SUB * SUB);
    }
  }
  return out;
}

/**
 * Zerlegt das entzerrte Gitter in 81 Zellen. Für leere Zellen wird null
 * geliefert, sonst ein Float32Array(784) mit Werten 0..1 (1 = Tinte).
 */
export function extractCells(warped) {
  // Lokaler Schwellwert (gegen Schatten) und Kontrast je Zelle (gegen blasse,
  // unscharfe Fotos) werden kombiniert.
  const bin = threshold(warped, CELL + 1, 0.06);
  const sorted = Uint8Array.from(warped.data).sort();
  const pct = (arr, p) => arr[Math.min(arr.length - 1, Math.floor(p * arr.length))];
  const contrast = Math.max(20, pct(sorted, 0.75) - pct(sorted, 0.03));
  const cells = [];
  const m = Math.round(CELL * 0.1); // Rand weglassen (Gitterlinien)
  const inner = CELL - 2 * m;
  const vals = new Uint8Array(inner * inner);
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      for (let y = 0; y < inner; y++) {
        for (let x = 0; x < inner; x++) vals[y * inner + x] = warped.data[(r * CELL + m + y) * WARP + c * CELL + m + x];
      }
      const sv = Uint8Array.from(vals).sort();
      const paper = pct(sv, 0.7), dark = pct(sv, 0.01);
      if (paper - dark < contrast * 0.35) { cells.push(null); continue; } // leer
      const thr = paper - 0.45 * (paper - dark);
      const mask = new Uint8Array(inner * inner);
      for (let y = 0; y < inner; y++) {
        for (let x = 0; x < inner; x++) {
          const i = y * inner + x;
          mask[i] = vals[i] < thr && bin.data[(r * CELL + m + y) * WARP + c * CELL + m + x] ? 1 : 0;
        }
      }
      const { labels, comps } = components({ width: inner, height: inner, data: mask }, 4);
      let best = null;
      for (const k of comps) {
        const bh = k.maxY - k.minY + 1, bw = k.maxX - k.minX + 1;
        if (bh < inner * 0.35 || bh > inner * 0.98) continue; // zu klein oder Linie
        if (bw > inner * 0.95) continue; // horizontale Linie
        const atEdge = k.minX <= 1 || k.maxX >= inner - 2 || k.minY <= 1 || k.maxY >= inner - 2;
        if (atEdge && Math.min(bw, bh) < inner * 0.15) continue; // Rest einer Gitterlinie
        const dx = Math.abs(k.cx - inner / 2), dy = Math.abs(k.cy - inner / 2);
        if (dx > inner * 0.3 || dy > inner * 0.3) continue; // nicht mittig
        if (!best || k.n > best.n) best = k;
      }
      if (!best) { cells.push(null); continue; }
      // Kleine Bruchstücke derselben Ziffer (z. B. abgetrennter Bogen) mitnehmen
      const box = { minX: best.minX, minY: best.minY, maxX: best.maxX, maxY: best.maxY };
      const keep = new Set([best.label]);
      for (const k of comps) {
        if (k === best) continue;
        const near = k.minX >= box.minX - 3 && k.maxX <= box.maxX + 3 && k.minY >= box.minY - 3 && k.maxY <= box.maxY + 3;
        if (near) keep.add(k.label);
      }
      const digitMask = new Uint8Array(inner * inner);
      for (let i = 0; i < digitMask.length; i++) if (keep.has(labels[i])) digitMask[i] = 1;
      cells.push(normalizeDigit(digitMask, inner, box));
    }
  }
  return cells;
}

/** Komplette Pipeline: Graustufenbild → { corners, warped, cells } oder null. */
export function scan(gray, maxSide = 800) {
  const { img: small, scale } = downscale(gray, maxSide);
  const c = findGrid(small);
  if (!c) return null;
  const corners = c.map(([x, y]) => [(x + 0.5) * scale - 0.5, (y + 0.5) * scale - 0.5]);
  const warped = warp(gray, corners);
  const cells = extractCells(warped);
  return { corners, warped, cells };
}
