// Turn a car designed in Claude 3D Builds (assets/cad/<name>: the design's
// text files and one STL per part, in mm, Z up, nose along +X) into a light
// model for the game (D-063): models/cad.bin, same format as the other models
// (tools/convert_models.mjs).
//   1. weld and simplify each part (meshoptimizer),
//   2. drop triangles nobody can see from the side or from above,
//   3. make normals that are smooth over curves and sharp at edges,
//   4. sort the parts into paint, glass and details; the details keep the
//      colours that the game's cars use, so the lamps are recognised.
// The designs are written by tools/cad_cars.py (D-064).
// Usage: node tools/convert_cad.mjs   (needs the dev dependencies)

import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { MeshoptSimplifier } from 'meshoptimizer';

await MeshoptSimplifier.ready;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Part file -> kind, colour (sRGB) and how far (mm) the surface may move.
const PARTS = {
  body: { kind: 'paint', color: 0xffffff, err: 5 },
  mirrors: { kind: 'paint', color: 0xffffff, err: 12 },
  glass: { kind: 'glass', color: 0xffffff, err: 6 },
  headlamps: { kind: 'det', color: 0xfff4d0, err: 6 },
  taillights: { kind: 'det', color: 0xd02a1e, err: 6 },
  grille: { kind: 'det', color: 0x1b1b1f, err: 8 },
  bumper: { kind: 'det', color: 0x1f2024, err: 8 },
  sill: { kind: 'det', color: 0x1f2024, err: 10 },
  seams: { kind: 'det', color: 0x17171a, err: 5 },
  small: { kind: 'det', color: 0xe9e8e2, err: 1 },
  liner: { kind: 'det', color: 0x0e0e10, err: 1 },
  wheel: { kind: 'det', color: 0x1b1b1f, err: 16, hubs: true },
  rim: { kind: 'det', color: 0x9a9ea6, err: 11, hubs: true },
  stripe: { kind: 'det', color: 0x1f4fae, err: 5 },
  extra: { kind: 'det', color: 0x1f2024, err: 2 },
};
const CARS = ['sedan', 'estate', 'hatch', 'sport', 'police'];
const COLOR = { police: { extra: 0x1f4fae } };

// Binary STL in mm, Z up -> metres, Y up, welded.
function loadStl(file) {
  const b = zlib.gunzipSync(fs.readFileSync(file));
  const n = b.readUInt32LE(80);
  const at = new Map();
  const pos = [];
  const idx = [];
  for (let t = 0; t < n; t++) {
    const tri = [];
    for (let k = 0; k < 3; k++) {
      const o = 84 + t * 50 + 12 + k * 12;
      const p = [b.readFloatLE(o), b.readFloatLE(o + 4), b.readFloatLE(o + 8)];
      const key = p.map((v) => Math.round(v * 50)).join();
      if (!at.has(key)) {
        at.set(key, pos.length / 3);
        pos.push(p[0] / 1000, p[2] / 1000, -p[1] / 1000);
      }
      tri.push(at.get(key));
    }
    if (tri[0] !== tri[1] && tri[1] !== tri[2] && tri[0] !== tri[2]) idx.push(...tri);
  }
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx) };
}

function simplify(m, errMm) {
  const [idx] = MeshoptSimplifier.simplify(m.idx, m.pos, 3, 0, errMm / 1000, ['ErrorAbsolute']);
  return { pos: m.pos, idx };
}

// Triangles as a plain list with part numbers, after placing the wheels.
function place(m, at) {
  const out = [];
  for (const h of at || [{ x: 0, y: 0, z: 0, d: 1 }])
    for (let i = 0; i < m.idx.length; i++) {
      const j = m.idx[i] * 3;
      out.push(h.d * m.pos[j] + h.x / 1000, m.pos[j + 1] + h.z / 1000, h.d * m.pos[j + 2] - h.y / 1000);
    }
  return out;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

// Which triangles are seen from any of many directions round and above the
// car: draw depth pictures and test points of each triangle against them.
function visible(T) {
  const n = T.length / 9;
  const P = (i, k) => [T[i * 9 + k * 3], T[i * 9 + k * 3 + 1], T[i * 9 + k * 3 + 2]];
  const seen = new Uint8Array(n);
  const W = 1400;
  const SC = W / 6;
  const depth = new Float32Array(W * W);
  for (const el of [4, 18, 35, 57, 80])
    for (let az = 0; az < 360; az += el > 70 ? 90 : 20) {
      const e = (el * Math.PI) / 180;
      const a = (az * Math.PI) / 180;
      const d = [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)];
      const u = unit(cross([0, 1, 0], d));
      const v = cross(d, u);
      const proj = (p) => [dot(p, u) * SC + W / 2, dot(p, v) * SC + W / 2, dot(p, d)];
      depth.fill(-1e9);
      const Q = [];
      for (let i = 0; i < n; i++) {
        const q = [proj(P(i, 0)), proj(P(i, 1)), proj(P(i, 2))];
        Q.push(q);
        const [A, B, C] = q;
        const area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
        if (Math.abs(area) < 1e-9) continue;
        const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0])));
        const x1 = Math.min(W - 1, Math.ceil(Math.max(A[0], B[0], C[0])));
        const y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1])));
        const y1 = Math.min(W - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
        for (let y = y0; y <= y1; y++)
          for (let x = x0; x <= x1; x++) {
            const w1 = ((x - A[0]) * (C[1] - A[1]) - (y - A[1]) * (C[0] - A[0])) / area;
            const w2 = ((B[0] - A[0]) * (y - A[1]) - (B[1] - A[1]) * (x - A[0])) / area;
            if (w1 < 0 || w2 < 0 || w1 + w2 > 1) continue;
            const z = A[2] + w1 * (B[2] - A[2]) + w2 * (C[2] - A[2]);
            if (z > depth[y * W + x]) depth[y * W + x] = z;
          }
      }
      for (let i = 0; i < n; i++) {
        if (seen[i]) continue;
        const [A, B, C] = Q[i];
        const nrm = cross(sub(P(i, 1), P(i, 0)), sub(P(i, 2), P(i, 0)));
        if (dot(nrm, d) <= 0) continue;
        test: for (let g = 0; g <= 6; g++)
          for (let h = 0; g + h <= 6; h++) {
            const w1 = 0.02 + (g / 6) * 0.94;
            const w2 = 0.02 + (h / 6) * 0.94;
            const x = Math.round(A[0] + w1 * (B[0] - A[0]) + w2 * (C[0] - A[0]));
            const y = Math.round(A[1] + w1 * (B[1] - A[1]) + w2 * (C[1] - A[1]));
            const z = A[2] + w1 * (B[2] - A[2]) + w2 * (C[2] - A[2]);
            if (z >= (depth[y * W + x] ?? 0) - 0.012) {
              seen[i] = 1;
              break test;
            }
          }
      }
    }
  return seen;
}

// Smooth where faces meet within 32 degrees, sharp elsewhere; weighted by area.
function normals(T) {
  const n = T.length / 9;
  const at = new Map();
  const F = [];
  const key = (o) => `${Math.round(T[o] * 5000)},${Math.round(T[o + 1] * 5000)},${Math.round(T[o + 2] * 5000)}`;
  for (let i = 0; i < n; i++) {
    const a = T.slice(i * 9, i * 9 + 3);
    F.push(cross(sub(T.slice(i * 9 + 3, i * 9 + 6), a), sub(T.slice(i * 9 + 6, i * 9 + 9), a)));
    for (let k = 0; k < 3; k++) {
      const q = key(i * 9 + k * 3);
      if (!at.has(q)) at.set(q, []);
      at.get(q).push(i);
    }
  }
  const U = F.map(unit);
  const out = [];
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++) {
      const s = [0, 0, 0];
      for (const j of at.get(key(i * 9 + k * 3))) if (dot(U[i], U[j]) > Math.cos((32 * Math.PI) / 180)) for (let c = 0; c < 3; c++) s[c] += F[j][c];
      out.push(...unit(s));
    }
  return out;
}

const chunks = [];
const head = { models: {} };
const report = [];
for (const name of CARS) {
  const dir = path.join(ROOT, 'assets/cad', name);
  const { length, width, height, hubs } = JSON.parse(fs.readFileSync(path.join(dir, 'car.json')));
  const parts = {};
  for (const [file, p] of Object.entries(PARTS))
    if (fs.existsSync(path.join(dir, `${file}.stl.gz`))) parts[file] = { ...p, color: COLOR[name]?.[file] ?? p.color, at: p.hubs && hubs.map(([x, y, d]) => ({ x, y, z: 326, d })) };
  const car = { parts };
  (head.size ||= {})[name] = { L: length / 1000, W: width / 1000, H: height / 1000 };
  let T = [];
  const owner = [];
  let raw = 0;
  for (const [file, p] of Object.entries(car.parts)) {
    const m = loadStl(path.join(dir, `${file}.stl.gz`));
    const s = simplify(m, p.err);
    raw += (m.idx.length / 3) * (p.at ? p.at.length : 1);
    const list = place(s, p.at);
    for (let i = 0; i < list.length / 9; i++) owner.push(file);
    T = T.concat(list);
  }
  const seen = visible(T);
  const kinds = { paint: { t: [], n: [], c: [] }, glass: { t: [], n: [], c: [] }, det: { t: [], n: [], c: [] } };
  const count = {};
  for (const [file, p] of Object.entries(car.parts)) {
    // Normals from the whole part, before the hidden triangles go.
    const ids = owner.flatMap((o, i) => (o === file ? [i] : []));
    const t = ids.flatMap((i) => T.slice(i * 9, i * 9 + 9));
    const nr = normals(t);
    const K = kinds[p.kind];
    const col = [(p.color >> 16) & 255, (p.color >> 8) & 255, p.color & 255].map((v) => {
      const c = v / 255; // to linear, as the game's colours are
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    ids.forEach((i, k) => {
      if (!seen[i]) return;
      count[file] = (count[file] || 0) + 1;
      K.t.push(...t.slice(k * 9, k * 9 + 9));
      K.n.push(...nr.slice(k * 9, k * 9 + 9));
      for (let v = 0; v < 3; v++) K.c.push(...col);
    });
  }
  head.models[name] = Object.entries(kinds).map(([mat, K]) => {
    const at = new Map();
    const pos = [], nor = [], col = [], idx = [];
    for (let v = 0; v < K.t.length / 3; v++) {
      const p = K.t.slice(v * 3, v * 3 + 3);
      const q = K.n.slice(v * 3, v * 3 + 3).map((x) => Math.round(x * 127));
      const c = K.c.slice(v * 3, v * 3 + 3).map((x) => Math.round(x * 255));
      const k = [...p.map((x) => Math.round(x * 5000)), ...q, ...c].join();
      if (!at.has(k)) {
        at.set(k, pos.length / 3);
        pos.push(...p);
        nor.push(...q, 0);
        col.push(...c, 255);
      }
      idx.push(at.get(k));
    }
    chunks.push(Buffer.from(new Float32Array(pos).buffer), Buffer.from(new Int8Array(nor).buffer), Buffer.from(new Uint8Array(col).buffer));
    const ib = Buffer.from(new Uint16Array(idx).buffer);
    chunks.push(ib, Buffer.alloc((4 - (ib.length % 4)) % 4));
    return { mat, n: pos.length / 3, index: idx.length, uv: false, wide: false };
  });
  const left = Object.values(count).reduce((a, b) => a + b, 0);
  report.push(`${name}: ${raw} -> ${T.length / 9} simplified -> ${left} visible triangles`, JSON.stringify(count));
}
const hb = Buffer.from(JSON.stringify(head));
const len = Buffer.alloc(4);
len.writeUInt32LE(hb.length, 0);
const out = Buffer.concat([len, hb, Buffer.alloc((4 - ((4 + hb.length) % 4)) % 4), ...chunks]);
fs.writeFileSync(path.join(ROOT, 'models/cad.bin'), out);
console.log(report.join('\n'), `\ncad.bin ${out.length} bytes`);
