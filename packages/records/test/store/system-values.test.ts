// The values the server gives the system fields of a new record (step T18LS08b; records.md §6.1,
// §6.8): the store's hook `systemValues`. On a type of each storage setting it is asked once, in the
// transaction of a create that is allowed and sound, and by nothing else, and it can set no field of
// a person. On a table with a system column that must have a value (the accounts of the ledger) its
// value is written, validated and in the history, wins over every other one, and a create without it
// is refused by name, never with an error of the database. Then what the formulas and the rules of a
// create see of the columns such a table fills itself. Each case has a tenant of its own.
import {
  ForbiddenError,
  getTenantDb,
  InvalidChangeError,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  type CreateInput,
  createRecordStore,
  type FieldDef,
  type RecordStoreDeps,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
  type Values,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { sampleSchema } from '../../src/testing.ts';
import { byId, fieldOf, type Sent, typeByKey } from '../documents/support.ts';
import { ledgerSchema } from '../ledger/support.ts';

type Hook = NonNullable<RecordStoreDeps['systemValues']>;
const actor = { userId: newId(), staffId: null, requestId: 'test.system-values' };
const ALLOW = { allow: true };
const MAY: TypePolicy = {
  ...{ read: ALLOW, create: ALLOW, update: ALLOW, delete: ALLOW, hidden: [], readonly: [] },
};

const tenants: TestTenant[] = [];
afterEach(async () => {
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
});

/** A new tenant; `store` builds a store on `schema` with this hook. */
async function world(schema: SchemaView) {
  const tenant = await createTestTenant();
  tenants.push(tenant);
  const db = getTenantDb(tenant.tenantId);
  const store = (systemValues?: Hook, policy: AccessPolicy = systemPolicy()) =>
    createRecordStore({
      ...{ db, schema, policy, actor },
      ...(systemValues ? { systemValues } : {}),
    });
  return { tenantId: tenant.tenantId, store };
}

/** The refusal of a promise: the issues of a `ValidationError`, else the error. */
const refusalOf = (run: Promise<unknown>): Promise<unknown> =>
  run.then(
    () => 'not refused',
    (e: unknown) =>
      e instanceof ValidationError ? e.issues.map(({ path, code }) => ({ path, code })) : e,
  );

describe.each(['json', 'table'] as const)('a type of the storage %s', (storage) => {
  const sample = (change: (type: RecordTypeDef) => void = () => {}) => {
    const schema = sampleSchema();
    const type = schema.types.find((t) => t.storage === storage) as RecordTypeDef;
    change(type);
    return { schema, type };
  };
  /** A hook that notes how it was asked and answers `answer`. */
  const noting = (answer: Values | null = null) => {
    const calls: { tenantId: string; one: unknown; typeId: string; input: CreateInput }[] = [];
    const hook: Hook = async (tx, type, input) => {
      const [row] = await tx.query<{ one: number }>('select 1 as one');
      calls.push({ tenantId: tx.tenantId, one: row?.one, typeId: type.id, input });
      return answer;
    };
    return { calls, hook };
  };

  it('is asked once by a create, in its transaction, with the input as it was sent', async () => {
    const { schema, type } = sample();
    const w = await world(schema);
    const { calls, hook } = noting();
    const input = { legalEntityId: newId(), commandId: newId(), values: byId(type, { text: 'a' }) };
    const row = await w.store(hook).create(type.id, input);
    expect(calls).toEqual([{ tenantId: w.tenantId, one: 1, typeId: type.id, input }]);
    expect(row.values).toEqual(input.values);
    // The same command again is answered without a write, and without asking.
    expect(await w.store(hook).create(type.id, input)).toEqual(row);
    // Neither is it asked for an update or a removal.
    const values = byId(type, { text: 'b' });
    await w.store(hook).update(type.id, row.id, { expectedVersion: 1, values });
    await w.store(hook).remove(type.id, row.id, { expectedVersion: 2 });
    expect(calls).toHaveLength(1);
  });

  it('ignores the legal entity of the input without a hook', async () => {
    const { schema, type } = sample();
    const w = await world(schema);
    const input = { legalEntityId: 'no id at all', values: byId(type, { text: 'a' }) };
    const row = await w.store().create(type.id, input);
    expect(row.values).toEqual(input.values);
  });

  it('is not asked for a create that is refused', async () => {
    const { schema, type } = sample((t) => {
      fieldOf(t, 'text').required = true;
    });
    const w = await world(schema);
    const { calls, hook } = noting();
    const text = fieldOf(type, 'text').id;
    const under = (over: Partial<TypePolicy>) =>
      w.store(hook, { types: { [type.id]: { ...MAY, ...over } } });
    const values = byId(type, { text: 'a' });
    const forbidden = [
      under({ create: { allow: false } }),
      under({ readonly: [text] }),
      w.store(hook, { types: {} }),
    ];
    for (const store of forbidden) {
      expect(await refusalOf(store.create(type.id, { values }))).toBeInstanceOf(ForbiddenError);
    }
    expect(await refusalOf(w.store(hook).create(type.id, { values: {} }))).toEqual([
      { path: text, code: 'required' },
    ]);
    const id = 'no id';
    expect(await refusalOf(w.store(hook).create(type.id, { id, values }))).toEqual([
      { path: 'id', code: 'invalid_id' },
    ]);
    expect(calls).toEqual([]);
    expect((await w.store().list({ typeId: type.id })).rows).toEqual([]);
  });

  it('can set no field of a person and no field the type does not have', async () => {
    const { schema, type } = sample();
    const w = await world(schema);
    const store = (answer: Values) => w.store(noting(answer).hook);
    for (const answer of [byId(type, { number: 7 }), { [newId()]: 'x' }, { text: 'x' }]) {
      const run = store(answer as Values).create(type.id, { values: byId(type, { text: 'a' }) });
      expect(await refusalOf(run), JSON.stringify(answer)).toBeInstanceOf(InvalidChangeError);
    }
    expect((await w.store().list({ typeId: type.id })).rows).toEqual([]);
    // An answer without a value is as none.
    const row = await store({}).create(type.id, { values: byId(type, { text: 'a' }) });
    expect(row.values).toEqual(byId(type, { text: 'a' }));
  });

  it('refuses the create with what it throws', async () => {
    const { schema, type } = sample();
    const w = await world(schema);
    const boom = new Error('boom');
    const store = w.store(() => Promise.reject(boom));
    expect(await refusalOf(store.create(type.id, { values: {} }))).toBe(boom);
    expect((await w.store().list({ typeId: type.id })).rows).toEqual([]);
  });
});

describe('a system column that must have a value', () => {
  const PACK_REQUIRED = [{ path: 'legalEntityId', code: 'pack_required' }];
  const accounts = async (change: (type: RecordTypeDef) => void = () => {}) => {
    const schema = ledgerSchema();
    const type = typeByKey(schema, 'ledger_account');
    change(type);
    const w = await world(schema);
    const pack = fieldOf(type, 'pack').id;
    const values = (over: Sent = {}): Values =>
      byId(type, {
        ...{ number: '1930', name: 'Bank', kind: 'asset', report_line: 'bs.assets.cash' },
        ...over,
      });
    const gives =
      (value: unknown): Hook =>
      async () =>
        ({ [pack]: value }) as Values;
    /** What the history of a record says of its create. */
    const made = async (id: string) =>
      (await w.store().history(type.id, id)).entries.at(-1)?.changes ?? {};
    return { ...w, type, pack, values, gives, made };
  };

  it('is written and in the history, whatever the caller sent for it', async () => {
    const w = await accounts();
    const row = await w.store(w.gives('se')).create(w.type.id, {
      values: w.values({ pack: 'us' }),
    });
    expect(row.values[w.pack]).toBe('se');
    expect(await w.made(row.id)).toMatchObject({ [w.pack]: [null, 'se'] });
    // An update never moves it, and never asks.
    const moved = await w.store(w.gives('us')).update(w.type.id, row.id, {
      expectedVersion: 1,
      values: byId(w.type, { pack: 'us', name: 'Cash' }),
    });
    expect(moved.values).toMatchObject(byId(w.type, { pack: 'se', name: 'Cash' }));
  });

  it('wins over a default and a formula of its field, and a stored formula reads it', async () => {
    const copy = newId();
    const w = await accounts((type) => {
      fieldOf(type, 'pack').computed = { formula: '"ee"' };
      type.fields.push({ id: copy, key: 'copy', type: 'text', computed: { formula: 'pack' } });
    });
    const row = await w.store(w.gives('se')).create(w.type.id, { values: w.values() });
    expect(row.values[w.pack]).toBe('se');
    const plain = await accounts((type) => {
      fieldOf(type, 'pack').defaultValue = { formula: '"ee"' };
      type.fields.push({ id: copy, key: 'copy', type: 'text', computed: { formula: 'pack' } });
    });
    const read = await plain.store(plain.gives('se')).create(plain.type.id, {
      values: plain.values(),
    });
    expect(read.values).toMatchObject({ [plain.pack]: 'se', [copy]: 'se' });
  });

  it('is refused by name when the server gives none, with a hook or without one', async () => {
    const w = await accounts();
    const none: Hook = async () => null;
    for (const hook of [undefined, none, w.gives(null), w.gives(' ')]) {
      const run = w.store(hook).create(w.type.id, { values: w.values({ pack: 'se' }) });
      expect(await refusalOf(run)).toEqual(PACK_REQUIRED);
    }
    expect((await w.store().list({ typeId: w.type.id })).rows).toEqual([]);
  });

  it('is validated like any value, and its field is not named to who may not see it', async () => {
    const w = await accounts();
    const wrong = w.gives({ amount: 1, currency: 'SEK' });
    const input = { values: w.values() };
    expect(await refusalOf(w.store(wrong).create(w.type.id, input))).toEqual([
      { path: w.pack, code: 'invalid_type' },
    ]);
    const blind = { types: { [w.type.id]: { ...MAY, hidden: [w.pack] } } };
    expect(await refusalOf(w.store(wrong, blind).create(w.type.id, input))).toEqual([
      { path: '', code: 'invalid_type' },
    ]);
    // The field may be hidden: the account gets its pack, and its maker does not see it.
    const row = await w.store(w.gives('se'), blind).create(w.type.id, input);
    expect(Object.hasOwn(row.values, w.pack)).toBe(false);
    expect((await w.store().get(w.type.id, row.id))?.values[w.pack]).toBe('se');
  });

  it('formulas, rules and the history see the columns the table fills', async () => {
    const [state, rule] = [newId(), newId()];
    const w = await accounts((type) => {
      const field: FieldDef = { id: state, key: 'state', type: 'text' };
      type.fields.push({ ...field, computed: { formula: 'IF(active, "open", "closed")' } });
      type.rules = [{ id: rule, check: 'active', message: { en: 'Only active accounts' } }];
    });
    const store = w.store(w.gives('se'));
    const { active, sru } = {
      active: fieldOf(w.type, 'active').id,
      sru: fieldOf(w.type, 'sru_code').id,
    };
    const row = await store.create(w.type.id, { values: w.values() });
    expect(row.values).toMatchObject({ [active]: true, [state]: 'open' });
    expect(await w.made(row.id)).toMatchObject({ [active]: [null, true], [sru]: [null, ''] });
    const off = store.create(w.type.id, { values: w.values({ number: '1940', active: false }) });
    expect(await refusalOf(off)).toEqual([{ path: '', code: 'rule_failed' }]);
  });
});
