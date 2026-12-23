// Keep the player visible behind houses (F-042). Everything on the camera
// side of the player is cut away above a slanted plane that runs from just
// above the player towards the camera. The plane passes (almost) through the
// camera, so the cut edges are seen edge-on and the houses read as whole.
// Shadows are drawn without the cut, so the cut-away parts still cast them.

import * as THREE from '../../vendor/three/three.module.js';

// x, z: the player; y: rise per metre towards the camera; w: height above the player.
export const cut = { value: new THREE.Vector4(0, 0, 1.54, 2.6) };

// Trials (D-070), chosen with ?kamera=a, b or c in the address. tilt: degrees
// from straight down. houses: what happens to houses between the camera and
// the player: 'cut' (open boxes, today's), 'sink' (the whole house sinks into
// the ground until the top storey and a flatter roof are left) or 'near'
// (sinks only close to the player).
const VIEWS = { a: { tilt: 45, houses: 'sink' }, b: { tilt: 33, houses: 'sink' }, c: { tilt: 50, houses: 'near' } };
export const VIEW = VIEWS[new URLSearchParams(globalThis.location?.search || '').get('kamera')] || { tilt: 33, houses: 'cut' };
export const sinks = VIEW.houses !== 'cut';
export const LEFT = 2.3; // m of wall left above the ground

// A house's own place: x from, x to, z of the north side, how far it can sink.
// Texture, light and shadow follow the house at its real height.
function withSink(material) {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey ? material.customProgramCacheKey.bind(material) : () => '';
  material.onBeforeCompile = (sh, r) => {
    if (before) before(sh, r);
    sh.uniforms.uCut = cut;
    sh.vertexShader = 'attribute vec4 sink;\nuniform vec4 uCut;\n' + sh.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      if (sink.w > 0.0) {
        vec4 sinkP = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          sinkP = instanceMatrix * sinkP;
        #endif
        float down = smoothstep(-4.0, 0.5, sink.z - uCut.y);
        ${VIEW.houses === 'near' ? 'float side = max(0.0, max(sink.x - uCut.x, uCut.x - sink.y));\ndown *= 1.0 - smoothstep(12.0, 18.0, side);\ndown *= 1.0 - smoothstep(24.0, 32.0, sink.z - uCut.y);' : ''}
        float roofY = max(0.0, (modelMatrix * sinkP).y - sink.w - ${LEFT.toFixed(1)});
        mvPosition.xyz -= viewMatrix[1].xyz * down * (sink.w + roofY * 0.6);
        gl_Position = projectionMatrix * mvPosition;
      }`,
    );
  };
  material.customProgramCacheKey = () => 'sink' + key();
  return material;
}

// Materials for the city's houses.
export const withHouse = (material) => (sinks ? withSink(material) : withCut(material));

// width: how far to the sides of the player the cut reaches (houses: all the
// way, so the cut is seen edge-on; trees and lamps: only the ones in the way).
export function withCut(material, width = 1e4) {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey ? material.customProgramCacheKey.bind(material) : () => '';
  material.onBeforeCompile = (sh, r) => {
    if (before) before(sh, r);
    sh.uniforms.uCut = cut;
    sh.vertexShader = 'varying vec3 vCutP;\n' + sh.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec4 cutP = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        cutP = instanceMatrix * cutP;
      #endif
      vCutP = (modelMatrix * cutP).xyz;`,
    );
    sh.fragmentShader = 'uniform vec4 uCut;\nvarying vec3 vCutP;\n' + sh.fragmentShader.replace(
      'void main() {',
      `void main() {
      float cutD = vCutP.z - uCut.y;
      ${width > 1000
        ? // Houses on the camera side are cut down to their ground floor (B-055), so
          // nothing hides the street, also when the camera is far out at speed.
          'if (cutD > 1.5 && vCutP.y > min(uCut.w + cutD * uCut.z, 2.8)) discard;'
        : // Trees and lamps in the way turn see-through (a fine screen-door pattern) instead of being cut.
          `if (cutD > 0.5 && abs(vCutP.x - uCut.x) < ${width.toFixed(1)} && vCutP.y > uCut.w + cutD * uCut.z && fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453) < 0.72) discard;`}`,
    );
  };
  material.customProgramCacheKey = () => 'cut' + width + key();
  return material;
}
