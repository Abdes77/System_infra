// The record-store permission matrix of the inbox (docs/design/part-36.md 6; autobuild/SPEC.md
// QINB.17 and QINB.95; KPI K2 beside the frozen `../contract/matrix.test.ts`). The CRM template's
// conversation, message and lead types and its three roles (admin, sales, viewer) are read from
// `templates/crm/objects`, as a tenant on the template gets them; every case of
// `part-36-oracle.ts` runs through `buildAccessPolicy` and the record store on both storage
// settings: read (one record, and a list), create, and update and delete of an own record and of
// another user's. Records of the user and of another user are made through a `systemPolicy()`
// store acting as that user (the store makes the actor the owner); the stored state is read
// through one, and a refused write must leave it as it was.
//
// TINB2S11 adds the message type's fields of TINB2 (`attachments`, `template_name`,
// `template_language`, `template_params`; `part36FieldCases` of the oracle) under the same three
// roles on both storage settings: read on another user's record, create with the field, set on an
// own and on another user's record, and (attachments) a file the server wrote, which no user's
// write claims. A user's attachment is a `tenant.file_objects` row the user uploaded, written as
// the table owner, as the part 03 matrix writes one.
//
// TINB3S09: the field `ai_state` of the conversation type, read (one record, and a list filtered
// by it) and set alone, under the three roles on both storage settings: the same rights as the
// conversation's own (`aiStateCases` of the oracle).
//
// TINB4S09: the qualification fields of the lead type (TINB4S01; `leadFieldCases` of the oracle),
// each read, created with, and set alone on an own and on another user's lead: the lead's own rights.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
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
import { type HeldConn, heldConn } from '../../../db/test/held-conn.ts';
import { buildAccessPolicy, type RoleDef } from '../../src/index.ts';
import { actorOf, OTHER, STORAGES, USER } from '../contract/support.ts';
import {
  type AiStateCase,
  aiStateCases,
  expectedOutcome,
  type FieldOutcome,
  LEAD_FIELD_KEYS,
  LEAD_FIELD_OPERATIONS,
  LEAD_FIELD_RIGHTS,
  type LeadFieldCase,
  type LeadFieldKey,
  leadFieldCases,
  MESSAGE_FIELD_KEYS,
  type MessageFieldKey,
  type Outcome36,
  type Part36Case,
  type Part36FieldCase,
  part36Cases,
  part36FieldCases,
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
  // The message type's fields of TINB2: on every role, both storage settings.
  const fieldCases = part36FieldCases();
  expect(fieldCases.length * STORAGES.length).toBeGreaterThanOrEqual(100);
  expect(new Set(fieldCases.map((c) => c.field))).toEqual(new Set(MESSAGE_FIELD_KEYS));
  expect(new Set(fieldCases.map((c) => c.role))).toEqual(new Set(ROLE_KEYS));
  const message = inboxSchema('json').types.find((t) => t.key === 'inbox_message');
  for (const key of MESSAGE_FIELD_KEYS) {
    expect(
      message?.fields.some((f) => f.key === key),
      key,
    ).toBe(true);
  }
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

  /** The table owner's connection, kept open between the writes of the cases (`heldConn`). */
  let owner: HeldConn;
  /** Runs `sql` as the table owner, under the tenant's row security. */
  const asOwner = <T>(sql: string, params: unknown[]): Promise<T[]> =>
    owner.run(async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      const rows = await c.query<T & Record<string, unknown>>(sql, params);
      await c.query('commit');
      return rows as T[];
    });
  /** An unattached, clean attachment uploaded by `by` (null: written by the server). */
  async function upload(by: string | null): Promise<string> {
    const id = newId();
    await asOwner(
      `insert into tenant.file_objects
         (tenant_id, id, kind, name, content_type, size, status, uploaded_by)
       values ($1::uuid, $2::uuid, 'attachment', $3, 'image/png', 10, 'clean', $4::uuid)`,
      [tenant.tenantId, id, `picture ${id}.png`, by],
    );
    return id;
  }

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    owner = heldConn('admin', tenant.target);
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
    owner?.close();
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

  // ---------- the message type's fields of TINB2 ----------

  const messageType = () => typeKeyOf(schema, 'inbox_message');
  /** A value of the field for a write by `by` (an attachment: a file `by` uploaded). */
  async function fieldValueFor(field: MessageFieldKey, by: string | null, n: number) {
    switch (field) {
      case 'attachments':
        return [await upload(by)];
      case 'template_name':
        return `roof_follow_up_${n}`;
      case 'template_language':
        return n % 2 === 0 ? 'en_US' : 'es';
      case 'template_params':
        return JSON.stringify([`Maria ${n}`, 'Tuesday']);
    }
  }

  /** Refusals of the field cases: the store's, and `unknown_file` as `invalid`. */
  function fieldRefusal(e: unknown): 'not_found' | 'forbidden' | 'invalid' {
    if (e instanceof ValidationError) {
      const codes = e.issues.map((i) => i.code);
      if (codes.length > 0 && codes.every((code) => code === 'unknown_file')) return 'invalid';
    }
    return refusal(e);
  }

  /** Runs one field case and answers what was observed, in the oracle's words. */
  async function observeField(c: Part36FieldCase): Promise<FieldOutcome | string> {
    const type = messageType();
    const fieldId = fieldOf(type, c.field);
    const markField = fieldOf(type, MARK_FIELD.inbox_message);
    n += 1;
    const mark = `${c.role} ${c.field} ${storage} ${n}`;
    const store = as(c.role);
    const same = (a: unknown, b: unknown) => isDeepStrictEqual(a, b);
    if (c.op === 'create a record with the field') {
      const value = await fieldValueFor(c.field, USER, n);
      try {
        const made = await store.create(type.id, {
          values: { ...valuesOf('inbox_message', mark), [fieldId]: value },
        });
        const kept = await stored('inbox_message', made.id);
        return same(kept?.values[fieldId], value) && kept?.ownerId === USER
          ? 'done'
          : 'created, yet not stored as sent';
      } catch (e) {
        const outcome = fieldRefusal(e);
        const found = await sys().list({
          typeId: type.id,
          filter: markFilter('inbox_message', mark),
        });
        return found.rows.length === 0 ? outcome : `${outcome}, yet created`;
      }
    }
    if (c.op === 'read the field of a record of another user') {
      const value = await fieldValueFor(c.field, OTHER, n);
      const record = await sys(OTHER).create(type.id, {
        values: { ...valuesOf('inbox_message', mark), [fieldId]: value },
      });
      try {
        const row = await store.get(type.id, record.id);
        if (row.values[markField] !== mark) return 'another row';
        return same(row.values[fieldId], value) ? 'shown' : 'the field was not shown';
      } catch (e) {
        return fieldRefusal(e);
      }
    }
    // A write of the field on an existing record: own or another user's.
    const recordOwner = c.op === "set the field on another user's record" ? OTHER : USER;
    const record = await sys(recordOwner).create(type.id, {
      values: valuesOf('inbox_message', mark),
    });
    if (record.ownerId !== recordOwner) return 'the record was not made with its owner';
    const before = await stored('inbox_message', record.id);
    const value =
      c.op === 'attach a file the system wrote'
        ? [await upload(null)]
        : await fieldValueFor(c.field, USER, n);
    try {
      await store.update(type.id, record.id, {
        expectedVersion: record.version,
        values: { [fieldId]: value },
      });
      const after = await stored('inbox_message', record.id);
      return same(after?.values[fieldId], value) ? 'done' : 'saved, yet not stored';
    } catch (e) {
      const outcome = fieldRefusal(e);
      return isDeepStrictEqual(await stored('inbox_message', record.id), before)
        ? outcome
        : `${outcome}, yet changed`;
    }
  }

  it.each(part36FieldCases().map((c) => [`${c.role}: ${c.op} ${c.field} (message)`, c] as const))(
    '%s',
    async (_title, c) => {
      expect(await observeField(c)).toBe(c.expected);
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

  // ---------- the lead's qualification fields (TINB4S09) ----------

  /** Two values of each field: what a lead is stored with, and what a case sets. */
  const leadValues = (): Record<LeadFieldKey, [Values[string], Values[string]]> => ({
    address: ['1 Oak St, Austin 78701', '9 Elm St, Austin 78702'],
    service: ['roof repair', 'gutter cleaning'],
    urgency: ['low', 'high'],
    budget: [
      { amount: 400000, currency: 'USD' },
      { amount: 650000, currency: 'USD' },
    ],
    score: [40, 80],
    qualified: [false, true],
    status: ['new', 'qualified'],
    reasons: ['The service is offered.', 'The job is in the area.'],
    missing: ['Address', 'Urgency'],
    assessed_at: ['2026-12-01T10:00:00.000Z', '2026-12-02T10:00:00.000Z'],
    merged_into: [leadId, null],
  });

  /** A lead of the other user with every field: what the read cases read. */
  let filled: ReturnType<typeof readLead> | null = null;
  const readLead = async () => {
    const type = typeKeyOf(schema, 'lead');
    const fields = Object.entries(leadValues()).map(([key, [was]]) => [fieldOf(type, key), was]);
    const values = { ...valuesOf('lead', `all fields ${storage}`), ...Object.fromEntries(fields) };
    const { id } = await sys(OTHER).create(type.id, { values });
    const row = await stored('lead', id);
    if (row?.ownerId !== OTHER) throw new Error('the lead is not the other user’s');
    return row;
  };
  const othersLead = () => {
    filled ??= readLead();
    return filled;
  };

  /** Runs one case of a qualification field, in the oracle's words. */
  async function observeLeadField(c: LeadFieldCase): Promise<Outcome36 | string> {
    const type = typeKeyOf(schema, 'lead');
    const fieldId = fieldOf(type, c.field);
    const [was, set] = leadValues()[c.field];
    n += 1;
    const mark = `${c.role} ${c.field} ${storage} ${n}`;
    const store = as(c.role);
    const same = (found: unknown, value: unknown) => isDeepStrictEqual(found ?? null, value);
    const values = { ...valuesOf('lead', mark), [fieldId]: was };
    if (c.op === 'create a lead with the field') {
      try {
        const made = await store.create(type.id, { values });
        const kept = await stored('lead', made.id);
        return same(kept?.values[fieldId], was) ? 'done' : 'created, yet not stored as sent';
      } catch (e) {
        const outcome = refusal(e);
        const found = await sys().list({ typeId: type.id, filter: markFilter('lead', mark) });
        return found.rows.length === 0 ? outcome : `${outcome}, yet created`;
      }
    }
    if (c.op === "read the field of another user's lead") {
      const record = await othersLead();
      if (!same(record.values[fieldId], was)) return 'the lead was not made with the field';
      try {
        const row = await store.get(type.id, record.id);
        return same(row.values[fieldId], was) ? 'shown' : 'not shown';
      } catch (e) {
        return refusal(e);
      }
    }
    const owner = c.op === 'set the field on an own lead' ? USER : OTHER;
    const record = await sys(owner).create(type.id, { values });
    const before = await stored('lead', record.id);
    if (record.ownerId !== owner || !same(before?.values[fieldId], was)) {
      return 'the lead was not made with its owner and the field';
    }
    try {
      await store.update(type.id, record.id, {
        expectedVersion: record.version,
        values: { [fieldId]: set },
      });
      const after = await stored('lead', record.id);
      return same(after?.values[fieldId], set) ? 'done' : 'saved, yet not stored';
    } catch (e) {
      const outcome = refusal(e);
      return isDeepStrictEqual(await stored('lead', record.id), before)
        ? outcome
        : `${outcome}, yet changed`;
    }
  }

  it.each(leadFieldCases().map((c) => [`${c.role}: ${c.op} (lead.${c.field})`, c] as const))(
    '%s',
    async (_title, c) => {
      expect(await observeLeadField(c)).toBe(c.expected);
    },
  );
});

it("the lead's qualification fields give each role the lead type's own rights (TINB4S09)", () => {
  const cases = leadFieldCases();
  expect(cases).toHaveLength(
    ROLE_KEYS.length * LEAD_FIELD_KEYS.length * LEAD_FIELD_OPERATIONS.length,
  );
  for (const c of cases) {
    expect(c.expected, `${c.role}: ${c.op}`).toBe(expectedOutcome(c.role, LEAD_FIELD_RIGHTS[c.op]));
  }
  // The fields are those of the template's lead map, but the three a lead had before (TINB4S01).
  const map = JSON.parse(
    readFileSync(join(objectsDir, '..', 'inbox', 'lead-map.json'), 'utf8'),
  ) as { fields: Record<string, string>; statusField: string };
  const mapped = [...Object.values(map.fields), map.statusField].filter(
    (key) => !['name', 'email', 'phone'].includes(key),
  );
  expect([...LEAD_FIELD_KEYS].sort()).toEqual(mapped.sort());
  // No role hides or locks one of them.
  const type = typeKeyOf(inboxSchema('json'), 'lead');
  for (const role of ROLE_KEYS) {
    const ruled = Object.keys(roleOf(role).rules[type.id]?.fields ?? {});
    for (const key of LEAD_FIELD_KEYS)
      expect(ruled, `${role}: ${key}`).not.toContain(fieldOf(type, key));
  }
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
