// The baked light (F-071) and the ground map (F-072) fit the map, the houses and the landmarks it was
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
const ground = JSON.parse(read('models/ground/ground.json'));
if (ground.from !== crypto.createHash('sha256').update(read('data/map/centrum.json')).digest('hex')) bad.push('the map has changed: run python3 tools/bake_ground.py');
for (const n of ['grass', 'gravel', 'cobble', 'dirt', 'wet', 'gravels', 'cobbles', 'details']) if (!fs.existsSync(new URL(`../models/ground/${n}.webp`, import.meta.url))) bad.push(`ground/${n}.webp is missing`);
if (bad.length) {
  console.log('FAIL', bad.join('\n     '));
  process.exit(1);
}
console.log('OK: baked light and ground');
