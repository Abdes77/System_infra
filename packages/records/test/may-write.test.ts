// `mayWrite` (TINB3S08, `src/store/rights.ts`): whether the store would let its caller update or
// delete a stored record now, without writing it. It must decide as `update` and `remove` decide
// before they write (docs/contracts/permissions.md §4.2 to §4.4): the read rule first (a record
// the caller may not read does not exist for them), then the action's `allow` and `when` on the
// stored row, a condition over a hidden field included; and it must write nothing.
import { ForbiddenError, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  type AccessRule,
  createRecordStore,
  type ExprNode,
  mayWrite,
  NotFoundError,
  type RecordTypeDef,
  type TypePolicy,
} from '../src/index.ts';
import { systemPolicy } from '../src/system.ts';
import { insertRawRecord, sampleSchema } from '../src/testing.ts';

const STORAGES = ['json', 'table'] as const;
const USER = newId();
const OTHER = newId();
const ALLOW: AccessRule = { allow: true };
const when = (root: ExprNode): AccessRule => ({ allow: true, when: { v: 1, root } });
const OWN = when({ op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } });

describe.each(STORAGES)('mayWrite on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  let type: RecordTypeDef;

  const f = (key: string): string => {
    const field = type.fields.find((x) => x.key === key);
    if (!field) throw new Error(`no field ${key}`);
    return field.id;
  };
  const rule = (over: Partial<TypePolicy> = {}): TypePolicy => ({
    read: ALLOW,
    create: ALLOW,
    update: ALLOW,
    delete: ALLOW,
    hidden: [],
    readonly: [],
    ...over,
  });
  const typed = (over: Partial<TypePolicy> = {}): AccessPolicy => ({
    types: { [type.id]: rule(over) },
  });
  const deps = (policy: AccessPolicy) => ({
    db,
    schema: sampleSchema(),
    policy,
    actor: { userId: USER, staffId: null, requestId: 'test.may-write' },
  });
  const byId = (values: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(values).map(([k, v]) => [f(k), v])) as never;
  const insert = (values: Record<string, unknown>, ownerId = USER) =>
    insertRawRecord(db, type.id, byId(values), { ownerId });
  const stored = (id: string) => createRecordStore(deps(systemPolicy())).get(type.id, id);
  /** What `update` itself decides: true when it writes, false on `ForbiddenError`/`NotFoundError`. */
  const updates = async (policy: AccessPolicy, id: string): Promise<boolean> => {
    const row = await stored(id);
    try {
      await createRecordStore(deps(policy)).update(type.id, id, {
        expectedVersion: row?.version ?? 1,
        values: byId({ text: 'Written' }),
      });
      return true;
    } catch (error) {
      if (error instanceof ForbiddenError || error instanceof NotFoundError) return false;
      throw error;
    }
  };

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    const found = sampleSchema().types.find((t) => t.storage === storage);
    if (!found) throw new Error(`no ${storage} sample type`);
    type = found;
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('answers as update decides, for each rule, and writes nothing', async () => {
    const secret = f('long_text');
    const open = when({ op: 'startsWith', left: { field: secret }, right: { value: 'OPEN' } });
    const readOwn = rule({ read: OWN });
    const policies: [string, AccessPolicy][] = [
      ['everything', typed()],
      ['no read', typed({ read: { allow: false } })],
      ['read only own', { types: { [type.id]: readOwn } }],
      ['no update', typed({ update: { allow: false } })],
      ['update own', typed({ update: OWN })],
      ['update on a hidden field', typed({ update: open, hidden: [secret] })],
      ['no rule for the type', { types: {} }],
      ['policy.all', { types: {}, all: rule({ update: OWN }) }],
    ];
    const expected: Record<string, [boolean, boolean]> = {
      // [mine with OPEN, theirs with SHUT]
      everything: [true, true],
      'no read': [false, false],
      'read only own': [true, false],
      'no update': [false, false],
      'update own': [true, false],
      'update on a hidden field': [true, false],
      'no rule for the type': [false, false],
      'policy.all': [true, false],
    };
    for (const [name, policy] of policies) {
      const mine = await insert({ text: 'Mine', long_text: 'OPEN one' });
      const theirs = await insert({ text: 'Theirs', long_text: 'SHUT' }, OTHER);
      const answers = [
        await mayWrite(deps(policy), type.id, mine.id, 'update'),
        await mayWrite(deps(policy), type.id, theirs.id, 'update'),
      ];
      expect(answers, name).toEqual(expected[name]);
      // Nothing was written by the answer.
      expect(await stored(mine.id), name).toEqual(mine);
      expect(await stored(theirs.id), name).toEqual(theirs);
      // The store's own update decides the same.
      expect([await updates(policy, mine.id), await updates(policy, theirs.id)], name).toEqual(
        answers,
      );
    }
  });

  it('decides delete by the delete rule, not the update rule', async () => {
    const row = await insert({ text: 'Row' });
    const policy = typed({ update: { allow: false }, delete: ALLOW });
    expect(await mayWrite(deps(policy), type.id, row.id, 'delete')).toBe(true);
    expect(await mayWrite(deps(policy), type.id, row.id, 'update')).toBe(false);
    const noDelete = typed({ delete: { allow: false } });
    expect(await mayWrite(deps(noDelete), type.id, row.id, 'delete')).toBe(false);
    expect(await mayWrite(deps(noDelete), type.id, row.id, 'update')).toBe(true);
  });

  it('is false for a removed record, an unknown id, an id that is no uuid and an unknown type', async () => {
    const row = await insert({ text: 'Gone' });
    await createRecordStore(deps(typed())).remove(type.id, row.id, {
      expectedVersion: row.version,
    });
    expect(await mayWrite(deps(typed()), type.id, row.id, 'update')).toBe(false);
    expect(await mayWrite(deps(typed()), type.id, newId(), 'update')).toBe(false);
    expect(await mayWrite(deps(typed()), type.id, 'not-a-uuid', 'update')).toBe(false);
    expect(await mayWrite(deps(typed()), newId(), newId(), 'update')).toBe(false);
  });

  it("does not see another tenant's record", async () => {
    const elsewhere = await createTestTenant();
    try {
      const theirs = await insertRawRecord(
        getTenantDb(elsewhere.tenantId),
        type.id,
        byId({ text: 'Theirs' }),
        { ownerId: USER },
      );
      expect(await mayWrite(deps(typed()), type.id, theirs.id, 'update')).toBe(false);
    } finally {
      await purgeTenant(elsewhere.tenantId);
    }
  });
});
