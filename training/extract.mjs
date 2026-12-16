// Lässt die echte App-Bildverarbeitung (js/vision.js) über die künstlichen
// Fotos laufen und speichert die ausgeschnittenen Ziffern als Trainingsdaten.
// So sieht die KI beim Training genau das, was sie später in der App sieht.
//
// Aufruf: node extract.mjs <ordner> <ausgabe.bin>
// Format: je Ziffer 1 Byte Label (1..9) + 784 Bytes Bild (0..255)

import fs from "node:fs";
import path from "node:path";
import { scan } from "../js/vision.js";

export function readPGM(file) {
  const buf = fs.readFileSync(file);
  let pos = 0;
  const tokens = [];
  while (tokens.length < 4) {
    while (/\s/.test(String.fromCharCode(buf[pos]))) pos++;
    if (buf[pos] === 35) { while (buf[pos] !== 10) pos++; continue; }
    let t = "";
    while (!/\s/.test(String.fromCharCode(buf[pos]))) t += String.fromCharCode(buf[pos++]);
    tokens.push(t);
  }
  pos++;
  const [magic, w, h] = [tokens[0], Number(tokens[1]), Number(tokens[2])];
  if (magic !== "P5") throw new Error("Nur P5-PGM wird unterstützt");
  return { width: w, height: h, data: new Uint8Array(buf.subarray(pos, pos + w * h)) };
}

function main() {
  const [dir, outFile] = process.argv.slice(2);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".pgm")).sort();
  const chunks = [];
  const stats = { images: 0, gridFound: 0, cornerOk: 0, digits: 0, missed: 0, falsePos: 0, empties: 0 };
  for (const f of files) {
    const meta = JSON.parse(fs.readFileSync(path.join(dir, f.replace(".pgm", ".json")), "utf8"));
    const gray = readPGM(path.join(dir, f));
    stats.images++;
    const res = scan(gray);
    if (!res) continue;
    stats.gridFound++;
    const err = Math.max(...res.corners.map((c, i) => Math.hypot(c[0] - meta.corners[i][0], c[1] - meta.corners[i][1])));
    const gridSize = Math.hypot(meta.corners[0][0] - meta.corners[2][0], meta.corners[0][1] - meta.corners[2][1]) / Math.SQRT2;
    if (err > gridSize / 9 / 3) continue; // Ecken mehr als 1/3 Zelle daneben: Bild verwerfen
    stats.cornerOk++;
    res.cells.forEach((cell, i) => {
      const label = meta.grid[i];
      if (label) stats.digits++; else stats.empties++;
      if (label && !cell) stats.missed++;
      if (!label && cell) stats.falsePos++;
      if (label && cell) {
        const rec = Buffer.alloc(785);
        rec[0] = label;
        for (let k = 0; k < 784; k++) rec[k + 1] = Math.round(cell[k] * 255);
        chunks.push(rec);
      }
    });
  }
  fs.writeFileSync(outFile, Buffer.concat(chunks));
  console.log(JSON.stringify(stats));
}

if (import.meta.url === `file://${process.argv[1]}`) main();
