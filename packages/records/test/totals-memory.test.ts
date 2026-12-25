// T06AS06: the totals memory (docs/design/part-06.md 2.6, 4.1 "packages/records", 5.1;
// permissions.md §5.2). First the memory alone with an injected clock: an entry lives at most
// `ttlMs`, is dropped once the head moved and it is `minMs` old, the oldest goes beyond `max`,
// equal requests in flight share one computation, a failure is not kept, `clear` forgets all.
// Then through real stores on one tenant: a total is shared only between callers whose key is
// equal (tenant, type, version, query, compiled read rule with its parameters, the cap, the hidden
// fields), counted as the read transactions the stores open (one per computation).
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  type AccessRule,
  createRecordStore,
  createTotalsMemory,
  type ExprNode,
  ForbiddenError,
  type RecordStore,
  type RecordTypeDef,
  type TotalsHead,
  type TotalsMemory,
  type TotalsQuery,
  type TotalsResult,
  type TypePolicy,
} from '../src/index.ts';
import { insertRawRecord, sampleSchema } from '../src/testing.ts';

const total = (n: number): TotalsResult => ({
  groups: [{ key: null, values: [n] }],
  truncated: false,
});

describe('the totals memory alone', () => {
  let clock = 1_000_000;
  const now = () => clock;

  it('keeps an entry for at most ttlMs', () => {
    clock = 1_000_000;
    const m = createTotalsMemory({ now });
    m.write('k', 1n, total(1));
    clock += 59_999;
    expect(m.read('k', 1n)).toEqual(total(1));
    clock += 1;
    expect(m.read('k', 1n)).toBeUndefined();
    expect(m.size).toBe(0);

    const short = createTotalsMemory({ now, ttlMs: 10 });
    short.write('k', null, total(2));
    clock += 9;
    expect(short.read('k', null)).toEqual(total(2));
    clock += 1;
    expect(short.read('k', null)).toBeUndefined();
  });

  it('drops an entry once the head moved and it is minMs old, not before', () => {
    clock = 2_000_000;
    const m = createTotalsMemory({ now });
    m.write('k', 1n, total(1));
    clock += 4_999;
    // Moved, but younger than 5 s: still given.
    expect(m.read('k', 2n)).toEqual(total(1));
    clock += 1;
    // The same head: given at any age below the ttl.
    expect(m.read('k', 1n)).toEqual(total(1));
    // Moved and 5 s old: dropped, for every later head too.
    expect(m.read('k', 2n)).toBeUndefined();
    expect(m.read('k', 1n)).toBeUndefined();

    // No head known when written, one known now: moved.
    m.write('n', null, total(3));
    clock += 5_000;
    expect(m.read('n', 7n)).toBeUndefined();
    // A head known when written, none known now (the heads were emptied): moved too.
    m.write('o', 7n, total(4));
    clock += 5_000;
    expect(m.read('o', null)).toBeUndefined();

    const quick = createTotalsMemory({ now, minMs: 100 });
    quick.write('k', 1n, total(5));
    clock += 99;
    expect(quick.read('k', 2n)).toEqual(total(5));
    clock += 1;
    expect(quick.read('k', 2n)).toBeUndefined();
  });

  it('lets the oldest entry go beyond max; a rewrite makes an entry the newest', () => {
    clock = 3_000_000;
    const m = createTotalsMemory({ now, max: 2 });
    m.write('a', 1n, total(1));
    m.write('b', 1n, total(2));
    m.write('c', 1n, total(3));
    expect(m.size).toBe(2);
    expect(m.read('a', 1n)).toBeUndefined();
    expect(m.read('b', 1n)).toEqual(total(2));
    m.write('b', 1n, total(20));
    m.write('d', 1n, total(4));
    expect(m.read('c', 1n)).toBeUndefined();
    expect(m.read('b', 1n)).toEqual(total(20));
    expect(m.read('d', 1n)).toEqual(total(4));
  });

  it('shares one computation between equal requests in flight, then answers from memory', async () => {
    clock = 4_000_000;
    const m = createTotalsMemory({ now });
    let computed = 0;
    let release: (r: TotalsResult) => void = () => {};
    const compute = () => {
      computed += 1;
      return new Promise<TotalsResult>((resolve) => {
        release = resolve;
      });
    };
    const first = m.run('k', 1n, compute);
    const second = m.run('k', 1n, compute);
    // Another key is another computation.
    const other = m.run('x', 1n, async () => {
      computed += 1;
      return total(9);
    });
    await Promise.resolve();
    release(total(5));
    expect(await first).toEqual(total(5));
    expect(await second).toEqual(total(5));
    expect(await other).toEqual(total(9));
    expect(computed).toBe(2);
    expect(await m.run('k', 1n, compute)).toEqual(total(5));
    expect(computed).toBe(2);
    expect(m.read('k', 1n)).toEqual(total(5));
  });

  it('keeps no failed computation, and every waiter gets its error', async () => {
    clock = 5_000_000;
    const m = createTotalsMemory({ now });
    const boom = new Error('boom');
    let computed = 0;
    const failing = async (): Promise<TotalsResult> => {
      computed += 1;
      await Promise.resolve();
      throw boom;
    };
    const waiters = [m.run('k', 1n, failing), m.run('k', 1n, failing)];
    const errors = await Promise.all(
      waiters.map((p) =>
        p.then(
          () => null,
          (e: unknown) => e,
        ),
      ),
    );
    expect(errors).toEqual([boom, boom]);
    expect(computed).toBe(1);
    expect(m.read('k', 1n)).toBeUndefined();
    expect(m.size).toBe(0);

    // A computation that throws at once rejects too, and is not kept either.
    const thrown = await m
      .run('k', 1n, () => {
        throw boom;
      })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(thrown).toBe(boom);
    // The next request computes again.
    expect(await m.run('k', 1n, async () => total(6))).toEqual(total(6));
  });

  it('keeps capped and truncated with the result', () => {
    clock = 6_000_000;
    const m = createTotalsMemory({ now });
    const capped: TotalsResult = {
      groups: [{ key: null, values: [10_000] }],
      truncated: false,
      capped: true,
    };
    const truncated: TotalsResult = { groups: [{ key: 'a', values: [1] }], truncated: true };
    m.write('c', 1n, capped);
    m.write('t', 1n, truncated);
    expect(m.read('c', 1n)).toEqual(capped);
    expect(m.read('t', 1n)).toEqual(truncated);
  });

  it('forgets every entry on clear', () => {
    clock = 7_000_000;
    const m = createTotalsMemory({ now });
    m.write('a', 1n, total(1));
    m.write('b', null, total(2));
    m.clear();
    expect(m.size).toBe(0);
    expect(m.read('a', 1n)).toBeUndefined();
    expect(m.read('b', null)).toBeUndefined();
  });

  it('forgets the entries of a prefix, and keeps nothing of their computations in flight', async () => {
    clock = 8_000_000;
    const m = createTotalsMemory({ now });
    m.write('t1:a', 1n, total(1));
    m.write('t1:b', 1n, total(2));
    m.write('t2:a', 1n, total(3));
    let release: (r: TotalsResult) => void = () => {};
    let computed = 0;
    const slow = () => {
      computed += 1;
      return new Promise<TotalsResult>((resolve) => {
        release = resolve;
      });
    };
    const inFlight = m.run('t1:c', 1n, slow);
    await Promise.resolve();
    m.forget('t1:');
    expect(m.read('t1:a', 1n)).toBeUndefined();
    expect(m.read('t1:b', 1n)).toBeUndefined();
    expect(m.read('t2:a', 1n)).toEqual(total(3));
    // A request after the forget does not join the computation that began before it.
    const after = m.run('t1:c', 1n, async () => {
      computed += 1;
      return total(8);
    });
    release(total(7));
    // The waiter of the old computation gets its result, which is not kept.
    expect(await inFlight).toEqual(total(7));
    expect(await after).toEqual(total(8));
    expect(computed).toBe(2);
    expect(m.read('t1:c', 1n)).toEqual(total(8));
  });
});

describe('the totals memory through record stores', () => {
  const type: RecordTypeDef = (() => {
    const found = sampleSchema().types.find((t) => t.storage === 'json');
    if (!found) throw new Error('no json sample type');
    return found;
  })();
  const f = (key: string): string => {
    const field = type.fields.find((x) => x.key === key);
    if (!field) throw new Error(`no field ${key}`);
    return field.id;
  };
  const USER_A = newId();
  const USER_B = newId();
  const ALLOW: AccessRule = { allow: true };
  const when = (root: ExprNode): AccessRule => ({ allow: true, when: { v: 1, root } });
  const choiceIs = (value: string): AccessRule =>
    when({ op: 'eq', left: { field: f('choice') }, right: { value } });
  const OWN = when({ op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } });
  const policyOf = (over: Partial<TypePolicy> = {}): AccessPolicy => ({
    types: {
      [type.id]: {
        read: ALLOW,
        create: ALLOW,
        update: ALLOW,
        delete: ALLOW,
        hidden: [],
        readonly: [],
        ...over,
      },
    },
  });
  const COUNT: TotalsQuery = { typeId: type.id, measures: [{ fn: 'count' }] };

  let tenant: TestTenant;
  let other: TestTenant;
  let reads = 0;
  let clock = 10_000_000;
  let head: TotalsHead = 1n;

  /** The tenant's db, counting its read transactions: one per computed total. */
  const counted = (db: TenantDb): TenantDb => ({
    ...db,
    tenantId: db.tenantId,
    read: (fn) => {
      reads += 1;
      return db.read(fn);
    },
  });
  const storeOf = (
    t: TestTenant,
    userId: string,
    policy: AccessPolicy,
    memory: TotalsMemory,
    version = 1,
  ): RecordStore =>
    createRecordStore({
      db: counted(getTenantDb(t.tenantId)),
      schema: sampleSchema(),
      policy,
      actor: { userId, staffId: null, requestId: 'test.totals-memory' },
      totals: { memory, head: () => head, version },
    });
  const freshMemory = () => createTotalsMemory({ now: () => clock });
  /** The number of computations `fn` caused. */
  const computations = async (fn: () => Promise<unknown>): Promise<number> => {
    const before = reads;
    await fn();
    return reads - before;
  };
  const countOf = (r: TotalsResult) => r.groups[0]?.values[0];

  beforeAll(async () => {
    tenant = await createTestTenant();
    other = await createTestTenant();
    const db = getTenantDb(tenant.tenantId);
    // A owns 2 `todo` and 1 `done`; B owns 3 `done`.
    for (const [choice, owner] of [
      ['todo', USER_A],
      ['todo', USER_A],
      ['done', USER_A],
      ['done', USER_B],
      ['done', USER_B],
      ['done', USER_B],
    ] as const) {
      await insertRawRecord(db, type.id, { [f('choice')]: choice } as never, { ownerId: owner });
    }
    // The other tenant: the same type id, 1 `todo`.
    await insertRawRecord(
      getTenantDb(other.tenantId),
      type.id,
      { [f('choice')]: 'todo' } as never,
      {
        ownerId: USER_A,
      },
    );
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
    await purgeTenant(other.tenantId);
  });

  it('never gives a total to a user with another read rule', async () => {
    const memory = freshMemory();
    const a = storeOf(tenant, USER_A, policyOf({ read: choiceIs('todo') }), memory);
    const b = storeOf(tenant, USER_B, policyOf({ read: choiceIs('done') }), memory);
    let ra: TotalsResult | undefined;
    let rb: TotalsResult | undefined;
    expect(await computations(async () => (ra = await a.totals(COUNT)))).toBe(1);
    expect(await computations(async () => (rb = await b.totals(COUNT)))).toBe(1);
    expect(ra && countOf(ra)).toBe(2);
    expect(rb && countOf(rb)).toBe(4);
    // Each now answers from its own entry.
    expect(await computations(async () => expect(countOf(await a.totals(COUNT))).toBe(2))).toBe(0);
    expect(await computations(async () => expect(countOf(await b.totals(COUNT))).toBe(4))).toBe(0);
    expect(memory.size).toBe(2);
  });

  it('never gives a total to a user with the same rule but other hidden fields', async () => {
    const memory = freshMemory();
    const a = storeOf(tenant, USER_A, policyOf(), memory);
    const b = storeOf(tenant, USER_B, policyOf({ hidden: [f('money')] }), memory);
    // A hidden field that is no field of the type is ignored (permissions.md §3): an equal key.
    const c = storeOf(tenant, USER_B, policyOf({ hidden: [newId()] }), memory);
    expect(await computations(() => a.totals(COUNT))).toBe(1);
    expect(await computations(() => b.totals(COUNT))).toBe(1);
    expect(await computations(() => c.totals(COUNT))).toBe(0);
    // The hidden fields in another order are the same set.
    const d = storeOf(tenant, USER_A, policyOf({ hidden: [f('number'), f('money')] }), memory);
    const e = storeOf(tenant, USER_B, policyOf({ hidden: [f('money'), f('number')] }), memory);
    expect(await computations(() => d.totals(COUNT))).toBe(1);
    expect(await computations(() => e.totals(COUNT))).toBe(0);
  });

  it('never gives a total of one tenant to another with the same type id and rule', async () => {
    const memory = freshMemory();
    const mine = storeOf(tenant, USER_A, policyOf({ read: choiceIs('todo') }), memory);
    const theirs = storeOf(other, USER_A, policyOf({ read: choiceIs('todo') }), memory);
    let r1: TotalsResult | undefined;
    let r2: TotalsResult | undefined;
    expect(await computations(async () => (r1 = await mine.totals(COUNT)))).toBe(1);
    expect(await computations(async () => (r2 = await theirs.totals(COUNT)))).toBe(1);
    expect(r1 && countOf(r1)).toBe(2);
    expect(r2 && countOf(r2)).toBe(1);
  });

  it('shares one computation between users with an equal rule and equal hidden fields', async () => {
    const memory = freshMemory();
    const policy = policyOf({ read: choiceIs('done'), hidden: [f('money')] });
    const a = storeOf(tenant, USER_A, policy, memory);
    const b = storeOf(
      tenant,
      USER_B,
      policyOf({ read: choiceIs('done'), hidden: [f('money')] }),
      memory,
    );
    const q: TotalsQuery = {
      typeId: type.id,
      groupBy: { field: f('choice') },
      measures: [{ fn: 'count' }],
    };
    let both: TotalsResult[] = [];
    // Together: one computation in flight, both wait for it.
    expect(
      await computations(async () => (both = await Promise.all([a.totals(q), b.totals(q)]))),
    ).toBe(1);
    expect(both[0]).toEqual({ groups: [{ key: 'done', values: [4] }], truncated: false });
    expect(both[1]).toEqual(both[0]);
    // Later: from memory, and each caller gets its own copy.
    let again: TotalsResult | undefined;
    expect(await computations(async () => (again = await b.totals(q)))).toBe(0);
    expect(again).toEqual(both[0]);
    expect(again).not.toBe(both[0]);
  });

  it('gives every user an own entry for a rule that names the user', async () => {
    const memory = freshMemory();
    const a = storeOf(tenant, USER_A, policyOf({ read: OWN }), memory);
    const b = storeOf(tenant, USER_B, policyOf({ read: OWN }), memory);
    let ra: TotalsResult | undefined;
    let rb: TotalsResult | undefined;
    expect(await computations(async () => (ra = await a.totals(COUNT)))).toBe(1);
    expect(await computations(async () => (rb = await b.totals(COUNT)))).toBe(1);
    expect(ra && countOf(ra)).toBe(3);
    expect(rb && countOf(rb)).toBe(3);
    // The same user again: their own entry.
    expect(await computations(() => a.totals(COUNT))).toBe(0);
    // A third user with the same rule: another entry still.
    const c = storeOf(tenant, newId(), policyOf({ read: OWN }), memory);
    expect(await computations(async () => expect(countOf(await c.totals(COUNT))).toBe(0))).toBe(1);
  });

  it('gives every user an own entry for an equal rule and a filter on user.id', async () => {
    const memory = freshMemory();
    const a = storeOf(tenant, USER_A, policyOf(), memory);
    const b = storeOf(tenant, USER_B, policyOf(), memory);
    const q: TotalsQuery = {
      ...COUNT,
      filter: { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } },
    };
    let ra: TotalsResult | undefined;
    let rb: TotalsResult | undefined;
    expect(await computations(async () => (ra = await a.totals(q)))).toBe(1);
    expect(await computations(async () => (rb = await b.totals(q)))).toBe(1);
    expect(ra && countOf(ra)).toBe(3);
    expect(rb && countOf(rb)).toBe(3);
    expect(await computations(() => b.totals(q))).toBe(0);
    // Without the filter both users share.
    expect(await computations(() => a.totals(COUNT))).toBe(1);
    expect(await computations(() => b.totals(COUNT))).toBe(0);
  });

  it('gives a rule that names now an own entry per moment, shared only at an equal moment', async () => {
    const memory = freshMemory();
    const BEFORE_NOW = when({ op: 'lte', left: { field: 'createdAt' }, right: { var: 'now' } });
    const at = (userId: string, iso: string): RecordStore =>
      createRecordStore({
        db: counted(getTenantDb(tenant.tenantId)),
        schema: sampleSchema(),
        policy: policyOf({ read: BEFORE_NOW }),
        actor: { userId, staffId: null, requestId: 'test.totals-memory' },
        now: () => new Date(iso),
        totals: { memory, head: () => head, version: 1 },
      });
    const t1 = '2100-01-01T00:00:00.000Z';
    const t2 = '2100-01-01T00:00:00.001Z';
    expect(await computations(() => at(USER_A, t1).totals(COUNT))).toBe(1);
    // Another user at the same moment: the same rule and parameters, one shared entry.
    expect(await computations(() => at(USER_B, t1).totals(COUNT))).toBe(0);
    // Another moment: another parameter, another entry.
    expect(await computations(() => at(USER_A, t2).totals(COUNT))).toBe(1);
    expect(memory.size).toBe(2);
  });

  it('does not share a capped and an exact count', async () => {
    const memory = freshMemory();
    const a = storeOf(tenant, USER_A, policyOf(), memory);
    const b = storeOf(tenant, USER_B, policyOf(), memory);
    expect(await computations(() => a.totals(COUNT))).toBe(1);
    expect(await computations(() => b.totals({ ...COUNT, exactCount: true }))).toBe(1);
    expect(await computations(() => a.totals({ ...COUNT, exactCount: true }))).toBe(0);
    // With a group the count is never capped: `exactCount` changes nothing then, and they share.
    const grouped: TotalsQuery = { ...COUNT, groupBy: { field: f('choice') } };
    expect(await computations(() => a.totals(grouped))).toBe(1);
    expect(await computations(() => b.totals({ ...grouped, exactCount: true }))).toBe(0);
  });

  it('does not share totals that differ only in the second grouping', async () => {
    const memory = freshMemory();
    const a = storeOf(tenant, USER_A, policyOf(), memory);
    const b = storeOf(tenant, USER_B, policyOf(), memory);
    const by = (period: 'month' | 'year'): TotalsQuery => ({
      ...COUNT,
      filter: { v: 1, root: { op: 'eq', left: { field: f('text') }, right: { value: 'dated' } } },
      groupBy: { field: f('text') },
      thenBy: { field: f('date'), period },
    });
    const { id } = await insertRawRecord(getTenantDb(tenant.tenantId), type.id, {
      [f('text')]: 'dated',
      [f('date')]: '2026-05-20',
    } as never);
    const key2 = (r: TotalsResult) => r.groups.map((g) => g.key2);
    try {
      expect(key2(await a.totals(by('month')))).toEqual(['2026-05-01']);
      expect(key2(await b.totals(by('year')))).toEqual(['2026-01-01']);
      expect(key2(await b.totals(by('month')))).toEqual(['2026-05-01']);
      expect(memory.size).toBe(2);
    } finally {
      // The other cases count every record. A counting handle does not write, so a store without.
      await createRecordStore({
        db: getTenantDb(tenant.tenantId),
        schema: sampleSchema(),
        policy: policyOf(),
        actor: { userId: USER_A, staffId: null, requestId: 'test.totals-memory' },
      }).remove(type.id, id, { expectedVersion: 1 });
    }
  });

  it('does not share between configuration versions', async () => {
    const memory = freshMemory();
    const v1 = storeOf(tenant, USER_A, policyOf(), memory, 1);
    const v2 = storeOf(tenant, USER_A, policyOf(), memory, 2);
    expect(await computations(() => v1.totals(COUNT))).toBe(1);
    expect(await computations(() => v2.totals(COUNT))).toBe(1);
    expect(await computations(() => v1.totals(COUNT))).toBe(0);
  });

  it('computes with fresh: true, and without a memory, every time', async () => {
    const memory = freshMemory();
    const a = storeOf(tenant, USER_A, policyOf(), memory);
    expect(await computations(() => a.totals(COUNT))).toBe(1);
    expect(await computations(() => a.totals(COUNT, { fresh: true }))).toBe(1);
    expect(await computations(() => a.totals(COUNT, { fresh: false }))).toBe(0);
    const plain = createRecordStore({
      db: counted(getTenantDb(tenant.tenantId)),
      schema: sampleSchema(),
      policy: policyOf(),
      actor: { userId: USER_A, staffId: null, requestId: 'test.totals-memory' },
    });
    expect(await computations(() => plain.totals(COUNT))).toBe(1);
    expect(await computations(() => plain.totals(COUNT))).toBe(1);
  });

  it("forgets the tenant's totals after a write through a store with the memory", async () => {
    const memory = freshMemory();
    const a = storeOf(tenant, USER_A, policyOf(), memory);
    // The writer's db is the tenant's own (a write needs it); its totals share the memory.
    const b = createRecordStore({
      db: getTenantDb(tenant.tenantId),
      schema: sampleSchema(),
      policy: policyOf(),
      actor: { userId: USER_B, staffId: null, requestId: 'test.totals-memory' },
      totals: { memory, head: () => head, version: 1 },
    });
    const elsewhere = storeOf(other, USER_A, policyOf(), memory);
    const before = countOf(await a.totals(COUNT)) as number;
    expect(await computations(() => elsewhere.totals(COUNT))).toBe(1);
    // B writes: A's next total computes and shows the new record, at once.
    const made = await b.create(type.id, { values: { [f('choice')]: 'doing' } as never });
    expect(
      await computations(async () => expect(countOf(await a.totals(COUNT))).toBe(before + 1)),
    ).toBe(1);
    // The other tenant's total is kept.
    expect(await computations(() => elsewhere.totals(COUNT))).toBe(0);
    await b.remove(type.id, made.id, { expectedVersion: made.version });
    expect(
      await computations(async () => expect(countOf(await a.totals(COUNT))).toBe(before)),
    ).toBe(1);
    // A refused write forgets nothing.
    const refused = await b.create(type.id, { values: { [newId()]: 1 } as never }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(refused).toBeInstanceOf(ValidationError);
    expect(await computations(() => a.totals(COUNT))).toBe(0);
  });

  it('computes again after a moved head and 5 s, and after 60 s', async () => {
    const memory = freshMemory();
    const a = storeOf(tenant, USER_A, policyOf(), memory);
    head = 1n;
    expect(await computations(() => a.totals(COUNT))).toBe(1);
    head = 2n;
    expect(await computations(() => a.totals(COUNT))).toBe(0);
    clock += 5_000;
    expect(await computations(() => a.totals(COUNT))).toBe(1);
    clock += 59_999;
    expect(await computations(() => a.totals(COUNT))).toBe(0);
    clock += 1;
    expect(await computations(() => a.totals(COUNT))).toBe(1);
  });

  it('throws a refusal exactly as without a memory and keeps nothing', async () => {
    const memory = freshMemory();
    const a = storeOf(tenant, USER_A, policyOf({ hidden: [f('money')] }), memory);
    const hiddenSum = {
      typeId: type.id,
      measures: [{ fn: 'sum', field: f('money') }],
    } as TotalsQuery;
    const refused = await a.totals(hiddenSum).then(
      () => null,
      (e: unknown) => e,
    );
    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as ValidationError).issues).toEqual([
      expect.objectContaining({ path: 'measures', code: 'unknown_field' }),
    ]);
    // A read rule that does not compile: the type is not readable (permissions.md §3.1).
    const broken = storeOf(
      tenant,
      USER_A,
      policyOf({ read: when({ op: 'eq', left: { field: newId() }, right: { value: 'x' } }) }),
      memory,
    );
    const forbidden = await broken.totals(COUNT).then(
      () => null,
      (e: unknown) => e,
    );
    expect(forbidden).toBeInstanceOf(ForbiddenError);
    expect(memory.size).toBe(0);
  });
});
