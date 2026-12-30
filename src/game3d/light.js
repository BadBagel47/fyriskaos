// The baked light of the whole map (F-071), made by tools/bake_light.cjs:
// the houses' shadows by day and in the evening, how much of the sky each
// place sees, and the light from lamps and lit windows. Every surface reads it
// from two pictures of the map seen from above, so only what moves needs a
// real shadow. Until the pictures arrive everything is lit as in the open.

import * as THREE from '../../vendor/three/three.module.js';

const HIGH = 45; // the numbers in models/light/light.json
const GLOW = 1.6;

const plain = (r, g, b, a) => {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1);
  t.needsUpdate = true;
  return t;
};
const uniforms = {
  uFlat: { value: plain(255, 255, 255, 0) }, // sun by day, sun in the evening, sky, glow
  uHigh: { value: plain(0, 0, 0, 0) }, // how high the shadow reaches, by day and in the evening
  uMapSize: { value: new THREE.Vector2(1, 1) },
  uDusk: { value: 0 },
  uGlow: { value: new THREE.Color(0, 0, 0) },
};

export function setLight(dusk) {
  uniforms.uDusk.value = dusk;
  uniforms.uGlow.value.setRGB(1, 0.56, 0.24).multiplyScalar(0.1 + 6.4 * dusk);
}

// Loads grey pictures and packs up to four into the channels of one texture,
// row 0 = the north edge of the map. null when any is missing.
export async function packed(renderer, loadTexture, urls) {
  const got = await Promise.all(urls.map((u) => loadTexture(u)));
  if (got.some((t) => !t)) return null;
  for (const t of got) {
    t.colorSpace = THREE.NoColorSpace;
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  }
  const { width, height } = got[0].image;
  const target = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false });
  const mat = new THREE.ShaderMaterial({
    uniforms: Object.fromEntries(got.map((t, i) => [`t${i}`, { value: t }])),
    vertexShader: 'varying vec2 vAt;\nvoid main() { vAt = vec2(uv.x, 1.0 - uv.y); gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `${got.map((_, i) => `uniform sampler2D t${i};`).join('\n')}\nvarying vec2 vAt;\nvoid main() { gl_FragColor = vec4(${[0, 1, 2, 3].map((i) => (got[i] ? `texture2D(t${i}, vAt).r` : '0.0')).join(', ')}); }`,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const was = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.render(quad, new THREE.Camera());
  renderer.setRenderTarget(was);
  mat.dispose();
  quad.geometry.dispose();
  for (const t of got) t.dispose();
  return target.texture;
}

export async function loadLight(renderer, map, loadTexture, urlOf) {
  uniforms.uMapSize.value.set(map.width, map.height);
  const urls = (list) => list.map((n) => urlOf(`light/${n}.webp`));
  const [flat, high] = await Promise.all([packed(renderer, loadTexture, urls(['sun-day', 'sun-eve', 'sky', 'glow'])), packed(renderer, loadTexture, urls(['high-day', 'high-eve']))]);
  if (!flat || !high) return false;
  uniforms.uFlat.value = flat;
  uniforms.uHigh.value = high;
  return true;
}

// Three's own light loop, with the baked sun: the darker of the baked shadow
// and the real one counts, and in baked shade the real one is not looked up.
const LOOP = (() => {
  const a = THREE.ShaderChunk.lights_fragment_begin;
  const b = a
    .replace(/directLight\.color \*= \( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap(.*?) : 1\.0;/, 'sunHere = min( sunHere, ( sunHere > 0.01 && directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap$1 : 1.0 );')
    .replace(/(getDirectionalLightInfo\([^;]*;)([\s\S]*?)(RE_Direct\()/, '$1\n\t\tsunHere = UNROLLED_LOOP_INDEX == 0 ? bakedSun : 1.0;$2directLight.color *= sunHere;\n\t\t$3');
  if (!b.includes('min( sunHere') || !b.includes('*= sunHere')) throw new Error('three.js has a new light loop: see light.js');
  return b;
})();

// Lets a material read the baked light. ground: flat ground, which needs only
// one picture; everything else looks just outside itself, at its own height.
export function bakedLight(sh, ground = false) {
  Object.assign(sh.uniforms, uniforms);
  sh.vertexShader = 'varying vec3 vLitAt;\n' + sh.vertexShader.replace(
    '#include <worldpos_vertex>',
    `#include <worldpos_vertex>
    {
      vec4 litP = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        litP = instanceMatrix * litP;
      #endif
      vLitAt = (modelMatrix * litP).xyz;
    }`,
  );
  sh.fragmentShader = 'varying vec3 vLitAt;\nuniform sampler2D uFlat;\nuniform sampler2D uHigh;\nuniform vec2 uMapSize;\nuniform float uDusk;\nuniform vec3 uGlow;\n' + sh.fragmentShader
    .replace(
      '#include <lights_fragment_begin>',
      (ground
        ? `vec4 baked = texture2D(uFlat, vLitAt.xz / uMapSize);
      float bakedSun = mix(baked.r, baked.g, uDusk);
      float bakedSky = 0.3 + 0.7 * baked.b;
      float bakedGlow = baked.a * baked.a;`
        : `vec2 litOut = inverseTransformDirection(normal, viewMatrix).xz;
      vec2 litUv = (vLitAt.xz + litOut * 1.1) / uMapSize;
      vec4 baked = texture2D(uFlat, litUv);
      vec2 shadeTop = texture2D(uHigh, litUv).rg;
      shadeTop *= shadeTop * ${HIGH.toFixed(1)};
      float bakedSun = smoothstep(-1.2, 0.0, vLitAt.y - mix(shadeTop.x, shadeTop.y, uDusk));
      float bakedSky = mix(0.3 + 0.7 * baked.b, 1.0, smoothstep(0.0, 16.0, vLitAt.y));
      float bakedGlow = baked.a * baked.a * (1.0 - smoothstep(3.5, 9.0, vLitAt.y));`) + '\nfloat sunHere = 1.0;\n' + LOOP,
    )
    .replace(
      '#include <lights_fragment_end>',
      `irradiance *= bakedSky;
      irradiance += uGlow * (bakedGlow * ${GLOW.toFixed(1)});
      #if defined( RE_IndirectSpecular )
        iblIrradiance *= bakedSky;
        radiance *= 0.4 + 0.6 * bakedSky;
      #endif
      #include <lights_fragment_end>`,
    );
}

// The same for a finished material (glass, water, car paint).
export function withBaked(material, ground = false) {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (sh, r) => {
    before(sh, r);
    bakedLight(sh, ground);
  };
  material.customProgramCacheKey = () => `baked${ground}${key()}`;
  return material;
}
