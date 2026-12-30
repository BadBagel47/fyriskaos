"""The light of the whole map (F-071), from the heights tools/bake_light.cjs measured.

Usage: python3 tools/bake_light.py <folder>   (started by bake_light.cjs)

Writes grey pictures to models/light/, north up, all covering the whole map:
  sun-day, sun-eve    how much sun reaches the ground, by day and in the evening
  high-day, high-eve  how high the shadow reaches, for walls and things that
                      stand up: metres = (value / 255)^2 * 45
  sky                 how much of the sky the ground sees
  glow                light from lamps and lit windows on the ground, as its root
The sun always stands in the same direction and only sinks, so one picture for
the day and one for the evening are enough; the game fades between them.
"""
import hashlib
import json
import math
import os
import sys

import numpy as np
from PIL import Image

WORK = sys.argv[1]
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'models/light')
HIGH = 45.0
LAMP = 4.6  # height of a lantern
info = json.load(open(os.path.join(WORK, 'info.json')))
W, H, N = info['width'], info['height'], info['per']
read = lambda n: np.fromfile(os.path.join(WORK, n), dtype='<u2').reshape(H * N, W * N).astype(np.float32) / 100
houses, trees = read('houses.u16'), read('trees.u16')


def shift(a, dx, dz, fill):
    """The value dx, dz squares away."""
    out = np.full_like(a, fill)
    h, w = a.shape
    if abs(dx) < w and abs(dz) < h:
        out[max(0, -dz):min(h, h - dz), max(0, -dx):min(w, w - dx)] = a[max(0, dz):min(h, h + dz), max(0, dx):min(w, w + dx)]
    return out


def shadow_height(field, elev):
    """How high the shadow reaches at each place. The sun stands almost due
    west, so one step is one square in x. Doubling: after n rounds the first
    2^n steps towards the sun are covered."""
    az = math.radians(info['sun']['az'])
    sx, sz = math.sin(az), -math.cos(az)
    drop = math.tan(math.radians(elev)) / N / abs(sx)
    side = 1 if sx > 0 else -1
    m = shift(field, side, 0, 0) - drop
    n = 1
    while n * drop < 90 and n < W * N:
        m = np.maximum(m, shift(m, side * n, round(sz / abs(sx) * n), -99) - n * drop)
        n *= 2
    return np.maximum(m, 0)


def rough(a, r=3):
    """Without chimneys, bays and other things narrower than 2r + 1 squares:
    in the coarse height picture they would only be stains."""
    for best in (np.minimum, np.maximum):
        for dx, dz in ((1, 0), (0, 1)):
            b = a
            for k in range(1, r + 1):
                b = best(b, best(shift(a, dx * k, dz * k, 0), shift(a, -dx * k, -dz * k, 0)))
            a = b
    return a


def smaller(a, k):
    h, w = a.shape[0] // k * k, a.shape[1] // k * k
    return a[:h, :w].reshape(h // k, k, w // k, k).mean((1, 3))


def blur(a, times=1):
    for _ in range(times):
        a = np.pad(a, 1, mode='edge')
        a = (a[:-2] + 2 * a[1:-1] + a[2:]) / 4
        a = (a[:, :-2] + 2 * a[:, 1:-1] + a[:, 2:]) / 4
    return a


def spread(a, inside, rounds):
    """Let the values outside the houses run a little way in under the walls,
    so that the picture is not mixed with the houses' own squares at the edge."""
    a = a.copy()
    known = ~inside
    for _ in range(rounds):
        total = np.zeros_like(a)
        count = np.zeros_like(a)
        for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, 1), (1, -1), (-1, -1)):
            k = shift(known.astype(np.float32), dx, dz, 0)
            total += shift(a, dx, dz, 0) * k
            count += k
        new = ~known & (count > 0)
        a[new] = total[new] / count[new]
        known |= new
    return a


def save(name, a, size, quality):
    a = a.copy()
    a[[0, -1], :] = a[[1, -2], :]
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).resize(size, Image.BILINEAR)
    p = os.path.join(OUT, f'{name}.webp')
    im.save(p, quality=quality, method=6)
    print(f'{name}: {size[0]} x {size[1]}, {os.path.getsize(p) // 1024} kB')


os.makedirs(OUT, exist_ok=True)
fine = (W * N // 2, H * N // 2)
building = houses > 2.6
for name, elev in (('day', info['sun']['dayElev']), ('eve', info['sun']['eveElev'])):
    hard = shadow_height(houses, elev)
    leafy = shadow_height(trees, elev)
    sun = np.where(hard > 0.15, 0.0, 1.0) * np.where(leafy > 0.15, 0.22, 1.0)
    sun = spread(smaller(sun, 2), smaller(building.astype(np.float32), 2) > 0.3, 3)
    save(f'sun-{name}', blur(sun, 1 if name == 'day' else 2), fine, 82)
    big = shadow_height(rough(houses), elev)
    high = spread(smaller(np.maximum(big, leafy), N), smaller(building.astype(np.float32), N) > 0.3, 1)
    save(f'high-{name}', np.sqrt(np.clip(high, 0, HIGH) / HIGH), (W, H), 82)

# The sky: how high the horizon is in sixteen directions.
low = smaller(houses, N)
inside = smaller(building.astype(np.float32), N) > 0.3
sky = np.zeros_like(low)
for k in range(16):
    a = (k + 0.5) * math.pi / 8
    steep = np.zeros_like(low)
    for d in (1, 2, 3, 4.5, 6.5, 9, 13, 18, 26, 38):
        steep = np.maximum(steep, shift(low, round(math.cos(a) * d), round(math.sin(a) * d), 0) / d)
    sky += 1 / (1 + steep * steep) / 16
sky *= 1 - 0.4 * blur((smaller(trees, N) > 1).astype(np.float32), 3)
sky = blur(spread(sky, inside, 3))
save('sky', sky, (W * 3 // 4, H * 3 // 4), 82)

# Lamps: full strength straight below, less further out, none behind houses.
glow = np.zeros_like(low)
tall = np.where(low > 2.5, low, 0)


def window_of(x, z, r):
    x0, x1 = max(0, int(x) - r), min(W, int(x) + r + 1)
    z0, z1 = max(0, int(z) - r), min(H, int(z) + r + 1)
    if x0 >= x1 or z0 >= z1:
        return None
    zz, xx = np.mgrid[z0:z1, x0:x1]
    return (slice(z0, z1), slice(x0, x1)), xx + 0.5 - x, zz + 0.5 - z


for x, z in np.fromfile(os.path.join(WORK, 'lamps.f32'), dtype='<f4').reshape(-1, 2):
    got = window_of(x, z, 16)
    if not got:
        continue
    at, dx, dz = got
    d2 = dx * dx + dz * dz
    e = LAMP ** 3 / (d2 + LAMP ** 2) ** 1.5
    seen = np.ones_like(e)
    for f in np.linspace(0.12, 0.92, 9):
        px = np.clip((x + dx * f).astype(int), 0, W - 1)
        pz = np.clip((z + dz * f).astype(int), 0, H - 1)
        seen *= tall[pz, px] < LAMP * (1 - f) + 0.5
    glow[at] += e * seen
# Lit windows and shop windows, by size, strength and angle.
for x, y, z, nx, nz, area, lit in np.fromfile(os.path.join(WORK, 'windows.f32'), dtype='<f4').reshape(-1, 7):
    got = window_of(x, z, 11)
    if not got or y > 9:
        continue
    at, dx, dz = got
    n = math.hypot(nx, nz)
    d2 = dx * dx + dz * dz + y * y
    out = np.maximum(0, (dx * nx + dz * nz) / n)
    glow[at] += 1.5 * lit * area * out * y / (math.pi * d2 * d2)
glow = blur(spread(glow, inside, 3))
save('glow', np.sqrt(np.clip(glow, 0, 1.6) / 1.6), (W * 3 // 4, H * 3 // 4), 82)

# What the light was made from, for tests/light.mjs.
stamp = hashlib.sha256()
for f in ('data/map/centrum.json', 'src/citymap.js', 'src/game3d/landmarks.js'):
    stamp.update(open(os.path.join(ROOT, f), 'rb').read())
json.dump({'from': stamp.hexdigest(), 'high': HIGH, 'glow': 1.6}, open(os.path.join(OUT, 'light.json'), 'w'))
