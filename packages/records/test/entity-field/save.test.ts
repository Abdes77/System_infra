// The field type `legalEntity` in `create` and `update` (step T14FS02; design part 14, 4.5;
// records.md §6.8, §6.9). A value that is new or changed must name a live entity of the write's
// tenant: `unknown_entity` for no such entity (one of another tenant included), `archived_entity`
// for an archived one, one issue per field; a value that stays as stored is not checked again. On
// `create` an empty `required` field gets the tenant's default entity, also one the creator may not
// write or see; every other `required` field the creator may not write still refuses. A type
// without the field, and a save that sets none, send the statements they sent before. On both
// storage settings; each case has a tenant of its own.
import type { Change, TenantDb, TenantWriteTx, TestTenant } from '@erp/db';
import { commitChange, ForbiddenError, getTenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  type AccessPolicy,
  type CreateInput,
  createRecordStore,
  type FieldDef,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
} from '../../src/index.ts';
import { checkEntityValues } from '../../src/store/entity-values.ts';
import { systemPolicy } from '../../src/system.ts';
import { recordTablesOf, sampleSchema } from '../../src/testing.ts';
import { asOwner, errorOf, STORAGES, typeIn, UNIT_COLUMN } from '../org-unit-field/fixture.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** The texts of the statements the stages of a write sent since they were last cleared. */
const sent = vi.hoisted(() => ({ texts: [] as string[] }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const counting = (tx: TenantWriteTx): TenantWriteTx => ({
    tenantId: tx.tenantId,
    storage: tx.storage,
    query: ((text: string, params?: unknown[]) => {
      sent.texts.push(text);
      return tx.query(text, params as never);
    }) as TenantWriteTx['query'],
  });
  return {
    ...real,
    commitChange: <T>(db: TenantDb, change: Change<T>) =>
      real.commitChange(db, {
        ...change,
        authorize: (tx: TenantWriteTx) => change.authorize(counting(tx)),
        validate: (tx: TenantWriteTx) => change.validate(counting(tx)),
        apply: (tx: TenantWriteTx) => change.apply(counting(tx)),
      }),
  };
});
/** Runs `fn` and answers how many statements it sent, and how many of them read entities. */
async function statementsOf(fn: () => Promise<unknown>) {
  sent.texts = [];
  await fn();
  return {
    all: sent.texts.length,
    entities: sent.texts.filter((t) => t.includes('tenant.legal_entities')).length,
  };
}

/** Two `legalEntity` fields per type, fixed for the run: `company` (indexed) and `payer`. */
const IDS = {
  json: { company: newId(), payer: newId() },
  table: { company: newId(), payer: newId() },
};
interface Options {
  company?: Partial<FieldDef>;
  payer?: Partial<FieldDef>;
  /** Members added to sample fields, by key. */
  sample?: Record<string, Partial<FieldDef>>;
}
const REQUIRED = { required: true } as const;
const defaultOf = (formula: string) => ({ defaultValue: { formula } });

/**
 * The sample schema, without `indexed` flags, plus the two fields on each type. On table storage
 * `company` is kept in the typed column `c_uuid` (the sample field that had it keeps its values in
 * the JSON column) and `payer` in the JSON column, so both places of a value are covered.
 */
function schemaWith(options: Options): SchemaView {
  return {
    types: sampleSchema().types.map((t) => ({
      ...t,
      fields: [
        ...t.fields.map(({ indexed: _indexed, column, ...f }) => ({
          ...f,
          ...(column === undefined || column === UNIT_COLUMN ? {} : { column }),
          ...options.sample?.[f.key],
        })),
        {
          id: IDS[t.storage].company,
          key: 'company',
          type: 'legalEntity' as const,
          indexed: true,
          ...(t.storage === 'table' ? { column: UNIT_COLUMN } : {}),
          ...options.company,
        },
        {
          id: IDS[t.storage].payer,
          key: 'payer',
          type: 'legalEntity' as const,
          ...options.payer,
        },
      ],
    })),
  };
}

/** A new legal entity of `tenant`; its id. */
async function entityIn(
  tenant: TestTenant,
  code: string,
  more: { isDefault?: boolean; archived?: boolean } = {},
): Promise<string> {
  const id = newId();
  await asOwner(
    tenant,
    `insert into tenant.legal_entities
       (tenant_id, id, code, name, base_currency, is_default, archived_at)
     values ($1::uuid, $2::uuid, $3, $3, 'EUR', $4, case when $5 then now() end)`,
    [tenant.tenantId, id, code, more.isDefault === true, more.archived === true],
  );
  return id;
}
const archive = (tenant: TestTenant, id: string) =>
  asOwner(tenant, 'update tenant.legal_entities set archived_at = now() where id = $1::uuid', [id]);
/** Makes `id` the default entity of `tenant`, or leaves it without one (`null`). */
async function makeDefault(tenant: TestTenant, id: string | null): Promise<void> {
  await asOwner(tenant, 'update tenant.legal_entities set is_default = false where is_default');
  if (id === null) return;
  await asOwner(tenant, 'update tenant.legal_entities set is_default = true where id = $1::uuid', [
    id,
  ]);
}

/** The `[path, code]` pairs of a `ValidationError`; anything else as it is. */
const issuesOf = (e: unknown) =>
  e instanceof ValidationError ? e.issues.map(({ path, code }) => [path, code]) : e;

describe.each(STORAGES)('legalEntity values in a save on %s storage', (storage) => {
  const { company: COMPANY, payer: PAYER } = IDS[storage];
  const ACTOR = newId();
  const tenants: TestTenant[] = [];
  afterEach(async () => {
    for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
  });

  /** A tenant with the default entity `main`, the live `second` and the archived `old`. */
  const world = async (options: Options = {}, placement?: 'shared') => {
    const tenant = await createTestTenant({ placement });
    tenants.push(tenant);
    const main = await entityIn(tenant, 'MAIN', { isDefault: true });
    const second = await entityIn(tenant, 'SECOND');
    const old = await entityIn(tenant, 'OLD', { archived: true });
    const schema = schemaWith(options);
    const type = typeIn(schema, storage);
    const idOf = (key: string) => type.fields.find((f) => f.key === key)?.id as string;
    const db = getTenantDb(tenant.tenantId);
    /** The store under `systemPolicy()`, or as a role with `rule` on the type. */
    const as = (rule?: Partial<TypePolicy>, userId: string | null = ACTOR) => {
      const all = { allow: true };
      const policy: AccessPolicy = {
        types: {
          [type.id]: {
            read: all,
            create: all,
            update: all,
            delete: all,
            hidden: [],
            readonly: [],
            ...rule,
          },
        },
      };
      return createRecordStore({
        db,
        schema,
        policy: rule === undefined ? systemPolicy() : policy,
        actor: { userId, staffId: null, requestId: 'test.entity-save' },
        actorOrgUnitId: null,
      });
    };
    const store = as();
    return {
      tenant,
      db,
      type,
      as,
      store,
      main,
      second,
      old,
      TEXT: idOf('text'),
      NUMBER: idOf('number'),
      USER: idOf('user'),
      /** The two values as stored, whoever may see them. */
      stored: async (id: string) => {
        const values = (await store.get(type.id, id))?.values ?? {};
        return { company: values[COMPANY], payer: values[PAYER] };
      },
      count: async () =>
        (await store.totals({ typeId: type.id, measures: [{ fn: 'count' }] })).groups[0]
          ?.values[0] as number,
      create: (values: Record<string, unknown>, with_ = store) =>
        with_.create(type.id, { values } as CreateInput),
      refused: (values: Record<string, unknown>, with_ = store) =>
        errorOf(() => with_.create(type.id, { values } as CreateInput)),
    };
  };

  describe('the default fill', () => {
    it('fills a required field that is absent, null or blank, and keeps a sent value', async () => {
      const w = await world({ company: REQUIRED, payer: REQUIRED });
      for (const values of [{}, { [COMPANY]: null }, { [COMPANY]: '' }, { [COMPANY]: '  ' }]) {
        const row = await w.create({ ...values, [PAYER]: w.second });
        expect(row.values[COMPANY], JSON.stringify(values)).toBe(w.main);
        expect(row.values[PAYER]).toBe(w.second);
        expect(await w.stored(row.id)).toEqual({ company: w.main, payer: w.second });
      }
      // Both fields empty: both get it.
      const both = await w.create({});
      expect(await w.stored(both.id)).toEqual({ company: w.main, payer: w.main });
    });

    it('does not fill a field that is not required', async () => {
      const w = await world({ company: REQUIRED });
      const row = await w.create({ [PAYER]: null });
      expect(await w.stored(row.id)).toEqual({ company: w.main, payer: undefined });
    });

    it('fills with the default entity of the moment; earlier records keep theirs', async () => {
      const w = await world({ company: REQUIRED });
      const before = await w.create({});
      await makeDefault(w.tenant, w.second);
      const after = await w.create({});
      expect((await w.stored(before.id)).company).toBe(w.main);
      expect((await w.stored(after.id)).company).toBe(w.second);
    });

    it('never fills on update, where clearing a required field stays refused', async () => {
      const w = await world();
      const row = await w.create({ [w.TEXT]: 'none' });
      const strict = createRecordStore({
        db: w.db,
        schema: schemaWith({ company: REQUIRED }),
        policy: systemPolicy(),
        actor: { userId: ACTOR, staffId: null, requestId: 'test.entity-save' },
      });
      // The field became required after the record was made: an update leaves it empty.
      const next = await strict.update(w.type.id, row.id, {
        expectedVersion: row.version,
        values: { [w.TEXT]: 'still none' },
      });
      expect(next.values).not.toHaveProperty(COMPANY);
      for (const value of [null, '']) {
        const e = await errorOf(() =>
          strict.update(w.type.id, row.id, {
            expectedVersion: next.version,
            values: { [COMPANY]: value },
          }),
        );
        expect(issuesOf(e)).toEqual([[COMPANY, 'required']]);
      }
      expect((await w.stored(row.id)).company).toBeUndefined();
    });

    it('is `required` without a default entity, with the other issues', async () => {
      const w = await world({ company: REQUIRED });
      await makeDefault(w.tenant, null);
      expect(issuesOf(await w.refused({}))).toEqual([[COMPANY, 'required']]);
      expect(issuesOf(await w.refused({ [COMPANY]: null, [w.NUMBER]: 'x' }))).toEqual([
        [COMPANY, 'required'],
        [w.NUMBER, 'invalid_type'],
      ]);
      expect(await w.count()).toBe(0);
      // A sent value needs no default entity.
      expect((await w.create({ [COMPANY]: w.second })).values[COMPANY]).toBe(w.second);
    });

    it('is in the audit row, the history and the index entry of the create', async () => {
      // Only a type of the shared record table has entries in the record index.
      const w = await world({ company: REQUIRED }, 'shared');
      const row = await w.create({ [w.TEXT]: 'audited' });
      const [audit] = await asOwner<{ detail: { changes: Record<string, unknown> } }>(
        w.tenant,
        `select detail from tenant.audit_log where object_id = $1 and action = 'record.create'`,
        [row.id],
      );
      expect(audit?.detail.changes).toEqual({
        [w.TEXT]: [null, 'audited'],
        [COMPANY]: [null, w.main],
      });
      const { entries } = await w.store.history(w.type.id, row.id);
      expect(entries[0]?.changes[COMPANY]).toEqual([null, w.main]);
      const { index } = await recordTablesOf(w.db);
      const indexed = await asOwner<{ v_id: string }>(
        w.tenant,
        `select i.v_id::text as v_id from ${index} i
          where i.record_id = $1::uuid and i.field_id = $2::uuid`,
        [row.id, COMPANY],
      );
      expect(indexed).toEqual([{ v_id: w.main }]);
    });

    it('is on the row the create condition is judged on', async () => {
      const w = await world({ company: REQUIRED });
      const when = (entity: string) =>
        w.as({
          create: {
            allow: true,
            when: { v: 1, root: { op: 'eq', left: { field: COMPANY }, right: { value: entity } } },
          },
        });
      const row = await w.create({}, when(w.main));
      expect(row.values[COMPANY]).toBe(w.main);
      expect(await w.refused({}, when(w.second))).toBeInstanceOf(ForbiddenError);
      expect(await w.count()).toBe(1);
    });
  });

  describe.each(['readonly', 'hidden'] as const)('a required field that is %s', (mode) => {
    it('gets the default entity, whatever the caller sent for it', async () => {
      const w = await world({ company: REQUIRED });
      const role = w.as({ [mode]: [COMPANY] });
      for (const value of [undefined, null, w.second, w.old, newId(), 'junk', 7]) {
        const row = await w.create(value === undefined ? {} : { [COMPANY]: value }, role);
        expect((await w.stored(row.id)).company, String(value)).toBe(w.main);
        // The creator sees a read-only field, never a hidden one.
        if (mode === 'readonly') expect(row.values[COMPANY]).toBe(w.main);
        else expect(row.values).not.toHaveProperty(COMPANY);
      }
    });

    it('refuses with ForbiddenError without a default entity, before any validation', async () => {
      const w = await world({ company: REQUIRED });
      await makeDefault(w.tenant, null);
      const role = w.as({ [mode]: [COMPANY] });
      expect(await w.refused({}, role)).toBeInstanceOf(ForbiddenError);
      expect(await w.refused({ [COMPANY]: w.second }, role)).toBeInstanceOf(ForbiddenError);
      expect(await w.refused({ [w.NUMBER]: 'no number', nothing: 1 }, role)).toBeInstanceOf(
        ForbiddenError,
      );
      expect(await w.count()).toBe(0);
    });

    it('still refuses when the field has a default formula, or another such field is required', async () => {
      // The formula reads `user`, which the caller sends: it would let the caller choose.
      const chosen = await world({ company: { ...REQUIRED, ...defaultOf('user') } });
      const role = chosen.as({ [mode]: [COMPANY] });
      expect(await chosen.refused({ [chosen.USER]: chosen.second }, role)).toBeInstanceOf(
        ForbiddenError,
      );
      expect(await chosen.refused({}, role)).toBeInstanceOf(ForbiddenError);
      const other = await world({ company: REQUIRED, sample: { number: REQUIRED } });
      const both = other.as({ [mode]: [COMPANY, other.NUMBER] });
      expect(await other.refused({ [other.NUMBER]: 1 }, both)).toBeInstanceOf(ForbiddenError);
      expect((await chosen.count()) + (await other.count())).toBe(0);
    });

    it('drops a default formula’s person or archived id, without an issue', async () => {
      const w = await world({
        company: defaultOf('CURRENT_USER()'),
        payer: defaultOf('user'),
      });
      const role = w.as({ [mode]: [COMPANY, PAYER] });
      for (const user of [w.old, newId()]) {
        const row = await w.create({ [w.TEXT]: 'dropped', [w.USER]: user }, role);
        expect(row.values[w.TEXT]).toBe('dropped');
        expect(await w.stored(row.id)).toEqual({ company: undefined, payer: undefined });
      }
      // Nor does the answer name the field when the formula gives text that is no id: the caller
      // hears of the value they sent, and of nothing else.
      expect(issuesOf(await w.refused({ [w.USER]: 'no id' }, role))).toEqual([
        [w.USER, 'invalid_format'],
      ]);
      // A formula that gives a live entity is a default as any other.
      const good = await w.create({ [w.USER]: w.second }, role);
      expect(await w.stored(good.id)).toEqual({ company: undefined, payer: w.second });
    });

    it('leaves the stored value on update, whatever was sent', async () => {
      const w = await world();
      const row = await w.create({ [COMPANY]: w.second });
      const role = w.as({ [mode]: [COMPANY] });
      for (const [i, value] of [w.old, newId(), null].entries()) {
        await role.update(w.type.id, row.id, {
          expectedVersion: row.version + i,
          values: { [COMPANY]: value },
        });
      }
      expect((await w.stored(row.id)).company).toBe(w.second);
    });
  });

  it('refuses the id of a default formula in a field the creator may write', async () => {
    const w = await world({ company: defaultOf('CURRENT_USER()'), payer: defaultOf('user') });
    // One field may be written, the other not: the issue names the first only.
    const role = w.as({ hidden: [PAYER] });
    expect(issuesOf(await w.refused({ [w.USER]: w.old }, role))).toEqual([
      [COMPANY, 'unknown_entity'],
    ]);
    expect(issuesOf(await w.refused({ [w.USER]: w.old }))).toEqual([
      [COMPANY, 'unknown_entity'],
      [PAYER, 'archived_entity'],
    ]);
    expect(await w.count()).toBe(0);
  });

  it('refuses the create when the entity given to a locked required field is gone at the check', async () => {
    const w = await world({ company: REQUIRED });
    const check = (locked: string[]) =>
      errorOf(() =>
        commitChange(w.db, {
          actor: { userId: ACTOR, staffId: null, requestId: 'test.entity-save' },
          action: 'test.entity-check',
          object: { kind: 'record', id: newId() },
          authorize: async () => {},
          validate: async (tx) => {
            const values = { [COMPANY]: w.old };
            await checkEntityValues(tx, w.type, values, undefined, new Set(locked));
          },
          apply: async () => {},
          audit: () => ({}),
          events: () => [],
        }),
      );
    expect(await check([COMPANY])).toBeInstanceOf(ForbiddenError);
    expect(issuesOf(await check([]))).toEqual([[COMPANY, 'archived_entity']]);
  });

  describe('the check', () => {
    it('refuses unknown and archived entities on create, one issue per field', async () => {
      const w = await world();
      const cases: [Record<string, unknown>, [string, string][]][] = [
        [{ [COMPANY]: newId() }, [[COMPANY, 'unknown_entity']]],
        [{ [COMPANY]: w.old }, [[COMPANY, 'archived_entity']]],
        [{ [COMPANY]: w.main, [PAYER]: w.old }, [[PAYER, 'archived_entity']]],
        [
          { [PAYER]: newId(), [COMPANY]: w.old },
          [
            [COMPANY, 'archived_entity'],
            [PAYER, 'unknown_entity'],
          ],
        ],
      ];
      for (const [values, issues] of cases) {
        expect(issuesOf(await w.refused(values))).toEqual(issues);
      }
      expect(await w.count()).toBe(0);
      const row = await w.create({ [COMPANY]: w.main.toUpperCase(), [PAYER]: w.second });
      expect(await w.stored(row.id)).toEqual({ company: w.main, payer: w.second });
    });

    it('answers another tenant’s entity exactly as a random id, on create and update', async () => {
      const w = await world();
      const other = await world();
      const row = await w.create({ [COMPANY]: w.main });
      const update = (id: string) =>
        errorOf(() =>
          w.store.update(w.type.id, row.id, {
            expectedVersion: row.version,
            values: { [COMPANY]: id },
          }),
        );
      const plain = (e: unknown) => {
        const { name, message, issues } = e as ValidationError;
        return { name, message, issues };
      };
      for (const attempt of [(id: string) => w.refused({ [COMPANY]: id }), update]) {
        const random = await attempt(newId());
        expect(issuesOf(random)).toEqual([[COMPANY, 'unknown_entity']]);
        // The default, a live and an archived entity of the other tenant.
        for (const id of [other.main, other.second, other.old]) {
          const foreign = await attempt(id);
          expect(foreign).toBeInstanceOf(ValidationError);
          expect(plain(foreign)).toEqual(plain(random));
          expect(JSON.stringify(plain(foreign))).not.toContain(id);
        }
      }
      expect((await w.store.get(w.type.id, row.id))?.version).toBe(row.version);
      expect(await w.count()).toBe(1);
    });

    it('checks a changed value on update and keeps one that stays, archived or not', async () => {
      const w = await world();
      let row = await w.create({ [w.TEXT]: 'kept', [COMPANY]: w.second });
      await archive(w.tenant, w.second);
      const save = async (values: Record<string, string | null>) => {
        row = await w.store.update(w.type.id, row.id, { expectedVersion: row.version, values });
        return row.values[COMPANY];
      };
      // Another field changes, then the same value is sent again: no change, so no check.
      expect(await save({ [w.TEXT]: 'kept, edited' })).toBe(w.second);
      expect(await save({ [COMPANY]: w.second.toUpperCase() })).toBe(w.second);
      // The same archived entity newly set in the other field is refused.
      for (const [values, issue] of [
        [{ [PAYER]: w.second }, [PAYER, 'archived_entity']],
        [{ [COMPANY]: w.old }, [COMPANY, 'archived_entity']],
        [{ [COMPANY]: newId() }, [COMPANY, 'unknown_entity']],
      ] as const) {
        expect(issuesOf(await errorOf(() => save(values)))).toEqual([issue]);
      }
      expect((await w.store.get(w.type.id, row.id))?.version).toBe(row.version);
      expect(await save({ [COMPANY]: w.main })).toBe(w.main);
      expect(await save({ [COMPANY]: null })).toBeUndefined();
    });

    it('holds for a merged and for a repeated save', async () => {
      const w = await world({ company: REQUIRED });
      const commandId = newId();
      const input = { values: { [w.TEXT]: 'once' }, commandId };
      const v1 = await w.store.create(w.type.id, input);
      await makeDefault(w.tenant, w.second);
      // Sent again: the first answer, not a second record with the new default.
      const again = await w.store.create(w.type.id, input);
      expect([again.id, again.values[COMPANY]]).toEqual([v1.id, w.main]);
      expect(await w.count()).toBe(1);
      const v2 = await w.store.update(w.type.id, v1.id, {
        expectedVersion: v1.version,
        values: { [w.TEXT]: 'twice' },
      });
      // Based on version 1, no field in common with version 2: merged, once the entity is good.
      const merge = (entity: string) =>
        w.store.update(w.type.id, v1.id, {
          expectedVersion: v1.version,
          values: { [PAYER]: entity },
        });
      expect(issuesOf(await errorOf(() => merge(w.old)))).toEqual([[PAYER, 'archived_entity']]);
      expect(issuesOf(await errorOf(() => merge(newId())))).toEqual([[PAYER, 'unknown_entity']]);
      const merged = await merge(w.second);
      expect(merged.version).toBe(v2.version + 1);
      expect(merged.values).toMatchObject({ [w.TEXT]: 'twice', [PAYER]: w.second });
    });
  });

  describe('the statements of a save', () => {
    /**
     * One write of the sample types without indexed, unique, numbered or attachment fields, with
     * `systemPolicy()` and no `commandId`: the literals of org-unit-field/statements.test.ts.
     */
    const BEFORE = { create: 4, update: 5 } as const;

    it('a type without the field sends as many as before, and none about entities', async () => {
      // `BEFORE` was counted on the shared record table, with the writes of its index entries.
      const w = await world({}, 'shared');
      const plain: SchemaView = {
        types: sampleSchema().types.map((t) => ({
          ...t,
          fields: t.fields.map(({ indexed: _indexed, ...f }) => f),
        })),
      };
      const type = typeIn(plain, storage) as RecordTypeDef;
      const store = createRecordStore({
        db: w.db,
        schema: plain,
        policy: systemPolicy(),
        actor: { userId: ACTOR, staffId: null, requestId: 'test.entity-save' },
      });
      let id = '';
      const create = async () => {
        id = (await store.create(type.id, { values: { [w.TEXT]: 'counted' } })).id;
      };
      expect(await statementsOf(create)).toEqual({ all: BEFORE.create, entities: 0 });
      expect(
        await statementsOf(() =>
          store.update(type.id, id, { expectedVersion: 1, values: { [w.TEXT]: 'again' } }),
        ),
      ).toEqual({ all: BEFORE.update, entities: 0 });
    });

    it('a type with the field reads entities only for a value, and the default at most once', async () => {
      const optional = await world();
      const entitiesFor = async (fn: () => Promise<unknown>) => (await statementsOf(fn)).entities;
      expect(await entitiesFor(() => optional.create({ [optional.TEXT]: 'no value' }))).toBe(0);
      expect(
        await entitiesFor(() =>
          optional.create({ [COMPANY]: optional.main, [PAYER]: optional.second }),
        ),
      ).toBe(1);
      const row = await optional.create({ [COMPANY]: optional.main });
      expect(
        await entitiesFor(() =>
          optional.store.update(optional.type.id, row.id, {
            expectedVersion: row.version,
            values: { [COMPANY]: optional.main, [PAYER]: null },
          }),
        ),
      ).toBe(0);
      // Two fields to fill, one of them locked: one read of the default, one check.
      const required = await world({ company: REQUIRED, payer: REQUIRED });
      expect(await entitiesFor(() => required.create({}))).toBe(2);
      const role = required.as({ hidden: [COMPANY] });
      expect(await entitiesFor(() => required.create({}, role))).toBe(2);
    });
  });
});
