// The mode, the limits and the switch of a kind as a process knows them (TAB3S03b): how often they
// are read, how old an answer says it is, what a failed read leaves, whose row decides, and when a
// list is complete. The clock and the reads are seams here; the last part reads the database.
import type { ExperimentPolicyRow } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { ENGINE_LIMITS, type LimitSpec } from '@erp/experiment-rules';
import { settleReports } from '@erp/jobs';
import { resetReportThrottle } from '@erp/jobs/testing';
import {
  defineTestKind,
  limitsOf,
  openTests,
  policyFrom,
  policyOf,
  type TestKind,
  tenantOff,
  testKinds,
} from '@erp/server/experiments';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeTestKindForTests } from '../../src/experiments/kinds.ts';
import { openSeamForTests } from '../../src/experiments/open.ts';
import { policySeamForTests } from '../../src/experiments/policy.ts';
import { standIns } from './stand-in-kinds.ts';

const T0 = Date.parse('2026-12-23T10:00:00.000Z');
const iso = (after: number) => new Date(T0 + after).toISOString();

const discount: LimitSpec = {
  code: 'discount.most',
  kind: 'never',
  act: 'show',
  fact: 'discount',
  op: 'at_most',
  value: { staff: true, type: 'number', min: 0, max: 100, suggested: 20 },
};
const floor: LimitSpec = {
  code: 'price.floor',
  kind: 'never',
  act: 'show',
  fact: 'price',
  op: 'at_least',
  value: { staff: true, type: 'number', per: 'currency' },
};
/** What staff write for the two limits of the engine. */
const ENGINE_VALUES = { test_share_most: 1_000, tests_at_once_most: 2 };

/** A kind that watches itself, so that its own limits are its whole list. */
const define = (name: string, over: Partial<TestKind> = {}): string =>
  defineTestKind({
    ...standIns().platform,
    key: `policy_test.${name}`,
    watchedBy: 'kind',
    limits: [discount],
    ...over,
  }).key;

const row = (kind: string, over: Partial<ExperimentPolicyRow> = {}): ExperimentPolicyRow => ({
  kind,
  mode: null,
  limits: {},
  limitsRev: 0,
  confirmed: false,
  rev: 1,
  ...over,
});
/** The row of a kind whose list staff saved and confirmed. */
const saved = (kind: string, over: Partial<ExperimentPolicyRow> = {}) =>
  row(kind, { limits: { 'discount.most': 20 }, limitsRev: 4, confirmed: true, rev: 6, ...over });

/** The clock of the seam. */
let now = T0;
/** What is stored: rows by kind, and the scopes that are switched off. */
let stored: ExperimentPolicyRow[] = [];
let off: string[] = [];
/** The reads that were begun, in their order. */
let begun: string[] = [];
/** The reads that fail, by the start of their name. */
let failing: string[] = [];
/** While it is set, no read is answered. */
let hold: Promise<void> | null = null;
const reports: string[] = [];
let undo: () => void;

async function answer<T>(name: string, value: () => T): Promise<T> {
  begun.push(name);
  const fails = failing.some((start) => name.startsWith(start));
  await hold;
  if (fails) throw Object.assign(new Error('secret words'), { code: 'ECONNREFUSED' });
  return value();
}
const familiesAnd = (kind: string) =>
  stored.filter((r) => r.kind === kind || r.kind.startsWith('family:'));
const seams = {
  clock: () => now,
  policy: (kind: string) => answer(`policy ${kind}`, () => familiesAnd(kind)),
  off: (kind: string, tenantId: string | null) =>
    answer(`off ${kind} ${tenantId}`, () =>
      ['all', `kind:${kind}`, `tenant:${tenantId}`].some((scope) => off.includes(scope)),
    ),
};
const removeKinds = () => {
  for (const { key } of testKinds()) {
    if (/^(policy_test|automation:policy_test)/.test(key)) removeTestKindForTests(key);
  }
};

beforeEach(() => {
  now = T0;
  stored = [];
  off = [];
  begun = [];
  failing = [];
  hold = null;
  reports.length = 0;
  resetReportThrottle();
  vi.stubEnv('SENTRY_DSN', 'https://key@sentry.invalid/1');
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    reports.push(init.body);
    return new Response();
  });
  undo = policySeamForTests(seams);
});
afterEach(() => {
  undo();
  removeKinds();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('policyOf', () => {
  it('makes one read for 50 callers at once, and none for 10 seconds', async () => {
    const kind = define('one');
    stored = [saved(kind, { mode: 'ai_applies' })];
    let release = () => {};
    hold = new Promise((resolve) => {
      release = resolve;
    });
    const callers = Array.from({ length: 50 }, () => policyOf(kind));
    // And for one who comes while it runs.
    now += 5_000;
    callers.push(policyOf(kind));
    release();
    const expected = {
      mode: 'ai_applies',
      limits: { rev: 4, values: { 'discount.most': 20 }, complete: true },
      off: false,
      // The time the read began, not when it ended.
      readAt: iso(0),
    };
    for (const policy of await Promise.all(callers)) expect(policy).toEqual(expected);
    expect(begun).toEqual([`policy ${kind}`, `off ${kind} null`]);

    stored = [];
    off = [`kind:${kind}`];
    now = T0 + 9_999;
    expect(await policyOf(kind)).toEqual(expected);
    expect(begun).toHaveLength(2);
    now = T0 + 10_000;
    expect(await policyOf(kind)).toEqual({
      mode: 'staff_first',
      limits: { rev: 0, values: {}, complete: false },
      off: true,
      readAt: iso(10_000),
    });
    expect(begun).toHaveLength(4);
  });

  it('answers a frozen policy with frozen values', async () => {
    const kind = define('frozen');
    stored = [saved(kind)];
    const policy = await policyOf(kind);
    for (const part of [policy, policy.limits, policy.limits.values]) {
      expect(Object.isFrozen(part)).toBe(true);
    }
  });

  it('keeps the old answer and its readAt when a read fails, and tries again at the next call', async () => {
    const kind = define('failing');
    stored = [saved(kind, { mode: 'ai_applies' })];
    const old = await policyOf(kind);
    stored = [];
    failing = ['policy', 'off'];
    for (const after of [11_000, 12_000]) {
      now = T0 + after;
      expect(await policyOf(kind)).toEqual(old);
    }
    expect(old.readAt).toBe(iso(0));
    expect(begun).toHaveLength(6);
    await settleReports();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain('not read (ECONNREFUSED)');
    expect(reports[0]).not.toContain('secret words');

    failing = [];
    now = T0 + 13_000;
    expect(await policyOf(kind)).toMatchObject({ limits: { rev: 0 }, readAt: iso(13_000) });
  });

  it('says the time of the oldest read when only one of them fails', async () => {
    const kind = define('half', {
      limits: [floor],
      currencies: () => answer('currencies', () => ['EUR']),
    });
    stored = [saved(kind, { limits: { 'price.floor:EUR': 5 } })];
    expect(await policyOf(kind)).toMatchObject({ limits: { complete: true }, readAt: iso(0) });
    for (const [i, part] of ['policy', 'off', 'currencies'].entries()) {
      // All are read again but this one.
      const last = 20_000 * i;
      failing = [part];
      now = T0 + last + 10_000;
      expect((await policyOf(kind)).readAt).toBe(iso(last));
      failing = [];
      now = T0 + last + 20_000;
      expect((await policyOf(kind)).readAt).toBe(iso(last + 20_000));
    }
  });

  it('throws when a read fails without an old answer, whichever it is', async () => {
    const kind = define('nothing', {
      limits: [floor],
      currencies: () => answer('currencies', () => ['EUR']),
    });
    for (const part of ['policy', 'off', 'currencies']) {
      undo();
      undo = policySeamForTests(seams);
      failing = [part];
      await expect(policyOf(kind)).rejects.toMatchObject({ code: 'ECONNREFUSED' });
    }
    failing = [];
    expect((await policyOf(kind)).readAt).toBe(iso(0));
  });

  it('fresh reads now, is kept, and throws when its read fails, also with an old answer', async () => {
    const kind = define('fresh');
    stored = [saved(kind)];
    const old = await policyOf(kind);
    stored = [saved(kind, { limitsRev: 5 })];
    now += 1;
    const fresh = await policyOf(kind, { fresh: true });
    expect(fresh).toMatchObject({ limits: { rev: 5 }, readAt: iso(1) });
    expect(fresh).not.toEqual(old);
    expect(await policyOf(kind)).toEqual(fresh);
    for (const part of ['policy', 'off']) {
      failing = [part];
      await expect(policyOf(kind, { fresh: true })).rejects.toMatchObject({ code: 'ECONNREFUSED' });
    }
    expect((await policyOf(kind)).limits.rev).toBe(5);
  });

  it('never mixes two kinds, whichever is read first', async () => {
    const [x, y] = [define('x'), define('y')];
    stored = [saved(x, { mode: 'ai_applies', limitsRev: 7 }), row(y, { mode: 'ai_applies' })];
    off = [`kind:${y}`];
    const [ofX, ofY] = await Promise.all([policyOf(x), policyOf(y)]);
    expect(ofX).toMatchObject({
      mode: 'ai_applies',
      limits: { rev: 7, complete: true },
      off: false,
    });
    expect(ofY).toMatchObject({ mode: 'staff_first', limits: { rev: 0, complete: false } });
    expect(ofY.off).toBe(true);
    expect(await policyOf(x)).toEqual(ofX);
    failing = ['policy'];
    now += 10_000;
    expect((await policyOf(y)).limits).toEqual(ofY.limits);
    await expect(policyOf(define('z'))).rejects.toMatchObject({ code: 'ECONNREFUSED' });
  });

  it('asks for the currencies only when a limit is per currency, on the platform', async () => {
    const asked: unknown[] = [];
    const currencies = async (read: unknown) => {
      asked.push(read);
      return ['EUR'];
    };
    await policyOf(define('plain', { currencies }));
    expect(asked).toHaveLength(0);
    const kind = define('per_currency', { limits: [floor], currencies });
    await Promise.all([policyOf(kind), policyOf(kind)]);
    expect(asked).toEqual([expect.objectContaining({ scope: 'platform' })]);
  });

  it('is incomplete as soon as a currency comes into use', async () => {
    let inUse = ['EUR'];
    const kind = define('new_currency', { limits: [floor], currencies: async () => inUse });
    stored = [saved(kind, { mode: 'ai_applies', limits: { 'price.floor:EUR': 500 } })];
    expect(await policyOf(kind)).toMatchObject({ mode: 'ai_applies', limits: { complete: true } });
    inUse = ['EUR', 'USD'];
    now += 9_999;
    expect((await policyOf(kind)).limits.complete).toBe(true);
    expect(await policyOf(kind, { fresh: true })).toMatchObject({
      mode: 'staff_first',
      limits: { rev: 4, complete: false },
    });
    stored = [saved(kind, { limits: { 'price.floor:EUR': 500, 'price.floor:USD': 600 } })];
    now += 10_000;
    expect((await policyOf(kind)).limits.complete).toBe(true);
  });

  it('reads the row of the followed kind once, for both', async () => {
    const leader = define('leader', { limits: [] });
    const follower = define('follower', { follows: leader });
    stored = [saved(leader, { mode: 'ai_applies', limitsRev: 9 }), saved(follower)];
    const policy = await policyOf(follower);
    expect(policy).toMatchObject({ mode: 'ai_applies', limits: { rev: 4, complete: true } });
    await policyOf(leader);
    expect(begun.filter((name) => name.startsWith('policy'))).toEqual([
      `policy ${follower}`,
      `policy ${leader}`,
    ]);
    // The mode is as old as the row it is from.
    failing = [`policy ${leader}`];
    now += 10_000;
    expect((await policyOf(follower)).readAt).toBe(iso(0));
  });
});

describe('tenantOff', () => {
  const [x, y] = [newId(), newId()];

  it('is kept by kind and tenant, and never mixes two of them', async () => {
    const [k, l] = [define('k'), define('l')];
    off = [`tenant:${x}`, `kind:${l}`];
    const ask = async () =>
      (await Promise.all([tenantOff(k, x), tenantOff(k, y), tenantOff(l, x), tenantOff(l, y)])).map(
        (a) => a.off,
      );
    expect(await ask()).toEqual([true, false, true, true]);
    expect((await policyOf(k)).off).toBe(false);
    const reads = begun.length;
    off = [];
    now += 9_999;
    expect(await ask()).toEqual([true, false, true, true]);
    expect(await tenantOff(k, x.toUpperCase())).toEqual({ off: true, readAt: iso(0) });
    expect(begun).toHaveLength(reads);
    now += 1;
    expect(await ask()).toEqual([false, false, false, false]);
    off = ['all'];
    now += 10_000;
    expect(await ask()).toEqual([true, true, true, true]);
  });

  it('makes one read for 50 callers at once', async () => {
    const answers = await Promise.all(Array.from({ length: 50 }, () => tenantOff('any.kind', x)));
    expect(new Set(answers).size).toBe(1);
    expect(begun).toEqual([`off any.kind ${x}`]);
  });

  it('keeps the old answer when a read fails; fresh, and a pair without one, throw', async () => {
    off = [`tenant:${x}`];
    await tenantOff('any.kind', x);
    off = [];
    failing = ['off'];
    now += 10_000;
    expect(await tenantOff('any.kind', x)).toEqual({ off: true, readAt: iso(0) });
    const refused = { code: 'ECONNREFUSED' };
    await expect(tenantOff('any.kind', x, { fresh: true })).rejects.toMatchObject(refused);
    await expect(tenantOff('any.kind', y)).rejects.toMatchObject(refused);
    failing = [];
    expect(await tenantOff('any.kind', x, { fresh: true })).toMatchObject({ off: false });
  });

  it('keeps at most 1,000 pairs, the one asked for longest ago goes', async () => {
    const ids = Array.from({ length: 1_001 }, () => newId());
    const reads = async (id: string | undefined) => {
      const before = begun.length;
      await tenantOff('any.kind', id as string);
      return begun.length - before;
    };
    for (const id of ids.slice(0, 1_000)) await reads(id);
    expect(await reads(ids[0])).toBe(0);
    expect(await reads(ids[1_000])).toBe(1);
    expect(await reads(ids[0])).toBe(0);
    expect(await reads(ids[1])).toBe(1);
  });
});

describe('the seams of open.ts and policy.ts', () => {
  it('share the clock, forget together and are undone together', async () => {
    const kind = define('seam');
    const undoOpen = openSeamForTests({ platform: async () => [] });
    now += 500;
    expect((await openTests()).readAt).toBe(iso(500));
    expect((await policyOf(kind)).readAt).toBe(iso(500));
    now += 1;
    openSeamForTests({ platform: async () => [] });
    expect((await policyOf(kind)).readAt).toBe(iso(501));
    const reads = begun.length;
    undoOpen();
    // The real reads and the real clock again, for both.
    const before = Date.now();
    for (const { readAt } of [await openTests(), await policyOf(kind)]) {
      expect(Date.parse(readAt)).toBeGreaterThanOrEqual(before);
    }
    expect(begun).toHaveLength(reads);
  });
});

describe('limitsOf', () => {
  it('adds the two limits of the engine unless the kind watches itself', () => {
    const kind = { ...standIns().platform, limits: [discount] };
    expect(limitsOf({ ...kind, watchedBy: 'engine' })).toEqual([discount, ...ENGINE_LIMITS]);
    expect(limitsOf({ ...kind, watchedBy: 'kind' })).toEqual([discount]);
  });
});

describe('policyFrom', () => {
  const none = { mode: 'staff_first', limits: { rev: 0, values: {}, complete: false } };

  it('reads a row that only a lock made like no row, of a kind and of a family', () => {
    const kind = define('locked', { limits: [] });
    expect(policyFrom(kind, [], [])).toEqual(none);
    const full = { mode: 'ai_applies' as const, limits: { x: 1 }, limitsRev: 3, confirmed: true };
    expect(policyFrom(kind, [row(kind, { rev: 0 })], [])).toEqual(none);
    expect(policyFrom(kind, [row(kind, { ...full, rev: 0 })], [])).toEqual(none);
    const family = row('family:text', { mode: 'ai_applies', rev: 0 });
    expect(policyFrom(kind, [family, saved(kind)], []).mode).toBe('staff_first');
    expect(policyFrom(kind, [{ ...family, rev: 1 }, saved(kind)], []).mode).toBe('ai_applies');
  });

  it('takes the own mode before the one of the own family, and no mode with an incomplete list', () => {
    const kind = define('modes');
    const families = [
      row('family:price', { mode: 'staff_first' }),
      row('family:text', { mode: 'ai_applies' }),
    ];
    const modeOf = (own: ExperimentPolicyRow) => policyFrom(kind, [...families, own], []).mode;
    expect(modeOf(saved(kind))).toBe('ai_applies');
    expect(modeOf(saved(kind, { mode: 'staff_first' }))).toBe('staff_first');
    expect(modeOf(saved(kind, { mode: 'ai_applies', confirmed: false }))).toBe('staff_first');
    expect(modeOf(saved(kind, { mode: 'ai_applies', limits: {} }))).toBe('staff_first');
    expect(modeOf(saved('policy_test.another', { mode: 'ai_applies' }))).toBe('staff_first');
  });

  it('needs the two values of the engine for a kind the engine watches, not for another', () => {
    const watched = define('watched', { watchedBy: 'engine' });
    const alone = define('alone');
    const complete = (kind: string, values = {}) =>
      policyFrom(kind, [saved(kind, { limits: { 'discount.most': 20, ...values } })], []).limits;
    expect(complete(watched).complete).toBe(false);
    // What staff did not write is not filled in.
    expect(complete(watched).values).toEqual({ 'discount.most': 20 });
    expect(complete(watched, { test_share_most: 1_000 }).complete).toBe(false);
    expect(complete(watched, ENGINE_VALUES).complete).toBe(true);
    expect(complete(alone).complete).toBe(true);
  });

  it('is incomplete with a limit per currency while no currency is known', () => {
    const kind = define('no_currency', { limits: [floor] });
    const rows = [saved(kind, { limits: { 'price.floor:EUR': 500, 'price.floor': 500 } })];
    expect(policyFrom(kind, rows, []).limits.complete).toBe(false);
    expect(policyFrom(kind, rows, ['EUR']).limits.complete).toBe(true);
  });

  describe('follows', () => {
    const ai = { mode: 'ai_applies' as const };

    it('in a chain takes the mode and the family of the last kind, the list of its own', () => {
      const last = define('last', { family: 'offer' });
      const middle = define('middle', { family: 'price', follows: last });
      const first = define('first', { follows: middle });
      const modeOf = (...rows: ExperimentPolicyRow[]) =>
        policyFrom(first, [saved(first, { mode: 'staff_first' }), ...rows], []).mode;
      // The list of the last kind is not confirmed: that is its own affair.
      expect(modeOf(row(last, ai))).toBe('ai_applies');
      expect(modeOf(row(middle, ai))).toBe('staff_first');
      expect(modeOf(row('family:offer', ai))).toBe('ai_applies');
      expect(modeOf(row('family:price', ai), row('family:text', ai))).toBe('staff_first');
      const unsaved = [row(first, ai), saved(last, ai)];
      expect(policyFrom(first, unsaved, [])).toMatchObject({
        mode: 'staff_first',
        limits: { rev: 0, complete: false },
      });
    });

    it('in a circle ends at staff_first', async () => {
      const [x, y] = ['policy_test.circle_x', 'policy_test.circle_y'];
      define('circle_x', { follows: y });
      define('circle_y', { follows: x });
      const itself = define('itself', { follows: 'policy_test.itself' });
      const into = define('into', { follows: x });
      stored = [
        ...[x, y, itself, into].map((kind) => saved(kind, ai)),
        row('family:text', ai),
        row('family:automation', ai),
      ];
      for (const kind of [x, y, itself, into]) {
        expect(await policyOf(kind)).toMatchObject({
          mode: 'staff_first',
          limits: { complete: true },
        });
      }
    });

    it('an automation, registered or not, is of the family automation', () => {
      const key = 'automation:policy_test.reply';
      const kind = define('reply', { follows: key });
      const modeOf = (...rows: ExperimentPolicyRow[]) =>
        policyFrom(kind, [saved(kind), ...rows], []).mode;
      const check = () => {
        // The default of an automation.
        expect(modeOf()).toBe('ai_applies');
        expect(modeOf(row(key, { mode: 'staff_first' }))).toBe('staff_first');
        expect(modeOf(row('family:automation', { mode: 'staff_first' }))).toBe('staff_first');
        expect(modeOf(row('family:text', { mode: 'staff_first' }))).toBe('ai_applies');
        expect(policyFrom(kind, [row(key, ai)], []).mode).toBe('staff_first');
      };
      check();
      define('', { key, family: 'automation' });
      check();
    });

    it('any other kind that is not registered: its stored mode, else staff_first', () => {
      const gone = 'policy_test.gone';
      const kind = define('lost', { follows: gone });
      // Of the family automation, whose default is the other mode.
      const automation = define('lost_too', { follows: gone, family: 'automation' });
      for (const lost of [kind, automation]) {
        const modeOf = (...rows: ExperimentPolicyRow[]) =>
          policyFrom(lost, [saved(lost, ai), ...rows], []);
        expect(modeOf(row(gone, ai))).toMatchObject({
          mode: 'ai_applies',
          limits: { complete: true },
        });
        expect(modeOf(row(gone, { mode: 'staff_first' })).mode).toBe('staff_first');
        // Nobody can say its family, so no family decides.
        const families = [row('family:text', ai), row('family:automation', ai)];
        expect(modeOf(saved(gone), ...families)).toMatchObject({
          mode: 'staff_first',
          limits: { complete: true },
        });
        expect(modeOf(row(gone, { ...ai, rev: 0 })).mode).toBe('staff_first');
      }
    });
  });

  it('a kind that is not registered is staff_first and incomplete, an automation too', () => {
    for (const kind of ['policy_test.unknown', 'automation:policy_test.unknown']) {
      expect(policyFrom(kind, [saved(kind, { mode: 'ai_applies' })], [])).toMatchObject({
        mode: 'staff_first',
        limits: { rev: 4, complete: false },
      });
    }
  });
});

describe('from the database', () => {
  const sql = (text: string, params: unknown[]) =>
    withConn('migrator', 'platform', (c) => c.query(text, params));

  it('the stored row and the switches of the kind and of one tenant', async () => {
    undo();
    const kind = define(newId().replaceAll('-', ''), {
      watchedBy: 'engine',
      limits: [floor],
      currencies: async () => ['EUR'],
    });
    const [tenant, other] = [newId(), newId()];
    const scopes = [`kind:${kind}`, `tenant:${tenant}`];
    const values = { ...ENGINE_VALUES, 'price.floor:EUR': 500 };
    const put = (scope: string, tenantId: string | null) =>
      sql(
        `insert into platform.experiment_switches (scope, tenant_id, off, reason, set_by)
         values ($1, $2::uuid, true, 'a software test', $3::uuid)`,
        [scope, tenantId, newId()],
      );
    try {
      expect((await policyOf(kind)).limits).toEqual({ rev: 0, values: {}, complete: false });
      await sql(
        `insert into platform.experiment_kinds
           (kind, mode, limits, limits_rev, confirmed_at, confirmed_by, rev)
         values ($1, 'ai_applies', $2::jsonb, 1, now(), $3::uuid, 2)`,
        [kind, JSON.stringify(values), newId()],
      );
      expect((await policyOf(kind)).limits.rev).toBe(0);
      const before = Date.now();
      const policy = await policyOf(kind, { fresh: true });
      expect(policy).toMatchObject({
        mode: 'ai_applies',
        limits: { rev: 1, values, complete: true },
        off: false,
      });
      expect(Date.parse(policy.readAt)).toBeGreaterThanOrEqual(before);

      await put(`tenant:${tenant}`, tenant);
      expect((await tenantOff(kind, tenant)).off).toBe(true);
      expect((await tenantOff(kind, other)).off).toBe(false);
      expect((await policyOf(kind, { fresh: true })).off).toBe(false);
      await put(`kind:${kind}`, null);
      expect((await policyOf(kind, { fresh: true })).off).toBe(true);
      expect((await tenantOff(kind, other, { fresh: true })).off).toBe(true);
    } finally {
      await sql('delete from platform.experiment_kinds where kind = $1', [kind]);
      await sql('delete from platform.experiment_switches where scope = any($1::text[])', [scopes]);
    }
  });
});
