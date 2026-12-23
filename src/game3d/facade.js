// Windows, shop windows, doors and shop signs as flat pictures with painted
// depth (D-073): two triangles each, thousands on screen. The atlas is drawn
// by tools/draw_facade.py. The mask says what is painted wood (it takes the
// instance's colour); the rest is glass, which mirrors the sky and is lit
// from inside in the evening.

import * as THREE from '../../vendor/three/three.module.js';
import { m4 } from '../stiltest/geo.js';
import { CELLS } from './facade-cells.js';

const quad = new THREE.PlaneGeometry(1, 1);

// The pictures of one piece of the city.
export class Panes {
  constructor() {
    this.m = [];
    this.c = [];
    this.cell = [];
    this.lit = [];
  }
  // kind and n: which picture; tint: the wood's colour; lit: light inside (0-1).
  add(x, y, z, rotY, w, h, kind, n, tint, lit = 0) {
    this.m.push(m4(x, y, z, rotY, w, h, 1));
    this.c.push(tint);
    this.cell.push(...CELLS[kind][n % CELLS[kind].length]);
    this.lit.push(lit);
  }
  mesh(material) {
    if (!this.m.length) return null;
    const g = quad.clone();
    g.setAttribute('cell', new THREE.InstancedBufferAttribute(new Float32Array(this.cell), 4));
    g.setAttribute('lit', new THREE.InstancedBufferAttribute(new Float32Array(this.lit), 1));
    const im = new THREE.InstancedMesh(g, material, this.m.length);
    const col = new THREE.Color();
    this.m.forEach((mm, i) => {
      im.setMatrixAt(i, mm);
      im.setColorAt(i, col.set(this.c[i]));
    });
    im.computeBoundingSphere();
    return im;
  }
}

// One grey pixel until the pictures arrive.
const blank = (v) => {
  const t = new THREE.DataTexture(new Uint8Array([v, v, v, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
};
const atlas = { value: blank(110) };
const mask = { value: blank(0) };
export async function loadFacade(loadTexture, urlOf) {
  const [a, m] = await Promise.all(['facade.webp', 'facade-mask.webp'].map((n) => loadTexture(urlOf(`tex/${n}`))));
  if (!a || !m) return;
  m.colorSpace = THREE.NoColorSpace;
  atlas.value = a;
  mask.value = m;
}

// level: { value } how strong the light inside is just now.
export function paneMaterial(level) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.12, metalness: 0, envMapIntensity: 0.9 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uAtlas: atlas, uMask: mask, uLit: level });
    sh.vertexShader = 'attribute vec4 cell;\nattribute float lit;\nvarying vec2 vCell;\nvarying float vLit;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCell = cell.xy + uv * cell.zw;\nvLit = lit;');
    sh.fragmentShader = 'uniform sampler2D uAtlas;\nuniform sampler2D uMask;\nuniform float uLit;\nvarying vec2 vCell;\nvarying float vLit;\n' + sh.fragmentShader
      .replace(
        '#include <color_fragment>',
        `vec3 pane = texture2D(uAtlas, vCell).rgb;
        float wood = texture2D(uMask, vCell).r;
        #ifdef USE_COLOR
          diffuseColor.rgb = pane * mix(vec3(1.0), vColor.rgb, wood);
        #else
          diffuseColor.rgb = pane;
        #endif`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.12, 0.8, wood);')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += (1.0 - wood) * vLit * uLit * (pane * vec3(0.8, 0.46, 0.2) + vec3(0.09, 0.042, 0.012));`,
      );
  };
  m.customProgramCacheKey = () => 'pane';
  return m;
}
