// The record-store permission matrix of the inbox (docs/design/part-36.md 6; autobuild/SPEC.md
// QINB.17 and QINB.95; KPI K2 beside the frozen `../contract/matrix.test.ts`). The CRM template's
// conversation, message and lead types and its three roles (admin, sales, viewer) are read from
// `templates/crm/objects`, as a tenant on the template gets them; every case of
// `part-36-oracle.ts` runs through `buildAccessPolicy` and the record store on both storage
// settings: read (one record, and a list), create, and update and delete of an own record and of
// another user's. Records of the user and of another user are made through a `systemPolicy()`
// store acting as that user (the store makes the actor the owner); the stored state is read
// through one, and a refused write must leave it as it was.
// TINB3S09: the field `ai_state` of the conversation type, read (one record, and a list filtered
// by it) and set alone, under the three roles on both storage settings: the same rights as the
// conversation's own (`aiStateCases` of the oracle).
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
  type AiStateCase,
  aiStateCases,
  expectedOutcome,
  type Outcome36,
  type Part36Case,
  part36Cases,
  ROLE_KEYS,
  type RoleKey,
  TYPE_KEYS,
  type TypeKey,
} from './part-36-oracle.ts';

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
const TEMPLATE: TemplateObject[] = [
  ...objectsOf('inbox_conversation.json'),
  ...objectsOf('inbox_message.json'),
  ...objectsOf('lead.json'),
];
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
  'inbox_conversation.subject': 'c_text',
  'inbox_conversation.lead': 'c_uuid',
  'inbox_message.preview': 'c_text',
  'inbox_message.conversation': 'c_uuid',
  'inbox_message.sent_at': 'c_timestamptz',
  'lead.name': 'c_text',
  'lead.last_message_at': 'c_timestamptz',
};

/** The three types of the template on one storage setting. */
function inboxSchema(storage: (typeof STORAGES)[number]): SchemaView {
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
        defaultValue?: FieldDef['defaultValue'];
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
        // A lead's required `status` is given by its default (TINB4S01), as in a tenant.
        ...(b.defaultValue ? { defaultValue: b.defaultValue } : {}),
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
/** The text field each case marks its record with: the case finds its record by it. */
const MARK_FIELD: Record<TypeKey, string> = {
  inbox_conversation: 'subject',
  inbox_message: 'preview',
  lead: 'name',
};

/** The refusals the oracle names; any other error is thrown on. */
function refusal(e: unknown): 'not_found' | 'forbidden' {
  if (e instanceof NotFoundError) return 'not_found';
  if (e instanceof ForbiddenError) return 'forbidden';
  throw e;
}

it('the inbox matrix of part 36 has at least 40 cases on the three CRM roles and three types (QINB.17)', () => {
  const cases = part36Cases();
  expect(cases.length * STORAGES.length).toBeGreaterThanOrEqual(40);
  expect(new Set(cases.map((c) => c.role))).toEqual(new Set(ROLE_KEYS));
  expect(new Set(cases.map((c) => c.type))).toEqual(new Set(TYPE_KEYS));
  // The template has the three roles and the three types the matrix runs.
  for (const role of ROLE_KEYS) expect(roleOf(role).id).toMatch(/^[0-9a-f-]{36}$/);
  expect(
    inboxSchema('json')
      .types.map((t) => t.key)
      .sort(),
  ).toEqual([...TYPE_KEYS].sort());
});

describe.each(STORAGES)('permission matrix of part 36 (inbox) on %s storage', (storage) => {
  const schema = inboxSchema(storage);
  let tenant: TestTenant;
  let db: TenantDb;
  let n = 0;
  /** A lead and a conversation of another user that the cases' records point at. */
  let leadId = '';
  let conversationId = '';

  const sys = (actor = OTHER): RecordStore =>
    createRecordStore({ db, schema, policy: systemPolicy(), actor: actorOf(actor) });
  const as = (role: RoleKey): RecordStore =>
    createRecordStore({
      db,
      schema,
      policy: buildAccessPolicy([roleOf(role)], { id: USER }),
      actor: actorOf(USER),
    });

  /** Values of a new record of the type, marked with `mark`. */
  function valuesOf(type: TypeKey, mark: string): Values {
    const t = typeKeyOf(schema, type);
    const f = (key: string) => fieldOf(t, key);
    switch (type) {
      case 'lead':
        return { [f('name')]: mark };
      case 'inbox_conversation':
        return { [f('subject')]: mark, [f('status')]: 'open', [f('lead')]: leadId };
      case 'inbox_message':
        return {
          [f('conversation')]: conversationId,
          [f('direction')]: 'in',
          [f('author')]: 'customer',
          [f('sent_at')]: new Date().toISOString(),
          [f('preview')]: mark,
        };
    }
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
    const lead = await sys().create(typeKeyOf(schema, 'lead').id, {
      values: { [fieldOf(typeKeyOf(schema, 'lead'), 'name')]: 'the shared lead' },
    });
    leadId = lead.id;
    const conversation = await sys().create(typeKeyOf(schema, 'inbox_conversation').id, {
      values: valuesOf('inbox_conversation', 'the shared conversation'),
    });
    conversationId = conversation.id;
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  /** Runs one case and answers what was observed, in the oracle's words. */
  async function observe(c: Part36Case): Promise<Outcome36 | string> {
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

  it.each(part36Cases().map((c) => [`${c.role}: ${c.op} (${c.type})`, c] as const))(
    '%s',
    async (_title, c) => {
      expect(await observe(c)).toBe(c.expected);
    },
  );

  /** Runs one `ai_state` case on a conversation stored with `ai_state` `on`. */
  async function observeAiState(c: AiStateCase): Promise<Outcome36 | string> {
    const type = typeKeyOf(schema, 'inbox_conversation');
    const aiState = fieldOf(type, 'ai_state');
    n += 1;
    const mark = `${c.role} ai_state ${storage} ${n}`;
    const store = as(c.role);
    const owner = c.op.includes('an own') ? USER : OTHER;
    const record = await sys(owner).create(type.id, {
      values: { ...valuesOf('inbox_conversation', mark), [aiState]: 'on' },
    });
    if (record.ownerId !== owner || record.values[aiState] !== 'on') {
      return 'the record was not made with its owner and ai_state';
    }
    const before = await stored('inbox_conversation', record.id);
    try {
      switch (c.op) {
        case "read ai_state of another user's conversation": {
          const row = await store.get(type.id, record.id);
          return row.id === record.id && row.values[aiState] === 'on' ? 'shown' : 'not shown';
        }
        case 'list conversations of another user by ai_state': {
          const page = await store.list({
            typeId: type.id,
            filter: {
              v: 1,
              root: {
                op: 'and',
                args: [
                  markFilter('inbox_conversation', mark).root,
                  { op: 'eq', left: { field: aiState }, right: { value: 'on' } },
                ],
              },
            },
          });
          const row = page.rows.find((r) => r.id === record.id);
          return row?.values[aiState] === 'on' ? 'shown' : 'not_found';
        }
        case 'set ai_state of an own conversation':
        case "set ai_state of another user's conversation": {
          await store.update(type.id, record.id, {
            expectedVersion: record.version,
            values: { [aiState]: 'paused' },
          });
          const after = await stored('inbox_conversation', record.id);
          return after?.values[aiState] === 'paused' ? 'done' : 'saved, yet not stored';
        }
      }
    } catch (e) {
      const outcome = refusal(e);
      return isDeepStrictEqual(await stored('inbox_conversation', record.id), before)
        ? outcome
        : `${outcome}, yet changed`;
    }
    return 'no operation';
  }

  it.each(
    aiStateCases().map((c) => [`${c.role}: ${c.op} (inbox_conversation.ai_state)`, c] as const),
  )('%s', async (_title, c) => {
    expect(await observeAiState(c)).toBe(c.expected);
  });
});

it("the ai_state rows of part 36 give each role the conversation type's own rights (TINB3S09)", () => {
  const cases = aiStateCases();
  expect(cases).toHaveLength(ROLE_KEYS.length * 4);
  const own = {
    "read ai_state of another user's conversation": 'get a record of another user',
    'list conversations of another user by ai_state': 'list records of another user',
    'set ai_state of an own conversation': 'update an own record',
    "set ai_state of another user's conversation": "update another user's record",
  } as const;
  for (const c of cases)
    expect(c.expected, `${c.role}: ${c.op}`).toBe(expectedOutcome(c.role, own[c.op]));
  // The template's conversation type has the field, a choice of off, on and paused.
  const field = TEMPLATE.find((o) => o.kind === 'field' && o.key === 'ai_state');
  if (!field) throw new Error('the CRM template has no field ai_state');
  const body = field.body as { typeId: string; options?: { id: string }[] };
  expect(body.typeId).toBe(
    TEMPLATE.find((o) => o.kind === 'record_type' && o.key === 'inbox_conversation')?.id,
  );
  expect((body.options ?? []).map((o) => o.id).sort()).toEqual(['off', 'on', 'paused']);
  // No role gives it a field rule of its own: the field has the type's rights under every role.
  for (const role of ROLE_KEYS) {
    const fields = roleOf(role).rules[body.typeId]?.fields ?? {};
    expect(Object.keys(fields), role).not.toContain(field.id);
  }
});
