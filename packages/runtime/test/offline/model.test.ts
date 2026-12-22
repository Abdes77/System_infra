// The reference-model test of the offline queue (T21AS07, Q21.11, docs/design/part-21.md 4.1):
// 2,000 seeded sequences of up to 40 steps (the user's changes, sends, lost answers, time-outs
// before the server saw a command, a colleague's changes, refusals, restarts of the queue, time
// passing beyond 13 days), each drained at the end. After each: no command applied twice, no change
// lost or reordered for a record, the server's rows equal the model's, every clash with a
// colleague's change shown as a conflict, the queue empty. Sequence `i` uses seed `i`;
// `OFFLINE_MODEL_SEED=<i>` replays one. The fake server is checked against records.md first.
import { describe, expect, it } from 'vitest';
import { emptyCounts, runSequence } from './model/sequence.ts';
import { type Application, COLLEAGUE, DEVICE_USER, FakeServer } from './model/server.ts';

const SEQUENCES = 2000;

/**
 * Each event kind happens at least this often in the 2,000 sequences: about half of what seeds 0
 * to 1,999 give (lost 888, timeouts 969, restarts 1248, old 1287, conflicts 1565, nofields 105,
 * referenced 267, refs 526, verifies 53, refusals 1482), so a generator that stops reaching one
 * fails here. `lost` counts only answers lost after the server wrote (or answered a repeat), and
 * `nofields` only an update's conflict without `fields` (a gap without history): a remove's
 * conflict never has `fields` and once made up most of that count (T21AS07 review).
 */
const MINIMUM = {
  lost: 600,
  timeouts: 450,
  restarts: 600,
  old: 600,
  conflicts: 750,
  nofields: 50,
  referenced: 120,
  refs: 250,
  verifies: 25,
  refusals: 700,
} as const;

function thrown(run: () => unknown): { code?: string; data?: unknown } {
  try {
    run();
  } catch (error) {
    return error as { code?: string; data?: unknown };
  }
  throw new Error('expected a throw');
}

describe('the fake server follows records.md §6.8 to §6.11 and §6.14', () => {
  function seeded() {
    const clock = { now: Date.UTC(2026, 11, 1) };
    const server = new FakeServer(() => clock.now);
    server.create(COLLEAGUE, { id: 'r', values: { a: 'a1', b: 'b1' } });
    return { server, clock };
  }

  it('create: an id used before, a removed one too, is id_taken on path id', () => {
    const { server } = seeded();
    server.remove(COLLEAGUE, 'r', { expectedVersion: 1 });
    expect(thrown(() => server.create(DEVICE_USER, { id: 'r', values: {} }))).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: 'id', code: 'id_taken' }] },
    });
  });

  it('update: equal applies; older merges without a clash, else CONFLICT with sorted fields', () => {
    const { server } = seeded();
    expect(
      server.update(COLLEAGUE, 'r', { expectedVersion: 1, values: { b: 'b2', a: 'a2' } }).version,
    ).toBe(2);
    const merged = server.update(DEVICE_USER, 'r', { expectedVersion: 1, values: { c: 'c1' } });
    expect(merged.version).toBe(3);
    expect(merged.values).toEqual({ a: 'a2', b: 'b2', c: 'c1' });
    // A field set to the value it already holds is no clash.
    expect(
      server.update(DEVICE_USER, 'r', { expectedVersion: 1, values: { a: 'a2' } }).version,
    ).toBe(4);
    const clash = thrown(() =>
      server.update(DEVICE_USER, 'r', { expectedVersion: 1, values: { b: 'x', a: 'y', c: 'c1' } }),
    );
    expect(clash).toMatchObject({ code: 'CONFLICT', data: { fields: ['a', 'b'] } });
    expect((clash.data as { current: { version: number } }).current.version).toBe(4);
  });

  it('update: a gap without history or a newer version is CONFLICT without fields', () => {
    const { server } = seeded();
    server.update(COLLEAGUE, 'r', { expectedVersion: 1, values: { b: 'b2' } }, true);
    const gap = thrown(() =>
      server.update(DEVICE_USER, 'r', { expectedVersion: 1, values: { c: 'z' } }),
    );
    expect(gap.code).toBe('CONFLICT');
    expect(gap.data).not.toHaveProperty('fields');
    const newer = thrown(() =>
      server.update(DEVICE_USER, 'r', { expectedVersion: 3, values: { c: 'z' } }),
    );
    expect(newer.code).toBe('CONFLICT');
    expect(newer.data).toHaveProperty('current');
  });

  it('remove: any other version is CONFLICT, never merged; referenced is CONFLICT referenced', () => {
    const { server } = seeded();
    server.update(COLLEAGUE, 'r', { expectedVersion: 1, values: { b: 'b2' } });
    expect(thrown(() => server.remove(DEVICE_USER, 'r', { expectedVersion: 1 }))).toMatchObject({
      code: 'CONFLICT',
      data: { current: { version: 2 } },
    });
    server.create(COLLEAGUE, { id: 's', values: { ref: 'r' } });
    expect(thrown(() => server.remove(DEVICE_USER, 'r', { expectedVersion: 2 }))).toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'referenced' },
    });
    server.remove(DEVICE_USER, 's', { expectedVersion: 1 });
    expect(server.remove(DEVICE_USER, 'r', { expectedVersion: 2 })).toBeNull();
    expect(
      thrown(() => server.update(DEVICE_USER, 'r', { expectedVersion: 3, values: {} })).code,
    ).toBe('NOT_FOUND');
  });

  it('a repeated command id writes nothing and answers as get finds the record now', () => {
    const { server, clock } = seeded();
    const first = server.update(DEVICE_USER, 'r', {
      commandId: 'k1',
      expectedVersion: 1,
      values: { a: 'm' },
    });
    server.update(COLLEAGUE, 'r', { expectedVersion: 2, values: { b: 'b2' } });
    const again = server.update(DEVICE_USER, 'r', {
      commandId: 'k1',
      expectedVersion: 1,
      values: { a: 'm' },
    });
    expect(first.version).toBe(2);
    expect(again.version).toBe(3);
    expect(server.applications.get('k1')).toBe(1);
    expect(
      thrown(() => server.remove(DEVICE_USER, 'r', { commandId: 'k1', expectedVersion: 3 })),
    ).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: 'commandId', code: 'key_reused' }] },
    });
    server.remove(DEVICE_USER, 'r', { commandId: 'k2', expectedVersion: 3 });
    expect(server.remove(DEVICE_USER, 'r', { commandId: 'k2', expectedVersion: 3 })).toBeNull();
    expect(
      thrown(() =>
        server.update(DEVICE_USER, 'r', { commandId: 'k1', expectedVersion: 1, values: {} }),
      ).code,
    ).toBe('NOT_FOUND');
    // After 14 days the id is forgotten: the same command is a new write.
    clock.now += 15 * 24 * 60 * 60 * 1000;
    expect(
      thrown(() => server.remove(DEVICE_USER, 'r', { commandId: 'k2', expectedVersion: 4 })).code,
    ).toBe('NOT_FOUND');
  });

  it('a refused write leaves no claim, and the forced refusal is FORBIDDEN', () => {
    const { server } = seeded();
    server.refuseNext = true;
    expect(
      thrown(() =>
        server.update(DEVICE_USER, 'r', {
          commandId: 'k1',
          expectedVersion: 1,
          values: { a: 'm' },
        }),
      ),
    ).toMatchObject({
      code: 'FORBIDDEN',
      status: 403,
    });
    expect(
      server.update(DEVICE_USER, 'r', { commandId: 'k1', expectedVersion: 1, values: { a: 'm' } })
        .version,
    ).toBe(2);
    const log: Application[] = server.log;
    expect(log.map((a) => a.commandId)).toEqual([null, 'k1']);
  });
});

describe('the reference model (Q21.11)', () => {
  it('no command applied twice, no change lost or reordered, rows as the model says, every clash a conflict', {
    timeout: 60_000,
  }, async () => {
    const only = process.env.OFFLINE_MODEL_SEED;
    const seeds =
      only !== undefined && only !== ''
        ? [Number(only)]
        : Array.from({ length: SEQUENCES }, (_, i) => i);
    const counts = emptyCounts();
    const failures: string[] = [];
    for (const seed of seeds) {
      const failure = await runSequence(seed, counts);
      if (failure) failures.push(failure);
    }
    const line =
      `offline model: ${counts.sequences} sequences, ${counts.divergences} divergences, ` +
      `lost=${counts.lost}, timeouts=${counts.timeouts}, restarts=${counts.restarts}, ` +
      `old=${counts.old}, conflicts=${counts.conflicts}, nofields=${counts.nofields}, ` +
      `referenced=${counts.referenced}, refs=${counts.refs}, verifies=${counts.verifies}`;
    console.log(line);
    expect(failures.slice(0, 3).join('\n\n'), `${failures.length} sequences diverged`).toBe('');
    if (seeds.length === 1) return;
    expect(counts.sequences).toBe(SEQUENCES);
    for (const [kind, least] of Object.entries(MINIMUM)) {
      expect(
        counts[kind as keyof typeof MINIMUM],
        `${kind} happened too rarely`,
      ).toBeGreaterThanOrEqual(least);
    }
  });
});
