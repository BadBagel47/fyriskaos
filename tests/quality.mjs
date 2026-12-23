// The automatic graphics level settles (B-069): made-up phones with a cost per
// step play for ten minutes. Usage: node tests/quality.mjs
import { createAutoQuality, LADDER } from '../src/autoquality.js';

let bad = 0;
const check = (ok, what) => {
  console.log(ok ? 'ok  ' : 'FAIL', what);
  if (!ok) bad++;
};
// cost: ms per frame at each step; the screen shows at 60 or 120 Hz.
function play(cost, { hz = 60, hitch = 0, minutes = 10 } = {}) {
  const q = createAutoQuality();
  const changes = [];
  for (let t = 0, n = 0; t < minutes * 60; n++) {
    const i = LADDER.indexOf(q.step);
    let ms = Math.ceil(cost[i] / (1000 / hz)) * (1000 / hz);
    if (hitch && n % hitch === 0) ms = 180;
    t += ms / 1000;
    const s = q.frame(ms / 1000);
    if (s) changes.push([Math.round(t), s.level, s.scale]);
  }
  return { end: q.step, changes };
}
const strong = play([4, 5, 6, 7, 8, 11, 14]);
check(strong.end.level === 'high' && strong.end.scale === 1 && strong.changes.length === 2, `a strong phone goes up to High and stays (${strong.changes.length} changes)`);
const middle = play([5, 6, 9, 11, 14, 22, 28]);
check(middle.end.level === 'medium' && middle.changes.length <= 6, `a phone that manages Medium stays there (${JSON.stringify(middle.changes)})`);
const weak = play([9, 13, 19, 23, 30, 45, 60]);
check(weak.end.level === 'low' && weak.changes.length <= 7, `a weak phone settles on Low (${JSON.stringify(weak.changes)})`);
const jerky = play([4, 5, 6, 7, 8, 24, 30], { hitch: 90 });
check(!jerky.changes.some((c) => c[1] === 'low'), 'single hitches never lower the level');
const fastScreen = play([4, 5, 6, 7, 10, 24, 30], { hz: 120 });
check(fastScreen.end.level === 'medium', 'a 120 Hz screen settles on Medium when High is too heavy');
if (bad) process.exit(1);
console.log('OK: automatic graphics level');
