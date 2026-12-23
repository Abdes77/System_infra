// What the step `recheck` does to an open test when staff saved a new list, told to both homes: the
// platform's step (packages/server-admin/test/experiments/recheck.test.ts) and a tenant's.
import type { Scope } from '@erp/experiments';
import { settleReports } from '@erp/jobs';
import { resetReportThrottle } from '@erp/jobs/testing';
import { openTestOf, type TestRow } from '@erp/server/experiments';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeTestKindForTests, type TestKind } from '../../src/experiments/kinds.ts';
import { priced, pricedKind, saveList, touchesOf } from './priced-kinds.ts';

export interface RecheckTeller {
  scope: Scope;
  /** Stores a test that has run for an hour. */
  plant(over: Partial<TestRow>): Promise<string>;
  read(id: string): Promise<TestRow>;
  /** Without the first, by which it was planted. */
  events(
    id: string,
  ): Promise<readonly { event: string; origin: string; detail: Record<string, unknown> }[]>;
  /** One run over the tests of these kinds; whether it says that something failed. */
  run(kinds: readonly string[], now?: Date): Promise<{ failed: boolean }>;
  /** Somebody else ends the test. */
  stop(id: string): Promise<unknown>;
  /** A limit refuses an act of `c` and somebody reports it. */
  touch(test: TestRow): Promise<unknown>;
  /** Runs `fn` in a process that dies before the second write of a transaction. */
  killed(fn: () => Promise<unknown>): Promise<void>;
}

const CHEAP = { price: 700 };
const THREE = { a: 6_000, b: 2_500, c: 1_500 };
const stageOf = (shares: Record<string, number>) => [
  { no: 1, from: new Date(Date.now() - 3_600_000).toISOString(), shares },
];

export function tellRecheck(home: () => RecheckTeller): void {
  const reports: string[] = [];
  beforeEach(() => {
    reports.length = 0;
    resetReportThrottle();
    vi.stubEnv('SENTRY_DSN', 'https://key@sentry.invalid/1');
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      reports.push(init.body);
      return new Response();
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  /** A kind with a list that every version keeps, and a test of it that was checked against it. */
  async function checked(
    over: Partial<TestRow> = {},
    kind = pricedKind(home().scope),
  ): Promise<{ kind: string; id: string; limitsRev: number }> {
    const limitsRev = await saveList(kind, { price_floor: 500 });
    const id = await home().plant({
      kind,
      limitsRev,
      versions: priced({}, CHEAP, {}),
      stages: stageOf(THREE),
      ...over,
    });
    return { kind, id, limitsRev };
  }
  const WATCHING: Partial<TestRow> = {
    state: 'watching',
    winner: 'b',
    stages: stageOf({ a: 1_000, b: 9_000, c: 0 }),
  };

  it('a list that breaks b and not c: b is out, a has its share, and the revision stands with it', async () => {
    const { kind, id } = await checked();
    const before = await home().read(id);
    const limitsRev = await saveList(kind, { price_floor: 800 });
    const now = new Date();
    await home().run([kind], now);

    const at = now.toISOString();
    expect(await home().read(id)).toEqual({
      ...before,
      versions: before.versions.map((v) =>
        v.key === 'b' ? { ...v, droppedAt: at, dropCode: 'price_floor' } : v,
      ),
      stages: [...before.stages, { no: 2, from: at, shares: { a: 8_500, b: 0, c: 1_500 } }],
      limitsRev,
      rev: 4,
      updatedAt: at,
    });
    expect(await home().events(id)).toMatchObject([
      {
        event: 'dropped',
        origin: 'watch',
        detail: { rev: 3, stage: 2, version: 'b', code: 'price_floor' },
      },
      { event: 'rechecked', origin: 'watch', detail: { rev: 4, limitsRev, dropped: ['b'] } },
    ]);
    // It was no act.
    expect(await touchesOf(kind)).toEqual([]);
    await home().run([kind]);
    expect((await home().read(id)).rev).toBe(4);
  });

  it('a list that breaks two versions, one by a counted limit: both are out in one go', async () => {
    const { kind, id } = await checked({ versions: priced({}, CHEAP, { discount: 40 }) });
    await saveList(kind, { price_floor: 800, discount_most: 30 });
    await home().run([kind]);
    const { versions, stages, rev } = await home().read(id);
    expect(versions.map((v) => v.dropCode)).toEqual([null, 'price_floor', 'discount_most']);
    expect(stages.map(({ no, shares }) => [no, shares])).toEqual([
      [1, THREE],
      [2, { a: 8_500, b: 0, c: 1_500 }],
      [3, { a: 10_000, b: 0, c: 0 }],
    ]);
    expect(rev).toBe(5);
  });

  it('a list that breaks nothing changes the revision and nothing else', async () => {
    const { kind, id } = await checked();
    const before = await home().read(id);
    const limitsRev = await saveList(kind, { price_floor: 700 });
    const now = new Date();
    await home().run([kind], now);
    const updatedAt = now.toISOString();
    expect(await home().read(id)).toEqual({ ...before, limitsRev, rev: 3, updatedAt });
    expect(await home().events(id)).toMatchObject([
      { event: 'rechecked', detail: { rev: 3, limitsRev, dropped: [] } },
    ]);
  });

  it('a missing fact or value drops nothing, and a dropped version is not asked about', async () => {
    const asked: string[] = [];
    const facts: TestKind['facts'] = async (_read, { ref }) => {
      asked.push(ref);
      return {};
    };
    const kind = pricedKind(home().scope, { facts });
    const versions = priced({}, CHEAP, CHEAP);
    const out = { droppedAt: new Date().toISOString(), dropCode: 'shares' };
    const { id } = await checked(
      { versions: versions.map((v) => (v.key === 'c' ? { ...v, ...out } : v)) },
      kind,
    );
    const limitsRev = await saveList(kind, {});
    await home().run([kind]);
    const row = await home().read(id);
    expect(row).toMatchObject({ limitsRev, rev: 3 });
    expect(row.versions.map((v) => v.dropCode)).toEqual([null, null, 'shares']);
    expect(asked).toEqual(['ref-0', 'ref-1']);
  });

  it('a list saved again while the run checks: the test keeps the older revision, the next run goes on', async () => {
    let meanwhile = async () => {};
    const kind = pricedKind(home().scope, {
      facts: async (_read, { content }) => {
        await meanwhile();
        return content as Record<string, number>;
      },
    });
    const { id } = await checked({}, kind);
    const limitsRev = await saveList(kind, { price_floor: 600 });
    meanwhile = async () => {
      meanwhile = async () => {};
      await saveList(kind, { price_floor: 800 });
    };
    await home().run([kind]);
    const row = await home().read(id);
    expect(row).toMatchObject({ limitsRev, rev: 3 });
    expect(row.versions[1]?.dropCode).toBeNull();
    await home().run([kind]);
    const after = await home().read(id);
    expect(after.limitsRev).toBe(limitsRev + 1);
    expect(after.versions[1]?.dropCode).toBe('price_floor');
  });

  it('a winner that is watched has to go back, for the first code, and is not dropped', async () => {
    const { kind, id } = await checked({ ...WATCHING, versions: priced({}, { discount: 40 }, {}) });
    const before = await home().read(id);
    const limitsRev = await saveList(kind, { price_floor: 500, discount_most: 30 });
    await home().run([kind]);
    const after = await home().read(id);
    const { versions, stages } = before;
    expect(after).toMatchObject({ state: 'watching', returnWanted: 'discount_most', limitsRev });
    expect(after).toMatchObject({ versions, stages, rev: 4 });
    expect(await home().events(id)).toMatchObject([
      {
        event: 'return_wanted',
        origin: 'watch',
        detail: { rev: 3, version: 'b', code: 'discount_most' },
      },
      { event: 'rechecked', detail: { rev: 4, limitsRev, dropped: [] } },
    ]);

    // The next list breaks all three: the first code stays, and `c`, whom nobody is given any more, is out.
    await saveList(kind, { price_floor: 2_000, discount_most: 30 });
    await home().run([kind]);
    const last = await home().read(id);
    expect(last).toMatchObject({
      state: 'watching',
      returnWanted: 'discount_most',
      limitsRev: limitsRev + 1,
      rev: 6,
    });
    expect(last.versions.map((v) => v.dropCode)).toEqual([null, null, 'price_floor']);
    expect(last.stages.at(-1)?.shares).toEqual({ a: 1_000, b: 9_000, c: 0 });
  });

  it('a winner that waits for staff is out, and the test goes on waiting', async () => {
    const { kind, id } = await checked({ state: 'waits', winner: 'b' });
    await saveList(kind, { price_floor: 800 });
    await home().run([kind]);
    const row = await home().read(id);
    expect(row).toMatchObject({ state: 'waits', winner: 'b', returnWanted: null });
    expect(row.versions[1]?.dropCode).toBe('price_floor');
  });

  it('a waived code that got a value: whoever breaks it is out, whoever is in use is only counted', async () => {
    const versions = priced({ price: 100 }, { price: 200 }, {});
    const waived = ['price_floor'];
    const kind = pricedKind(home().scope);
    await saveList(kind, {});
    const plant = () =>
      home().plant({ kind, versions, waived, limitsRev: 1, stages: stageOf(THREE) });
    const id = await plant();
    // Another value was saved; the code is waived still.
    await saveList(kind, { discount_most: 30 });
    await home().run([kind]);
    expect((await home().read(id)).versions.map((v) => v.dropCode)).toEqual([null, null, null]);
    expect(await touchesOf(kind)).toEqual([]);

    const limitsRev = await saveList(kind, { discount_most: 30, price_floor: 500 });
    await home().run([kind]);
    const row = await home().read(id);
    expect(row.versions.map((v) => v.dropCode)).toEqual([null, 'price_floor', null]);
    expect(row.limitsRev).toBe(limitsRev);
    expect(await touchesOf(kind)).toMatchObject([
      { testId: id, version: 'a', code: 'price_floor', n: 1 },
    ]);
  });

  it('a kind this process does not know: its tests stay as they are, reported once, until it does', async () => {
    const { kind, id } = await checked();
    const before = await home().read(id);
    await saveList(kind, { price_floor: 800 });
    removeTestKindForTests(kind);
    for (let i = 0; i < 2; i += 1) {
      expect(await home().run([kind])).toEqual({ failed: false });
    }
    await settleReports();
    expect(reports.filter((report) => report.includes(kind))).toHaveLength(1);
    expect(await home().read(id)).toEqual(before);
    pricedKind(home().scope, { key: kind });
    await home().run([kind]);
    expect((await home().read(id)).versions[1]?.dropCode).toBe('price_floor');
  });

  it.each<[string, TestKind['facts']]>([
    ['throws', () => Promise.reject(new Error('the words of a customer'))],
    ['never answers', () => new Promise(() => {})],
  ])('a kind whose facts %s holds up its own tests and no others', async (_what, facts) => {
    // The first in the order of the kinds.
    const key = `aaa.${Math.random().toString(36).slice(2)}`;
    const bad = await checked({}, pricedKind(home().scope, { key, facts }));
    const good = await checked();
    for (const { kind } of [bad, good]) await saveList(kind, { price_floor: 800 });
    const kinds = [bad.kind, good.kind];
    expect(await home().run(kinds)).toEqual({ failed: true });
    expect(await home().read(bad.id)).toMatchObject({ limitsRev: bad.limitsRev, rev: 2 });
    expect((await home().read(good.id)).versions[1]?.dropCode).toBe('price_floor');
    await settleReports();
    expect(reports.join()).not.toContain('customer');
  });

  describe('a test that moves while the run looks at it', () => {
    /** `meanwhile` happens once, while the facts are read. */
    async function moving(meanwhile: (id: string) => Promise<unknown>) {
      let id = '';
      let is = false;
      const kind = pricedKind(home().scope, {
        facts: async (_read, { content }) => {
          if (!is) {
            is = true;
            await meanwhile(id);
          }
          return content as Record<string, number>;
        },
      });
      const test = await checked({}, kind);
      id = test.id;
      await saveList(kind, { price_floor: 800 });
      expect(await home().run([kind])).toEqual({ failed: false });
      return test;
    }

    it('and ended stays ended', async () => {
      const { id, kind, limitsRev } = await moving((test) => home().stop(test));
      await home().run([kind]);
      const row = await home().read(id);
      expect(row).toMatchObject({ state: 'ended', limitsRev, rev: 3 });
      expect(row.versions[1]?.dropCode).toBeNull();
    });

    it('and lost another version is left to the next run', async () => {
      const { id, kind, limitsRev } = await moving(async (test) =>
        home().touch(await home().read(test)),
      );
      const row = await home().read(id);
      expect(row).toMatchObject({ limitsRev, rev: 3 });
      expect(row.versions.map((v) => v.dropCode)).toEqual([null, null, 'reported']);
      await home().run([kind]);
      const after = await home().read(id);
      expect(after.limitsRev).toBe(limitsRev + 1);
      expect(after.versions.map((v) => v.dropCode)).toEqual([null, 'price_floor', 'reported']);
      expect(after.stages.at(-1)?.shares).toEqual({ a: 10_000, b: 0, c: 0 });
    });
  });

  it('two runs at once check each test once', async () => {
    const { kind, id } = await checked({ versions: priced({ price: 100 }, CHEAP, {}) });
    const tests = [id];
    for (let i = 0; i < 4; i += 1) {
      tests.push(await home().plant({ kind, limitsRev: 1, versions: priced({}, CHEAP) }));
    }
    await saveList(kind, { price_floor: 800 });
    const both = await Promise.all([home().run([kind]), home().run([kind])]);
    expect(both).toEqual([{ failed: false }, { failed: false }]);
    for (const test of tests) {
      const names = (await home().events(test)).map(({ event }) => event);
      expect(names).toEqual(['dropped', 'rechecked']);
    }
    expect(await touchesOf(kind)).toMatchObject([{ testId: id, version: 'a', n: 1 }]);
  });

  it('beside a stop, a touch and another run: one order or another, never a mix', async () => {
    const kind = pricedKind(home().scope);
    for (let round = 0; round < 8; round += 1) {
      const { id } = await checked({}, kind);
      await saveList(kind, { price_floor: 800 });
      const row = await home().read(id);
      const all = await Promise.allSettled([
        home().run([kind]),
        home().touch(row),
        round % 2 === 0 ? home().stop(id) : null,
        home().run([kind]),
      ]);
      expect(all.map(({ status }) => status)).toEqual(all.map(() => 'fulfilled'));
      const { state, versions, stages, limitsRev, rev } = await home().read(id);
      const events = await home().events(id);
      const what = JSON.stringify({ state, versions, stages, events });
      expect(
        events.map(({ detail }) => detail.rev),
        what,
      ).toEqual(events.map((_, i) => i + 3));
      expect(rev, what).toBe(events.length + 2);
      expect(
        stages.map(({ no }) => no),
        what,
      ).toEqual(stages.map((_, i) => i + 1));
      for (const { shares } of stages) {
        expect(
          Object.values(shares).reduce((x, y) => x + y, 0),
          what,
        ).toBe(10_000);
      }
      // The new revision never stands on a test that still has `b`.
      const isNew = limitsRev !== row.limitsRev;
      expect(versions[1]?.droppedAt !== null, what).toBe(isNew);
      if (state !== 'ended') await home().stop(id);
    }
  });

  it('a run that is killed in the middle of a test leaves it as it was, and the next one does it all', async () => {
    const { kind, id } = await checked();
    const before = await home().read(id);
    await saveList(kind, { price_floor: 800 });
    await home().killed(() => home().run([kind]));
    expect(await home().read(id)).toEqual(before);
    expect(await home().events(id)).toEqual([]);
    await home().run([kind]);
    expect(await home().read(id)).toMatchObject({ limitsRev: 2, rev: 4 });
  });

  it('leaves alone a test that its kind watches, a draft and one that ended', async () => {
    const { kind, id } = await checked({ watchedBy: 'kind' });
    const at = new Date().toISOString();
    const over = { kind, limitsRev: 1, versions: priced({}, CHEAP) };
    const draft = { state: 'draft', startedAt: null, intakeUntil: null } as const;
    const ended = {
      state: 'ended',
      outcome: 'stopped',
      outcomeCode: 'by_hand',
      endedAt: at,
    } as const;
    const ids = [
      id,
      await home().plant({ ...over, ...draft }),
      await home().plant({ ...over, ...ended }),
    ];
    await saveList(kind, { price_floor: 800 });
    await home().run([kind]);
    for (const test of ids) {
      expect(await home().read(test)).toMatchObject({ limitsRev: 1, rev: 2 });
    }
  });
}

/** The touch of `RecheckTeller.touch`: a `never` limit refused an act of `c`. */
export const touchOfC = (test: TestRow, scope: Scope) => ({
  kind: test.kind,
  test: openTestOf(test, scope),
  key: 'c' as const,
  answer: { ok: false as const, code: 'reported', kind: 'never' as const },
});
