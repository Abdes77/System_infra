// Tests about a tenant's own things in use (track TAB3), for the software tests of an apply in a tenant
// and of the closing: kinds whose things are rows of the tenant's database (apply-kinds.ts), a test of
// three versions about one of them, and a process that dies in a change. A test file that uses `killed`
// wires faulty-db.ts.
import { type Actor, type Change, getTenantDb, type TenantWriteTx, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Facts, Verdict } from '@erp/experiment-rules';
import type { Json, TestVersion, VersionKey } from '@erp/experiments';
import {
  type ApplyFns,
  applyTenantVersion,
  type By,
  readTenantTest,
  registerTenantApply,
  type TestRow,
} from '@erp/server/experiments';
import {
  type Call,
  dyingAfter,
  forgetThings,
  putThing,
  swapFns,
  thingsOf,
} from '../../../server-admin/test/experiments/apply-kinds.ts';
import type { TestKind } from '../../src/experiments/kinds.ts';
import { tenantApplies } from '../../src/experiments/tenant-applies.ts';
import { dbFaults } from './faulty-db.ts';
import { asTenantOwner, plantTest } from './planted-tests.ts';
import { pricedKind, saveList } from './priced-kinds.ts';

export const STAFF: By = { origin: 'staff', staffId: newId() };
export const AI: By = { origin: 'ai' };
export const KIND: By = { origin: 'kind' };
export const WATCH: By = { origin: 'watch' };

/** Who acts in a tenant: a staff member, or the system, which says what it is. */
export function actsAs(by: By): [Actor, { by?: 'ai' | 'kind' | 'watch' }] {
  const staffId = by.origin === 'staff' ? by.staffId : null;
  const actor = { userId: null, staffId, requestId: 'tenant-things' };
  return [actor, by.origin === 'staff' ? {} : { by: by.origin }];
}

/** A complete list; a kind that watches itself has the first two of it. */
export const LIST = {
  ...{ price_floor: 500, discount_most: 50 },
  ...{ test_share_most: 2_000, tests_at_once_most: 100 },
};

/** The thing `ref`: 900 a month, unless a case gives its kind other facts. */
export const thing = (ref: string): { ref: string; content: Json } => ({
  ref,
  content: { words: ref, price: 900, discount: 0 },
});
/** A version as staff hand it over without a test. */
export const loose = (ref: string): TestVersion => ({
  ...{ key: 'a' as const, ...thing(ref) },
  ...{ droppedAt: null, dropCode: null },
});

export interface Stand {
  key: string;
  target: TestTenant['target'];
  calls: Call[];
  /** What a case puts in the place of one of the functions. */
  over: Partial<ApplyFns<TenantWriteTx>>;
  /** By ref, instead of what the version says of itself. */
  facts: Map<string, Facts | 'throws'>;
}

const stands: Stand[] = [];

/**
 * A kind of the tenants in one database, whose AI applies, with a complete list. It reads its things
 * and facts over the connection it is given, as a real one does. Only the role `admin` may write them.
 */
export async function stand(
  { target }: Pick<TestTenant, 'target'>,
  over: Partial<TestKind> = {},
  isOpen = true,
): Promise<Stand> {
  const calls: Call[] = [];
  const facts: Stand['facts'] = new Map();
  const key = pricedKind('tenant', {
    current: async (read, subject) => {
      if (read.scope !== 'tenant') throw new Error('a kind of a tenant reads the tenant');
      const [row] = await read.db.read((tx) =>
        tx.query<{ ref: string }>(
          'select ref from things_of_tests.in_use where kind = $1 and subject = $2',
          [key, subject],
        ),
      );
      return row ? thing(row.ref) : null;
    },
    facts: async (read, { ref, content }) => {
      if (read.scope === 'tenant') await read.db.read((tx) => tx.query('select 1'));
      const known = facts.get(ref);
      if (known === 'throws') throw new Error(`nobody knows ${ref}`);
      return { ...(content as Facts), ...known };
    },
    ...over,
  });
  const one: Stand = { key, target, calls, over: {}, facts };
  stands.push(one);
  // The first test about a thing makes the table; a kind that is asked before finds it too.
  await putThing(key, 'nobody asks for it', 'old', target);
  registerFns(one);
  if (isOpen) {
    const { price_floor, discount_most } = LIST;
    await saveList(key, over.watchedBy === 'kind' ? { price_floor, discount_most } : LIST);
    await mode(key, 'ai_applies');
  }
  return one;
}

/** Tells this process how the kind puts versions into use, also after `forgetFns`. */
export function registerFns(one: Stand): void {
  const real = swapFns(one.key, one.calls);
  registerTenantApply(one.key, {
    apply: (tx, input) => (one.over.apply ?? real.apply)(tx, input),
    undo: (tx, input) => (one.over.undo ?? real.undo)(tx, input),
    finish: (tx, input) => (one.over.finish ?? real.finish)(tx, input),
  });
}
export const forgetFns = ({ key }: Stand): boolean => tenantApplies.removeForTests(key);

export const mode = (kind: string, to: 'ai_applies' | 'staff_first') =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.experiment_kinds as k (kind, mode, rev) values ($1, $2, 1)
       on conflict (kind) do update set mode = excluded.mode, rev = k.rev + 1`,
      [kind, to],
    ),
  );

/** Takes the things of all these kinds away again, with their functions. */
export async function forgetStands(): Promise<void> {
  for (const target of new Set(stands.map((one) => one.target))) {
    const kinds = stands.filter((one) => one.target === target).map(({ key }) => key);
    await forgetThings(kinds, target);
  }
  for (const one of stands) forgetFns(one);
}

export const WINS: Verdict = {
  ...{ state: 'winner', winner: 'b', drop: [], leads: {}, leadsDiffer: false },
};
/** What the server says of a test; a file hands it to `setTenantVerdictsForTests`. */
export const verdicts = new Map<string, Verdict>();

/** One test about a subject of its own, and what a case does with it. */
export interface Case {
  kind: Stand;
  id: string;
  subject: string;
  /** `rev` left out: whatever the test has. */
  use(by?: By, version?: VersionKey, rev?: number): Promise<{ applyId: string }>;
  row(): Promise<TestRow>;
  inUse(): Promise<string | undefined>;
  /** Somebody changes the thing outside the test. */
  put(ref: string): Promise<void>;
  record(): Promise<Record<string, unknown> | undefined>;
}

/** A test of `old`, `new` and `third` that runs, with figures that name `new`; `over` as stored. */
export async function running(
  t: TestTenant,
  kind: Stand,
  over: Partial<TestRow> = {},
): Promise<Case> {
  const { key, target } = kind;
  const subject = over.subject ?? newId();
  const versions = ['old', 'new', 'third'].map(
    (ref, i): TestVersion => ({ ...loose(ref), key: 'abc'.charAt(i) as VersionKey }),
  );
  const from = new Date(Date.now() - 60_000).toISOString();
  const [list] = await withConn('migrator', 'platform', (c) =>
    c.query<{ rev: number }>(
      'select limits_rev as rev from platform.experiment_kinds where kind = $1',
      [key],
    ),
  );
  const id = await plantTest(t, {
    ...{ kind: key, subject, versions, limitsRev: list?.rev ?? 0 },
    stages: [{ no: 1, from, shares: { a: 6000, b: 2000, c: 2000 } }],
    ...over,
  });
  if (!(await thingsOf(key, target)).has(subject)) await putThing(key, subject, 'old', target);
  verdicts.set(id, WINS);
  const db = getTenantDb(t.tenantId, 'admin');
  return {
    ...{ kind, id, subject },
    use(by = STAFF, version = 'b', rev) {
      const [actor, opts] = actsAs(by);
      const seen = rev === undefined ? {} : { rev };
      const input = { kind: key, subject, testId: id, version, reason: 'it won' };
      return applyTenantVersion(db, actor, { ...input, ...opts, ...seen });
    },
    row: async () => (await readTenantTest(db, id)) as TestRow,
    inUse: async () => (await thingsOf(key, target)).get(subject),
    put: (ref) => putThing(key, subject, ref, target),
    async record() {
      const [row] = await asTenantOwner(
        t,
        `select * from tenant.experiment_applies
          where tenant_id = $1::uuid and kind = $2 and subject = $3`,
        [t.tenantId, key, subject],
      );
      return row;
    },
  };
}

/** The same test with `new` in use and watched. */
export async function watched(
  t: TestTenant,
  kind: Stand,
  by: By = STAFF,
  over: Partial<TestRow> = {},
): Promise<Case & { applyId: string }> {
  const one = await running(t, kind, over);
  return { ...one, applyId: (await one.use(by)).applyId };
}

/** What a process that dies throws. */
export const DIED = 'the process died after write';

/**
 * The process dies in the change that `call` makes: after write number `at` of the move (of the kind,
 * the record, the test and its event), or with `audit` after the audit row. Fails when the move makes
 * fewer writes.
 */
export async function killed(at: number | 'audit', call: () => Promise<unknown>): Promise<unknown> {
  let writes = 0;
  const wrap = <T>(change: Change<T>): Change<T> =>
    at === 'audit'
      ? {
          ...change,
          events: () => {
            writes = -1;
            throw new Error(`${DIED} audit`);
          },
        }
      : {
          ...change,
          apply: async (tx) => {
            const dying = dyingAfter(tx, at);
            try {
              await change.apply(dying.tx);
            } finally {
              writes = dying.writes();
            }
            throw new Error(`${DIED} ${at}, before the commit`);
          },
        };
  dbFaults.change = wrap;
  const [ended] = await Promise.allSettled([call()]).finally(() => {
    dbFaults.change = null;
  });
  if (at !== 'audit' && writes !== at) throw new Error(`only ${writes} writes, not ${at}`);
  if (at === 'audit' && writes !== -1) throw new Error('no audit row was written');
  return ended.status === 'rejected' ? ended.reason : undefined;
}
