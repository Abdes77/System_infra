// When a fresh read begins, in the cache that the open tests, the staff's list and the switches share
// (kept.ts; the merge of TAB1S12b): how long each caller waits, and what is shared. The clock and the
// timers are the test's own. The rule for the open tests alone is told in open.test.ts.

import { newId } from '@erp/db/id';
import { policyOf, tenantOff } from '@erp/server/experiments';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Kept, keptReads, type ReadOpts } from '../../src/experiments/kept.ts';
import { openSeamForTests } from '../../src/experiments/open.ts';
import { policySeamForTests } from '../../src/experiments/policy.ts';

/** The reads that were begun, in their order; each answers its number. */
let reads: { answer(): void; fail(): void }[] = [];
let undo: () => void;

/** Lets everything that can go on go on. */
const settled = () => new Promise((resolve) => setImmediate(resolve));
async function pass(ms: number): Promise<void> {
  vi.advanceTimersByTime(ms);
  await settled();
}
const asks = <T>(value: (no: number) => T) =>
  new Promise<T>((resolve, reject) => {
    const no = reads.length + 1;
    reads.push({
      answer: () => resolve(value(no)),
      fail: () => reject(Object.assign(new Error('secret words'), { code: 'ECONNREFUSED' })),
    });
  });

beforeEach(() => {
  reads = [];
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  undo = openSeamForTests({ clock: () => Date.parse('2026-12-24T10:00:00.000Z') });
});
afterEach(() => {
  vi.useRealTimers();
  undo();
});

type Numbered = Kept<{ no: number }>;
/** A cache, asked for one key. */
function makeCache() {
  const cache = keptReads<{ no: number }>();
  const source = {
    name: 'kept.test',
    what: 'the numbers were',
    read: () => asks((no) => ({ no })),
  };
  const ask = (opts?: ReadOpts) => cache('x', source, opts);
  /** What became of an ask so far: the number of its read, or the name of the error. */
  const watch = (opts?: ReadOpts) => {
    const seen: { is: number | string | null } = { is: null };
    ask(opts).then(
      ({ no }: Numbered) => {
        seen.is = no;
      },
      (error: Error) => {
        seen.is = error.name;
      },
    );
    return seen;
  };
  return { ask, watch, forget: () => cache.forget('x') };
}

describe('a fresh caller with a time of his own', () => {
  it('waits for a read that hangs a quarter of it, and one without a time a second', async () => {
    const { watch } = makeCache();
    watch({ fresh: true });
    await settled();
    const short = watch({ fresh: true, withinMs: 1_500 });
    await pass(374);
    expect(reads).toHaveLength(1);
    await pass(1);
    expect(reads).toHaveLength(2);
    reads[1]?.answer();
    await settled();
    expect(short.is).toBe(2);

    // The one that still hangs holds nobody up any more.
    watch({ fresh: true, withinMs: 1_500 });
    await settled();
    expect(reads).toHaveLength(3);
    // This one hangs, too.
    const long = watch({ fresh: true, withinMs: 60_000 });
    await pass(999);
    expect(reads).toHaveLength(3);
    await pass(1);
    expect(reads).toHaveLength(4);
    reads[3]?.answer();
    await settled();
    expect(long.is).toBe(4);
  });

  it('brings the read forward for all who wait, and a later or a patient one never puts it off', async () => {
    const { watch } = makeCache();
    watch();
    await settled();
    const patient = watch({ fresh: true });
    await pass(100);
    const short = watch({ fresh: true, withinMs: 1_000 });
    await pass(200);
    const later = [watch({ fresh: true, withinMs: 1_000 }), watch({ fresh: true })];
    await pass(49);
    expect(reads).toHaveLength(1);
    await pass(1);
    expect(reads).toHaveLength(2);
    // No timer is left that would begin another one.
    await pass(5_000);
    expect(reads).toHaveLength(2);
    expect(patient.is).toBeNull();
    reads[1]?.answer();
    await settled();
    expect(patient.is).toBe(2);
    // Their own time was over long before.
    for (const { is } of [short, later[0] ?? short]) expect(is).toBe('DeadlineError');
    expect(later[1]?.is).toBe(2);
  });

  it('has it counted from his call, and its end is that of his wait alone', async () => {
    const { ask, watch } = makeCache();
    const first = watch({ fresh: true, withinMs: 400 });
    await settled();
    await pass(300);
    // They share a read; the second one came 60 ms after the first.
    const [one, patient] = [watch({ fresh: true, withinMs: 400 }), watch({ fresh: true })];
    await pass(60);
    const two = watch({ fresh: true, withinMs: 400 });
    await pass(39);
    expect(first.is).toBeNull();
    await pass(1);
    expect(first.is).toBe('DeadlineError');
    expect(reads).toHaveLength(2);
    await pass(299);
    expect(one.is).toBeNull();
    await pass(1);
    expect(one.is).toBe('DeadlineError');
    expect(two.is).toBeNull();
    await pass(60);
    expect(two.is).toBe('DeadlineError');
    // What came too late for them is there for the others.
    reads[1]?.answer();
    await settled();
    expect(patient.is).toBe(2);
    expect((await ask()).no).toBe(2);
    // The oldest read ends last and replaces nothing.
    reads[0]?.answer();
    await settled();
    expect((await ask()).no).toBe(2);
    expect(reads).toHaveLength(2);
  });

  it('never gets the answer of a read that had begun, however short his time is', async () => {
    const { ask, watch } = makeCache();
    void ask();
    await settled();
    for (const withinMs of [0, 1, 40, 1_500]) {
      const late = watch({ fresh: true, withinMs });
      reads.at(-1)?.answer();
      const old = reads.length;
      await settled();
      expect(late.is).toBeNull();
      expect(reads).toHaveLength(old + 1);
    }
  });

  it('begins one more read at most for each such wait while every read hangs', async () => {
    const { watch } = makeCache();
    const seen: ReturnType<typeof watch>[] = [];
    // For 3 seconds one asks every 10 ms.
    for (let i = 0; i < 300; i += 1) {
      seen.push(watch({ fresh: true, withinMs: 1_500 }));
      await pass(10);
    }
    expect(reads.length).toBeLessThanOrEqual(1 + 3_000 / 375);
    await pass(1_500);
    expect(new Set(seen.map(({ is }) => is))).toEqual(new Set(['DeadlineError']));
  });
});

describe('forget while a fresh caller waits', () => {
  it.each([
    ['with fresh', true],
    ['without fresh', false],
  ])('who asks after it, %s, reads at once and hears nothing older', async (_what, fresh) => {
    const { ask, watch, forget } = makeCache();
    const old = watch();
    await settled();
    const waiting = watch({ fresh: true });
    forget();
    const after = watch({ fresh });
    await settled();
    // Not the running one, and not behind it.
    expect(reads).toHaveLength(2);
    reads[0]?.answer();
    await settled();
    expect(old.is).toBe(1);
    expect(after.is).toBeNull();
    // Who waited before gets a read that began after it as well, but one of his own.
    expect(reads).toHaveLength(3);
    expect(waiting.is).toBeNull();
    reads[1]?.answer();
    await settled();
    expect(after.is).toBe(2);
    reads[2]?.answer();
    await settled();
    expect(waiting.is).toBe(3);
    expect((await ask()).no).toBe(2);
    expect(reads).toHaveLength(3);
  });

  it('also before the read of this turn has begun, and when the one that ran hangs', async () => {
    const { watch, forget } = makeCache();
    const before = watch({ fresh: true });
    forget();
    const after = watch({ fresh: true });
    await settled();
    expect(reads).toHaveLength(2);
    // Both hang. Who waits is held up by nothing but that.
    const waiting = watch({ fresh: true });
    forget();
    const last = watch();
    await settled();
    expect(reads).toHaveLength(3);
    await pass(1_000);
    expect(reads).toHaveLength(4);
    for (const read of reads) read.answer();
    await settled();
    expect([before.is, after.is, last.is, waiting.is]).toEqual([1, 2, 3, 4]);
  });
});

describe('the staff’s list and the switch', () => {
  const tenantId = newId();
  const policy = {
    name: 'policyOf',
    seam: () =>
      policySeamForTests({
        off: async () => false,
        policy: (kind) =>
          asks((no) => [{ kind, mode: null, limits: {}, limitsRev: no, confirmed: true, rev: no }]),
      }),
    ask: async (opts: ReadOpts) => (await policyOf('kept_test.kind', opts)).limits.rev,
  };
  const off = {
    name: 'tenantOff',
    seam: () => policySeamForTests({ off: () => asks((no) => no > 1) }),
    ask: async (opts: ReadOpts) =>
      (await tenantOff('kept_test.kind', tenantId, opts)).off ? 2 : 1,
  };

  it.each([policy, off])(
    '$name: fresh callers share the next read, never one that had begun',
    async ({ seam, ask }) => {
      seam();
      const first = Array.from({ length: 50 }, () => ask({ fresh: true }));
      await settled();
      expect(reads).toHaveLength(1);
      const later = Array.from({ length: 50 }, () => ask({ fresh: true }));
      await settled();
      expect(reads).toHaveLength(1);
      reads[0]?.answer();
      expect(new Set(await Promise.all(first))).toEqual(new Set([1]));
      await settled();
      expect(reads).toHaveLength(2);
      reads[1]?.answer();
      expect(new Set(await Promise.all(later))).toEqual(new Set([2]));

      const failed = Promise.allSettled([ask({ fresh: true }), ask({ fresh: true })]);
      await settled();
      reads[2]?.fail();
      for (const one of await failed) {
        expect(one).toMatchObject({ status: 'rejected', reason: { code: 'ECONNREFUSED' } });
      }
      expect(await ask({})).toBe(2);
    },
  );
});
