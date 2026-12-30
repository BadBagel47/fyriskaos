#!/usr/bin/env python3
"""The ground of the whole map (F-072, D-077): where there is grass, gravel and
cobbles, with smooth edges, and where it is dirty and wet. Also draws the
gravel and cobble pictures and the loose details (manholes, drains, patches,
leaves, oil). Run it again when the map changes (tests/light.mjs says when):

    python3 tools/bake_ground.py        (needs numpy and Pillow)

Writes models/ground/ and src/game3d/ground-cells.js. Own drawings.
"""
import base64
import hashlib
import json
import math
import os

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'models/ground')
K = 4  # squares per metre while drawing
m = json.load(open(os.path.join(ROOT, 'data/map/centrum.json')))
W, H, G = m['width'], m['height'], m['ground']['types']
runs = np.frombuffer(base64.b64decode(m['ground']['rle']), dtype='<u2').reshape(-1, 2)
cells = np.repeat(runs[:, 0], runs[:, 1]).reshape(H, W)
R = np.random.default_rng(12)

img = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))
arr = lambda i: np.asarray(i, dtype=np.float32) / 255
big = lambda a: img(a.astype(np.float32)).resize((W * K, H * K), Image.NEAREST)
blur = lambda i, metres: i.filter(ImageFilter.GaussianBlur(metres * K))


def smooth(i, metres):
    """Round the one metre steps of the map: blur and cut at the middle."""
    return blur(i, metres).point(lambda v: 255 if v > 127 else 0)


def lines(which, extra=0.0):
    i = Image.new('L', (W * K, H * K), 0)
    d = ImageDraw.Draw(i)
    for r in m['roads']:
        wide = which(r)
        if not wide:
            continue
        wide = (wide + extra) * K
        pts = [(x * K, y * K) for x, y in r['pts']]
        d.line(pts, fill=255, width=max(1, round(wide)), joint='curve')
        for x, y in pts:
            d.ellipse([x - wide / 2, y - wide / 2, x + wide / 2, y + wide / 2], fill=255)
    return i


def noise(*sizes):
    """Soft noise, 0 to 1, with features of these sizes in metres."""
    out = np.zeros((H * K // 2, W * K // 2), np.float32)
    for n, s in enumerate(sizes):
        a = R.random((math.ceil(H / s) + 2, math.ceil(W / s) + 2)).astype(np.float32)
        out += np.asarray(Image.fromarray(a).resize((W * K // 2, H * K // 2), Image.BICUBIC)) / 2 ** n
    lo, hi = np.percentile(out, (1, 99))
    return np.clip((out - lo) / (hi - lo), 0, 1)


def save(name, i, size, quality=80):
    p = os.path.join(OUT, f'{name}.webp')
    i.resize(size, Image.BOX if i.size[0] % size[0] == 0 else Image.BILINEAR).save(p, quality=quality, method=6)
    print(f'{name}: {size[0]} x {size[1]}, {os.path.getsize(p) // 1024} kB')


os.makedirs(OUT, exist_ok=True)
is_ = lambda *n: np.isin(cells, [G[k] for k in n])
street = lines(lambda r: 0 if r['foot'] else r['w'] + (2.4 if r['kind'] == 'service' else 6) + 1)
lane = lines(lambda r: 0 if r['foot'] else r['w'])
cycle = lines(lambda r: r['w'] if r['kind'] in ('cycleway', 'pedestrian') else 0, 0.3)
walk = lines(lambda r: max(1.9, r['w']) if r['foot'] and r['kind'] not in ('cycleway', 'pedestrian') else 0)

# Lawns: the map's grass with the paths through it filled, rounded, and then
# the streets and the paths cut out along their real lines.
near = blur(big(is_('grass')), 1.6).point(lambda v: 255 if v > 70 else 0)
lawn = ImageChops.lighter(big(is_('grass')), ImageChops.multiply(near, big(is_('grass', 'path', 'bike'))))
lawn = smooth(lawn, 1.1)
hard = ImageChops.lighter(ImageChops.lighter(street, cycle), walk)
grass = ImageChops.subtract(lawn, hard)
save('grass', blur(grass, 0.55), (W * 3 // 2, H * 3 // 2))

# Every open area gets one surface, after its size and what lies around it:
# yards among houses are cobbled, the largest areas and those among lawns are
# gravel, squares and small corners keep their slabs.
def areas():
    cobble, gravel = np.zeros((H, W), bool), np.zeros((H, W), bool)
    todo = is_('slab')
    house, green = is_('building'), is_('grass')
    for y0, x0 in np.argwhere(todo):
        if not todo[y0, x0]:
            continue
        todo[y0, x0] = False
        area = [(y0, x0)]
        edge = walls = lawns = 0
        for y, x in area:
            for v, u in ((y, x + 1), (y + 1, x), (y, x - 1), (y - 1, x)):
                if not (0 <= v < H and 0 <= u < W):
                    continue
                if todo[v, u]:
                    todo[v, u] = False
                    area.append((v, u))
                elif cells[v, u] != G['slab']:
                    edge += 1
                    walls += house[v, u]
                    lawns += green[v, u]
        if len(area) < 30 or not edge:
            continue
        which = gravel if len(area) > 15000 or lawns > 0.3 * edge else cobble if walls > 0.45 * edge else None
        if which is not None:
            ys, xs = zip(*area)
            which[ys, xs] = True
    return cobble, gravel


stone, open_ground = areas()
quay = blur(big(is_('water')), 6).point(lambda v: 255 if v > 12 else 0)  # the quays keep their slabs
off = ImageChops.lighter(ImageChops.lighter(street, cycle), quay)
yard = ImageChops.subtract(smooth(big(stone), 0.8), off)
paths = ImageChops.multiply(walk, blur(lawn, 1.5).point(lambda v: 255 if v > 60 else 0))
paths = ImageChops.subtract(paths, ImageChops.lighter(street, cycle))
save('cobble', blur(yard, 0.5), (W, H))
save('gravel', blur(ImageChops.lighter(ImageChops.subtract(smooth(big(open_ground), 0.8), off), paths), 0.5), (W * 3 // 2, H * 3 // 2))

# Dirt: along the kerbs, at the foot of the houses, under trees, and in patches.
half = lambda i: arr(i.resize((W * K // 2, H * K // 2), Image.BOX))
inner = lambda i, r: np.clip(2 * half(i) * (1 - half(blur(i, r))), 0, 1)
kerb = inner(lane, 0.7)
house = np.clip(half(blur(big(is_('building')), 0.9)) * 1.6, 0, 1)
trees = Image.new('L', (W * K, H * K), 0)
d = ImageDraw.Draw(trees)
for t in m['trees']:
    r = t['canopy'] * 0.9 * K
    d.ellipse([t['x'] * K - r, t['y'] * K - r, t['x'] * K + r, t['y'] * K + r], fill=255)
patchy = noise(23, 9, 3.5, 1.4)
dirt = 0.75 * kerb + 0.55 * house + 0.35 * half(blur(trees, 1)) + 0.65 * np.clip(patchy * 1.7 - 0.75, 0, 1)
save('dirt', img(np.clip(dirt, 0, 1)), (W * 2 // 3, H * 2 // 3), 62)
# Wet: a few puddles in the gutters and where the ground is a little lower.
low = noise(17, 6, 2.2)
wet = low * 0.62 + 0.42 * inner(lane, 1.1) + 0.16 * half(yard) - 0.4 * half(lawn)
save('wet', img(np.clip(wet, 0, 1)), (W * 2 // 3, H * 2 // 3), 62)


# ---------- pictures that repeat ----------

def wrapped(size, draw, times=3):
    """A drawing that fits its own edges: drawn on nine tiles, the middle kept."""
    i = Image.new('RGB', (size * 3, size * 3))
    draw(i, ImageDraw.Draw(i), size)
    return i.crop((size, size, size * 2, size * 2))


def cobbles(i, d, s):
    i.paste((74, 68, 62), (0, 0, *i.size))
    n = 18
    step = s / n
    jig = R.random((n, n, 6))
    for row in range(n * 3):
        for col in range(-1, n * 3):
            j = jig[row % n, col % n]
            x = (col + (row % 2) * 0.5) * step + (j[0] - 0.5) * step * 0.12
            y = row * step + (j[1] - 0.5) * step * 0.12
            w, h = step * (0.86 + 0.08 * j[2]), step * (0.84 + 0.1 * j[3])
            t = 132 + 46 * j[4]
            c = (int(t), int(t * (0.95 + 0.03 * j[5])), int(t * (0.88 + 0.08 * j[5])))
            d.rounded_rectangle([x, y, x + w, y + h], step * 0.24, fill=tuple(int(v * 0.72) for v in c))
            d.rounded_rectangle([x, y, x + w * 0.94, y + h * 0.9], step * 0.24, fill=c)
            d.rounded_rectangle([x + w * 0.14, y + h * 0.1, x + w * 0.66, y + h * 0.5], step * 0.2, fill=tuple(min(255, int(v * 1.09)) for v in c))


def gravel(i, d, s):
    i.paste((186, 168, 140), (0, 0, *i.size))
    spots = [(R.random() * s, R.random() * s, 1.2 + 3.2 * R.random() ** 2, R.random()) for _ in range(5200)]
    for x, y, r, t in spots:
        v = 140 + 90 * t
        c = (int(v), int(v * 0.92), int(v * 0.78))
        for ox in range(3):
            for oy in range(3):
                X, Y = x + ox * s, y + oy * s
                d.ellipse([X - r + 0.8, Y - r + 0.9, X + r + 0.8, Y + r * 0.8 + 0.9], fill=(118, 102, 82))
                d.ellipse([X - r, Y - r * 0.8, X + r, Y + r * 0.8], fill=c)


for name, draw in (('cobbles', cobbles), ('gravels', gravel)):
    i = wrapped(1024, draw).resize((512, 512), Image.LANCZOS)
    a = np.asarray(i, dtype=np.int16) + R.integers(-6, 7, (512, 512, 1))
    p = os.path.join(OUT, f'{name}.webp')
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(p, quality=80, method=6)
    print(f'{name}: {os.path.getsize(p) // 1024} kB')

# ---------- loose details, seen from above, on a clear ground ----------

S = 512
atlas = Image.new('RGBA', (S, S), (60, 58, 56, 0))
places = {}


def put(kind, x, y, w, h, draw):
    q = 4
    i = Image.new('RGBA', (w * q, h * q), (60, 58, 56, 0))
    draw(ImageDraw.Draw(i), w * q, h * q, i)
    atlas.paste(i.resize((w, h), Image.LANCZOS), (x, y))
    places.setdefault(kind, []).append([round(v / S, 5) for v in (x + 1, S - y - h + 1, w - 2, h - 2)])


def manhole(k):
    def draw(d, w, h, i):
        c = w / 2
        ring = lambda r, f: d.ellipse([c - r * c, c - r * c, c + r * c, c + r * c], fill=f)
        ring(0.98, (46, 44, 42, 255))
        ring(0.92, (126, 120, 112, 255))
        ring(0.80, (44, 42, 40, 255))
        ring(0.76, (92, 88, 84, 255))
        for a in range(-6, 7):
            for b in range(-6, 7):
                x, y = a * 0.115, b * 0.115
                if math.hypot(x, y) > 0.68:
                    continue
                r = 0.036
                X, Y = c + x * c, c + y * c
                if k == 0:
                    d.rectangle([X - r * c, Y - r * c, X + r * c, Y + r * c], fill=(118, 112, 104, 255) if (a + b) % 2 else (66, 62, 60, 255))
                else:
                    d.ellipse([X - r * c, Y - r * c, X + r * c, Y + r * c], fill=(124, 118, 110, 255) if max(abs(a), abs(b)) % 2 else (60, 57, 55, 255))
    return draw


def drain(d, w, h, i):
    d.rounded_rectangle([2, 2, w - 2, h - 2], w * 0.05, fill=(52, 50, 48, 255))
    d.rounded_rectangle([w * 0.06, h * 0.08, w * 0.94, h * 0.92], w * 0.04, fill=(112, 107, 100, 255))
    for k in range(8):
        x = w * (0.13 + k * 0.097)
        d.rounded_rectangle([x, h * 0.17, x + w * 0.05, h * 0.83], w * 0.02, fill=(20, 19, 19, 255))


def patch(seed):
    def draw(d, w, h, i):
        r = np.random.default_rng(seed)
        box = [w * 0.06, h * 0.08, w * 0.94, h * 0.92]
        pts = [(box[0], box[1]), (box[2], box[1] + h * 0.05 * r.random()), (box[2] - w * 0.05 * r.random(), box[3]), (box[0] + w * 0.04 * r.random(), box[3] - h * 0.06 * r.random())]
        if seed % 2:
            pts.insert(3, (w * 0.45, box[3]))
            pts.insert(4, (w * 0.45, h * 0.7))
            pts.insert(5, (box[0], h * 0.7))
            pts.pop()
        d.polygon(pts, fill=(74, 73, 77, 170))
        for _ in range(900):
            x, y = r.random() * w, r.random() * h
            t = int(62 + 50 * r.random())
            if i.getpixel((int(x), int(y)))[3]:
                d.ellipse([x - 3, y - 3, x + 3, y + 3], fill=(t, t, t + 2, 190))
        d.line(pts + [pts[0]], fill=(38, 37, 39, 225), width=max(3, w // 56), joint='curve')
    return draw


def leaves(seed, many):
    def draw(d, w, h, i):
        r = np.random.default_rng(seed)
        for _ in range(many):
            x, y = w / 2 + r.normal() * w * 0.17, h / 2 + r.normal() * h * 0.17
            a, s = r.random() * math.tau, w * (0.022 + 0.018 * r.random())
            if not (s * 2 < x < w - s * 2 and s * 2 < y < h - s * 2):
                continue
            c = [(150, 128, 44), (122, 134, 52), (168, 104, 40), (96, 112, 48), (138, 82, 38)][r.integers(5)]
            for off, col in ((s * 0.35, (30, 26, 20, 110)), (0, (*c, 255))):
                d.polygon([(x + off + math.cos(a + t) * s * k, y + off + math.sin(a + t) * s * k) for t, k in ((0, 2), (0.6, 1.1), (2.2, 1), (math.pi, 1.7), (4.1, 1), (5.7, 1.1))], fill=col)
    return draw


def oil(seed):
    def draw(d, w, h, i):
        r = np.random.default_rng(seed)
        m_ = Image.new('L', (w, h), 0)
        e = ImageDraw.Draw(m_)
        for _ in range(16):
            x, y, s = w / 2 + r.normal() * w * 0.12, h / 2 + r.normal() * h * 0.12, w * (0.03 + 0.09 * r.random())
            e.ellipse([x - s, y - s * 0.8, x + s, y + s * 0.8], fill=190)
        i.paste((24, 23, 25, 255), (0, 0, w, h))
        i.putalpha(m_.filter(ImageFilter.GaussianBlur(w * 0.02)))
    return draw


put('manhole', 0, 0, 96, 96, manhole(0))
put('manhole', 96, 0, 96, 96, manhole(1))
put('drain', 192, 0, 96, 64, drain)
for k in range(4):
    put('patch', k * 128, 100, 128, 96, patch(k))
for k in range(4):
    put('leaves', k * 128, 200, 128, 128, leaves(20 + k, (26, 40, 16, 60)[k]))
for k in range(3):
    put('oil', 292 + k * 72, 0, 72, 72, oil(40 + k))
atlas.save(os.path.join(OUT, 'details.webp'), quality=88, method=6, exact=True)
print('details:', os.path.getsize(os.path.join(OUT, 'details.webp')) // 1024, 'kB')
with open(os.path.join(ROOT, 'src/game3d/ground-cells.js'), 'w') as f:
    f.write('// Written by tools/bake_ground.py: x, y, width, height in models/ground/details.webp (0..1, from below).\nexport const DETAILS = {\n')
    for k, v in places.items():
        f.write(f'  {k}: {json.dumps(v)},\n')
    f.write('};\n')
json.dump({'from': hashlib.sha256(open(os.path.join(ROOT, 'data/map/centrum.json'), 'rb').read()).hexdigest()}, open(os.path.join(OUT, 'ground.json'), 'w'))
