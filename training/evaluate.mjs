// Misst die Gesamtgenauigkeit: Wie viele Fotos werden komplett richtig gelesen?
// Aufruf: node evaluate.mjs <ordner>
import fs from "node:fs";
import path from "node:path";
import { recognize } from "../js/recognize.js";
import { parseWeights } from "../js/digits.js";
import { readPGM } from "./extract.mjs";

const dir = process.argv[2];
const w = parseWeights(new Uint8Array(fs.readFileSync(new URL("../model/digits.bin", import.meta.url))).buffer);
let repaired = 0, images = 0, noGrid = 0, perfect = 0, oneErr = 0, cellErr = 0;
const bad = [];
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".pgm")).sort()) {
  const meta = JSON.parse(fs.readFileSync(path.join(dir, f.replace(".pgm", ".json")), "utf8"));
  images++;
  const res = recognize(readPGM(path.join(dir, f)), w);
  if (!res) { noGrid++; bad.push(f + " kein Gitter"); continue; }
  const grid = res.grid;
  if (res.corrected.length) repaired++;
  const errs = grid.filter((v, i) => v !== meta.grid[i]).length;
  cellErr += errs;
  if (errs === 0) perfect++; else if (errs === 1) oneErr++;
  if (errs) bad.push(`${f} ${errs} Fehler`);
}
console.log(`Bilder: ${images}, kein Gitter: ${noGrid}, fehlerfrei: ${perfect} (${(100 * perfect / images).toFixed(1)} %), genau 1 Fehler: ${oneErr}, Zellfehler gesamt: ${cellErr}, automatisch korrigiert: ${repaired}`);
if (process.env.VERBOSE) console.log(bad.join("\n"));
