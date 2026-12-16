// Verbindet Bildverarbeitung, Ziffern-KI und Löser:
// Foto → erkanntes Gitter, bei Bedarf automatisch korrigiert.

import { scan } from "./vision.js";
import { classify } from "./digits.js";
import { solve } from "./solver.js";

export const UNSURE = 0.85; // darunter wird eine Ziffer zur Kontrolle markiert

/**
 * Erkennt das Sudoku in einem Graustufenbild.
 * Rückgabe: null (kein Gitter gefunden) oder
 * { grid, confidence, corners, warped, corrected: [Zellindizes], status }
 */
export function recognize(gray, model) {
  const res = scan(gray);
  if (!res) return null;
  const grid = new Array(81).fill(0);
  const confidence = new Array(81).fill(1);
  const second = new Array(81).fill(0);
  res.cells.forEach((cell, i) => {
    if (!cell) return;
    const c = classify(model, cell);
    grid[i] = c.digit;
    confidence[i] = c.confidence;
    second[i] = c.second;
  });
  const repaired = repair(grid, confidence, second);
  return { ...repaired, confidence, corners: res.corners, warped: res.warped };
}

/**
 * Ist das erkannte Sudoku widersprüchlich oder unlösbar, liegt meist eine
 * Ziffer falsch. Dann probieren wir für die unsichersten Ziffern die
 * zweitbeste Vermutung (oder "leer") und nehmen die erste Variante, die
 * eindeutig lösbar ist.
 */
export function repair(grid, confidence, second) {
  const first = solve(grid);
  if (first.status === "solved") return { grid, corrected: [], status: "solved" };
  // Mehrdeutig heißt meist: eine Ziffer wurde übersehen. Das kann nur der Mensch ergänzen.
  if (first.status === "multiple") return { grid, corrected: [], status: "multiple" };

  const suspects = grid
    .map((v, i) => ({ i, v, c: confidence[i] }))
    .filter((x) => x.v)
    .sort((a, b) => a.c - b.c)
    .slice(0, 8);

  const options = (x) => [second[x.i], 0].filter((d) => d !== x.v);
  // Eine Ziffer ändern
  for (const s of suspects) {
    for (const d of options(s)) {
      const g = grid.slice();
      g[s.i] = d;
      if (solve(g).status === "solved") return { grid: g, corrected: [s.i], status: "solved" };
    }
  }
  // Zwei Ziffern ändern
  for (let a = 0; a < suspects.length; a++) {
    for (let b = a + 1; b < suspects.length; b++) {
      for (const da of options(suspects[a])) {
        for (const db of options(suspects[b])) {
          const g = grid.slice();
          g[suspects[a].i] = da;
          g[suspects[b].i] = db;
          if (solve(g).status === "solved") return { grid: g, corrected: [suspects[a].i, suspects[b].i], status: "solved" };
        }
      }
    }
  }
  return { grid, corrected: [], status: first.status };
}
