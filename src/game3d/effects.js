// Light effects on top of the city (F-059 to F-062), after a quick Three.js
// demo of a quay at dusk that looked far better than its geometry thanks to
// light and effects:
//   - glow (bloom): only strong light sources (lamps, car lights, lit windows,
//     blue lights) are above the threshold in linear HDR and glow;
//   - an environment map made from a sky with a low sun, so car paint, glass
//     and water reflect the evening sky;
//   - Fyrisån as a mirror (High only, and only while the river is on screen).

import { bakedLight } from './light.js';
import * as THREE from '../../vendor/three/three.module.js';
import { FullScreenQuad } from '../../vendor/three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from '../../vendor/three/addons/postprocessing/UnrealBloomPass.js';
import { OutputShader } from '../../vendor/three/addons/shaders/OutputShader.js';
import { Sky } from '../../vendor/three/addons/objects/Sky.js';
import { Water } from '../../vendor/three/addons/objects/Water.js';

// The threshold is in linear HDR. The game's sun is strong: sunlit walls
// reach 1–2, so the threshold is 2.6 and the light sources are set in the
// same proportion to it as in the demo (lamps about 8×, windows about 2×).
export const BLOOM = { strength: 0.5, radius: 0.45, threshold: 2.6 };

// ---------- glow ----------

// The bloom pass normally adds its light back onto the scene's own buffer.
// On a phone that means the whole antialiased picture is written out and read
// back once more, so here it only makes its picture; the last step adds it
// (B-069).
class Glow extends UnrealBloomPass {
  make(renderer, picture) {
    const quad = this._fsQuad;
    const draw = (material, target) => {
      quad.material = material;
      renderer.setRenderTarget(target);
      quad.render(renderer);
    };
    this.highPassUniforms.tDiffuse.value = picture;
    this.highPassUniforms.luminosityThreshold.value = this.threshold;
    draw(this.materialHighPassFilter, this.renderTargetBright);
    let from = this.renderTargetBright;
    for (let i = 0; i < this.nMips; i++) {
      const m = this.separableBlurMaterials[i];
      m.uniforms.colorTexture.value = from.texture;
      m.uniforms.direction.value = UnrealBloomPass.BlurDirectionX;
      draw(m, this.renderTargetsHorizontal[i]);
      m.uniforms.colorTexture.value = this.renderTargetsHorizontal[i].texture;
      m.uniforms.direction.value = UnrealBloomPass.BlurDirectionY;
      draw(m, this.renderTargetsVertical[i]);
      from = this.renderTargetsVertical[i];
    }
    const c = this.compositeMaterial.uniforms;
    c.bloomStrength.value = this.strength;
    c.bloomRadius.value = this.radius;
    c.bloomTintColors.value = this.bloomTintColors;
    draw(this.compositeMaterial, this.renderTargetsHorizontal[0]);
    return this.renderTargetsHorizontal[0].texture;
  }
}

// The picture in three steps: the scene into an antialiased buffer in linear
// light, the glow from its brightest parts, and both together on the screen
// with tone mapping. Every level goes the same way (Low without glow), so a
// change of level needs no new shaders. The buffer has 32 bits per pixel
// (R11G11B10), half of the usual half-float one.
export function createPost(renderer, scene, camera) {
  const target = new THREE.WebGLRenderTarget(1, 1, { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type, samples: 4, resolveDepthBuffer: false });
  const bloom = new Glow(new THREE.Vector2(256, 256), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
  const black = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  black.needsUpdate = true;
  const last = new THREE.RawShaderMaterial({
    name: 'LastStep',
    uniforms: { ...THREE.UniformsUtils.clone(OutputShader.uniforms), tGlow: { value: black } },
    vertexShader: OutputShader.vertexShader,
    fragmentShader: OutputShader.fragmentShader
      .replace('uniform sampler2D tDiffuse;', 'uniform sampler2D tDiffuse;\nuniform sampler2D tGlow;')
      .replace('gl_FragColor = texture2D( tDiffuse, vUv );', 'gl_FragColor = vec4(texture2D( tDiffuse, vUv ).rgb + texture2D( tGlow, vUv ).rgb, 1.0);'),
    defines: { SRGB_TRANSFER: '', ACES_FILMIC_TONE_MAPPING: '' },
    depthTest: false,
    depthWrite: false,
  });
  const quad = new FullScreenQuad(last);
  let glow = 1;
  return {
    target,
    bloom,
    // s: the glow's resolution as a part of the picture's (0: no glow).
    set(s) {
      glow = s;
    },
    get glow() {
      return glow;
    },
    setSize(w, h) {
      target.setSize(w, h);
      if (glow) bloom.setSize(Math.max(1, Math.round(w * glow)), Math.max(1, Math.round(h * glow)));
    },
    render(cam = camera) {
      renderer.setRenderTarget(target);
      renderer.render(scene, cam);
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      last.uniforms.tDiffuse.value = target.texture;
      last.uniforms.tGlow.value = glow ? bloom.make(renderer, target.texture) : black;
      last.uniforms.toneMappingExposure.value = renderer.toneMappingExposure;
      renderer.setRenderTarget(null);
      quad.render(renderer);
      renderer.autoClear = auto;
    },
  };
}

// ---------- sky as the environment ----------

// The sky with a low sun over dim ground, made into environment maps in STEPS
// steps from day (0) to evening (1). Making one takes a moment, so all are made
// ahead, one at a time, while the start card shows (B-069); then a step is only
// a change of texture. elevOf(dusk): the sun's height in degrees; az: its
// compass direction (0 = north, 90 = east).
export const SKY_STEPS = 5;
// Average light of each map (linear, over all directions), measured once with
// measure() below; the sky model is far brighter with a high sun, so the
// game scales each map to a fixed level.
export const SKY_LEVEL = [1.752, 1.602, 1.351, 1.359, 0.5853];

// ---------- the sky's light on matt surfaces ----------

// Asphalt, walls, roofs and leaves mirror nothing, but the sky map still cost a
// quarter of every pixel on them. They use a simple matt material instead, with
// the same light from the sky read from this table (B-069): for each sky step,
// the light on a surface facing +x -x +y -y +z -z, from measure() below.
const SKY_LIGHT = [
  [[0.155, 0.301, 0.536], [4.304, 6.295, 6.943], [1.712, 2.642, 3.457], [0.042, 0.033, 0.025], [0.838, 1.357, 1.776], [0.453, 0.651, 0.941]],
  [[0.144, 0.271, 0.457], [6.17, 7.488, 6.435], [1.922, 2.63, 2.913], [0.037, 0.029, 0.022], [1.107, 1.496, 1.592], [0.414, 0.58, 0.792]],
  [[0.119, 0.217, 0.344], [7.514, 7.127, 4.645], [1.788, 2.09, 1.992], [0.032, 0.025, 0.019], [1.276, 1.367, 1.168], [0.334, 0.45, 0.579]],
  [[0.084, 0.146, 0.214], [6.754, 4.697, 2.363], [1.207, 1.194, 1.06], [0.026, 0.021, 0.016], [1.116, 0.907, 0.649], [0.22, 0.284, 0.345]],
  [[0.046, 0.072, 0.094], [3.376, 1.641, 0.71], [0.468, 0.42, 0.398], [0.021, 0.017, 0.013], [0.562, 0.348, 0.235], [0.104, 0.126, 0.143]],
];
export const skyLight = { value: SKY_LIGHT[0].map((c) => new THREE.Vector3(...c)) };
// dusk: 0 day to 1 evening; amount: the sky's strength at that time, for a map
// of average light 1.
export function setSkyLight(dusk, amount) {
  const f = dusk * (SKY_STEPS - 1);
  const i = Math.min(SKY_STEPS - 2, Math.floor(f));
  const k = f - i;
  skyLight.value.forEach((v, j) => {
    const at = (n, q) => (SKY_LIGHT[n][j][q] / SKY_LEVEL[n]) * amount;
    v.set(...[0, 1, 2].map((q) => at(i, q) * (1 - k) + at(i + 1, q) * k));
  });
}
// A matt material lit by the sun, the sky table, the hemisphere light and the
// baked light (F-071). ground: flat ground.
export function matte(params = {}, ground = false) {
  const m = new THREE.MeshLambertMaterial(params);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSky = skyLight;
    sh.fragmentShader = 'uniform vec3 uSky[6];\n' + sh.fragmentShader.replace(
      '#include <lights_fragment_maps>',
      `#include <lights_fragment_maps>
      {
        vec3 wn = inverseTransformDirection(normal, viewMatrix);
        vec3 w2 = wn * wn;
        irradiance += ${Math.PI.toFixed(4)} * (w2.x * (wn.x > 0.0 ? uSky[0] : uSky[1]) + w2.y * (wn.y > 0.0 ? uSky[2] : uSky[3]) + w2.z * (wn.z > 0.0 ? uSky[4] : uSky[5]));
      }`,
    );
    bakedLight(sh, ground);
  };
  m.customProgramCacheKey = () => `matte${ground}`;
  return m;
}

export function createSkyEnv(renderer, elevOf, az) {
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const sky = new Sky();
  sky.scale.setScalar(50);
  envScene.add(sky);
  const u = sky.material.uniforms;
  u.mieCoefficient.value = 0.006;
  u.mieDirectionalG.value = 0.86;
  // The ground under the horizon: dim, warm (streets and roofs).
  const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3a332c }));
  ground.position.y = -1.5;
  envScene.add(ground);
  const setSky = (i) => {
    const dusk = i / (SKY_STEPS - 1);
    // Three's spherical coordinates: theta from +z towards +x; north is -z.
    u.sunPosition.value.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elevOf(dusk)), Math.PI - THREE.MathUtils.degToRad(az));
    // Later in the evening the sky is darker and redder.
    u.rayleigh.value = 1.6 + 1.4 * dusk;
    u.turbidity.value = 6 + 4 * dusk;
    ground.material.color.setHex(0x3a332c).multiplyScalar(1 - 0.5 * dusk);
  };
  const maps = [];
  const map = (i) => {
    if (!maps[i]) {
      setSky(i);
      maps[i] = pm.fromScene(envScene, 0.02, 0.1, 200, { size: 128 }).texture;
    }
    return maps[i];
  };
  return {
    // The map for a time of day and its average light.
    at(dusk) {
      const i = Math.round(dusk * (SKY_STEPS - 1));
      return { texture: map(i), level: SKY_LEVEL[i] };
    },
    // Makes one map that is missing; false when all are there.
    prepare() {
      for (let i = 0; i < SKY_STEPS; i++)
        if (!maps[i]) {
          map(i);
          return true;
        }
      pm.dispose();
      return false;
    },
    // For the tables above: the average light of step i, and the light that
    // falls on a matt surface facing +x -x +y -y +z -z (cosine-weighted mean).
    measure(i) {
      setSky(i);
      const N = 24;
      const rt = new THREE.WebGLRenderTarget(N, N, { type: THREE.FloatType });
      const px = new Float32Array(N * N * 4);
      const cam = new THREE.PerspectiveCamera(90, 1, 0.1, 200);
      const axes = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
      const sum = axes.map(() => [0, 0, 0, 0]);
      let mean = 0;
      let weight = 0;
      const d = new THREE.Vector3();
      for (const a of axes) {
        cam.up.set(0, a[1] ? 0 : 1, a[1] ? 1 : 0);
        cam.lookAt(...a);
        cam.updateMatrixWorld();
        renderer.setRenderTarget(rt);
        renderer.render(envScene, cam);
        renderer.readRenderTargetPixels(rt, 0, 0, N, N, px);
        for (let y = 0; y < N; y++)
          for (let x = 0; x < N; x++) {
            const u0 = ((x + 0.5) / N) * 2 - 1;
            const v0 = ((y + 0.5) / N) * 2 - 1;
            const w = (1 + u0 * u0 + v0 * v0) ** -1.5; // solid angle
            d.set(u0, v0, -1).normalize().transformDirection(cam.matrixWorld);
            const k = (y * N + x) * 4;
            mean += w * (0.2126 * px[k] + 0.7152 * px[k + 1] + 0.0722 * px[k + 2]);
            weight += w;
            axes.forEach((b, j) => {
              const c = Math.max(0, d.x * b[0] + d.y * b[1] + d.z * b[2]) * w;
              for (let q = 0; q < 3; q++) sum[j][q] += c * px[k + q];
              sum[j][3] += c;
            });
          }
      }
      renderer.setRenderTarget(null);
      rt.dispose();
      return { mean: mean / weight, faces: sum.map((s) => s.slice(0, 3).map((v) => +(v / s[3]).toFixed(3))) };
    },
  };
}

// ---------- Fyrisån as a mirror ----------

// Normals for the water, made in code from a few sine waves (tiles seamlessly).
function waterNormals(size = 128) {
  const data = new Uint8Array(size * size * 4);
  const waves = [
    [1, 2, 0.6, 0.3],
    [3, -1, 0.35, 1.7],
    [-2, 5, 0.22, 4.1],
    [6, 3, 0.12, 2.2],
    [-7, -4, 0.08, 0.9],
  ];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let dx = 0;
      let dy = 0;
      for (const [kx, ky, a, ph] of waves) {
        const t = ((kx * x + ky * y) / size) * Math.PI * 2 + ph;
        const c = Math.cos(t) * a;
        dx += c * kx * 0.05;
        dy += c * ky * 0.05;
      }
      const l = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      data[i] = Math.round((-dx / l) * 127.5 + 127.5);
      data[i + 1] = Math.round((-dy / l) * 127.5 + 127.5);
      data[i + 2] = Math.round((1 / l) * 127.5 + 127.5);
      data[i + 3] = 255;
    }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// The mirror covers the river's extent only (the land hides the rest).
// `plain` is the simple water (it reflects only the environment map).
export function createRiver(map, plain, sunDir, skyTexture, skyAmount) {
  const W = map.cells ? map.G.water : -1;
  // Where the river is, in 16 m squares, to know when it is on screen.
  const S = 16;
  const gw = Math.ceil(map.width / S);
  const gh = Math.ceil(map.height / S);
  const has = new Uint8Array(gw * gh);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  if (map.cells)
    for (let y = 0; y < map.height; y += 2)
      for (let x = 0; x < map.width; x += 2)
        if (map.cells[y * map.width + x] === W) {
          has[Math.floor(y / S) * gw + Math.floor(x / S)] = 1;
          x0 = Math.min(x0, x);
          y0 = Math.min(y0, y);
          x1 = Math.max(x1, x);
          y1 = Math.max(y1, y);
        }
  let mirror = null;
  const make = () => {
    if (mirror || x1 < x0) return mirror;
    const w = x1 - x0 + 20;
    const h = y1 - y0 + 20;
    mirror = new Water(new THREE.PlaneGeometry(w, h), {
      textureWidth: 512,
      textureHeight: 512,
      waterNormals: waterNormals(),
      sunDirection: sunDir.clone(),
      sunColor: 0xffb070,
      waterColor: 0x2a5266,
      distortionScale: 0.9,
      fog: true,
    });
    mirror.rotation.x = -Math.PI / 2;
    mirror.position.set((x0 + x1) / 2, plain.position.y + 0.01, (y0 + y1) / 2);
    mirror.material.uniforms.size.value = 6;
    mirror.visible = false;
    // The mirror sees the sky (the main view never does; it keeps the haze colour).
    // The mirror is drawn again every other frame only (half the cost; the
    // waves hide the lag).
    const render = mirror.onBeforeRender;
    let odd = false;
    mirror.onBeforeRender = (renderer, scene, camera) => {
      odd = !odd;
      if (odd && !mirror.userData.always) return;
      // The fog stays: without it every material would need another shader
      // variant, compiled the first time the river shows.
      const bg = scene.background;
      const bgLevel = scene.backgroundIntensity;
      scene.background = skyTexture() || bg;
      scene.backgroundIntensity = skyAmount();
      render(renderer, scene, camera);
      scene.background = bg;
      scene.backgroundIntensity = bgLevel;
    };
    plain.parent.add(mirror);
    return mirror;
  };
  // Is any river square inside the ground rectangle (x0..x1, z0..z1)?
  const inView = (ax, az, bx, bz) => {
    const i0 = Math.max(0, Math.floor(ax / S)), i1 = Math.min(gw - 1, Math.floor(bx / S));
    const j0 = Math.max(0, Math.floor(az / S)), j1 = Math.min(gh - 1, Math.floor(bz / S));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (has[j * gw + i]) return true;
    return false;
  };
  return {
    get mirror() {
      return mirror;
    },
    // Make the mirror before the first frame, shown, so its shader is
    // compiled with the rest (no stall the first time the river shows).
    prepare() {
      const m = make();
      if (m) {
        m.visible = true;
        m.userData.always = true;
      }
      return () => {
        if (m) {
          m.visible = false;
          m.userData.always = false;
        }
      };
    },
    // real: the quality allows the mirror; the rest: the ground on screen.
    update(dt, real, ax, az, bx, bz, sun) {
      const show = real && inView(ax, az, bx, bz);
      if (show) make();
      // The simple water would cover the mirror; the land covers the rest.
      plain.visible = !show;
      if (mirror) {
        mirror.visible = show;
        if (show) {
          const u = mirror.material.uniforms;
          u.time.value += dt * 0.35;
          u.sunDirection.value.copy(sun.dir);
          u.sunColor.value.copy(sun.color);
        }
      }
      return show;
    },
  };
}
