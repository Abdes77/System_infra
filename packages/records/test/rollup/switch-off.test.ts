// TS9BS02: a stored computed value is changed with no new version and no change-log row, so the
// write itself switches off the stored totals that name a field it changed (`writeComputed`,
// `switchOffRollupsOf`). A plain field that gets a formula and loses it again must not leave a
// rollup that answers with what it counted before. On both storage settings (the typed table holds
// these fields in columns); `pnpm test:legacy` runs the legacy layout.
import { commitChange, getTenantDb, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import {
  createRecordStore,
  type FieldDef,
  type RecordTypeDef,
  type Values,
  writeComputed,
} from '../../src/index.ts';
import {
  defHash,
  matchRollup,
  type RollupDef,
  type RollupDefinition,
} from '../../src/rollup/index.ts';
import { switchOffRollupsOf } from '../../src/store/rollup/switch-off.ts';
import { systemPolicy } from '../../src/system.ts';
import { sampleSchema } from '../../src/testing.ts';

const ACTOR = { userId: null, staffId: null, requestId: 'test.switch-off' };
const STORAGES = ['json', 'table'] as const;

const typeOf = (storage: (typeof STORAGES)[number]): RecordTypeDef =>
  sampleSchema().types.find((t) => t.storage === storage) as RecordTypeDef;
const fieldOf = (type: RecordTypeDef, key: string): string =>
  (type.fields.find((f) => f.key === key) as FieldDef).id;
/** The type as it is while the fields of `ids` have a formula. */
const withFormula = (type: RecordTypeDef, ...ids: string[]): RecordTypeDef => ({
  ...type,
  fields: type.fields.map((f) => (ids.includes(f.id) ? { ...f, computed: { formula: '1' } } : f)),
});

const tenants: string[] = [];
afterAll(async () => {
  for (const id of tenants) await purgeTenant(id);
}, 60_000);

async function tenantDb(): Promise<TenantDb> {
  const t = await createTestTenant();
  tenants.push(t.tenantId);
  return getTenantDb(t.tenantId);
}

const inChange = <T>(db: TenantDb, apply: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  commitChange(db, {
    actor: ACTOR,
    action: 'test.switch_off',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'test.switch_off', payload: {} }],
  });

async function record(db: TenantDb, type: RecordTypeDef, values: Values): Promise<string> {
  const store = createRecordStore({
    db,
    schema: { types: [type] },
    policy: systemPolicy(),
    actor: ACTOR,
  });
  return (await store.create(type.id, { values })).id;
}

interface Stored {
  state: RollupDef['state'];
  reason: string | null;
  def_hash: string;
}

/** Writes one row of `tenant.totals_rollups`; the hash is that of `def` against `type`. */
async function rollup(
  db: TenantDb,
  type: RecordTypeDef,
  def: Partial<RollupDefinition> = {},
  state: RollupDef['state'] = 'live',
  reason: string | null = null,
): Promise<RollupDef> {
  const definition: RollupDefinition = {
    typeId: type.id,
    dateField: null,
    grain: 'none',
    dims: [],
    measures: [],
    ...def,
  };
  const row: RollupDef = {
    ...definition,
    id: newId(),
    defHash: defHash(definition, type),
    state,
    rowCount: 0,
    memberCount: 0,
  };
  await inChange(db, (tx) =>
    tx.query(
      `insert into tenant.totals_rollups (tenant_id, id, type_id, date_field, grain, dims,
         measures, def_hash, source, state, reason, cursor_txid)
       values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6::text[], $7::text[], $8, 'plan', $9, $10, 0)`,
      [
        tx.tenantId,
        row.id,
        row.typeId,
        row.dateField,
        row.grain,
        row.dims,
        row.measures,
        row.defHash,
        row.state,
        reason,
      ],
    ),
  );
  return row;
}

async function storedOf(db: TenantDb, id: string): Promise<Stored> {
  const [row] = await db.read((tx) =>
    tx.query<Stored & Record<string, unknown>>(
      `select state, reason, def_hash from tenant.totals_rollups
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id],
    ),
  );
  if (!row) throw new Error('no rollup row');
  return row;
}

const match = (type: RecordTypeDef, r: RollupDef) =>
  matchRollup({
    type,
    filter: null,
    read: null,
    groupKeys: [],
    measures: [{ fn: 'count' }],
    rollups: [r],
    unknownMembers: false,
  });

describe.each(STORAGES)('a formula toggled on a field of a rollup, %s storage', (storage) => {
  const plain = typeOf(storage);
  const cases: [string, string, unknown, Partial<RollupDefinition>][] = [
    ['measures', 'number', 7, { measures: [fieldOf(plain, 'number')] }],
    ['has as a dimension', 'text', 'seven', { dims: [fieldOf(plain, 'text')] }],
    [
      'has as date field',
      'date',
      '2026-07-07',
      { dateField: fieldOf(plain, 'date'), grain: 'day' },
    ],
  ];

  it.each(cases)(
    'computed-toggle: a live rollup %s the field %s; a recalculation changes it, the formula goes away: disabled, and its equal hash matches nothing',
    async (_name, key, value, def) => {
      const db = await tenantDb();
      const field = fieldOf(plain, key);
      const id = await record(db, plain, { [fieldOf(plain, 'number')]: 2 });
      const live = await rollup(db, plain, def);
      const building = await rollup(
        db,
        plain,
        { ...def, measures: [...(def.measures ?? []), fieldOf(plain, 'money')] },
        'building',
      );
      expect(match(plain, live)).toHaveProperty('plan');

      const computed = withFormula(plain, field);
      const changed = await inChange(db, (tx) =>
        writeComputed(tx, computed, [{ id, values: { [field]: value as never } }]),
      );
      expect(changed).toEqual([id]);

      // The formula is gone again: the schema is the plain one, and so is the hash.
      for (const r of [live, building]) {
        const stored = await storedOf(db, r.id);
        expect(stored).toMatchObject({ state: 'disabled', reason: 'config' });
        expect(stored.def_hash).toBe(defHash(r, plain));
        expect(match(plain, { ...r, state: stored.state })).toEqual({ advice: 'none' });
      }
    },
  );
});

describe('what a recalculation leaves alone', () => {
  const type = typeOf('json');
  const other = typeOf('table');
  const NUMBER = fieldOf(type, 'number');
  const MONEY = fieldOf(type, 'money');
  const computed = withFormula(type, NUMBER, MONEY);
  const eur = { amount: 5, currency: 'EUR' };

  it('computed-other: a field no rollup names, an unchanged value, another type and another tenant switch nothing off', async () => {
    const db = await tenantDb();
    const elsewhere = await tenantDb();
    const id = await record(db, type, { [NUMBER]: 2 });
    const named = await rollup(db, type, { measures: [NUMBER] });
    const ofOtherType = await rollup(db, other, { measures: [MONEY] });
    const ofOtherTenant = await rollup(elsewhere, type, { measures: [MONEY] });

    // `money` changes, which no rollup of this type and tenant names; `number` keeps its value.
    const changed = await inChange(db, (tx) =>
      writeComputed(tx, computed, [{ id, values: { [MONEY]: eur, [NUMBER]: 2 } }]),
    );
    expect(changed).toEqual([id]);
    expect((await storedOf(db, named.id)).state).toBe('live');
    expect((await storedOf(db, ofOtherType.id)).state).toBe('live');
    expect((await storedOf(elsewhere, ofOtherTenant.id)).state).toBe('live');

    // Nothing changes at all: nothing is switched off.
    await inChange(db, (tx) => writeComputed(tx, computed, [{ id, values: { [NUMBER]: 2 } }]));
    expect((await storedOf(db, named.id)).state).toBe('live');
  });

  it('computed-other: a rollup already switched off or failed keeps its reason; no field, no statement', async () => {
    const db = await tenantDb();
    const id = await record(db, type, { [NUMBER]: 2 });
    const byStaff = await rollup(db, type, { measures: [NUMBER] }, 'disabled', 'staff');
    const failed = await rollup(db, type, { dims: [NUMBER] }, 'failed', 'data');
    const live = await rollup(db, type, { measures: [NUMBER, MONEY] });

    expect(await inChange(db, (tx) => switchOffRollupsOf(tx, type.id, []))).toBe(0);
    expect((await storedOf(db, live.id)).state).toBe('live');

    await inChange(db, (tx) => writeComputed(tx, computed, [{ id, values: { [NUMBER]: 3 } }]));
    expect(await storedOf(db, byStaff.id)).toMatchObject({ state: 'disabled', reason: 'staff' });
    expect(await storedOf(db, failed.id)).toMatchObject({ state: 'failed', reason: 'data' });
    expect(await storedOf(db, live.id)).toMatchObject({ state: 'disabled', reason: 'config' });
    // Already off: a second time finds none.
    expect(await inChange(db, (tx) => switchOffRollupsOf(tx, type.id, [NUMBER]))).toBe(0);
  });
});
