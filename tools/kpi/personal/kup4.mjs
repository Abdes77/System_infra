// KUP4, first half: what the personal layer costs at the start of the app (docs/design/part-47.md
// section 12). Two workspaces alike but for the four features, asked in turn by one process
// (`cost` of api-child.ts), so that a stall of the machine weighs on both. The second half, a user
// with the largest layer, is track TUP1's.
import { p95 } from '../jobs.mjs';
import { onDatabase, tenth } from './shared.mjs';

export const id = 'KUP4';
export const target =
  'features off: 0 statements and 0 requests more; on, user without a layer: `config.resolved` ≤ 3 ms more at p95; `me.get` unchanged';

/**
 * The statements of one warm call at commit aaffa6cca, before the track touched the two procedures
 * (the lines `Statements:` of autobuild/reports/TUP5S05.md and TUP5S05a.md, number (a)).
 */
export const STATEMENTS_BEFORE = { config: 20, me: 20 };
const MORE_MS = 3;
const CALLS = 300;
/** Many more than the least: with 600 the difference of two p95 still moves by some tenths. */
const ROUNDS = 2_000;
/** The stop is read at most once in so many milliseconds by a whole process. */
const SWITCH_EVERY_MS = 5_000;

/** The reading of what `cost` answered; throws when it saw too little to judge. */
export function kup4Reading({ ms, layer, statements }) {
  const least = Math.min(...[ms.config, ms.me].flatMap(({ off, on }) => [off.length, on.length]));
  if (least < CALLS) throw new Error(`${least} calls of a kind, fewer than ${CALLS}`);
  if (layer.off > 0 || layer.on !== ms.config.on.length || layer.bare !== layer.on) {
    throw new Error(
      `the answers are not those of a user without a layer: ${JSON.stringify(layer)}`,
    );
  }
  const { configOff, configOn, meOff, meOn, meOnMs } = statements;
  if ([configOff, configOn, meOff].some((counts) => counts.length < 5) || meOn.length < 20) {
    throw new Error('too few calls whose statements were counted');
  }
  const more = (of) => p95(of.on) - p95(of.off);
  const same = (counts, n) => counts.every((count) => count === n);
  // Every reading of the stop shows as one statement more in one call, and as nothing else.
  const reads = meOn.filter((count) => count === STATEMENTS_BEFORE.me + 1).length;
  const meHolds =
    meOn.every((count) => [0, 1].includes(count - STATEMENTS_BEFORE.me)) &&
    reads <= Math.floor(meOnMs / SWITCH_EVERY_MS) + 1;
  // A counter that sees nothing would also say "no more": the stop must have been read once.
  if (meOnMs < SWITCH_EVERY_MS || Math.max(...meOn) === Math.min(...meOn)) {
    throw new Error('the counter did not see the reading of the stop');
  }
  const pass =
    more(ms.config) <= MORE_MS &&
    same(configOff, STATEMENTS_BEFORE.config) &&
    same(meOff, STATEMENTS_BEFORE.me) &&
    meHolds;
  const p = (of) => `p95 ${tenth(p95(of.off))} ms off, ${tenth(p95(of.on))} ms on`;
  const list = (counts) => [...new Set(counts)].sort((a, b) => a - b).join(' or ');
  const detail =
    `config.resolved ${tenth(more(ms.config))} ms more with the features on (${p(ms.config)}, ` +
    `${least} calls each in turn); me.get ${p(ms.me)}; statements of a warm call, features off: ` +
    `config.resolved ${list(configOff)} (${STATEMENTS_BEFORE.config} at aaffa6cca), me.get ` +
    `${list(meOff)} (${STATEMENTS_BEFORE.me} at aaffa6cca); on: config.resolved ${list(configOn)}, ` +
    `me.get ${list(meOn)}, the stop read ${reads} times in ${tenth(meOnMs / 1000)} s; the requests ` +
    'of the browser are not measured here, they are proven by apps/client/test/shell-personal.test.tsx';
  return { value: Math.round(more(ms.config) * 100) / 100, pass, detail };
}

export const measure = () =>
  onDatabase(id, async ({ say, child }) => {
    say(`two workspaces, the statements of single calls, then ${ROUNDS} rounds of calls in turn`);
    const input = { warm: 100, rounds: ROUNDS, countMs: 11_000 };
    return kup4Reading(await child('api-child.ts').ask('cost', input));
  });
