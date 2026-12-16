import { test } from "node:test";
import assert from "node:assert/strict";
import { generate, solvableWithSingles, LEVELS } from "../js/generator.js";
import { solve } from "../js/solver.js";

// Einfacher reproduzierbarer Zufallsgenerator
function seeded(seed) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}

for (const level of Object.keys(LEVELS)) {
  test(`erzeugt eindeutig lösbare Sudokus: ${level}`, () => {
    for (let s = 1; s <= 5; s++) {
      const t = performance.now();
      const { puzzle, solution, givens } = generate(level, seeded(s));
      const res = solve(puzzle);
      assert.equal(res.status, "solved");
      assert.deepEqual(res.solution, solution);
      assert.equal(puzzle.filter(Boolean).length, givens);
      for (let i = 0; i < 81; i++) if (puzzle[i]) assert.equal(puzzle[i], solution[i]);
      if (level !== "schwer") assert.ok(solvableWithSingles(puzzle));
      assert.ok(performance.now() - t < 3000, "zu langsam");
    }
  });
}

test("Schwierigkeitsgrade unterscheiden sich in der Anzahl der Vorgaben", () => {
  const avg = (level) => {
    let sum = 0;
    for (let s = 1; s <= 5; s++) sum += generate(level, seeded(100 + s)).givens;
    return sum / 5;
  };
  const [l, m, h] = [avg("leicht"), avg("mittel"), avg("schwer")];
  assert.ok(l > m && m > h, `leicht ${l}, mittel ${m}, schwer ${h}`);
});

test("schwere Sudokus brauchen mehr als einfache Schritte", () => {
  let advanced = 0;
  for (let s = 1; s <= 5; s++) if (!solvableWithSingles(generate("schwer", seeded(200 + s)).puzzle)) advanced++;
  assert.ok(advanced >= 4, `nur ${advanced} von 5 wirklich schwer`);
});
