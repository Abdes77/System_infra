// @vitest-environment node
// How much work a file of leads is, counted and not timed, so that a busy machine cannot turn it. It
// was read against a fixed work on the same bytes by the clock, and 3.35 times of it came out where
// 3 were allowed, on code that had not changed. The parser is counted with the package: it does
// nearly all of the work. A file of its own, because nothing may load the parser before the counter.
import { strToU8 } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { overTwice, type Room, WorkCounter } from '../../../../tools/test/work.ts';
import type { BuildFixture } from './common.ts';
import { rows } from './leads-file.ts';

const KB = 1_024;
/** What one character of a file of 256 kB takes today; `builtIn` is a tenth more at 64 kB. */
const TODAY: Room = { code: 4_033, matching: 2.9, builtIn: 5.9, memory: 42 };
/** How many times the work of a file that of one four times as long may be: today 3.6 to 4.02. */
const MOST_GROWTH = 4.4;
const KINDS = ['code', 'matching', 'builtIn', 'memory'] as const;
/** Far above the 2.3 million of the larger file: work without end is stopped. */
const MOST_STEPS = 200_000_000;
/** Counting takes two seconds, and ten on a busy machine: this only ends what does not end. */
const CASE_MS = 60_000;

describe('the work of a file of leads', () => {
  const counter = new WorkCounter(/\/csv-parse\/dist\//);
  let read: (body: Uint8Array) => { ok: boolean };
  beforeAll(async () => {
    counter.start();
    const { member, response } = await import('./common.ts');
    const { operation, builds } = member('listLeads');
    const { ctx, input } = builds.find(({ file }) => file === 'build-file.json') as BuildFixture;
    read = (body) => operation.parse(ctx, input, response(body));
  }, CASE_MS);
  afterAll(() => counter.stop());

  /** The counts of reading a file of `size` characters, `times` times. */
  function workOf(size: number, times = 1): Room {
    const file = strToU8(rows(size));
    const { result, ...counted } = counter.count(() => {
      let answer = read(file);
      for (let more = 1; more < times; more++) answer = read(file);
      return answer.ok;
    }, MOST_STEPS);
    expect(result).toBe(true);
    return counted;
  }
  /** What is at or over twice today's work of a file of `size` characters. */
  const over = (counted: Room, size: number) => {
    const millions = (size - 300) / 1_000_000;
    const today = Object.fromEntries(KINDS.map((kind) => [kind, TODAY[kind] * millions]));
    return overTwice(counted, today as Room);
  };

  it(
    'is below twice that of today, and grows with its length and not faster',
    () => {
      const [part, whole] = [workOf(64 * KB), workOf(256 * KB)];
      expect(over(whole, 256 * KB)).toEqual({});
      for (const kind of KINDS) expect(whole[kind] / part[kind], kind).toBeLessThan(MOST_GROWTH);
    },
    CASE_MS,
  );

  it(
    'is seen in every count when a file is read three times',
    () => {
      expect(Object.keys(over(workOf(64 * KB, 3), 64 * KB))).toEqual([...KINDS]);
    },
    CASE_MS,
  );
});
