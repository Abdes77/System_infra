// `checkWrite` (T13BS02A, `src/store/rights.ts`): what a create or an update would be refused for,
// without writing it. It must refuse as the real `create` and `update` refuse before they write
// (docs/contracts/permissions.md §4.2 to §4.4, records.md §6.8, §6.9), refuse a value the store
// would silently drop, keep a hidden field like one that does not exist, and write nothing: every
// call here goes through `dry`, which counts the tenant's records and audit rows around it.
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  type AccessRule,
  checkWrite,
  createRecordStore,
  type DryWrite,
  type ExprNode,
  type FieldDef,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
  type ValuesPatch,
} from '../src/index.ts';
import { systemPolicy } from '../src/system.ts';
import { insertRawRecord, recordTablesOf, sampleSchema } from '../src/testing.ts';
import { asOwner, unitIn } from './org-unit-field/fixture.ts';

const STORAGES = ['json', 'table'] as const;
const USER = newId();
const OTHER = newId();
const ALLOW: AccessRule = { allow: true };
const DENY: AccessRule = { allow: false };
const when = (root: ExprNode): AccessRule => ({ allow: true, when: { v: 1, root } });
const OWN = when({ op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } });

/**
 * The sample types with a required field, a required and an optional one with a default, a
 * required number the store gives, a formula and an org unit.
 */
const schema: SchemaView = {
  types: sampleSchema().types.map((t): RecordTypeDef => {
    const added: FieldDef[] = [
      { id: newId(), key: 'needed', type: 'text', required: true },
      {
        id: newId(),
        key: 'state',
        type: 'text',
        required: true,
        defaultValue: { formula: '"new"' },
      },
      { id: newId(), key: 'note', type: 'text', defaultValue: { formula: '"hello"' } },
      { id: newId(), key: 'serial', type: 'text', required: true, autoNumber: { prefix: 'N-' } },
      { id: newId(), key: 'plus', type: 'number', computed: { formula: 'number + 1' } },
      { id: newId(), key: 'unit', type: 'orgUnit' },
    ];
    return { ...t, fields: [...t.fields, ...added] };
  }),
};

let tenant: TestTenant;
let db: TenantDb;
beforeAll(async () => {
  tenant = await createTestTenant();
  db = getTenantDb(tenant.tenantId);
});
afterAll(async () => {
  await purgeTenant(tenant.tenantId);
});

const deps = (policy: AccessPolicy) => ({
  db,
  schema,
  policy,
  actor: { userId: USER, staffId: null, requestId: 'test.check-write' },
});

/** Every record, audit row and event of the tenant. */
async function counts() {
  const { records } = await recordTablesOf(db);
  const [row] = await asOwner<Record<string, number>>(
    tenant,
    `select (select count(*)::int from ${records}) as json_rows,
            (select count(*)::int from tenant.rt_sample) as table_rows,
            (select count(*)::int from tenant.audit_log) as audits,
            (select count(*)::int from tenant.outbox) as events,
            (select count(*)::int from tenant.record_counters) as counters`,
  );
  return row;
}

/** `checkWrite`, proven to write nothing, whether it passes or refuses. */
async function dry(policy: AccessPolicy, write: DryWrite) {
  const before = await counts();
  try {
    return await checkWrite(deps(policy), write);
  } finally {
    expect(await counts()).toEqual(before);
  }
}

const errorOf = (p: Promise<unknown>): Promise<unknown> =>
  p.then(
    () => null,
    (e: unknown) => e,
  );
/** `ok`, or the name of the error class. */
const outcome = async (p: Promise<unknown>): Promise<string> => {
  const e = await errorOf(p);
  return e === null ? 'ok' : (e as Error).name;
};
const issuesOf = async (p: Promise<unknown>) => {
  const e = await errorOf(p);
  if (!(e instanceof ValidationError)) throw new Error(`expected a ValidationError, got ${e}`);
  return e.issues;
};

describe.each(STORAGES)('checkWrite on %s storage', (storage) => {
  const type = schema.types.find((t) => t.storage === storage) as RecordTypeDef;
  const f = (key: string): string => {
    const field = type.fields.find((x) => x.key === key);
    if (!field) throw new Error(`no field ${key}`);
    return field.id;
  };
  const typed = (over: Partial<TypePolicy> = {}): AccessPolicy => ({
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
  const byId = (values: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(values).map(([k, v]) => [f(k), v])) as ValuesPatch;
  const insert = (values: Record<string, unknown>, ownerId = USER) =>
    insertRawRecord(db, type.id, byId(values) as never, { ownerId, schema });
  const creates = (values: ValuesPatch): DryWrite => ({
    action: 'create',
    typeId: type.id,
    values,
  });
  const updates = (id: string, values: ValuesPatch): DryWrite => ({
    action: 'update',
    typeId: type.id,
    id,
    values,
  });

  it('agrees with the store', async () => {
    const open = when({
      op: 'startsWith',
      left: { field: f('long_text') },
      right: { value: 'OPEN' },
    });
    const no = 'ForbiddenError';
    const none = 'NotFoundError';
    // [create, update of mine with OPEN, update of theirs with SHUT]
    const cases: [string, AccessPolicy, [string, string, string]][] = [
      ['everything', typed(), ['ok', 'ok', 'ok']],
      ['no read', typed({ read: DENY }), ['ok', none, none]],
      ['read only own', typed({ read: OWN }), ['ok', 'ok', none]],
      ['no read, no update', typed({ read: DENY, update: DENY }), ['ok', none, none]],
      ['no update', typed({ update: DENY }), ['ok', no, no]],
      ['update own', typed({ update: OWN }), ['ok', 'ok', no]],
      ['no create', typed({ create: DENY }), [no, 'ok', 'ok']],
      ['create own', typed({ create: OWN }), ['ok', 'ok', 'ok']],
      ['a hidden field', typed({ hidden: [f('email')] }), ['ok', 'ok', 'ok']],
      [
        'update on a hidden field',
        typed({ update: open, hidden: [f('long_text')] }),
        ['ok', 'ok', no],
      ],
      ['a read-only field', typed({ readonly: [f('number')] }), ['ok', 'ok', 'ok']],
      ['a required field read-only', typed({ readonly: [f('needed')] }), [no, 'ok', 'ok']],
      ['a required field hidden', typed({ hidden: [f('needed')] }), [no, 'ok', 'ok']],
      ['a required default read-only', typed({ readonly: [f('state')] }), [no, 'ok', 'ok']],
      ['the numbered field read-only', typed({ readonly: [f('serial')] }), ['ok', 'ok', 'ok']],
      ['no rule for the type', { types: {} }, [no, none, none]],
      ['policy.all', systemPolicy(), ['ok', 'ok', 'ok']],
    ];
    for (const [name, policy, expected] of cases) {
      const mine = await insert({ text: 'Mine', long_text: 'OPEN one' });
      const theirs = await insert({ text: 'Theirs', long_text: 'SHUT' }, OTHER);
      // A field the policy locks is not part of a sound input: the required one is left out there.
      const rule = policy.types[type.id];
      const locked = [...(rule?.hidden ?? []), ...(rule?.readonly ?? [])].includes(f('needed'));
      const fresh = byId({ text: 'New', ...(locked ? {} : { needed: 'x' }) });
      const patch = byId({ text: 'Written' });
      const said = [
        await outcome(dry(policy, creates(fresh))),
        await outcome(dry(policy, updates(mine.id, patch))),
        await outcome(dry(policy, updates(theirs.id, patch))),
      ];
      expect(said, name).toEqual(expected);
      const store = createRecordStore(deps(policy));
      const done = [
        await outcome(store.create(type.id, { values: fresh })),
        await outcome(store.update(type.id, mine.id, { expectedVersion: 1, values: patch })),
        await outcome(store.update(type.id, theirs.id, { expectedVersion: 1, values: patch })),
      ];
      expect(done, name).toEqual(said);
    }
  });

  it('refuses unsound values with the issues of the store', async () => {
    const gone = await unitIn(tenant, true);
    const row = await insert({ text: 'Row', needed: 'x' });
    const store = createRecordStore(deps(typed()));
    const inputs: [ValuesPatch, string[]][] = [
      [{ ...byId({ needed: 1, number: 'x', choice: 'nope' }), nope: 1 } as never, []],
      [byId({ needed: null, state: null }), ['required', 'required']],
      [byId({ needed: 'x', unit: newId() }), ['unknown_org_unit']],
      [byId({ needed: 'x', unit: gone }), ['archived_org_unit']],
    ];
    const byPath = (issues: { path: string }[]) =>
      [...issues].sort((a, b) => a.path.localeCompare(b.path));
    for (const [values, codes] of inputs) {
      const onCreate = await issuesOf(dry(typed(), creates(values)));
      expect(byPath(onCreate)).toEqual(byPath(await issuesOf(store.create(type.id, { values }))));
      const onUpdate = await issuesOf(dry(typed(), updates(row.id, values)));
      const real = store.update(type.id, row.id, { expectedVersion: 1, values });
      expect(byPath(onUpdate)).toEqual(byPath(await issuesOf(real)));
      if (codes.length > 0) expect(onCreate.map((i) => i.code)).toEqual(codes);
      else expect(onCreate).toHaveLength(4);
    }
  });

  it('keeps an archived org unit that the record already has', async () => {
    const gone = await unitIn(tenant, true);
    const row = await insert({ text: 'Row', unit: gone });
    const answer = await dry(typed(), updates(row.id, byId({ unit: gone })));
    expect(answer.values).toEqual(byId({ unit: gone }));
  });

  it('answers a hidden key exactly like an unknown one', async () => {
    const row = await insert({ text: 'Row', long_text: 'secret', number: 4 });
    // `plus` reads `number`: hiding `number` hides `plus` too, in the answer and in the row.
    const policy = typed({ hidden: [f('long_text'), f('number')], readonly: [f('long_text')] });
    const nobody = newId();
    for (const hidden of [f('long_text'), f('number'), f('plus')]) {
      for (const order of ['first', 'last']) {
        // The issue and its place among the others are the same.
        const values = (key: string) =>
          (order === 'first'
            ? { [key]: 'x', [f('date')]: 'bad', [f('serial')]: 'x' }
            : { [f('date')]: 'bad', [f('serial')]: 'x', [key]: 'x' }) as ValuesPatch;
        const text = async (key: string, write: (v: ValuesPatch) => DryWrite) =>
          JSON.stringify(await issuesOf(dry(policy, write(values(key))))).replaceAll(key, 'KEY');
        const write = (v: ValuesPatch) => updates(row.id, v);
        expect(await text(hidden, write)).toBe(await text(nobody, write));
        expect(await text(hidden, creates)).toBe(await text(nobody, creates));
      }
    }
    expect(await issuesOf(dry(policy, updates(row.id, { [nobody]: 'x' })))).toEqual([
      { path: nobody, code: 'unknown_field' },
    ]);
    const seen = await dry(policy, updates(row.id, byId({ text: 'New' })));
    expect(seen.row).toEqual(await createRecordStore(deps(policy)).get(type.id, row.id));
    expect(seen.row?.values).toEqual(byId({ text: 'Row' }));
  });

  it('refuses a read-only, a computed and a numbered key with every other issue', async () => {
    const row = await insert({ text: 'Row' });
    const policy = typed({ readonly: [f('email')] });
    const values = byId({ email: 'a@example.com', plus: 3, serial: 'N-9', number: 'x' });
    const refused = ['email', 'plus', 'serial'].map((key) => ({
      path: f(key),
      code: 'read_only_field',
    }));
    const wrong = { path: f('number'), code: 'invalid_type' };
    expect(await issuesOf(dry(policy, updates(row.id, values)))).toEqual([...refused, wrong]);
    expect(await issuesOf(dry(policy, creates(values)))).toEqual([
      ...refused,
      wrong,
      { path: f('needed'), code: 'required' },
    ]);
  });

  it('answers the sent keys only, normalised, and they are what the store then writes', async () => {
    const sent = byId({ needed: '  x ', multi_choice: ['blue', 'red'], note: null });
    const made = await dry(typed(), creates(sent));
    expect(Object.keys(made.values).sort()).toEqual(Object.keys(sent).sort());
    expect(made.values[f('multi_choice')]).toEqual(['red', 'blue']);
    // Sent as null: no value and no default, also when the answer is what is written.
    expect(made.values[f('note')]).toBeNull();
    expect(made.row).toBeNull();
    const store = createRecordStore(deps(typed()));
    const direct = await store.create(type.id, { values: sent });
    const row = await store.create(type.id, { values: made.values });
    const numberless = (values: object) => ({ ...values, [f('serial')]: null });
    expect(numberless(row.values)).toEqual(numberless(direct.values));
    expect(row.values[f('state')]).toBe('new');
    expect(row.values[f('note')]).toBeUndefined();

    const patch = byId({ multi_choice: ['green', 'red'], number: null });
    const answer = await dry(typed(), updates(row.id, patch));
    expect(answer).toEqual({
      values: byId({ multi_choice: ['red', 'green'], number: null }),
      row: await store.get(type.id, row.id),
    });
  });

  it('refuses values that are no object and an update without a key', async () => {
    const row = await insert({ text: 'Row' });
    for (const bad of [null, undefined, 'x', 1, [f('text')]] as never[]) {
      const issue = [{ path: 'values', code: 'invalid_type' }];
      expect(await issuesOf(dry(typed(), creates(bad)))).toEqual(issue);
      expect(await issuesOf(dry(typed(), updates(row.id, bad)))).toEqual(issue);
    }
    expect(await issuesOf(dry(typed(), updates(row.id, {})))).toEqual([
      { path: 'values', code: 'required' },
    ]);
    // The permission is asked before the values are looked at.
    expect(await outcome(dry(typed({ create: DENY }), creates(null as never)))).toBe(
      'ForbiddenError',
    );
    expect(await outcome(dry(typed({ update: DENY }), updates(row.id, {})))).toBe('ForbiddenError');
  });

  it('finds no deleted, unreadable or unknown record, none of another type and no unknown type', async () => {
    const patch = byId({ text: 'New' });
    const gone = await insert({ text: 'Gone' });
    await createRecordStore(deps(typed())).remove(type.id, gone.id, { expectedVersion: 1 });
    const theirs = await insert({ text: 'Theirs' }, OTHER);
    const elsewhere = schema.types.find((t) => t.id !== type.id) as RecordTypeDef;
    const foreign = await insertRawRecord(db, elsewhere.id, {}, { ownerId: USER, schema });
    const writes: [AccessPolicy, DryWrite][] = [
      [typed(), updates(gone.id, patch)],
      [typed({ read: OWN }), updates(theirs.id, patch)],
      [typed(), updates(newId(), patch)],
      [typed(), updates('not-a-uuid', patch)],
      [typed(), updates(foreign.id, patch)],
      [typed(), { ...creates(patch), typeId: newId() }],
      [typed(), { ...updates(theirs.id, patch), typeId: newId() }],
    ];
    for (const [policy, write] of writes) {
      expect(await outcome(dry(policy, write))).toBe('NotFoundError');
    }
  });
});
