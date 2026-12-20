// The field type `orgUnit` in `create` and `update` (step T12CS03; design part 12, 2.6; records.md
// §6.8, §6.9). A value that is new or changed must name a live unit of the write's tenant:
// `unknown_org_unit` for no such unit (a unit of another tenant included), `archived_org_unit` for
// an archived one, one issue per field; a value that stays as stored is not checked again. The
// option `orgUnitDefault: 'creator'` fills an empty field on `create` with the creator's primary
// unit (given as `actorOrgUnitId` or read), used only while it is a live unit of the tenant,
// also for a field the caller may not write; the condition of `create` is tested on the filled
// row. On both storage settings.
import {
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  createRecordStore,
  type Expr,
  type RecordStore,
  type RecordStoreDeps,
  type TypePolicy,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import {
  ADDED,
  archive,
  asOwner,
  errorOf,
  fieldId,
  primaryUnit,
  STORAGES,
  typeIn,
  UNIT_COLUMN,
  unitIn,
  unitSchema,
} from './fixture.ts';

/** True when `e` is a `ValidationError` with exactly these `[path, code]` issues. */
const refusedWith = (e: unknown, issues: [string, string][]): boolean =>
  e instanceof ValidationError &&
  JSON.stringify(e.issues) === JSON.stringify(issues.map(([path, code]) => ({ path, code })));

const allow = { allow: true };

describe.each(STORAGES)('orgUnit values and the default on %s storage', (storage) => {
  const schema = unitSchema();
  const type = typeIn(schema, storage);
  const { unit: UNIT, home: HOME, home2: HOME2 } = ADDED[storage];
  const TEXT = fieldId(type, 'text');
  const user = newId();
  const lonely = newId();
  const policyWith = (rule: Partial<TypePolicy>): AccessPolicy => ({
    types: {
      [type.id]: {
        read: allow,
        create: allow,
        update: allow,
        delete: allow,
        hidden: [],
        readonly: [],
        ...rule,
      },
    },
  });
  const whenHomeIs = (unit: string): Expr => ({
    v: 1,
    root: { op: 'eq', left: { field: HOME }, right: { value: unit } },
  });

  let tenant: TestTenant;
  let other: TestTenant;
  let db: TenantDb;
  /** Live units A and B, archived unit X of the tenant; unit O of the other tenant. */
  const units = { a: '', b: '', x: '', o: '' };
  /** The stores of this storage setting, made once. */
  let stores: Record<
    | 'plain'
    | 'givenA'
    | 'none'
    | 'givenArchived'
    | 'givenForeign'
    | 'givenJunk'
    | 'system'
    | 'lonely'
    | 'locked'
    | 'whenA'
    | 'whenAGivenB',
    RecordStore
  >;

  beforeAll(async () => {
    tenant = await createTestTenant();
    other = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    units.a = await unitIn(tenant);
    units.b = await unitIn(tenant);
    units.x = await unitIn(tenant, true);
    units.o = await unitIn(other);
    // The user's primary unit is B; `lonely` has none.
    await primaryUnit(tenant, user, units.b);
    const make = (deps: Partial<RecordStoreDeps> = {}) =>
      createRecordStore({
        db,
        schema,
        policy: systemPolicy(),
        actor: { userId: user, staffId: null, requestId: 'test.org-unit-field' },
        ...deps,
      });
    const actor = (userId: string | null) => ({
      userId,
      staffId: null,
      requestId: 'test.org-unit-field',
    });
    stores = {
      plain: make(),
      givenA: make({ actorOrgUnitId: units.a }),
      none: make({ actorOrgUnitId: null }),
      givenArchived: make({ actorOrgUnitId: units.x }),
      givenForeign: make({ actorOrgUnitId: units.o }),
      givenJunk: make({ actorOrgUnitId: 'not-a-unit' }),
      system: make({ actor: actor(null), actorOrgUnitId: units.a }),
      lonely: make({ actor: actor(lonely) }),
      locked: make({ policy: policyWith({ readonly: [HOME], hidden: [HOME2] }) }),
      whenA: make({ policy: policyWith({ create: { allow: true, when: whenHomeIs(units.a) } }) }),
      whenAGivenB: make({
        actorOrgUnitId: units.b,
        policy: policyWith({ create: { allow: true, when: whenHomeIs(units.a) } }),
      }),
    };
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
    await purgeTenant(other.tenantId);
  });

  /** The number of records of the type with this text. */
  const countTitled = async (title: string): Promise<number> => {
    const { rows } = await stores.plain.list({
      typeId: type.id,
      filter: { v: 1, root: { op: 'eq', left: { field: TEXT }, right: { value: title } } },
    });
    return rows.length;
  };

  describe('the unit check', () => {
    it('stores a live unit of the tenant, lower-cased', async () => {
      const row = await stores.plain.create(type.id, {
        values: { [TEXT]: 'live', [UNIT]: units.a.toUpperCase() },
      });
      expect(row.values[UNIT]).toBe(units.a);
      expect((await stores.plain.get(type.id, row.id))?.values[UNIT]).toBe(units.a);
    });

    it('refuses an unknown, an archived and another tenant’s unit on create, one issue per field', async () => {
      for (const [unit, code] of [
        [newId(), 'unknown_org_unit'],
        [units.x, 'archived_org_unit'],
        [units.o, 'unknown_org_unit'],
      ] as const) {
        const e = await errorOf(() =>
          stores.plain.create(type.id, { values: { [TEXT]: `bad ${code}`, [UNIT]: unit } }),
        );
        expect(refusedWith(e, [[UNIT, code]]), `${unit}: ${String(e)}`).toBe(true);
      }
      const both = await errorOf(() =>
        stores.plain.create(type.id, {
          values: { [TEXT]: 'two bad', [UNIT]: units.o, [HOME]: units.x },
        }),
      );
      expect(
        refusedWith(both, [
          [UNIT, 'unknown_org_unit'],
          [HOME, 'archived_org_unit'],
        ]),
      ).toBe(true);
      expect(await countTitled('two bad')).toBe(0);
    });

    it('refuses a value that is no UUID with invalid_format, before any unit is read', async () => {
      const e = await errorOf(() => stores.plain.create(type.id, { values: { [UNIT]: 'unit-7' } }));
      expect(refusedWith(e, [[UNIT, 'invalid_format']])).toBe(true);
    });

    it('checks a changed value on update and keeps a value that stays, archived or not', async () => {
      const unit = await unitIn(tenant);
      let row = await stores.plain.create(type.id, { values: { [TEXT]: 'kept', [UNIT]: unit } });
      await archive(tenant, unit);
      // Another field changes: the archived unit stays, and is not checked again.
      row = await stores.plain.update(type.id, row.id, {
        expectedVersion: row.version,
        values: { [TEXT]: 'kept, edited' },
      });
      expect(row.values[UNIT]).toBe(unit);
      // The same value sent again is no change: not checked either.
      row = await stores.plain.update(type.id, row.id, {
        expectedVersion: row.version,
        values: { [UNIT]: unit.toUpperCase() },
      });
      expect(row.values[UNIT]).toBe(unit);
      // A changed value is checked: unknown, archived, another tenant's.
      for (const [next, code] of [
        [newId(), 'unknown_org_unit'],
        [units.x, 'archived_org_unit'],
        [units.o, 'unknown_org_unit'],
      ] as const) {
        const e = await errorOf(() =>
          stores.plain.update(type.id, row.id, {
            expectedVersion: row.version,
            values: { [UNIT]: next },
          }),
        );
        expect(refusedWith(e, [[UNIT, code]]), `${next}: ${String(e)}`).toBe(true);
      }
      expect((await stores.plain.get(type.id, row.id))?.version).toBe(row.version);
      // A live unit is taken, and the value can be cleared.
      row = await stores.plain.update(type.id, row.id, {
        expectedVersion: row.version,
        values: { [UNIT]: units.b },
      });
      expect(row.values[UNIT]).toBe(units.b);
      row = await stores.plain.update(type.id, row.id, {
        expectedVersion: row.version,
        values: { [UNIT]: null },
      });
      expect(row.values[UNIT]).toBeUndefined();
    });

    it('checks a changed value of a merged update too, against the stored row', async () => {
      const first = await unitIn(tenant);
      const v1 = await stores.plain.create(type.id, { values: { [TEXT]: 'merge', [UNIT]: first } });
      // Another save moves the record to unit A; then the first unit is archived.
      const v2 = await stores.plain.update(type.id, v1.id, {
        expectedVersion: v1.version,
        values: { [UNIT]: units.a },
      });
      await archive(tenant, first);
      // A save based on version 1 that sends the unit it once read: for the stored row that is a
      // change to an archived unit, so it is refused, not merged and not a conflict.
      const back = await errorOf(() =>
        stores.plain.update(type.id, v1.id, {
          expectedVersion: v1.version,
          values: { [UNIT]: first },
        }),
      );
      expect(refusedWith(back, [[UNIT, 'archived_org_unit']]), String(back)).toBe(true);
      // Unknown and another tenant's unit are refused the same way on the merge path.
      for (const next of [newId(), units.o]) {
        const e = await errorOf(() =>
          stores.plain.update(type.id, v1.id, {
            expectedVersion: v1.version,
            values: { [HOME]: next },
          }),
        );
        expect(refusedWith(e, [[HOME, 'unknown_org_unit']]), String(e)).toBe(true);
      }
      expect((await stores.plain.get(type.id, v1.id))?.version).toBe(v2.version);
      // A live unit in a field no save touched since version 1 is merged.
      const merged = await stores.plain.update(type.id, v1.id, {
        expectedVersion: v1.version,
        values: { [HOME]: units.b },
      });
      expect(merged.version).toBe(v2.version + 1);
      expect(merged.values[HOME]).toBe(units.b);
      expect(merged.values[UNIT]).toBe(units.a);
    });

    it.runIf(storage === 'table')('keeps the value in its typed uuid column', async () => {
      const row = await stores.plain.create(type.id, { values: { [UNIT]: units.a } });
      const [stored] = await asOwner<{ unit: string | null; in_json: boolean }>(
        tenant,
        `select ${UNIT_COLUMN}::text as unit, extra ? $2::text as in_json
           from tenant.${type.table} where id = $1::uuid`,
        [row.id, UNIT],
      );
      expect(stored).toEqual({ unit: units.a, in_json: false });
    });

    it('refuses before a stale version is reported (ValidationError before ConflictError)', async () => {
      const row = await stores.plain.create(type.id, { values: { [UNIT]: units.a } });
      const e = await errorOf(() =>
        stores.plain.update(type.id, row.id, {
          expectedVersion: row.version + 5,
          values: { [UNIT]: units.x },
        }),
      );
      expect(refusedWith(e, [[UNIT, 'archived_org_unit']])).toBe(true);
    });
  });

  describe('the default creator', () => {
    it('fills every empty default field with the given unit, and keeps a given value', async () => {
      const row = await stores.givenA.create(type.id, { values: { [HOME2]: units.b } });
      expect(row.values[HOME]).toBe(units.a);
      expect(row.values[HOME2]).toBe(units.b);
      // A field without the option is never filled.
      expect(row.values[UNIT]).toBeUndefined();
    });

    it('reads the primary unit when the caller did not load it', async () => {
      const row = await stores.plain.create(type.id, { values: {} });
      expect(row.values[HOME]).toBe(units.b);
      expect(row.values[HOME2]).toBe(units.b);
      // A user without a primary unit gets none.
      const none = await stores.lonely.create(type.id, { values: {} });
      expect(none.values[HOME]).toBeUndefined();
    });

    it('leaves the field empty for null, an archived, a foreign or a malformed unit and a system write', async () => {
      for (const name of [
        'none',
        'givenArchived',
        'givenForeign',
        'givenJunk',
        'system',
      ] as const) {
        const row = await stores[name].create(type.id, { values: { [TEXT]: name } });
        expect(row.values[HOME], name).toBeUndefined();
        expect(row.values[HOME2], name).toBeUndefined();
      }
    });

    it('leaves the field empty when the primary unit read is archived', async () => {
      const someone = newId();
      const gone = await unitIn(tenant, true);
      await primaryUnit(tenant, someone, gone);
      const store = createRecordStore({
        db,
        schema,
        policy: systemPolicy(),
        actor: { userId: someone, staffId: null, requestId: 'test.org-unit-field' },
      });
      const row = await store.create(type.id, { values: {} });
      expect(row.values[HOME]).toBeUndefined();
    });

    it('fills a field the caller may not write, and drops what the caller sent for it', async () => {
      const row = await stores.locked.create(type.id, { values: { [HOME]: units.a } });
      // `HOME` is read-only: the sent unit A is dropped, the store gives B (the primary unit).
      expect(row.values[HOME]).toBe(units.b);
      // `HOME2` is hidden: filled, but not returned to the caller.
      expect(row.values[HOME2]).toBeUndefined();
      const stored = await stores.plain.get(type.id, row.id);
      expect(stored?.values[HOME2]).toBe(units.b);
    });

    it('is part of the row the create condition is tested on', async () => {
      // The condition needs `HOME` = A. Primary unit B: refused; A given: allowed.
      const refused = await errorOf(() => stores.whenA.create(type.id, { values: {} }));
      expect(refused).toBeInstanceOf(ForbiddenError);
      const filledB = await errorOf(() => stores.whenAGivenB.create(type.id, { values: {} }));
      expect(filledB).toBeInstanceOf(ForbiddenError);
      const fromA = createRecordStore({
        db,
        schema,
        policy: policyWith({ create: { allow: true, when: whenHomeIs(units.a) } }),
        actor: { userId: user, staffId: null, requestId: 'test.org-unit-field' },
        actorOrgUnitId: units.a,
      });
      const row = await fromA.create(type.id, { values: { [TEXT]: 'when' } });
      expect(row.values[HOME]).toBe(units.a);
    });

    it('is in the changes of the create and never fills on update', async () => {
      const row = await stores.givenA.create(type.id, { values: { [TEXT]: 'audited' } });
      const [audit] = await asOwner<{ detail: { changes: Record<string, unknown> } }>(
        tenant,
        `select detail from tenant.audit_log where object_id = $1 and action = 'record.create'`,
        [row.id],
      );
      expect(audit?.detail.changes[HOME]).toEqual([null, units.a]);
      const cleared = await stores.givenA.update(type.id, row.id, {
        expectedVersion: row.version,
        values: { [HOME]: null },
      });
      expect(cleared.values[HOME]).toBeUndefined();
      const again = await stores.givenA.update(type.id, row.id, {
        expectedVersion: cleared.version,
        values: { [TEXT]: 'audited again' },
      });
      expect(again.values[HOME]).toBeUndefined();
    });
  });
});
