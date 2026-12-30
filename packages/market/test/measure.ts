// How the tests of this package measure. A test that says how much more a larger input costs counts
// the work (`tools/test/work.ts`: the same number on every machine, beside every load). What the
// counter takes for linear and is not, such as `normalize` over a long row of marks, only time shows,
// so the CPU time of the same two calls is read as well: in turns, so that a busy machine slows both,
// and by the least of the readings. The clock may say yes at once and never no: it is not less than
// the CPU time that the call takes.
import type { Room, WorkCounter } from '../../../tools/test/work.ts';

type Call = () => unknown;

/** Microseconds of CPU time that make a reading long against its resolution. */
const READING = 2_000;
/** Microseconds of CPU time after which a growth is told by the rounds so far. */
const MOST_READING = 1_000_000;

/** Reads the CPU time of one call, in microseconds, over as many calls as a reading needs. */
function reader(call: Call): () => number {
  let times = 1;
  return () => {
    for (;;) {
      const start = process.cpuUsage();
      for (let i = 0; i < times; i += 1) call();
      const { user, system } = process.cpuUsage(start);
      if (user + system >= READING) return (user + system) / times;
      times *= 2;
    }
  };
}

/** Milliseconds of one call: by the clock when that is within `target`, else the least CPU time. */
export function msOf(call: Call, target: number, readings = 30): { ms: number; again: boolean } {
  const start = performance.now();
  call();
  let ms = performance.now() - start;
  if (ms <= target) return { ms, again: false };
  const read = reader(call);
  ms = read() / 1_000;
  for (let more = readings - 1; more > 0 && ms > target; more -= 1) {
    ms = Math.min(ms, read() / 1_000);
  }
  return { ms, again: true };
}

/**
 * How many times the CPU time of one call of `small` that of `large` is, by the least reading of each.
 * `small` holds as many inputs of its size, each made by itself, as `large` is larger: called again and
 * again with one small input, V8 and the caches of the machine know it by heart, and a large one beside
 * it seems to cost up to half as much again as it does. The two are read in turns, the small ones before
 * and after the large one, `least` rounds and then until the growth is within `limit`, 40 at most.
 */
export function cpuGrowth(small: readonly Call[], large: Call, limit: number, least = 5) {
  const readAll = reader(() => {
    for (const call of small) call();
  });
  const readSmall = () => readAll() / small.length;
  const readLarge = reader(large);
  const start = process.cpuUsage();
  let one = readSmall();
  let more = Number.POSITIVE_INFINITY;
  let rounds = 0;
  while (rounds < least || (rounds < 40 && more / one > limit)) {
    more = Math.min(more, readLarge());
    one = Math.min(one, readSmall());
    rounds += 1;
    const { user, system } = process.cpuUsage(start);
    if (user + system > MOST_READING && more / one > limit) break;
  }
  const told = `${one.toFixed(1)} to ${more.toFixed(1)} us of CPU time in ${rounds} rounds`;
  return { times: more / one, told };
}

const KINDS = ['code', 'matching', 'builtIn', 'memory'] as const;
/** Far above any work here: work without end is stopped. */
const MOST_STEPS = 200_000_000;

/**
 * The kinds of work of which `large` does more than `limit` times what `small` does; `{}` for none.
 * Nothing is called before the count, so that work that grows with every call is seen; a caller whose
 * code keeps something from one call to the next, as the kind of a character, calls both once first.
 */
export function workOver(counter: WorkCounter, small: Call, large: Call, limit: number) {
  return over(counter.count(small, MOST_STEPS), counter.count(large, MOST_STEPS), limit);
}

/** A call on the modules the counter counts, and the same one on those loaded before it started. */
export type Twice = readonly [counted: Call, same: Call];

/** As `workOver`, for work that takes `count` seconds beside other programs (`countLarge`). */
export function largeWorkOver(counter: WorkCounter, small: Twice, large: Twice, limit: number) {
  const count = ([counted, same]: Twice) => counter.countLarge(counted, same, MOST_STEPS);
  return over(count(small), count(large), limit);
}

function over(one: Room, more: Room, limit: number) {
  const found: Partial<Room> = {};
  for (const kind of KINDS) {
    if (!(more[kind] <= limit * one[kind])) found[kind] = more[kind] / one[kind];
  }
  return { over: found, one, more };
}

export const workTold = (work: Room): string =>
  KINDS.map((kind) => `${kind} ${work[kind]}`).join(', ');
