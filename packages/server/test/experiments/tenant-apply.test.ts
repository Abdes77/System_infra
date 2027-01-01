// A version put into use and taken back in a tenant (TAB3S08b), where no story tells it: the cases of
// the platform's apply.test.ts, and what a tenant alone has: one audit row and one outbox entry for each
// change, another tenant's tests, and the mode in a database that can be away. The things in use are
// rows of the tenant's database (tenant-things.ts), so that a change that is lost loses them too.
import { type Actor, commitChange, getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, tenantDatabases } from '@erp/db/testing';
import type { Verdict } from '@erp/experiment-rules';
import type { Goal, TestVersion, VersionKey } from '@erp/experiments';
import { settleReports } from '@erp/jobs';
import { resetReportThrottle } from '@erp/jobs/testing';
import {
  applyTenantVersion,
  type By,
  createTenantTest,
  declineTenantTest,
  ExperimentError,
  endTenantApplied,
  lockSubject,
  openTestOf,
  readTenantTest,
  registerTenantApply,
  reportTouch,
  setTenantShares,
  startTenantTest,
  stopTenantTest,
  tenantVerdictOfTest,
  undoTenantApply,
  waitTenantTest,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Call,
  putThing,
  swapFns,
  thingsOf,
} from '../../../server-admin/test/experiments/apply-kinds.ts';
import { goal, testInput } from '../../../server-admin/test/experiments/stories/input.ts';
import { withinDeadline } from '../../src/deadline.ts';
import { policyOf, policySeamForTests } from '../../src/experiments/policy.ts';
import { recheckStep } from '../../src/experiments/steps/recheck.ts';
import { setTenantVerdictsForTests } from '../../src/experiments/tenant-verdict.ts';
import { dbFaults } from './faulty-db.ts';
import { jobContext } from './job-context.ts';
import { asTenantOwner, deleteIndexRows, indexOf, waitsFor, writtenFor } from './planted-tests.ts';
import { forgetPricedKinds, pricedKind, saveList } from './priced-kinds.ts';
import {
  AI,
  actsAs,
  type Case,
  DIED,
  forgetFns,
  forgetStands,
  KIND,
  killed,
  LIST,
  loose,
  mode,
  registerFns,
  running,
  STAFF,
  type Stand,
  stand,
  thing,
  verdicts,
  WATCH,
  WINS,
  watched,
} from './tenant-things.ts';

vi.mock('@erp/db', async (importOriginal) => {
  const { faultyDb } = await import('./faulty-db.ts');
  return faultyDb(await importOriginal<typeof import('@erp/db')>());
});

// A case reads all that is written for its tenant before and after each call, beside the other files.
vi.setConfig({ testTimeout: 60_000 });

const STAFF_ID = STAFF.origin === 'staff' ? STAFF.staffId : '';
const WHO = { ai: AI, kind: KIND, staff: STAFF, watch: WATCH } as const;
type Who = keyof typeof WHO;
const STOPPED = { outcome: 'stopped', code: 'by_staff' } as const;
const APPLIED = { outcome: 'applied', code: 'stage_four' } as const;
const RETURNED = { outcome: 'returned', code: 'worse:0' } as const;
const at = (ms = 0) => new Date(Date.now() + ms).toISOString();
const ENDED = { state: 'ended', outcome: 'stopped', endedAt: at() } as const;
const WAITS = { state: 'waits', winner: 'b' } as const;

const tenants: TestTenant[] = [];
const newTenant = async (database = 'main'): Promise<TestTenant> => {
  const made = await createTestTenant({ database });
  tenants.push(made);
  return made;
};
/** The tenant of most cases: in the furthest database of the run. */
let t: TestTenant;
let undoSeam = () => {};
/** The bodies of the reports that were sent. */
const reports: string[] = [];
beforeAll(async () => {
  t = await newTenant(tenantDatabases().at(-1)?.id);
  undoSeam = setTenantVerdictsForTests(async (db, id) => {
    // As the report will do it: over the connection of the change.
    await db.read((tx) => tx.query('select 1'));
    return verdicts.get(id) ?? null;
  });
});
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
  Object.assign(dbFaults, { change: null, indexPut: null, unreadable: false });
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  undoSeam();
  await forgetStands();
  await forgetPricedKinds();
  const ids = tenants.map(({ tenantId }) => tenantId);
  await deleteIndexRows(ids);
  for (const id of ids) await purgeTenant(id);
});

const dbOf = (of = t) => getTenantDb(of.tenantId, 'admin');

// The moves of a test by its id, as `by`. `rev` left out: whatever the test has.
type Move = (one: { id: string; applyId?: string }, by: By, rev?: number) => Promise<unknown>;
const opts = (by: By, rev?: number) => ({
  ...actsAs(by)[1],
  ...(rev === undefined ? {} : { rev }),
});
const undo =
  (why: string): Move =>
  ({ applyId = '' }, by, rev) =>
    undoTenantApply(dbOf(), actsAs(by)[0], applyId, why, opts(by, rev));
const stop =
  (why: Parameters<typeof stopTenantTest>[3]): Move =>
  ({ id }, by, rev) =>
    stopTenantTest(dbOf(), actsAs(by)[0], id, why, opts(by, rev));
const end: Move = ({ id }, by, rev) => endTenantApplied(dbOf(), actsAs(by)[0], id, opts(by, rev));
const wait =
  (version: VersionKey): Move =>
  ({ id }, by, rev) =>
    waitTenantTest(dbOf(), actsAs(by)[0], id, version, opts(by, rev));
const decline: Move = ({ id }, by, rev) =>
  declineTenantTest(dbOf(), actsAs(by)[0], id, opts(by, rev));
/** Puts a version into use without a test. */
const plain = (
  { key: kind }: Stand,
  subject: string,
  version: TestVersion | VersionKey,
  by: By = STAFF,
) => {
  const input = { kind, subject, testId: null, version, reason: 'by hand', ...actsAs(by)[1] };
  return applyTenantVersion(dbOf(), actsAs(by)[0], input);
};

/** All that a call could have changed. */
const all = async (one: Case) => ({ ...(await writtenFor(t)), inUse: await one.inUse() });

async function refusal(call: Promise<unknown>): Promise<ExperimentError> {
  const [ended] = await Promise.allSettled([call]);
  if (ended.status === 'fulfilled') throw new Error('it was not refused');
  if (!(ended.reason instanceof ExperimentError)) throw ended.reason;
  return ended.reason;
}
/** The code of the refusal, once it is seen that nothing changed. */
async function refused(one: Case, call: () => Promise<unknown>): Promise<string> {
  const before = await all(one);
  const { code } = await refusal(call());
  expect(await all(one)).toEqual(before);
  return code;
}
/** `ok`, or the code of the refusal. */
const codeOf = (ended: PromiseSettledResult<unknown>): string => {
  if (ended.status === 'fulfilled') return 'ok';
  if (!(ended.reason instanceof ExperimentError)) throw ended.reason;
  return ended.reason.code;
};

/** Holds the next change before its commit, with all its locks and writes. */
function holdNext() {
  let commit = () => {};
  const released = new Promise<void>((resolve) => {
    commit = resolve;
  });
  let tell = (_pid: number) => {};
  const pid = new Promise<number>((resolve) => {
    tell = resolve;
  });
  dbFaults.change = (change) => {
    dbFaults.change = null;
    return {
      ...change,
      apply: async (tx) => {
        const result = await change.apply(tx);
        const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
        tell(own?.pid as number);
        await released;
        return result;
      },
    };
  };
  return { pid, commit };
}
/**
 * Two sessions: `first` has done all its work and holds its locks, `second` waits for one of them, then
 * `first` commits. Answers how each ended.
 */
async function inOrder(
  first: () => Promise<unknown>,
  second: () => Promise<unknown>,
): Promise<[string, string]> {
  const { pid, commit } = holdNext();
  const one = Promise.allSettled([first()]);
  const early = one.then(([ended]) => {
    throw new Error(`the first ended before it held anything: ${codeOf(ended)}`);
  });
  early.catch(() => {});
  const holder = await Promise.race([pid, early]);
  const two = Promise.allSettled([second()]);
  await waitsFor(t.target, holder);
  commit();
  return [codeOf((await one)[0]), codeOf((await two)[0])];
}

/** The guard refused an act of version `b` for a limit. */
async function touch({ id, kind }: Case, code = 'price_floor') {
  const test = await readTenantTest(dbOf(), id);
  return reportTouch(
    { scope: 'tenant', db: dbOf() },
    {
      ...{ kind: kind.key, key: 'b', test: test && openTestOf(test, 'tenant') },
      answer: { ok: false, kind: 'never', code },
    },
    new Date(),
  );
}
const recheck = () => recheckStep().run(jobContext(t.tenantId).ctx, new Date());

const amount: Goal = goal('revenue_60d', {
  ...{ measure: 'amount', capMinor: 100, uncutCapMinor: 200, uncutBaseline: 1, currency: 'EUR' },
});

describe('who may put which version into use', () => {
  const FIGURES: Record<string, Verdict | null> = {
    'no verdict': null,
    'another winner': { ...WINS, winner: 'c' },
    'a drop of this one': { ...WINS, drop: [{ key: 'b', goal: 0 }] },
    'leads that differ': { ...WINS, leadsDiffer: true },
    'this winner': WINS,
  };
  const NOT_BY_FIGURES = { ai: 'no_winner', watch: 'no_winner', staff: 'ok' } as const;
  const DIFFER = { ai: 'leads_differ', watch: 'leads_differ', kind: 'leads_differ', staff: 'ok' };
  const YES = { ai: 'ok', watch: 'ok', kind: 'ok', staff: 'ok' };
  // A kind that watches itself needs no verdict for a goal of measure `share`.
  it.each<[string, Goal['measure'], Record<Who, string>]>([
    ['no verdict', 'share', { ...NOT_BY_FIGURES, kind: 'ok' }],
    ['no verdict', 'amount', { ...NOT_BY_FIGURES, kind: 'no_winner' }],
    ['another winner', 'share', { ...NOT_BY_FIGURES, kind: 'ok' }],
    ['another winner', 'amount', { ...NOT_BY_FIGURES, kind: 'no_winner' }],
    ['a drop of this one', 'share', { ...NOT_BY_FIGURES, kind: 'no_winner' }],
    ['a drop of this one', 'amount', { ...NOT_BY_FIGURES, kind: 'no_winner' }],
    ['leads that differ', 'share', DIFFER],
    ['leads that differ', 'amount', DIFFER],
    ['this winner', 'share', YES],
    ['this winner', 'amount', YES],
  ])('with %s and a goal of measure %s', async (figures, measure, wanted) => {
    const engine = await stand(t);
    const itself = await stand(t, { watchedBy: 'kind' });
    for (const who of Object.keys(WHO) as Who[]) {
      const [kind, watchedBy] =
        who === 'kind' ? ([itself, 'kind'] as const) : ([engine, 'engine'] as const);
      const goals = [measure === 'amount' ? amount : goal('booked_14d')];
      const one = await running(t, kind, { watchedBy, goals });
      const verdict = FIGURES[figures];
      if (verdict) verdicts.set(one.id, verdict);
      else verdicts.delete(one.id);
      if (wanted[who] === 'ok') {
        await one.use(WHO[who]);
        expect(await one.inUse(), who).toBe('new');
        expect(await one.row(), who).toMatchObject({ state: 'watching', winner: 'b' });
      } else {
        expect(await refused(one, () => one.use(WHO[who])), who).toBe(wanted[who]);
      }
    }
  });

  it('a process that says nothing of itself is a kind, which needs the figures of the engine', async () => {
    const one = await running(t, await stand(t));
    const input = { kind: one.kind.key, subject: one.subject, testId: one.id, reason: 'it won' };
    const [system] = actsAs(KIND);
    const use = () => applyTenantVersion(dbOf(), system, { ...input, version: 'b' });
    verdicts.delete(one.id);
    expect(await refused(one, use)).toBe('no_winner');
    // Figures that cannot be read stop everybody but staff.
    const back = setTenantVerdictsForTests(() => Promise.reject(new Error('no figures')));
    try {
      await expect(one.use(AI)).rejects.toThrow('no figures');
      await one.use(STAFF);
    } finally {
      back();
    }
    expect((await one.row()).state).toBe('watching');
  });

  it('staff first, or a list that is not complete: staff alone', async () => {
    const first = await stand(t);
    await mode(first.key, 'staff_first');
    const empty = await stand(t, {}, false);
    await mode(empty.key, 'ai_applies');
    for (const kind of [first, empty]) {
      const one = await running(t, kind, { waived: ['price_floor', 'discount_most'] });
      for (const by of [AI, WATCH, KIND]) {
        expect(await refused(one, () => one.use(by)), by.origin).toBe('staff_first');
      }
      await one.use(STAFF);
      expect(await one.inUse()).toBe('new');
    }
    // A value nobody set holds a challenger, but for the codes its test waived.
    const held = await running(t, empty);
    expect(await refused(held, () => held.use(STAFF))).toBe('price_floor');
  });

  it('a person of the tenant does nothing of it, and does not hear whether there is such a test', async () => {
    const one = await watched(t, await stand(t));
    const person: Actor = { userId: newId(), staffId: null, requestId: 'tenant-apply' };
    const db = dbOf();
    const before = await all(one);
    for (const [id, applyId] of [
      [one.id, one.applyId],
      [newId(), newId()],
    ] as const) {
      const input = { kind: one.kind.key, subject: one.subject, reason: 'it won' };
      for (const call of [
        () => applyTenantVersion(db, person, { ...input, testId: id, version: 'b' }),
        () => applyTenantVersion(db, person, { ...input, testId: null, version: loose('new') }),
        () => undoTenantApply(db, person, applyId, 'mine'),
        () => endTenantApplied(db, person, id, { by: 'watch' }),
        () => waitTenantTest(db, person, id, 'b', { by: 'ai' }),
        () => declineTenantTest(db, person, id),
        () => stopTenantTest(db, person, id, STOPPED),
      ]) {
        await expect(call()).rejects.toMatchObject({ name: 'ForbiddenError', code: 'FORBIDDEN' });
      }
    }
    expect(await all(one)).toEqual(before);
  });

  it('staff are staff whatever `by` says', async () => {
    const one = await running(t, await stand(t));
    verdicts.delete(one.id);
    const input = { kind: one.kind.key, subject: one.subject, testId: one.id, reason: 'it won' };
    await applyTenantVersion(dbOf(), actsAs(STAFF)[0], { ...input, version: 'b', by: 'ai' });
    expect(await one.record()).toMatchObject({ by: 'staff', staff_id: STAFF_ID });
  });

  it('a dropped version is put into use by nobody', async () => {
    const engine = await stand(t);
    for (const by of [STAFF, AI, WATCH, KIND]) {
      const one = await running(t, engine);
      expect(await touch(one)).toBe('dropped');
      expect(await refused(one, () => one.use(by)), by.origin).toBe('version_dropped');
    }
    // A test watched by its kind, whose goal is a share: no figures are asked for.
    const own = await running(t, await stand(t, { watchedBy: 'kind' }), { watchedBy: 'kind' });
    verdicts.delete(own.id);
    await setTenantShares(dbOf(), actsAs(KIND)[0], own.id, { a: 8000, b: 0, c: 2000 });
    expect(await refused(own, () => own.use(KIND))).toBe('version_dropped');
  });

  it('without a test staff alone, within the limits; a missing value does not stop them', async () => {
    const kind = await stand(t);
    const one = await running(t, kind, ENDED);
    const { subject } = one;
    for (const by of [AI, KIND, WATCH]) {
      expect(await refused(one, () => plain(kind, subject, loose('new'), by))).toBe('staff_only');
    }
    kind.facts.set('cheap', { price: 100 });
    kind.facts.set('nobody', 'throws');
    const use = (version: TestVersion | VersionKey) => () => plain(kind, subject, version);
    expect(await refused(one, use(loose('cheap')))).toBe('price_floor');
    expect(await refused(one, use(loose('nobody')))).toBe('fact_missing');
    expect(await refused(one, use('b'))).toBe('invalid');
    expect(await refused(one, use(loose('r'.repeat(201))))).toBe('invalid');
    expect(await refused(one, use({ ...loose('new'), content: '\ud800' }))).toBe('invalid');

    const { applyId } = await use(loose('new'))();
    expect([await one.inUse(), (await one.row()).state]).toEqual(['new', 'ended']);
    expect(await one.record()).toMatchObject({
      ...{ id: applyId, test_id: null, version: 'new', by: 'staff', staff_id: STAFF_ID },
      ...{ reason: 'by hand', before: { ref: 'old' }, after: { ref: 'new' } },
    });

    const empty = await stand(t, {}, false);
    await putThing(empty.key, subject, 'old', t.target);
    await plain(empty, subject, loose('new'));
    expect((await thingsOf(empty.key, t.target)).get(subject)).toBe('new');
  });

  it('a list saved between the figures and the apply stops a winner that breaks it, also for staff', async () => {
    const one = await running(t, await stand(t));
    // This process keeps the list as it was.
    await policyOf(one.kind.key);
    await saveList(one.kind.key, { ...LIST, price_floor: 950 });
    for (const by of [AI, STAFF]) {
      expect(await refusal(one.use(by))).toMatchObject({
        ...{ code: 'price_floor', detail: { version: 'b' } },
      });
    }
    expect(await refused(one, () => one.use(STAFF))).toBe('price_floor');
  });

  it('refuses what is no challenger, another subject, a kind it cannot serve, and a bad reason', async () => {
    const one = await running(t, await stand(t));
    expect(await refused(one, () => one.use(STAFF, 'a'))).toBe('invalid');
    expect(await refused(one, () => one.use(STAFF, 'd'))).toBe('invalid');
    const input = {
      ...{ kind: one.kind.key, subject: one.subject, testId: one.id, version: 'b' as const },
      reason: 'it won',
    };
    const ask = (over: Partial<Parameters<typeof applyTenantVersion>[2]>) =>
      refused(one, () => applyTenantVersion(dbOf(), actsAs(STAFF)[0], { ...input, ...over }));
    expect(await ask({ subject: 'other' })).toBe('changed_since');
    expect(await ask({ testId: newId() })).toBe('not_found');
    expect(await ask({ testId: 'x' })).toBe('not_found');
    expect(await ask({ version: loose('new') })).toBe('invalid');
    expect(await ask({ kind: 'nobody.knows' })).toBe('unknown_kind');
    expect(await ask({ kind: pricedKind('platform') })).toBe('wrong_home');
    expect(await ask({ kind: pricedKind('tenant') })).toBe('no_apply');
    for (const reason of ['', '  ', 'r'.repeat(501), 'a\u0000']) {
      expect(await ask({ reason })).toBe('invalid');
    }
    expect(() => registerTenantApply(one.kind.key, swapFns(one.kind.key, []))).toThrow(
      'has its functions of an apply already',
    );
  });
});

describe('what somebody else put into use while the test ran', () => {
  it('is overwritten by nobody, and nothing is written', async () => {
    const engine = await stand(t);
    const itself = await stand(t, { watchedBy: 'kind' });
    for (const over of [{}, WAITS]) {
      for (const [by, kind] of [
        [AI, engine],
        [WATCH, engine],
        [KIND, itself],
        [STAFF, engine],
      ] as const) {
        // Only staff move a winner that waits.
        if (over === WAITS && by !== STAFF) continue;
        const watchedBy = kind === itself ? 'kind' : 'engine';
        const one = await running(t, kind, { ...over, watchedBy });
        await one.put('other');
        expect(await refused(one, () => one.use(by)), by.origin).toBe('changed_since');
        expect(await one.inUse()).toBe('other');
        expect(kind.calls).toEqual([]);
        // Once version `a` is in use again the winner may be too.
        await one.put('old');
        await one.use(by);
        expect(await one.inUse()).toBe('new');
        kind.calls.length = 0;
      }
    }
  });

  it('counts by its content too, and also when nothing is in use any more', async () => {
    for (const now of [{ ref: 'old', content: 'other words' }, null]) {
      const one = await running(t, await stand(t, { current: async () => now }));
      expect(await refused(one, () => one.use(STAFF))).toBe('changed_since');
    }
  });

  it('at the same moment, in both orders', async () => {
    const kind = await stand(t);
    // Staff change the thing by hand in a change of their own, which holds the subject.
    const byHand = ({ subject }: Case) =>
      commitChange(dbOf(), {
        actor: actsAs(STAFF)[0],
        action: 'things.changed',
        object: { kind: 'thing', id: 'one' },
        authorize: async () => {},
        validate: (tx) => lockSubject(tx, { kind: kind.key, subject }, t.tenantId),
        apply: (tx) =>
          tx.query(
            `update things_of_tests.in_use set ref = 'other' where kind = $1 and subject = $2`,
            [kind.key, subject],
          ),
        audit: () => ({}),
        events: () => [{ topic: 'things.changed', payload: {} }],
      });
    for (const by of [AI, STAFF]) {
      const one = await running(t, kind);
      expect(
        await inOrder(
          () => byHand(one),
          () => one.use(by),
        ),
      ).toEqual(['ok', 'changed_since']);
      expect([await one.inUse(), await one.record()]).toEqual(['other', undefined]);
      const two = await running(t, kind);
      expect(
        await inOrder(
          () => two.use(by),
          () => byHand(two),
        ),
      ).toEqual(['ok', 'ok']);
      // What is in use now is theirs, so the end of the test does not take it away.
      await stop(STOPPED)(two, WATCH);
      expect(await two.row()).toMatchObject({ outcome: 'stopped', outcomeCode: 'undo_blocked' });
      expect(await two.inUse()).toBe('other');
    }
  });
});

describe('what a change writes', () => {
  /** What stands in the tenant now and did not stand in `before`. */
  const added = async (before: Awaited<ReturnType<typeof writtenFor>>) => {
    const now = await writtenFor(t);
    const rest = (name: keyof typeof now) => {
      const known = new Set(before[name].map(({ id }) => id));
      return now[name].filter(({ id }) => !known.has(id));
    };
    return { events: rest('events'), audits: rest('audits'), outbox: rest('outbox') };
  };

  it('an apply: the record, the state, the stage with the dropped ones, the times and one event', async () => {
    const ahead = at(5 * 60_000);
    const stages = [{ no: 1, from: ahead, shares: { a: 6000, b: 2000, c: 2000 } }];
    const one = await running(t, await stand(t), { stages });
    const before = await writtenFor(t);
    const now = new Date();
    const input = { kind: one.kind.key, subject: one.subject, testId: one.id };
    const { applyId } = await applyTenantVersion(
      dbOf(),
      actsAs(AI)[0],
      { ...input, version: 'b', reason: ' it won ', by: 'ai' },
      now,
    );
    expect(await one.row()).toMatchObject({
      ...{ state: 'watching', winner: 'b', outcome: null, returnWanted: null, rev: 3 },
      watchFrom: now.toISOString(),
      watchedUntil: new Date(now.getTime() + 180 * 60_000).toISOString(),
      // Never before the stage it follows.
      stages: [stages[0], { no: 2, from: ahead, shares: { a: 1000, b: 9000, c: 0 } }],
      versions: [
        { key: 'a', droppedAt: null },
        { key: 'b', droppedAt: null },
        { key: 'c', droppedAt: ahead, dropCode: 'shares' },
      ],
    });
    const detail = { rev: 3, from: 'running', stage: 2, version: 'b', dropped: ['c'], applyId };
    const { events, audits, outbox } = await added(before);
    expect(events).toMatchObject([{ event: 'applied', origin: 'ai', staff_id: null, detail }]);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      ...{ action: 'experiments.applied', object_kind: 'experiment', object_id: one.id },
      ...{ actor_user_id: null, actor_staff_id: null, detail: { ...detail, state: 'watching' } },
    });
    expect(outbox).toMatchObject([
      {
        topic: 'experiments.applied',
        payload: { testId: one.id, state: 'watching', rev: 3, applyId },
      },
    ]);
    expect(await one.record()).toMatchObject({
      ...{ id: applyId, test_id: one.id, version: 'b', by: 'ai', staff_id: null },
      reason: 'it won',
    });
    expect((await indexOf(t.tenantId))[one.id]).toEqual({
      ...{ state: 'watching', outcome: null, rev: 3 },
    });
  });

  it('one audit row, one outbox entry and one event for each move, whoever makes it', async () => {
    const engine = await stand(t);
    const itself = await stand(t, { watchedBy: 'kind' });
    const cases: [string, By, () => Promise<Case & { applyId?: string }>, Move, object][] = [];
    for (const by of [AI, WATCH, KIND, STAFF]) {
      const kind = by === KIND ? itself : engine;
      const watchedBy = by === KIND ? 'kind' : 'engine';
      const watch = () => watched(t, kind, by, { watchedBy });
      const run = () => running(t, kind, { watchedBy });
      const waits = () => running(t, kind, { ...WAITS, watchedBy });
      const by_staff = by === STAFF ? 'staff' : 'by_staff';
      cases.push(
        ['applied', by, run, (one) => (one as Case).use(by), { state: 'watching' }],
        ['returned', by, watch, undo('by_staff'), { undone: true, code: by_staff }],
        ['ended', by, watch, end, { outcome: undefined, code: 'watched' }],
        ['stop', by, watch, stop(STOPPED), { undone: true, code: 'by_staff' }],
        ['ended', by, watch, stop(APPLIED), { code: 'stage_four' }],
        ['waits', by, run, wait('b'), { state: 'waits', version: 'b' }],
        ['declined', by, waits, decline, { code: by === STAFF ? 'by_staff' : 'not_decided' }],
      );
    }
    for (const [action, by, prepare, move, detail] of cases) {
      const one = await prepare();
      const before = await writtenFor(t);
      await move(one, by);
      const { events, audits, outbox } = await added(before);
      const what = `${action} by ${by.origin}`;
      const actor_staff_id = by === STAFF ? STAFF_ID : null;
      expect(events, what).toMatchObject([{ origin: by.origin, staff_id: actor_staff_id }]);
      expect(audits, what).toHaveLength(1);
      expect(audits[0], what).toMatchObject({
        ...{ action: `experiments.${action}`, object_id: one.id, actor_staff_id },
      });
      expect(audits[0]?.detail, what).toEqual(expect.objectContaining(definedOf(detail)));
      expect(outbox.map(({ topic }) => topic)).toEqual([`experiments.${action}`]);
      const { state, outcome, rev } = await one.row();
      expect(outbox[0]?.payload, what).toMatchObject({ testId: one.id, state, rev });
      expect((await indexOf(t.tenantId))[one.id], what).toEqual({ state, outcome, rev });
    }
  });
  const definedOf = (given: object) =>
    Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined));

  it('without a test: one audit row and one outbox entry that name the record alone', async () => {
    const kind = await stand(t);
    const subject = `secret-${newId()}`;
    await putThing(kind.key, subject, 'old', t.target);
    let before = await writtenFor(t);
    const { applyId } = await plain(kind, subject, loose('new'));
    const about = { object_kind: 'experiment_apply', object_id: applyId, actor_staff_id: STAFF_ID };
    let more = await added(before);
    expect(more).toMatchObject({
      events: [],
      audits: [{ ...about, action: 'experiments.applied', detail: { applyId } }],
      outbox: [{ topic: 'experiments.applied', payload: { applyId } }],
    });
    before = await writtenFor(t);
    await undo('not wanted')({ id: '', applyId }, STAFF);
    more = await added(before);
    const undone = { applyId, undone: true, code: 'staff' };
    expect(more).toMatchObject({
      events: [],
      audits: [{ ...about, action: 'experiments.returned', detail: undone }],
      outbox: [{ topic: 'experiments.returned', payload: undone }],
    });
    expect((await thingsOf(kind.key, t.target)).get(subject)).toBe('old');
  });

  it('a version that was dropped before keeps its own code', async () => {
    const one = await running(t, await stand(t));
    await touch(one);
    await one.use(STAFF, 'c');
    expect((await one.row()).versions[1]?.dropCode).toBe('price_floor');
  });

  it('asked again it answers the same id and writes nothing; another version is refused', async () => {
    const one = await watched(t, await stand(t), AI);
    const before = await all(one);
    for (const by of [AI, STAFF]) expect(await one.use(by)).toEqual({ applyId: one.applyId });
    expect(await all(one)).toEqual(before);
    expect(await refused(one, () => one.use(STAFF, 'c'))).toBe('wrong_state');
    expect(one.kind.calls).toHaveLength(1);
  });

  it('nothing of what is tested, and neither does a report', async () => {
    const mark = `mark${newId()}`;
    const own = await newTenant();
    const kind = await stand(own);
    await putThing(kind.key, mark, `${mark} old`, own.target);
    const versions = (['old', 'new'] as const).map((ref, i) => ({
      ...{ ...loose(`${mark} ${ref}`), key: i === 0 ? ('a' as const) : ('b' as const) },
    }));
    const about = { subject: mark, name: mark, versions };
    dbFaults.indexPut = async () => {
      throw Object.assign(new Error(`not written: ${mark}`), { code: mark, detail: mark });
    };
    const db = getTenantDb(own.tenantId, 'admin');
    const [staff] = actsAs(STAFF);
    const stages = [{ no: 1, from: at(-60_000), shares: { a: 6000, b: 4000 } }];
    const input = { kind: kind.key, subject: mark, version: 'b', reason: `${mark} why` } as const;
    const ids: string[] = [];
    const use = async () => {
      const one = await running(own, kind, { ...about, stages });
      ids.push(one.id);
      return applyTenantVersion(db, staff, { ...input, testId: one.id });
    };
    await undoTenantApply(db, staff, (await use()).applyId, `${mark} back`);
    await use();
    await putThing(kind.key, mark, `${mark} other`, own.target);
    await stopTenantTest(db, staff, ids[1] as string, STOPPED);
    await putThing(kind.key, mark, `${mark} old`, own.target);
    await use();
    await endTenantApplied(db, staff, ids[2] as string);
    const last = { ...input, testId: null, version: versions[0] as TestVersion };
    const { applyId } = await applyTenantVersion(db, staff, last);
    await undoTenantApply(db, staff, applyId, `${mark} back`);
    dbFaults.indexPut = null;
    await endTenantApplied(db, staff, ids[2] as string);
    await settleReports();

    const { tests, applies, events, audits, outbox } = await writtenFor(own);
    expect(JSON.stringify(tests)).toContain(mark);
    expect(JSON.stringify(applies)).toContain(mark);
    // Two undos, a stop, an end and four applies.
    expect([audits.length, outbox.length]).toEqual([8, 8]);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain('(unknown)');
    const index = await indexOf(own.tenantId);
    expect(JSON.stringify([events, audits, outbox, index, reports])).not.toContain(mark);
  });

  it('also as the role of a tenant’s own server', async () => {
    // The things of this kind are in memory: that role may not write those of apply-kinds.ts.
    let now = 'old';
    const kind = await stand(t, { current: async () => thing(now) });
    kind.over = {
      apply: async (_tx, { version }) => {
        now = version.ref;
        return { before: 'old', after: now };
      },
      undo: async (_tx, { before }) => {
        now = String(before);
        return 'done';
      },
    };
    const db = getTenantDb(t.tenantId);
    const [staff] = actsAs(STAFF);
    const one = await running(t, kind);
    const input = { kind: kind.key, subject: one.subject, testId: one.id, reason: 'it won' };
    const { applyId } = await applyTenantVersion(db, staff, { ...input, version: 'b' });
    expect(now).toBe('new');
    expect(await undoTenantApply(db, staff, applyId, 'not wanted')).toBe('done');
    expect(now).toBe('old');
    expect(await one.row()).toMatchObject({ state: 'ended', outcome: 'returned' });
  });
});

describe('the rev a caller decided on', () => {
  it('an old one changes nothing, for each move; the present one and none do', async () => {
    const kind = await stand(t);
    const run = () => running(t, kind);
    const waits = () => running(t, kind, WAITS);
    const watch = () => watched(t, kind);
    const use: Move = (one, by, rev) => (one as Case).use(by, 'b', rev);
    const MOVES: [string, () => Promise<Case & { applyId?: string }>, Move][] = [
      ['apply', run, use],
      ['apply of one that waits', waits, use],
      ['wait', run, wait('b')],
      ['decline', waits, decline],
      ['end', watch, end],
      ['stop', watch, stop(STOPPED)],
      ['stop of one that runs', run, stop(STOPPED)],
      ['undo', watch, undo('worse')],
    ];
    for (const [name, prepare, move] of MOVES) {
      const one = await prepare();
      const { rev } = await one.row();
      const asked = kind.calls.length;
      for (const old of [rev - 1, rev + 1]) {
        expect(await refused(one, () => move(one, STAFF, old)), name).toBe('changed_since');
      }
      expect(kind.calls, `${name}: the kind was not asked`).toHaveLength(asked);
      await move(one, STAFF, rev);
      expect((await one.row()).rev, name).toBe(rev + 1);
      const other = await prepare();
      await move(other, STAFF);
      expect((await other.row()).rev, `${name} without one`).toBe(rev + 1);
    }
  });
});

describe('a test or an apply of another tenant', () => {
  it.each([
    ['in the same database', () => t.databaseId],
    ['in the first database of the run', () => 'main'],
  ])('%s is not_found for every move, and nothing of it changes', async (_where, database) => {
    const kind = await stand(t);
    const mine = await running(t, kind);
    const other = await newTenant(database());
    const theirs = await stand(other);
    const [runs, watches] = [await running(other, theirs), await watched(other, theirs)];
    const before = await writtenFor(other);
    const inUse = await thingsOf(theirs.key, other.target);
    for (const { id, applyId } of [{ ...runs, applyId: watches.applyId }, watches]) {
      const about = { id, applyId };
      for (const move of [undo('worse'), end, stop(STOPPED), wait('b'), decline]) {
        expect(await refused(mine, () => move(about, STAFF))).toBe('not_found');
      }
      for (const { key, subject } of [
        { key: theirs.key, subject: watches.subject },
        { key: kind.key, subject: mine.subject },
      ]) {
        const input = { kind: key, subject, testId: id, version: 'b', reason: 'x' } as const;
        const use = () => applyTenantVersion(dbOf(), actsAs(STAFF)[0], input);
        expect(await refused(mine, use)).toBe('not_found');
      }
    }
    expect(await writtenFor(other)).toEqual(before);
    expect(await thingsOf(theirs.key, other.target)).toEqual(inUse);
    // Both have a test of one subject: neither is in the way of the other.
    const same = await running(t, kind, { subject: runs.subject });
    await same.use();
    expect((await runs.row()).state).toBe('running');
  });
});

describe('while the platform cannot be read', () => {
  it('nobody but staff applies; staff by the list read in the last 10 seconds, else they do not either', async () => {
    let clock = Date.now();
    const kind = await stand(t);
    const back = policySeamForTests({ clock: () => clock });
    try {
      const one = await running(t, kind);
      dbFaults.unreadable = 'fails';
      // Nothing is known of the limits.
      expect(await refused(one, () => one.use(STAFF))).toBe('limits_missing');
      dbFaults.unreadable = false;
      await policyOf(kind.key);
      dbFaults.unreadable = 'fails';
      for (const by of [AI, KIND, WATCH]) {
        expect(await refused(one, () => one.use(by)), by.origin).toBe('staff_first');
      }
      kind.facts.set('new', { price: 499 });
      expect(await refused(one, () => one.use(STAFF)), 'the kept list holds').toBe('price_floor');
      kind.facts.delete('new');
      clock += 10_001;
      expect(await refused(one, () => one.use(STAFF))).toBe('limits_missing');
      clock -= 1;
      await one.use(STAFF);
      expect(await one.inUse()).toBe('new');
      // A way back needs no list.
      await stop(STOPPED)(one, WATCH);
      expect(await one.inUse()).toBe('old');
    } finally {
      dbFaults.unreadable = false;
      back();
    }
  });

  it('a switch that cannot be read alone does not hold staff up', async () => {
    const one = await running(t, await stand(t));
    const back = policySeamForTests({ off: () => Promise.reject(new Error('away')) });
    try {
      expect(await refused(one, () => one.use(AI))).toBe('staff_first');
      await one.use(STAFF);
      expect((await one.row()).state).toBe('watching');
    } finally {
      back();
    }
  });

  it('one that never answers counts as away, and the locks are free again', async () => {
    const one = await running(t, await stand(t));
    dbFaults.unreadable = 'hangs';
    const begun = Date.now();
    expect(await refused(one, () => one.use(AI))).toBe('staff_first');
    expect(Date.now() - begun).toBeLessThan(8_000);
    dbFaults.unreadable = false;
    await one.use(AI);
    expect((await one.row()).state).toBe('watching');
  });

  it('the mode is read once the locks are held: one that changed before holds', async () => {
    const kind = await stand(t);
    const one = await running(t, kind);
    await policyOf(kind.key);
    const { pid, commit } = holdNext();
    const shares = setTenantShares(dbOf(), actsAs(STAFF)[0], one.id, { a: 5000, b: 3000, c: 2000 });
    const holder = await pid;
    const use = Promise.allSettled([one.use(AI)]);
    await waitsFor(t.target, holder);
    await mode(kind.key, 'staff_first');
    commit();
    await shares;
    expect(codeOf((await use)[0])).toBe('staff_first');
    expect(await one.inUse()).toBe('old');
  });
});

describe('two sessions at once, in both orders', () => {
  it('two applies of one test: the same one, another version, or one who decided on what he saw', async () => {
    const kind = await stand(t);
    const [one, two, three] = [
      await running(t, kind),
      await running(t, kind),
      await running(t, kind),
    ];
    const same = inOrder(
      () => one.use(AI),
      () => one.use(STAFF),
    );
    expect(await same).toEqual(['ok', 'ok']);
    const others = inOrder(
      () => two.use(),
      () => two.use(STAFF, 'c'),
    );
    expect(await others).toEqual(['ok', 'wrong_state']);
    const { rev } = await three.row();
    const decide = () => three.use(STAFF, 'b', rev);
    expect(await inOrder(decide, decide)).toEqual(['ok', 'changed_since']);
    for (const each of [one, two, three]) {
      expect(kind.calls.filter(({ subject }) => subject === each.subject)).toHaveLength(1);
      expect(await each.inUse()).toBe('new');
    }
  });

  it('an apply and a stop', async () => {
    const kind = await stand(t);
    const first = await running(t, kind);
    expect(
      await inOrder(
        () => first.use(),
        () => stop(STOPPED)(first, STAFF),
      ),
    ).toEqual(['ok', 'ok']);
    expect(await first.row()).toMatchObject({ state: 'ended', outcome: 'stopped' });
    expect(await first.inUse()).toBe('old');
    const last = await running(t, kind);
    expect(
      await inOrder(
        () => stop(STOPPED)(last, STAFF),
        () => last.use(),
      ),
    ).toEqual(['ok', 'wrong_state']);
    expect(await last.inUse()).toBe('old');
  });

  it('an apply and an undo, of the same one and of an older one', async () => {
    const kind = await stand(t);
    const back = undo('not wanted');
    const one = await watched(t, kind);
    // The second apply changes nothing, so the undo holds the locks first.
    expect(
      await inOrder(
        () => back(one, STAFF),
        () => one.use(),
      ),
    ).toEqual(['ok', 'wrong_state']);
    expect(await one.inUse()).toBe('old');

    // Without a test: whoever comes second meets what the first one left.
    const subject = newId();
    await putThing(kind.key, subject, 'old', t.target);
    const now = async () => (await thingsOf(kind.key, t.target)).get(subject);
    const { applyId } = await plain(kind, subject, loose('new'));
    let answer: unknown;
    const blocked = async () => {
      answer = await back({ id: '', applyId }, STAFF);
    };
    const third = () => plain(kind, subject, loose('third'));
    await inOrder(third, blocked);
    expect([answer, await now()]).toEqual(['changed_since', 'third']);
    await putThing(kind.key, subject, 'new', t.target);
    await inOrder(blocked, third);
    expect([answer, await now()]).toEqual(['done', 'third']);
  });

  it('an apply and a `never` touch; never in use without a return that is wanted', async () => {
    const kind = await stand(t);
    for (const by of [STAFF, AI]) {
      const one = await running(t, kind);
      expect(
        await inOrder(
          () => one.use(by),
          () => touch(one),
        ),
      ).toEqual(['ok', 'ok']);
      expect(await one.row()).toMatchObject({ state: 'watching', returnWanted: 'price_floor' });
      const two = await running(t, kind);
      expect(
        await inOrder(
          () => touch(two),
          () => two.use(by),
        ),
      ).toEqual(['ok', 'version_dropped']);
      expect(await two.inUse()).toBe('old');
    }
  });

  it('an apply and `recheck` with a new list', async () => {
    const own = await stand(t);
    own.facts.set('old', { price: 1_000 });
    own.facts.set('third', { price: 1_000 });
    const one = await running(t, own);
    await saveList(own.key, { ...LIST, price_floor: 850 });
    // The new list allows `new` while the apply looks at it; its price falls before the recheck.
    const { pid, commit } = holdNext();
    const applied = one.use();
    const holder = await pid;
    own.facts.set('new', { price: 700 });
    const checked = recheck();
    await waitsFor(t.target, holder);
    commit();
    await Promise.all([applied, checked]);
    // It decided on the row before the apply, so it changed nothing; the next one wants the winner back.
    expect(await one.row()).toMatchObject({ state: 'watching', returnWanted: null });
    await recheck();
    expect(await one.row()).toMatchObject({ state: 'watching', returnWanted: 'price_floor' });

    // The recheck comes first.
    const two = await running(t, own, { limitsRev: 1 });
    expect(await inOrder(recheck, () => two.use())).toEqual(['ok', 'version_dropped']);
    expect(await two.inUse()).toBe('old');
  });

  it('an apply and a new stage', async () => {
    const kind = await stand(t);
    const next = ({ id }: Case, shares: Record<string, number>) =>
      setTenantShares(dbOf(), actsAs(STAFF)[0], id, shares);
    const one = await running(t, kind);
    expect(
      await inOrder(
        () => one.use(),
        () => next(one, { a: 8000, b: 0, c: 2000 }),
      ),
    ).toEqual(['ok', 'version_dropped']);
    const two = await running(t, kind);
    expect(
      await inOrder(
        () => next(two, { a: 5000, b: 3000, c: 2000 }),
        () => two.use(),
      ),
    ).toEqual(['ok', 'ok']);
    expect((await two.row()).stages.map(({ shares }) => shares.b)).toEqual([2000, 3000, 9000]);
  });

  it('an apply without a test, and an undo of an older one, while another test of the subject starts', async () => {
    const kind = await stand(t);
    const [staff] = actsAs(STAFF);
    /** A subject with an older apply, in use `new`, and a draft that tests it. */
    const prepare = async () => {
      const subject = newId();
      await putThing(kind.key, subject, 'old', t.target);
      const { applyId } = await plain(kind, subject, loose('new'));
      const input = testInput(kind.key, {
        ...{ subject, versions: [thing('new'), thing('third')], shares: { a: 9000, b: 1000 } },
      });
      const { testId: id } = await createTenantTest(dbOf(), staff, input);
      return {
        id,
        use: (): Promise<unknown> => plain(kind, subject, loose('other')),
        undo: () => undo('not wanted')({ id, applyId }, STAFF),
        start: () => startTenantTest(dbOf(), staff, id, { rev: 1 }),
        now: async () => (await thingsOf(kind.key, t.target)).get(subject),
      };
    };
    for (const what of ['use', 'undo'] as const) {
      const one = await prepare();
      expect(await inOrder(one.start, one[what]), what).toEqual(['ok', 'in_test']);
      expect(await one.now()).toBe('new');
      await stop(STOPPED)(one, STAFF);
      await one[what]();
      expect(await one.now()).toBe(what === 'use' ? 'other' : 'old');
      const two = await prepare();
      expect(await inOrder(two[what], two.start), what).toEqual(['ok', 'changed_since']);
      expect((await readTenantTest(dbOf(), two.id))?.state).toBe('draft');
    }
  });

  it('two ends of one watch: the kind closes the old version once', async () => {
    const one = await watched(t, await stand(t));
    expect(
      await inOrder(
        () => end(one, WATCH),
        () => end(one, WATCH),
      ),
    ).toEqual(['ok', 'ok']);
    expect(one.kind.calls.filter(({ what }) => what === 'finish')).toHaveLength(1);
  });

  it('200 rounds of an apply, a decision, an undo, a stop, a touch and a tick: no deadlock and no hang', {
    timeout: 300_000,
  }, async () => {
    const before = t;
    // A tenant of its own: each tick looks at every open test.
    t = await newTenant(before.databaseId);
    try {
      const kind = await stand(t);
      kind.facts.set('old', { price: 1_000 });
      const seen = new Map<string, number>();
      // Each call wins in some rounds, else they did not meet. Who wins is chance, so it goes on
      // after the 200 rounds until each has won, 2,000 at most.
      const wins = ['apply ok', 'decide ok', 'undo ok', 'stop ok', 'touch ok', 'tick ok'];
      const rare = () => wins.filter((name) => (seen.get(name) ?? 0) <= 5);
      for (let round = 0; round < 200 || (rare().length > 0 && round < 2_000); round += 1) {
        const over = round % 2 === 0 ? WAITS : {};
        const one =
          round % 3 === 0
            ? await watched(t, kind)
            : await running(t, kind, { ...over, limitsRev: 0 });
        const { rev } = await one.row();
        const calls: Record<string, () => Promise<unknown>> = {
          apply: () => one.use(AI),
          decide: () => (round % 4 === 0 ? decline(one, STAFF, rev) : one.use(STAFF, 'b', rev)),
          undo: async () => {
            const applyId = (await one.record())?.id;
            if (applyId) await undo('price_floor')({ ...one, applyId: String(applyId) }, WATCH);
          },
          stop: () => stop(STOPPED)(one, STAFF),
          touch: () => touch(one),
          tick: recheck,
        };
        const names = Object.keys(calls);
        const turned = names.map((_, i) => names[(i + round) % names.length] as string);
        const ended = await withinDeadline(
          Promise.allSettled(turned.map((name) => (calls[name] as () => Promise<unknown>)())),
          20_000,
        );
        ended.forEach((result, i) => {
          // Any other error, a deadlock (40P01) among them, is thrown here.
          const name = `${turned[i]} ${codeOf(result)}`;
          seen.set(name, (seen.get(name) ?? 0) + 1);
        });
        // Staff stop every test, so nothing of it stays in use.
        expect(await one.row(), `round ${round}`).toMatchObject({ state: 'ended' });
        expect(await one.inUse(), `round ${round}`).toBe('old');
        const record = await one.record();
        if (record) expect(record).toMatchObject({ undone_by: expect.any(String) });
      }
      expect(rare(), JSON.stringify([...seen])).toEqual([]);
      const { applies, audits, outbox } = await writtenFor(t);
      const of = (rows: Record<string, unknown>[], name: string, value: string) =>
        rows.filter((row) => row[name] === value).length;
      expect(of(audits, 'action', 'experiments.applied')).toBe(applies.length);
      expect(of(outbox, 'topic', 'experiments.applied')).toBe(applies.length);
    } finally {
      t = before;
    }
  });
});

describe('a process that dies', () => {
  type Prepared = Case & { applyId?: string };
  const other = async (one: Prepared) => {
    await one.put('other');
    return one;
  };
  // The number of writes: of the kind, of the record, of the test and its event.
  it.each<
    [string, number, (kind: Stand) => Promise<Prepared>, (one: Prepared) => Promise<unknown>]
  >([
    ['an apply by staff', 4, (kind) => running(t, kind), (one) => one.use()],
    ['an apply by the AI', 4, (kind) => running(t, kind), (one) => one.use(AI)],
    [
      'an apply without a test',
      2,
      (kind) => running(t, kind, ENDED),
      ({ kind, subject }) => plain(kind, subject, loose('new')),
    ],
    ['an undo', 4, (kind) => watched(t, kind), (one) => undo('price_floor')(one, WATCH)],
    [
      // The savepoint takes back nothing: the kind wrote nothing.
      'an undo that is blocked',
      2,
      async (kind) => other(await watched(t, kind)),
      (one) => undo('price_floor')(one, WATCH),
    ],
    ['a stop', 4, (kind) => watched(t, kind), (one) => stop(STOPPED)(one, STAFF)],
    [
      'a stop whose undo is blocked',
      4,
      async (kind) => other(await watched(t, kind)),
      (one) => stop(STOPPED)(one, STAFF),
    ],
    [
      'the end of the watch',
      3,
      async (kind) => {
        // It closes something for the old version.
        kind.over.finish = async (tx, { subject }) => {
          await tx.query('update things_of_tests.in_use set ref = ref where subject = $1', [
            subject,
          ]);
        };
        return watched(t, kind);
      },
      (one) => end(one, WATCH),
    ],
    ['a winner that goes to staff', 2, (kind) => running(t, kind), (one) => wait('b')(one, WATCH)],
    [
      'a winner that is declined',
      2,
      (kind) => running(t, kind, WAITS),
      (one) => decline(one, STAFF),
    ],
  ])(
    'after each write of %s: nothing is left, and the repeat works',
    async (_, writes, prepare, call) => {
      const one = await prepare(await stand(t));
      const before = await all(one);
      const index = await indexOf(t.tenantId);
      for (const n of [...Array.from({ length: writes }, (_, i) => i + 1), 'audit'] as const) {
        expect(String(await killed(n, () => call(one)))).toContain(`${DIED} ${n}`);
        expect(await all(one), `after write ${n}`).toEqual(before);
      }
      await expect(killed(writes + 1, () => call(one))).rejects.toThrow(`only ${writes} writes`);
      expect(await indexOf(t.tenantId)).toEqual(index);
      await call(one);
      const { audits, outbox } = await writtenFor(t);
      expect([audits.length, outbox.length]).toEqual([
        ...[before.audits.length + 1, before.outbox.length + 1],
      ]);
    },
  );
});

describe('a kind that does something wrong', () => {
  it('an apply that throws, before or after it wrote: nothing is left', async () => {
    const kind = await stand(t);
    const one = await running(t, kind);
    const real = swapFns(kind.key, []);
    const before = await all(one);
    for (const wrote of [false, true]) {
      kind.over.apply = async (tx, input) => {
        if (wrote) await real.apply(tx, input);
        throw new Error('the shop is closed');
      };
      await expect(one.use(AI)).rejects.toThrow('the shop is closed');
      expect(await all(one)).toEqual(before);
    }
    kind.over = {};
    await one.use(AI);
    expect(await one.inUse()).toBe('new');
  });

  it('an undo that changes something and then says that something else is in use', async () => {
    const kind = await stand(t);
    const one = await watched(t, kind);
    kind.over.undo = async (tx, { subject }) => {
      await tx.query(`update things_of_tests.in_use set ref = 'half' where subject = $1`, [
        subject,
      ]);
      return 'changed_since';
    };
    expect(await undo('not wanted')(one, STAFF)).toBe('changed_since');
    expect([await one.inUse(), (await one.row()).state]).toEqual(['new', 'watching']);
  });

  it('an undo that throws, or answers neither: the stop is refused, and the test stays watched', async () => {
    const kind = await stand(t);
    const one = await watched(t, kind);
    const before = await all(one);
    for (const fn of [
      () => Promise.reject(new Error('the shop is closed')),
      async () => undefined as unknown as 'done',
    ]) {
      kind.over.undo = fn;
      for (const by of [STAFF, WATCH, KIND]) await expect(stop(STOPPED)(one, by)).rejects.toThrow();
      await expect(undo('worse')(one, STAFF)).rejects.toThrow();
      expect(await all(one)).toEqual(before);
    }
    kind.over = {};
    await stop(STOPPED)(one, STAFF);
    expect(await one.inUse()).toBe('old');
  });

  it('a kind whose functions this process does not know cannot take back or finish', async () => {
    const one = await watched(t, await stand(t));
    forgetFns(one.kind);
    for (const why of [STOPPED, APPLIED]) {
      expect(await refused(one, () => stop(why)(one, STAFF))).toBe('no_apply');
    }
    registerFns(one.kind);
    await stop(STOPPED)(one, STAFF);
    expect(await one.inUse()).toBe('old');
  });
});

describe('an undo', () => {
  it('twice: the second changes nothing', async () => {
    const one = await watched(t, await stand(t));
    const back = undo(' sold less ');
    expect(await back(one, STAFF)).toBe('done');
    expect(await one.inUse()).toBe('old');
    expect(await one.row()).toMatchObject({
      ...{ state: 'ended', outcome: 'returned', outcomeCode: 'staff', winner: 'b' },
    });
    expect(await one.record()).toMatchObject({
      ...{ undone_by: 'staff', undone_staff_id: STAFF_ID, undo_code: 'staff' },
      ...{ undo_reason: 'sold less', undo_refused_at: null },
    });
    const before = await all(one);
    expect(await back(one, STAFF)).toBe('done');
    expect(await undo('worse:0')(one, WATCH)).toBe('done');
    expect(await all(one)).toEqual(before);
    expect(one.kind.calls.filter(({ what }) => what === 'undo')).toHaveLength(1);
  });

  it('after staff changed the thing: only the refusal is written, and a later one may work', async () => {
    const one = await watched(t, await stand(t));
    await one.put('other');
    const before = await all(one);
    expect(await undo('price_floor')(one, WATCH)).toBe('changed_since');
    expect(await one.record()).toMatchObject({
      ...{ undone_at: null, undone_by: null, undo_code: 'changed_since', undo_reason: null },
      undo_refused_at: expect.any(Date),
    });
    const after = await all(one);
    for (const same of ['tests', 'events', 'inUse'] as const) {
      expect(after[same]).toEqual(before[same]);
    }
    const about = { applyId: one.applyId, undone: false, code: 'changed_since' };
    expect(after.audits).toHaveLength(before.audits.length + 1);
    expect(after.audits.at(-1)).toMatchObject({ action: 'experiments.returned', detail: about });
    expect(after.outbox).toHaveLength(before.outbox.length + 1);
    expect(after.outbox.at(-1)).toMatchObject({ topic: 'experiments.returned', payload: about });

    await one.put('new');
    expect(await undo('price_floor')(one, WATCH)).toBe('done');
    expect(await one.record()).toMatchObject({ undone_by: 'watch', undo_code: 'price_floor' });
  });

  it('takes the code of the limit as it stands on the test; other codes have the form of one', async () => {
    const kind = await stand(t);
    for (const wanted of ['each_floor:EUR', 'Preis-Boden']) {
      const one = await watched(t, kind);
      expect(await touch(one, wanted)).toBe('return_wanted');
      expect(await undo(wanted)(one, WATCH)).toBe('done');
      expect(await one.row()).toMatchObject({ outcome: 'returned', outcomeCode: wanted });
    }
    const one = await watched(t, kind);
    for (const wrong of ['', 'By hand', 'Preis-Boden', 'a'.repeat(81)]) {
      expect(await refused(one, () => undo(wrong)(one, AI)), wrong).toBe('invalid');
    }
    for (const applyId of [newId(), 'x']) {
      expect(await refused(one, () => undo('x')({ ...one, applyId }, STAFF))).toBe('not_found');
    }
  });

  it('after the test ended: staff and a kind may, the watch leaves it alone', async () => {
    const kind = await stand(t);
    const one = await watched(t, kind);
    await end(one, WATCH);
    const { rev } = await one.row();
    expect(await refused(one, () => undo('worse:0')(one, WATCH))).toBe('wrong_state');
    const old = () => undo('not wanted')(one, STAFF, rev - 1);
    expect(await refused(one, old), 'decided while it was watched').toBe('changed_since');
    expect(await undo('not wanted')(one, STAFF)).toBe('done');
    expect(await one.inUse()).toBe('old');
    expect(await one.row()).toMatchObject({ outcome: 'applied', rev });

    const two = await watched(t, kind);
    await end(two, WATCH);
    expect(await undo('worse:0')(two, KIND)).toBe('done');
    expect((await writtenFor(t)).audits.at(-1)).toMatchObject({
      ...{ action: 'experiments.returned', object_id: two.id },
      detail: { applyId: two.applyId, undone: true, code: 'worse:0', state: 'ended' },
    });
  });
});

describe('the ways out of `watching`', () => {
  const mine = (one: Case): Call['what'][] =>
    one.kind.calls.filter(({ subject }) => subject === one.subject).map(({ what }) => what);

  it('`applied`: the winner stays, the kind is told once, and nothing is undone', async () => {
    const kind = await stand(t);
    for (const [by, move, code] of [
      [WATCH, end, 'watched'],
      [KIND, stop(APPLIED), 'stage_four'],
    ] as const) {
      const one = await watched(t, kind);
      await move(one, by);
      expect(await one.row(), by.origin).toMatchObject({
        ...{ state: 'ended', outcome: 'applied', outcomeCode: code },
      });
      expect(await one.inUse()).toBe('new');
      expect(await one.record()).toMatchObject({ undone_at: null, undo_code: null });
      expect(mine(one)).toEqual(['apply', 'finish']);
      // Repeated it changes nothing.
      const before = await all(one);
      await end(one, WATCH);
      expect(await refused(one, () => stop(APPLIED)(one, KIND))).toBe('wrong_state');
      expect(await all(one)).toEqual(before);
      expect(mine(one)).toHaveLength(2);
    }
  });

  it('`applied` needs a watched test with an apply that stands and no return that is wanted', async () => {
    const kind = await stand(t);
    const both = async (one: Case) => [
      await refused(one, () => end(one, WATCH)),
      await refused(one, () => stop(APPLIED)(one, KIND)),
    ];
    for (const [over, code] of [
      [{}, 'no_apply'],
      [WAITS, 'no_apply'],
      // Past every rule: a test that says it is watched, and nothing was applied.
      [{ state: 'watching', winner: 'b' }, 'no_apply'],
      [ENDED, 'wrong_state'],
    ] as const) {
      expect(await both(await running(t, kind, over))).toEqual([code, code]);
    }
    const wanted = await watched(t, kind);
    await touch(wanted);
    expect(await both(wanted)).toEqual(['wrong_state', 'wrong_state']);
    expect(kind.calls.filter(({ what }) => what === 'finish')).toEqual([]);
  });

  it('a kind that watches itself ends as `returned`, before and after it put the old version back', async () => {
    const kind = await stand(t, { watchedBy: 'kind' });
    for (const isBack of [false, true]) {
      const one = await watched(t, kind, KIND, { watchedBy: 'kind' });
      if (isBack) await one.put('old');
      await stop(RETURNED)(one, KIND);
      expect(await one.row()).toMatchObject({ outcome: 'returned', outcomeCode: 'worse:0' });
      expect(await one.inUse()).toBe('old');
      expect(await one.record()).toMatchObject({
        ...{ undone_by: 'kind', undo_code: 'worse:0', undo_refused_at: null },
      });
      const { events, outbox } = await writtenFor(t);
      const detail = { from: 'watching', outcome: 'returned', undone: !isBack };
      expect(events.at(-1)).toMatchObject({ event: 'stopped', origin: 'kind', detail });
      expect(outbox.at(-1)?.payload).toMatchObject({ applyId: one.applyId, undone: !isBack });
    }
  });

  it('staff, the AI and the watch: taken back, also when a return is wanted already', async () => {
    const kind = await stand(t);
    for (const by of [STAFF, AI, WATCH]) {
      for (const isWanted of [false, true]) {
        const one = await watched(t, kind);
        if (isWanted) await touch(one);
        await stop(STOPPED)(one, by);
        expect(await one.row()).toMatchObject({ outcome: 'stopped', outcomeCode: 'by_staff' });
        expect(await one.inUse()).toBe('old');
        const undo_code = by === STAFF ? 'staff' : 'by_staff';
        expect(await one.record()).toMatchObject({ undone_by: by.origin, undo_code });
      }
    }
  });

  it('with something else in use it stays, the test ends as `undo_blocked`, and staff are told', async () => {
    const kind = await stand(t);
    for (const by of [STAFF, AI, WATCH]) {
      for (const why of [STOPPED, RETURNED]) {
        const one = await watched(t, kind);
        await one.put('other');
        await stop(why)(one, by);
        expect(await one.row()).toMatchObject({ outcome: 'stopped', outcomeCode: 'undo_blocked' });
        expect(await one.inUse()).toBe('other');
        expect(await one.record()).toMatchObject({
          ...{ undone_at: null, undo_code: 'changed_since', undo_refused_at: expect.any(Date) },
        });
      }
    }
  });

  it('a stop with a bad code takes nothing back', async () => {
    const one = await watched(t, await stand(t));
    const why = { outcome: 'stopped', code: 'By hand' } as const;
    expect(await refused(one, () => stop(why)(one, STAFF))).toBe('invalid');
    expect(mine(one)).toEqual(['apply']);
  });
});

describe('a winner that waits', () => {
  it('goes to staff from a test that runs, and to nobody else', async () => {
    const kind = await stand(t);
    const one = await running(t, kind);
    expect(await refused(one, () => wait('a')(one, WATCH))).toBe('invalid');
    await wait('b')(one, WATCH);
    expect(await one.row()).toMatchObject({ state: 'waits', winner: 'b', outcome: null });
    expect(await refused(one, () => wait('b')(one, WATCH))).toBe('wrong_state');
    for (const by of [AI, KIND, WATCH]) {
      expect(await refused(one, () => one.use(by)), by.origin).toBe('wrong_state');
    }
    // Staff may take another one than the figures name.
    await one.use(STAFF, 'c');
    expect(await one.row()).toMatchObject({ state: 'watching', winner: 'c' });
    expect(await one.inUse()).toBe('third');

    const dropped = await running(t, kind);
    await touch(dropped);
    expect(await refused(dropped, () => wait('b')(dropped, WATCH))).toBe('version_dropped');
  });

  it('is declined by staff, or by the time', async () => {
    const kind = await stand(t);
    for (const [by, code] of [
      [STAFF, 'by_staff'],
      [WATCH, 'not_decided'],
    ] as const) {
      const one = await running(t, kind, WAITS);
      await decline(one, by);
      expect(await one.row()).toMatchObject({ outcome: 'declined', outcomeCode: code });
      expect(await one.inUse()).toBe('old');
      expect(await refused(one, () => decline(one, by))).toBe('wrong_state');
    }
    const runs = await running(t, kind);
    expect(await refused(runs, () => decline(runs, STAFF))).toBe('wrong_state');
    expect(kind.calls).toEqual([]);
  });
});

describe('the figures', () => {
  /** What the report says while no result is stored. */
  const NOTHING_YET = { state: 'too_early', winner: null, drop: [], leads: {}, leadsDiffer: false };

  it('are those of the stored totals, and nobody replaces them outside a software test', async () => {
    const one = await running(t, await stand(t));
    expect(await tenantVerdictOfTest(dbOf(), one.id, new Date())).toEqual(WINS);
    vi.stubEnv('VITEST', '');
    vi.stubEnv('NODE_ENV', 'production');
    // What was put in their place before does not count either.
    expect(await tenantVerdictOfTest(dbOf(), one.id, new Date())).toEqual(NOTHING_YET);
    const back = setTenantVerdictsForTests(async () => ({ ...WINS, winner: 'c' }));
    expect(await tenantVerdictOfTest(dbOf(), one.id, new Date())).toEqual(NOTHING_YET);
    vi.unstubAllEnvs();
    expect(await tenantVerdictOfTest(dbOf(), one.id, new Date())).toEqual(WINS);
    back();
    expect(await tenantVerdictOfTest(dbOf(), one.id, new Date())).toEqual(WINS);
  });
});

it('no apply of a tenant names two tests, and none is left without its audit row', async () => {
  const [row] = await asTenantOwner<{ applies: number; tests: number }>(
    t,
    `select count(*)::int as applies, count(distinct coalesce(test_id, id))::int as tests
       from tenant.experiment_applies where tenant_id = $1::uuid`,
    [t.tenantId],
  );
  const { audits } = await writtenFor(t);
  const applied = audits.filter(({ action }) => action === 'experiments.applied');
  expect(row?.applies).toBe(applied.length);
  expect(row?.tests).toBe(applied.length);
});

it('every content and detail of a tenant stands as a document, never as a text that holds one', async () => {
  for (const [table, column, type] of [
    ['experiments', 'versions', 'array'],
    ['experiments', 'stages', 'array'],
    ['experiments', 'goals', 'array'],
    ['experiment_events', 'detail', 'object'],
    ['experiment_applies', 'before', 'object'],
    ['experiment_applies', 'after', 'object'],
  ] as const) {
    const types = await asTenantOwner<{ type: string }>(
      t,
      // The bare text `old` is what one kind here has in use: a value of its own, no document.
      `select distinct jsonb_typeof(${column}) as type from tenant.${table}
        where tenant_id = $1::uuid and ${column} is not null and ${column} <> '"old"'
          and ${column} <> '"new"'`,
      [t.tenantId],
    );
    expect(types, `${table}.${column}`).toEqual([{ type }]);
  }
});
