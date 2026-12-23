// Automatic graphics level (B-069). A ladder of steps from light to heavy:
// first the resolution changes a little, then the level. A step that turned
// out too heavy is remembered and not tried again for a while (longer each
// time), so the graphics settle instead of going up and down all the time.
// No drawing here, so it can be tested on its own (tests/quality.mjs).

export const LADDER = [
  { level: 'low', scale: 0.8 },
  { level: 'low', scale: 1 },
  { level: 'medium', scale: 0.75 },
  { level: 'medium', scale: 0.87 },
  { level: 'medium', scale: 1 },
  { level: 'high', scale: 0.8 },
  { level: 'high', scale: 1 },
];
const START = 4;

export function createAutoQuality({ slowMs = 20, fastMs = 17.6 } = {}) {
  let at = START;
  let clock = 0;
  let quiet = 3; // seconds without judging: the start, and after each change
  let times = [];
  let slow = 0;
  let fast = 0;
  let good = -1; // a step that has worked
  const banned = LADDER.map(() => ({ until: 0, wait: 300 }));
  return {
    get step() {
      return LADDER[at];
    },
    // dt: seconds since the last frame. Returns the new step when it changes.
    frame(dt) {
      clock += dt;
      if (dt > 0.25) {
        // A hidden page or a single long stop says nothing about the level.
        times = [];
        quiet = Math.max(quiet, 1);
        return null;
      }
      if (quiet > 0) {
        quiet -= dt;
        return null;
      }
      times.push(dt * 1000);
      if (times.length < 30) return null;
      // The typical frame, not the average: single hitches do not count.
      const mid = times.sort((a, b) => a - b)[times.length >> 1];
      const span = times.reduce((a, b) => a + b, 0) / 1000;
      times = [];
      slow = mid > slowMs ? slow + span : 0;
      fast = mid < fastMs ? fast + span : 0;
      if (slow >= 1.2 && at > 0) {
        const b = banned[at];
        b.until = clock + b.wait;
        b.wait = Math.min(1800, b.wait * 3);
        // Back to the step that worked, or far down at once when far too slow.
        at = Math.max(0, good === at - 1 ? good : at - (mid > slowMs * 1.6 ? 2 : 1));
      } else if (fast >= 10 && at < LADDER.length - 1 && banned[at + 1].until <= clock) good = at++;
      else return null;
      slow = fast = 0;
      quiet = 1.5;
      return LADDER[at];
    },
  };
}
