// Keep the player in sight (F-042, D-070). The camera looks north at a fixed
// tilt, so what stands south of the player can hide them. Houses there sink
// into the ground until the top storey and a flatter roof are left; the
// landmarks sink only when they would hide the player; trees in the way turn
// see-through. Picture, light and shadow follow each house at its real height.

import * as THREE from '../../vendor/three/three.module.js';

export const TILT = THREE.MathUtils.degToRad(45); // from straight down
export const LEFT = 2.3; // m of wall left above the ground when a house has sunk

// x, z: the player; y: rise per metre towards the camera; w: height above the player.
export const sight = { value: new THREE.Vector4(0, 0, 1 / Math.tan(TILT), 0.9) };
// How far down each landmark is (0-1), eased by the view.
export const landmarkDown = { value: new THREE.Vector3() };

// Add to a material's shaders, on top of what is already added.
function extend(material, name, change) {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey ? material.customProgramCacheKey.bind(material) : () => '';
  material.onBeforeCompile = (sh, r) => {
    if (before) before(sh, r);
    sh.uniforms.uSight = sight;
    sh.uniforms.uDown = landmarkDown;
    change(sh);
  };
  material.customProgramCacheKey = () => name + key();
  return material;
}

// The vertex shader's place in the world, before anything sinks.
const PLACE = `
  vec4 realP = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    realP = instanceMatrix * realP;
  #endif
  realP = modelMatrix * realP;`;

const sinking = (material, name, uniforms, metres) =>
  extend(material, name, (sh) => {
    sh.vertexShader = `attribute vec4 sink;\n${uniforms}\n` + sh.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      if (sink.w > 0.0) {${PLACE}
        ${metres}
        mvPosition.xyz -= viewMatrix[1].xyz * metres;
        gl_Position = projectionMatrix * mvPosition;
      }`,
    );
  });

// The city's houses. sink: x from, x to, z of the north side, how far down.
export const withHouse = (material) =>
  sinking(material, 'house', 'uniform vec4 uSight;', `
        float over = max(0.0, realP.y - sink.w - ${LEFT.toFixed(1)});
        float metres = smoothstep(-4.0, 0.5, sink.z - uSight.y) * (sink.w + over * 0.6);`);

// The landmarks. sink: which one, -, -, height of the eaves. What is above the
// eaves (spires, domes) is pressed together, the higher the more.
export const withLandmark = (material) =>
  sinking(material, 'landmark', 'uniform vec3 uDown;', `
        float over = max(0.0, realP.y - sink.w);
        float low = min(realP.y - sink.w, 0.0) + ${LEFT.toFixed(1)} + 5.0 * (1.0 - exp(-over / 10.0));
        float down = sink.x < 0.5 ? uDown.x : sink.x < 1.5 ? uDown.y : uDown.z;
        float metres = down * (realP.y - low);`);

// Trees and hedges closer than `width` to the line of sight turn see-through
// (a fine screen-door pattern).
export const seeThrough = (material, width) =>
  extend(material, 'tree' + width, (sh) => {
    sh.vertexShader = 'varying vec3 vRealP;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\n{${PLACE}\nvRealP = realP.xyz;\n}`);
    sh.fragmentShader = 'uniform vec4 uSight;\nvarying vec3 vRealP;\n' + sh.fragmentShader.replace(
      'void main() {',
      `void main() {
      float south = vRealP.z - uSight.y;
      if (south > 0.5 && abs(vRealP.x - uSight.x) < ${width.toFixed(1)} && vRealP.y > uSight.w + south * uSight.z && fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453) < 0.72) discard;`,
    );
  });
