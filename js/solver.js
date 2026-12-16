// Sudoku-Löser: Bitmasken + Backtracking mit "wenigste Kandidaten zuerst".
// Ein Gitter ist ein Array mit 81 Zahlen (0 = leer), zeilenweise.

const ALL = 0x3fe; // Bits 1..9

const ROW = [], COL = [], BOX = [], PEERS = [];
for (let i = 0; i < 81; i++) {
  ROW[i] = Math.floor(i / 9);
  COL[i] = i % 9;
  BOX[i] = Math.floor(ROW[i] / 3) * 3 + Math.floor(COL[i] / 3);
}
for (let i = 0; i < 81; i++) {
  const p = [];
  for (let j = 0; j < 81; j++) {
    if (j !== i && (ROW[j] === ROW[i] || COL[j] === COL[i] || BOX[j] === BOX[i])) p.push(j);
  }
  PEERS[i] = p;
}

// Die 27 Einheiten (9 Zeilen, 9 Spalten, 9 Blöcke) als Listen von Zellindizes.
const UNITS = [];
for (let k = 0; k < 9; k++) {
  UNITS.push([...Array(81).keys()].filter((i) => ROW[i] === k));
  UNITS.push([...Array(81).keys()].filter((i) => COL[i] === k));
  UNITS.push([...Array(81).keys()].filter((i) => BOX[i] === k));
}

function popcount(x) {
  let c = 0;
  while (x) { x &= x - 1; c++; }
  return c;
}

function bitToDigit(b) {
  return 31 - Math.clz32(b);
}

/** Liefert die Indizes aller Zellen, deren Ziffer einer anderen in Zeile/Spalte/Block widerspricht. */
export function findConflicts(grid) {
  const bad = new Set();
  for (let i = 0; i < 81; i++) {
    if (!grid[i]) continue;
    for (const j of PEERS[i]) {
      if (grid[j] === grid[i]) { bad.add(i); bad.add(j); }
    }
  }
  return [...bad].sort((a, b) => a - b);
}

/** Mögliche Ziffern (Bitmaske) für jede leere Zelle; 0 für gefüllte Zellen. */
export function candidates(grid) {
  const out = new Array(81).fill(0);
  for (let i = 0; i < 81; i++) {
    if (grid[i]) continue;
    let m = ALL;
    for (const j of PEERS[i]) if (grid[j]) m &= ~(1 << grid[j]);
    out[i] = m;
  }
  return out;
}

/**
 * Löst das Sudoku. Sucht höchstens `maxSolutions` Lösungen (Standard 2, um
 * Mehrdeutigkeit zu erkennen). Rückgabe: { status, solution, count }
 * status: "solved" | "multiple" | "unsolvable" | "invalid"
 */
export function solve(input, maxSolutions = 2) {
  if (!Array.isArray(input) || input.length !== 81) return { status: "invalid", solution: null, count: 0 };
  if (findConflicts(input).length) return { status: "invalid", solution: null, count: 0 };

  const g = input.slice();
  const rows = new Array(9).fill(0), cols = new Array(9).fill(0), boxes = new Array(9).fill(0);
  for (let i = 0; i < 81; i++) {
    if (g[i]) {
      const b = 1 << g[i];
      rows[ROW[i]] |= b; cols[COL[i]] |= b; boxes[BOX[i]] |= b;
    }
  }

  let count = 0, first = null, steps = 0;
  const STEP_LIMIT = 5_000_000;

  function search() {
    if (++steps > STEP_LIMIT) return true;
    let best = -1, bestMask = 0, bestCount = 10;
    for (let i = 0; i < 81; i++) {
      if (g[i]) continue;
      const m = ALL & ~(rows[ROW[i]] | cols[COL[i]] | boxes[BOX[i]]);
      const c = popcount(m);
      if (c < bestCount) {
        best = i; bestMask = m; bestCount = c;
        if (c <= 1) break;
      }
    }
    if (best === -1) {
      count++;
      if (!first) first = g.slice();
      return count >= maxSolutions;
    }
    if (bestCount === 0) return false;
    let m = bestMask;
    const r = ROW[best], c = COL[best], bx = BOX[best];
    while (m) {
      const bit = m & -m;
      m ^= bit;
      g[best] = bitToDigit(bit);
      rows[r] |= bit; cols[c] |= bit; boxes[bx] |= bit;
      const stop = search();
      rows[r] ^= bit; cols[c] ^= bit; boxes[bx] ^= bit;
      g[best] = 0;
      if (stop) return true;
    }
    return false;
  }

  search();
  if (count === 0) return { status: "unsolvable", solution: null, count: 0 };
  return { status: count > 1 ? "multiple" : "solved", solution: first, count };
}

/**
 * Gibt einen Tipp für das nächste Feld: bevorzugt Felder, die sich logisch
 * eindeutig ergeben (nur eine mögliche Ziffer / Ziffer passt nur an eine Stelle).
 * Rückgabe: { index, value, reason } oder null, wenn nichts mehr fehlt.
 */
export function hint(grid, solution) {
  const cand = candidates(grid);

  // 1) Nur eine Ziffer möglich ("Naked Single")
  for (let i = 0; i < 81; i++) {
    if (!grid[i] && popcount(cand[i]) === 1) {
      return { index: i, value: bitToDigit(cand[i]), reason: "single" };
    }
  }
  // 2) Ziffer passt in einer Zeile/Spalte/Block nur an eine Stelle ("Hidden Single")
  for (const unit of UNITS) {
    for (let d = 1; d <= 9; d++) {
      const bit = 1 << d;
      if (unit.some((i) => grid[i] === d)) continue;
      const spots = unit.filter((i) => !grid[i] && cand[i] & bit);
      if (spots.length === 1) {
        const unitType = ROW[unit[0]] === ROW[unit[8]] ? "row" : COL[unit[0]] === COL[unit[8]] ? "col" : "box";
        return { index: spots[0], value: d, reason: unitType };
      }
    }
  }
  // 3) Kein einfacher Schritt: Feld mit den wenigsten Möglichkeiten aus der Lösung nehmen
  if (!solution) return null;
  let best = -1, bestCount = 10;
  for (let i = 0; i < 81; i++) {
    if (!grid[i]) {
      const c = popcount(cand[i]);
      if (c < bestCount) { best = i; bestCount = c; }
    }
  }
  return best === -1 ? null : { index: best, value: solution[best], reason: "hard" };
}

export function parseGrid(str) {
  const cells = str.replace(/[^0-9.]/g, "").split("").map((ch) => (ch === "." ? 0 : Number(ch)));
  if (cells.length !== 81) throw new Error(`Erwartet 81 Zellen, gefunden ${cells.length}`);
  return cells;
}
