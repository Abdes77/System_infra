// KUP4: what the personal layer costs at the start of the app (docs/design/part-47.md section 12).
// First half: two workspaces alike but for the four features, asked in turn by one process (`cost`
// of api-child.ts), so that a stall of the machine weighs on both. Second half, in turn as well: a
// user with the largest arrangement the store takes, over an app large enough for it, and a user of
// the same app without the features.
import { p95 } from '../jobs.mjs';
import { onDatabase, tenth } from './shared.mjs';

export const id = 'KUP4';
export const target =
  'features off: 0 statements and 0 requests more; on, user without a layer: `config.resolved` ≤ 3 ms more at p95, with the largest layer ≤ 15 ms more; `me.get` unchanged';

/**
 * The statements of one warm call at commit aaffa6cca, before the track touched the two procedures
 * (the lines `Statements:` of autobuild/reports/TUP5S05.md and TUP5S05a.md, number (a)).
 */
export const STATEMENTS_BEFORE = { config: 20, me: 20 };
const MORE_MS = 3;
/** The same for a user with the largest layer, against the same app without the features. */
const LARGEST_MS = 15;
/** The largest layer has so many bytes (of 65,536) or so many targets, which is all of them. */
const LEAST = { bytes: 60 * 1024, targets: 200 };
/** Pages of the larger app beside those of the template: some more than one arrangement holds. */
const PAGES = 40;
/** Three sides take longer than the five minutes `ask` waits by itself; a limit of the tool alone. */
const WITHIN_MS = 900_000;
const CALLS = 300;
/** Many more than the least: with 600 the difference of two p95 still moves by some tenths. */
const ROUNDS = 2_000;
/** The stop is read at most once in so many milliseconds by a whole process. */
const SWITCH_EVERY_MS = 5_000;

const more = (of) => p95(of.on) - p95(of.off);
const hundredth = (n) => Math.round(n * 100) / 100;
const p = (of) => `p95 ${tenth(p95(of.off))} ms off, ${tenth(p95(of.on))} ms on`;

/** The second half: `{ value, pass, detail }` of `largest`; throws when it was not that layer. */
function largestReading({ ms, stored, told, pages, layerOff }) {
  const least = Math.min(ms.off.length, ms.on.length);
  if (least < CALLS) throw new Error(`largest layer: ${least} calls, fewer than ${CALLS}`);
  if (stored.bytes < LEAST.bytes && stored.targets < LEAST.targets) {
    throw new Error(
      `the largest layer has ${stored.targets} targets and ${stored.bytes} bytes, below ` +
        `${LEAST.targets} and ${LEAST.bytes}`,
    );
  }
  // An id that is not in the app is cut from the answer, so the bytes say that every id is.
  if (told.targets < stored.targets || told.bytes < stored.bytes) {
    throw new Error(
      `an answer told ${told.targets} of ${stored.targets} targets, ${told.bytes} of ` +
        `${stored.bytes} bytes of the largest layer`,
    );
  }
  if (layerOff > 0 || pages.off !== pages.on) {
    throw new Error(
      `the largest layer was compared with another app: ${pages.off} pages for ${pages.on}, ` +
        `${layerOff} answers with a layer`,
    );
  }
  const detail =
    `with the largest layer config.resolved ${tenth(more(ms))} ms more (${p(ms)}, ${least} calls ` +
    `each in turn, an app of ${pages.on} pages; ${stored.targets} targets and ${stored.bytes} ` +
    'bytes stored and all told)';
  return { value: hundredth(more(ms)), pass: more(ms) <= LARGEST_MS, detail };
}

/**
 * The reading of what `cost` answered; throws when it saw too little to judge. `value` names both
 * halves; without `largest` the first half is judged alone, and `value` is its number.
 */
export function kup4Reading({ ms, layer, statements, largest }) {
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
  const list = (counts) => [...new Set(counts)].sort((a, b) => a - b).join(' or ');
  const detail =
    `config.resolved ${tenth(more(ms.config))} ms more with the features on (${p(ms.config)}, ` +
    `${least} calls each in turn); me.get ${p(ms.me)}; statements of a warm call, features off: ` +
    `config.resolved ${list(configOff)} (${STATEMENTS_BEFORE.config} at aaffa6cca), me.get ` +
    `${list(meOff)} (${STATEMENTS_BEFORE.me} at aaffa6cca); on: config.resolved ${list(configOn)}, ` +
    `me.get ${list(meOn)}, the stop read ${reads} times in ${tenth(meOnMs / 1000)} s; the requests ` +
    'of the browser are not measured here, they are proven by apps/client/test/shell-personal.test.tsx';
  const start = { value: hundredth(more(ms.config)), pass, detail };
  if (largest === undefined) return start;
  const second = largestReading(largest);
  return {
    value: { withoutLayer: start.value, largestLayer: second.value },
    pass: start.pass && second.pass,
    detail: `${second.detail}; without a layer ${start.detail}`,
  };
}

export const measure = () =>
  onDatabase(id, async ({ say, child }) => {
    say(
      `four workspaces, the statements of single calls, then twice ${ROUNDS} rounds of calls in turn`,
    );
    const input = { warm: 100, rounds: ROUNDS, countMs: 11_000, pages: PAGES };
    const answers = await child('api-child.ts').ask('cost', input, WITHIN_MS);
    if (!answers.largest) throw new Error('the largest layer was not measured');
    return kup4Reading(answers);
  });
