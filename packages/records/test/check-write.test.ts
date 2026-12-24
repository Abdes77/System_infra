// `checkWrite` (T13BS02A, `src/store/rights.ts`): what a create or an update would be refused for,
// without writing it. It must refuse as the real `create` and `update` refuse before they write
// (docs/contracts/permissions.md §4.2 to §4.4, records.md §6.8, §6.9), refuse a value the store
// would silently drop, keep a hidden field like one that does not exist, and write nothing: every
// call here goes through `dry`, which counts the tenant's records and audit rows around it.
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { heldConn } from '../../db/test/held-conn.ts';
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
  owner.close();
  await purgeTenant(tenant.tenantId);
});

/** Where a write goes: the tenant of the file and the schema above, unless a test has its own. */
interface Place {
  tenant: TestTenant;
  schema: SchemaView;
}
const here = (): Place => ({ tenant, schema });

const deps = (policy: AccessPolicy, at: Place = here()) => ({
  db: getTenantDb(at.tenant.tenantId),
  schema: at.schema,
  policy,
  actor: { userId: USER, staffId: null, requestId: 'test.check-write' },
});

/** One connection for all the counts below: a new one per count took most of this file's time. */
const owner = heldConn('admin', 'tenant');

/** Every record, audit row and event of the tenant. */
async function counts(of: TestTenant) {
  const { records } = await recordTablesOf(getTenantDb(of.tenantId));
  return owner.run(async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [of.tenantId]);
    const [row] = await c.query<
      Record<string, number>
    >(`select (select count(*)::int from ${records}) as json_rows,
            (select count(*)::int from tenant.rt_sample) as table_rows,
            (select count(*)::int from tenant.audit_log) as audits,
            (select count(*)::int from tenant.outbox) as events,
            (select count(*)::int from tenant.record_counters) as counters`);
    await c.query('commit');
    return row;
  });
}

/** `checkWrite`, proven to write nothing, whether it passes or refuses. */
async function dry(policy: AccessPolicy, write: DryWrite, at: Place = here()) {
  const before = await counts(at.tenant);
  try {
    return await checkWrite(deps(policy, at), write);
  } finally {
    expect(await counts(at.tenant)).toEqual(before);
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
      [byId({ needed: 'x', date: '0000-01-01' }), ['invalid_format']],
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

  // The field type `legalEntity` (records.md §6.8, §6.9): the store fills an empty required one with
  // the tenant's default entity, also one the caller may not write, and checks each value.
  it('agrees with the store about legal entities', async () => {
    const added = { company: newId(), payer: newId() };
    const schemaWith = (company: Partial<FieldDef>, payer: Partial<FieldDef> = {}) => ({
      types: schema.types.map((t) => {
        if (t.id !== type.id) return t;
        const entity = { type: 'legalEntity' as const };
        const fields: FieldDef[] = [
          { id: added.company, key: 'company', ...entity, ...company },
          { id: added.payer, key: 'payer', ...entity, ...payer },
        ];
        return { ...t, fields: [...t.fields.filter((x) => x.key !== 'needed'), ...fields] };
      }),
    });
    const entityIn = async (of: TestTenant, code: string, isDefault: boolean, gone = false) => {
      const id = newId();
      await asOwner(
        of,
        `insert into tenant.legal_entities
           (tenant_id, id, code, name, base_currency, is_default, archived_at)
         values ($1::uuid, $2::uuid, $3, $3, 'EUR', $4, case when $5 then now() end)`,
        [of.tenantId, id, code, isDefault, gone],
      );
      return id;
    };
    const { company, payer } = added;
    const plain = schemaWith({});
    const required = schemaWith({ required: true });
    const [with_, without] = [await createTestTenant(), await createTestTenant()];
    try {
      const main = await entityIn(with_, 'MAIN', true);
      const second = await entityIn(with_, 'SECOND', false);
      const gone = await entityIn(with_, 'GONE', false, true);
      const foreign = await entityIn(without, 'THEIRS', false);
      // A default that reads a field the caller sends, so each case says what it gives.
      const formula = { defaultValue: { formula: 'user' } };
      const chosen = schemaWith(formula);
      const by = (user: string): ValuesPatch => ({ [f('user')]: user });
      const no = 'ForbiddenError';
      const lockedBy = [typed({ readonly: [company] }), typed({ hidden: [company] })];
      const mine = typed();

      /** A create: what both answer, then the company the record gets (`undefined`: none). */
      const creating: [
        string,
        TestTenant,
        SchemaView,
        AccessPolicy,
        ValuesPatch,
        string | Record<string, string>,
        string?,
      ][] = [
        ['required, absent, a default entity', with_, required, mine, {}, 'ok', main],
        ['required, sent empty', with_, required, mine, { [company]: null }, 'ok', main],
        ['required, sent blank', with_, required, mine, { [company]: ' ' }, 'ok', main],
        ['required, given', with_, required, mine, { [company]: second }, 'ok', second],
        ['in capitals', with_, plain, mine, { [company]: second.toUpperCase() }, 'ok', second],
        ['required, no default entity', without, required, mine, {}, { [company]: 'required' }],
        ['optional, absent', with_, plain, mine, {}, 'ok'],
        ['no id', with_, plain, mine, { [company]: 'x' }, { [company]: 'invalid_format' }],
        ['archived', with_, plain, mine, { [company]: gone }, { [company]: 'archived_entity' }],
        [
          'two that are none, one of another tenant',
          with_,
          plain,
          mine,
          { [company]: newId(), [payer]: foreign },
          { [company]: 'unknown_entity', [payer]: 'unknown_entity' },
        ],
        [
          'a default that is no entity',
          with_,
          chosen,
          mine,
          by(newId()),
          { [company]: 'unknown_entity' },
        ],
        ...lockedBy.flatMap((policy): typeof creating => [
          ['locked, a default entity', with_, required, policy, {}, 'ok', main],
          ['locked, no default entity', without, required, policy, {}, no],
          [
            'locked, required, a default formula',
            with_,
            schemaWith({ required: true, ...formula }),
            policy,
            by(second),
            no,
          ],
          ['locked, optional, a default', with_, chosen, policy, by(second), 'ok', second],
          ['locked, optional, no entity', with_, chosen, policy, by(newId()), 'ok'],
          ['locked, optional, archived', with_, chosen, policy, by(gone), 'ok'],
          [
            'locked, optional, no id',
            with_,
            chosen,
            policy,
            by('no id'),
            { [f('user')]: 'invalid_format' },
          ],
        ]),
        [
          'locked beside another required field',
          with_,
          schemaWith({ required: true }, { required: true, ...formula }),
          typed({ readonly: [company, payer] }),
          by(second),
          no,
        ],
      ];
      /** `ok`, the issues by path, or the name of any other error. */
      const said = async (p: Promise<unknown>) => {
        const e = await errorOf(p);
        if (e === null) return 'ok';
        if (!(e instanceof ValidationError)) return (e as Error).name;
        return Object.fromEntries(e.issues.map((i) => [i.path, i.code]));
      };
      for (const [name, of, view, policy, values, expected, stored] of creating) {
        const at = { tenant: of, schema: view };
        expect(await said(dry(policy, creates(values), at)), name).toEqual(expected);
        const store = createRecordStore(deps(policy, at));
        expect(await said(store.create(type.id, { values })), name).toEqual(expected);
        if (expected !== 'ok') continue;
        // What is checked is what is written, also when the default entity is another one then.
        const checked = await dry(policy, creates(values), at);
        expect(Object.keys(checked.values), name).toEqual(Object.keys(values));
        const row = await store.create(type.id, { values: checked.values });
        const all = createRecordStore(deps(systemPolicy(), at));
        expect((await all.get(type.id, row.id))?.values[company], name).toBe(stored);
        if (Object.hasOwn(values, company)) expect(checked.values[company], name).toBe(stored);
      }

      const updating: [string, ValuesPatch, string | Record<string, string>][] = [
        ['a live one', { [company]: second }, 'ok'],
        ['the archived one it has', { [company]: gone, [payer]: main }, 'ok'],
        ['another field only', { [f('text')]: 'New' }, 'ok'],
        ['archived', { [payer]: gone }, { [payer]: 'archived_entity' }],
        ['none', { [payer]: newId() }, { [payer]: 'unknown_entity' }],
        ['of another tenant', { [payer]: foreign }, { [payer]: 'unknown_entity' }],
        ['cleared, required', { [company]: null }, { [company]: 'required' }],
        ['cleared, optional', { [payer]: null }, 'ok'],
      ];
      const at = { tenant: with_, schema: required };
      const store = createRecordStore(deps(mine, at));
      for (const [name, values, expected] of updating) {
        const row = await insertRawRecord(
          getTenantDb(with_.tenantId),
          type.id,
          { [company]: gone } as never,
          { ownerId: USER, schema: required },
        );
        expect(await said(dry(mine, updates(row.id, values), at)), name).toEqual(expected);
        const real = store.update(type.id, row.id, { expectedVersion: 1, values });
        expect(await said(real), name).toEqual(expected);
      }

      // Between a check and the write it stands for (a proposal and its confirm) the default
      // entity becomes another one, then the first is archived. The entity that was checked is
      // written, or the write is refused: the new default never takes its place.
      const shown = await dry(mine, creates({ [company]: null }), at);
      expect(shown.values).toEqual({ [company]: main });
      const entitySet = (id: string, set: string) =>
        asOwner(
          with_,
          `update tenant.legal_entities set ${set} where tenant_id = $1::uuid and id = $2::uuid`,
          [with_.tenantId, id],
        );
      await entitySet(main, 'is_default = false');
      await entitySet(second, 'is_default = true');
      expect(await said(dry(mine, creates(shown.values), at))).toBe('ok');
      const kept = await store.create(type.id, { values: shown.values });
      expect(kept.values[company]).toBe(main);
      // One that was not sent is the store's to give: the default entity of the write.
      expect((await dry(mine, creates({}), at)).values).toEqual({});
      expect((await store.create(type.id, { values: {} })).values[company]).toBe(second);
      await entitySet(main, 'archived_at = now()');
      const archived = { [company]: 'archived_entity' };
      expect(await said(dry(mine, creates(shown.values), at))).toEqual(archived);
      expect(await said(store.create(type.id, { values: shown.values }))).toEqual(archived);
    } finally {
      await purgeTenant(with_.tenantId);
      await purgeTenant(without.tenantId);
    }
  });

  // A number by fiscal year (T14N, design part-14 4.6) has none for a day at the edge of the
  // calendar: the create is refused when the number is taken, so the check refuses it too.
  it('agrees with the store about a day that has no fiscal year', async () => {
    const company = newId();
    const autoNumber = { pattern: '{FY}-{seq}', perFieldId: company, dateFieldId: f('date') };
    const view = {
      types: schema.types.map((t) => {
        if (t.id !== type.id) return t;
        const fields: FieldDef[] = [
          { id: company, key: 'company', type: 'legalEntity', required: true },
          { id: newId(), key: 'inv', type: 'text', autoNumber },
        ];
        return { ...t, fields: [...t.fields.filter((x) => x.key !== 'needed'), ...fields] };
      }),
    };
    const of = await createTestTenant();
    try {
      await asOwner(
        of,
        `insert into tenant.legal_entities (tenant_id, id, code, name, base_currency, is_default)
         values ($1::uuid, $2::uuid, 'MAIN', 'MAIN', 'EUR', true)`,
        [of.tenantId, newId()],
      );
      const at = { tenant: of, schema: view };
      const store = createRecordStore(deps(typed(), at));
      const edge = [{ path: '', code: 'out_of_range' }];
      for (const [day, expected] of [
        ['0001-12-31', edge],
        ['0002-01-01', null],
        ['9998-12-31', null],
        ['9999-01-01', edge],
      ] as const) {
        const values = byId({ date: day });
        const issues = async (p: Promise<unknown>) => {
          const e = await errorOf(p);
          return e instanceof ValidationError
            ? e.issues.map(({ path, code }) => ({ path, code }))
            : e;
        };
        expect(await issues(dry(typed(), creates(values), at)), day).toEqual(expected);
        expect(await issues(store.create(type.id, { values })), day).toEqual(expected);
      }
    } finally {
      await purgeTenant(of.tenantId);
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
