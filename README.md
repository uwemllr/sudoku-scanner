# Sudoku-Scanner

Web-App fürs Handy: Sudoku fotografieren, Ziffern werden erkannt, dann Lösung oder Schritt-für-Schritt-Tipps anzeigen. Läuft komplett im Browser, auch offline, und lässt sich auf Android über „Zum Startbildschirm hinzufügen“ wie eine App installieren. Fotos verlassen das Handy nicht.

## So funktioniert es

1. **Gitter finden** (`js/vision.js`): Foto in Graustufen, adaptiver Schwellwert, größter gitterförmiger Bereich bzw. Gruppe gleich großer Kästchen. Die Ecken werden so lange verschoben, bis die 10×10 Gitterlinien am besten passen. Dann wird das Gitter perspektivisch entzerrt.
2. **Ziffern erkennen** (`js/digits.js`): Jede Zelle wird auf Tinte geprüft. Ziffern gehen als 28×28-Bild in ein kleines neuronales Netz (≈100 000 Gewichte, `model/digits.bin`).
3. **Automatisch korrigieren** (`js/recognize.js`): Widerspricht sich das Ergebnis, werden für die unsichersten Ziffern die zweitbesten Vermutungen probiert.
4. **Neue Sudokus** (`js/generator.js`): zufällige, eindeutig lösbare Rätsel in Leicht, Mittel und Schwer (Schwer braucht mehr als einfache Schritte).
5. **Lösen und Tipps** (`js/solver.js`): Backtracking mit Bitmasken; Tipps erklären einfache Schritte („In dieser Zeile passt die 5 nur noch hier“).

## Entwickeln

```bash
npm test        # Tests (Node 20+)
npm start       # lokaler Server auf http://localhost:8080
```

## Ziffern-KI neu trainieren

Die Trainingsdaten sind künstlich erzeugte „Fotos“ von Sudokus (verschiedene Schriften, Perspektive, Licht, Unschärfe, JPEG). Die Ziffern werden mit genau der Bildverarbeitung der App ausgeschnitten.

```bash
python training/synth.py data/train 2000 --seed 1     # Bilder erzeugen (Pillow, numpy)
python training/synth.py data/val 300 --val --seed 9  # andere Schriften zur Kontrolle
node training/extract.mjs data/train data/train.bin
node training/extract.mjs data/val data/val.bin
python training/train.py model-out data/train.bin --val data/val.bin   # PyTorch
cp model-out/digits.bin model/
node training/evaluate.mjs data/val
```
