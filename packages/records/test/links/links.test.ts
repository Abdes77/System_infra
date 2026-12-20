// Links kept by the store, and the `block` delete rule (step T03S06; docs/contracts/records.md
// §6.10, §6.11, permissions.md §4.3; design part 03, D7 and D9). Every `reference` and
// `multiReference` value has one `tenant.record_links` row per pointed-at id, written in the
// save's transaction with the writer's tenant id; a field with `onDelete: 'block'` refuses the
// delete of a record a live record points at, after the version check and whoever may see the
// pointing record. On both storage settings: the pointing record is of the `json` or the `table`
// sample type; the target is always of the `json` sample type.
import {
  type Actor,
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  ConflictError,
  createRecordStore,
  type FieldDef,
  NotFoundError,
  type RecordStore,
  type RecordTypeDef,
  ReferencedError,
  type SchemaView,
  type TypePolicy,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { insertRawRecord, sampleSchema } from '../../src/testing.ts';

const STORAGES = ['json', 'table'] as const;
const USER = newId();
const OTHER_USER = newId();

const base = sampleSchema();
const typeIn = (schema: SchemaView, storage: 'json' | 'table'): RecordTypeDef => {
  const found = schema.types.find((t) => t.storage === storage);
  if (!found) throw new Error(`no ${storage} sample type`);
  return found;
};
/** The target of every link field: the `json` sample type. */
const TARGET_ID = typeIn(base, 'json').id;
/** The fields added to each sample type, with their ids per type. */
const ADDED = {
  json: { many: newId(), blocker: newId(), blockers: newId() },
  table: { many: newId(), blocker: newId(), blockers: newId() },
};
/**
 * The sample schema with three link fields more on each type, all pointing at the `json` type:
 * `many` (`multiReference`, no rule), `blocker` (`reference`) and `blockers` (`multiReference`),
 * both with `onDelete: 'block'` unless `block` is false. The sample `reference` field has no rule.
 */
const linkSchema = (block = true): SchemaView => ({
  types: base.types.map((t) => {
    const ids = ADDED[t.storage];
    const rule: Partial<FieldDef> = block ? { onDelete: 'block' } : {};
    const extra: FieldDef[] = [
      { id: ids.many, key: 'many', type: 'multiReference', targetTypeId: TARGET_ID },
      { id: ids.blocker, key: 'blocker', type: 'reference', targetTypeId: TARGET_ID, ...rule },
      {
        id: ids.blockers,
        key: 'blockers',
        type: 'multiReference',
        targetTypeId: TARGET_ID,
        ...rule,
      },
    ];
    return { ...t, fields: [...t.fields, ...extra] };
  }),
});

const errorOf = (fn: () => Promise<unknown>): Promise<unknown> =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );

interface LinkRow {
  tenant_id: string;
  from_type_id: string;
  from_record_id: string;
  field_id: string;
  to_record_id: string;
}

describe.each(STORAGES)('links of a record on %s storage', (storage) => {
  let tenant: TestTenant;
  let other: TestTenant;
  let db: TenantDb;
  const schema = linkSchema();
  /** The type of the pointing records. */
  const type = typeIn(schema, storage);
  const target = typeIn(schema, 'json');
  const table = typeIn(schema, 'table');

  const f = (t: RecordTypeDef, key: string): string => {
    const field = t.fields.find((x) => x.key === key);
    if (!field) throw new Error(`no field ${key}`);
    return field.id;
  };
  const byId = (t: RecordTypeDef, values: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(values).map(([k, v]) => [f(t, k), v])) as never;
  const rule = (over: Partial<TypePolicy> = {}): TypePolicy => ({
    read: { allow: true },
    create: { allow: true },
    update: { allow: true },
    delete: { allow: true },
    hidden: [],
    readonly: [],
    ...over,
  });
  const store = (
    policy: AccessPolicy = systemPolicy(),
    actor: Partial<Actor> = {},
    s: SchemaView = schema,
    d: TenantDb = db,
  ): RecordStore =>
    createRecordStore({
      db: d,
      schema: s,
      policy,
      actor: { userId: USER, staffId: null, requestId: 'test.links', ...actor },
    });
  /** Runs `sql` in the tenant `tenantId` as the table owner would, under its row security. */
  const asOwner = <T>(tenantId: string, sql: string, params: unknown[] = []): Promise<T[]> =>
    withConn('admin', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = await c.query<T & Record<string, unknown>>(sql, params);
      await c.query('commit');
      return rows as T[];
    });
  /** The link rows from record `id`, as seen in the tenant `tenantId`. */
  const linksFrom = (id: string, tenantId = tenant.tenantId): Promise<LinkRow[]> =>
    asOwner<LinkRow>(
      tenantId,
      `select tenant_id::text, from_type_id::text, from_record_id::text, field_id::text,
              to_record_id::text
       from tenant.record_links where from_record_id = $1::uuid
       order by field_id, to_record_id`,
      [id],
    );
  /** The link rows as `[field key, to id]` pairs, sorted. */
  const pairs = async (id: string): Promise<string[][]> => {
    const keyOf = new Map(type.fields.map((x) => [x.id, x.key]));
    const rows = await linksFrom(id);
    return rows.map((r) => [keyOf.get(r.field_id) ?? r.field_id, r.to_record_id]).sort();
  };
  const sorted = (list: string[][]) => [...list].sort();
  /** A new record of the target type. */
  const newTarget = async (text = 'target') =>
    store().create(target.id, { values: byId(target, { text }) });

  beforeAll(async () => {
    tenant = await createTestTenant();
    other = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
    await purgeTenant(other.tenantId);
  });

  it('create writes one row per pointed-at id of every reference and multiReference field', async () => {
    const [a, b, c, d] = await Promise.all([newTarget(), newTarget(), newTarget(), newTarget()]);
    const ids = [a, b, c, d].map((r) => (r as { id: string }).id) as [
      string,
      string,
      string,
      string,
    ];
    const made = await store().create(type.id, {
      values: byId(type, {
        text: 'Pointer',
        reference: ids[0],
        many: [ids[1], ids[2], ids[3]],
        blocker: ids[0],
      }),
    });
    expect(await pairs(made.id)).toEqual(
      sorted([
        ['reference', ids[0]],
        ['many', ids[1]],
        ['many', ids[2]],
        ['many', ids[3]],
        ['blocker', ids[0]],
      ]),
    );
    for (const row of await linksFrom(made.id)) {
      expect(row).toMatchObject({
        tenant_id: tenant.tenantId,
        from_type_id: type.id,
        from_record_id: made.id,
      });
    }
    // A record without reference values has no rows.
    const plain = await store().create(type.id, { values: byId(type, { text: 'Plain' }) });
    expect(await linksFrom(plain.id)).toEqual([]);
  });

  it('update adds and removes rows as ids enter and leave the value; other fields keep theirs', async () => {
    const t = await Promise.all([1, 2, 3, 4, 5].map(() => newTarget()));
    const [a, b, c, d, e] = t.map((r) => r.id) as [string, string, string, string, string];
    const s = store();
    const made = await s.create(type.id, {
      values: byId(type, { reference: a, many: [a, b, c], blockers: [d] }),
    });
    await s.update(type.id, made.id, {
      expectedVersion: 1,
      values: byId(type, { reference: e, many: [c, d, b] }),
    });
    expect(await pairs(made.id)).toEqual(
      sorted([
        ['reference', e],
        ['many', b],
        ['many', c],
        ['many', d],
        ['blockers', d],
      ]),
    );
    // An update that changes no link value leaves the rows as they are; clearing removes them.
    await s.update(type.id, made.id, { expectedVersion: 2, values: byId(type, { text: 'x' }) });
    await s.update(type.id, made.id, {
      expectedVersion: 3,
      values: byId(type, { many: null, blockers: [a, e] }),
    });
    expect(await pairs(made.id)).toEqual(
      sorted([
        ['reference', e],
        ['blockers', a],
        ['blockers', e],
      ]),
    );
  });

  it('a merged update keeps the rows of both saves', async () => {
    const [a, b, c] = (await Promise.all([newTarget(), newTarget(), newTarget()])).map((r) => r.id);
    const s = store();
    const made = await s.create(type.id, { values: byId(type, { many: [a], reference: a }) });
    await s.update(type.id, made.id, { expectedVersion: 1, values: byId(type, { reference: b }) });
    // Based on version 1, changing another field: merged onto version 2.
    const merged = await s.update(type.id, made.id, {
      expectedVersion: 1,
      values: byId(type, { many: [b, c] }),
    });
    expect(merged.version).toBe(3);
    expect(await pairs(made.id)).toEqual(
      sorted([
        ['reference', b as string],
        ['many', b as string],
        ['many', c as string],
      ]),
    );
  });

  it('a refused save writes no row', async () => {
    const a = (await newTarget()).id;
    const id = newId();
    const strict = store({
      types: {
        [type.id]: rule({
          create: {
            allow: true,
            when: {
              v: 1,
              root: { op: 'eq', left: { field: f(type, 'text') }, right: { value: 'ok' } },
            },
          },
        }),
      },
    });
    const refused = await errorOf(() =>
      strict.create(type.id, { id, values: byId(type, { text: 'no', many: [a] }) }),
    );
    expect(refused).toBeInstanceOf(ForbiddenError);
    expect(await linksFrom(id)).toEqual([]);
  });

  it('remove releases the rows of the deleted record; rows that point at it stay', async () => {
    const [a, b] = (await Promise.all([newTarget(), newTarget()])).map((r) => r.id);
    const s = store();
    const made = await s.create(type.id, { values: byId(type, { many: [a, b], reference: a }) });
    // The target of a value is not checked, so `many` may name a record of this type too.
    const pointer = await s.create(type.id, { values: byId(type, { many: [made.id] }) });
    await s.remove(type.id, made.id, { expectedVersion: 1 });
    expect(await linksFrom(made.id)).toEqual([]);
    // `many` has no `block`: the delete passed, and the value and row pointing at it stay.
    expect(await pairs(pointer.id)).toEqual([['many', made.id]]);
    expect((await s.get(type.id, pointer.id))?.values[f(type, 'many')]).toEqual([made.id]);
  });

  it('a link row only ever carries the writer tenant id, also for an id of another tenant', async () => {
    const theirs = await store(systemPolicy(), {}, schema, getTenantDb(other.tenantId)).create(
      target.id,
      { values: byId(target, { text: 'Theirs' }) },
    );
    const made = await store().create(type.id, {
      values: byId(type, { reference: theirs.id, blockers: [theirs.id] }),
    });
    const rows = await linksFrom(made.id);
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.tenant_id).toBe(tenant.tenantId);
    // Seen from the other tenant there is no row: neither from the record nor to theirs.
    expect(await linksFrom(made.id, other.tenantId)).toEqual([]);
    const toTheirs = await asOwner(
      other.tenantId,
      'select 1 from tenant.record_links where to_record_id = $1::uuid',
      [theirs.id],
    );
    expect(toTheirs).toEqual([]);
    // Their record is not blocked by a row of this tenant.
    const mine = store(systemPolicy(), {}, schema, getTenantDb(other.tenantId));
    await mine.remove(target.id, theirs.id, { expectedVersion: 1 });
  });

  it('block refuses the delete with ReferencedError: nothing is written', async () => {
    for (const key of ['blocker', 'blockers'] as const) {
      const t = await newTarget();
      const s = store();
      const pointer = await s.create(type.id, {
        values: byId(type, { [key]: key === 'blocker' ? t.id : [newId(), t.id] }),
      });
      const refused = await errorOf(() => s.remove(target.id, t.id, { expectedVersion: 1 }));
      expect(refused).toBeInstanceOf(ReferencedError);
      expect((refused as ReferencedError).code).toBe('REFERENCED');
      // No members besides the message (and the code and name every store error has).
      expect(Object.keys(refused as object).sort()).toEqual(['code', 'name']);
      const still = await s.get(target.id, t.id);
      expect(still).toMatchObject({ id: t.id, version: 1 });
      const versions = await asOwner<{ version: number }>(
        tenant.tenantId,
        'select version from tenant.record_versions where record_id = $1::uuid',
        [t.id],
      );
      expect(versions).toEqual([{ version: 1 }]);
      const audits = await asOwner(
        tenant.tenantId,
        `select 1 from tenant.audit_log where object_id = $1 and action = 'record.delete'`,
        [t.id],
      );
      expect(audits).toEqual([]);
      expect(await linksFrom(pointer.id)).not.toEqual([]);
    }
  });

  it('refusals of remove come in order: not found, forbidden, validation, version, then referenced', async () => {
    const t = await newTarget();
    await store().create(type.id, { values: byId(type, { blocker: t.id }) });
    const s = store();
    expect(
      await errorOf(() => s.remove(target.id, newId(), { expectedVersion: 1 })),
    ).toBeInstanceOf(NotFoundError);
    const noDelete = store({ types: { [target.id]: rule({ delete: { allow: false } }) } });
    expect(
      await errorOf(() => noDelete.remove(target.id, t.id, { expectedVersion: 1 })),
    ).toBeInstanceOf(ForbiddenError);
    const invalid = await errorOf(() => s.remove(target.id, t.id, { expectedVersion: 0 }));
    expect(invalid).toBeInstanceOf(ValidationError);
    const stale = await errorOf(() => s.remove(target.id, t.id, { expectedVersion: 2 }));
    expect(stale).toBeInstanceOf(ConflictError);
    expect(stale).not.toBeInstanceOf(ReferencedError);
    expect(await errorOf(() => s.remove(target.id, t.id, { expectedVersion: 1 }))).toBeInstanceOf(
      ReferencedError,
    );
  });

  it('block refuses also when the caller cannot read the pointing record, and names nothing of it', async () => {
    const shown = {
      allow: true,
      when: {
        v: 1,
        root: { op: 'eq', left: { field: f(target, 'text') }, right: { value: 'shown' } },
      },
    };
    const t = await newTarget('shown');
    const pointer = await store().create(type.id, {
      values: byId(type, { text: 'secret', blocker: t.id }),
    });
    // On the json type the read rule hides the pointing record; on the table type it is not
    // readable at all.
    const policy: AccessPolicy = {
      types: {
        [target.id]: rule({ read: shown as never }),
        ...(type.id === target.id ? {} : { [type.id]: rule({ read: { allow: false } }) }),
      },
    };
    const caller = store(policy, { userId: OTHER_USER });
    if (type.id === target.id) {
      expect(await caller.get(type.id, pointer.id)).toBeNull();
    } else {
      expect(await errorOf(() => caller.get(type.id, pointer.id))).toBeInstanceOf(ForbiddenError);
    }
    const refused = await errorOf(() => caller.remove(target.id, t.id, { expectedVersion: 1 }));
    expect(refused).toBeInstanceOf(ReferencedError);
    const told = JSON.stringify({ ...(refused as object), message: (refused as Error).message });
    expect(told).not.toContain(pointer.id);
    expect(told).not.toContain('secret');
    expect(told).not.toContain(type.id);
    expect(told).not.toContain(f(type, 'blocker'));
  });

  it('a deleted pointing record does not block', async () => {
    const s = store();
    // Deleted through the store: its rows are released.
    const t1 = await newTarget();
    const p1 = await s.create(type.id, { values: byId(type, { blocker: t1.id }) });
    await s.remove(type.id, p1.id, { expectedVersion: 1 });
    await s.remove(target.id, t1.id, { expectedVersion: 1 });
    // A row whose pointing record is deleted (written without the store) does not count either.
    const t2 = await newTarget();
    const gone = await insertRawRecord(db, type.id, byId(type, { blocker: t2.id }), {
      schema,
      deletedAt: new Date().toISOString(),
    });
    await asOwner(
      tenant.tenantId,
      `insert into tenant.record_links (tenant_id, from_type_id, from_record_id, field_id, to_record_id)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid)`,
      [tenant.tenantId, type.id, gone.id, f(type, 'blocker'), t2.id],
    );
    await s.remove(target.id, t2.id, { expectedVersion: 1 });
    expect(await s.get(target.id, t2.id)).toBeNull();
  });

  it('a record that points at itself, or a block field of another target type, does not block', async () => {
    const s = store();
    if (type.id === target.id) {
      const self = await s.create(type.id, { values: byId(type, { text: 'self' }) });
      await s.update(type.id, self.id, {
        expectedVersion: 1,
        values: byId(type, { blocker: self.id }),
      });
      await s.remove(type.id, self.id, { expectedVersion: 2 });
    }
    // `blocker` points at the json type; a table record named in it is not protected by it.
    const elsewhere = await s.create(table.id, { values: byId(table, { text: 'elsewhere' }) });
    await s.create(type.id, { values: byId(type, { blocker: elsewhere.id }) });
    await s.remove(table.id, elsewhere.id, { expectedVersion: 1 });
  });

  it('a record of another type with the same id keeps its rows and blocks like any other', async () => {
    // A record id is unique within the table of its type only (records.md §6.8), so the rows
    // of a record are those of its type id and its record id (§1.8).
    const s = store();
    const twinType = storage === 'json' ? table : target;
    const t = await newTarget();
    const id = newId();
    await s.create(type.id, { id, values: byId(type, { blocker: t.id }) });
    await s.create(twinType.id, { id, values: byId(twinType, { many: [t.id] }) });
    await s.remove(twinType.id, id, { expectedVersion: 1 });
    // The delete of the twin released the twin's rows only.
    expect(await linksFrom(id)).toEqual([
      {
        tenant_id: tenant.tenantId,
        from_type_id: type.id,
        from_record_id: id,
        field_id: f(type, 'blocker'),
        to_record_id: t.id,
      },
    ]);
    expect(await errorOf(() => s.remove(target.id, t.id, { expectedVersion: 1 }))).toBeInstanceOf(
      ReferencedError,
    );
    if (type.id !== target.id) {
      // Only the record itself is left out of the check, not a record of another type that has
      // its id.
      const same = newId();
      await s.create(target.id, { id: same, values: byId(target, { text: 'same id' }) });
      await s.create(type.id, { id: same, values: byId(type, { blocker: same }) });
      expect(await errorOf(() => s.remove(target.id, same, { expectedVersion: 1 }))).toBeInstanceOf(
        ReferencedError,
      );
      await s.remove(type.id, same, { expectedVersion: 1 });
      await s.remove(target.id, same, { expectedVersion: 1 });
    }
  });

  it('without block the delete passes and the pointing values stay as they are', async () => {
    const loose = linkSchema(false);
    const s = store(systemPolicy(), {}, loose);
    const t = await newTarget();
    const pointer = await s.create(type.id, {
      values: byId(type, { reference: t.id, many: [t.id], blocker: t.id, blockers: [t.id] }),
    });
    await s.remove(target.id, t.id, { expectedVersion: 1 });
    const row = await s.get(type.id, pointer.id);
    expect(row?.values).toMatchObject(
      byId(type, { reference: t.id, many: [t.id], blocker: t.id, blockers: [t.id] }),
    );
    // No read returns link rows: the row has its values and system values only.
    expect(Object.keys(row?.values ?? {}).sort()).toEqual(
      ['reference', 'many', 'blocker', 'blockers'].map((k) => f(type, k)).sort(),
    );
    expect(await linksFrom(pointer.id)).toHaveLength(4);
  });
});
