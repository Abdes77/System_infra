// KWS4 (./kws4.mjs), the pure part before the run: the arguments, and what happens in each history,
// made from one seed. A history is the same whichever run or worker plays it; only what two steps
// at once do to each other is left to chance.
import { randomOf } from './kws9-plan.mjs';
import { numberOf } from './server-base.mjs';

export const HISTORIES = 10_000;
const SEEDS = 2 ** 32;

/** How often each step is taken, of all that follow the first save. The two yeses are apart. */
export const STEPS = {
  save: 20,
  go_live: 31,
  test: 6,
  feedback: 4,
  withdraw: 7,
  back: 13,
  pause: 5,
  resume: 6,
  stop: 1,
  clear: 4,
  flag: 4,
};
const TOTAL = Object.values(STEPS).reduce((sum, weight) => sum + weight, 0);
/** The share of the histories in which two steps are taken at once. */
export const AT_ONCE = 0.25;

/** `small`: other than the measurement, a trial. A given seed alone repeats a measurement. */
export function parseArgs(argv, anySeed = () => Math.floor(Math.random() * SEEDS)) {
  const histories = numberOf(argv, '--histories', HISTORIES, 1, HISTORIES);
  const seed = numberOf(argv, '--seed', null, 0, SEEDS - 1) ?? anySeed();
  return { histories, seed, small: histories !== HISTORIES };
}

function kindOf(number) {
  let left = number * TOTAL;
  for (const [kind, weight] of Object.entries(STEPS)) {
    left -= weight;
    if (left < 0) return kind;
  }
  return 'save';
}

/**
 * History `n`: 3 to 10 steps in the order they are taken, those of one group at once. The first is
 * a save, for there is nothing else to do with an empty site. `which` chooses the version, `how`
 * the manner (kws4-child.ts); `page` the page that is asked for after the group. All from 0 up to 1.
 */
export function historyOf(seed, n) {
  const random = randomOf((seed + Math.imul(n + 1, 0x9e3779b1)) >>> 0);
  const count = 3 + Math.floor(random() * 8);
  const pairAt = random() < AT_ONCE ? 1 + Math.floor(random() * (count - 2)) : -1;
  const groups = [];
  for (let i = 0; i < count; i++) {
    const step = { kind: i === 0 ? 'save' : kindOf(random()), which: random(), how: random() };
    if (pairAt !== -1 && i === pairAt + 1) groups.at(-1).steps.push(step);
    else groups.push({ steps: [step], page: random() });
  }
  return groups;
}
