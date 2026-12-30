// The baked light (F-071) fits the map, the houses and the landmarks it was
// made from. Usage: node tests/light.mjs
import crypto from 'crypto';
import fs from 'fs';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url));
const light = JSON.parse(read('models/light/light.json'));
const now = crypto.createHash('sha256');
for (const f of ['data/map/centrum.json', 'src/citymap.js', 'src/game3d/landmarks.js']) now.update(read(f));
const bad = [];
if (light.from !== now.digest('hex')) bad.push('the map or the landmarks have changed: run node tools/bake_light.cjs');
for (const n of ['sun-day', 'sun-eve', 'high-day', 'high-eve', 'sky', 'glow']) if (!fs.existsSync(new URL(`../models/light/${n}.webp`, import.meta.url))) bad.push(`${n}.webp is missing`);
if (bad.length) {
  console.log('FAIL', bad.join('\n     '));
  process.exit(1);
}
console.log('OK: baked light');
