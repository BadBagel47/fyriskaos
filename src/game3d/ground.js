// The living ground (F-072, D-077). One surface for all that is not a street:
// a picture of the whole map says where it is grass, gravel, cobbles or slabs,
// with smooth edges, and where the ground is dirty and wet. Manholes, drains,
// patches, leaves and oil lie on top as loose pictures. All of it is drawn by
// tools/bake_ground.py.

import * as THREE from '../../vendor/three/three.module.js';
import { m4 } from '../stiltest/geo.js';
import { matte, skyLight } from './effects.js';
import { packed } from './light.js';
import { DETAILS } from './ground-cells.js';

const pixel = (r, g, b, a) => {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1);
  t.needsUpdate = true;
  return t;
};
const uniforms = {
  uLand: { value: pixel(0, 0, 0, 0) }, // grass, gravel, cobbles
  uSoil: { value: pixel(0, 0, 0, 0) }, // dirt, wet
  uGravel: { value: pixel(150, 132, 104, 255) },
  uCobble: { value: pixel(130, 124, 114, 255) },
  uSky: skyLight,
};
const details = { value: pixel(0, 0, 0, 0) };

// Until the pictures arrive: the map's own squares of grass and paths.
export function firstGround(map) {
  if (!map.cells) return;
  const { cells, G, width, height } = map;
  const d = new Uint8Array(width * height * 4);
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === G.grass) d[i * 4] = 255;
    else if (cells[i] === G.path) d[i * 4 + 1] = 255;
  }
  const t = new THREE.DataTexture(d, width, height);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  uniforms.uLand.value = t;
}

export async function loadGround(renderer, loadTexture, urlOf) {
  const url = (n) => urlOf(`ground/${n}.webp`);
  const [land, soil, gravel, cobble, loose] = await Promise.all([packed(renderer, loadTexture, ['grass', 'gravel', 'cobble'].map(url)), packed(renderer, loadTexture, ['dirt', 'wet'].map(url)), loadTexture(url('gravels')), loadTexture(url('cobbles')), loadTexture(url('details'))]);
  if (land) {
    uniforms.uLand.value.dispose();
    uniforms.uLand.value = land;
  }
  if (soil) uniforms.uSoil.value = soil;
  if (gravel) uniforms.uGravel.value = gravel;
  if (cobble) uniforms.uCobble.value = cobble;
  if (loose) {
    loose.wrapS = loose.wrapT = THREE.ClampToEdgeWrapping;
    details.value = loose;
  }
}

// The pictures are read at a level of detail worked out once per pixel, in one
// plain read each: the camera's angle never changes, so nothing finer is needed.
const TILE = (tex, metres) => `textureLod(${tex}, at / ${metres.toFixed(1)}, fine + ${Math.log2(512 / metres).toFixed(3)}).rgb`;

// The soil map: dirt, and how low the ground is, which also serves as the slow
// change from place to place that breaks up repetition. Dirt darkens; where it
// is wet the ground is darker still and shows the sky (see below).
const START = `
  vec2 soil = textureLod(uSoil, vLitAt.xz / uMapSize, 0.0).rg;
  float shade = 0.8 + 0.42 * soil.g;`;
const SOIL = `
  soilWet = smoothstep(0.58, 0.66, soil.g) * (1.0 - soft);
  ground *= 1.0 - (1.0 - soft * 0.7) * soil.r * 0.42;
  ground *= 1.0 - 0.6 * soilWet;`;

const STREET = `
  ${START}
  float soft = 0.0;
  vec3 ground = ${TILE('uAsphalt', 6)} * shade;
  ${SOIL}`;

const LAND = `
  ${START}
  vec3 land = side ? vec3(0.0) : textureLod(uLand, vLitAt.xz / uMapSize, 0.0).rgb;
  vec3 ground = vec3(0.0);
  float soft = 0.0; // how much of it is grass
  if (land.r < 0.8) {
    if (max(land.g, land.b) < 0.58) ground = ${TILE('uSlabs', 4)};
    if (land.b > 0.42) ground = mix(ground, ${TILE('uCobble', 2.6)} * 0.92, smoothstep(0.42, 0.58, land.b));
    if (land.g > 0.42) ground = mix(ground, ${TILE('uGravel', 3)}, smoothstep(0.42, 0.58, land.g));
    ground *= shade;
  }
  if (land.r > 0.2) {
    vec3 grass = ${TILE('uGrass', 4)};
    soft = smoothstep(0.44, 0.56, land.r + (dot(grass, vec3(0.333)) - 0.16) * 1.1);
    // A dark rim of soil where the grass begins.
    ground *= 1.0 - 0.45 * smoothstep(0.25, 0.5, land.r);
    ground = mix(ground, grass * (0.7 + 0.7 * soil.g), soft);
  }
  ${SOIL}`;

// kind: 'street' (asphalt) or 'land' (all the rest). tex: the pictures.
export function groundMaterial(kind, tex) {
  const m = matte({ vertexColors: true }, true);
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    before(sh, r);
    Object.assign(sh.uniforms, uniforms, { uSlabs: { value: tex.slabs }, uGrass: { value: tex.grass }, uAsphalt: { value: tex.asphalt } });
    sh.vertexShader = 'varying vec3 vFace;\n' + sh.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvFace = objectNormal;');
    sh.fragmentShader = `varying vec3 vFace;\nuniform sampler2D ${kind === 'street' ? 'uAsphalt' : 'uLand, uSlabs, uGrass, uGravel, uCobble'};\nuniform sampler2D uSoil;\n` + sh.fragmentShader
      .replace(
        '#include <map_fragment>',
        `vec3 face = abs(vFace);
        bool side = face.y < max(face.x, face.z); // the quay walls
        vec2 at = side ? (face.x > face.z ? vLitAt.zy : vLitAt.xy) : vLitAt.xz;
        float fine = 0.5 * log2(min(dot(dFdx(at), dFdx(at)), dot(dFdy(at), dFdy(at))));
        float soilWet = 0.0;
        ${kind === 'street' ? STREET : LAND}
        diffuseColor.rgb *= ground;`,
      )
      .replace('#include <opaque_fragment>', 'outgoingLight += soilWet * (uSky[5] * 0.12 + uGlow * bakedGlow * 0.05);\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => `ground-${kind}`;
  return m;
}

// The loose details of one piece of the city.
const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
export class Details {
  constructor() {
    this.m = [];
    this.c = [];
    this.cell = [];
  }
  add(kind, n, x, z, rot, w, d, tint = 0xffffff) {
    this.m.push(m4(x, 0.152, z, rot, w, 1, d));
    this.c.push(tint);
    this.cell.push(...DETAILS[kind][n % DETAILS[kind].length]);
  }
  mesh(material) {
    if (!this.m.length) return null;
    const g = flat.clone();
    g.setAttribute('cell', new THREE.InstancedBufferAttribute(new Float32Array(this.cell), 4));
    const im = new THREE.InstancedMesh(g, material, this.m.length);
    const col = new THREE.Color();
    this.m.forEach((mm, i) => {
      im.setMatrixAt(i, mm);
      im.setColorAt(i, col.set(this.c[i]));
    });
    im.computeBoundingSphere();
    im.renderOrder = 1;
    return im;
  }
}

export function detailMaterial() {
  const m = matte({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, true);
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    before(sh, r);
    sh.uniforms.uDetails = details;
    sh.vertexShader = 'attribute vec4 cell;\nvarying vec2 vCell;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCell = cell.xy + uv * cell.zw;');
    sh.fragmentShader = 'uniform sampler2D uDetails;\nvarying vec2 vCell;\n' + sh.fragmentShader.replace('#include <map_fragment>', 'diffuseColor *= texture2D(uDetails, vCell);\nif (diffuseColor.a < 0.02) discard;');
  };
  m.customProgramCacheKey = () => 'details';
  return m;
}
