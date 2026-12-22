// The record-store permission matrix of the schedule (docs/design/part-37.md 5; autobuild/SPEC.md
// Q37.31 and Q37.39; step TSCHS11; KPI K2 beside the frozen `../contract/matrix.test.ts`). The
// CRM template's booking type and its three roles (admin, sales, viewer) are read from
// `templates/crm/objects`, as a tenant on the template gets them; every case of
// `part-37-oracle.ts` runs through `buildAccessPolicy` and the record store on both storage
// settings: read (one record, and a list), create, and update and delete of an own booking and of
// another user's. Bookings of the user and of another user are made through a `systemPolicy()`
// store acting as that user (the store makes the actor the owner); the stored state is read
// through one, and a refused write must leave it as it was. Shaped as `part-36.test.ts`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { ForbiddenError, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import {
  createRecordStore,
  type Expr,
  type FieldDef,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
  type Values,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAccessPolicy, type RoleDef } from '../../src/index.ts';
import { actorOf, OTHER, STORAGES, USER } from '../contract/support.ts';
import {
  type Outcome37,
  type Part37Case,
  part37Cases,
  ROLE_KEYS,
  type RoleKey,
  TYPE_KEYS,
  type TypeKey,
} from './part-37-oracle.ts';

// ---------- the template's objects ----------

interface TemplateObject {
  id: string;
  kind: string;
  key: string;
  body: Record<string, unknown>;
}
const objectsDir = join(import.meta.dirname, '..', '..', '..', '..', 'templates', 'crm', 'objects');
const objectsOf = (file: string): TemplateObject[] =>
  (JSON.parse(readFileSync(join(objectsDir, file), 'utf8')) as { objects: TemplateObject[] })
    .objects;
const TEMPLATE: TemplateObject[] = objectsOf('schedule_booking.json');
const ROLE_OBJECTS = objectsOf('roles.json');

/** The CRM role of `key` as `buildAccessPolicy` takes it (the body embeds a `RoleDef`). */
function roleOf(key: RoleKey): RoleDef {
  const found = ROLE_OBJECTS.find((o) => o.kind === 'role' && o.key === key);
  if (!found) throw new Error(`the CRM template has no role ${key}`);
  const body = found.body as { grants: RoleDef['grants']; rules: RoleDef['rules'] };
  return { id: found.id, grants: body.grants, rules: body.rules };
}

/** On `table` storage these fields have a column of `tenant.rt_sample`; the rest is in `extra`. */
const COLUMNS: Record<string, string> = {
  'schedule_booking.title': 'c_text',
  'schedule_booking.starts_at': 'c_timestamptz',
};

/** The booking type of the template on one storage setting. */
function bookingSchema(storage: (typeof STORAGES)[number]): SchemaView {
  const types = TEMPLATE.filter((o) => o.kind === 'record_type').map((t): RecordTypeDef => {
    const fields = TEMPLATE.filter(
      (o) => o.kind === 'field' && (o.body as { typeId?: string }).typeId === t.id,
    ).map((f): FieldDef => {
      const b = f.body as {
        type: FieldDef['type'];
        required?: boolean;
        indexed?: boolean;
        options?: { id: string }[];
        targetTypeId?: string;
        onDelete?: FieldDef['onDelete'];
        unique?: boolean;
      };
      const column = COLUMNS[`${t.key}.${f.key}`];
      return {
        id: f.id,
        key: f.key,
        type: b.type,
        ...(b.required ? { required: true } : {}),
        ...(b.indexed ? { indexed: true } : {}),
        ...(b.options ? { options: b.options.map((o) => ({ id: o.id })) } : {}),
        ...(b.targetTypeId ? { targetTypeId: b.targetTypeId } : {}),
        ...(b.onDelete ? { onDelete: b.onDelete } : {}),
        ...(b.unique ? { unique: true } : {}),
        ...(storage === 'table' && column ? { column } : {}),
      };
    });
    return {
      id: t.id,
      key: t.key,
      storage,
      ...(storage === 'table' ? { table: 'rt_sample' } : {}),
      fields,
    };
  });
  return { types };
}

const typeKeyOf = (schema: SchemaView, key: TypeKey): RecordTypeDef => {
  const found = schema.types.find((t) => t.key === key);
  if (!found) throw new Error(`the CRM template has no type ${key}`);
  return found;
};
const fieldOf = (type: RecordTypeDef, key: string): string => {
  const found = type.fields.find((f) => f.key === key);
  if (!found) throw new Error(`${type.key} has no field ${key}`);
  return found.id;
};
/** The text field each case marks its booking with: the case finds its booking by it. */
const MARK_FIELD: Record<TypeKey, string> = { schedule_booking: 'title' };

/** The refusals the oracle names; any other error is thrown on. */
function refusal(e: unknown): 'not_found' | 'forbidden' {
  if (e instanceof NotFoundError) return 'not_found';
  if (e instanceof ForbiddenError) return 'forbidden';
  throw e;
}

it('the schedule matrix of part 37 has at least 40 cases on the three CRM roles and the booking type (Q37.39)', () => {
  const cases = part37Cases();
  expect(cases.length * STORAGES.length).toBeGreaterThanOrEqual(40);
  expect(new Set(cases.map((c) => c.role))).toEqual(new Set(ROLE_KEYS));
  expect(new Set(cases.map((c) => c.type))).toEqual(new Set(TYPE_KEYS));
  // The template has the three roles and the booking type the matrix runs.
  for (const role of ROLE_KEYS) expect(roleOf(role).id).toMatch(/^[0-9a-f-]{36}$/);
  expect(bookingSchema('json').types.map((t) => t.key)).toEqual([...TYPE_KEYS]);
});

describe.each(STORAGES)('permission matrix of part 37 (schedule) on %s storage', (storage) => {
  const schema = bookingSchema(storage);
  let tenant: TestTenant;
  let db: TenantDb;
  let n = 0;

  const sys = (actor = OTHER): RecordStore =>
    createRecordStore({ db, schema, policy: systemPolicy(), actor: actorOf(actor) });
  const as = (role: RoleKey): RecordStore =>
    createRecordStore({
      db,
      schema,
      policy: buildAccessPolicy([roleOf(role)], { id: USER }),
      actor: actorOf(USER),
    });

  /** Values of a new booking, marked with `mark`, an hour long `n` days ahead. */
  function valuesOf(type: TypeKey, mark: string): Values {
    const t = typeKeyOf(schema, type);
    const f = (key: string) => fieldOf(t, key);
    const start = new Date(Date.UTC(2031, 2, 3, 15) + n * 86_400_000);
    return {
      [f('title')]: mark,
      [f('starts_at')]: start.toISOString(),
      [f('ends_at')]: new Date(start.getTime() + 3_600_000).toISOString(),
      [f('status')]: 'confirmed',
      [f('customer_name')]: `${mark} customer`,
      [f('source')]: 'manual',
    };
  }

  const markFilter = (type: TypeKey, mark: string): Expr => ({
    v: 1,
    root: {
      op: 'eq',
      left: { field: fieldOf(typeKeyOf(schema, type), MARK_FIELD[type]) },
      right: { value: mark },
    },
  });
  /** The stored record, read as the system; null when there is none. */
  async function stored(type: TypeKey, id: string): Promise<RecordRow | null> {
    try {
      return await sys().get(typeKeyOf(schema, type).id, id);
    } catch (e) {
      if (e instanceof NotFoundError) return null;
      throw e;
    }
  }

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  /** Runs one case and answers what was observed, in the oracle's words. */
  async function observe(c: Part37Case): Promise<Outcome37 | string> {
    const type = typeKeyOf(schema, c.type);
    n += 1;
    const mark = `${c.role} ${c.type} ${storage} ${n}`;
    const store = as(c.role);
    const markField = fieldOf(type, MARK_FIELD[c.type]);
    if (c.op === 'create a record') {
      try {
        const made = await store.create(type.id, { values: valuesOf(c.type, mark) });
        const kept = await stored(c.type, made.id);
        return kept?.values[markField] === mark && kept.ownerId === USER
          ? 'done'
          : 'created, yet not stored as sent';
      } catch (e) {
        const outcome = refusal(e);
        const found = await sys().list({ typeId: type.id, filter: markFilter(c.type, mark) });
        return found.rows.length === 0 ? outcome : `${outcome}, yet created`;
      }
    }
    const owner = c.op.includes('own record') ? USER : OTHER;
    const record = await sys(owner).create(type.id, { values: valuesOf(c.type, mark) });
    if (record.ownerId !== owner) return 'the record was not made with its owner';
    const before = await stored(c.type, record.id);
    try {
      switch (c.op) {
        case 'get a record of another user': {
          const row = await store.get(type.id, record.id);
          return row.id === record.id && row.values[markField] === mark ? 'shown' : 'another row';
        }
        case 'list records of another user': {
          const page = await store.list({ typeId: type.id, filter: markFilter(c.type, mark) });
          return page.rows.some((r) => r.id === record.id) ? 'shown' : 'not_found';
        }
        case 'update an own record':
        case "update another user's record": {
          await store.update(type.id, record.id, {
            expectedVersion: record.version,
            values: { [markField]: `${mark} saved` },
          });
          const after = await stored(c.type, record.id);
          return after?.values[markField] === `${mark} saved` ? 'done' : 'saved, yet not stored';
        }
        case 'delete an own record':
        case "delete another user's record": {
          await store.remove(type.id, record.id, { expectedVersion: record.version });
          return (await stored(c.type, record.id)) === null ? 'done' : 'removed, yet still there';
        }
      }
    } catch (e) {
      const outcome = refusal(e);
      return isDeepStrictEqual(await stored(c.type, record.id), before)
        ? outcome
        : `${outcome}, yet changed`;
    }
    return 'no operation';
  }

  it.each(part37Cases().map((c) => [`${c.role}: ${c.op} (${c.type})`, c] as const))(
    '%s',
    async (_title, c) => {
      expect(await observe(c)).toBe(c.expected);
    },
  );
});
