// Landmarks of central Uppsala as their own models (F-005): the cathedral
// (Domkyrkan), the castle (Slottet) on its terrace, and the bell tower
// Gunillaklockan. Placed and turned after their outlines in the map.
// Simplified, built from boxes, cylinders and cones like the rest.

import { matte } from './effects.js';
import { TILT } from './sight.js';
import * as THREE from '../../vendor/three/three.module.js';
import { Builder, m4, gableRoof } from '../stiltest/geo.js';

const BRICK = 0xa44a36;
const BRICK_DARK = 0x8e3f30;
const COPPER = 0x3c7564;
const STONE = 0xc9c0b2;
const CASTLE = 0xd8937e;
const WHITE = 0xf2ece2;

// Local coordinates of an outline from the map, turned by `angle`: x along,
// z across, both from 0 in the corner. Returns at(x, y, z, turn).
function frame(pts, angle) {
  const ux = Math.cos(angle);
  const uz = Math.sin(angle);
  const x0 = Math.min(...pts.map(([x, z]) => x * ux + z * uz));
  const z0 = Math.min(...pts.map(([x, z]) => z * ux - x * uz));
  const place = m4(x0 * ux - z0 * uz, 0, x0 * uz + z0 * ux, -angle);
  return (x, y, z, rot = 0) => place.clone().multiply(m4(x, y, z, rot));
}
// The outline's length direction: of all its points, or of its longest side.
function principal(pts) {
  const mid = [0, 1].map((k) => pts.reduce((s, p) => s + p[k], 0) / pts.length);
  let xx = 0, zz = 0, xz = 0;
  for (const p of pts) {
    xx += (p[0] - mid[0]) ** 2;
    zz += (p[1] - mid[1]) ** 2;
    xz += (p[0] - mid[0]) * (p[1] - mid[1]);
  }
  return 0.5 * Math.atan2(2 * xz, xx - zz);
}
function longest(pts) {
  let best = 0;
  let angle = 0;
  pts.forEach(([ax, az], i) => {
    const [bx, bz] = pts[(i + 1) % pts.length];
    const d = Math.hypot(bx - ax, bz - az);
    if (d > best) [best, angle] = [d, Math.atan2(bz - az, bx - ax)];
  });
  return angle;
}

export function buildLandmarks(map, mats) {
  const group = new THREE.Group();
  const marks = []; // per landmark: how high it is at points 3 m apart
  // One landmark. make() gets layer(eaves): builders for walls, roofs and trim
  // of the parts whose walls end at that height (a part sinks by its own
  // eaves). Each landmark has its own meshes, so the ones out of view are skipped.
  const build = (make) => {
    const layers = new Map();
    make((eaves) => {
      if (!layers.has(eaves)) layers.set(eaves, { wall: new Builder(), roof: new Builder(), trim: new Builder() });
      return layers.get(eaves);
    });
    const high = new Map();
    for (const [kinds, mat] of [[['wall'], mats.wallMark], [['roof', 'trim'], mats.plainMark]]) {
      const all = new Builder();
      const sink = [];
      for (const [eaves, B] of layers)
        for (const k of kinds) {
          for (const list of ['pos', 'nor', 'col']) for (const v of B[k][list]) all[list].push(v);
          for (let i = 0; i < B[k].pos.length; i += 3) sink.push(marks.length, 0, 0, eaves);
        }
      const geo = all.build({ outline: false });
      geo.setAttribute('sink', new THREE.Float32BufferAttribute(sink, 4));
      heights(all.pos, high);
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData.solid = true;
      group.add(m);
    }
    marks.push([...high].map(([key, h]) => [...key.split(',').map((v) => v * 3), h]));
  };
  for (const b of map.houses) {
    if (!b.landmark || !b.outline) continue;
    if (b.landmark === 'domkyrkan') build((layer) => cathedral(layer, frame(b.outline, principal(b.outline))));
    if (b.landmark === 'slottet') build((layer) => castle(layer, frame(b.outline, longest(b.outline))));
  }
  const g = map.places.gunillaklockan;
  if (g) build((layer) => bellTower(layer(9), (x, y, z, rot = 0) => m4(g[0] + x, y, g[1] + z, rot)));

  // Lower a landmark, in about half a second, when it would hide the player
  // or the street close by (B-075); otherwise it stands in its full height.
  function update(px, pz, dt, down) {
    marks.forEach((points, i) => {
      const hides = points.some(([x, z, h]) => Math.abs(x - px) < 14 && z - pz > -2 && z - pz < h * Math.tan(TILT) + 4);
      const now = down.getComponent(i);
      down.setComponent(i, now + ((hides ? 1 : 0) - now) * (1 - Math.exp(-6 * dt)));
    });
  }
  return { group, update, marks };
}

// The greatest height in each 3 m square, from a list of triangles.
function heights(pos, high) {
  for (let i = 0; i < pos.length; i += 9) {
    const top = Math.max(pos[i + 1], pos[i + 4], pos[i + 7]);
    if (top < 3) continue;
    const xs = [pos[i], pos[i + 3], pos[i + 6]];
    const zs = [pos[i + 2], pos[i + 5], pos[i + 8]];
    const len = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
    const n = Math.max(1, Math.ceil(len / 3));
    for (let a = 0; a <= n; a++)
      for (let b = 0; a + b <= n; b++) {
        const w = [a / n, b / n, 1 - (a + b) / n];
        const y = pos[i + 1] * w[0] + pos[i + 4] * w[1] + pos[i + 7] * w[2];
        const key = `${Math.round((xs[0] * w[0] + xs[1] * w[1] + xs[2] * w[2]) / 3)},${Math.round((zs[0] * w[0] + zs[1] * w[1] + zs[2] * w[2]) / 3)}`;
        if (y > (high.get(key) || 3)) high.set(key, y);
      }
  }
}

// Uppsala cathedral, after its outline in the map (120 x 50 m, x from the
// west front): a high nave with lower aisles, transept, choir, two west towers
// with slender green spires, buttresses and pointed windows.
function cathedral(layer, at) {
  const GLASS = 0x3d4a5c;
  const low = layer(12); // aisles and the ring round the choir
  const high = layer(24); // nave, transept, choir, towers
  const mid = 27; // the nave's middle line
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const flat = (x, y, z) => new THREE.Matrix4().makeScale(x, y, z);
  // A pointed window on a wall along x (turned: along z).
  const pointed = (B, x, y, z, w, h, turned) => {
    B.trim.add(box(turned ? 0.3 : w, h, turned ? w : 0.3), GLASS, at(x, y, z));
    B.trim.add(new THREE.ConeGeometry(w * 0.7, w, 4, 1, false, Math.PI / 4), GLASS, at(x, y + h / 2 + w / 2, z).multiply(turned ? flat(0.15, 1, 1) : flat(1, 1, 0.15)));
  };
  // Aisles with lean-to roofs.
  low.wall.add(box(94, 12, 38), BRICK, at(53, 6, mid));
  low.trim.add(box(94.6, 0.5, 38.6), BRICK_DARK, at(53, 12, mid));
  low.roof.add(gableRoof(94, 38, 9, 0.4), COPPER, at(53, 12, mid));
  low.wall.add(new THREE.CylinderGeometry(19, 19, 12, 12, 1, false, 0, Math.PI), BRICK, at(99, 6, mid));
  low.roof.add(new THREE.CylinderGeometry(8, 19.4, 6, 12, 1, false, 0, Math.PI), COPPER, at(99, 15, mid));
  // Nave, choir and transept.
  high.wall.add(box(96, 24, 16), BRICK, at(54, 12, mid));
  high.roof.add(gableRoof(96, 16, 9, 0.5), COPPER, at(54, 24, mid));
  high.wall.add(new THREE.CylinderGeometry(8, 8, 24, 10, 1, false, 0, Math.PI), BRICK, at(101, 12, mid));
  high.roof.add(new THREE.ConeGeometry(8.5, 9, 10, 1, false, 0, Math.PI), COPPER, at(101, 28.5, mid));
  high.wall.add(box(15, 24, 47), BRICK, at(64, 12, 26));
  high.roof.add(gableRoof(47, 15, 8.5, 0.5), COPPER, at(64, 24, 26, Math.PI / 2));
  high.trim.add(box(1.2, 11, 1.2), COPPER, at(64, 38, mid)); // ridge turret
  high.trim.add(new THREE.ConeGeometry(1.1, 6, 6), COPPER, at(64, 46, mid));
  for (const [z, s] of [[2.4, -1], [49.6, 1]]) {
    pointed(high, 64, 13, z, 5, 11);
    for (const dx of [-7, 7]) high.trim.add(box(1.6, 20, 1.6), BRICK_DARK, at(64 + dx, 10, z + s * 0.5));
  }
  // Buttresses and windows along both sides and round the choir.
  for (let x = 19; x < 98; x += 6.5) {
    if (Math.abs(x - 64) < 9) continue;
    for (const s of [-1, 1]) {
      low.trim.add(box(1.5, 10, 1.8), BRICK_DARK, at(x, 5, mid + s * 19.6));
      low.trim.add(new THREE.ConeGeometry(1.1, 1.6, 4, 1, false, Math.PI / 4), COPPER, at(x, 10.8, mid + s * 19.6));
      pointed(low, x + 3.2, 6, mid + s * 19.05, 2.4, 5);
      pointed(high, x + 3.2, 21, mid + s * 8.05, 2, 2.4);
    }
  }
  for (let k = 0; k < 7; k++) {
    const a = ((k + 0.5) / 7) * Math.PI;
    const m = at(99, 0, mid, a);
    low.trim.add(box(1.5, 10, 1.8), BRICK_DARK, m.clone().multiply(m4(0, 5, 19.4)));
    if (k < 6) low.trim.add(box(2.4, 5.5, 0.3), GLASS, at(99, 0, mid, a + Math.PI / 14).multiply(m4(0, 6.2, 18.95)));
  }
  // West front: two square towers with spires, a rose window and the portal.
  const tw = 13;
  for (const z of [13, 41]) {
    high.wall.add(box(tw, 46, tw), BRICK, at(7.2, 23, z));
    for (const y of [16, 30, 45.6]) high.trim.add(box(tw + 0.8, 0.7, tw + 0.8), BRICK_DARK, at(7.2, y, z));
    for (const y of [22, 36])
      for (const d of [-2.4, 2.4]) {
        for (const s of [-1, 1]) pointed(high, 7.2 + d, y, z + s * (tw / 2 + 0.05), 1.8, 6);
        for (const s of [-1, 1]) pointed(high, 7.2 + s * (tw / 2 + 0.05), y, z + d, 1.8, 6, true);
      }
    high.roof.add(new THREE.CylinderGeometry(tw * 0.42, tw * 0.52, 4, 8), COPPER, at(7.2, 48, z));
    high.roof.add(new THREE.ConeGeometry(tw * 0.42, 32, 8), COPPER, at(7.2, 66, z));
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) high.roof.add(new THREE.ConeGeometry(1.1, 6, 6), COPPER, at(7.2 + dx * 5.6, 49, z + dz * 5.6));
    high.trim.add(new THREE.SphereGeometry(0.7, 8, 6), 0xd4aa48, at(7.2, 82.4, z));
  }
  high.wall.add(box(9, 30, 16), BRICK, at(8, 15, mid));
  high.roof.add(gableRoof(9, 16, 7, 0.3), COPPER, at(8, 30, mid));
  high.trim.add(new THREE.CylinderGeometry(3.6, 3.6, 0.4, 16), GLASS, at(3.4, 20, mid).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2)));
  high.trim.add(box(0.6, 8, 6.4), STONE, at(3.3, 4, mid));
  high.trim.add(box(0.7, 6.4, 4.2), 0x4a2e22, at(3.2, 3.2, mid));
}

// Uppsala castle, after its outline in the map (x along the long wing, from its
// northern tower): a long wing, a south wing with two blocks, and three round
// towers with domes. Salmon-red walls, white trim, dark roofs.
function castle(layer, at) {
  const B = layer(17);
  const DARK = 0x3e4246;
  const GLASS = 0x3a4656;
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const wing = (x0, x1, z0, z1, h, rise) => {
    const [w, d] = [x1 - x0, z1 - z0];
    const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
    B.wall.add(box(w, h, d), CASTLE, at(x, h / 2, z));
    B.trim.add(box(w + 0.5, 1.2, d + 0.5), STONE, at(x, 0.6, z));
    for (const y of [6.4, 11.8]) B.trim.add(box(w + 0.3, 0.3, d + 0.3), WHITE, at(x, y, z));
    B.trim.add(box(w + 0.9, 0.7, d + 0.9), WHITE, at(x, h, z));
    B.roof.add(w >= d ? gableRoof(w, d, rise, 0.5) : gableRoof(d, w, rise, 0.5), DARK, at(x, h + 0.3, z, w >= d ? 0 : Math.PI / 2));
    // Windows in three rows on all four sides, with white frames.
    const row = (n, place) => {
      for (let k = 0; k < n; k++)
        for (const y of [3.9, 9.2, 14.3]) {
          B.trim.add(box(1.7, 2.6, 0.16), WHITE, place(k).multiply(m4(0, y, 0)));
          B.trim.add(box(1.2, 2.1, 0.24), GLASS, place(k).multiply(m4(0, y, 0)));
        }
    };
    const nx = Math.floor(w / 3.8);
    const nz = Math.floor(d / 3.8);
    for (const s of [z0 - 0.05, z1 + 0.05]) row(nx, (k) => at(x0 + ((k + 0.5) * w) / nx, 0, s));
    for (const s of [x0 - 0.05, x1 + 0.05]) row(nz, (k) => at(s, 0, z0 + ((k + 0.5) * d) / nz, Math.PI / 2));
  };
  wing(12, 152, 10.2, 22.3, 17, 5.5);
  wing(136.8, 152, 16, 84, 17, 6.5);
  wing(124.6, 137.5, 31.4, 58.2, 14, 5);
  wing(119.4, 152.2, 79, 104, 17, 8);
  for (const [x, z, r, h] of [[9, 9, 9, 25], [151.3, 8.5, 7.8, 22], [150, 104, 10, 25]]) {
    B.wall.add(new THREE.CylinderGeometry(r, r + 0.3, h, 20), CASTLE, at(x, h / 2, z));
    for (const y of [1.2, h]) B.trim.add(new THREE.CylinderGeometry(r + 0.5, r + 0.5, 0.7, 20), y > 2 ? WHITE : STONE, at(x, y, z));
    B.roof.add(new THREE.SphereGeometry(r + 0.1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), DARK, at(x, h + 0.3, z).multiply(new THREE.Matrix4().makeScale(1, 0.85, 1)));
    B.roof.add(new THREE.CylinderGeometry(1.4, 1.6, 3, 8), WHITE, at(x, h + r * 0.85 + 1.4, z));
    B.roof.add(new THREE.ConeGeometry(1.9, 3.2, 8), DARK, at(x, h + r * 0.85 + 4.5, z));
    const n = Math.round(r * 1.5);
    for (let k = 0; k < n; k++)
      for (const y of [4, 10, 16, 21]) {
        if (y > h - 3) continue;
        const m = at(x, y, z, (k / n) * Math.PI * 2);
        B.trim.add(box(1.7, 2.6, 0.2), WHITE, m.clone().multiply(m4(0, 0, r + 0.12)));
        B.trim.add(box(1.2, 2.1, 0.3), GLASS, m.multiply(m4(0, 0, r + 0.12)));
      }
  }
  // The gate in the south wing.
  B.trim.add(box(0.7, 6.4, 5), STONE, at(152.2, 3.2, 47));
  B.trim.add(box(0.8, 4.8, 3.2), 0x3b2a20, at(152.3, 2.4, 47));
}

// Gunillaklockan: a small pink bell tower with a curved copper cap.
function bellTower({ wall, roof, trim }, at) {
  wall.add(new THREE.BoxGeometry(5, 9, 5), 0xe7a08a, at(0, 4.5, 0));
  trim.add(new THREE.BoxGeometry(5.6, 0.5, 5.6), WHITE, at(0, 9, 0));
  for (const r of [0, Math.PI / 2]) trim.add(new THREE.BoxGeometry(1.6, 2.4, 5.1), 0x2a2a2e, at(0, 7, 0, r));
  roof.add(new THREE.CylinderGeometry(1.2, 3.4, 3.4, 8), COPPER, at(0, 10.9, 0));
  roof.add(new THREE.SphereGeometry(1.3, 8, 6), COPPER, at(0, 13, 0));
  roof.add(new THREE.ConeGeometry(0.5, 2.4, 8), COPPER, at(0, 15, 0));
  trim.add(new THREE.SphereGeometry(0.3, 6, 4), 0xd4aa48, at(0, 16.3, 0));
  trim.add(new THREE.BoxGeometry(6.4, 0.6, 6.4), STONE, at(0, 0.3, 0));
}

// Signs at the places the game uses (F-011, F-005): health centres, the
// police station, the sandwich kiosk and the nation. Own invented designs.
export function buildPlaceSigns(map) {
  const group = new THREE.Group();
  const P = map.places;
  const make = (text, bg, fg, icon) => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = bg;
    g.fillRect(0, 0, 512, 128);
    g.strokeStyle = fg;
    g.lineWidth = 8;
    g.strokeRect(6, 6, 500, 116);
    g.fillStyle = fg;
    g.font = 'bold 54px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, icon ? 290 : 256, 66);
    if (icon) icon(g);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  // A green heart, not a red cross (the red cross emblem is protected).
  const heart = (g) => {
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(64, 96);
    g.bezierCurveTo(20, 66, 26, 26, 64, 44);
    g.bezierCurveTo(102, 26, 108, 66, 64, 96);
    g.fill();
  };
  const board = (x, z, tex, w = 6) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 4), matte({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.25 }));
    m.position.set(x, 4.2, z);
    group.add(m);
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 4.2, 6), matte({ color: 0x3a3e44 }));
      post.position.set(x + s * (w / 2 - 0.3), 2.1, z - 0.05);
      group.add(post);
    }
  };
  for (const v of P.vardcentraler) board(v[0], v[1], make('VÅRDCENTRAL', '#2f8a5a', '#ffffff', heart));
  board(P.polis[0], P.polis[1], make('POLIS', '#1f4fae', '#ffffff'));
  board(P.kiosk[0], P.kiosk[1], make('MACKBAREN', '#f0a43a', '#2a1a10'));
  board(P.nation[0], P.nation[1], make('PUNSCHBERGS NATION', '#d96aa0', '#ffffff'), 8);
  return group;
}
