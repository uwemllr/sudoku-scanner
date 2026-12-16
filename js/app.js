import { solve, hint, findConflicts } from "./solver.js";
import { toGray } from "./vision.js";
import { loadModel } from "./digits.js";
import { recognize, UNSURE } from "./recognize.js";

const $ = (id) => document.getElementById(id);
const screens = ["start", "busy", "board-screen"];
function show(id) {
  for (const s of screens) $(s).hidden = s !== id;
}

const state = {
  givens: new Array(81).fill(0),
  unsure: new Set(),
  corrected: new Set(),
  revealed: new Array(81).fill(0),
  mode: "edit", // "edit" = Ziffern prüfen/eintippen, "play" = Lösung/Tipps
  selected: -1,
  hintCell: -1,
  solution: null,
};

let modelPromise = null;
const getModel = () => (modelPromise ??= loadModel());

// ---------- Gitter zeichnen ----------

const board = $("board");
const cells = [];
for (let i = 0; i < 81; i++) {
  const b = document.createElement("button");
  b.className = "cell";
  b.dataset.i = i;
  const r = Math.floor(i / 9), c = i % 9;
  if (c % 3 === 2 && c < 8) b.classList.add("br");
  if (r % 3 === 2 && r < 8) b.classList.add("bb");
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

function render() {
  const conflicts = new Set(findConflicts(state.givens));
  const hintInfo = state.hintCell >= 0 ? state.hintReason : null;
  for (let i = 0; i < 81; i++) {
    const el = cells[i];
    const g = state.givens[i], rv = state.revealed[i];
    el.textContent = g || rv || "";
    el.className = el.className.split(" ").filter((c) => c === "cell" || c === "br" || c === "bb").join(" ");
    if (g) el.classList.add("given");
    if (rv) el.classList.add("solved");
    if (g && state.unsure.has(i)) el.classList.add("unsure");
    if (g && state.corrected.has(i)) el.classList.add("unsure");
    if (conflicts.has(i)) el.classList.add("conflict");
    if (i === state.selected) el.classList.add("selected");
    if (i === state.hintCell) el.classList.add("hinted");
    else if (hintInfo && state.hintCell >= 0) {
      const u = sameUnit(i, state.hintCell);
      if ((hintInfo === "row" && u.row) || (hintInfo === "col" && u.col) || (hintInfo === "box" && u.box)) el.classList.add("unit");
    }
  }
  $("pad").hidden = state.mode !== "edit" || state.selected < 0;
  $("edit").hidden = state.mode !== "play";
}

function setMessage(text, kind = "") {
  const m = $("message");
  m.textContent = text;
  m.className = "message " + kind;
}

// ---------- Bedienung ----------

function onCell(i) {
  if (state.mode === "edit") {
    state.selected = state.selected === i ? -1 : i;
  } else if (!state.givens[i]) {
    // Im Lösungsmodus: Feld antippen deckt es auf
    if (!ensureSolution()) return;
    state.revealed[i] = state.revealed[i] ? 0 : state.solution[i];
    state.hintCell = -1;
    setMessage("");
  }
  render();
}

for (const b of $("pad").querySelectorAll("button")) {
  b.addEventListener("click", () => {
    if (state.selected < 0) return;
    const n = Number(b.dataset.n);
    state.givens[state.selected] = n;
    state.unsure.delete(state.selected);
    state.corrected.delete(state.selected);
    state.solution = null;
    // Zur nächsten Zelle springen erleichtert das Eintippen
    state.selected = state.selected < 80 ? state.selected + 1 : -1;
    checkGrid();
    render();
  });
}

function checkGrid() {
  const conflicts = findConflicts(state.givens);
  const count = state.givens.filter(Boolean).length;
  if (conflicts.length) setMessage("Rot markierte Ziffern widersprechen sich. Bitte prüfen.", "error");
  else if (state.unsure.size || state.corrected.size) setMessage("Bitte die gelb markierten Ziffern mit dem Foto vergleichen. Zum Ändern das Feld antippen.", "warn");
  else if (count < 17) setMessage(`${count} Ziffern eingetragen. Feld antippen, dann Ziffer wählen.`);
  else setMessage("Alles bereit. Tipp oder Lösung?", "ok");
}

function ensureSolution() {
  if (state.solution) return true;
  const res = solve(state.givens);
  if (res.status === "solved" || res.status === "multiple") {
    state.solution = res.solution;
    state.ambiguous = res.status === "multiple";
    return true;
  }
  const texts = {
    invalid: "Die Ziffern widersprechen sich. Bitte die rot markierten Felder prüfen.",
    unsolvable: "Dieses Sudoku hat keine Lösung. Wahrscheinlich wurde eine Ziffer falsch gelesen.",
  };
  setMessage(texts[res.status], "error");
  state.mode = "edit";
  render();
  return false;
}

$("solve").addEventListener("click", () => {
  if (!ensureSolution()) return;
  state.mode = "play";
  state.selected = -1;
  state.hintCell = -1;
  for (let i = 0; i < 81; i++) if (!state.givens[i]) state.revealed[i] = state.solution[i];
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
  if (!ensureSolution()) return;
  state.mode = "play";
  state.selected = -1;
  const current = state.givens.map((g, i) => g || state.revealed[i]);
  // Selbst aufgedeckte Felder könnten falsch sein, wenn später editiert wurde
  const h = hint(current, state.solution);
  if (!h) {
    setMessage("Fertig, alle Felder sind ausgefüllt!", "ok");
    state.hintCell = -1;
    render();
    return;
  }
  state.revealed[h.index] = h.value;
  state.hintCell = h.index;
  state.hintReason = h.reason;
  setMessage(REASONS[h.reason](h.value) + (state.ambiguous ? " (Vorsicht: Es fehlt wohl eine Ziffer, mehrere Lösungen möglich.)" : ""), state.ambiguous ? "warn" : "ok");
  render();
});

$("edit").addEventListener("click", () => {
  state.mode = "edit";
  state.revealed.fill(0);
  state.hintCell = -1;
  checkGrid();
  render();
});

$("restart").addEventListener("click", () => {
  reset();
  show("start");
});

$("manual").addEventListener("click", () => {
  reset();
  $("photo-box").hidden = true;
  state.selected = 0;
  show("board-screen");
  setMessage("Feld antippen, dann Ziffer wählen. Leere Felder einfach überspringen.");
  render();
});

function reset() {
  state.givens.fill(0);
  state.revealed.fill(0);
  state.unsure.clear();
  state.corrected.clear();
  state.mode = "edit";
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
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
// Modell schon im Hintergrund laden
getModel().catch(() => {});
render();
