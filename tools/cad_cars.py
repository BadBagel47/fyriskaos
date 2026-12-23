#!/usr/bin/env python3
"""Draw the game's cars as CAD models (D-063, D-064).

Writes the Partdown files of each car to assets/cad/<car>/ and, with --build,
runs the CAD command of Claude 3D Builds on them and exports one STL per part:

    python3 tools/cad_cars.py --build <cad command> <work folder> [car ...]

Then run tools/convert_cad.mjs. All sizes in mm, nose along +X, Z up. The cars
are own designs without any make.
"""
import gzip
import json
import os
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# N, T: nose and tail; W: half width; hn, hc, ht: height at the nose, at the
# windscreen's foot and at the tail; xc: where the bonnet ends. The cabin is a
# foot at the height zb (front xf, rear xr) and a roof edge at H (xe, re); each
# has [x at the corners, x in the middle]. wf, wr: axles; B: door post.
CARS = {
    'sedan': dict(N=2262, T=-2275, W=910, hn=775, hc=935, ht=985, xc=980, zb=860, H=1440, xf=[880, 1090], xr=[-1930, -2010],
                  xe=[-90, 40], re=[-1240, -1310], wf=1370, wr=-1330, arch=365, doors=4, posts=[-285]),
    'estate': dict(N=2262, T=-2400, W=910, hn=775, hc=935, ht=985, xc=980, zb=860, H=1470, xf=[880, 1090], xr=[-2190, -2270],
                   xe=[-90, 40], re=[-1930, -2000], wf=1370, wr=-1370, arch=365, doors=4, posts=[-285, -1250], rails=True),
    'hatch': dict(N=1880, T=-1800, W=850, hn=800, hc=955, ht=990, xc=800, zb=870, H=1490, xf=[800, 975], xr=[-1610, -1680],
                  xe=[-40, 75], re=[-1300, -1370], wf=1190, wr=-1130, arch=350, doors=2, posts=[-420]),
    'sport': dict(N=2250, T=-2230, W=965, hn=690, hc=830, ht=890, xc=860, zb=760, H=1235, xf=[640, 860], xr=[-1700, -1770],
                  xe=[-190, -60], re=[-880, -940], wf=1400, wr=-1330, arch=378, doors=2, posts=[], spoiler=True),
}
CARS['police'] = dict(CARS['sedan'], stripe=[545, 700])


def parts(c):
    """The part files of one car: name -> text."""
    N, T, W, hn, hc, ht, zb, H = (c[k] for k in ('N', 'T', 'W', 'hn', 'hc', 'ht', 'zb', 'H'))
    yb, ye = W - 110, W - 320
    up = lambda z: (z - zb) / (H - zb)
    lerp = lambda a, b, k: a + (b - a) * k
    front = lambda z, i=0: lerp(c['xf'][i], c['xe'][i], up(z))
    rear = lambda z, i=0: lerp(c['xr'][i], c['re'][i], up(z))
    half = lambda z: lerp(yb, ye, up(z))
    r = lambda v: f'{v:.0f}'
    ring = lambda a, y, b: (f'path([{r(b[0])}, {r(-y)}], line([{r(a[0])}, {r(-y)}]), arc([{r(a[0])}, {r(y)}], through: [{r(a[1])}, 0]), '
                            f'line([{r(b[0])}, {r(y)}]), arc([{r(b[0])}, {r(-y)}], through: [{r(b[1])}, 0]))')
    seat = '  frame seat = place(origin: [0, 0, 0], z: [0, 0, 1], x: [1, 0, 0])\n'
    part = lambda name, mat, color, made, body: f'partdown 2\npart "{name}" {{\n  material {mat}\n  color "{color}"\n  made by {made}\n{body}{seat}}}\n'
    steel = '"Steel sheet" (density: 7.85 g/cm3)'
    both = lambda s: f'{s} + mirror({s}, across: y)'
    out = {}

    out['core'] = part('Core shape', steel, '#b5452f', 'stamp then weld then coat', f'''
  // Side view: a bonnet that rises to the windscreen, and the tail.
  sketch side_view on xz {{
    outline = path([{T + 45}, 250], line([{N - 52}, 250]), line([{N - 2}, 420]), line([{N}, {hn - 175}]), arc([{N - 142}, {hn}], radius: 210, way: ccw), arc([{c['xc']}, {hc}], radius: 3400, way: ccw), line([{T + 375}, {ht}]), arc([{T + 60}, {ht - 105}], radius: 420, way: ccw), line([{T}, 500]))
  }}
  lower = extrude(side_view, {2 * W}, both: true)

  // Seen from above, the nose and tail are bowed and the corners round.
  sketch plan_view on xy {{
    outline = round({ring([N - 182, N], W, [T + 85, T])}, 260)
  }}
  trim_plan = cut(plan_view, outside: true)

  // Seen from the front, the sides are widest at the shoulder and tuck in above and below.
  sketch front_view on yz {{
    half = path([0, 200], line([{W - 100}, 200]), arc([{W - 2}, 660], radius: 1100, way: ccw), arc([{W - 110}, 1050], radius: 700, way: ccw), line([0, 1050]))
    outline = half + mirror(half, across: y)
  }}
  trim_sides = cut(front_view, outside: true)
  soft_shoulder = fillet(edges(lower.sides, trim_sides.walls, convex), 45)

  // The cabin sits on the body: a wide foot at the belt line, narrow at the roof.
  sketch belt on xy({zb}) {{ outline = {ring(c['xf'], yb, c['xr'])} }}
  sketch eaves on xy({H}) {{ outline = {ring(c['xe'], ye, c['re'])} }}
  cabin = loft([belt, eaves])
  soft_roof = fillet(edges(cabin.end, cabin.sides), 60)

  // Wheel arches, right through; a dark liner fills the middle.
  sketch arches on xz {{ two = circle(r: {c['arch']}, center: [{c['wf']}, 325]) + circle(r: {c['arch']}, center: [{c['wr']}, 325]) }}
  arch_cut = cut(arches)
''')

    # Outlines shared by the body, which gets room for them, and the parts that fill it.
    e = W + 50
    seams = [f'stroke([[{c["xf"][0] - 320}, 240], [{c["xf"][0] - 320}, {hc + 15}]], width: 13)']
    if c['doors'] == 4:
        b, w = c['posts'][0] - 5, c['wr']
        seams += [f'stroke([[{b}, 240], [{b}, {ht}]], width: 13)', f'stroke([[{w + 210}, {ht + 5}], [{w + 210}, 730], [{w + 370}, 520], [{w + 400}, 240]], width: 13)']
    else:
        b = c['posts'][0] - 5 if c['posts'] else c['xf'][0] - 1400
        seams += [f'stroke([[{b}, 240], [{b}, {ht}]], width: 13)']
    plans = dict(
        head=(f'yz({N - 562})', both(f'polygon([[430, {hn - 135}], [{e}, {hn - 150}], [{e}, {hn - 15}], [480, {hn - 63}]], corner: 18)')),
        tail=(f'yz({T + 295})', both(f'polygon([[430, {ht - 245}], [{e}, {ht - 245}], [{e}, {ht - 113}], [400, {ht - 135}]], corner: 18)')),
        grille=(f'yz({N - 562})', f'rect(700, 78, center: [0, {hn - 103}], corner: 20) + polygon([[-640, 330], [640, 330], [560, 490], [-560, 490]], corner: 40)'),
        bumper=(f'yz({T + 295})', 'polygon([[-760, 200], [760, 200], [700, 420], [-700, 420]], corner: 30)'),
        seam=('xz', ' + '.join(seams)),
    )
    plan = lambda *k: ''.join(f'  sketch {n}_plan on {plans[n][0]} {{ outline = {plans[n][1]} }}\n' for n in k)

    z2 = H - 78 if H > 1300 else H - 66
    zf, zr = hc + 57, ht + 37
    if H <= 1300:
        zf, zr = hc + 45, ht + 28
    corner = 45 if H > 1300 else 30
    posts = ''.join(f' - rect(95, 800, center: [{p}, {H - 290}])' for p in c['posts'])
    zs, zt = hc + 20, H - 70
    sl, st = half(zs) - 77, half(zt) - 55
    screen = f'path([{r(front(zs) - 39)}, {r(-sl)}], arc([{r(front(zs) - 39)}, {r(sl)}], through: [{r(front(zs, 1) - 37)}, 0]), line([{r(front(zt) + 25)}, {r(st)}]), arc([{r(front(zt) + 25)}, {r(-st)}], through: [{r(front(zt, 1) + 29)}, 0]))'
    zq = ht + 20
    ql, qt = half(zq) - 67, half(zt) - 60
    rear_s = f'path([{r(rear(zt) - 22)}, {r(-qt)}], arc([{r(rear(zt) - 22)}, {r(qt)}], through: [{r(rear(zt, 1) - 18)}, 0]), line([{r(rear(zq) + 67)}, {r(ql)}]), arc([{r(rear(zq) + 67)}, {r(-ql)}], through: [{r(rear(zq, 1) + 67)}, 0]))'
    # A steep rear window (estate, small car) is cut from behind instead of from above.
    steep = abs(c['xr'][0] - c['re'][0]) < 420
    if steep:
        rear_cut = f'''  sketch rear_plan on yz({c['re'][1] + 60}) {{ outline = polygon([[{r(-ql)}, {zq + 25}], [{r(ql)}, {zq + 25}], [{r(qt)}, {zt - 10}], [{r(-qt)}, {zt - 10}]], corner: 40) }}
  rear_open = cut(rear_plan, depth: 700)
'''
    else:
        rear_cut = f'''  sketch rear_plan on xy({H + 60}) {{ outline = round({rear_s}, 35) }}
  rear_open = cut(rear_plan, depth: {H + 60 - zq})
'''
    stripe = c.get('stripe')
    band = f'  sketch stripe_plan on xz {{ outline = rect(3100, {stripe[1] - stripe[0]}, center: [0, {(stripe[0] + stripe[1]) / 2:.0f}]) }}\n' if stripe else ''
    out['body'] = part('Body', steel, '#b5452f', 'stamp then weld then coat', f'''  shape = import("core.part")

  // Window openings: the sides right through, the screens from above or behind.
  sketch side_windows on xz {{ outline = polygon([[{r(rear(zr) + 137)}, {zr}], [{r(front(zf) - 134)}, {zf}], [{r(front(z2) - 90)}, {z2}], [{r(rear(z2) + 98)}, {z2}]], corner: {corner}){posts} }}
  sides_open = cut(side_windows)
  sketch screen_plan on xy({H + 60}) {{ outline = round({screen}, 40) }}
  screen_open = cut(screen_plan, depth: {H + 60 - zs})
{rear_cut}
  // Room for lamps, grille, bumpers, sill and door gaps, which are parts of their own.
{plan(*plans)}{band}  head_room = cut(head_plan, depth: 560, from: -700)
  tail_room = cut(tail_plan, depth: 330, from: 70)
  grille_room = cut(grille_plan, depth: 310, from: -700)
  bumper_room = cut(bumper_plan, depth: 290, from: 110)
  seam_room = cut(seam_plan)
{'  stripe_room = cut(stripe_plan)' + chr(10) if stripe else ''}  sill_room = cut(below: xy(322))
''')
    g = 14
    inset = lambda p, s: [p[0] + s, p[1] + s]
    k = 10 / (H - zb)
    foot_f = [lerp(c['xf'][i], c['xe'][i], k) - g for i in (0, 1)]
    foot_r = [lerp(c['xr'][i], c['re'][i], k) + g for i in (0, 1)]
    out['glass'] = part('Glass', '"Safety glass" (density: 2.5 g/cm3)', '#66788c', 'form', f'''  // The cabin again, a little inside the pillars, so the glass sits in the openings.
  sketch belt on xy({zb + 10}) {{ outline = {ring(foot_f, yb - 9, foot_r)} }}
  sketch eaves on xy({H - 8}) {{ outline = {ring(inset(c['xe'], -g), ye - 8, inset(c['re'], g))} }}
  cabin = loft([belt, eaves])
''')
    lamp = lambda name, color, k, cut: part(name, '"Lamp glass" (density: 1.2 g/cm3)' if k in ('head', 'tail') else '"ABS"', color, 'injection_mold', f'  shape = import("core.part")\n{plan(k)}  end = cut({cut})\n  lamp = cut({k}_plan, outside: true)\n')
    out['headlamps'] = lamp('Headlamps', '#fff4d0', 'head', f'below: yz({N - 422})')
    out['taillights'] = lamp('Taillights', '#d02a1e', 'tail', f'above: yz({T + 225})')
    out['grille'] = lamp('Grille', '#5a5c60', 'grille', f'below: yz({N - 172})')
    out['bumper'] = lamp('Rear bumper', '#5a5c60', 'bumper', f'above: yz({T + 185})')
    out['seams'] = lamp('Door gaps', '#5a5c60', 'seam', 'below: xy(322)')
    out['sill'] = part('Sill', '"ABS"', '#5a5c60', 'injection_mold', '  shape = import("core.part")\n  low = cut(above: xy(322))\n')
    if stripe:
        gaps = '  gaps = cut(seam_plan)\n'
        out['stripe'] = part('Stripe', steel, '#1f4fae', 'coat', f'  shape = import("core.part")\n{plan("seam")}{band}  lamp = cut(stripe_plan, outside: true)\n{gaps}')
        # POLIS across the roof, read from behind the car; own plain letters.
        letters = {'P': [[(0, 0), (0, 1), (1, 1), (1, .48), (0, .48)]], 'O': [[(0, 0), (0, 1), (1, 1), (1, 0), (0, 0)]], 'L': [[(0, 1), (0, 0), (1, 0)]],
                   'I': [[(.5, 0), (.5, 1)]], 'S': [[(1, 1), (0, 1), (0, .5), (1, .5), (1, 0), (0, 0)]]}
        strokes = []
        for i, ch in enumerate('POLIS'):
            left = 470 - i * 205
            for line in letters[ch]:
                for (u0, v0), (u1, v1) in zip(line, line[1:]):
                    a, b = (left - 120 * u0, -1060 + 290 * v0), (left - 120 * u1, -1060 + 290 * v1)
                    strokes.append(f'rect({abs(a[1] - b[1]) + 44:.0f}, {abs(a[0] - b[0]) + 44:.0f}, center: [{(a[1] + b[1]) / 2:.0f}, {(a[0] + b[0]) / 2:.0f}])')
        out['extra'] = part('Roof letters', steel, '#1f4fae', 'coat', f'  sketch text_plan on xy({H - 4}) {{ text = {" + ".join(strokes)} }}\n  text = extrude(text_plan, 12)\n')
    mx, my = c['xf'][0], W - 175
    out['mirrors'] = part('Mirrors', '"ABS"', '#b5452f', 'injection_mold', f'''  sketch plan on xy({hc + 30}) {{ house = polygon([[{mx - 360}, {my}], [{mx - 230}, {my}], [{mx - 225}, {my + 255}], [{mx - 310}, {my + 255}]], corner: 22) }}
  right = extrude(plan, {125 if H > 1300 else 100})
  soft = fillet(edges(right.end, right.sides), 24)
  left = mirror(right + soft, across: xz)
''')
    out['small'] = part('Number plates', '"Aluminium sheet" (density: 2.7 g/cm3)', '#f2f2ee', 'stamp', f'''  sketch front_plan on yz({N - 22}) {{ plate = rect(500, 105, center: [0, {hn - 200}]) }}
  front = extrude(front_plan, 32)
  sketch back_plan on yz({T - 17}) {{ plate = rect(500, 105, center: [0, {ht - 345}]) }}
  back = extrude(back_plan, 40)
''')
    out['liner'] = part('Wheel arch liner', '"ABS"', '#5a5c60', 'thermoform', f'  sketch plan on xy(262) {{ outline = rect({N - T - 540}, {2 * W - 580}, center: [{(N + T) // 2}, 0]) }}\n  tub = extrude(plan, 440)\n')
    if c.get('rails'):
        x0, x1, y = c['re'][0] + 160, c['xe'][0] - 160, ye - 45
        out['extra'] = part('Roof rails', '"ABS"', '#5a5c60', 'form', f'''  sketch one on yz({x0}) {{ bar = rect(34, 40, center: [{y}, {H + 40}]) }}
  right = extrude(one, {x1 - x0})
  sketch feet_plan on xy({H - 20}) {{ feet = repeat(rect(90, 34), at: [[{x0 + 60}, {y}], [{(x0 + x1) // 2}, {y}], [{x1 - 60}, {y}]]) }}
  feet = extrude(feet_plan, 50)
  left = mirror(right + feet, across: xz)
''')
    if c.get('spoiler'):
        out['extra'] = part('Rear spoiler', '"ABS"', '#5a5c60', 'mold', f'''  sketch wing_plan on xz {{ wing = polygon([[{T + 40}, {ht + 95}], [{T + 300}, {ht + 70}], [{T + 300}, {ht + 92}], [{T + 40}, {ht + 128}]], corner: 8) }}
  wing = extrude(wing_plan, {2 * W - 330}, both: true)
  sketch feet_plan on xy({ht - 60}) {{ feet = repeat(rect(120, 26), at: [[{T + 190}, 480], [{T + 190}, -480]]) }}
  feet = extrude(feet_plan, 145)
''')
    tyre_r = 335 if H < 1300 else 326
    out['wheel'] = part('Tyre', '"Rubber" (density: 1.15 g/cm3)', '#5a5a5e', 'mold', f'  sketch section on xy {{ half = polygon([[222, -100], [300, -100], [{tyre_r}, -72], [{tyre_r}, 72], [300, 100], [222, 100]]) }}\n  tyre = revolve(section, axis: y)\n')
    spokes = "spin(polygon([[80, -34], [188, -74], [188, 74], [80, 34]], corner: 14), count: 5)"
    if c.get('spoiler'):
        spokes = "spin(polygon([[70, -12], [192, -30], [192, 30], [70, 12]], corner: 8), count: 10)"
    out['rim'] = part('Rim', '"6061-T6"', '#c2c6cc', 'cast then machine', f'''  // The rim's outer side looks along -Y.
  sketch face on xz(70) {{ outline = circle(r: 224) - {spokes} }}
  disc = extrude(face, 22)
  sketch dark_plan on xz(30) {{ back = circle(r: 224) }}
  drum = extrude(dark_plan, 14)
''')
    return out


def assembly(name, files, c):
    one = [n for n in files if n not in ('core', 'wheel', 'rim')]
    s = f'partdown 2\nassembly "{name}" {{\n' + ''.join(f'  use {n} = part("{n}.part")\n' for n in one)
    s += '  use tyres = part("wheel.part", copies: 4)\n  use rims = part("rim.part", copies: 4)\n  frame base = place(origin: [0, 0, 0], z: [0, 0, 1], x: [1, 0, 0])\n'
    s += ''.join(f'  joint fix_{n} = fixed(base, {n}.seat, same_way: true)\n' for n in one)
    for i, (x, y, d) in enumerate(hubs(c)):
        s += f'  frame hub_{i} = place(origin: [{x}, {y}, 326], z: [0, 0, 1], x: [{d}, 0, 0])\n  joint tyre_{i} = fixed(hub_{i}, tyres[{i}].seat, same_way: true)\n  joint rim_{i} = fixed(hub_{i}, rims[{i}].seat, same_way: true)\n'
    return s + '}\n'


def hubs(c):
    y = c['W'] - 110
    return [(c['wf'], -y, 1), (c['wr'], -y, 1), (c['wf'], y, -1), (c['wr'], y, -1)]


def main():
    args = sys.argv[1:]
    build = args[:1] == ['--build']
    cmd, work = (args[1], args[2]) if build else (None, None)
    names = args[3:] if build else args
    for name in names or CARS:
        c = CARS[name]
        d = os.path.join(ROOT, 'assets/cad', name)
        shutil.rmtree(d, ignore_errors=True)
        os.makedirs(d)
        files = parts(c)
        for n, t in files.items():
            open(os.path.join(d, f'{n}.part.txt'), 'w').write(t)
        open(os.path.join(d, 'main.asm.txt'), 'w').write(assembly(name, files, c))
        json.dump({'length': c['N'] - c['T'], 'width': 2 * c['W'], 'height': c['H'], 'hubs': hubs(c)}, open(os.path.join(d, 'car.json'), 'w'))
        if not build:
            continue
        w = os.path.join(work, name, 'project')
        shutil.rmtree(w, ignore_errors=True)
        shutil.copytree(d, w)
        log = subprocess.run([cmd, w, '--picture', os.path.join(work, name, 'look.png')], capture_output=True, text=True)
        faults = [x for x in (log.stdout + log.stderr).split('\n') if 'ERROR' in x or 'ault found' in x]
        print(name, 'ok' if not faults else '\n'.join(faults), flush=True)
        for n in files:
            if n == 'core':
                continue
            body = {'wheel': 'tyres[0]', 'rim': 'rims[0]'}.get(n, n)
            stl = os.path.join(work, name, f'{n}.stl')
            subprocess.run([cmd, w, '--stl', stl, '--body', body], capture_output=True)
            if not os.path.exists(stl):
                print(name, n, 'MISSING', flush=True)
                continue
            with open(stl, 'rb') as f, gzip.GzipFile(os.path.join(d, f'{n}.stl.gz'), 'wb', 9, mtime=0) as z:
                z.write(f.read())


main()
