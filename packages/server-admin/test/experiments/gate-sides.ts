// Both homes behind one face, for the cases of the gates (start-gate.test.ts, content-inert.test.ts):
// the moves of a test, all that a move writes, a transaction of its own that holds a lock, and kinds
// whose things in use and facts a case sets. Every kind reads on the connection it is given, as a real
// one does, so a second connection inside a transaction would show as a hang.
import {
  type Actor,
  AUDIT_LOG_SOURCE,
  authDb,
  getTenantDb,
  type Row,
  type SqlRunner,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { pollUntil, purgeTenant, withConn } from '@erp/db/testing';
import type { Facts, LimitSpec } from '@erp/experiment-rules';
import type { Json, Stage, TestInput } from '@erp/experiments';
import {
  type By,
  createTenantTest,
  defineTestKind,
  readTenantTest,
  replaceTenantDraft,
  setTenantShares,
  startTenantTest,
  stopTenantTest,
  type TestKind,
  type TestRow,
} from '@erp/server/experiments';
import { removeTestKindForTests } from '../../../server/src/experiments/kinds.ts';
import { asTenantOwner, deleteIndexRows } from '../../../server/test/experiments/planted-tests.ts';
import {
  createPlatformTest,
  readPlatformTest,
  replacePlatformDraft,
  saveLimits,
  setPlatformShares,
  startPlatformTest,
  stopPlatformTest,
} from '../../src/experiments/index.ts';
import { deleteTests } from './platform-home.ts';
import { goal } from './stories/input.ts';

const db = authDb('admin');
export const STAFF_ID = newId();
export const STAFF = { origin: 'staff', staffId: STAFF_ID } satisfies By;
export const AI: By = { origin: 'ai' };
const STOPPED = { outcome: 'stopped', code: 'by_hand' } as const;

interface StartOptions {
  /** The `rev` the caller saw; default 1, that of a new draft. */
  rev?: number;
  codes?: readonly string[];
  now?: Date;
}

export interface Side {
  readonly name: 'platform' | 'tenant';
  create(input: TestInput, by?: By): Promise<string>;
  replace(id: string, rev: number, input: TestInput, by?: By): Promise<unknown>;
  start(id: string, by?: By, opts?: StartOptions): Promise<void>;
  shares(id: string, shares: Stage['shares'], by?: By): Promise<unknown>;
  stop(id: string): Promise<void>;
  read(id: string): Promise<TestRow>;
  /** All that a move may write about a test; the rows of one table in the order they were made. */
  written(id: string): Promise<unknown>;
  /** One statement as the owner of the tables; `$1` is the tenant, null on the platform. */
  sql(text: string, params?: unknown[]): Promise<Row[]>;
  /**
   * Does `work` in a transaction of its own as the owner of the tables, begins `call`, waits until it
   * waits for that transaction, does `then` and commits. Answers how `call` ended.
   */
  whileHeld<T>(
    work: (tx: SqlRunner) => Promise<unknown>,
    call: () => Promise<T>,
    then?: () => Promise<unknown>,
  ): Promise<PromiseSettledResult<T>>;
  close(): Promise<void>;
}

/** See `Side.whileHeld`. */
async function held<T>(
  target: Parameters<typeof withConn>[1],
  tenantId: string | null,
  work: (tx: SqlRunner) => Promise<unknown>,
  call: () => Promise<T>,
  then: () => Promise<unknown>,
): Promise<PromiseSettledResult<T>> {
  return withConn('migrator', target, async (c) => {
    await c.query('begin');
    if (tenantId) await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const [own] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
    await work(c);
    const ended = Promise.allSettled([call()]);
    await waitsFor(target, own?.pid as number);
    await then();
    await c.query('commit');
    const [result] = await ended;
    return result;
  });
}

/** Waits until a transaction waits for the one of the process `pid`. */
export const waitsFor = (target: Parameters<typeof withConn>[1], pid: number) =>
  withConn('migrator', target, (c) =>
    pollUntil(async () => {
      const [row] = await c.query<{ n: number }>(
        `select count(*)::int as n from pg_stat_activity
          where $1::int = any(pg_blocking_pids(pid))`,
        [pid],
      );
      return (row?.n ?? 0) > 0;
    }),
  );

export function platformSide(): Side {
  const made: string[] = [];
  const move = <T>(fn: (tx: SqlRunner) => Promise<T>) => db.transaction(fn);
  return {
    name: 'platform',
    async create(input, by = STAFF) {
      const { testId } = await move((tx) => createPlatformTest(tx, input, by));
      made.push(testId);
      return testId;
    },
    replace: (id, rev, input, by = STAFF) =>
      move((tx) => replacePlatformDraft(tx, id, rev, input, by)),
    start: (id, by = STAFF, { rev = 1, codes = [], now } = {}) =>
      move((tx) => startPlatformTest(tx, id, by, { codes, rev }, now)),
    shares: (id, shares, by = STAFF) => move((tx) => setPlatformShares(tx, id, shares, by)),
    stop: (id) => move((tx) => stopPlatformTest(tx, id, STOPPED, STAFF)),
    read: async (id) => (await readPlatformTest(db, id)) as TestRow,
    written: async (id) => [
      await db.query('select * from platform.experiments where id = $1::uuid', [id]),
      await db.query(
        'select * from platform.experiment_events where test_id = $1::uuid order by id',
        [id],
      ),
      await db.query('select * from platform.staff_audit where target = $1 order by id', [
        `experiment:${id}`,
      ]),
    ],
    sql: (text, params = []) =>
      withConn('migrator', 'platform', (c) => c.query(text, [null, ...params])),
    whileHeld: (work, call, then = async () => {}) => held('platform', null, work, call, then),
    close: () => deleteTests(made),
  };
}

export function tenantSide(tenant: TestTenant): Side {
  const { tenantId } = tenant;
  const own = getTenantDb(tenantId);
  const actsAs = (by: By) => {
    const staffId = by.origin === 'staff' ? by.staffId : null;
    const actor: Actor = { userId: null, staffId, requestId: 'gate-sides' };
    return [actor, by.origin === 'staff' ? {} : { by: by.origin }] as const;
  };
  return {
    name: 'tenant',
    async create(input, by = STAFF) {
      const [actor, opts] = actsAs(by);
      return (await createTenantTest(own, actor, input, opts)).testId;
    },
    replace(id, rev, input, by = STAFF) {
      const [actor, opts] = actsAs(by);
      return replaceTenantDraft(own, actor, id, rev, input, opts);
    },
    start(id, by = STAFF, { rev = 1, now } = {}) {
      const [actor, opts] = actsAs(by);
      return startTenantTest(own, actor, id, { ...opts, rev, ...(now ? { now } : {}) });
    },
    shares(id, shares, by = STAFF) {
      const [actor, opts] = actsAs(by);
      return setTenantShares(own, actor, id, shares, opts);
    },
    stop: (id) => stopTenantTest(own, actsAs(STAFF)[0], id, STOPPED),
    read: async (id) => (await readTenantTest(own, id)) as TestRow,
    // The audit log is for the staff role alone.
    written: (id) =>
      getTenantDb(tenantId, 'admin').read(async (tx) => [
        await tx.query(
          'select * from tenant.experiments where tenant_id = $1::uuid and id = $2::uuid',
          [tenantId, id],
        ),
        await tx.query(
          'select * from tenant.experiment_events where tenant_id = $1::uuid and test_id = $2::uuid order by id',
          [tenantId, id],
        ),
        await tx.query(
          `select * from ${AUDIT_LOG_SOURCE} a where tenant_id = $1::uuid and object_id = $2 order by id`,
          [tenantId, id],
        ),
      ]),
    sql: (text, params = []) => asTenantOwner(tenant, text, [tenantId, ...params]),
    whileHeld: (work, call, then = async () => {}) =>
      held(tenant.target, tenantId, work, call, then),
    async close() {
      await deleteIndexRows([tenantId]);
      await purgeTenant(tenantId);
    },
  };
}

// ---- kinds ----

/** A value of staff: no version costs less. */
export const FLOOR: LimitSpec = {
  code: 'price_floor',
  kind: 'never',
  act: 'use',
  fact: 'price',
  op: 'at_least',
  value: { staff: true, type: 'number', min: 0, max: 100_000 },
};
/** A value of staff for each currency. */
export const EACH: LimitSpec = {
  code: 'each_floor',
  kind: 'never',
  act: 'use',
  fact: 'price',
  op: 'at_least',
  value: { staff: true, type: 'number', min: 0, max: 100_000, per: 'currency' },
};
/** Fixed in code. */
export const REVIEWED: LimitSpec = {
  code: 'reviewed',
  kind: 'never',
  act: 'use',
  fact: 'reviewed',
  op: 'is',
  value: { fixed: true },
};

export type InUse = { ref: string; content: Json };
export const thing = (ref: string, content: Json = { words: ref }): InUse => ({ ref, content });

export interface GateKind {
  key: string;
  /** What is in use, by subject; `old` for a subject that is not here, nothing for null. */
  inUse: Map<string, InUse | null>;
  /** By ref, beside price 900, EUR and reviewed. */
  facts: Map<string, Facts | 'throws'>;
  currencies: string[];
}

const kinds: string[] = [];

/** Registers a kind of texts with the limits FLOOR and REVIEWED and nothing saved. */
export function gateKind(name: Side['name'], over: Partial<TestKind> = {}): GateKind {
  const key = `gate.${newId().replaceAll('-', '')}`;
  const kind: GateKind = { key, inUse: new Map(), facts: new Map(), currencies: ['EUR'] };
  const factsOf = (ref: string): Facts => {
    const facts = kind.facts.get(ref);
    if (facts === 'throws') throw new Error(`nobody knows ${ref}`);
    return { price: 900, currency: 'EUR', reviewed: true, ...facts };
  };
  const look: TestKind['subjects'] = async (read) => {
    if (read.scope === 'platform') await read.platform.experiment_off(key, null);
    else await read.db.read((tx) => tx.query('select 1'));
    return [];
  };
  defineTestKind({
    key,
    family: 'text',
    scope: name,
    delivery: 'drawn',
    watchedBy: 'engine',
    confirmsMissing: false,
    acts: ['use'],
    limits: [FLOOR, REVIEWED],
    goals: () => [goal('booked_14d')],
    minDays: 14,
    maxDays: 60,
    current: async (read, subject) => {
      await look(read);
      const now = kind.inUse.get(subject);
      return now === undefined ? thing('old') : now;
    },
    facts: async (read, { ref }) => {
      await look(read);
      return factsOf(ref);
    },
    amounts: async (read, { ref }) => {
      await look(read);
      const { price, high = price, currency } = factsOf(ref);
      return { lowMinor: Number(price), highMinor: Number(high), currency: String(currency) };
    },
    currencies: async () => [...kind.currencies],
    ...over,
  });
  kinds.push(key);
  return kind;
}

/** Staff save these values; `null` removes one. */
export async function saveList(
  kind: string,
  values: Parameters<typeof saveLimits>[1]['values'],
): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx.query<{ rev: number }>(
      'select rev from platform.experiment_kinds where kind = $1',
      [kind],
    );
    const input = { kind, values, expectedRev: row?.rev ?? 0, reason: 'agreed with finance' };
    await saveLimits(tx, input, STAFF);
  });
}

/** Takes the kinds of this file away again, with their lists and switches. */
export async function removeKinds(): Promise<void> {
  for (const kind of kinds) removeTestKindForTests(kind);
  await withConn('migrator', 'platform', async (c) => {
    for (const table of ['experiment_limit_history', 'experiment_kinds']) {
      await c.query(`delete from platform.${table} where kind = any($1::text[])`, [kinds]);
    }
    await c.query('delete from platform.experiment_switches where scope = any($1::text[])', [
      kinds.map((kind) => `kind:${kind}`),
    ]);
  });
}
