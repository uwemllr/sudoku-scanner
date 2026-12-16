import { test } from "node:test";
import assert from "node:assert/strict";
import { solve, hint, findConflicts, parseGrid } from "../js/solver.js";

const EASY = parseGrid(
  "530070000600195000098000060800060003400803001700020006060000280000419005000080079"
);
const EASY_SOLUTION = parseGrid(
  "534678912672195348198342567859761423426853791713924856961537284287419635345286179"
);
// "Arto Inkala" – gilt als eines der schwersten Sudokus
const HARD = parseGrid(
  "800000000003600000070090200050007000000045700000100030001000068008500010090000400"
);

function isValidSolution(g) {
  for (let k = 0; k < 9; k++) {
    const r = new Set(), c = new Set(), b = new Set();
    for (let j = 0; j < 9; j++) {
      r.add(g[k * 9 + j]);
      c.add(g[j * 9 + k]);
      b.add(g[(Math.floor(k / 3) * 3 + Math.floor(j / 3)) * 9 + (k % 3) * 3 + (j % 3)]);
    }
    if (r.size !== 9 || c.size !== 9 || b.size !== 9 || r.has(0)) return false;
  }
  return true;
}

test("löst ein leichtes Sudoku korrekt", () => {
  const res = solve(EASY);
  assert.equal(res.status, "solved");
  assert.deepEqual(res.solution, EASY_SOLUTION);
});

test("löst ein sehr schweres Sudoku schnell", () => {
  const t = performance.now();
  const res = solve(HARD);
  assert.equal(res.status, "solved");
  assert.ok(isValidSolution(res.solution));
  for (let i = 0; i < 81; i++) if (HARD[i]) assert.equal(res.solution[i], HARD[i]);
  assert.ok(performance.now() - t < 2000);
});

test("erkennt mehrdeutige Sudokus", () => {
  const empty = new Array(81).fill(0);
  assert.equal(solve(empty).status, "multiple");
});

test("erkennt Widersprüche in den Vorgaben", () => {
  const g = EASY.slice();
  g[2] = 5; // zweite 5 in Zeile 1
  assert.deepEqual(findConflicts(g), [0, 2]);
  assert.equal(solve(g).status, "invalid");
});

test("erkennt unlösbare Sudokus ohne direkten Widerspruch", () => {
  const g = new Array(81).fill(0);
  // Zelle 0 hat keine Möglichkeit: 1-8 in Zeile, 9 in Spalte
  for (let c = 1; c <= 8; c++) g[c] = c;
  g[9 * 4] = 9;
  assert.equal(solve(g).status, "unsolvable");
});

test("Tipp liefert eine richtige Ziffer", () => {
  let g = EASY.slice();
  // Mit Tipps allein bis zum Ende lösen
  for (let n = 0; n < 81; n++) {
    const h = hint(g, EASY_SOLUTION);
    if (!h) break;
    assert.equal(h.value, EASY_SOLUTION[h.index]);
    g[h.index] = h.value;
  }
  assert.deepEqual(g, EASY_SOLUTION);
});

test("Tipp funktioniert auch beim schweren Sudoku", () => {
  const sol = solve(HARD).solution;
  const g = HARD.slice();
  for (let n = 0; n < 81; n++) {
    const h = hint(g, sol);
    if (!h) break;
    assert.equal(h.value, sol[h.index]);
    g[h.index] = h.value;
  }
  assert.deepEqual(g, sol);
});
