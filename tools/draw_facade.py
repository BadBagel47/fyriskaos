#!/usr/bin/env python3
"""Draw the facade atlas (D-073): windows, shop windows, doors and shop signs.

    python3 tools/draw_facade.py      (needs Pillow and numpy)

Thousands of windows are on screen at once, so each is one flat picture with
painted depth instead of a model. Writes models/tex/facade.webp (colours),
models/tex/facade-mask.webp (white = painted wood, which takes the house's own
colour) and src/game3d/facade-cells.js (where each picture is). Own drawings.
"""
import os
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = 4  # drawn four times larger, then scaled down
SIZE = 1024
FONT = next(f for f in ('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf') if os.path.exists(f))
color = Image.new('RGB', (SIZE, SIZE), (90, 90, 95))
mask = Image.new('L', (SIZE, SIZE), 0)
cells = {}


def gradient(w, h, top, bottom, tilt=0.0):
    y, x = np.mgrid[0:h, 0:w]
    t = np.clip(y / h + tilt * (x / w - 0.5), 0, 1)[..., None]
    return Image.fromarray((np.array(top) * (1 - t) + np.array(bottom) * t).astype('uint8'))


class Cell:
    """One picture; coordinates 0..1 across and down."""

    def __init__(self, kind, x, y, w, h):
        self.kind, self.at, self.w, self.h = kind, (x, y, w, h), w * S, h * S
        self.im = Image.new('RGB', (self.w, self.h), (30, 34, 42))
        self.ma = Image.new('L', (self.w, self.h), 0)

    def box(self, x0, y0, x1, y1):
        return [x0 * self.w, y0 * self.h, x1 * self.w, y1 * self.h]

    def rect(self, x0, y0, x1, y1, c, wood=False, r=0):
        ImageDraw.Draw(self.im).rounded_rectangle(self.box(x0, y0, x1, y1), r * self.w, fill=c)
        ImageDraw.Draw(self.ma).rounded_rectangle(self.box(x0, y0, x1, y1), r * self.w, fill=255 if wood else 0)

    def paste(self, im, x0, y0, x1, y1):
        b = [round(v) for v in self.box(x0, y0, x1, y1)]
        self.im.paste(im.resize((b[2] - b[0], b[3] - b[1])), b[:2])

    def shade(self, shapes, amount, blur):
        """Soft shadow: darken inside the blurred shapes."""
        m = Image.new('L', self.im.size, 0)
        d = ImageDraw.Draw(m)
        for s in shapes:
            d.rectangle(self.box(*s), fill=int(255 * amount))
        m = m.filter(ImageFilter.GaussianBlur(blur * self.w))
        self.im = Image.composite(Image.new('RGB', self.im.size, (8, 8, 12)), self.im, m)

    def light(self, poly, amount, blur=0.01, c=(225, 236, 250)):
        m = Image.new('L', self.im.size, 0)
        ImageDraw.Draw(m).polygon([(x * self.w, y * self.h) for x, y in poly], fill=int(255 * amount))
        m = m.filter(ImageFilter.GaussianBlur(blur * self.w))
        self.im = Image.composite(Image.new('RGB', self.im.size, c), self.im, m)

    def bar(self, x0, y0, x1, y1, tone=235, edge=0.012):
        """A wooden bar with a lit top-left edge and a dark lower-right edge."""
        self.rect(x0, y0, x1, y1, (tone,) * 3, True)
        ex, ey = edge, edge * self.w / self.h
        self.rect(x0, y1 - ey, x1, y1, (int(tone * 0.62),) * 3, True)
        self.rect(x1 - ex, y0, x1, y1, (int(tone * 0.74),) * 3, True)
        self.rect(x0, y0, x1, y0 + ey, (min(255, int(tone * 1.08)),) * 3, True)

    def done(self):
        x, y, w, h = self.at
        color.paste(self.im.resize((w, h), Image.LANCZOS), (x, y))
        mask.paste(self.ma.resize((w, h), Image.LANCZOS), (x, y))
        i = 1.5  # keep clear of the neighbours
        cells.setdefault(self.kind, []).append([round(v / SIZE, 5) for v in (x + i, SIZE - y - h + i, w - 2 * i, h - 2 * i)])


def window(n, x, y):
    R = random.Random(n)
    c = Cell('window', x, y, 128, 192)
    style, inside = n % 4, n // 4
    # The room: dark, lighter towards the floor of the window.
    c.paste(gradient(64, 96, (38, 46, 60), (66, 70, 76)), 0, 0, 1, 1)
    if inside == 0:  # long curtains at the sides
        for s in (0, 1):
            for k in range(7):
                a = (k * 0.04 if s == 0 else 1 - k * 0.04 - 0.04)
                t = 205 - 26 * ((k + s) % 2) - 6 * k
                c.rect(a, 0.05, a + 0.042, 0.97, (t, t - 8, t - 22))
    elif inside == 1:  # a half curtain, a plant and a lamp
        for k in range(24):
            t = 214 - 24 * (k % 2)
            c.rect(k / 24, 0.52, (k + 1) / 24, 0.98, (t, t - 3, t - 12))
        d = ImageDraw.Draw(c.im)
        for k in range(26):
            px, py = R.gauss(0.68, 0.07), R.gauss(0.40, 0.07)
            d.ellipse(c.box(px - 0.05, py - 0.028, px + 0.05, py + 0.028), fill=[(64, 104, 58), (84, 128, 70), (50, 84, 50)][k % 3])
        c.rect(0.60, 0.46, 0.76, 0.56, (168, 92, 62), r=0.02)
    else:  # a roller blind and an advent star's place: an evening lamp
        c.rect(0, 0, 1, 0.36, (206, 198, 178))
        for k in range(9):
            c.rect(0, 0.04 * k, 1, 0.04 * k + 0.004, (184, 176, 156))
        c.rect(0, 0.35, 1, 0.37, (150, 142, 126))
        d = ImageDraw.Draw(c.im)
        d.polygon([(c.w * v[0], c.h * v[1]) for v in ((0.26, 0.62), (0.44, 0.62), (0.50, 0.76), (0.20, 0.76))], fill=(214, 188, 140))
        c.rect(0.335, 0.76, 0.365, 0.93, (96, 74, 52))
        c.rect(0.0, 0.93, 1, 1, (120, 104, 88))
    # The sky in the glass.
    c.light([(-0.1, 0.62), (0.62, -0.1), (0.98, -0.1), (-0.1, 0.94)], 0.20)
    c.light([(0.30, 1.1), (1.1, 0.36), (1.1, 0.50), (0.46, 1.1)], 0.13)
    f = 0.095
    fy = f * 128 / 192
    mid = [(0.5, 0.05)]  # upright bars
    cross = {0: [0.34], 1: [0.5], 2: [0.34, 0.66], 3: [0.27]}[style]
    if style == 3:
        mid = [(0.5, 0.05)]
    bars = [(0, 0, 1, fy), (0, 0, f, 1), (1 - f, 0, 1, 1), (0, 1 - fy, 1, 1)]
    bars += [(m - w / 2, fy, m + w / 2, 1 - fy) for m, w in mid]
    bars += [(f, y - 0.018, 1 - f, y + 0.018) for y in cross]
    c.shade([(a + 0.02, b + 0.018, d + 0.045, e + 0.035) for a, b, d, e in bars], 0.75, 0.022)
    for b in bars:
        c.bar(*b, tone=238)
    if style != 1:  # the handle side: a finer inner frame
        for a, b, d, e in [(f, fy, 0.5 - 0.025, cross[0] - 0.018), (0.525, fy, 1 - f, cross[0] - 0.018)]:
            for r in ((a, b, d, b + 0.012), (a, b, a + 0.018, e)):
                c.rect(*r, (176, 176, 176), True)
    c.shade([(0, -0.05, 1, 0.012)], 0.5, 0.02)
    c.done()


def goods(c, kind, R):
    """What stands in the shop window."""
    d = ImageDraw.Draw(c.im)
    E = lambda x, y, rx, ry, col: d.ellipse(c.box(x - rx, y - ry, x + rx, y + ry), fill=col)
    warm = [(196, 88, 62), (222, 170, 78), (92, 128, 148), (232, 222, 200), (112, 144, 96), (150, 86, 120)]
    if kind == 0:  # bakery: shelves with loaves and buns
        for y in (0.42, 0.60, 0.80):
            for k in range(8):
                x = 0.12 + k * 0.11
                E(x, y - 0.035, 0.05, 0.035, [(188, 124, 62), (206, 146, 78), (164, 98, 48)][R.randrange(3)])
                E(x - 0.012, y - 0.05, 0.025, 0.012, (226, 178, 112))
            c.rect(0.05, y, 0.95, y + 0.018, (142, 100, 66))
    elif kind == 1:  # clothes: dolls with coats
        for k, x in enumerate((0.2, 0.42, 0.66, 0.85)):
            col = warm[(k * 2 + 1) % 6]
            E(x, 0.30, 0.035, 0.045, (226, 208, 188))
            d.polygon([(c.w * a, c.h * b) for a, b in ((x - 0.05, 0.37), (x + 0.05, 0.37), (x + 0.085, 0.72), (x - 0.085, 0.72))], fill=col)
            c.rect(x - 0.045, 0.72, x - 0.012, 0.90, (52, 54, 66))
            c.rect(x + 0.012, 0.72, x + 0.045, 0.90, (52, 54, 66))
    elif kind == 2:  # books
        for y in (0.36, 0.58, 0.80):
            x = 0.07
            while x < 0.92:
                w, h = R.uniform(0.018, 0.04), R.uniform(0.10, 0.155)
                c.rect(x, y - h, x + w, y, warm[R.randrange(6)])
                x += w + 0.004
            c.rect(0.05, y, 0.95, y + 0.02, (120, 82, 54))
    elif kind == 3:  # flowers
        for k in range(120):
            x, y = R.uniform(0.06, 0.94), R.uniform(0.44, 0.80)
            E(x, y, 0.035, 0.028, [(66, 112, 58), (86, 136, 72), (52, 90, 50)][k % 3])
        for k in range(60):
            E(R.uniform(0.08, 0.92), R.uniform(0.42, 0.76), 0.02, 0.02, [(228, 96, 120), (244, 206, 90), (240, 236, 230), (206, 104, 168)][k % 4])
        for k in range(6):
            x = 0.12 + k * 0.155
            d.polygon([(c.w * a, c.h * b) for a, b in ((x - 0.055, 0.76), (x + 0.055, 0.76), (x + 0.04, 0.92), (x - 0.04, 0.92))], fill=(178, 104, 72))
    elif kind == 4:  # café: lamps, table and chairs
        for x in (0.2, 0.5, 0.8):
            c.rect(x - 0.004, 0.05, x + 0.004, 0.22, (40, 36, 34))
            E(x, 0.25, 0.06, 0.045, (255, 222, 150))
        for x in (0.28, 0.72):
            c.rect(x - 0.12, 0.66, x + 0.12, 0.685, (150, 98, 62))
            c.rect(x - 0.01, 0.68, x + 0.01, 0.92, (70, 56, 48))
            for s in (-1, 1):
                c.rect(x + s * 0.17 - 0.012, 0.52, x + s * 0.17 + 0.012, 0.92, (92, 60, 42))
                c.rect(min(x + s * 0.17, x + s * 0.09), 0.74, max(x + s * 0.17, x + s * 0.09), 0.76, (92, 60, 42))
            E(x - 0.04, 0.645, 0.025, 0.018, (240, 236, 228))
    else:  # second-hand: a mix on a table
        for k in range(16):
            x = 0.1 + (k % 8) * 0.115
            y = 0.5 + (k // 8) * 0.32
            h = R.uniform(0.06, 0.17)
            if R.random() < 0.5:
                c.rect(x - 0.035, y - h, x + 0.035, y, warm[R.randrange(6)], r=0.01)
            else:
                E(x, y - 0.05, 0.036, 0.05, warm[R.randrange(6)])
        for y in (0.5, 0.82):
            c.rect(0.05, y, 0.95, y + 0.02, (120, 86, 60))


def shop(n, x, y):
    R = random.Random(40 + n)
    c = Cell('shop', x, y, 256, 256)
    c.paste(gradient(64, 64, (120, 88, 60), (92, 66, 48)), 0, 0, 1, 1)
    c.light([(0.1, 0.0), (0.9, 0.0), (0.75, 0.5), (0.25, 0.5)], 0.30, 0.09, (255, 214, 150))
    goods(c, n, R)
    c.shade([(0, 0.92, 1, 1)], 0.5, 0.03)
    c.light([(-0.1, 0.72), (0.55, -0.1), (0.80, -0.1), (-0.1, 1.05)], 0.15)
    c.light([(0.45, 1.1), (1.1, 0.30), (1.1, 0.42), (0.58, 1.1)], 0.10)
    bars = [(0, 0, 1, 0.05), (0, 0, 0.045, 1), (0.955, 0, 1, 1), (0, 0.86, 1, 1), (0.485, 0.05, 0.515, 0.86), (0.045, 0.20, 0.955, 0.225)]
    c.shade([(a + 0.01, b + 0.01, d + 0.02, e + 0.022) for a, b, d, e in bars], 0.7, 0.012)
    for b in bars:
        c.bar(*b, tone=232, edge=0.007)
    for x0 in (0.07, 0.53):  # panels in the wooden base
        c.rect(x0, 0.89, x0 + 0.40, 0.975, (190, 190, 190), True)
        c.rect(x0 + 0.008, 0.90, x0 + 0.40, 0.975, (222, 222, 222), True)
    c.done()


def door(n, x, y):
    c = Cell('door', x, y, 128, 256)
    c.rect(0, 0, 1, 1, (225, 225, 225), True)
    glazed = n in (0, 2)
    for s in (0, 1):
        a = 0.035 + s * 0.48
        c.bar(a, 0.012, a + 0.45, 0.985, tone=228, edge=0.016)
        rows = [(0.06, 0.50, glazed), (0.55, 0.70, False), (0.74, 0.94, False)] if n != 3 else [(0.05, 0.30, True), (0.35, 0.62, False), (0.67, 0.94, False)]
        for y0, y1, glass in rows:
            p = (a + 0.075, y0, a + 0.375, y1)
            c.rect(*p, (128, 128, 128), True)
            q = (p[0] + 0.02, p[1] + 0.010, p[2] - 0.008, p[3] - 0.004)
            if glass:
                c.paste(gradient(32, 64, (52, 60, 74), (88, 84, 78)), *q)
                ImageDraw.Draw(c.ma).rectangle(c.box(*q), fill=0)
                if n == 2:
                    for k in (0.33, 0.66):
                        c.rect(q[0], q[1] + (q[3] - q[1]) * k - 0.006, q[2], q[1] + (q[3] - q[1]) * k + 0.006, (225, 225, 225), True)
            else:
                c.rect(*q, (205, 205, 205), True)
                c.rect(q[0] + 0.04, q[1] + 0.02, q[2] - 0.035, q[3] - 0.018, (240, 240, 240), True)
                c.rect(q[0] + 0.05, q[1] + 0.026, q[2] - 0.035, q[3] - 0.018, (222, 222, 222), True)
    c.shade([(0.485, 0, 0.515, 1)], 0.75, 0.006)
    c.rect(0.055, 0.945, 0.465, 0.98, (176, 146, 84))
    c.rect(0.535, 0.945, 0.945, 0.98, (176, 146, 84))
    for x0 in (0.44, 0.535):
        c.rect(x0, 0.50, x0 + 0.03, 0.56, (214, 178, 98), r=0.01)
    c.shade([(0, -0.05, 1, 0.02)], 0.6, 0.05)
    c.done()


def sign(text, back, front, x, y):
    c = Cell('sign', x, y, 256, 64)
    c.rect(0, 0, 1, 1, back)
    c.paste(gradient(8, 32, tuple(min(255, v + 16) for v in back), tuple(int(v * 0.82) for v in back)), 0, 0, 1, 1)
    d = ImageDraw.Draw(c.im)
    d.rectangle(c.box(0.02, 0.09, 0.98, 0.91), outline=front, width=6)
    size = 150
    while d.textlength(text, font=ImageFont.truetype(FONT, size)) > c.w * 0.86:
        size -= 4
    f = ImageFont.truetype(FONT, size)
    d.text((c.w / 2 + 4, c.h / 2 + 5), text, font=f, fill=tuple(int(v * 0.4) for v in back), anchor='mm')
    d.text((c.w / 2, c.h / 2), text, font=f, fill=front, anchor='mm')
    c.done()


for n in range(12):
    window(n, n % 8 * 128, n // 8 * 192)
SIGNS = [('BAGERI', (122, 52, 40), (246, 226, 188)), ('KLÄDER', (38, 60, 84), (236, 232, 222)), ('BOKHANDEL', (44, 78, 60), (240, 214, 140)),
         ('BLOMMOR', (92, 60, 96), (248, 226, 236)), ('KAFÉ', (58, 44, 38), (244, 206, 132)), ('LOPPIS', (176, 116, 40), (46, 34, 28))]
for k, (t, b, f) in enumerate(SIGNS):
    sign(t, b, f, 512 + k % 2 * 256, 192 + k // 2 * 64)
for n in range(4):
    door(n, n * 128, 384)
for n in range(6):
    shop(n, 512 + n * 256 if n < 2 else (n - 2) * 256, 384 if n < 2 else 640)

c = Cell('fan', 0, 904, 128, 32)  # the light over a door
c.paste(gradient(32, 8, (60, 66, 78), (120, 104, 82)), 0, 0, 1, 1)
for b in [(0, 0, 1, 0.16), (0, 0.84, 1, 1), (0, 0, 0.04, 1), (0.96, 0, 1, 1), (0.31, 0, 0.35, 1), (0.65, 0, 0.69, 1)]:
    c.bar(*b, tone=232, edge=0.01)
c.done()

out = os.path.join(ROOT, 'models/tex')
color.crop((0, 0, SIZE, SIZE)).save(os.path.join(out, 'facade.webp'), quality=88, method=6)
mask.resize((SIZE // 2, SIZE // 2), Image.LANCZOS).save(os.path.join(out, 'facade-mask.webp'), quality=80, method=6)
with open(os.path.join(ROOT, 'src/game3d/facade-cells.js'), 'w') as f:
    f.write('// Written by tools/draw_facade.py: x, y, width, height in the atlas (0..1, from below).\n// shop and sign have the same order: bakery, clothes, books, flowers, café, second-hand.\nexport const CELLS = {\n')
    for k, v in cells.items():
        f.write(f'  {k}: {v},\n')
    f.write('};\n')
print({k: len(v) for k, v in cells.items()}, os.path.getsize(os.path.join(out, 'facade.webp')), os.path.getsize(os.path.join(out, 'facade-mask.webp')))
