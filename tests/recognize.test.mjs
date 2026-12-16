import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { readPGM } from "../training/extract.mjs";
import { parseWeights } from "../js/digits.js";
import { recognize } from "../js/recognize.js";
import { parseGrid, solve } from "../js/solver.js";

const model = parseWeights(new Uint8Array(fs.readFileSync(new URL("../model/digits.bin", import.meta.url))).buffer);
const EXPECTED = parseGrid("530070000600195000098000060800060003400803001700020006060000280000419005000080079");

for (const name of ["foto1", "foto2"]) {
  test(`liest das Sudoku aus ${name} fehlerfrei`, () => {
    const gray = readPGM(new URL(`./fixtures/${name}.pgm`, import.meta.url));
    const res = recognize(gray, model);
    assert.ok(res, "Gitter nicht gefunden");
    assert.deepEqual(res.grid, EXPECTED);
    assert.equal(solve(res.grid).status, "solved");
  });
}

test("liefert null, wenn kein Sudoku im Bild ist", () => {
  const w = 400, h = 300;
  const data = new Uint8Array(w * h).fill(200);
  assert.equal(recognize({ width: w, height: h, data }, model), null);
});
