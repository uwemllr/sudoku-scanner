"""Trainiert die kleine Ziffern-KI und exportiert die Gewichte für die App.

Aufruf: python train.py <ausgabe-ordner> train0.bin [train1.bin ...] --val val.bin
Ausgabe: digits.bin (Float32-Gewichte) in der Reihenfolge, die js/digits.js erwartet.
"""
import argparse
import os

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F


def load(path):
    raw = np.fromfile(path, dtype=np.uint8).reshape(-1, 785)
    return raw[:, 1:].reshape(-1, 1, 28, 28).astype(np.float32) / 255.0, raw[:, 0].astype(np.int64) - 1


class Net(nn.Module):
    # Muss exakt zu js/digits.js passen!
    def __init__(self):
        super().__init__()
        self.c1 = nn.Conv2d(1, 16, 3, padding=1)
        self.c2 = nn.Conv2d(16, 32, 3, padding=1)
        self.f1 = nn.Linear(32 * 7 * 7, 64)
        self.f2 = nn.Linear(64, 9)

    def forward(self, x):
        x = F.max_pool2d(F.relu(self.c1(x)), 2)
        x = F.max_pool2d(F.relu(self.c2(x)), 2)
        x = x.flatten(1)
        x = F.dropout(F.relu(self.f1(x)), 0.3, self.training)
        return self.f2(x)


def augment(x):
    # Kleine Verschiebungen, Dicke-Änderungen und Pixelrauschen
    n = x.shape[0]
    theta = torch.zeros(n, 2, 3)
    s = 1 + (torch.rand(n) - 0.5) * 0.16
    a = (torch.rand(n) - 0.5) * 0.12
    theta[:, 0, 0] = s * torch.cos(a); theta[:, 0, 1] = -s * torch.sin(a)
    theta[:, 1, 0] = s * torch.sin(a); theta[:, 1, 1] = s * torch.cos(a)
    theta[:, :, 2] = (torch.rand(n, 2) - 0.5) * 0.14
    grid = F.affine_grid(theta, x.shape, align_corners=False)
    x = F.grid_sample(x, grid, align_corners=False)
    r = torch.rand(n, 1, 1, 1)
    x = torch.where(r < 0.2, F.max_pool2d(x, 3, 1, 1), x)  # dicker
    return (x + torch.randn_like(x) * 0.05).clamp(0, 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("train", nargs="+")
    ap.add_argument("--val", required=True)
    ap.add_argument("--epochs", type=int, default=12)
    a = ap.parse_args()
    torch.manual_seed(0)
    xs, ys = zip(*(load(p) for p in a.train))
    X, Y = torch.tensor(np.concatenate(xs)), torch.tensor(np.concatenate(ys))
    Xv, Yv = map(torch.tensor, load(a.val))
    print(f"Training: {len(X)} Ziffern, Validierung: {len(Xv)}")

    net = Net()
    opt = torch.optim.Adam(net.parameters(), 2e-3)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, 3e-3, total_steps=a.epochs * (len(X) // 256 + 1))
    for ep in range(a.epochs):
        net.train()
        perm = torch.randperm(len(X))
        for i in range(0, len(X), 256):
            idx = perm[i : i + 256]
            loss = F.cross_entropy(net(augment(X[idx])), Y[idx], label_smoothing=0.05)
            opt.zero_grad(); loss.backward(); opt.step(); sched.step()
        net.eval()
        with torch.no_grad():
            pred = net(Xv).argmax(1)
        err = (pred != Yv).float().mean().item()
        print(f"Epoche {ep + 1}: Fehlerrate Validierung {err * 100:.2f} %")

    # Verwechslungen anzeigen
    conf = np.zeros((9, 9), int)
    for t, p in zip(Yv.numpy(), pred.numpy()):
        conf[t, p] += 1
    print("Verwechslungsmatrix (Zeile = richtig, Spalte = erkannt):")
    print(conf)

    os.makedirs(a.out, exist_ok=True)
    parts = [net.c1.weight, net.c1.bias, net.c2.weight, net.c2.bias, net.f1.weight, net.f1.bias, net.f2.weight, net.f2.bias]
    flat = np.concatenate([p.detach().numpy().astype(np.float32).ravel() for p in parts])
    flat.tofile(os.path.join(a.out, "digits.bin"))
    torch.save(net.state_dict(), os.path.join(a.out, "digits.pt"))
    # Ein paar Testfälle zum Abgleich mit der JS-Umsetzung
    with torch.no_grad():
        logits = net(Xv[:5]).numpy()
    np.save(os.path.join(a.out, "check_inputs.npy"), Xv[:5].numpy())
    np.save(os.path.join(a.out, "check_logits.npy"), logits)
    print(f"{flat.size} Gewichte gespeichert ({flat.nbytes / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
