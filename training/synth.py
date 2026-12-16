"""Erzeugt künstliche "Fotos" von gedruckten Sudokus mit bekannten Ziffern.

Jedes Bild wird als PGM (Graustufen) gespeichert, die Ziffern als JSON.
Variiert werden Schriftart, Größe, Linienstärke, Perspektive, Licht,
Unschärfe, Rauschen und JPEG-Artefakte, damit die Erkennung später auch mit
echten Handyfotos zurechtkommt.

Aufruf: python synth.py <ausgabeordner> <anzahl> [--val] [--seed N]
"""
import argparse
import glob
import io
import json
import os
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ALL_FONTS = sorted(
    f
    for f in glob.glob("/usr/share/fonts/**/*.[ot]tf", recursive=True)
    if not any(k in f.lower() for k in ("emoji", "unifont", "japanese", "ipa", "loma", "noto", "thin"))
)
VAL_KEYS = ("Carlito", "FreeSerif", "JetBrainsMono-Medium", "InterDisplay-Bold")
VAL_FONTS = [f for f in ALL_FONTS if any(k in f for k in VAL_KEYS)]
TRAIN_FONTS = [f for f in ALL_FONTS if f not in VAL_FONTS]


def random_solution(rng):
    base = [[(r * 3 + r // 3 + c) % 9 + 1 for c in range(9)] for r in range(9)]
    digits = list(range(1, 10))
    rng.shuffle(digits)
    bands = [0, 1, 2]
    rng.shuffle(bands)
    rows = [b * 3 + r for b in bands for r in rng.sample(range(3), 3)]
    stacks = [0, 1, 2]
    rng.shuffle(stacks)
    cols = [s * 3 + c for s in stacks for c in rng.sample(range(3), 3)]
    g = [[digits[base[r][c] - 1] for c in cols] for r in rows]
    if rng.random() < 0.5:
        g = [list(x) for x in zip(*g)]
    return [v for row in g for v in row]


def render_sudoku(rng, fonts, fixed=None):
    cell = rng.randint(36, 70)
    size = cell * 9
    pad = rng.randint(cell // 2, cell * 3)
    paper = rng.randint(185, 255)
    ink = rng.randint(0, 70)
    img = Image.new("L", (size + 2 * pad, size + 2 * pad), paper)
    d = ImageDraw.Draw(img)

    if fixed:
        grid = fixed
    else:
        sol = random_solution(rng)
        fill = rng.uniform(0.25, 0.55)
        grid = [v if rng.random() < fill else 0 for v in sol]

    # Manche Sudokus haben grau hinterlegte Blöcke
    if rng.random() < 0.15:
        shade = max(ink + 60, paper - rng.randint(15, 45))
        for b in range(9):
            if (b // 3 + b % 3) % 2 == 1:
                x0 = pad + (b % 3) * 3 * cell
                y0 = pad + (b // 3) * 3 * cell
                d.rectangle([x0, y0, x0 + 3 * cell, y0 + 3 * cell], fill=shade)

    thin = rng.randint(1, max(1, cell // 25 + 1))
    thick = thin + rng.randint(1, max(2, cell // 12))
    outer = thick + rng.randint(0, 3)
    for k in range(10):
        w = outer if k in (0, 9) else thick if k % 3 == 0 else thin
        p = pad + k * cell
        d.rectangle([p - w // 2, pad - outer // 2, p + (w - 1) // 2, pad + size + outer // 2], fill=ink)
        d.rectangle([pad - outer // 2, p - w // 2, pad + size + outer // 2, p + (w - 1) // 2], fill=ink)

    font_path = rng.choice(fonts)
    font_size = int(cell * rng.uniform(0.5, 0.85))
    font = ImageFont.truetype(font_path, font_size)
    jitter = cell * 0.06
    for i, v in enumerate(grid):
        if not v:
            continue
        r, c = divmod(i, 9)
        cx = pad + c * cell + cell / 2 + rng.uniform(-jitter, jitter)
        cy = pad + r * cell + cell / 2 + rng.uniform(-jitter, jitter)
        d.text((cx, cy), str(v), fill=ink, font=font, anchor="mm")

    # Störungen rund ums Gitter: Überschrift, Text, Linien
    if rng.random() < 0.6:
        tf = ImageFont.truetype(rng.choice(fonts), max(10, pad // 2))
        d.text((pad, max(0, pad // 4)), rng.choice(["SUDOKU", "Rätsel Nr. 42", "Schwer ★★★", "Lösung morgen"]), fill=ink, font=tf)
    if rng.random() < 0.15:
        y = rng.randint(0, img.height - 1)
        d.line([0, y, img.width, y], fill=ink, width=rng.randint(1, 3))
    return img, grid, pad, size


def photo(rng, sheet, pad, size):
    W = rng.choice([640, 800, 1000, 1280])
    H = int(W * rng.choice([4 / 3, 16 / 9, 1.0, 3 / 4]))
    bg = rng.randint(30, 200)
    canvas = Image.new("L", (W, H), bg)
    if rng.random() < 0.5:  # Holz-/Tischmuster
        noise = (np.random.default_rng(rng.randint(0, 1 << 30)).random((H // 8 + 1, W // 8 + 1)) * 60).astype(np.uint8)
        canvas = Image.fromarray(np.clip(np.asarray(canvas, dtype=np.int16) + np.asarray(Image.fromarray(noise).resize((W, H))) - 30, 0, 255).astype(np.uint8))

    # Wo soll das Gitter im Foto landen? Ecken mit perspektivischer Verzerrung
    gs = min(W, H) * rng.uniform(0.45, 0.92)
    cx = W / 2 + rng.uniform(-1, 1) * (W - gs) / 2 * 0.8
    cy = H / 2 + rng.uniform(-1, 1) * (H - gs) / 2 * 0.8
    ang = np.deg2rad(rng.uniform(-18, 18))
    persp = gs * 0.12
    base = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    dst = []
    for bx, by in base:
        x = bx * gs / 2 + rng.uniform(-persp, persp)
        y = by * gs / 2 + rng.uniform(-persp, persp)
        dst.append((cx + x * np.cos(ang) - y * np.sin(ang), cy + x * np.sin(ang) + y * np.cos(ang)))
    m = 0.01 * min(W, H)
    if any(not (m <= x <= W - m and m <= y <= H - m) for x, y in dst):
        return photo(rng, sheet, pad, size)  # Gitter ragt aus dem Bild: neu würfeln
    src = [(pad, pad), (pad + size, pad), (pad + size, pad + size), (pad, pad + size)]

    # PIL braucht die Abbildung Ziel → Quelle
    A, b = [], []
    for (x, y), (u, v) in zip(dst, src):
        A.append([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.append(u)
        A.append([0, 0, 0, x, y, 1, -v * x, -v * y]); b.append(v)
    coeffs = np.linalg.solve(np.array(A, float), np.array(b, float))
    mask = Image.new("L", sheet.size, 255)
    warped = sheet.transform((W, H), Image.PERSPECTIVE, tuple(coeffs), Image.BICUBIC)
    wmask = mask.transform((W, H), Image.PERSPECTIVE, tuple(coeffs), Image.BILINEAR)
    canvas.paste(warped, (0, 0), wmask)

    arr = np.asarray(canvas, dtype=np.float32)
    # Licht: Verlauf + evtl. Schattenkante
    yy, xx = np.mgrid[0:H, 0:W]
    gx, gy = rng.uniform(-1, 1), rng.uniform(-1, 1)
    light = 1 + rng.uniform(0, 0.45) * ((xx / W - 0.5) * gx + (yy / H - 0.5) * gy)
    if rng.random() < 0.3:
        edge = (xx * rng.uniform(-1, 1) + yy * rng.uniform(-1, 1)) > rng.uniform(0, W)
        light = light * np.where(edge, rng.uniform(0.55, 0.85), 1.0)
    arr = arr * light * rng.uniform(0.7, 1.1)
    arr += np.random.default_rng(rng.randint(0, 1 << 30)).normal(0, rng.uniform(0, 9), arr.shape)
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    if rng.random() < 0.7:
        img = img.filter(ImageFilter.GaussianBlur(rng.uniform(0.3, 1.6)))
    if rng.random() < 0.7:
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=rng.randint(35, 90))
        img = Image.open(io.BytesIO(buf.getvalue())).convert("L")
    return img, dst


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("count", type=int)
    ap.add_argument("--val", action="store_true", help="Validierungs-Schriftarten verwenden")
    ap.add_argument("--all", action="store_true", help="alle Schriftarten verwenden (für das endgültige Modell)")
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--grid", help="feste Vorgabe als 81 Zeichen (0 = leer)")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    rng = random.Random(a.seed)
    fonts = ALL_FONTS if a.all else VAL_FONTS if a.val else TRAIN_FONTS
    for n in range(a.count):
        fixed = [int(ch) for ch in a.grid] if a.grid else None
        sheet, grid, pad, size = render_sudoku(rng, fonts, fixed)
        img, corners = photo(rng, sheet, pad, size)
        name = os.path.join(a.out, f"{n:05d}")
        img.save(name + ".pgm")
        with open(name + ".json", "w") as f:
            json.dump({"grid": grid, "corners": [list(map(float, c)) for c in corners]}, f)
    print(f"{a.count} Bilder in {a.out} ({len(fonts)} Schriftarten)")


if __name__ == "__main__":
    main()
