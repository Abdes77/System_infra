// `allowsInChange` (step T16CS01a): whether a policy allows an action on given rows, asked inside
// the caller's own change. It sees the rows as that transaction does, in one statement for all
// ids; `create`, `update` and `delete` hold by their own rule, `read` and named actions need the
// read rule too; and it never answers wider than the store does for the same policy and row. The
// suite runs on both storage settings (the contact of one, the account of the other).
import {
  commitChange,
  getTenantDb,
  type TenantDb,
  type TenantWriteTx,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAccessPolicy } from '../../../permissions/src/index.ts';
import {
  type AccessPolicy,
  type AccessRule,
  NotFoundError,
  type SchemaView,
  type TypePolicy,
} from '../../src/index.ts';
import { allowsInChange, systemPolicy } from '../../src/system.ts';
import { insertRawRecord, testRecordTable } from '../../src/testing.ts';
import {
  ADDED as UNIT_FIELDS,
  unitIn,
  unitSchema,
  typeIn as unitTypeIn,
} from '../org-unit-field/fixture.ts';
import {
  byId,
  eq,
  errorOf,
  FALSE,
  f,
  NONE,
  other,
  rule,
  STORAGES,
  storeOf,
  typeIn,
  USER,
  viaSchema,
} from '../via/support.ts';

const ALLOW: AccessRule = { allow: true };
const ACTIONS = ['read', 'create', 'update', 'delete', 'export', 'approve', 'Not a key'];

/** One change of `db` around `fn`. */
const inChange = <T>(db: TenantDb, fn: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  commitChange(db, {
    actor: { userId: USER, staffId: null, requestId: 'test.allows-in-change' },
    action: 'test.allows',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: fn,
    audit: () => ({}),
    events: () => [{ topic: 'test.allows', payload: {} }],
  });

describe.each(STORAGES)('allowsInChange, %s storage', (storage) => {
  const schema = viaSchema();
  const contact = typeIn(schema, storage);
  const account = typeIn(schema, other(storage));
  const tenants: TestTenant[] = [];
  let db: TenantDb;
  let foreign: string;
  /** Record ids by their `text`. */
  const ids: Record<string, string> = {};
  const id = (text: string) => ids[text] as string;
  const CONTACTS = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C9'];

  const num = (op: 'lte' | 'gte', n: number): AccessRule => ({
    allow: true,
    when: {
      v: 1,
      root: { op, left: { field: f(contact, 'number') }, right: { value: n } },
    } as AccessRule['when'],
  });
  const linked: AccessRule = {
    allow: true,
    when: FALSE,
    via: [{ field: f(contact, 'account') }, { field: f(contact, 'accounts') }],
  } as AccessRule;
  const policy = (over: Partial<TypePolicy>): AccessPolicy => ({
    types: {
      [contact.id]: rule(over),
      // The accounts with `boolean` true are readable.
      [account.id]: rule({ read: { allow: true, when: eq(f(account, 'boolean'), true) } }),
    },
  });
  const actor = { userId: USER, staffId: null, requestId: 'test.allows-in-change' };
  const ask = (
    tx: TenantWriteTx,
    p: AccessPolicy,
    action: string,
    recordIds: string[],
    typeId = contact.id,
    of: SchemaView = schema,
  ) => allowsInChange({ tx, schema: of, actor }, p, typeId, action, recordIds);
  const asked = (p: AccessPolicy, action: string, recordIds: string[]) =>
    inChange(db, (tx) => ask(tx, p, action, recordIds));
  /** The contacts on which the action holds, each asked alone. */
  const heldOn = (p: AccessPolicy, action: string) =>
    inChange(db, async (tx) => {
      const out: string[] = [];
      for (const c of CONTACTS) if (await ask(tx, p, action, [id(c)])) out.push(c);
      return out;
    });
  /** Inserts rows of the contact type without the store, inside the running change. */
  const insertRows = (tx: TenantWriteTx, rows: { id: string; number: number }[]) => {
    const values = JSON.stringify(rows);
    return storage === 'table'
      ? tx.query(
          `insert into tenant.rt_sample (tenant_id, id, type_id, c_numeric)
           select $1::uuid, x.id, $2::uuid, x.number
             from jsonb_to_recordset($3::jsonb) as x(id uuid, number numeric)`,
          [tx.tenantId, contact.id, values],
        )
      : tx.query(
          `insert into ${testRecordTable()} (tenant_id, id, type_id, data)
           select $1::uuid, x.id, $2::uuid, jsonb_build_object($4::text, x.number)
             from jsonb_to_recordset($3::jsonb) as x(id uuid, number numeric)`,
          [tx.tenantId, contact.id, values, f(contact, 'number')],
        );
  };

  beforeAll(async () => {
    tenants.push(await createTestTenant(), await createTestTenant());
    const [a, b] = tenants.map((t) => getTenantDb(t.tenantId)) as [TenantDb, TenantDb];
    db = a;
    const sys = storeOf(db, schema, systemPolicy());
    for (const [text, open] of [
      ['A1', true],
      ['A2', false],
    ] as const) {
      const values = byId(account, { text, boolean: open });
      ids[text] = (await sys.create(account.id, { values })).id;
    }
    const links: Record<string, Record<string, unknown>> = {
      C1: { account: id('A1') },
      C2: { account: id('A2') },
      C3: { account: id('A1') },
      C4: { accounts: [id('A2'), id('A1')] },
      C6: { account: id('A1') },
    };
    for (const [n, text] of CONTACTS.slice(0, 6).entries()) {
      const values = byId(contact, { text, number: n + 1, ...links[text] });
      ids[text] = (await sys.create(contact.id, { values })).id;
    }
    // C9 would hold by its values, but it is deleted.
    const values = byId(contact, { text: 'C9', number: 1 });
    const deletedAt = new Date().toISOString();
    ids.C9 = (await insertRawRecord(db, contact.id, values, { schema, deletedAt })).id;
    foreign = (await storeOf(b, schema, systemPolicy()).create(contact.id, { values })).id;
  }, 60_000);
  afterAll(async () => {
    for (const t of tenants) await purgeTenant(t.tenantId);
  });

  it('a role with create but no read: create holds on the row, read and a named action do not', async () => {
    const p = policy({ create: num('lte', 2), actions: { approve: ALLOW } });
    expect(await heldOn(p, 'create')).toEqual(['C1', 'C2']);
    expect(await heldOn(p, 'read')).toEqual([]);
    expect(await heldOn(p, 'update')).toEqual([]);
    expect(await heldOn(p, 'approve')).toEqual([]);
    // An absent `export` is `read`.
    expect(await heldOn(p, 'export')).toEqual([]);
  });

  it('a named action wider than read is bounded by read', async () => {
    for (const approve of [ALLOW, num('lte', 5)]) {
      const p = policy({ read: num('lte', 2), actions: { approve } });
      expect(await heldOn(p, 'approve')).toEqual(['C1', 'C2']);
    }
    const p = policy({ read: num('lte', 4), actions: { approve: num('gte', 3) } });
    expect(await heldOn(p, 'approve')).toEqual(['C3', 'C4']);
    expect(await heldOn(p, 'export')).toEqual(['C1', 'C2', 'C3', 'C4']);
    // `create`, `update` and `delete` are asked by their own rule alone.
    expect(await heldOn(policy({ read: num('lte', 2), update: ALLOW }), 'update')).toEqual(
      CONTACTS.slice(0, 6),
    );
  });

  it('a condition and a link rule hold on the same rows as in the store', async () => {
    expect(await heldOn(policy({ update: num('gte', 5) }), 'update')).toEqual(['C5', 'C6']);
    expect(await heldOn(policy({ create: linked }), 'create')).toEqual(['C1', 'C3', 'C4', 'C6']);
    const p = policy({ read: linked, actions: { approve: num('gte', 3) } });
    expect(await heldOn(p, 'read')).toEqual(['C1', 'C3', 'C4', 'C6']);
    expect(await heldOn(p, 'approve')).toEqual(['C3', 'C4', 'C6']);
    // The accounts are not readable: no branch admits anything.
    const unread = { types: { [contact.id]: rule({ create: linked }) } };
    expect(await heldOn(unread, 'create')).toEqual([]);
  });

  it('answers for all ids together: one that fails, is missing, deleted or foreign is false', async () => {
    const p = policy({ create: num('lte', 4) });
    const good = ['C1', 'C2', 'C3', 'C4'].map(id);
    expect(await asked(p, 'create', good)).toBe(true);
    // An id named twice is one record.
    expect(await asked(p, 'create', [...good, ...good])).toBe(true);
    const all = policy({ create: ALLOW, read: ALLOW });
    const bad = [newId(), id('C9'), id('A1'), foreign, 'not-an-id', id('C1').toUpperCase()];
    for (const one of bad) {
      for (const action of ['create', 'read']) {
        expect(await asked(all, action, [one]), one).toBe(false);
        expect(await asked(all, action, [...good, one]), one).toBe(false);
      }
    }
    expect(await asked(p, 'create', [...good, id('C5')])).toBe(false);
    // The foreign row is there, for its own tenant.
    const there = getTenantDb((tenants[1] as TestTenant).tenantId);
    expect(await inChange(there, (tx) => ask(tx, all, 'create', [foreign]))).toBe(true);
  });

  it('an empty list is true, an unknown type NotFoundError', async () => {
    expect(await asked(policy({}), 'create', [])).toBe(true);
    for (const recordIds of [[], [id('C1')]]) {
      const unknown = () =>
        inChange(db, (tx) => ask(tx, systemPolicy(), 'create', recordIds, newId()));
      expect(await errorOf(unknown)).toBeInstanceOf(NotFoundError);
    }
    // A type of the schema the policy does not name allows nothing.
    expect(await asked({ types: {} }, 'read', [id('C1')])).toBe(false);
  });

  it('a rule on the user and on the time takes the actor and the clock it is given', async () => {
    const own = { op: 'eq', left: { field: 'createdBy' }, right: { var: 'user.id' } };
    const past = { op: 'lte', left: { field: 'createdAt' }, right: { var: 'now' } };
    const when = (root: unknown) =>
      policy({ create: { allow: true, when: { v: 1, root } as AccessRule['when'] } });
    const held = (p: AccessPolicy, userId: string | null, now?: () => Date) =>
      inChange(db, (tx) =>
        allowsInChange(
          { tx, schema, actor: { ...actor, userId }, ...(now ? { now } : {}) },
          p,
          contact.id,
          'create',
          [id('C1')],
        ),
      );
    expect(await held(when(own), USER)).toBe(true);
    expect(await held(when(own), newId())).toBe(false);
    expect(await held(when(own), null)).toBe(false);
    expect(await held(when(past), USER, () => new Date(Date.now() + 60_000))).toBe(true);
    expect(await held(when(past), USER, () => new Date(0))).toBe(false);
    // Without a clock, the real time.
    expect(await held(when({ ...past, op: 'gte' }), USER)).toBe(false);
  });

  it('sees the rows of its own transaction, inserted and changed', async () => {
    const p = policy({ create: num('lte', 10) });
    const [fine, refused] = [newId(), newId()];
    const answers = await inChange(db, async (tx) => {
      const before = await ask(tx, p, 'create', [fine]);
      await insertRows(tx, [
        { id: fine, number: 10 },
        { id: refused, number: 11 },
      ]);
      const inserted = [
        await ask(tx, p, 'create', [fine]),
        await ask(tx, p, 'create', [refused]),
        await ask(tx, p, 'create', [fine, refused]),
      ];
      // Nobody else sees the row yet: the answer came from this transaction.
      const outside = await storeOf(db, schema, systemPolicy()).allows(contact.id, 'read', fine);
      const table = storage === 'table' ? 'tenant.rt_sample' : testRecordTable();
      await tx.query(`update ${table} set deleted_at = now() where id = $1::uuid`, [fine]);
      return { before, inserted, outside, deleted: await ask(tx, p, 'create', [fine]) };
    });
    expect(answers).toEqual({
      before: false,
      inserted: [true, false, false],
      outside: false,
      deleted: false,
    });
  });

  it('asks 1,000 ids in one statement', async () => {
    const rows = Array.from({ length: 1_000 }, (_, i) => ({ id: newId(), number: 100 + i }));
    const got = await inChange(db, async (tx) => {
      await insertRows(tx, rows);
      let statements = 0;
      const counting: TenantWriteTx = {
        tenantId: tx.tenantId,
        storage: tx.storage,
        query: ((text: string, params?: unknown[]) => {
          statements += 1;
          return tx.query(text, params as never);
        }) as TenantWriteTx['query'],
      };
      const recordIds = rows.map((r) => r.id);
      const p = (n: number) => policy({ read: ALLOW, actions: { approve: num('lte', n) } });
      const all = await ask(counting, p(1_099), 'approve', recordIds);
      const sentForAll = statements;
      // The last row, 1,099, is refused.
      const oneRefused = await ask(counting, p(1_098), 'approve', recordIds);
      return { all, sentForAll, oneRefused, statements };
    });
    expect(got).toEqual({ all: true, sentForAll: 1, oneRefused: false, statements: 2 });
  });

  it('gives the answer of `store.allows` for every pair both can answer', async () => {
    const rules: Partial<TypePolicy>[] = [
      {},
      { read: ALLOW, create: ALLOW, update: num('gte', 3), delete: linked },
      { read: num('lte', 4), create: num('gte', 2), actions: { export: NONE, approve: ALLOW } },
      { read: linked, update: ALLOW, actions: { export: num('gte', 3), approve: linked } },
      { read: linked, hidden: [f(contact, 'number')], actions: { approve: num('lte', 3) } },
      // A rule that does not compile never allows.
      { read: ALLOW, update: { allow: true, when: eq(newId(), 1) }, actions: { approve: NONE } },
      { create: ALLOW, update: ALLOW, delete: ALLOW, actions: { approve: ALLOW } },
    ];
    const targets = [...CONTACTS.map(id), foreign, newId()];
    const seen = { true: 0, false: 0 };
    for (const p of [...rules.map(policy), systemPolicy()]) {
      const store = storeOf(db, schema, p);
      const here = await inChange(db, async (tx) => {
        const out: Record<string, boolean> = {};
        for (const target of targets) {
          for (const action of ACTIONS) {
            out[`${action} ${target}`] = await ask(tx, p, action, [target]);
          }
        }
        return out;
      });
      for (const target of targets) {
        for (const action of ACTIONS) {
          // The store asks for read with every action; here it is a question of its own.
          const both = here[`${action} ${target}`] === true && here[`read ${target}`] === true;
          const answer = await store.allows(contact.id, action, target);
          expect(both, `${action} ${target}`).toBe(answer);
          seen[`${answer}`] += 1;
          if (!['create', 'update', 'delete'].includes(action)) {
            expect(here[`${action} ${target}`], `${action} ${target}`).toBe(answer);
          }
        }
      }
    }
    expect(seen.true).toBeGreaterThan(50);
    expect(seen.false).toBeGreaterThan(50);
  });

  it('user.orgUnitsBelow: the rows of the units below the user, in a role of that user', async () => {
    const units = unitSchema();
    const type = unitTypeIn(units, storage);
    const unitField = UNIT_FIELDS[storage].unit;
    const tenant = tenants[0] as TestTenant;
    const [own, below, beside] = [await unitIn(tenant), await unitIn(tenant), await unitIn(tenant)];
    const sys = storeOf(db, units, systemPolicy());
    const make = async (unit?: string) =>
      (
        await sys.create(type.id, {
          values: (unit === undefined ? {} : { [unitField]: unit }) as never,
        })
      ).id;
    const rows = [await make(own), await make(below), await make(beside), await make()];
    const inUnits: AccessRule = {
      allow: true,
      when: {
        v: 1,
        root: {
          op: 'in',
          left: { field: unitField },
          right: [{ var: 'user.orgUnitsBelow' }],
        },
      } as AccessRule['when'],
    };
    const role = { id: newId(), grants: {}, rules: { [type.id]: { create: inUnits } } };
    const held = (orgUnitsBelow: string[]) => {
      const p = buildAccessPolicy([role], { id: USER, orgUnitsBelow });
      return inChange(db, async (tx) => {
        const out: boolean[] = [];
        for (const r of rows) out.push(await ask(tx, p, 'create', [r], type.id, units));
        return out;
      });
    };
    expect(await held([own, below])).toEqual([true, true, false, false]);
    expect(await held([beside])).toEqual([false, false, true, false]);
    expect(await held([])).toEqual([false, false, false, false]);
  });
});
