// Street furniture (D-073): turned and bent shapes with soft light on them,
// instead of plain boxes. Each is built once and stamped out by the city.

import * as THREE from '../../vendor/three/three.module.js';
import { m4 } from '../stiltest/geo.js';
import * as P3 from '../stiltest/props3.js';

const IRON = 0x33433c;
const STEEL = 0xa9adb3;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const turned = (profile, seg) => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg);
const bent = (pts, r, seg = 10, round = 5) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => V(...p))), seg, r, round);
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const tipX = (a) => new THREE.Matrix4().makeRotationX(a);

// Cast iron lamp with a hanging lantern; the glass is drawn separately.
export function lamp(B) {
  B.add(turned([[0.3, 0], [0.3, 0.09], [0.23, 0.15], [0.21, 0.42], [0.26, 0.47], [0.24, 0.54], [0.13, 0.72], [0.105, 1.55], [0.15, 1.61], [0.15, 1.7], [0.095, 1.78], [0.07, 4.5], [0.12, 4.56], [0.12, 4.63], [0.055, 4.72], [0.045, 5.3], [0.075, 5.36], [0, 5.47]], 9), IRON);
  B.add(bent([[0, 4.68, 0], [0, 5.12, 0.18], [0, 5.42, 0.62], [0, 5.4, 1.0], [0, 5.2, 1.12]], 0.035), IRON);
  B.add(new THREE.TorusGeometry(0.17, 0.02, 4, 12), IRON, m4(0, 5.02, 0.36, Math.PI / 2));
  const z = 1.12;
  B.add(turned([[0.31, 4.84], [0.31, 4.89], [0.2, 5.0], [0.13, 5.03], [0.11, 5.12], [0, 5.2]], 6), IRON, m4(0, 0, z));
  B.add(new THREE.SphereGeometry(0.05, 6, 4), 0xd4aa48, m4(0, 5.22, z));
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    B.add(bent([[Math.sin(a) * 0.31, 4.86, z + Math.cos(a) * 0.31], [Math.sin(a) * 0.22, 4.2, z + Math.cos(a) * 0.22]], 0.016, 1, 4), IRON);
  }
  B.add(turned([[0, 4.06], [0.06, 4.1], [0.13, 4.13], [0.24, 4.2], [0.24, 4.23]], 6), IRON, m4(0, 0, z));
}

// Park bench: curved iron sides, a rounded seat and back of slats.
export function bench(B) {
  const wood = [0x9a6840, 0xa5734a, 0x8d5e3a];
  for (const x of [-0.72, 0.72]) {
    B.add(bent([[x, 0, 0.27], [x, 0.22, 0.2], [x, 0.41, 0.22], [x, 0.42, 0], [x, 0.44, -0.2], [x, 0.7, -0.29], [x, 0.92, -0.36]], 0.024, 14, 4), IRON);
    B.add(bent([[x, 0, -0.36], [x, 0.2, -0.24], [x, 0.42, -0.18]], 0.024, 5, 4), IRON);
    B.add(bent([[x, 0.4, 0.22], [x, 0.63, 0.25], [x, 0.66, 0.1], [x, 0.64, -0.27]], 0.02, 8, 4), IRON);
  }
  [[0.445, 0.235, 0.3], [0.462, 0.13, 0.05], [0.462, 0.02, 0], [0.466, -0.09, -0.05], [0.49, -0.19, -0.3]].forEach(([y, z, t], i) => B.add(box(1.7, 0.032, 0.092), wood[i % 3], m4(0, y, z).multiply(tipX(t))));
  [[0.6, -0.235, 1.28], [0.71, -0.268, 1.25], [0.82, -0.303, 1.22], [0.925, -0.34, 1.2]].forEach(([y, z, t], i) => B.add(box(1.7, 0.03, 0.09), wood[(i + 1) % 3], m4(0, y, z).multiply(tipX(t))));
}

// Litter bin: ribbed body, a dark opening and a domed lid.
export function bin(B) {
  B.add(turned([[0.2, 0.1], [0.24, 0.12], [0.26, 0.86], [0.2, 0.86], [0.2, 0.7]], 12), 0x2f6248);
  for (let k = 0; k < 12; k++) {
    const a = ((k + 0.5) / 12) * Math.PI * 2;
    B.add(box(0.03, 0.62, 0.02), 0x3c7a5b, m4(Math.sin(a) * 0.25, 0.48, Math.cos(a) * 0.25, a));
  }
  for (const s of [-1, 1]) B.add(box(0.03, 0.26, 0.1), 0x24302b, m4(s * 0.235, 0.94, 0));
  B.add(turned([[0.29, 1.03], [0.29, 1.07], [0.2, 1.15], [0, 1.19]], 12), 0x2a5440);
  B.add(turned([[0, 0.72], [0.2, 0.72]], 12), 0x15181a);
  B.add(turned([[0.27, 0.82], [0.285, 0.85], [0.27, 0.88]], 12), 0xb9bdc2);
  B.add(turned([[0.17, 0], [0.17, 0.12]], 8), 0x24302b);
}

export function rack(B, n, spacing = 0.8) {
  for (let i = 0; i < n; i++) B.add(bent([[i * spacing, 0, -0.4], [i * spacing, 0.62, -0.39], [i * spacing, 0.8, -0.2], [i * spacing, 0.8, 0.2], [i * spacing, 0.62, 0.39], [i * spacing, 0, 0.4]], 0.026, 14, 5), STEEL);
  for (const z of [-0.4, 0.4]) B.add(box((n - 1) * spacing + 0.3, 0.03, 0.07), 0x7d8288, m4(((n - 1) * spacing) / 2, 0.015, z));
}

// A parked bike: the city bike with a wire basket.
export function bike(B, place, color) {
  P3.addBike(B, place, color, { basket: false });
  const at = place.clone().multiply(m4(0.64, 0.8, 0));
  for (const y of [0.0, 0.1, 0.2]) {
    const w = 0.24 + y * 0.35;
    for (const s of [-1, 1]) {
      B.add(box(w + 0.02, 0.014, 0.014), 0x3a3d42, at.clone().multiply(m4(0, y, (s * (w + 0.05)) / 2)));
      B.add(box(0.014, 0.014, w + 0.05), 0x3a3d42, at.clone().multiply(m4((s * w) / 2, y, 0)));
    }
  }
  B.add(box(0.24, 0.012, 0.28), 0x55595f, at);
  for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1], [0, 1], [0, -1]]) B.add(box(0.012, 0.2, 0.012), 0x3a3d42, at.clone().multiply(m4(x * 0.135, 0.1, z * 0.155)));
}
