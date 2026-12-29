// The steps `returns` and `watch` of a tenant's hourly job (TAB3S09b), where no story tells them: the cases
// of the platform's watch.test.ts, and what a tenant alone has: one audit row and one outbox entry for
// each move, a platform that is away or silent, what staff are told by a count there, the time of a run,
// and other tenants. The things in use are rows of the tenant's database (tenant-things.ts).
import {
  type Actor,
  type Change,
  commitChange,
  ForbiddenError,
  getTenantDb,
  platformApi,
  type TenantDb,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  createTestTenant,
  grantTenantFeature,
  purgeTenant,
  tenantDatabases,
  withConn,
} from '@erp/db/testing';
import type { Verdict } from '@erp/experiment-rules';
import { drawArm, type VersionKey } from '@erp/experiments';
import type { JobContext } from '@erp/jobs';
import {
  type By,
  forgetOpenTests,
  keepTenantVerdict,
  putTenantTotals,
  readTenantTest,
  setTenantShares,
  stopTenantTest,
  type TestRow,
  tenantArmFor,
  tenantReportOf,
  tickTenantTest,
  watchTenantTest,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { crowd } from '../../../server-admin/test/experiments/figure-stories/home.ts';
import { removeTestKindForTests } from '../../src/experiments/kinds.ts';
import { policySeamForTests } from '../../src/experiments/policy.ts';
import { recheckStep } from '../../src/experiments/steps/recheck.ts';
import { returnsStep } from '../../src/experiments/steps/returns.ts';
import { watchStep } from '../../src/experiments/steps/watch.ts';
import {
  TENANT_TICK_STEPS,
  type TenantTickStep,
  tenantTick,
} from '../../src/experiments/tenant-tick.ts';
import { setTenantVerdictsForTests } from '../../src/experiments/tenant-verdict.ts';
import { commitIn, lookAtTenantTest, tenantPolicyNow } from '../../src/experiments/tenant-watch.ts';
import { dbFaults } from './faulty-db.ts';
import { jobContext } from './job-context.ts';
import {
  asTenantOwner,
  daysAgo,
  deleteIndexRows,
  endedAt,
  indexOf,
  plantPlanned,
  plantTest,
  plantUnits,
  unitCounts,
  waitsFor,
  writtenFor,
} from './planted-tests.ts';
import { forgetPricedKinds, saveList, touchesOf } from './priced-kinds.ts';
import { chose, type Handed } from './report-as-verdict.ts';
import {
  AI,
  actsAs,
  type Case,
  forgetStands,
  LIST,
  mode,
  running as plainRunning,
  STAFF,
  type Stand,
  stand,
  thing,
  WINS,
} from './tenant-things.ts';
import {
  B_ANNOYS,
  B_WINS,
  B_WORSE_SINCE,
  fiveDays,
  HALF_HANDED_IN,
  IMPOSSIBLE,
  NOBODY_WINS,
} from './watched-figures.ts';

vi.mock('@erp/db', async (importOriginal) => {
  const { faultyDb } = await import('./faulty-db.ts');
  return faultyDb(await importOriginal<typeof import('@erp/db')>());
});
vi.setConfig({ testTimeout: 60_000 });

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const QUIET: Verdict = { ...WINS, state: 'too_early', winner: null };
const WORSE: Verdict = { ...QUIET, drop: [{ key: 'b', goal: 0 }] };
const SHARES = { a: 5000, b: 2500, c: 2500 };
/** What the figures say of a test; a function is asked anew each time. */
const verdicts = new Map<string, Verdict | (() => Promise<Verdict | null>)>();

const tenants: TestTenant[] = [];
/** In the furthest database of the run. */
async function newTenant(): Promise<TestTenant> {
  const made = await createTestTenant({ database: tenantDatabases().at(-1)?.id });
  tenants.push(made);
  return made;
}
/** The tenant of a case: the job looks at every open test, so each case has its own. */
let t: TestTenant;
let undoVerdicts = () => {};
/** The cases say what the figures are; those of "the stored figures" put them into the tables instead. */
const sayVerdicts = () => {
  undoVerdicts = setTenantVerdictsForTests(async (_db, id) => {
    const verdict = verdicts.get(id) ?? null;
    return typeof verdict === 'function' ? verdict() : verdict;
  });
};
beforeAll(sayVerdicts);
beforeEach(async () => {
  t = await newTenant();
});
afterEach(() => {
  Object.assign(dbFaults, {
    ...{ change: null, indexPut: null, touch: null, counts: null },
    ...{ unreadable: false, asked: null },
  });
});
afterAll(async () => {
  undoVerdicts();
  await forgetStands();
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.experiment_switches where scope = any($1::text[])', [switched]),
  );
  await forgetPricedKinds();
  const ids = tenants.map(({ tenantId }) => tenantId);
  await deleteIndexRows(ids);
  for (const id of ids) await purgeTenant(id);
});

const switched: string[] = [];
async function turn(scope: string, off: boolean, tenantId: string | null = null): Promise<void> {
  switched.push(scope);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.experiment_switches (scope, tenant_id, off, reason, set_by)
       values ($1, $2::uuid, $3, 'a case says so', $4::uuid)
       on conflict (scope) do update set off = excluded.off`,
      [scope, tenantId, off, newId()],
    ),
  );
}

const dbOf = (of = t) => getTenantDb(of.tenantId, 'admin');
const SYSTEM: Actor = { userId: null, staffId: null, requestId: 'tenant-watch' };
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const confirmedAt = (now: Date) => new Date(now.getTime() + 3 * HOUR).toISOString();

/** The context of a run as a process that may write the things in use has it. */
function context(over: Partial<JobContext> = {}) {
  const db = dbOf();
  const commit = <T>(change: Change<T>) => commitChange(db, change);
  const { ctx, statements } = jobContext(t.tenantId, over);
  return { ctx: { ...ctx, db, commit, ...over }, statements };
}
const STEPS = [returnsStep(), recheckStep(), watchStep()];
interface Tick {
  now?: Date;
  steps?: readonly TenantTickStep[];
  over?: Partial<JobContext>;
}
/** The three steps in the order of the job, a step that fails holds up no other; answers the failures. */
async function tick({ now = new Date(), steps = STEPS, over = {} }: Tick = {}) {
  const errors: unknown[] = [];
  let again = false;
  for (const step of steps) {
    try {
      again = (await step.run(context(over).ctx, now)).again || again;
    } catch (error) {
      errors.push(error);
    }
  }
  return { errors: errors.map((error) => (error as Error).message), again };
}

/** A test of `old`, `new` and `third` that runs, last confirmed an hour ago, with figures that say nothing. */
async function running(kind: Stand, over: Partial<TestRow> = {}): Promise<Case> {
  const one = await plainRunning(t, kind, { watchedUntil: ago(-2 * HOUR), ...over });
  verdicts.set(one.id, QUIET);
  return one;
}
/** The same with `new` in use, put there by the AI or by staff. */
async function watched(kind: Stand, by: By = AI): Promise<Case> {
  const one = await running(kind);
  verdicts.set(one.id, WINS);
  await one.use(by);
  verdicts.set(one.id, QUIET);
  return one;
}
async function waiting(kind: Stand, waitedMs: number): Promise<Case> {
  const one = await running(kind, { state: 'waits', winner: 'b' });
  await asTenantOwner(
    t,
    `insert into tenant.experiment_events (tenant_id, id, test_id, event, origin, at)
     values ($1::uuid, $2::uuid, $3::uuid, 'waits', 'watch', $4::timestamptz)`,
    [t.tenantId, newId(), one.id, ago(waitedMs)],
  );
  return one;
}
const change = ({ id }: Case, over: string, value: unknown) =>
  asTenantOwner(
    t,
    `update tenant.experiments set ${over} = $3 where tenant_id = $1::uuid and id = $2::uuid`,
    [t.tenantId, id, value],
  );
/** As a touch of `price_floor` leaves the test; nothing counts it. */
const wantBack = async (one: Case) => {
  const { rev } = await one.row();
  await change(one, 'return_wanted', 'price_floor');
  await change(one, 'rev', rev + 1);
};
const dropB = async (one: Case) => {
  const { reportTouch, openTestOf } = await import('@erp/server/experiments');
  const answer = { ok: false, kind: 'never', code: 'price_floor' } as const;
  const test = openTestOf(await one.row(), 'tenant');
  await reportTouch(
    { scope: 'tenant', db: dbOf() },
    { kind: one.kind.key, test, key: 'b', answer },
    new Date(),
  );
};

/** All that a run may write but the confirmation, which is asked for by itself. */
async function all(...of: Case[]) {
  const { tests, audits, outbox, ...rest } = await writtenFor(t);
  const isOther = (name: unknown) => name !== 'experiments.confirm';
  return {
    ...rest,
    tests: tests.map((row) => ({ ...row, watched_until: null })),
    audits: audits.filter(({ action }) => isOther(action)),
    outbox: outbox.filter(({ topic }) => isOther(topic)),
    inUse: await Promise.all(of.map((one) => one.inUse())),
  };
}
const eventsOf = async ({ id }: Case) =>
  (await writtenFor(t)).events
    .filter((row) => row.test_id === id && row.event !== 'created')
    .sort((x, y) => Date.parse(String(x.at)) - Date.parse(String(y.at)));
const names = async (one: Case) => (await eventsOf(one)).map(({ event }) => event);
/** What was written of audit rows and outbox entries since `before`, by name. */
async function written(before: Awaited<ReturnType<typeof all>>) {
  const { audits, outbox } = await all();
  return {
    audits: audits.slice(before.audits.length).map(({ action }) => action),
    outbox: outbox.slice(before.outbox.length).map(({ topic }) => topic),
  };
}
const both = (...actions: string[]) => ({
  audits: actions.map((name) => `experiments.${name}`),
  outbox: actions.map((name) => `experiments.${name}`),
});
/** What staff were told of the kind under the two reserved codes: version, code and how often. */
const told = async ({ key }: Stand) =>
  (await touchesOf(key))
    .filter(({ code }) => code.startsWith('engine.'))
    .map(({ version, code, n }) => `${version} ${code} ${n}`);

describe('a test that runs', () => {
  it('gets one drop per run, and then no other', async () => {
    const one = await running(await stand(t));
    verdicts.set(one.id, {
      ...QUIET,
      drop: [
        { key: 'b', goal: 0 },
        { key: 'c', goal: 1 },
      ],
    });
    const before = await all();
    await tick();
    expect((await one.row()).versions.map((v) => v.dropCode)).toEqual([null, 'worse:0', null]);
    expect((await one.row()).stages.at(-1)?.shares).toEqual({ a: 8000, b: 0, c: 2000 });
    const now = new Date();
    await tick({ now });
    const after = await one.row();
    expect(after).toMatchObject({ state: 'running', rev: 4, watchedUntil: confirmedAt(now) });
    expect(after.versions.map((v) => v.dropCode)).toEqual([null, 'worse:0', 'worse:1']);
    expect(await written(before)).toEqual(both('dropped', 'dropped'));
    const quiet = await all();
    await tick();
    expect(await all()).toEqual(quiet);
    expect((await indexOf(t.tenantId))[one.id]).toMatchObject({ state: 'running', rev: 4 });
  });

  it('has its clean winner put into use by the AI', async () => {
    const one = await running(await stand(t));
    verdicts.set(one.id, WINS);
    const before = await all();
    await tick();
    expect(await one.row()).toMatchObject({ state: 'watching', winner: 'b', rev: 3 });
    expect(await one.inUse()).toBe('new');
    expect(await one.record()).toMatchObject({ by: 'ai', reason: 'winner_by_figures' });
    expect(await eventsOf(one)).toMatchObject([{ event: 'applied', origin: 'ai' }]);
    expect(await written(before)).toEqual(both('applied'));
  });

  it.each<[string, Partial<Verdict>, 'ai_applies' | 'staff_first']>([
    ['in the mode that leaves it to them', {}, 'staff_first'],
    ['when its two leads differ', { leadsDiffer: true }, 'ai_applies'],
  ])('has its winner wait for staff %s', async (_, over, to) => {
    const kind = await stand(t);
    await mode(kind.key, to);
    const one = await running(kind);
    verdicts.set(one.id, { ...WINS, ...over });
    const before = await all();
    await tick();
    expect(await one.row()).toMatchObject({ state: 'waits', winner: 'b' });
    expect(await one.inUse()).toBe('old');
    expect(await eventsOf(one)).toMatchObject([{ event: 'waits', origin: 'watch' }]);
    expect(await written(before)).toEqual(both('waits'));
  });

  it.each(['no_better', 'no_difference', 'undecided', 'broken'] as const)(
    'ends as %s when the figures say so',
    async (state) => {
      const one = await running(await stand(t));
      verdicts.set(one.id, { ...QUIET, state });
      const before = await all();
      await tick();
      expect(await one.row()).toMatchObject({ state: 'ended', outcome: state, outcomeCode: state });
      expect(await one.inUse()).toBe('old');
      expect(await written(before)).toEqual(both('stop'));
    },
  );

  it('loses a version that `most` limits refuse far more often than `a`', async () => {
    const kind = await stand(t);
    const [few, many] = [await running(kind), await running(kind)];
    for (const { id } of [few, many]) {
      for (const version of ['a', 'b']) {
        await asTenantOwner(
          t,
          `insert into tenant.experiment_units
             (tenant_id, test_id, unit, version, stage, share, seen_at)
           select $1::uuid, $2::uuid, $3 || i, $3, 1, 2000, now() from generate_series(1, 20) i`,
          [t.tenantId, id, version],
        );
      }
    }
    const touch = async ({ id }: Case, times: number, code = 'discount_most') => {
      for (let i = 0; i < times; i += 1) {
        await platformApi().experiment_touch(kind.key, id, 'b', code, false, t.tenantId);
      }
    };
    await touch(few, 2);
    await touch(many, 12);
    // As many of a limit that is no `most` limit say nothing here.
    await touch(few, 12, 'unknown_act');
    await tick();
    expect(await eventsOf(many)).toMatchObject([
      { event: 'dropped', detail: { version: 'b', code: 'discount_most' } },
    ]);
    expect(await names(few)).toEqual([]);
  });
});

describe('a test that waits for staff', () => {
  it('is left alone, also with other figures, another mode and its winner dropped', async () => {
    const one = await waiting(await stand(t), 29 * DAY);
    verdicts.set(one.id, { ...WORSE, state: 'no_better' });
    const before = await all(one);
    const now = new Date();
    await tick({ now });
    expect(await all(one)).toEqual(before);
    expect((await one.row()).watchedUntil).toBe(confirmedAt(now));
    await dropB(one);
    const dropped = await all(one);
    await tick();
    expect(await all(one)).toEqual(dropped);
    expect(await one.row()).toMatchObject({ state: 'waits', winner: 'b' });
  });

  it('ends as declined after 30 days, and `a` stays', async () => {
    const one = await waiting(await stand(t), 30 * DAY + MINUTE);
    const before = await all();
    await tick();
    const end = { state: 'ended', outcome: 'declined', outcomeCode: 'not_decided' };
    expect(await one.row()).toMatchObject(end);
    expect(await one.inUse()).toBe('old');
    expect((await eventsOf(one)).at(-1)).toMatchObject({ event: 'declined', origin: 'watch' });
    expect(await written(before)).toEqual(both('declined'));
  });
});

describe('a winner that is watched', () => {
  it('of staff that turned worse: they are told once for each reason, also by the count', async () => {
    const kind = await stand(t);
    const one = await watched(kind, STAFF);
    const { rev } = await one.row();
    const before = await all();
    for (const goal of [0, 0, 1, 1, 0]) {
      verdicts.set(one.id, { ...QUIET, drop: [{ key: 'b', goal }] });
      await tick();
    }
    const worse = (await eventsOf(one)).filter(({ event }) => event === 'worse');
    expect(worse.map(({ detail }) => detail)).toEqual([
      { rev, version: 'b', code: 'worse:0' },
      { rev, version: 'b', code: 'worse:1' },
      { rev, version: 'b', code: 'worse:0' },
    ]);
    expect(await told(kind)).toEqual(['b engine.worse 3']);
    expect(await written(before)).toEqual(both('worse', 'worse', 'worse'));
    expect(await one.row()).toMatchObject({ state: 'watching', rev });
    expect(await one.inUse()).toBe('new');
    // An hour later nothing of it is told again.
    await tick({ now: new Date(Date.now() + HOUR) });
    expect(await told(kind)).toEqual(['b engine.worse 3']);
  });

  it('of the AI that turned worse goes back', async () => {
    const kind = await stand(t);
    const one = await watched(kind);
    verdicts.set(one.id, WORSE);
    const before = await all();
    await tick();
    const end = { state: 'ended', outcome: 'returned', outcomeCode: 'worse:0' };
    expect(await one.row()).toMatchObject(end);
    expect(await one.inUse()).toBe('old');
    expect(await written(before)).toEqual(both('returned'));
    expect(await told(kind)).toEqual([]);
    expect((await indexOf(t.tenantId))[one.id]).toMatchObject({ state: 'ended' });
  });

  it.each(['the kind', 'the tenant'])(
    'stays after 14 days without the time it was switched off for %s, which is noted once each way',
    async (who) => {
      const kind = await stand(t);
      const start = Date.now();
      const one = await watched(kind);
      const on = (days: number) => tick({ now: new Date(start + days * DAY + MINUTE) });
      const { tenantId } = t;
      const [scope, id] =
        who === 'the kind' ? [`kind:${kind.key}`, null] : [`tenant:${tenantId}`, tenantId];
      const before = await all();
      await on(1);
      await turn(scope, true, id);
      // Worse figures move nothing meanwhile.
      verdicts.set(one.id, WORSE);
      for (const day of [2, 3, 4]) await on(day);
      verdicts.set(one.id, QUIET);
      await turn(scope, false, id);
      for (const day of [5, 14, 16.9]) await on(day);
      expect(await names(one)).toEqual(['applied', 'off', 'on']);
      expect(await one.row()).toMatchObject({ state: 'watching' });
      await on(17);
      const end = { state: 'ended', outcome: 'applied', outcomeCode: 'watched' };
      expect(await one.row()).toMatchObject(end);
      expect(await one.inUse()).toBe('new');
      expect(kind.calls.map(({ what }) => what)).toEqual(['apply', 'finish']);
      expect(await written(before)).toEqual(both('off', 'on', 'ended'));
    },
  );
});

describe('something else is in use by now', () => {
  it.each(['a wanted return', 'worse figures'])(
    '%s: the test ends once, and staff are told once',
    async (why) => {
      const kind = await stand(t);
      const one = await watched(kind);
      await one.put('other');
      if (why === 'worse figures') verdicts.set(one.id, WORSE);
      else await wantBack(one);
      const before = await all();
      expect((await tick()).errors).toEqual([]);
      const end = { state: 'ended', outcome: 'stopped', outcomeCode: 'undo_blocked' };
      expect(await one.row()).toMatchObject(end);
      expect(await one.inUse()).toBe('other');
      const refused = { undone_at: null, undo_code: 'changed_since' };
      expect(await one.record()).toMatchObject(refused);
      expect((await one.record())?.undo_refused_at).not.toBeNull();
      const last = (await eventsOf(one)).at(-1);
      expect(last).toMatchObject({ event: 'stopped', origin: 'watch', detail: { undone: false } });
      expect(await written(before)).toEqual(both('returned'));
      expect(await told(kind)).toEqual(['b engine.undo_blocked 1']);
      const after = await all(one);
      for (const later of [0, HOUR, DAY]) await tick({ now: new Date(Date.now() + later) });
      expect(await all(one)).toEqual(after);
      expect(await told(kind)).toEqual(['b engine.undo_blocked 1']);
    },
  );

  it('a winner is not put over it: the test ends with the code `changed_since`', async () => {
    const one = await running(await stand(t));
    verdicts.set(one.id, WINS);
    await one.put('other');
    const before = await all();
    expect(await watchTenantTest(dbOf(), SYSTEM, one.id, new Date())).toBe('end');
    const end = { state: 'ended', outcome: 'stopped', outcomeCode: 'changed_since' };
    expect(await one.row()).toMatchObject(end);
    expect(await one.inUse()).toBe('other');
    expect(await names(one)).toEqual(['stopped']);
    expect(await written(before)).toEqual(both('stop'));
    const after = await all(one);
    await tick();
    expect(await all(one)).toEqual(after);
  });
});

describe('what changed between the read and the move', () => {
  /** The figures `first`, and `act` done before the first reader gets them; then `then`. */
  const meanwhile = (
    one: Case,
    first: Verdict,
    act: () => Promise<unknown>,
    then: Verdict = first,
  ) => {
    let isFirst = true;
    verdicts.set(one.id, async () => {
      if (!isFirst) return then;
      isFirst = false;
      await act();
      return first;
    });
  };
  const grow = (one: Case) => setTenantShares(dbOf(), actsAs(STAFF)[0], one.id, SHARES);

  it('a touch dropped the winner: nothing is written, the next run decides anew', async () => {
    const one = await running(await stand(t));
    const { watchedUntil } = await one.row();
    let after: unknown;
    meanwhile(one, WINS, async () => {
      await dropB(one);
      after = await all(one);
    });
    expect((await tick()).errors).toEqual([]);
    expect(await all(one)).toEqual(after);
    expect((await one.row()).watchedUntil).toBe(watchedUntil);
    // These figures are older than the drop.
    await tick();
    expect(await all(one)).toEqual(after);
    expect((await one.row()).watchedUntil).not.toBe(watchedUntil);
    expect(await one.inUse()).toBe('old');
  });

  it('new shares: an apply with the old `rev` does not end the test', async () => {
    const one = await running(await stand(t));
    meanwhile(one, WINS, () => grow(one));
    expect(await watchTenantTest(dbOf(), SYSTEM, one.id, new Date())).toBe('stay');
    expect(await one.row()).toMatchObject({ state: 'running', rev: 3 });
    expect(await one.inUse()).toBe('old');
    await tick();
    expect(await one.row()).toMatchObject({ state: 'watching', winner: 'b' });
  });

  it('new shares and what is in use: only the next run ends the test', async () => {
    const one = await running(await stand(t));
    meanwhile(one, WINS, async () => {
      await grow(one);
      await one.put('other');
    });
    await tick();
    expect(await names(one)).toEqual(['stage']);
    await tick();
    expect(await one.row()).toMatchObject({ state: 'ended', outcomeCode: 'changed_since' });
    expect(await one.inUse()).toBe('other');
  });

  it('a touch wants the return while there is nothing to do: the test is not confirmed', async () => {
    const one = await watched(await stand(t));
    const { watchedUntil } = await one.row();
    meanwhile(one, QUIET, () => wantBack(one));
    await tick({ now: new Date(Date.now() + MINUTE) });
    expect(await one.row()).toMatchObject({ returnWanted: 'price_floor', watchedUntil });
    await tick();
    expect(await one.row()).toMatchObject({ state: 'ended', outcome: 'returned' });
  });

  it('the mode: it is not applied, and waits for staff in the next run', async () => {
    const kind = await stand(t);
    const one = await running(kind);
    const before = await all(one);
    meanwhile(one, WINS, () => mode(kind.key, 'staff_first'));
    expect((await tick()).errors).toEqual([]);
    expect(await all(one)).toEqual(before);
    await tick();
    expect(await one.row()).toMatchObject({ state: 'waits', winner: 'b' });
  });

  it('the figures: `applyTenantVersion` reads them again and refuses', async () => {
    const one = await running(await stand(t));
    const before = await all(one);
    meanwhile(one, WINS, async () => {}, QUIET);
    expect((await tick()).errors).toEqual([]);
    expect(await all(one)).toEqual(before);
  });

  it('a test that is over meanwhile, one of nobody, and a caller who is no system', async () => {
    const one = await running(await stand(t));
    const look = (actor = SYSTEM, id = one.id, db = dbOf()) =>
      watchTenantTest(db, actor, id, new Date());
    await expect(look({ ...SYSTEM, staffId: newId() })).rejects.toThrow(ForbiddenError);
    await expect(look({ ...SYSTEM, userId: newId() })).rejects.toThrow(ForbiddenError);
    await expect(look(SYSTEM, newId())).rejects.toThrow('not_found');
    // The id of one tenant with the database of another.
    await expect(look(SYSTEM, one.id, dbOf(await newTenant()))).rejects.toThrow('not_found');
    const why = { outcome: 'stopped', code: 'by_staff' } as const;
    await stopTenantTest(dbOf(), actsAs(STAFF)[0], one.id, why);
    const before = await all(one);
    expect(await look()).toBe('stay');
    expect(await all(one)).toEqual(before);
  });
});

describe('two at once, and one that dies', () => {
  /** One test for each sort of change of a run. */
  async function several(): Promise<Case[]> {
    const back = await watched(await stand(t));
    await wantBack(back);
    const drops = await running(await stand(t));
    const wins = await running(await stand(t));
    const warns = await watched(await stand(t), STAFF);
    const off = await running(await stand(t));
    await turn(`kind:${off.kind.key}`, true);
    for (const { id } of [drops, warns]) verdicts.set(id, WORSE);
    verdicts.set(wins.id, WINS);
    return [back, drops, wins, warns, off];
  }
  async function isDone(some: Case[]): Promise<void> {
    const ends = await Promise.all(
      some.map(async (one) => [await names(one), (await one.row()).state, await one.inUse()]),
    );
    expect(ends).toEqual([
      [['applied', 'returned'], 'ended', 'old'],
      [['dropped'], 'running', 'old'],
      [['applied'], 'watching', 'new'],
      [['applied', 'worse'], 'watching', 'new'],
      [['off'], 'running', 'old'],
    ]);
    expect(some[0]?.kind.calls.filter(({ what }) => what === 'undo')).toHaveLength(1);
  }

  it('two runs do each move once', async () => {
    const some = await several();
    const [one, two] = await Promise.all([tick(), tick()]);
    expect([one.errors, two.errors]).toEqual([[], []]);
    await isDone(some);
    expect(await told(some[3]?.kind as Stand)).toEqual(['b engine.worse 1']);
  });

  it.each(['the return', 'a stop by staff'])(
    '%s of another process between the row of the test and the one of its apply: the look is lost',
    async (who) => {
      const one = await watched(await stand(t));
      const isReturn = who === 'the return';
      if (isReturn) await wantBack(one);
      const why = { outcome: 'stopped', code: 'by_staff' } as const;
      const takeBack = () =>
        isReturn
          ? tick({ steps: [returnsStep()] })
          : stopTenantTest(dbOf(), actsAs(STAFF)[0], one.id, why);
      let isFirst = true;
      const real = dbOf();
      const db: TenantDb = {
        ...real,
        read: (fn) =>
          real.read((tx) =>
            fn({
              ...tx,
              query: async (text, params) => {
                const rows = await tx.query(text, params);
                if (isFirst && /from tenant\.experiments\b/.test(text)) {
                  isFirst = false;
                  await takeBack();
                }
                return rows as never;
              },
            }),
          ),
      };
      expect(await watchTenantTest(db, SYSTEM, one.id, new Date())).toBe('stay');
      expect(isFirst).toBe(false);
      expect((await one.row()).state).toBe('ended');
      expect(await names(one)).toEqual(['applied', isReturn ? 'returned' : 'stopped']);
      expect(await one.inUse()).toBe('old');
    },
  );

  it('a watched winner without its record is said, whoever looks', async () => {
    const one = await watched(await stand(t));
    await wantBack(one);
    await asTenantOwner(
      t,
      'delete from tenant.experiment_applies where tenant_id = $1::uuid and test_id = $2::uuid',
      [t.tenantId, one.id],
    );
    await expect(watchTenantTest(dbOf(), SYSTEM, one.id, new Date())).rejects.toThrow('no_apply');
  });

  it.each([1, 2, 3, 4, 5])('killed after change %i, the next run does the rest', async (n) => {
    const some = await several();
    let commits = 0;
    dbFaults.change = (given) => {
      if (commits >= n) throw new Error('the process is dead');
      commits += 1;
      return given;
    };
    const confirms = async () =>
      (await writtenFor(t)).audits.filter(({ action }) => action === 'experiments.confirm').length;
    await tick();
    dbFaults.change = null;
    // It died before the end, so it confirmed nothing.
    expect([commits, await confirms()]).toEqual([n, 0]);
    await tick();
    await isDone(some);
    expect(await confirms()).toBe(1);
  });

  it.each(['a stop', 'an apply'])(
    '%s by staff while a note waits for the row: it is first',
    async (who) => {
      const kind = await stand(t);
      const one = await running(kind);
      await turn(`kind:${kind.key}`, true);
      let commit = () => {};
      const released = new Promise<void>((resolve) => {
        commit = resolve;
      });
      const holder = new Promise<number>((resolve) => {
        dbFaults.change = (given) => {
          dbFaults.change = null;
          return {
            ...given,
            apply: async (tx) => {
              const answer = await given.apply(tx);
              const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
              resolve(own?.pid as number);
              await released;
              return answer;
            },
          };
        };
      });
      const why = { outcome: 'stopped', code: 'by_staff' } as const;
      const byStaff =
        who === 'a stop' ? stopTenantTest(dbOf(), actsAs(STAFF)[0], one.id, why) : one.use(STAFF);
      const pid = await holder;
      const ticking = tick();
      await waitsFor(t.target, pid);
      commit();
      await byStaff;
      expect((await ticking).errors).toEqual([]);
      expect(await names(one)).toEqual([who === 'a stop' ? 'stopped' : 'applied']);
    },
  );

  it('the confirmation passes by a row that somebody holds', async () => {
    const kind = await stand(t);
    const [held, free] = [await running(kind), await running(kind)];
    const before = (await held.row()).watchedUntil;
    const now = new Date();
    await withConn('migrator', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      await c.query('select 1 from tenant.experiments where id = $1::uuid for update', [held.id]);
      await tick({ now });
      await c.query('rollback');
    });
    expect((await held.row()).watchedUntil).toBe(before);
    expect((await free.row()).watchedUntil).toBe(confirmedAt(now));
  });
});

describe('who is confirmed', () => {
  it('a test with nothing to do, for 3 hours, in one change for all without a word of a test', async () => {
    const kind = await stand(t);
    const [one, other] = [await running(kind), await running(kind)];
    const [before, { rev, updatedAt }] = [await all(one), await one.row()];
    const now = new Date();
    expect(await tick({ now })).toEqual({ errors: [], again: false });
    expect(await all(one)).toEqual(before);
    for (const { id } of [one, other]) {
      const row = await readTenantTest(dbOf(), id);
      expect(row).toMatchObject({ rev, watchedUntil: confirmedAt(now) });
    }
    expect((await one.row()).updatedAt).toBe(updatedAt);
    const { audits, outbox } = await writtenFor(t);
    const confirms = (rows: Record<string, unknown>[], name: string) =>
      rows.filter((row) => row[name] === 'experiments.confirm');
    expect(confirms(audits, 'action')).toMatchObject([
      { object_id: t.tenantId, detail: { confirmed: 2 } },
    ]);
    expect(confirms(outbox, 'topic')).toMatchObject([{ payload: { confirmed: 2 } }]);
    // Staff who looked before the run go on.
    await setTenantShares(dbOf(), actsAs(STAFF)[0], one.id, SHARES, { rev });
  });

  it('nobody: then no change is made', async () => {
    const kind = await stand(t);
    await running(kind, { watchedBy: 'kind' });
    await tick();
    expect((await writtenFor(t)).audits).toEqual([]);
  });

  it('not one whose return failed, and the others are', async () => {
    const [broken, fine] = [await stand(t), await stand(t)];
    broken.over.undo = () => Promise.reject(new Error('it cannot be put back'));
    const [one, other] = [await watched(broken), await watched(fine)];
    await wantBack(one);
    const { watchedUntil } = await one.row();
    const now = new Date(Date.now() + MINUTE);
    expect((await tick({ now })).errors).toEqual([
      'it cannot be put back',
      'it cannot be put back',
    ]);
    expect(await one.row()).toMatchObject({ state: 'watching', watchedUntil });
    expect((await other.row()).watchedUntil).toBe(confirmedAt(now));
    broken.over = {};
    await tick();
    expect(await one.row()).toMatchObject({ outcome: 'returned' });
  });

  it('not one that could not be checked against the newest list', async () => {
    const kind = await stand(t);
    const one = await running(kind);
    const { watchedUntil } = await one.row();
    await saveList(kind.key, { ...LIST, price_floor: 600 });
    await tick({ steps: [returnsStep(), watchStep()] });
    expect((await one.row()).watchedUntil).toBe(watchedUntil);
    const now = new Date();
    await tick({ now });
    expect((await one.row()).watchedUntil).toBe(confirmedAt(now));
  });

  it('not one whose figures cannot be read: the run fails, and holds up no other', async () => {
    const kind = await stand(t);
    const [one, other] = [await running(kind), await running(kind)];
    const { watchedUntil } = await one.row();
    verdicts.set(one.id, () => Promise.reject(new Error('no figures')));
    const now = new Date();
    expect((await tick({ now })).errors).toEqual(['no figures']);
    expect((await one.row()).watchedUntil).toBe(watchedUntil);
    expect((await other.row()).watchedUntil).toBe(confirmedAt(now));
  });

  it('none of a kind whose figures never come, after the first one was waited for', async () => {
    const [silent, fine] = [await stand(t), await stand(t)];
    const ones = [await running(silent), await running(silent)];
    const other = await running(fine);
    const asked: string[] = [];
    for (const { id } of ones) {
      verdicts.set(id, () => {
        asked.push(id);
        return new Promise(() => {});
      });
    }
    const now = new Date();
    await tick({ now, steps: [watchStep({ forMs: 20_000 })] });
    expect(asked).toHaveLength(1);
    expect((await other.row()).watchedUntil).toBe(confirmedAt(now));
    for (const one of ones) expect((await one.row()).watchedUntil).not.toBe(confirmedAt(now));
  });

  it('the others of a kind when the run is tried again, however many of its tests never answer', async () => {
    const kind = await stand(t);
    const [first, second, worse, fine] = [
      ...[await watched(kind), await watched(kind)],
      ...[await watched(kind), await watched(kind)],
    ] as [Case, Case, Case, Case];
    // In the order in which a run looks at them.
    for (const [i, one] of [first, second, worse, fine].entries()) {
      await change(one, 'watched_until', ago(-HOUR - i * MINUTE));
    }
    const asked: string[] = [];
    for (const { id } of [first, second]) {
      verdicts.set(id, () => {
        asked.push(id);
        return new Promise(() => {});
      });
    }
    verdicts.set(worse.id, WORSE);
    const now = new Date();
    const steps = [watchStep()];
    for (let i = 0; i < 3; i += 1) {
      expect((await tick({ now, steps })).errors).toEqual(['no answer within 2000 ms']);
    }
    // Each run waits for one of them.
    expect(asked).toHaveLength(3);
    expect(await worse.row()).toMatchObject({ state: 'ended', outcomeCode: 'worse:0' });
    expect(await worse.inUse()).toBe('old');
    expect((await fine.row()).watchedUntil).toBe(confirmedAt(now));
    // One that answers again is looked at in its turn, and confirmed.
    for (const { id } of [first, second]) verdicts.set(id, QUIET);
    expect((await tick({ now, steps })).errors).toEqual([]);
    for (const one of [first, second])
      expect((await one.row()).watchedUntil).toBe(confirmedAt(now));
  }, 20_000);

  it('not one whose winner a limit stops now: the run fails, and nothing is applied', async () => {
    const kind = await stand(t);
    const one = await running(kind);
    verdicts.set(one.id, WINS);
    kind.facts.set('new', { price: 100 });
    const [before, { watchedUntil }] = [await all(one), await one.row()];
    expect((await tick()).errors).toEqual(['price_floor']);
    expect(await all(one)).toEqual(before);
    expect((await one.row()).watchedUntil).toBe(watchedUntil);
  });

  it('not one of a kind that this process does not know, also when its return is wanted', async () => {
    const kind = await stand(t);
    const [one, back] = [await running(kind), await watched(kind)];
    await wantBack(back);
    verdicts.set(one.id, WORSE);
    const [before, { watchedUntil }] = [await all(one, back), await one.row()];
    removeTestKindForTests(kind.key);
    // No failure of the run: every try would only say the same.
    expect(await tick()).toEqual({ errors: [], again: false });
    expect(await all(one, back)).toEqual(before);
    expect((await one.row()).watchedUntil).toBe(watchedUntil);
    const look = watchTenantTest(dbOf(), SYSTEM, one.id, new Date());
    await expect(look).rejects.toThrow('unknown_kind');
  });

  it('never one that its kind watches itself, and it is not moved', async () => {
    const kind = await stand(t);
    const one = await running(kind, { watchedBy: 'kind' });
    const back = await running(kind, {
      ...{ watchedBy: 'kind', state: 'watching', winner: 'b', watchFrom: ago(20 * DAY) },
      returnWanted: 'price_floor',
    });
    verdicts.set(one.id, WORSE);
    const [before, { watchedUntil }] = [await all(one, back), await one.row()];
    expect((await tick()).errors).toEqual([]);
    expect(await all(one, back)).toEqual(before);
    expect((await one.row()).watchedUntil).toBe(watchedUntil);
  });
});

describe('the platform is out of reach', () => {
  const away = () => Promise.reject(new Error('the platform is away'));

  it.each(['fails', 'hangs'] as const)(
    'it %s: a wanted return is done at once, nothing else is decided or confirmed',
    async (how) => {
      const back = [await watched(await stand(t)), await watched(await stand(t))];
      for (const one of back) await wantBack(one);
      const worse = await watched(await stand(t));
      verdicts.set(worse.id, WORSE);
      const [before, { watchedUntil }] = [await all(), await worse.row()];
      dbFaults.unreadable = how;
      const hang = () => new Promise<never>(() => {});
      dbFaults.indexPut = how === 'hangs' ? hang : away;
      dbFaults.touch = how === 'hangs' ? hang : away;
      const begun = performance.now();
      expect(await tick({ steps: [returnsStep()] })).toEqual({ errors: [], again: false });
      expect(performance.now() - begun).toBeLessThan(5_000);
      for (const one of back) {
        expect(await one.row()).toMatchObject({ state: 'ended', outcome: 'returned' });
        expect(await one.inUse()).toBe('old');
      }
      expect(await written(before)).toEqual(both('returned', 'returned'));
      const after = await all(worse);
      const { errors, again } = await tick({ steps: [watchStep()] });
      expect([errors.length, again]).toEqual([1, false]);
      expect(await all(worse)).toEqual(after);
      expect((await worse.row()).watchedUntil).toBe(watchedUntil);
      // The whole job writes the index rows once the platform is there again.
      Object.assign(dbFaults, { unreadable: false, indexPut: null, touch: null });
      await tenantTick(context().ctx);
      expect(await worse.row()).toMatchObject({ outcome: 'returned' });
      const index = await indexOf(t.tenantId);
      for (const { id } of back) expect(index[id]).toMatchObject({ state: 'ended' });
    },
  );

  it('the counts alone: nothing is decided on figures and nothing confirmed', async () => {
    const one = await running(await stand(t));
    verdicts.set(one.id, WORSE);
    const [before, { watchedUntil }] = [await all(one), await one.row()];
    dbFaults.counts = away;
    expect((await tick()).errors).toEqual(['the platform is away']);
    expect(await all(one)).toEqual(before);
    expect((await one.row()).watchedUntil).toBe(watchedUntil);
    // A return that is wanted after the step `returns` is still done by the watch.
    const back = await watched(await stand(t));
    await wantBack(back);
    dbFaults.unreadable = 'fails';
    expect(await watchTenantTest(dbOf(), SYSTEM, back.id, new Date())).toBe('return');
    expect(await back.inUse()).toBe('old');
  });

  it('what staff could not be told is told by a later run, once', async () => {
    const [ofStaff, blocked] = [await stand(t), await stand(t)];
    const worse = await watched(ofStaff, STAFF);
    verdicts.set(worse.id, WORSE);
    const back = await watched(blocked);
    await wantBack(back);
    await back.put('other');
    dbFaults.touch = away;
    expect((await tick()).errors).toEqual(['the platform is away', 'the platform is away']);
    expect((await back.row()).outcomeCode).toBe('undo_blocked');
    expect(await names(worse)).toEqual(['applied', 'worse']);
    dbFaults.touch = null;
    for (const later of [0, HOUR, 2 * HOUR]) {
      await tick({ now: new Date(Date.now() + later) });
      const isLater = later > 0;
      expect(await told(ofStaff)).toEqual(isLater ? ['b engine.worse 1'] : []);
      expect(await told(blocked)).toEqual(isLater ? ['b engine.undo_blocked 1'] : []);
    }
    expect(await names(worse)).toEqual(['applied', 'worse']);
  });
});

describe('the account is not open', () => {
  /** `since`: for how many days the tenant has not paid; null: it has. */
  const unpaid = (since: number | null) =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_billing (tenant_id, past_due_since)
         values ($1::uuid, now() - $2::int * interval '1 day')
         on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
        [t.tenantId, since],
      ),
    );
  const stageNow = async () => (await platformApi().billing_stage(t.tenantId)).stage;
  const notes = async (one: Case) =>
    (await eventsOf(one)).map(({ event, detail }) => [event, (detail as { code?: string }).code]);

  it.each([
    ['restricted', 20],
    ['shut', 40],
  ] as const)(
    '%s: no winner is applied, no version dropped, no test ended or confirmed, until it is paid again',
    async (stage, days) => {
      const [wins, drops, ends] = [
        await running(await stand(t)),
        await running(await stand(t)),
        await running(await stand(t)),
      ];
      const every = [wins, drops, ends];
      verdicts.set(wins.id, WINS);
      verdicts.set(drops.id, WORSE);
      verdicts.set(ends.id, { ...QUIET, state: 'undecided' });
      await unpaid(days);
      expect(await stageNow()).toBe(stage);
      const before = await all();
      const rows = await Promise.all(every.map((one) => one.row()));
      for (const hours of [0, 1, 2]) {
        const now = new Date(Date.now() + hours * HOUR);
        expect(await tick({ now })).toEqual({ errors: [], again: false });
      }
      // Neither moved nor confirmed: after 3 hours the guard gives everybody the old version.
      expect(await Promise.all(every.map((one) => one.row()))).toEqual(rows);
      expect(await wins.inUse()).toBe('old');
      expect(await written(before)).toEqual(both('off', 'off', 'off'));
      for (const one of every) expect(await notes(one)).toEqual([['off', 'account_not_open']]);

      await unpaid(null);
      expect(await stageNow()).toBe('ok');
      const now = new Date(Date.now() + 3 * HOUR);
      expect((await tick({ now })).errors).toEqual([]);
      expect(await wins.row()).toMatchObject({ state: 'watching', winner: 'b' });
      expect(await wins.inUse()).toBe('new');
      expect((await drops.row()).versions.map((v) => v.dropCode)).toEqual([null, 'worse:0', null]);
      expect(await ends.row()).toMatchObject({ state: 'ended', outcome: 'undecided' });
      expect(await names(wins)).toEqual(['off', 'on', 'applied']);
    },
  );

  it('the days of a watched winner stand still, it is not confirmed, and they go on where they stood', async () => {
    const kind = await stand(t);
    const start = Date.now();
    const one = await watched(kind);
    const on = (days: number) => tick({ now: new Date(start + days * DAY + MINUTE) });
    await on(1);
    const { watchedUntil } = await one.row();
    expect(watchedUntil).toBe(confirmedAt(new Date(start + DAY + MINUTE)));
    await unpaid(40);
    // Worse figures move nothing meanwhile, and neither do the 14 days.
    verdicts.set(one.id, WORSE);
    for (const day of [2, 3, 20]) expect((await on(day)).errors).toEqual([]);
    expect(await one.row()).toMatchObject({ state: 'watching', watchedUntil });
    verdicts.set(one.id, QUIET);
    await unpaid(null);
    // Off from day 2 to day 21: the end comes 19 days later.
    for (const day of [21, 32.9]) await on(day);
    expect(await one.row()).toMatchObject({
      ...{ state: 'watching' },
      watchedUntil: confirmedAt(new Date(start + 32.9 * DAY + MINUTE)),
    });
    await on(33);
    expect(await one.row()).toMatchObject({ state: 'ended', outcome: 'applied' });
    expect(await names(one)).toEqual(['applied', 'off', 'on', 'finished']);
  });

  it('a winner that waits for staff is not declined for the days it was not', async () => {
    const one = await waiting(await stand(t), 29 * DAY);
    await unpaid(20);
    await tick();
    await tick({ now: new Date(Date.now() + 5 * DAY) });
    await unpaid(null);
    await tick({ now: new Date(Date.now() + 5 * DAY + HOUR) });
    expect(await one.row()).toMatchObject({ state: 'waits', winner: 'b' });
    await tick({ now: new Date(Date.now() + 6 * DAY + 2 * HOUR) });
    expect(await one.row()).toMatchObject({ state: 'ended', outcome: 'declined' });
  });

  it('a wanted return is made all the same, by the job and by whoever ticks the test', async () => {
    const [byJob, byWatch, byKind] = [
      await watched(await stand(t)),
      await watched(await stand(t)),
      await watched(await stand(t)),
    ];
    await unpaid(40);
    for (const one of [byJob, byWatch, byKind]) await wantBack(one);
    expect(await watchTenantTest(dbOf(), SYSTEM, byWatch.id, new Date())).toBe('return');
    expect(await tickTenantTest(dbOf(), SYSTEM, byKind.id, new Date())).toMatchObject({
      outcome: 'returned',
    });
    expect((await tick()).errors).toEqual([]);
    for (const one of [byJob, byWatch, byKind]) {
      expect(await one.row()).toMatchObject({ state: 'ended', outcome: 'returned' });
      expect(await one.inUse()).toBe('old');
    }
  });

  it('`tickTenantTest` and `watchTenantTest` put nothing into use either', async () => {
    const one = await running(await stand(t));
    verdicts.set(one.id, WINS);
    await unpaid(20);
    expect(await watchTenantTest(dbOf(), SYSTEM, one.id, new Date())).toBe('stay');
    const report = await tickTenantTest(dbOf(), SYSTEM, one.id, new Date());
    expect(report).toMatchObject({ state: 'running' });
    expect(await one.inUse()).toBe('old');
    await unpaid(null);
    expect(await watchTenantTest(dbOf(), SYSTEM, one.id, new Date())).toBe('apply');
  });

  it('a switch of staff is noted as theirs, and a closed or unknown tenant is not open', async () => {
    const kind = await stand(t);
    const one = await running(kind);
    await turn(`kind:${kind.key}`, true);
    await unpaid(40);
    await tick();
    expect(await notes(one)).toEqual([['off', undefined]]);
    await turn(`kind:${kind.key}`, false);
    const isOff = { off: true, isAccountOpen: false, offCode: 'account_not_open' };
    expect(await tenantPolicyNow(kind.key, t.tenantId)).toMatchObject(isOff);
    expect(await tenantPolicyNow(kind.key, newId())).toMatchObject(isOff);
    await unpaid(null);
    const isOn = { off: false, isAccountOpen: true, offCode: null };
    expect(await tenantPolicyNow(kind.key, t.tenantId)).toMatchObject(isOn);
    const status = (to: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query('update platform.tenants set status = $2 where id = $1::uuid', [t.tenantId, to]),
      );
    await status('closed');
    expect(await tenantPolicyNow(kind.key, t.tenantId)).toMatchObject(isOff);
    await status('active');
  });

  it('who saw what is still deleted 30 days after a test ended', async () => {
    const ended = await plantTest(t, { ...endedAt(daysAgo(31)), kind: (await stand(t)).key });
    await plantUnits(t, ended, 3);
    expect(await unitCounts(t)).toEqual({ [ended]: 3 });
    await unpaid(40);
    await tenantTick(context().ctx);
    expect(await unitCounts(t)).toEqual({});
  });
});

it('without a run for 3 hours everybody has the old version, until the next one', async () => {
  await grantTenantFeature(t.tenantId, 'experiments.core');
  const kind = await stand(t);
  const one = await watched(kind);
  const start = Date.now();
  let clock = start;
  const undo = policySeamForTests({ clock: () => clock });
  const { tenantId } = t;
  const row = await one.row();
  let unit = `visitor:${newId()}`;
  while (drawArm(row, unit).version !== 'b') unit = `visitor:${newId()}`;
  const given = async (minutes: number) => {
    clock = start + minutes * MINUTE;
    forgetOpenTests(tenantId);
    const about = { tenantId, kind: kind.key, subject: one.subject, act: 'use' };
    const known = await tenantArmFor(dbOf(), { ...about, unit });
    const nobody = await tenantArmFor(dbOf(), { ...about, unit: null });
    return [known.version, nobody.version, known.why === 'paused'];
  };
  try {
    await tick({ now: new Date(start) });
    expect(await given(179)).toEqual(['b', 'b', false]);
    expect(await given(181)).toEqual(['a', 'a', true]);
    await tick({ now: new Date(clock) });
    expect(await given(181.5)).toEqual(['b', 'b', false]);
    expect(await one.inUse()).toBe('new');
  } finally {
    undo();
  }
});

describe('the time of a run', () => {
  it('that is cut off commits nothing any more, whatever the move', async () => {
    const [drops, wins, changed, ends] = [
      await running(await stand(t)),
      await running(await stand(t)),
      await running(await stand(t)),
      await running(await stand(t)),
    ];
    const waits = await running(await stand(t));
    await mode(waits.kind.key, 'staff_first');
    const declines = await waiting(await stand(t), 31 * DAY);
    const [back, worse] = [await watched(await stand(t)), await watched(await stand(t), STAFF)];
    const over = await watched(await stand(t));
    await wantBack(back);
    await change(over, 'watch_from', ago(15 * DAY));
    for (const { id } of [wins, changed, waits]) verdicts.set(id, WINS);
    for (const { id } of [drops, worse]) verdicts.set(id, WORSE);
    verdicts.set(ends.id, { ...QUIET, state: 'undecided' });
    await changed.put('other');
    const before = await all();
    // The run is cut off in each change, just before its last step: nothing of it is written.
    let run = new AbortController();
    const cut = new Set<string>();
    dbFaults.change = (given) => ({
      ...given,
      audit: (result) => {
        cut.add(given.action);
        run.abort(new Error('cut off'));
        return given.audit(result);
      },
    });
    const look = async ({ id }: Case) => {
      run = new AbortController();
      const watch = {
        ...{ db: dbOf(), actor: SYSTEM },
        commit: commitIn({ db: dbOf(), signal: run.signal }),
        policy: (key: string) => tenantPolicyNow(key, t.tenantId),
      };
      await expect(lookAtTenantTest(watch, id, new Date())).rejects.toThrow('cut off');
    };
    const every = [drops, wins, changed, ends, waits, declines, back, worse, over];
    for (const one of every) await look(one);
    expect(await all()).toEqual(before);
    dbFaults.change = null;
    expect((await tick()).errors).toEqual([]);
    const { audits } = await written(before);
    const each = ['applied', 'declined', 'dropped', 'ended', 'returned', 'stop', 'stop', 'waits'];
    expect(audits.toSorted()).toEqual(both(...each, 'worse').audits);
    // An apply that finds something else in use is refused, and then the test is ended.
    expect([...cut].sort()).toEqual([...new Set(both(...each, 'worse').audits)]);
  });

  it('a signal that ends in the middle: nothing is begun after it, the next run does the rest', async () => {
    const kind = await stand(t);
    const some = [await running(kind), await running(kind), await running(kind)];
    for (const { id } of some) verdicts.set(id, WORSE);
    const wanted = [await watched(kind), await watched(kind)];
    for (const one of wanted) await wantBack(one);
    /** A run of one step, which ends at the first test that has moved. */
    const cutAfterOne = async (step: TenantTickStep) => {
      const run = new AbortController();
      const listed = [...some, ...wanted];
      const revs = async () =>
        (await Promise.all(listed.map((one) => one.row()))).map((r) => r.rev);
      const before = await revs();
      dbFaults.change = (given) => ({
        ...given,
        // The next statement of the job is after the commit of this one.
        events: (result) => {
          setImmediate(() => run.abort());
          return given.events(result);
        },
      });
      const ended = await tick({ steps: [step], over: { signal: run.signal } });
      dbFaults.change = null;
      expect(ended.errors).toEqual([]);
      const after = await revs();
      expect(after.filter((rev, i) => rev !== before[i])).toHaveLength(1);
    };
    await cutAfterOne(returnsStep());
    const isBack = async () =>
      (await Promise.all(wanted.map((one) => one.row()))).filter((row) => row.state === 'ended');
    expect(await isBack()).toHaveLength(1);

    // One change, and no confirmation after the end.
    await cutAfterOne(watchStep());
    expect((await writtenFor(t)).audits.map(({ action }) => action)).not.toContain(
      'experiments.confirm',
    );
    await tick();
    expect(await isBack()).toHaveLength(2);
    for (const one of some) expect(await names(one)).toEqual(['dropped']);
  });

  it('that is over goes on a second later with the oldest confirmation, and then ends', async () => {
    const kind = await stand(t);
    const some = [3, 1, 2].map((i) => ({ i, watchedUntil: ago(-i * MINUTE) }));
    const tests: Case[] = [];
    for (const { watchedUntil } of some) tests.push(await running(kind, { watchedUntil }));
    const asked: string[] = [];
    for (const { id } of tests) {
      verdicts.set(id, async () => {
        asked.push(id);
        await new Promise((resolve) => setTimeout(resolve, 1_100));
        return QUIET;
      });
    }
    const now = new Date();
    const at = (ms: number) => ({
      now: new Date(now.getTime() + ms),
      steps: [watchStep({ forMs: 1_000 })],
    });
    const [last, first, middle] = tests.map(({ id }) => id);
    expect(await tick(at(0))).toEqual({ errors: [], again: true });
    expect(await tick(at(1_000))).toEqual({ errors: [], again: true });
    // All were looked at in this hour, so it is not run again for ever.
    expect(await tick(at(2_000))).toEqual({ errors: [], again: false });
    expect(asked).toEqual([first, middle, last]);
    expect(await tick(at(3_000))).toEqual({ errors: [], again: false });
  });

  it('that is over before the first test asks for no other run', async () => {
    const one = await watched(await stand(t));
    await wantBack(one);
    const steps = [returnsStep, watchStep].map((step) => step({ forMs: 0 }));
    // The time runs from the begin of the step, whose list is read first.
    expect(await tick({ steps })).toEqual({ errors: [], again: false });
  });

  it('two returns, and time for one: the job goes on', async () => {
    const kind = await stand(t);
    const two = [await watched(kind), await watched(kind)];
    for (const one of two) await wantBack(one);
    dbFaults.change = (given) => ({
      ...given,
      authorize: async (tx) => {
        await new Promise((resolve) => setTimeout(resolve, 1_100));
        return given.authorize(tx);
      },
    });
    const steps = [returnsStep({ forMs: 1_000 })];
    expect(await tick({ steps })).toEqual({ errors: [], again: true });
    expect(await tick({ steps })).toEqual({ errors: [], again: false });
    for (const one of two) expect(await one.inUse()).toBe('old');
  });

  it('for a tenant without an open test each step asks one query, and the platform nothing', async () => {
    await plantTest(t, { ...endedAt(daysAgo(2)), kind: (await stand(t)).key });
    const { ctx, statements } = jobContext(t.tenantId);
    dbFaults.asked = [];
    for (const step of [returnsStep(), watchStep()]) {
      statements.length = 0;
      expect(await step.run(ctx, new Date())).toEqual({ again: false });
      expect(statements).toHaveLength(1);
    }
    expect(dbFaults.asked).toEqual([]);
    expect((await writtenFor(t)).audits).toEqual([]);
  });

  it('for one tenant touches nothing of another', async () => {
    const kind = await stand(t);
    const mine = t;
    const theirs = await newTenant();
    t = theirs;
    const [back, drops] = [await watched(kind), await running(kind)];
    await wantBack(back);
    verdicts.set(drops.id, WORSE);
    const before = await writtenFor(theirs);
    t = mine;
    const one = await watched(kind);
    await wantBack(one);
    expect((await tick()).errors).toEqual([]);
    expect(await one.inUse()).toBe('old');
    expect(await writtenFor(theirs)).toEqual(before);
    expect([await back.inUse(), await drops.inUse()]).toEqual(['new', 'old']);
  });
});

describe('a new list stops the old version while the winner is watched', () => {
  /** `old` costs 400 and `new` 900; after the winner came into use staff ask for 500. */
  async function stopped(): Promise<Case> {
    const kind = await stand(t);
    await saveList(kind.key, { ...LIST, price_floor: 300 });
    const versions = ['old', 'new', 'third'].map((ref, i) => ({
      ...{ key: 'abc'.charAt(i) as VersionKey, ...thing(ref), droppedAt: null, dropCode: null },
    }));
    kind.facts.set('old', { price: 400 });
    const one = await running(kind, { versions });
    verdicts.set(one.id, WINS);
    await one.use(AI);
    verdicts.set(one.id, QUIET);
    await saveList(kind.key, { ...LIST, price_floor: 500 });
    await tick();
    expect(await one.row()).toMatchObject({ state: 'watching', returnWanted: null });
    return one;
  }

  it('a worse figure still sends the winner back', async () => {
    const one = await stopped();
    verdicts.set(one.id, WORSE);
    await tick();
    expect(await one.row()).toMatchObject({ state: 'ended', outcome: 'returned' });
    expect(await one.inUse()).toBe('old');
  });

  it('the 14 days still end as `applied`', async () => {
    const one = await stopped();
    await tick({ now: new Date(Date.now() + 14 * DAY + MINUTE) });
    expect(await one.row()).toMatchObject({ state: 'ended', outcome: 'applied' });
    expect(await one.inUse()).toBe('new');
  });
});

describe('the stored figures', () => {
  beforeAll(() => undoVerdicts());
  afterAll(sayVerdicts);

  /** The kind hands in all its totals, as they are now. */
  const hand = (one: Case, seq: number, rows: readonly Handed[]) =>
    putTenantTotals(dbOf(), SYSTEM, { testId: one.id, source: 'kind', seq, rows });
  /** Rows that no kind can hand in, past the check of `putTenantTotals`. */
  async function plant(one: Case, rows: readonly Handed[]): Promise<void> {
    for (const { goal, stage, version, n, sum, squares, hits } of rows) {
      await asTenantOwner(
        t,
        `insert into tenant.experiment_totals
           (tenant_id, test_id, goal, stage, version, source, n, sum, squares, hits)
         values ($1::uuid, $2::uuid, $3, $4, $5, 'planted', $6, $7, $8, $9)`,
        [t.tenantId, one.id, goal, stage, version, n, sum, squares, hits],
      );
    }
  }
  const kept = async (one: Case) =>
    (await eventsOf(one)).filter(({ event }) => event === 'verdict').map(({ detail }) => detail);

  it('find a winner, which the AI puts into use, and send it back when it gets worse', async () => {
    const one = await running(await stand(t), fiveDays());
    await hand(one, 1, B_WINS);
    const before = await all();
    expect((await tick()).errors).toEqual([]);
    expect(await one.row()).toMatchObject({ state: 'watching', winner: 'b' });
    expect(await one.inUse()).toBe('new');
    // What was decided on is kept, before the move, each as a change of its own.
    expect(await written(before)).toEqual(both('verdict', 'applied'));
    expect(await kept(one)).toMatchObject([{ state: 'winner', winner: 'b', leadsDiffer: false }]);

    // From here on only what came since then counts, and that is nothing yet.
    const confirmed = new Date();
    await tick({ now: confirmed });
    expect(await one.row()).toMatchObject({
      state: 'watching',
      watchedUntil: confirmedAt(confirmed),
    });
    await hand(one, 2, [...B_WINS, ...B_WORSE_SINCE]);
    expect((await tick()).errors).toEqual([]);
    expect(await one.row()).toMatchObject({
      ...{ state: 'ended', outcome: 'returned', outcomeCode: 'worse:0' },
    });
    expect(await one.inUse()).toBe('old');
  });

  it('find a winner, which waits in the mode that leaves it to staff', async () => {
    const kind = await stand(t);
    await mode(kind.key, 'staff_first');
    const one = await running(kind, fiveDays());
    await hand(one, 1, B_WINS);
    await tick();
    await tick();
    expect(await one.row()).toMatchObject({ state: 'waits', winner: 'b' });
    expect(await one.inUse()).toBe('old');
    expect(await names(one)).toEqual(['verdict', 'waits']);
  });

  it('drop a version by a guard, and the others go on', async () => {
    const one = await running(await stand(t), fiveDays());
    await hand(one, 1, B_ANNOYS);
    await tick();
    const after = await one.row();
    expect(after.versions.map((v) => v.dropCode)).toEqual([null, 'worse:1', null]);
    expect(after.stages.at(-1)?.shares).toEqual({ a: 7000, b: 0, c: 3000 });
    const now = new Date();
    await tick({ now });
    expect(await one.row()).toMatchObject({ state: 'running', watchedUntil: confirmedAt(now) });
  });

  it('decide as they are now: a verdict that was kept before changes nothing', async () => {
    const one = await running(await stand(t), fiveDays());
    const keep = () => keepTenantVerdict(dbOf(), commitChange, SYSTEM, one.id, new Date());
    await hand(one, 1, B_WINS);
    await keep();
    expect(await kept(one)).toMatchObject([{ state: 'winner', winner: 'b' }]);
    await hand(one, 2, NOBODY_WINS);
    const { rev } = await one.row();
    await tick();
    expect(await one.row()).toMatchObject({ state: 'running', rev });
    expect(await one.inUse()).toBe('old');

    // In use, the same: a worse figure that is no longer so sends nothing back.
    await hand(one, 3, B_WINS);
    await tick();
    await hand(one, 4, [...B_WINS, ...B_WORSE_SINCE]);
    await keep();
    expect((await kept(one)).at(-1)).toMatchObject({ drop: [{ key: 'b', goal: 0 }] });
    await hand(one, 5, B_WINS);
    await tick();
    expect(await one.row()).toMatchObject({ state: 'watching', winner: 'b' });
    expect(await one.inUse()).toBe('new');
  });

  it('that change between the look and the apply put nothing into use', async () => {
    const one = await running(await stand(t), fiveDays());
    await hand(one, 1, B_WINS);
    let isLate = true;
    dbFaults.change = (change) => {
      if (change.action !== 'experiments.applied') return change;
      return {
        ...change,
        validate: async (tx) => {
          if (isLate) {
            isLate = false;
            await hand(one, 2, NOBODY_WINS);
          }
          await change.validate(tx);
        },
      };
    };
    expect((await tick()).errors).toEqual([]);
    expect(isLate).toBe(false);
    expect(await one.row()).toMatchObject({ state: 'running', winner: null, rev: 2 });
    expect(await one.inUse()).toBe('old');
  });

  it.each<[string, Partial<TestRow>, readonly Handed[]]>([
    ['is missing', {}, []],
    ['lacks a version', {}, B_WINS.filter(({ version }) => version !== 'a')],
    ['is half handed in', HALF_HANDED_IN.test, HALF_HANDED_IN.rows],
  ])('decide nothing while the report %s', async (_, over, rows) => {
    const one = await running(await stand(t), fiveDays(over));
    await plant(one, rows);
    const now = new Date();
    await tick({ now });
    expect(await one.row()).toMatchObject({
      ...{ state: 'running', rev: 2, watchedUntil: confirmedAt(now) },
    });
    await expect(one.use(AI)).rejects.toMatchObject({ code: 'no_winner' });
    expect(await one.inUse()).toBe('old');
  });

  it('never name a version that was dropped since, however far it is ahead', async () => {
    const kind = await stand(t);
    const one = await running(kind, fiveDays());
    await hand(one, 1, B_WINS);
    await dropB(one);
    const { rev, versions } = await one.row();
    expect(versions[1]?.dropCode).toBe('price_floor');
    await tick();
    expect(await one.row()).toMatchObject({ state: 'running', rev });
    expect(await one.inUse()).toBe('old');
  });

  it('that the rules refuse move nothing, before and after an apply, and nobody confirms', async () => {
    const kind = await stand(t);
    const bad = await running(kind, fiveDays());
    await plant(bad, [chose('a', 200, 40), IMPOSSIBLE(1)]);
    const won = await running(kind, fiveDays());
    await hand(won, 1, B_WINS);
    // Another try would hear the same, so the run does not fail for it.
    expect((await tick()).errors).toEqual([]);
    expect(await won.row()).toMatchObject({ state: 'watching', winner: 'b' });
    await plant(won, [chose('a', 200, 100, 2), IMPOSSIBLE(2)]);
    const before = [await bad.row(), await won.row()];
    expect((await tick()).errors).toEqual([]);
    // The confirmation too is as it was: after 3 hours everybody gets the old version.
    expect([await bad.row(), await won.row()]).toEqual(before);
    expect([await bad.inUse(), await won.inUse()]).toEqual(['old', 'new']);
    await expect(bad.use(AI)).rejects.toMatchObject({ code: 'invalid' });
  });

  it('put no winner into use whose split broke since the last verdict, and tell why it ended', async () => {
    const stages = [{ no: 1, from: ago(5 * DAY), shares: { a: 5000, b: 5000, c: 0 } }];
    const one = await running(await stand(t), fiveDays({ stages }));
    await hand(one, 1, B_WINS.slice(0, 2));
    // 240 to 160 of 400 that half of all should get: no run has counted them yet.
    await plantPlanned(t, one.id, crowd('aaabb', 80, { from: new Date(Date.now() - DAY) }));
    const report = () => tenantReportOf(dbOf(), one.id, new Date());
    expect(await report()).toMatchObject({ verdict: 'winner', winner: 'b' });
    await expect(one.use(AI)).rejects.toMatchObject({ code: 'no_winner' });
    await tick();
    expect(await one.row()).toMatchObject({ state: 'ended', outcome: 'broken' });
    expect(await one.inUse()).toBe('old');
    expect((await names(one)).filter((name) => name === 'split_counts')).toHaveLength(2);
    expect(await report()).toMatchObject({ outcome: 'broken', verdict: 'broken' });
  });

  it('are read over the transaction of the apply: eight at once all end', async () => {
    const kind = await stand(t);
    const eight = await Promise.all(Array.from({ length: 8 }, () => running(kind, fiveDays())));
    for (const one of eight) await hand(one, 1, B_WINS);
    await Promise.all(eight.map((one) => one.use(AI)));
    for (const one of eight) expect(await one.inUse()).toBe('new');
  });

  it('that a run measures itself decide in the same run', async () => {
    const [goal] = fiveDays().goals as TestRow['goals'];
    const units = crowd('ab', 200, { from: new Date(Date.now() - 3 * DAY), step: 0 });
    // 40 of 200 of `a` and 100 of 200 of `b` chose.
    const chosen = new Set([
      ...units.filter(({ version }) => version === 'a').slice(0, 40),
      ...units.filter(({ version }) => version === 'b').slice(0, 100),
    ]);
    const values = new Map(units.map((unit) => [unit.unit, chosen.has(unit) ? 1 : 0]));
    const kind = await stand(t, {
      measure: async (_read, _goal, list) =>
        new Map(list.map(({ unit }) => [unit, values.get(unit) ?? null])),
    });
    const stages = [{ no: 1, from: ago(5 * DAY), shares: { a: 5000, b: 5000, c: 0 } }];
    const one = await running(kind, fiveDays({ stages, goals: goal ? [goal] : [] }));
    await plantPlanned(t, one.id, units);
    expect((await tick({ steps: TENANT_TICK_STEPS })).errors).toEqual([]);
    expect(await one.row()).toMatchObject({ state: 'watching', winner: 'b' });
    expect(await one.inUse()).toBe('new');
  });

  it('that a kind handed in just before move the test in `tickTenantTest`, but not one that watches itself', async () => {
    const one = await running(await stand(t), fiveDays());
    const own = await running(
      await stand(t, { watchedBy: 'kind' }),
      fiveDays({ watchedBy: 'kind' }),
    );
    for (const test of [one, own]) await hand(test, 1, B_WINS);
    const now = (test: Case, actor = SYSTEM) => tickTenantTest(dbOf(), actor, test.id, new Date());
    // Asked by a staff member it would be a move of his.
    expect(await now(one, actsAs(STAFF)[0])).toMatchObject({ state: 'running', winner: 'b' });
    expect(await now(one)).toMatchObject({ state: 'watching' });
    expect(await one.inUse()).toBe('new');
    expect(await now(own)).toMatchObject({ state: 'running', winner: 'b' });
    expect(await own.inUse()).toBe('old');
    // While the platform is away nobody moves it, and the report is there all the same.
    const later = await running(await stand(t), fiveDays());
    await hand(later, 1, B_WINS);
    dbFaults.unreadable = 'fails';
    expect(await now(later)).toMatchObject({ state: 'running', verdict: 'winner' });
  });
});
