// Erzeugt zufällige, eindeutig lösbare Sudokus in drei Schwierigkeitsgraden.
//
// Schwierigkeit:
//  - leicht: viele Vorgaben, nur mit einfachen Schritten lösbar
//  - mittel: weniger Vorgaben, aber weiterhin nur mit einfachen Schritten lösbar
//  - schwer: wenige Vorgaben, einfache Schritte reichen allein nicht aus

import { solve, hint } from "./solver.js";

export const LEVELS = {
  leicht: { label: "Leicht", minGivens: 38, needsAdvanced: false },
  mittel: { label: "Mittel", minGivens: 30, needsAdvanced: false },
  schwer: { label: "Schwer", minGivens: 22, needsAdvanced: true },
};

function shuffle(arr, rnd) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Zufällig ausgefülltes, gültiges Gitter (Backtracking mit zufälliger Ziffernfolge). */
export function randomSolution(rnd = Math.random) {
  const g = new Array(81).fill(0);
  const ok = (i, d) => {
    const r = Math.floor(i / 9), c = i % 9, br = r - (r % 3), bc = c - (c % 3);
    for (let k = 0; k < 9; k++) {
      if (g[r * 9 + k] === d || g[k * 9 + c] === d) return false;
      if (g[(br + Math.floor(k / 3)) * 9 + bc + (k % 3)] === d) return false;
    }
    return true;
  };
  const fill = (i) => {
    if (i === 81) return true;
    for (const d of shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9], rnd)) {
      if (ok(i, d)) {
        g[i] = d;
        if (fill(i + 1)) return true;
      }
    }
    g[i] = 0;
    return false;
  };
  fill(0);
  return g;
}

/** Lässt sich das Sudoku allein mit einfachen Schritten (Singles) lösen? */
export function solvableWithSingles(grid) {
  const g = grid.slice();
  for (;;) {
    const h = hint(g, null);
    if (!h) break;
    g[h.index] = h.value;
  }
  return g.every(Boolean);
}

/**
 * Erzeugt ein Sudoku. Rückgabe: { puzzle, solution, level, givens }
 * `rnd` kann für reproduzierbare Tests ersetzt werden.
 */
export function generate(level = "mittel", rnd = Math.random) {
  const cfg = LEVELS[level] ?? LEVELS.mittel;
  let fallback = null;
  for (let attempt = 0; attempt < 30; attempt++) {
    const solution = randomSolution(rnd);
    const puzzle = solution.slice();
    let givens = 81;
    // Symmetrisch Paare entfernen (sieht aus wie in Rätselheften)
    for (const i of shuffle([...Array(41).keys()], rnd)) {
      if (givens <= cfg.minGivens) break;
      const j = 80 - i;
      const backup = [puzzle[i], puzzle[j]];
      puzzle[i] = 0; puzzle[j] = 0;
      const removed = i === j ? 1 : 2;
      const unique = solve(puzzle).status === "solved";
      const easyEnough = cfg.needsAdvanced || solvableWithSingles(puzzle);
      if (unique && easyEnough && givens - removed >= cfg.minGivens - 1) {
        givens -= removed;
      } else {
        puzzle[i] = backup[0]; puzzle[j] = backup[1];
      }
    }
    const result = { puzzle, solution, level, givens };
    if (cfg.needsAdvanced && solvableWithSingles(puzzle)) {
      fallback ??= result;
      continue; // zu leicht für "schwer", nochmal versuchen
    }
    return result;
  }
  return fallback;
}
