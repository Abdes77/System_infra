// Both homes behind one face for the attacks on the way into use and back (into-use-and-back.test.ts, TAB3S14a):
// a test of `old`, `new` and `third` (versions `a`, `b`, `c`) that has run for five days about a thing that is
// a row (apply-kinds.ts), its totals as a kind hands them in, every move of it, and the ticks as the product
// runs them. What is put in the place of the product is a kind's own functions, the clock and a database that
// is away (faulty-db.ts, which the test file wires).
import {
  type Actor,
  authDb,
  type Change,
  commitChange,
  getTenantDb,
  type Row,
  type SqlRunner,
  type TenantDb,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import type { Outcome, Stage, VersionKey } from '@erp/experiments';
import {
  type ApplyFns,
  type ApplyRecord,
  applyTenantVersion,
  armFor,
  type By,
  type ExperimentError,
  putTenantTotals,
  readTenantTest,
  setTenantShares,
  stopTenantTest,
  type TestKind,
  type TestRow,
  tenantArmFor,
  tickTenantTest,
  undoTenantApply,
} from '@erp/server/experiments';
import { policySeamForTests } from '../../../server/src/experiments/policy.ts';
import { tenantTick } from '../../../server/src/experiments/tenant-tick.ts';
import { dbFaults } from '../../../server/test/experiments/faulty-db.ts';
import { jobContext } from '../../../server/test/experiments/job-context.ts';
import {
  asTenantOwner,
  deleteIndexRows,
  plantTest,
  waitsFor,
} from '../../../server/test/experiments/planted-tests.ts';
import { storedPlatformTest } from '../../../server/test/experiments/platform-tests.ts';
import { pricedKind, saveList } from '../../../server/test/experiments/priced-kinds.ts';
import type { Handed } from '../../../server/test/experiments/report-as-verdict.ts';
import {
  actsAs,
  loose,
  mode,
  type Stand,
  stand,
  thing,
} from '../../../server/test/experiments/tenant-things.ts';
import { fiveDays } from '../../../server/test/experiments/watched-figures.ts';
import { platformApplies } from '../../src/experiments/applies.ts';
import {
  applyVersion,
  putPlatformTotals,
  readPlatformTest,
  registerPlatformApply,
  setPlatformShares,
  stopPlatformTest,
  undoApply,
  watchPlatformTest,
} from '../../src/experiments/index.ts';
import { recheckStep } from '../../src/experiments/steps/recheck.ts';
import { returnsStep } from '../../src/experiments/steps/returns.ts';
import { watchStep } from '../../src/experiments/steps/watch.ts';
import { dyingAfter, forgetThings, putThing, swapFns, thingsOf } from './apply-kinds.ts';
import { deleteTests } from './platform-home.ts';

const db = authDb('admin');
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
const PLENTY = 60_000;
export const NAMES = ['platform', 'tenant'] as const;
type Name = (typeof NAMES)[number];

export const FULL_LIST = {
  ...{ price_floor: 500, discount_most: 50 },
  ...{ test_share_most: 2_000, tests_at_once_most: 100 },
};

/** `ApplyFns` over any connection, as `swapFns` has them; `apply` is told more than it needs. */
type Fns = Required<ApplyFns<SqlRunner>>;
/** A kind of one home; `over` takes the place of one of its functions. */
export type Kind = Omit<Stand, 'over'> & { over: Partial<Fns>; real: Fns };

type Noted = { event: string; origin: string; detail: Record<string, unknown> };
export type Kept = Pick<ApplyRecord, 'id' | 'testId' | 'version' | 'by' | 'isUndone'> & {
  undoCode: string | null;
  isRefused: boolean;
};

/** Who moves it, when, and on which `rev`. */
interface At {
  now?: Date;
  rev?: number;
}

/** A test, and everything a case does with it. */
export interface One {
  kind: Kind;
  id: string;
  subject: string;
  row(): Promise<TestRow>;
  events(): Promise<Noted[]>;
  /** What was put into use for this thing, the oldest first. */
  applies(): Promise<Kept[]>;
  inUse(): Promise<string | undefined>;
  /** Somebody changes the thing by hand, without the lock of its subject. */
  put(ref: string): Promise<void>;
  /** The kind hands in all its totals, as they are from now on. */
  figures(rows: readonly Handed[]): Promise<unknown>;
  /** Totals no kind can hand in, straight in the table. */
  plantFigures(rows: readonly Handed[]): Promise<unknown>;
  shares(shares: Stage['shares'], by: By): Promise<unknown>;
  apply(by: By, version?: VersionKey, at?: At): Promise<string>;
  undo(applyId: string, by: By, code?: string, at?: At): Promise<'done' | 'changed_since'>;
  stop(by: By, outcome?: Outcome, at?: At): Promise<void>;
  /** A limit refused an act of the winner: what a touch leaves on the row. */
  wantBack(code?: string): Promise<void>;
  /** The version somebody without a unit gets for an act at this moment, from a process that kept nothing. */
  given(now?: Date): Promise<string>;
}

export interface Home {
  name: Name;
  target: TestTenant['target'];
  /** A kind whose AI applies, with a complete list. */
  kind(over?: Partial<TestKind>): Promise<Kind>;
  run(kind: Kind, over?: Partial<TestRow>): Promise<One>;
  /** Staff put a version into use without a test; answers the apply. */
  loose(one: Pick<One, 'kind' | 'subject'>, ref: string, by: By): Promise<string>;
  undoLoose(applyId: string, by: By): Promise<'done' | 'changed_since'>;
  /** One tick of this home over all that this file has in it now; answers what was reported or thrown. */
  tick(now?: Date): Promise<string[]>;
  /** What a kind does after it handed in totals: the watch looks at this test alone, and nobody checks its list. */
  lookAt(one: One, now?: Date): Promise<unknown>;
  /** The process of a tick dies after that many writes of its next change that is not a kept verdict. */
  tickThatDies(writes: number): Promise<{ wrote: number }>;
  /** `meanwhile` is done once, right before the next transaction in which `what` happens. */
  before(what: 'apply' | 'keep', meanwhile: () => Promise<unknown>): void;
  close(): Promise<void>;
}

const same = (code: string) => ({ outcome: code as Outcome, code: 'by_hand' });

// ---- held transactions

/** Does `work` in a transaction of its own as the owner, and keeps it open until `free`. */
export async function hold(
  { target }: Pick<Home, 'target'>,
  one: Pick<One, 'id'> & { tenantId?: string },
  lock: 'for update' | 'for share',
): Promise<{ pid: number; free(): Promise<void> }> {
  let free = () => {};
  const until = new Promise<void>((done) => {
    free = done;
  });
  let begun = (_pid: number) => {};
  const pid = new Promise<number>((done) => {
    begun = done;
  });
  const schema = one.tenantId === undefined ? 'platform' : 'tenant';
  const held = withConn('migrator', target, async (c) => {
    await c.query('begin');
    if (one.tenantId) await c.query(`select set_config('app.tenant_id', $1, true)`, [one.tenantId]);
    const [own] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
    await c.query(`select 1 from ${schema}.experiments where id = $1::uuid ${lock}`, [one.id]);
    begun(own?.pid as number);
    await until;
    await c.query('commit');
  });
  return {
    pid: await pid,
    free: async () => {
      free();
      await held;
    },
  };
}

/** Stops whoever passes until it is opened; `pid`: the connection of the one that waits. */
export function gate() {
  let open = () => {};
  const opened = new Promise<void>((done) => {
    open = done;
  });
  let come = (_pid: number) => {};
  const pid = new Promise<number>((done) => {
    come = done;
  });
  return {
    pid,
    open: () => open(),
    async pass(tx: SqlRunner) {
      const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      come(own?.pid as number);
      await opened;
    },
  };
}
export { waitsFor };

/** What a call that may be refused ended with: its answer or the code. */
export const codeOf = (call: Promise<unknown>): Promise<unknown> =>
  call.then(
    (value) => value ?? 'done',
    (error: unknown) => (error as ExperimentError).code ?? (error as Error).message,
  );

// ---- the parts both homes have in common

let undoClock = () => {};
/** From now on this process has read nothing, and its clock stands at `now`. */
export function newProcess(now: Date): void {
  undoClock();
  undoClock = policySeamForTests({ clock: () => now.getTime() });
}
export function clockAsItIs(): void {
  undoClock();
  undoClock = () => {};
}

/** The kinds of the platform that this file has made. */
const platformKinds: Kind[] = [];

/** The kind says its functions through `over`, as `stand` of a tenant does. */
const fnsOf = (kind: Pick<Kind, 'over' | 'real'>): Fns => ({
  apply: (tx, input) => (kind.over.apply ?? kind.real.apply)(tx, input),
  undo: (tx, input) => (kind.over.undo ?? kind.real.undo)(tx, input),
  finish: (tx, input) => (kind.over.finish ?? kind.real.finish)(tx, input),
});

const RECORD = `id::text as id, test_id::text as "testId", version, by, undone_at is not null as "isUndone",
  undo_code as "undoCode", undo_refused_at is not null as "isRefused"`;

type Sql = <R extends Row>(text: string, params?: unknown[]) => Promise<R[]>;

/** The reads that differ in the schema alone; `$1` is the tenant, or null. */
function readsOf(
  name: Name,
  sql: Sql,
  { kind, id, subject }: Pick<One, 'kind' | 'id' | 'subject'>,
) {
  const mine = name === 'tenant' ? 'tenant_id = $1::uuid' : '$1::uuid is null';
  return {
    events: () =>
      sql<Noted & Row>(
        `select event, origin, detail from ${name}.experiment_events
          where ${mine} and test_id = $2::uuid
            and event not in ('created', 'verdict', 'split_counts', 'figures_closed')
          order by at, id`,
        [id],
      ),
    applies: () =>
      sql<Kept & Row>(
        `select ${RECORD} from ${name}.experiment_applies
          where ${mine} and kind = $2 and subject = $3 order by at, id`,
        [kind.key, subject],
      ),
    inUse: async () => (await thingsOf(kind.key, kind.target)).get(subject),
    put: (ref: string) => putThing(kind.key, subject, ref, kind.target),
    async plantFigures(rows: readonly Handed[]) {
      for (const { goal, stage, version, n, sum, squares, hits } of rows) {
        const [column, value] = name === 'tenant' ? ['tenant_id, ', '$1::uuid, '] : ['', ''];
        await sql(
          `insert into ${name}.experiment_totals
             (${column}test_id, goal, stage, version, source, n, sum, squares, hits)
           select ${value}$2::uuid, $3, $4, $5, 'planted', $6, $7, $8, $9
            where $1::uuid is null or $1::uuid is not null`,
          [id, goal, stage, version, n, sum, squares, hits],
        );
      }
    },
    async wantBack(code = 'price_floor') {
      await sql(
        `update ${name}.experiments set return_wanted = $3, rev = rev + 1
          where ${mine} and id = $2::uuid`,
        [id, code],
      );
    },
  };
}

const versions = (): TestRow['versions'] =>
  ['old', 'new', 'third'].map((ref, i) => ({ ...loose(ref), key: 'abc'.charAt(i) as VersionKey }));

const limitsRevOf = async (kind: string): Promise<number> => {
  const [row] = await db.query<{ rev: number }>(
    'select limits_rev as rev from platform.experiment_kinds where kind = $1',
    [kind],
  );
  return row?.rev ?? 0;
};

/** A write of a move; a verdict that is kept, and a row that only a lock makes, are none. */
const MOVES = /^\s*(insert|update|delete)\b/i;
const KEEPS =
  /insert into platform\.experiment_(kinds|events \(id, test_id, event, detail, origin, at\))/i;

let seq = 0;
const nextSeq = () => {
  seq += 1;
  return seq;
};

// ---- the platform

const testsMade: string[] = [];

export function platformHome(said: () => string[]): Home {
  const kinds: Kind[] = [];
  const move = <T>(fn: (tx: SqlRunner) => Promise<T>) => db.transaction(fn);
  const sql: Sql = (text, params = []) =>
    withConn('migrator', 'platform', (c) => c.query(text, [null, ...params]));

  const home: Home = {
    name: 'platform',
    target: 'platform',
    async kind(over = {}) {
      const calls: Kind['calls'] = [];
      const facts: Kind['facts'] = new Map();
      const key = pricedKind('platform', {
        current: async (_read, subject) => {
          const ref = (await thingsOf(key)).get(subject);
          return ref === undefined ? null : thing(ref);
        },
        facts: async (_read, { ref, content }) => {
          const known = facts.get(ref);
          if (known === 'throws') throw new Error(`nobody knows ${ref}`);
          return { ...(content as object), ...known };
        },
        ...over,
      });
      const kind: Kind = {
        ...{ key, target: 'platform', calls, facts, over: {} },
        real: swapFns(key, calls),
      };
      registerPlatformApply(key, fnsOf(kind));
      kinds.push(kind);
      platformKinds.push(kind);
      const { price_floor, discount_most } = FULL_LIST;
      await saveList(key, over.watchedBy === 'kind' ? { price_floor, discount_most } : FULL_LIST);
      await mode(key, 'ai_applies');
      return kind;
    },
    async run(kind, over = {}) {
      const id = newId();
      const subject = over.subject ?? newId();
      testsMade.push(id);
      await storedPlatformTest({
        ...fiveDays({ watchedUntil: new Date(Date.now() + HOUR / 2).toISOString() }),
        ...{ id, kind: kind.key, versions: versions(), limitsRev: await limitsRevOf(kind.key) },
        ...over,
        subject,
      });
      if (!(await thingsOf(kind.key)).has(subject)) await putThing(kind.key, subject, 'old');
      const about = { kind: kind.key, subject };
      return {
        ...{ kind, id, subject },
        ...readsOf('platform', sql, { kind, id, subject }),
        row: async () => (await readPlatformTest(db, id)) as TestRow,
        figures: (rows) =>
          move((tx) => putPlatformTotals(tx, { testId: id, source: 'kind', seq: nextSeq(), rows })),
        shares: (shares, by) => move((tx) => setPlatformShares(tx, id, shares, by)),
        async apply(by, version = 'b', { now, rev } = {}) {
          const seen = rev === undefined ? {} : { rev };
          const input = { ...about, testId: id, version, reason: 'it won', ...seen };
          return (await move((tx) => applyVersion(tx, input, by, now))).applyId;
        },
        undo: (applyId, by, code = 'worse', { now, rev } = {}) =>
          move((tx) => undoApply(tx, applyId, code, by, now, rev)),
        stop: (by, outcome = 'stopped', { now, rev } = {}) =>
          move((tx) => stopPlatformTest(tx, id, same(outcome), by, now, rev)),
        async given(now = new Date()) {
          newProcess(now);
          try {
            return (await armFor({ ...about, unit: null, act: 'use', fresh: true })).version;
          } finally {
            clockAsItIs();
          }
        },
      };
    },
    loose: async ({ kind, subject }, ref, by) => {
      const input = {
        kind: kind.key,
        subject,
        testId: null,
        version: loose(ref),
        reason: 'by hand',
      };
      return (await move((tx) => applyVersion(tx, input, by))).applyId;
    },
    undoLoose: (applyId, by) => move((tx) => undoApply(tx, applyId, 'by hand', by)),
    async tick(now = new Date()) {
      const from = said().length;
      const thrown: string[] = [];
      const only = kinds.map(({ key }) => key);
      for (const step of [returnsStep, recheckStep, watchStep]) {
        const ctx = { now, left: () => PLENTY, cursorPrefix: `tab3s14a_${only[0]}`, kinds: only };
        try {
          await step.run(ctx);
        } catch (error) {
          thrown.push((error as Error).message);
        }
      }
      return [...said().slice(from), ...thrown];
    },
    lookAt: async (one, now = new Date()) => watchPlatformTest(await one.row(), now),
    async tickThatDies(writes) {
      let wrote = 0;
      dbFaults.move = (run, work) =>
        run(async (tx) => {
          let own = 0;
          const answer = await work({
            ...tx,
            query: (text, params) => {
              if (dbFaults.dead) throw new Error('the process is dead');
              if (MOVES.test(text) && !KEEPS.test(text)) {
                if (own >= writes) {
                  dbFaults.dead = true;
                  throw new Error(`the process died after write ${own}`);
                }
                own += 1;
                wrote = own;
              }
              return tx.query(text, params);
            },
          });
          // It only kept a verdict, or found nothing to do.
          if (own === 0) return answer;
          dbFaults.dead = true;
          throw new Error('the process died before the commit');
        });
      await home.tick();
      Object.assign(dbFaults, { move: null, dead: false });
      return { wrote };
    },
    before(what, meanwhile) {
      let n = 0;
      dbFaults.move = async (run, work) => {
        n += 1;
        if (n === (what === 'keep' ? 1 : 2)) {
          dbFaults.move = null;
          await meanwhile();
        }
        return run(work);
      };
    },
    close: async () => {},
  };
  return home;
}

// ---- a tenant

const tenants: TestTenant[] = [];

export async function tenantHome(): Promise<Home & { tenantId: string }> {
  const t = await createTestTenant();
  tenants.push(t);
  const { tenantId, target } = t;
  const own = getTenantDb(tenantId, 'admin');
  const sql: Sql = (text, params = []) => asTenantOwner(t, text, [tenantId, ...params]);
  const system: Actor = { userId: null, staffId: null, requestId: 'into-use-homes' };
  /** Is done once, as soon as the figures of a look were read. */
  let afterFigures: (() => Promise<unknown>) | null = null;

  /** The handle of a run, of a process that may write the things in use. */
  const handle = (): TenantDb =>
    Object.assign(getTenantDb(tenantId, 'admin'), {
      read: async <T>(fn: Parameters<typeof own.read<T>>[0]): Promise<T> => {
        let isFigures = false;
        const answer = await own.read<T>((tx) =>
          fn({
            ...tx,
            query: (text, params) => {
              isFigures ||= text.includes('tenant.experiment_totals');
              return tx.query(text, params);
            },
          }),
        );
        if (isFigures && afterFigures !== null) {
          const meanwhile = afterFigures;
          afterFigures = null;
          await meanwhile();
        }
        return answer;
      },
    });

  const home: Home & { tenantId: string } = {
    name: 'tenant',
    ...{ target, tenantId },
    async kind(over = {}) {
      const made = await stand(t, over);
      return Object.assign(made, { real: swapFns(made.key, made.calls) }) as unknown as Kind;
    },
    async run(kind, over = {}) {
      const subject = over.subject ?? newId();
      const id = await plantTest(t, {
        ...fiveDays({ watchedUntil: new Date(Date.now() + 2 * HOUR).toISOString() }),
        ...{ kind: kind.key, versions: versions(), limitsRev: await limitsRevOf(kind.key) },
        ...over,
        subject,
      });
      if (!(await thingsOf(kind.key, target)).has(subject)) {
        await putThing(kind.key, subject, 'old', target);
      }
      const about = { kind: kind.key, subject };
      const at = ({ now, rev }: At) => ({
        ...(now === undefined ? {} : { now }),
        ...(rev === undefined ? {} : { rev }),
      });
      return {
        ...{ kind, id, subject },
        ...readsOf('tenant', sql, { kind, id, subject }),
        row: async () => (await readTenantTest(own, id)) as TestRow,
        figures: (rows) =>
          putTenantTotals(own, system, { testId: id, source: 'kind', seq: nextSeq(), rows }),
        shares(shares, by) {
          const [actor, opts] = actsAs(by);
          return setTenantShares(own, actor, id, shares, opts);
        },
        async apply(by, version = 'b', { now, rev } = {}) {
          const [actor, opts] = actsAs(by);
          const seen = rev === undefined ? {} : { rev };
          const input = { ...about, testId: id, version, reason: 'it won', ...opts, ...seen };
          return (await applyTenantVersion(own, actor, input, now)).applyId;
        },
        undo(applyId, by, code = 'worse', when = {}) {
          const [actor, opts] = actsAs(by);
          return undoTenantApply(own, actor, applyId, code, { ...opts, ...at(when) });
        },
        stop(by, outcome = 'stopped', when = {}) {
          const [actor, opts] = actsAs(by);
          return stopTenantTest(own, actor, id, same(outcome), { ...opts, ...at(when) });
        },
        async given(now = new Date()) {
          newProcess(now);
          try {
            const ask = { tenantId, ...about, unit: null, act: 'use' };
            return (await tenantArmFor(own, ask)).version;
          } finally {
            clockAsItIs();
          }
        },
      };
    },
    async loose({ kind, subject }, ref, by) {
      const [actor, opts] = actsAs(by);
      const input = { kind: kind.key, subject, testId: null, version: loose(ref) };
      return (await applyTenantVersion(own, actor, { ...input, reason: 'by hand', ...opts }))
        .applyId;
    },
    undoLoose(applyId, by) {
      const [actor, opts] = actsAs(by);
      return undoTenantApply(own, actor, applyId, 'by hand', opts);
    },
    async tick(now = new Date()) {
      const db = handle();
      const commit = <T>(change: Change<T>) => commitChange(db, change);
      const { ctx } = jobContext(tenantId);
      try {
        await tenantTick({ ...ctx, db, commit }, { now });
        return [];
      } catch (error) {
        return [(error as Error).message];
      }
    },
    lookAt: (one, now = new Date()) => tickTenantTest(own, system, one.id, now),
    async tickThatDies(writes) {
      let wrote = 0;
      let isDead = false;
      dbFaults.change = (change) =>
        change.action === 'experiments.verdict'
          ? change
          : {
              ...change,
              validate: async (tx) => {
                if (isDead) throw new Error('the process is dead');
                await change.validate(tx);
              },
              apply: async (tx) => {
                const dying = dyingAfter(tx, writes);
                try {
                  await change.apply(dying.tx);
                } finally {
                  wrote = dying.writes();
                  isDead = true;
                }
                throw new Error('the process died before the commit');
              },
            };
      await home.tick();
      dbFaults.change = null;
      return { wrote };
    },
    before(what, meanwhile) {
      if (what === 'keep') {
        // The step `figures` reads them too: the look of the watch comes after it.
        afterFigures = async () => {
          afterFigures = meanwhile;
        };
        return;
      }
      dbFaults.change = (change) => {
        if (change.action !== 'experiments.applied') return change;
        dbFaults.change = null;
        return {
          ...change,
          authorize: async (...given) => {
            await meanwhile();
            await change.authorize(...given);
          },
        };
      };
    },
    close: async () => {},
  };
  return home;
}

/** Takes away what both homes made; the kinds are taken by `forgetStands` and `forgetPricedKinds`. */
export async function forgetHomes(): Promise<void> {
  const keys = platformKinds.map(({ key }) => key);
  for (const key of keys) platformApplies.removeForTests(key);
  await forgetThings(keys);
  await withConn('migrator', 'platform', async (c) => {
    await c.query('delete from platform.experiment_applies where kind = any($1::text[])', [keys]);
    await c.query('delete from platform.experiment_totals where test_id = any($1::uuid[])', [
      testsMade,
    ]);
    await c.query('delete from platform.job_cursors where name like $1', ['tab3s14a_%']);
  });
  await deleteTests(testsMade);
  const ids = tenants.map(({ tenantId }) => tenantId);
  await deleteIndexRows(ids);
  for (const id of ids) await purgeTenant(id);
}
