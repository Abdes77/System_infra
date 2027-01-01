// The staff procedures of the guard (TAB3S10a) over both homes: the modes and limits of a kind, a start
// that staff confirm, what staff decide, what was put into use and the way back. What a move means is
// told by apply.test.ts, tenant-apply.test.ts and policy.test.ts; here is what staff get of it, what they
// leave, and that nothing of a tenant's test is read, moved or answered before the record of the look.
// The things in use are rows of apply-kinds.ts. The mode of a family is one row for every test file, so
// it is written in a transaction that is rolled back.
import { authDb, getTenantDb, type SqlRunner, setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, grantTenantFeature, purgeTenant, withConn } from '@erp/db/testing';
import type { FactValue, Verdict } from '@erp/experiment-rules';
import type { TestVersion, VersionKey } from '@erp/experiments';
import {
  registerTenantApply,
  type TestKind,
  type TestRow,
  watchTenantTest,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { tenantApplies } from '../../../server/src/experiments/tenant-applies.ts';
import { setTenantVerdictsForTests } from '../../../server/src/experiments/tenant-verdict.ts';
import {
  asTenantOwner,
  changeTenantTest,
  deleteIndexRows,
  plantTest,
} from '../../../server/test/experiments/planted-tests.ts';
import {
  changePlatformTest,
  deletePlatformTests,
  storedPlatformTest,
} from '../../../server/test/experiments/platform-tests.ts';
import { platformApplies, registerPlatformApply } from '../../src/experiments/applies.ts';
import { readPlatformTest } from '../../src/experiments/store.ts';
import { setVerdictsForTests } from '../../src/experiments/verdict.ts';
import { watchPlatformTest } from '../../src/experiments/watch.ts';
import { setStaffTenantAccessForTests } from '../../src/tenant-access.ts';
import type { AdminTestOptions } from '../../src/testing.ts';
import { adminTestApp, useOwnDatabase } from '../staff-tasks/beside.ts';
import { forgetThings, putThing, swapFns, thingsOf } from './apply-kinds.ts';
import { recordFaults } from './faulty-record.ts';
import {
  EACH,
  FLOOR,
  gateKind,
  platformSide,
  REVIEWED,
  removeKinds,
  tenantSide,
  thing,
  waitsBehind,
} from './gate-sides.ts';
import { deleteTests } from './platform-home.ts';
import {
  answerOf,
  auditOf,
  LOOK,
  MOVED,
  OPENED,
  refusalOf,
  staffRowsOf,
  tenantRowsOf,
} from './staff-tools.ts';
import { testInput } from './stories/input.ts';

useOwnDatabase();

/**
 * What happens in a tenant, in its order while somebody asks; a transaction the case rolls back; and the
 * action of a change after which nothing of the tenant's tests can be read.
 */
const seen = vi.hoisted(() => ({
  order: null as string[] | null,
  tx: null as SqlRunner | null,
  awayAfter: null as string | null,
  isAway: false,
}));
vi.mock('@erp/db', async (importOriginal) => {
  const { faultyRecord } = await import('./faulty-record.ts');
  const real = faultyRecord(await importOriginal<typeof import('@erp/db')>());
  const noting = <T extends SqlRunner>(tx: T): T => ({
    ...tx,
    query: (text, params) => {
      if (text.includes('tenant.experiment')) {
        if (seen.isAway) throw new Error('the tenant is away');
        seen.order?.push('read');
      }
      return tx.query(text, params);
    },
  });
  return {
    ...real,
    getTenantDb: (...args: Parameters<typeof real.getTenantDb>) => {
      // The handle itself: a change is refused through any other object.
      const db = real.getTenantDb(...args);
      const read = db.read;
      return Object.assign(db, {
        read: ((fn) => read((tx) => fn(noting(tx)))) as typeof db.read,
      });
    },
    commitChange: async (...[db, change]: Parameters<typeof real.commitChange>) => {
      seen.order?.push(change.action);
      const done = await real.commitChange(db, change);
      if (change.action === seen.awayAfter) seen.isAway = true;
      return done;
    },
    authDb: (...args: Parameters<typeof real.authDb>) => {
      const db = real.authDb(...args);
      return {
        ...db,
        transaction: <T>(fn: (tx: SqlRunner) => Promise<T>) =>
          seen.tx ? fn(seen.tx) : db.transaction(fn),
      };
    },
  };
});

type Json = Record<string, unknown>;
type Home = 'platform' | 'tenant';
const HOMES: readonly Home[] = ['platform', 'tenant'];
const RUN = newId().replaceAll('-', '').slice(-12);
/** In every word of a test: its name, subject, refs and content. */
const MARK = `mark${RUN}`;
const REASON = 'Finance has agreed';
const LIST = { price_floor: 500, test_share_most: 2_000, tests_at_once_most: 100 };
const [OLD, NEW, THIRD, OTHER] = ['old', 'new', 'third', 'other'].map(
  (name) => `${name}-${MARK}`,
) as [string, string, string, string];
const wordsOf = (ref: string) => thing(ref, { words: `${MARK} content of ${ref}` });

const staff: string[] = [];
/** The staff API for someone new with this role, whom no log knows yet. */
function member(roleKey = 'owner', more: Partial<AdminTestOptions> = {}) {
  const staffId = newId();
  staff.push(staffId);
  const session = { staffId, roleKey, secondFactor: true as const };
  return { staffId, app: adminTestApp({ session, reportError: () => {}, ...more }) };
}
const owner = member();
type App = typeof owner.app;
const ok = <T = Json>(procedure: string, input: unknown, app: App = owner.app) =>
  answerOf<T>(app, procedure, input);
const refused = (procedure: string, input: unknown, app: App = owner.app) =>
  refusalOf(app, procedure, input);
/** The whole `data` of a `CONFLICT`, as it stands in the answer. */
async function conflictOf(procedure: string, input: unknown, app: App = owner.app): Promise<Json> {
  const { status, data } = await app.call(`experiments.${procedure}`, input);
  expect(status, `${procedure}: ${JSON.stringify(data)}`).toBe(409);
  return (data as { data: Json }).data;
}
const eight = <T>(call: (n: number) => Promise<T>) =>
  Promise.all(Array.from({ length: 8 }, (_, n) => call(n)));

const sql = <R extends Json = Json>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

let mine: Awaited<ReturnType<typeof createTestTenant>>;
const targetOf = (home: Home) => (home === 'platform' ? 'platform' : mine.target);
const homeOf = (home: Home) => (home === 'platform' ? {} : { tenantId: mine.tenantId });

interface Own {
  home: Home;
  key: string;
  facts: ReturnType<typeof gateKind>['facts'];
}
const keys: Record<Home, string[]> = { platform: [], tenant: [] };
/** A kind of this file whose things in use are rows, with the list `values` when it is given. */
async function kindOf(
  home: Home,
  over: Partial<TestKind> = {},
  values: Record<string, FactValue> | null = LIST,
  canApply = true,
): Promise<Own> {
  const { key, facts } = gateKind(home, {
    current: async (_read, subject) => {
      const ref = (await thingsOf(key, targetOf(home))).get(subject);
      return ref === undefined ? null : wordsOf(ref);
    },
    ...over,
  });
  keys[home].push(key);
  const fns = swapFns(key, []);
  if (canApply && home === 'platform') registerPlatformApply(key, fns);
  if (canApply && home === 'tenant') registerTenantApply(key, fns);
  if (values) await ok('limits.save', { kind: key, values, expectedRev: 0, reason: REASON });
  return { home, key, facts };
}

const versionOf = (ref: string, i: number): TestVersion => ({
  ...{ key: 'abcd'.charAt(i) as VersionKey, ...wordsOf(ref) },
  ...{ droppedAt: null, dropCode: null },
});
/** A test of `old`, `new` and `third` that runs, as stored; `old` is in use unless something else is. */
async function running({ home, key }: Own, over: Partial<TestRow> = {}) {
  const testId = newId();
  const subject = over.subject ?? `${MARK} ${newId()}`;
  const from = new Date(Date.now() - 60_000).toISOString();
  const test = {
    ...{ id: testId, kind: key, subject, name: `${MARK} name`, limitsRev: 1 },
    versions: [OLD, NEW, THIRD].map(versionOf),
    stages: [{ no: 1, from, shares: { a: 6_000, b: 2_000, c: 2_000 } }],
    ...over,
  };
  if (home === 'platform') await storedPlatformTest(test);
  else await plantTest(mine, test);
  const target = targetOf(home);
  if (!(await thingsOf(key, target)).has(subject)) await putThing(key, subject, OLD, target);
  const rows = (table: string, column: string, value: string) =>
    home === 'platform'
      ? sql(`select to_jsonb(x) as x from platform.${table} x where ${column} = $1 order by id`, [
          value,
        ])
      : asTenantOwner<Json>(
          mine,
          `select to_jsonb(x) as x from tenant.${table} x
            where tenant_id = $1::uuid and ${column} = $2 order by id`,
          [mine.tenantId, value],
        );
  return {
    testId,
    subject,
    ref: { testId, ...homeOf(home) },
    inUse: async () => (await thingsOf(key, target)).get(subject),
    put: (ref: string) => putThing(key, subject, ref, target),
    change: (values: Partial<TestRow>) =>
      home === 'platform'
        ? changePlatformTest(testId, values)
        : changeTenantTest(mine, testId, values),
    /** All that a move could have changed. */
    all: async () => ({
      tests: await rows('experiments', 'subject', subject),
      events: await rows('experiment_events', 'test_id::text', testId),
      applies: await rows('experiment_applies', 'subject', subject),
      inUse: (await thingsOf(key, target)).get(subject),
    }),
  };
}
const WAITS = { state: 'waits', winner: 'b' } as const;
type Case = Awaited<ReturnType<typeof running>>;

/** The same with `new` in use and watched, by a decision of staff. */
async function watched(own: Own): Promise<Case & { applyId: string }> {
  const one = await running(own, WAITS);
  const decided = await ok('decide', { ...one.ref, rev: 2, use: 'b', reason: REASON });
  expect(decided).toEqual({ state: 'watching', rev: 3 });
  return { ...one, applyId: (await appliesOf(one))[0]?.id as string };
}
type Page = { rows: Json[]; nextCursor: string | null };
const appliesOf = async ({ ref, subject }: Case) =>
  (await ok<Page>('applies.list', { ...ref, subject })).rows;
/** The end of a watch whose winner stayed in use. */
const FINISHED = {
  state: 'ended',
  outcome: 'applied',
  outcomeCode: 'watched',
  endedAt: new Date().toISOString(),
} satisfies Partial<TestRow>;

beforeAll(async () => {
  setDbRole('admin');
  mine = await createTestTenant();
  await grantTenantFeature(mine.tenantId, 'experiments.core');
}, 60_000);
afterEach(() => {
  Object.assign(recordFaults, { access: false, tenant: false, staffAudit: false });
  Object.assign(seen, { order: null, awayAfter: null, isAway: false });
  setStaffTenantAccessForTests(null);
});
afterAll(async () => {
  setDbRole('client');
  for (const key of keys.platform) platformApplies.removeForTests(key);
  for (const key of keys.tenant) tenantApplies.removeForTests(key);
  await removeKinds();
  await forgetThings(keys.platform);
  await forgetThings(keys.tenant, mine.target);
  const tests = await sql<{ id: string }>(
    'select id from platform.experiments where kind = any($1::text[])',
    [keys.platform],
  );
  await deleteTests(tests.map(({ id }) => id));
  await deletePlatformTests();
  await sql('delete from platform.experiment_applies where kind = any($1::text[])', [
    keys.platform,
  ]);
  await sql('delete from platform.experiment_switches where scope = $1', [
    `tenant:${mine.tenantId}`,
  ]);
  await deleteIndexRows([mine.tenantId]);
  await purgeTenant(mine.tenantId);
});

describe.each(HOMES)('what staff decide, %s', (home) => {
  let own: Own;
  beforeAll(async () => {
    own = await kindOf(home);
  });

  it.each([
    ['runs', {}],
    ['waits', WAITS],
  ] as const)('a version of a test that %s is put into use and watched', async (_name, state) => {
    const one = await running(own, state);
    const { staffId, app } = member();
    const reason = `${'r'.repeat(498)}\u{1F600}!`;
    const decision = { ...one.ref, rev: 2, use: 'c', reason };
    expect(await ok('decide', decision, app)).toEqual({ state: 'watching', rev: 3 });
    expect(await one.inUse()).toBe(THIRD);
    expect(await ok('get', one.ref)).toMatchObject({ state: 'watching', winner: 'c', rev: 3 });
    const [applied, ...none] = await appliesOf(one);
    expect(none).toEqual([]);
    expect(applied).toEqual({
      ...{ id: expect.any(String), testId: one.testId, kind: own.key, subject: one.subject },
      ...{ version: 'c', before: { ref: OLD }, after: { ref: THIRD } },
      ...{ by: 'staff', staffId, reason, at: expect.any(String) },
      ...{ undoneAt: null, undoneBy: null, undoneStaffId: null, undoRefusedAt: null },
      ...{ undoCode: null, undoReason: null },
    });
    const isPlatform = home === 'platform';
    const target = isPlatform ? `experiment:${one.testId}` : `tenant:${mine.tenantId}`;
    const rows = await staffRowsOf(staffId);
    expect(rows).toMatchObject([
      // Whole, although the summary of the input cuts a long text.
      { action: 'experiments.decide', target, detail: { reason, input: { use: 'c', rev: 2 } } },
    ]);
    if (isPlatform) return;
    expect(rows[0]?.detail.testId).toBe(one.testId);
    expect(await tenantRowsOf(mine.tenantId, one.testId)).toEqual([
      { action: 'experiments.applied', actor_user_id: null, staff_id: staffId },
    ]);
  });

  it.each([
    ['runs', {}],
    ['waits', WAITS],
  ] as const)(
    '`keep` ends a test that %s as declined, and nothing in use changes',
    async (_name, state) => {
      const one = await running(own, state);
      const kept = await ok('decide', { ...one.ref, rev: 2, use: 'keep', reason: REASON });
      expect(kept).toEqual({ state: 'ended', rev: 3 });
      expect(await ok('get', one.ref)).toMatchObject({
        ...{ state: 'ended', outcome: 'declined', outcomeCode: 'by_staff' },
      });
      expect([await one.inUse(), await appliesOf(one)]).toEqual([OLD, []]);
    },
  );

  it('refuses what cannot be decided, and changes nothing', async () => {
    const { staffId, app } = member();
    const no = async (one: Case, over: Json) => {
      const before = await one.all();
      const input = { ...one.ref, rev: 2, use: 'b', reason: REASON, ...over };
      const said = await refused('decide', input, app);
      expect(await one.all()).toEqual(before);
      return said.join(' ');
    };
    const one = await running(own);
    expect(await no(one, { use: 'a' })).toBe('VALIDATION use challenger');
    expect(await no(one, { use: 'd' })).toBe('VALIDATION version challenger');
    expect(await no(one, { reason: ' no ' })).toBe('VALIDATION reason length');
    for (const rev of [1, 3]) {
      for (const use of ['b', 'keep']) {
        expect(await no(one, { rev, use })).toBe('CONFLICT changed_since');
      }
    }
    expect(await no(one, { testId: newId() })).toBe('NOT_FOUND');
    const dropped = [OLD, NEW, THIRD].map(versionOf);
    Object.assign(dropped[1] as TestVersion, {
      droppedAt: new Date().toISOString(),
      dropCode: 'price_floor',
    });
    const out = await running(own, { versions: dropped });
    expect(await no(out, {})).toBe('CONFLICT version_dropped');
    const draft = await running(own, { state: 'draft', startedAt: null, intakeUntil: null });
    for (const use of ['b', 'keep']) {
      expect(await no(draft, { use })).toBe('CONFLICT wrong_state');
    }
    // Somebody else put something into use while the test ran.
    const changed = await running(own);
    await changed.put(OTHER);
    expect(await no(changed, {})).toBe('CONFLICT changed_since');
    const bare = await kindOf(home, {}, LIST, false);
    expect(await no(await running(bare), {})).toBe('CONFLICT no_apply');
    expect(await staffRowsOf(staffId)).toEqual([]);
  });

  it('never takes back a winner that is watched by now for a `keep`', async () => {
    const one = await watched(own);
    const before = await one.all();
    const keep = { ...one.ref, use: 'keep', reason: REASON };
    expect(await refused('decide', { ...keep, rev: 2 })).toEqual(['CONFLICT', 'changed_since']);
    expect(await refused('decide', { ...keep, rev: 3 })).toEqual(['CONFLICT', 'wrong_state']);
    expect(await one.all()).toEqual(before);
    expect(await one.inUse()).toBe(NEW);
  });

  it('names the limit and the version that it stops, and nothing else of the test', async () => {
    const strict = await kindOf(home);
    strict.facts.set(NEW, { price: 499 });
    const one = await running(strict);
    const said = await conflictOf('decide', { ...one.ref, rev: 2, use: 'b', reason: REASON });
    expect(said).toEqual({ reason: 'price_floor', version: 'b' });
  });

  it('lets one of two decisions through, whichever comes first', async () => {
    for (let round = 0; round < 4; round += 1) {
      const one = await running(own, WAITS);
      const answers = await Promise.all(
        ['b', 'keep'].map((use) =>
          owner.app.call('experiments.decide', { ...one.ref, rev: 2, use, reason: REASON }),
        ),
      );
      expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
      const isApplied = answers[0]?.status === 200;
      expect(await one.inUse()).toBe(isApplied ? NEW : OLD);
      expect(await ok('get', one.ref)).toMatchObject({
        rev: 3,
        state: isApplied ? 'watching' : 'ended',
      });
      expect(await appliesOf(one)).toHaveLength(isApplied ? 1 : 0);
    }
  });

  describe('at once with the watch that puts the winner into use', () => {
    const WINS: Verdict = { state: 'winner', winner: 'b', drop: [], leads: {}, leadsDiffer: false };
    let undoVerdicts: (() => void)[] = [];
    let byAi: Own;
    beforeAll(async () => {
      undoVerdicts = [
        setVerdictsForTests(async () => WINS),
        setTenantVerdictsForTests(async () => WINS),
      ];
      byAi = await kindOf(home);
      await ok('kinds.setMode', { target: byAi.key, mode: 'ai_applies', expectedRev: 1 });
    });
    afterAll(() => {
      for (const undo of undoVerdicts) undo();
    });

    const SYSTEM = { userId: null, staffId: null, requestId: 'the watch' };
    /** One look of the watch; answers what it did. */
    const look = async ({ testId }: Case) => {
      if (home === 'tenant') {
        return watchTenantTest(getTenantDb(mine.tenantId), SYSTEM, testId, new Date());
      }
      const test = (await readPlatformTest(authDb('admin'), testId)) as TestRow;
      return watchPlatformTest(test, new Date());
    };
    const keep = (one: Case) => {
      const { staffId, app } = member();
      const input = { ...one.ref, rev: 2, use: 'keep', reason: REASON };
      return { staffId, answer: () => app.call('experiments.decide', input) };
    };
    /**
     * Both have read the test as it runs and wait: `first` holds the subject and waits for the row, which
     * this case has locked, `second` waits for `first`. Then the row is let go.
     */
    async function inOrder<T, U>(
      { testId }: Case,
      first: () => Promise<T>,
      second: () => Promise<U>,
    ): Promise<[T, U]> {
      const side = home === 'platform' ? platformSide() : tenantSide(mine);
      let pid = 0;
      let later: Promise<PromiseSettledResult<U>[]> = Promise.resolve([]);
      const one = await side.whileHeld(
        async (tx) => {
          const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
          pid = own?.pid as number;
          await tx.query(`select 1 from ${home}.experiments where id = $1::uuid for update`, [
            testId,
          ]);
        },
        first,
        async () => {
          later = Promise.allSettled([second()]);
          await waitsBehind(targetOf(home), pid);
        },
      );
      const [two] = await later;
      if (one.status === 'rejected') throw one.reason;
      if (two?.status !== 'fulfilled') throw two?.reason;
      return [one.value, two.value];
    }

    it('`keep` comes second: the winner stays in use, and staff hear that the test moved', async () => {
      const one = await running(byAi);
      const { staffId, answer } = keep(one);
      const [did, { status, data }] = await inOrder(one, () => look(one), answer);
      expect([did, status]).toEqual(['apply', 409]);
      expect((data as { data: Json }).data).toEqual({ reason: 'changed_since' });
      expect(await one.inUse()).toBe(NEW);
      expect(await ok('get', one.ref)).toMatchObject({ state: 'watching', winner: 'b', rev: 3 });
      expect(await appliesOf(one)).toMatchObject([{ by: 'ai', undoneAt: null }]);
      expect(await staffRowsOf(staffId)).toEqual([]);
    }, 30_000);

    it('`keep` comes first: the test ends as declined, and the watch puts nothing into use', async () => {
      const one = await running(byAi);
      const { answer } = keep(one);
      const [{ status, data }, did] = await inOrder(one, answer, () => look(one));
      expect([status, data, did]).toEqual([200, { state: 'ended', rev: 3 }, 'stay']);
      expect(await one.inUse()).toBe(OLD);
      expect(await ok('get', one.ref)).toMatchObject({ state: 'ended', outcome: 'declined' });
      expect(await appliesOf(one)).toEqual([]);
    }, 30_000);
  });

  it('shows the code for which a winner has to go back', async () => {
    const one = await watched(own);
    expect((await ok('get', one.ref)).returnWanted).toBeNull();
    await one.change({ returnWanted: 'price_floor' });
    expect((await ok('get', one.ref)).returnWanted).toBe('price_floor');
  });
});

describe.each(HOMES)('the way back, %s', (home) => {
  let own: Own;
  beforeAll(async () => {
    own = await kindOf(home);
  });
  const undoOf = ({ applyId }: { applyId: string }) => ({
    ...{ applyId, ...homeOf(home) },
    reason: REASON,
  });

  it('an undo brings the version before back and ends the test; a second one changes nothing', async () => {
    const one = await watched(own);
    const { staffId, app } = member();
    expect(await ok('undo', undoOf(one), app)).toEqual({ result: 'done', breaks: [] });
    expect(await one.inUse()).toBe(OLD);
    expect(await ok('get', one.ref)).toMatchObject({ state: 'ended', outcome: 'returned' });
    expect(await appliesOf(one)).toMatchObject([
      {
        ...{ id: one.applyId, undoneBy: 'staff', undoneStaffId: staffId, undoCode: 'staff' },
        ...{ undoReason: REASON, undoneAt: expect.any(String) },
      },
    ]);
    const target = home === 'platform' ? `experiment:${one.testId}` : `tenant:${mine.tenantId}`;
    const [row] = await staffRowsOf(staffId);
    expect(row).toMatchObject({ action: 'experiments.undo', target });
    expect(row?.detail).toMatchObject({ applyId: one.applyId, result: 'done', reason: REASON });
    const before = await one.all();
    expect(await ok('undo', undoOf({ applyId: one.applyId.toUpperCase() }))).toEqual({
      ...{ result: 'done', breaks: [] },
    });
    expect(await one.all()).toEqual(before);
  });

  it('leaves what somebody else put into use, and says so', async () => {
    const one = await watched(own);
    await one.put(OTHER);
    const { staffId, app } = member();
    expect(await ok('undo', undoOf(one), app)).toEqual({ result: 'changed_since', breaks: [] });
    expect(await one.inUse()).toBe(OTHER);
    expect(await ok('get', one.ref)).toMatchObject({ state: 'watching', rev: 3 });
    expect(await appliesOf(one)).toMatchObject([
      { undoneAt: null, undoRefusedAt: expect.any(String), undoCode: 'changed_since' },
    ]);
    expect((await staffRowsOf(staffId))[0]?.detail.result).toBe('changed_since');
  });

  it('names the limits that what is in use again breaks, when no open test held it to them', async () => {
    const strict = await kindOf(home);
    const [finished, open] = [await watched(strict), await watched(strict)];
    await finished.change(FINISHED);
    strict.facts.set(OLD, { price: 100, reviewed: false });
    const both = { result: 'done', breaks: ['price_floor', 'reviewed'] };
    expect(await ok('undo', undoOf(finished))).toEqual(both);
    expect(await finished.inUse()).toBe(OLD);
    expect(await ok('undo', undoOf(finished))).toEqual(both);
    // Version `a` of an open test was held to them all the time.
    expect(await ok('undo', undoOf(open))).toEqual({ result: 'done', breaks: [] });
    // What nobody can say is not known to keep a limit.
    strict.facts.set(OLD, 'throws');
    expect(await ok('undo', undoOf(finished))).toEqual(both);
  });

  it('is refused while another test about the thing is open, and changes nothing', async () => {
    const one = await watched(own);
    await one.change(FINISHED);
    await running(own, { subject: one.subject, versions: [NEW, THIRD, OTHER].map(versionOf) });
    const before = await one.all();
    const { staffId, app } = member();
    expect(await refused('undo', undoOf(one), app)).toEqual(['CONFLICT', 'in_test']);
    expect(await one.all()).toEqual(before);
    expect(await staffRowsOf(staffId)).toEqual([]);
    expect(await refused('undo', undoOf({ applyId: newId() }))).toEqual(['NOT_FOUND']);
    expect(await refused('undo', { ...undoOf(one), reason: 'r'.repeat(501) })).toEqual([
      ...['VALIDATION', 'reason length'],
    ]);
  });

  it('names an apply without a test by itself', async () => {
    const applyId = newId();
    const subject = `${MARK} ${newId()}`;
    await putThing(own.key, subject, NEW, targetOf(home));
    const [before, after] = [OLD, NEW].map((ref) => JSON.stringify({ ref }));
    const row = [applyId, own.key, subject, NEW, before, after, newId()];
    const columns = 'id, kind, subject, version, before, after, staff_id, by, reason';
    const marks = `$1::uuid, $2, $3, $4, $5::text::jsonb, $6::text::jsonb, $7::uuid, 'staff', 'by hand'`;
    if (home === 'platform') {
      await sql(`insert into platform.experiment_applies (${columns}) values (${marks})`, row);
    } else {
      await asTenantOwner(
        mine,
        `insert into tenant.experiment_applies (${columns}, tenant_id) values (${marks}, $8::uuid)`,
        [...row, mine.tenantId],
      );
    }
    const { staffId, app } = member();
    expect(await ok('undo', undoOf({ applyId }), app)).toEqual({ result: 'done', breaks: [] });
    expect((await thingsOf(own.key, targetOf(home))).get(subject)).toBe(OLD);
    const [audited] = await staffRowsOf(staffId);
    expect(audited?.target).toBe(
      home === 'platform' ? `experiment_apply:${applyId}` : `tenant:${mine.tenantId}`,
    );
    expect(audited?.detail).toMatchObject({ applyId });
    expect(audited?.detail).not.toHaveProperty('testId');
  });

  it('a stop takes a watched winner back first and says so, or that something else was in use', async () => {
    const stop = (one: Case) => ok('stop', { ...one.ref, reason: REASON });
    const [back, blocked] = [await watched(own), await watched(own)];
    await blocked.put(OTHER);
    expect(await stop(back)).toEqual({ rev: 4, undone: true });
    expect(await back.inUse()).toBe(OLD);
    expect(await stop(blocked)).toEqual({ rev: 4, undone: false });
    expect(await blocked.inUse()).toBe(OTHER);
    const codes = [back, blocked].map(async (one) => (await ok('get', one.ref)).outcomeCode);
    expect(await Promise.all(codes)).toEqual(['by_staff', 'undo_blocked']);
    // Nothing of these two was in use.
    for (const state of [{}, WAITS]) {
      expect(await stop(await running(own, state))).toEqual({ rev: 3 });
    }
  });

  // The platform pool has 4 connections and no time limit: a call that asked for a second one inside
  // its transaction would hang here for ever, with the other seven.
  it('answers 8 decisions and 8 undos at once, also about one test', async () => {
    const tests = await eight(() => running(own, WAITS));
    const decide = (one: Case | undefined, n = 0) => ({
      ...{ ...one?.ref, rev: 2, use: 'b' },
      // Of its own: equal requests of one member of the staff at once are one staff task.
      reason: `${REASON} ${n}`,
    });
    expect(await eight((n) => ok('decide', decide(tests[n]), member().app))).toEqual(
      tests.map(() => ({ state: 'watching', rev: 3 })),
    );
    const applied = await eight(async (n) => (await appliesOf(tests[n] as Case))[0]?.id as string);
    expect(await eight((n) => ok('undo', undoOf({ applyId: applied[n] as string })))).toEqual(
      tests.map(() => ({ result: 'done', breaks: [] })),
    );
    const one = await running(own, WAITS);
    const decisions = await eight((n) => owner.app.call('experiments.decide', decide(one, n)));
    expect(decisions.map(({ status }) => status).sort()).toEqual([200, ...Array(7).fill(409)]);
    const [apply] = await appliesOf(one);
    const undos = await eight(() => ok('undo', undoOf({ applyId: apply?.id as string })));
    expect(undos).toEqual(Array(8).fill({ result: 'done', breaks: [] }));
    expect(await ok('get', one.ref)).toMatchObject({ outcome: 'returned', rev: 4 });
  }, 60_000);
});

describe.each(HOMES)('what was put into use, %s', (home) => {
  it('is listed by kind, subject and test, newest first', async () => {
    const own = await kindOf(home);
    const [first, second] = [await watched(own), await watched(own)];
    const list = async (over: Json) =>
      (await ok<Page>('applies.list', { ...homeOf(home), ...over })).rows.map(({ id }) => id);
    expect(await list({ kind: own.key })).toEqual([second.applyId, first.applyId]);
    expect(await list({ subject: first.subject })).toEqual([first.applyId]);
    expect(await list({ testId: second.testId.toUpperCase() })).toEqual([second.applyId]);
    expect(await list({ kind: own.key, testId: newId() })).toEqual([]);
    // The other home knows nothing of it, and does not say where it is.
    const elsewhere = home === 'platform' ? homeOf('tenant') : {};
    const away = await ok('applies.list', { ...elsewhere, testId: first.testId });
    expect(away).toEqual({ rows: [], nextCursor: null });
    const undo = { applyId: first.applyId, ...elsewhere, reason: REASON };
    expect(await refused('undo', undo)).toEqual(['NOT_FOUND']);
    const decide = { testId: first.testId, ...elsewhere, rev: 3, use: 'keep', reason: REASON };
    expect(await refused('decide', decide)).toEqual(['NOT_FOUND']);
  });

  it('has 50 rows and the 51st on the next page, whatever their time', async () => {
    const own = await kindOf(home);
    await watched(own);
    // Copies of one row, so all 51 have one time and the id decides.
    const copy = (table: string) => `insert into ${table}
      select r.* from ${table} e cross join generate_series(1, 50) i
       cross join lateral jsonb_populate_record(null::${table}, to_jsonb(e) ||
         jsonb_build_object('id', gen_random_uuid(), 'test_id', gen_random_uuid(),
         'reason', 'copy ' || i)) r`;
    if (home === 'platform') {
      await sql(`${copy('platform.experiment_applies')} where e.kind = $1`, [own.key]);
    } else {
      await asTenantOwner(
        mine,
        `${copy('tenant.experiment_applies')} where e.kind = $1 and e.tenant_id = $2::uuid`,
        [own.key, mine.tenantId],
      );
    }
    const at = { ...homeOf(home), kind: own.key };
    const first = await ok<Page>('applies.list', at);
    expect(first.rows).toHaveLength(50);
    const next = await ok<Page>('applies.list', { ...at, cursor: first.nextCursor });
    expect([next.rows.length, next.nextCursor]).toEqual([1, null]);
    expect(new Set([...first.rows, ...next.rows].map(({ id }) => id)).size).toBe(51);
    // Its cursor is none of the list of tests.
    expect(await refused('list', { ...homeOf(home), cursor: first.nextCursor })).toEqual([
      ...['VALIDATION', 'cursor invalid_cursor'],
    ]);
  });
});

describe('a tenant is opened, the look is recorded, and then its test is read', () => {
  let own: Own;
  let one: Case & { applyId: string };
  beforeAll(async () => {
    own = await kindOf('tenant');
    one = await watched(own);
  });
  /** The three procedures, each with an input that is answered. */
  const calls = async (): Promise<[name: string, input: Json, access: string][]> => {
    const { tenantId } = mine;
    const waiting = await running(own, WAITS);
    return [
      ['applies.list', { tenantId, subject: one.subject }, 'tests_read'],
      ['decide', { ...waiting.ref, rev: 2, use: 'b', reason: REASON }, 'tests_write'],
      ['undo', { applyId: (await watched(own)).applyId, tenantId, reason: REASON }, 'tests_write'],
    ];
  };
  /** Notes from now on what happens in the tenant. */
  const watching = (): string[] => {
    const order: string[] = [];
    seen.order = order;
    setStaffTenantAccessForTests({ opened: ({ access }) => void order.push(`opened ${access}`) });
    return order;
  };

  it('in this order, by each of the three', async () => {
    for (const [name, input, access] of await calls()) {
      const { app } = member();
      const order = watching();
      await ok(name, input, app);
      seen.order = null;
      expect(order.slice(0, 4), name).toEqual([
        `staff_access.${access}`,
        `opened ${access}`,
        LOOK,
        'read',
      ]);
      const moves = order.filter((step) => step.startsWith('experiments.') && step !== LOOK);
      const move = { decide: ['experiments.applied'], undo: ['experiments.returned'] }[name] ?? [];
      expect(moves, name).toEqual(move);
      expect(
        order.filter((step) => step.startsWith('opened')),
        name,
      ).toHaveLength(1);
    }
  });

  it('once a day for the three together', async () => {
    const { staffId, app } = member();
    for (const [name, input] of await calls()) await ok(name, input, app);
    const { staff: inStaff, tenant } = await auditOf(mine.tenantId, staffId);
    expect(inStaff).toEqual([LOOK, 'experiments.decide', 'experiments.undo']);
    expect(tenant).toEqual([
      ...[OPENED, LOOK, MOVED, 'experiments.applied', MOVED, 'experiments.returned'],
    ]);
  });

  it.each(['access', 'tenant', 'staffAudit'] as const)(
    'a record that cannot be written ("%s") answers nothing and moves nothing',
    async (half) => {
      const waiting = await running(own, WAITS);
      const open = await watched(own);
      const { tenantId } = mine;
      const before = [await waiting.all(), await open.all()];
      const { app, staffId } = member();
      recordFaults[half] = true;
      for (const [name, input] of [
        ['applies.list', { tenantId, kind: own.key }],
        ['decide', { ...waiting.ref, rev: 2, use: 'b', reason: REASON }],
        // Neither why it would be refused.
        ['decide', { ...waiting.ref, rev: 1, use: 'keep', reason: REASON }],
        ['undo', { applyId: open.applyId, tenantId, reason: REASON }],
        ['undo', { applyId: newId(), tenantId, reason: REASON }],
      ] as const) {
        const { status, data } = await app.call(`experiments.${name}`, input);
        expect(status, name).toBe(500);
        const said = JSON.stringify(data);
        for (const part of [
          ...[MARK, own.key, waiting.testId, open.testId, open.applyId],
          ...['waits', 'watching', 'changed_since', 'NOT_FOUND', 'away'],
        ]) {
          expect(said, name).not.toContain(part);
        }
      }
      recordFaults[half] = false;
      expect([await waiting.all(), await open.all()]).toEqual(before);
      expect((await auditOf(tenantId, staffId)).staff).toEqual([]);
    },
  );

  it('a decision that stands has its staff audit row, also when its answer cannot be read', async () => {
    for (const [use, action, state] of [
      ['b', 'experiments.applied', 'watching'],
      ['keep', 'experiments.declined', 'ended'],
    ] as const) {
      const waiting = await running(own, WAITS);
      const { app, staffId } = member();
      const decision = { ...waiting.ref, rev: 2, use, reason: REASON };
      seen.awayAfter = action;
      expect((await app.call('experiments.decide', decision)).status, use).toBe(500);
      Object.assign(seen, { awayAfter: null, isAway: false });
      expect(await ok('get', waiting.ref), use).toMatchObject({ state, rev: 3 });
      expect(await staffRowsOf(staffId), use).toMatchObject([
        { action: 'experiments.decide', detail: { testId: waiting.testId, reason: REASON } },
      ]);
    }
  });

  it('and not at all for an unknown tenant, a malformed id, reason or cursor', async () => {
    const { tenantId } = mine;
    const { applyId, testId } = one;
    const { app } = member();
    const order = watching();
    const decide = { testId, tenantId, rev: 3, use: 'b', reason: REASON };
    const undo = { applyId, tenantId, reason: REASON };
    const cursor = Buffer.from(JSON.stringify({ s: 'events', c: 'x', i: applyId })).toString(
      'base64url',
    );
    const tries: [string, Json, string][] = [
      ['applies.list', { tenantId: newId() }, 'NOT_FOUND'],
      ['applies.list', { tenantId: 'x' }, 'VALIDATION tenantId invalid_id'],
      ['applies.list', { tenantId, testId: 'x' }, 'VALIDATION testId invalid_id'],
      ['applies.list', { tenantId, kind: 'A' }, 'VALIDATION kind format'],
      ['applies.list', { tenantId, subject: '\u0000' }, 'VALIDATION subject characters'],
      ['applies.list', { tenantId, cursor: 'x' }, 'VALIDATION cursor invalid_cursor'],
      ['applies.list', { tenantId, cursor }, 'VALIDATION cursor invalid_cursor'],
      ['decide', { ...decide, tenantId: newId() }, 'NOT_FOUND'],
      ['decide', { ...decide, tenantId: 'x' }, 'VALIDATION tenantId invalid_id'],
      ['decide', { ...decide, testId: 'x' }, 'VALIDATION testId invalid_id'],
      ['decide', { ...decide, use: 'a' }, 'VALIDATION use challenger'],
      ['decide', { ...decide, reason: '' }, 'VALIDATION reason length'],
      ['undo', { ...undo, tenantId: newId() }, 'NOT_FOUND'],
      ['undo', { ...undo, tenantId: 'x' }, 'VALIDATION tenantId invalid_id'],
      ['undo', { ...undo, applyId: 'x' }, 'VALIDATION applyId invalid_id'],
      ['undo', { ...undo, reason: '' }, 'VALIDATION reason length'],
    ];
    for (const [name, input, said] of tries) {
      expect((await refused(name, input, app)).join(' '), JSON.stringify(input)).toBe(said);
    }
    expect(order).toEqual([]);
  });

  it('but the platform is read without any of it', async () => {
    const order = watching();
    const { app, staffId } = member();
    await ok('applies.list', {}, app);
    await ok('kinds.list', undefined, app);
    await ok('limits.get', { kind: own.key }, app);
    await ok('limits.history', { kind: own.key }, app);
    expect(order).toEqual([]);
    expect(await auditOf(mine.tenantId, staffId)).toEqual({ staff: [], tenant: [] });
  });
});

describe('the modes', () => {
  type Kinds = { kinds: (Json & { kind: string; own: Json })[]; families: Json[] };
  const shown = async (key: string) =>
    (await ok<Kinds>('kinds.list', undefined)).kinds.find(({ kind }) => kind === key);

  it.each(HOMES)('staff see each kind of the home %s, and set its mode', async (home) => {
    const { key } = await kindOf(home, { watchedBy: 'engine' }, null);
    const byFamily = { family: 'text', stored: expect.toBeOneOf([null, 'staff_first']), rev: 0 };
    const about = { kind: key, family: 'text', scope: home, watchedBy: 'engine', follows: null };
    expect(await shown(key)).toEqual({
      ...{ ...about, mode: 'staff_first', own: { stored: null, rev: 0 } },
      byFamily: { ...byFamily, rev: expect.any(Number) },
      ...{ limitsRev: 0, complete: false },
      missing: ['price_floor', 'test_share_most', 'tests_at_once_most'],
      suggested: { test_share_most: 2_000, tests_at_once_most: 3 },
    });
    const { staffId, app } = member();
    const mode = { target: key, mode: 'ai_applies' };
    expect(await ok('kinds.setMode', { ...mode, expectedRev: 0 }, app)).toEqual({ rev: 1 });
    expect(await refused('kinds.setMode', { ...mode, expectedRev: 0 }, app)).toEqual([
      ...['CONFLICT', 'changed_since'],
    ]);
    // Stored, but not in force while the list is not complete.
    expect(await shown(key)).toMatchObject({
      ...{ mode: 'staff_first', own: { stored: 'ai_applies', rev: 1 } },
    });
    await ok('limits.save', { kind: key, values: LIST, expectedRev: 1, reason: REASON });
    expect(await shown(key)).toMatchObject({ mode: 'ai_applies', complete: true, missing: [] });
    expect(await staffRowsOf(staffId)).toMatchObject([
      {
        ...{ action: 'experiments.kinds.setMode', target: `experiment_kind:${key}` },
        detail: { input: { ...mode, expectedRev: 0 } },
      },
    ]);
  });

  it('shows a kind that follows another, and the six families, also those no kind uses', async () => {
    const leader = await kindOf('platform', {}, null);
    const { key } = await kindOf('platform', { follows: leader.key, watchedBy: 'kind' }, null);
    await ok('kinds.setMode', { target: leader.key, mode: 'staff_first', expectedRev: 0 });
    expect(await shown(key)).toMatchObject({
      watchedBy: 'kind',
      follows: { kind: leader.key, stored: 'staff_first', rev: 1 },
      missing: ['price_floor'],
    });
    const { families } = await ok<Kinds>('kinds.list', undefined);
    expect(families.map(({ family }) => family)).toEqual([
      ...['plan', 'price', 'offer', 'text', 'site', 'automation'],
    ]);
    for (const one of families) {
      expect(one).toEqual({
        family: expect.any(String),
        stored: expect.toBeOneOf([null, 'staff_first', 'ai_applies']),
        rev: expect.any(Number),
      });
    }
  });

  it('sets the mode of a family, and refuses a target that is none', async () => {
    const target = 'family:site';
    // The app writes each audit row once more after the answer, which would wait for the transaction.
    const { app } = member('owner', { audit: async () => {} });
    await withConn('admin', 'platform', async (c) => {
      await c.query('begin');
      seen.tx = c;
      try {
        const [row] = await c.query<{ rev: number }>(
          'select rev from platform.experiment_kinds where kind = $1',
          [target],
        );
        const rev = row?.rev ?? 0;
        const input = { target, mode: 'staff_first', expectedRev: rev };
        expect(await ok('kinds.setMode', input, app)).toEqual({ rev: rev + 1 });
        const stored = 'select mode, rev from platform.experiment_kinds where kind = $1';
        expect(await c.query(stored, [target])).toEqual([{ mode: 'staff_first', rev: rev + 1 }]);
      } finally {
        seen.tx = null;
        await c.query('rollback');
      }
    });
    for (const bad of ['nobody', 'family:none', '', 'a\u0000']) {
      const input = { target: bad, mode: 'staff_first', expectedRev: 0 };
      expect(await refused('kinds.setMode', input)).toEqual(['VALIDATION', 'kind unknown_kind']);
    }
  });
});

describe('the hard limits', () => {
  const save = (kind: string, values: Json, expectedRev: number, reason = REASON) => ({
    ...{ kind, values, expectedRev, reason },
  });
  const about = (code: string, over: Json = {}) => ({
    ...{ code, kind: 'never', act: 'use', fact: 'price', op: 'at_least', type: 'number' },
    ...{ min: 0, max: 100_000, per: null, fixed: null, value: null, suggested: null },
    ...over,
  });

  it('shows each limit of a kind with its value, by currency where there is one for each', async () => {
    const { key } = await kindOf('platform', { limits: [FLOOR, EACH, REVIEWED] }, null);
    const engine = [
      ['test_share_most', 'test.stage', 'challengersShare', 5_000, 2_000],
      ['tests_at_once_most', 'test.start', 'openTests', 100, 3],
    ].map(([code, act, fact, max, suggested]) =>
      about(code as string, { kind: 'most', act, fact, op: 'at_most', min: 1, max, suggested }),
    );
    const fixed = { fact: 'reviewed', op: 'is', type: null, min: null, max: null, fixed: true };
    const none = { confirmedAt: null, confirmedBy: null };
    expect(await ok('limits.get', { kind: key })).toEqual({
      ...{ kind: key, limitsRev: 0, rev: 0, ...none },
      limits: [
        about('price_floor'),
        about('each_floor:EUR', { per: 'currency' }),
        about('reviewed', fixed),
        ...engine,
      ],
    });
    await ok('limits.save', save(key, { price_floor: 0, 'each_floor:SEK': 70 }, 0));
    const after = await ok<{ limits: Json[] }>('limits.get', { kind: key });
    expect(after).toMatchObject({ limitsRev: 1, rev: 1, confirmedBy: owner.staffId });
    expect(after).toMatchObject({ confirmedAt: expect.stringMatching(/Z$/) });
    expect(after.limits.map(({ code, value }) => [code, value])).toEqual([
      ...[
        ['price_floor', 0],
        ['each_floor:EUR', null],
        ['each_floor:SEK', 70],
      ],
      ...[
        ['reviewed', null],
        ['test_share_most', null],
        ['tests_at_once_most', null],
      ],
    ]);
    const idle = await kindOf('platform', { limits: [EACH], currencies: async () => [] }, null);
    const { limits } = await ok<{ limits: Json[] }>('limits.get', { kind: idle.key });
    expect(limits[0]).toEqual(about('each_floor', { per: 'currency' }));
    expect(await refused('limits.get', { kind: 'nobody' })).toEqual([
      ...['VALIDATION', 'kind unknown_kind'],
    ]);
  });

  it.each(HOMES)('saves, removes and keeps every list with who and why, home %s', async (home) => {
    const { key } = await kindOf(home, {}, null);
    const { staffId, app } = member();
    const openTests = home === 'platform' ? 'checked' : 'checked_later';
    const reason = `${'r'.repeat(498)}\u{1F600}!`;
    expect(await ok('limits.save', save(key, LIST, 0, `  ${reason} `), app)).toEqual({
      ...{ rev: 1, limitsRev: 1, complete: true, openTests },
    });
    expect(await ok('limits.save', save(key, { price_floor: null }, 1), app)).toEqual({
      ...{ rev: 2, limitsRev: 2, complete: false, openTests },
    });
    const { price_floor: _, ...rest } = LIST;
    const row = { by: staffId, at: expect.any(String) };
    expect(await ok('limits.history', { kind: key })).toEqual({
      rows: [
        { ...row, limitsRev: 2, limits: rest, reason: REASON },
        { ...row, limitsRev: 1, limits: LIST, reason },
      ],
      nextCursor: null,
    });
    const target = `experiment_limits:${key}`;
    expect(await staffRowsOf(staffId)).toMatchObject([
      { action: 'experiments.limits.save', target, detail: { reason, values: LIST } },
      { target, detail: { reason: REASON, values: { price_floor: null } } },
    ]);
  });

  it('refuses a list that cannot be saved, with every fault, and keeps nothing of it', async () => {
    const { key } = await kindOf('platform');
    const { staffId, app } = member();
    const no = (input: Json) => refused('limits.save', input, app);
    expect(await no(save(key, { price_floor: -1, foul: 1, test_share_most: 'x' }, 1))).toEqual([
      ...['VALIDATION', 'price_floor below_min', 'foul unknown_code', 'test_share_most wrong_type'],
    ]);
    expect(await no(save(key, LIST, 1, 'no'))).toEqual(['VALIDATION', 'reason length']);
    expect(await no(save('nobody', {}, 0))).toEqual(['VALIDATION', 'kind unknown_kind']);
    for (const rev of [0, 2]) {
      expect(await no(save(key, LIST, rev))).toEqual(['CONFLICT', 'changed_since']);
    }
    expect((await ok<Page>('limits.history', { kind: key })).rows).toHaveLength(1);
    expect(await staffRowsOf(staffId)).toEqual([]);
  });

  it('names each version in use that a list stops, and what no one removes during a test', async () => {
    let key = '';
    const subjects = async () => [...(await thingsOf(key)).keys()];
    const own = await kindOf('platform', { subjects }, null);
    ({ key } = own);
    await ok('limits.save', save(key, LIST, 0));
    const one = await running(own);
    own.facts.set(OLD, { price: 600 });
    const list = await ok('limits.get', { kind: own.key });
    expect(await conflictOf('limits.save', save(own.key, { price_floor: 601 }, 1))).toEqual({
      reason: 'in_use_breaks',
      breaks: [{ subject: one.subject, ref: OLD, code: 'price_floor' }],
    });
    const none = { price_floor: null, tests_at_once_most: null };
    expect(await conflictOf('limits.save', save(own.key, none, 1))).toEqual({
      reason: 'in_test',
      codes: ['price_floor', 'tests_at_once_most'],
    });
    expect(await ok('limits.get', { kind: own.key })).toEqual(list);
  });

  it('pages 51 saved lists, and takes no cursor of another kind or list', async () => {
    const [{ key }, other] = [await kindOf('platform', {}, null), await kindOf('platform')];
    for (let rev = 0; rev < 51; rev += 1) {
      await ok('limits.save', save(key, { price_floor: rev }, rev));
    }
    const first = await ok<Page>('limits.history', { kind: key });
    expect(first.rows.map(({ limitsRev }) => limitsRev)).toEqual(
      Array.from({ length: 50 }, (_, i) => 51 - i),
    );
    const cursor = first.nextCursor;
    const next = await ok<Page>('limits.history', { kind: key, cursor });
    expect(next.rows.map(({ limitsRev }) => limitsRev)).toEqual([1]);
    expect(next.nextCursor).toBeNull();
    const made = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    for (const [kind, bad] of [
      [other.key, cursor],
      ...['', 'x', made({ s: 'events', k: key, r: 3 })].map((text) => [key, text]),
      ...[0, 1.5, 2 ** 31, '3', null].map((r) => [key, made({ s: 'history', k: key, r })]),
    ]) {
      expect(await refused('limits.history', { kind, cursor: bad }), `${bad}`).toEqual([
        ...['VALIDATION', 'cursor invalid_cursor'],
      ]);
    }
    expect(await refused('applies.list', { cursor })).toEqual([
      ...['VALIDATION', 'cursor invalid_cursor'],
    ]);
    expect(await refused('limits.history', { kind: 'A' })).toEqual(['VALIDATION', 'kind format']);
  }, 60_000);

  it.each(HOMES)(
    'takes 8 saves and 8 modes at once, home %s: of one kind the first alone',
    async (home) => {
      const kinds = await eight(() => kindOf(home, {}, null));
      const of = (n: number) => kinds[n]?.key as string;
      const saved = await eight((n) => ok('limits.save', save(of(n), LIST, 0), member().app));
      expect(saved).toMatchObject(kinds.map(() => ({ rev: 1, complete: true })));
      const modeOf = (n: number) => ({ target: of(n), mode: 'ai_applies', expectedRev: 1 });
      const moded = await eight((n) => ok('kinds.setMode', modeOf(n), member().app));
      expect(moded).toEqual(kinds.map(() => ({ rev: 2 })));
      // Eight members of the staff who saw the same: four save, four set the mode.
      const answers = await eight((n) =>
        n % 2 === 0
          ? owner.app.call('experiments.limits.save', save(of(0), { price_floor: n }, 2))
          : owner.app.call('experiments.kinds.setMode', { ...modeOf(0), expectedRev: 2 }),
      );
      expect(answers.map(({ status }) => status).sort()).toEqual([200, ...Array(7).fill(409)]);
      expect(await ok('limits.get', { kind: of(0) })).toMatchObject({ rev: 3 });
    },
    60_000,
  );
});

describe('a start that staff confirm', () => {
  type Shown = { reason: string; codes: string[]; rev: number; amounts: Record<string, Json> };
  const confirms = async () => {
    const own = await kindOf('platform', { limits: [FLOOR, EACH], confirmsMissing: true }, null);
    own.facts.set(NEW, { price: 700, high: 1_250 });
    own.facts.set(THIRD, { price: 5 });
    return own;
  };
  const draft = async ({ key }: Own, ref: string): Promise<string> => {
    const subject = `${MARK} ${newId()}`;
    await putThing(key, subject, OLD);
    const input = testInput(key, { subject, versions: [wordsOf(OLD), wordsOf(ref)] });
    return (await ok<{ testId: string }>('create', input)).testId;
  };
  const eur = (lowMinor: number, highMinor = lowMinor) => ({
    lowMinor,
    highMinor,
    currency: 'EUR',
  });
  const CODES = ['price_floor', 'each_floor:EUR'];

  it('shows the codes, the rev and the amounts, and starts with exactly these', async () => {
    const testId = await draft(await confirms(), NEW);
    const { staffId, app } = member();
    const shown = await conflictOf('start', { testId, rev: 1 }, app);
    expect(shown).toEqual({
      ...{ reason: 'limits_missing', codes: CODES, rev: 1 },
      amounts: { a: eur(900), b: eur(700, 1_250) },
    });
    expect(await staffRowsOf(staffId)).toEqual([]);
    const { reason: _, ...confirm } = shown as Shown;
    for (const wrong of [
      { ...confirm, codes: CODES.slice(1) },
      { ...confirm, amounts: { ...confirm.amounts, b: eur(700, 1_249) } },
      { ...confirm, amounts: { a: eur(900) } },
    ]) {
      expect(await conflictOf('start', { testId, rev: 1, confirm: wrong }, app)).toEqual(shown);
    }
    expect(await ok('get', { testId })).toMatchObject({ state: 'draft', rev: 1 });
    expect(await ok('start', { testId, rev: 1, confirm }, app)).toEqual({ rev: 2 });
    expect(await ok('get', { testId })).toMatchObject({
      ...{ state: 'running', waived: CODES, waivedBy: staffId, waivedRev: 1 },
    });
    expect(await staffRowsOf(staffId)).toMatchObject([
      { action: 'experiments.start', target: `experiment:${testId}` },
    ]);
  });

  it('starts no other draft of the same rev, whose amounts nobody saw', async () => {
    const own = await confirms();
    const [one, two] = [await draft(own, NEW), await draft(own, THIRD)];
    const [ofOne, ofTwo] = [
      await conflictOf('start', { testId: one, rev: 1 }),
      await conflictOf('start', { testId: two, rev: 1 }),
    ] as [Shown, Shown];
    expect([ofOne.rev, ofOne.codes]).toEqual([ofTwo.rev, ofTwo.codes]);
    const { reason: _, ...confirm } = ofOne;
    expect(await conflictOf('start', { testId: two, rev: 1, confirm })).toEqual(ofTwo);
    expect(await ok('get', { testId: two })).toMatchObject({ state: 'draft' });
    expect(await ok('start', { testId: one, rev: 1, confirm })).toEqual({ rev: 2 });
  });

  it('says anew what is to be confirmed when the draft, the list or what is in use moved on', async () => {
    const own = await confirms();
    const testId = await draft(own, NEW);
    const now = { codes: CODES, rev: 1, amounts: { a: eur(900), b: eur(700, 1_250) } };
    expect(await conflictOf('start', { testId, rev: 7 })).toEqual({
      ...{ reason: 'changed_since', ...now },
    });
    // The list is complete by now, and the version costs something else.
    const { limits } = await ok<{ limits: { code: string }[] }>('limits.get', { kind: own.key });
    const values = Object.fromEntries(limits.map(({ code }) => [code, 1]));
    await ok('limits.save', { kind: own.key, values, expectedRev: 0, reason: REASON });
    own.facts.set(NEW, { price: 800 });
    const shown = await conflictOf('start', { testId, rev: 1, confirm: now });
    const amounts = { a: eur(900), b: eur(800) };
    expect(shown).toEqual({ reason: 'changed_since', codes: [], rev: 1, amounts });
    const { subject } = await ok<{ subject: string }>('get', { testId });
    await putThing(own.key, subject, OTHER);
    const confirm = { codes: [], rev: 1, amounts };
    const again = await conflictOf('start', { testId, rev: 1, confirm });
    expect(again).toEqual({ reason: 'changed_since' });
    await putThing(own.key, subject, OLD);
    expect(await ok('start', { testId, rev: 1, confirm })).toEqual({ rev: 2 });
  });

  it('takes no confirmation without its amounts, of another rev, or for a test of a tenant', async () => {
    const testId = await draft(await confirms(), NEW);
    const confirm = { codes: CODES, rev: 1, amounts: { a: eur(900), b: eur(700, 1_250) } };
    for (const missing of ['codes', 'rev', 'amounts']) {
      const input = { testId, rev: 1, confirm: { ...confirm, [missing]: undefined } };
      expect((await owner.app.call('experiments.start', input)).status, missing).toBe(400);
    }
    const other = { testId, rev: 1, confirm: { ...confirm, rev: 2 } };
    expect(await refused('start', other)).toEqual(['VALIDATION', 'confirm.rev other_rev']);
    const inTenant = { testId, rev: 1, confirm, tenantId: mine.tenantId };
    expect(await refused('start', inTenant)).toEqual(['VALIDATION', 'confirm wrong_home']);
    expect(await ok('get', { testId })).toMatchObject({ state: 'draft', rev: 1 });
  });
});

describe('a start while testing is off', () => {
  const DRAFT = { state: 'draft', startedAt: null, intakeUntil: null, rev: 1 } as const;
  const OLD_AND_NEW = {
    versions: [OLD, NEW].map(versionOf),
    stages: [{ no: 1, from: new Date().toISOString(), shares: { a: 9_000, b: 1_000 } }],
  };
  const turn = (scope: string, off: boolean) => ok('switch', { scope, off, reason: REASON });

  it.each([
    ['platform', 'kind'],
    ['tenant', 'kind'],
    ['tenant', 'tenant'],
  ] as const)('a test of the home %s is not started while its %s is off', async (home, what) => {
    const own = await kindOf(home);
    const one = await running(own, { ...DRAFT, ...OLD_AND_NEW });
    const scope = what === 'kind' ? `kind:${own.key}` : `tenant:${mine.tenantId}`;
    await turn(scope, true);
    try {
      const before = await one.all();
      const start = { ...one.ref, rev: 1 };
      expect(await refused('start', start)).toEqual(['CONFLICT', 'switched_off']);
      expect(await one.all()).toEqual(before);
    } finally {
      await turn(scope, false);
    }
    expect(await ok('start', { ...one.ref, rev: 1 })).toEqual({ rev: 2 });
  });

  it('names the version that a limit stops, for a test of a tenant too', async () => {
    for (const home of HOMES) {
      const own = await kindOf(home);
      own.facts.set(NEW, { price: 1 });
      const one = await running(own, { ...DRAFT, ...OLD_AND_NEW });
      const said = await conflictOf('start', { ...one.ref, rev: 1 });
      expect(said, home).toEqual({ reason: 'price_floor', version: 'b' });
    }
  });
});

describe('who may', () => {
  /** Someone with a role of these permissions, which the runner of the staff tasks reads too. */
  async function only(...permissions: string[]) {
    const role = `custom_${newId()}`;
    await sql('insert into staff.roles (key, permissions) values ($1, $2::text[])', [
      role,
      permissions,
    ]);
    return member(role, { rolePermissions: () => permissions });
  }
  /** The writes of the guard in `home`, by the permission they need, and all they could change. */
  async function writes(home: Home) {
    const own = await kindOf(home);
    const [waiting, open] = [await running(own, WAITS), await watched(own)];
    const { key } = own;
    const manage: [string, Json][] = [
      ['decide', { ...waiting.ref, rev: 2, use: 'b', reason: REASON }],
      ['undo', { applyId: open.applyId, ...homeOf(home), reason: REASON }],
      ['kinds.setMode', { target: key, mode: 'ai_applies', expectedRev: 1 }],
    ];
    const limits: [string, Json][] = [
      ['limits.save', { kind: key, values: { price_floor: 1 }, expectedRev: 1, reason: REASON }],
    ];
    const all = async () => [
      await waiting.all(),
      await open.all(),
      await sql('select to_jsonb(x) as x from platform.experiment_kinds x where kind = $1', [key]),
      (await ok<Page>('limits.history', { kind: key })).rows,
    ];
    return { key, manage, limits, all };
  }
  async function allRefused({ staffId, app }: ReturnType<typeof member>, calls: [string, Json][]) {
    for (const [name, input] of calls) {
      expect(await refused(name, input, app), name).toEqual(['FORBIDDEN']);
    }
    expect(await auditOf(mine.tenantId, staffId)).toEqual({ staff: [], tenant: [] });
  }

  it.each(HOMES)(
    'support reads, and is refused every write with no row changed, home %s',
    async (home) => {
      const { key, manage, limits, all } = await writes(home);
      const before = await all();
      await allRefused(member('support'), [...manage, ...limits]);
      expect(await all()).toEqual(before);
      const { app } = member('support');
      await ok('kinds.list', undefined, app);
      await ok('limits.get', { kind: key }, app);
      await ok('limits.history', { kind: key }, app);
      await ok('applies.list', { ...homeOf(home), kind: key }, app);
      expect(await all()).toEqual(before);
    },
  );

  it.each(HOMES)(
    'manage without limits saves no list, limits without manage nothing else, home %s',
    async (home) => {
      const { key, manage, limits, all } = await writes(home);
      const before = await all();
      const manager = await only('experiments.read', 'experiments.manage');
      await allRefused(manager, limits);
      const keeper = await only('experiments.limits');
      await allRefused(keeper, manage);
      const reads: [string, Json][] = [
        ['kinds.list', {}],
        ['limits.get', { kind: key }],
        ['limits.history', { kind: key }],
        ['applies.list', homeOf(home)],
      ];
      await allRefused(keeper, reads);
      expect(await all()).toEqual(before);
      for (const [name, input] of manage) await ok(name, input, manager.app);
      const [[name, input]] = limits as [[string, Json]];
      expect(await ok(name, { ...input, expectedRev: 2 }, keeper.app)).toMatchObject({ rev: 3 });
    },
  );
});

it('no word, ref or content of a test is in a staff audit row, also of a refused move', async () => {
  // The cases above decided, undid, stopped and refused tests of both homes, all with the mark.
  const rows = await sql<{ action: string; n: number }>(
    `select action, count(*)::int as n from platform.staff_audit
      where staff_id = any($1::uuid[]) group by action`,
    [staff],
  );
  const actions = rows.map(({ action }) => action);
  expect(actions).toEqual(
    expect.arrayContaining(['experiments.decide', 'experiments.undo', 'experiments.limits.save']),
  );
  const marked = await sql(
    `select action, detail from platform.staff_audit x
      where staff_id = any($1::uuid[]) and (x::text like $2 or detail::text like '%"before"%')`,
    [staff, `%${MARK}%`],
  );
  expect(marked).toEqual([]);
});
