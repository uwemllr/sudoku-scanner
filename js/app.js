import { solve, hint, findConflicts } from "./solver.js";
import { toGray } from "./vision.js";
import { loadModel } from "./digits.js";
import { recognize, UNSURE } from "./recognize.js";
import { generate, LEVELS } from "./generator.js";

const $ = (id) => document.getElementById(id);
const screens = ["start", "busy", "board-screen"];
function show(id) {
  for (const s of screens) $(s).hidden = s !== id;
}

const state = {
  givens: new Array(81).fill(0), // Vorgaben (erkannt, eingetippt oder erzeugt)
  entries: new Array(81).fill(0), // Ziffern im Spielmodus
  kind: new Array(81).fill(""), // Herkunft der Einträge: "user" | "hint" | "sol"
  unsure: new Set(),
  corrected: new Set(),
  mode: "edit", // "edit" = Vorgaben prüfen/eintippen, "play" = selbst lösen, Tipps, Lösung
  source: "manual", // "scan" | "manual" | "generated"
  selected: -1,
  hintCell: -1,
  hintReason: null,
  solution: null,
  ambiguous: false,
};

let modelPromise = null;
const getModel = () => (modelPromise ??= loadModel());

// ---------- Gitter zeichnen ----------

const board = $("board");
const cells = [];
for (let i = 0; i < 81; i++) {
  const b = document.createElement("button");
  b.className = "cell";
  const r = Math.floor(i / 9), c = i % 9;
  b.setAttribute("role", "gridcell");
  b.setAttribute("aria-label", `Zeile ${r + 1}, Spalte ${c + 1}`);
  b.addEventListener("click", () => onCell(i));
  board.appendChild(b);
  cells.push(b);
}

function sameUnit(a, b) {
  const ra = Math.floor(a / 9), ca = a % 9, rb = Math.floor(b / 9), cb = b % 9;
  const ba = Math.floor(ra / 3) * 3 + Math.floor(ca / 3), bb = Math.floor(rb / 3) * 3 + Math.floor(cb / 3);
  return { row: ra === rb, col: ca === cb, box: ba === bb };
}

const isWrong = (i) => state.mode === "play" && state.solution && state.entries[i] && state.entries[i] !== state.solution[i];

function render() {
  const conflicts = new Set(findConflicts(state.givens));
  for (let i = 0; i < 81; i++) {
    const el = cells[i];
    const r = Math.floor(i / 9), c = i % 9;
    const cls = ["cell"];
    if (c % 3 === 2 && c < 8) cls.push("br");
    if (r % 3 === 2 && r < 8) cls.push("bb");
    const g = state.givens[i], e = state.mode === "play" ? state.entries[i] : 0;
    el.textContent = g || e || "";
    if (g) {
      cls.push("given");
      if (state.mode === "edit" && (state.unsure.has(i) || state.corrected.has(i))) cls.push("unsure");
      if (conflicts.has(i)) cls.push("conflict");
    } else if (e) {
      cls.push(isWrong(i) ? "wrong" : state.kind[i] === "user" ? "user" : "solved");
    }
    if (i === state.selected) cls.push("selected");
    if (i === state.hintCell) cls.push("hinted");
    else if (state.hintCell >= 0) {
      const u = sameUnit(i, state.hintCell);
      const why = state.hintReason;
      if ((why === "row" && u.row) || (why === "col" && u.col) || (why === "box" && u.box)) cls.push("unit");
    }
    el.className = cls.join(" ");
  }
  $("pad").hidden = state.selected < 0;
  $("edit").hidden = state.mode !== "play" || state.source === "generated";
  $("play").hidden = state.mode !== "edit";
  $("photo-box").hidden = state.source !== "scan";
  for (const el of document.querySelectorAll("[data-scan]")) el.hidden = state.source !== "scan";
}

function setMessage(text, kind = "") {
  const m = $("message");
  m.textContent = text;
  m.className = "message " + kind;
}

// ---------- Bedienung ----------

function onCell(i) {
  if (state.mode === "play" && state.givens[i]) return; // Vorgaben sind fest
  state.selected = state.selected === i ? -1 : i;
  state.hintCell = -1;
  render();
}

for (const b of $("pad").querySelectorAll("button")) {
  b.addEventListener("click", () => {
    const i = state.selected;
    if (i < 0) return;
    const n = Number(b.dataset.n);
    if (state.mode === "edit") {
      state.givens[i] = n;
      state.unsure.delete(i);
      state.corrected.delete(i);
      state.solution = null;
      state.selected = i < 80 ? i + 1 : -1; // Weiter zur nächsten Zelle
      checkGrid();
    } else {
      state.entries[i] = n;
      state.kind[i] = n ? "user" : "";
      state.hintCell = -1;
      if (n && n !== state.solution[i]) setMessage(`Die ${n} passt hier nicht.`, "error");
      else checkDone();
    }
    render();
  });
}

function checkGrid() {
  const conflicts = findConflicts(state.givens);
  const count = state.givens.filter(Boolean).length;
  if (conflicts.length) setMessage("Rot markierte Ziffern widersprechen sich. Bitte prüfen.", "error");
  else if (state.unsure.size || state.corrected.size) setMessage("Bitte die gelb markierten Ziffern mit dem Foto vergleichen. Zum Ändern das Feld antippen.", "warn");
  else if (count < 17) setMessage(`${count} Ziffern eingetragen. Feld antippen, dann Ziffer wählen.`);
  else setMessage("Alles bereit. Selbst lösen, Tipp oder Lösung?", "ok");
}

function checkDone() {
  const done = state.givens.every((g, i) => g || state.entries[i] === state.solution[i]);
  if (done) {
    const helped = state.kind.some((k) => k === "hint" || k === "sol");
    setMessage(helped ? "Fertig! Alle Felder sind ausgefüllt." : "Geschafft! Du hast das Sudoku gelöst. 🎉", "ok");
  } else {
    const left = state.givens.filter((g, i) => !g && state.entries[i] !== state.solution[i]).length;
    setMessage(`Noch ${left} Felder offen.${ambiguousNote()}`, state.ambiguous ? "warn" : "");
  }
  return done;
}

const ambiguousNote = () => (state.ambiguous ? " Achtung: Es gibt mehrere Lösungen, wahrscheinlich fehlt eine Vorgabe." : "");

/** Wechselt in den Spielmodus. Gibt false zurück, wenn das Sudoku nicht lösbar ist. */
function startPlay() {
  if (state.mode === "play") return true;
  const res = solve(state.givens);
  if (res.status !== "solved" && res.status !== "multiple") {
    const texts = {
      invalid: "Die Ziffern widersprechen sich. Bitte die rot markierten Felder prüfen.",
      unsolvable: "Dieses Sudoku hat keine Lösung. Wahrscheinlich wurde eine Ziffer falsch gelesen.",
    };
    setMessage(texts[res.status], "error");
    render();
    return false;
  }
  state.solution = res.solution;
  state.ambiguous = res.status === "multiple";
  state.mode = "play";
  state.selected = -1;
  state.entries.fill(0);
  state.kind.fill("");
  return true;
}

$("play").addEventListener("click", () => {
  if (!startPlay()) return;
  setMessage(`Los geht's! Feld antippen, dann Ziffer wählen.${ambiguousNote()}`, state.ambiguous ? "warn" : "");
  render();
});

$("solve").addEventListener("click", () => {
  if (!startPlay()) return;
  state.selected = -1;
  state.hintCell = -1;
  for (let i = 0; i < 81; i++) {
    if (!state.givens[i] && state.entries[i] !== state.solution[i]) {
      state.entries[i] = state.solution[i];
      state.kind[i] = "sol";
    }
  }
  if (state.ambiguous) setMessage("Achtung: Mit diesen Ziffern gibt es mehrere Lösungen, hier ist eine davon. Wahrscheinlich fehlt eine Ziffer. Vergleiche mit dem Foto.", "warn");
  else setMessage("Gelöst! Die blauen Ziffern sind die Lösung.", "ok");
  render();
});

const REASONS = {
  single: (d) => `In dieses Feld passt nur noch die ${d}.`,
  row: (d) => `In dieser Zeile passt die ${d} nur noch hier.`,
  col: (d) => `In dieser Spalte passt die ${d} nur noch hier.`,
  box: (d) => `In diesem 3×3-Block passt die ${d} nur noch hier.`,
  hard: (d) => `Hier hilft nur Ausprobieren: In dieses Feld gehört die ${d}.`,
};

$("hint").addEventListener("click", () => {
  if (!startPlay()) return;
  state.selected = -1;
  // Zuerst auf falsche eigene Ziffern hinweisen
  const wrong = state.entries.findIndex((e, i) => e && e !== state.solution[i]);
  if (wrong >= 0) {
    state.hintCell = wrong;
    state.hintReason = null;
    setMessage(`In diesem Feld steht eine falsche Ziffer. Richtig ist die ${state.solution[wrong]}.`, "error");
    state.entries[wrong] = state.solution[wrong];
    state.kind[wrong] = "hint";
    render();
    return;
  }
  const current = state.givens.map((g, i) => g || state.entries[i]);
  const h = hint(current, state.solution);
  if (!h) {
    state.hintCell = -1;
    checkDone();
    render();
    return;
  }
  state.entries[h.index] = h.value;
  state.kind[h.index] = "hint";
  state.hintCell = h.index;
  state.hintReason = h.reason;
  setMessage(REASONS[h.reason](h.value) + ambiguousNote(), state.ambiguous ? "warn" : "ok");
  render();
});

$("edit").addEventListener("click", () => {
  state.mode = "edit";
  state.entries.fill(0);
  state.kind.fill("");
  state.hintCell = -1;
  state.selected = -1;
  state.solution = null;
  checkGrid();
  render();
});

$("restart").addEventListener("click", () => {
  reset();
  show("start");
});

$("manual").addEventListener("click", () => {
  reset();
  state.source = "manual";
  state.selected = 0;
  show("board-screen");
  setMessage("Feld antippen, dann Ziffer wählen. Leere Felder einfach überspringen.");
  render();
});

for (const b of document.querySelectorAll(".level")) {
  b.addEventListener("click", () => {
    reset();
    const level = b.dataset.level;
    const { puzzle, solution, givens } = generate(level);
    state.source = "generated";
    state.givens = puzzle;
    state.solution = solution;
    state.mode = "play";
    show("board-screen");
    setMessage(`Neues Sudoku (${LEVELS[level].label}, ${givens} Vorgaben). Feld antippen, dann Ziffer wählen.`);
    render();
  });
}

function reset() {
  state.givens = new Array(81).fill(0);
  state.entries.fill(0);
  state.kind.fill("");
  state.unsure.clear();
  state.corrected.clear();
  state.mode = "edit";
  state.source = "manual";
  state.selected = -1;
  state.hintCell = -1;
  state.solution = null;
  state.ambiguous = false;
}

// ---------- Foto verarbeiten ----------

for (const id of ["camera", "gallery"]) {
  $(id).addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (file) await processPhoto(file);
  });
}

async function loadImage(file, maxSide = 1600) {
  let bmp;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    bmp = await new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = rej;
      img.src = URL.createObjectURL(file);
    });
  }
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * s), h = Math.round(bmp.height * s);
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

async function processPhoto(file) {
  reset();
  state.source = "scan";
  show("busy");
  $("busy-text").textContent = "Sudoku wird gelesen …";
  await nextFrame();
  try {
    const [imageData, model] = await Promise.all([loadImage(file), getModel()]);
    await nextFrame();
    const res = recognize(toGray(imageData), model);
    if (!res) {
      show("start");
      alertBox("Ich konnte kein Sudoku im Foto finden. Bitte näher heran, gerade und bei gutem Licht nochmal versuchen.");
      return;
    }
    state.givens = res.grid.slice();
    res.grid.forEach((v, i) => { if (v && res.confidence[i] < UNSURE) state.unsure.add(i); });
    res.corrected.forEach((i) => state.corrected.add(i));
    drawWarped(res.warped);
    show("board-screen");
    const n = state.givens.filter(Boolean).length;
    if (res.status === "solved" && !state.unsure.size && !state.corrected.size) {
      setMessage(`${n} Ziffern erkannt. Bitte kurz mit dem Foto vergleichen, dann Tipp oder Lösung wählen.`, "ok");
    } else {
      checkGrid();
      if (res.status === "multiple") setMessage("Es fehlt vermutlich eine Ziffer. Bitte mit dem Foto vergleichen und ergänzen.", "warn");
      if (res.status === "unsolvable") setMessage("Eine Ziffer wurde wohl falsch gelesen. Bitte mit dem Foto vergleichen.", "warn");
    }
    render();
  } catch (err) {
    console.error(err);
    show("start");
    alertBox("Beim Lesen des Fotos ist ein Fehler aufgetreten: " + err.message);
  }
}

function drawWarped(warped) {
  const c = $("photo");
  c.width = warped.width; c.height = warped.height;
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(warped.width, warped.height);
  for (let i = 0; i < warped.data.length; i++) {
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = warped.data[i];
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  $("photo-box").hidden = false;
}

function alertBox(text) {
  let el = document.querySelector("#start .error");
  if (!el) {
    el = document.createElement("p");
    el.className = "message error";
    $("start").prepend(el);
  }
  el.textContent = text;
}

// ---------- Offline-Unterstützung ----------
if ("serviceWorker" in navigator) {
  // Neue Version installiert: einmal neu laden, damit alle Dateien zusammenpassen
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController && !reloaded) { reloaded = true; location.reload(); }
  });
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" })
    .then((reg) => reg.update())
    .catch(() => {});
}
// Modell schon im Hintergrund laden
getModel().catch(() => {});
render();
