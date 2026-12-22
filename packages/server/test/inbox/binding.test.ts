// The inbox's binding to its record types (step TINBS02; design part 36 D2, 4.2, 13 L1; QINB.3):
// `resolveBinding` by keys with each issue code naming its key, the reference target check, and
// in the database `bindInbox` through `commitChange` and `readBinding`, which keeps using the ids
// after a rename and reports `inbox_binding_stale` once a bound field is gone. The optional keys
// (TINB2S07, the message's template fields): bound when there, never an issue when not; a stored
// binding without them keeps working and a template send on it is `inbox_template_unbound`.
import { join } from 'node:path';
import {
  type ConfigDoc,
  type ConfigObject,
  effectiveConfig,
  type Pin,
  toSchemaView,
} from '@erp/config';
import { applyDraftOps, commitVersion, getDraft, publish } from '@erp/config/server';
import { getTenantDb, type TenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { RecordStore, SchemaView } from '@erp/records';
import { beforeAll, describe, expect, it } from 'vitest';
import { readTemplate, seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import {
  bindInbox,
  INBOX_FIELD_KEYS,
  INBOX_TYPE_KEYS,
  type InboxBindings,
  publishedSchema,
  readBinding,
  resolveBinding,
  staleKeys,
  withoutGoneOptional,
} from '../../src/inbox/binding.ts';
import { queueOutbound } from '../../src/inbox/outbound.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { seedTenant } from '../../src/testing.ts';

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const P = '0190f200-0000-7000-8000-';
const CONVERSATION = `${P}000000036001`;
const MESSAGE = `${P}000000036002`;
const LEAD = `${P}000000036003`;
const DEAL = `${P}000000000103`;
const LEAD_PHONE = `${P}000000036303`;
const AI_STATE = `${P}000000036110`;
const actor = { userId: null, staffId: null, requestId: 'inbox-binding-test' };
const unique = (p: string) => `${p}${Math.random().toString(36).slice(2, 8)}`;

const crmSchema = (): SchemaView =>
  toSchemaView(
    effectiveConfig({
      layers: [{ templateId: crm.id, version: 1, doc: crm.doc }],
      doc: { schemaVersion: crm.doc.schemaVersion, objects: [] },
    }),
  );
/** The CRM schema with `change` applied to a deep copy. */
const changed = (change: (schema: SchemaView) => void): SchemaView => {
  const schema = structuredClone(crmSchema());
  change(schema);
  return schema;
};
const typeOf = (schema: SchemaView, key: string) => {
  const type = schema.types.find((t) => t.key === key);
  if (!type) throw new Error(`no type ${key}`);
  return type;
};
const fieldOf = (schema: SchemaView, typeKey: string, fieldKey: string) => {
  const field = typeOf(schema, typeKey).fields.find((f) => f.key === fieldKey);
  if (!field) throw new Error(`no field ${typeKey}.${fieldKey}`);
  return field;
};

describe('resolveBinding', () => {
  it('binds the CRM template by keys to the fixed ids of design 4.2', () => {
    const { bindings, issues } = resolveBinding(crmSchema());
    expect(issues).toEqual([]);
    expect(bindings?.inbox_conversation.typeId).toBe(CONVERSATION);
    expect(bindings?.inbox_message.typeId).toBe(MESSAGE);
    expect(bindings?.lead.typeId).toBe(LEAD);
    expect(bindings?.inbox_conversation.fields.subject).toBe(`${P}000000036101`);
    expect(bindings?.inbox_conversation.fields.lead).toBe(`${P}000000036111`);
    expect(bindings?.inbox_message.fields.email_subject).toBe(`${P}000000036209`);
    expect(bindings?.lead.fields.assignee).toBe(`${P}000000036308`);
    for (const key of INBOX_TYPE_KEYS) {
      expect(Object.keys(bindings?.[key].fields ?? {})).toEqual(Object.keys(INBOX_FIELD_KEYS[key]));
    }
  });

  it('names a missing type: inbox_type_missing', () => {
    const schema = changed((s) => {
      s.types = s.types.filter((t) => t.key !== 'inbox_message');
    });
    expect(resolveBinding(schema)).toEqual({
      bindings: null,
      issues: [{ code: 'inbox_type_missing', key: 'inbox_message' }],
    });
  });

  it('a missing lead type is named once, not again at the reference to it', () => {
    const schema = changed((s) => {
      s.types = s.types.filter((t) => t.key !== 'lead');
    });
    expect(resolveBinding(schema).issues).toEqual([{ code: 'inbox_type_missing', key: 'lead' }]);
  });

  it('names a missing field: inbox_field_missing', () => {
    const schema = changed((s) => {
      const message = typeOf(s, 'inbox_message');
      message.fields = message.fields.filter((f) => f.key !== 'sent_at');
    });
    expect(resolveBinding(schema)).toEqual({
      bindings: null,
      issues: [{ code: 'inbox_field_missing', key: 'inbox_message.sent_at' }],
    });
  });

  it('names a field of another type: inbox_field_type', () => {
    const schema = changed((s) => {
      fieldOf(s, 'lead', 'email').type = 'text';
      fieldOf(s, 'inbox_conversation', 'last_message_at').type = 'date';
    });
    expect(resolveBinding(schema).issues).toEqual([
      { code: 'inbox_field_type', key: 'inbox_conversation.last_message_at' },
      { code: 'inbox_field_type', key: 'lead.email' },
    ]);
  });

  it('checks the target of each reference: inbox_field_type', () => {
    const schema = changed((s) => {
      fieldOf(s, 'inbox_conversation', 'lead').targetTypeId = DEAL;
      fieldOf(s, 'inbox_message', 'conversation').targetTypeId = LEAD;
    });
    expect(resolveBinding(schema).issues).toEqual([
      { code: 'inbox_field_type', key: 'inbox_conversation.lead' },
      { code: 'inbox_field_type', key: 'inbox_message.conversation' },
    ]);
    const untargeted = changed((s) => {
      delete fieldOf(s, 'inbox_message', 'conversation').targetTypeId;
    });
    expect(resolveBinding(untargeted).issues).toEqual([
      { code: 'inbox_field_type', key: 'inbox_message.conversation' },
    ]);
  });

  it('binds the optional ai_state when the type has a choice field of that key (TINB3S01)', () => {
    const { bindings, issues } = resolveBinding(crmSchema());
    expect(issues).toEqual([]);
    expect(bindings?.inbox_conversation.fields.ai_state).toBe(AI_STATE);
  });

  it('leaves ai_state unbound without an issue when it is missing', () => {
    const schema = changed((s) => {
      const conversation = typeOf(s, 'inbox_conversation');
      conversation.fields = conversation.fields.filter((f) => f.key !== 'ai_state');
    });
    const { bindings, issues } = resolveBinding(schema);
    expect(issues).toEqual([]);
    expect(bindings?.inbox_conversation.fields).not.toHaveProperty('ai_state');
    expect(bindings?.inbox_conversation.fields.subject).toBe(`${P}000000036101`);
  });

  it('leaves an ai_state of another field type unbound without an issue', () => {
    const schema = changed((s) => {
      fieldOf(s, 'inbox_conversation', 'ai_state').type = 'text';
    });
    const { bindings, issues } = resolveBinding(schema);
    expect(issues).toEqual([]);
    expect(bindings?.inbox_conversation.fields).not.toHaveProperty('ai_state');
  });

  it('binds an optional key only when its field is there and fits; its absence is no issue', () => {
    const TEMPLATE_KEYS = ['template_name', 'template_language', 'template_params'];
    const bound = resolveBinding(crmSchema()).bindings;
    expect(bound?.inbox_message.fields.template_name).toBe(`${P}000000036216`);
    expect(bound?.inbox_message.fields.template_language).toBe(`${P}000000036217`);
    expect(bound?.inbox_message.fields.template_params).toBe(`${P}000000036218`);
    // A schema without the template fields, or with one of another type, binds all the same.
    const without = changed((s) => {
      const message = typeOf(s, 'inbox_message');
      message.fields = message.fields.filter((f) => !TEMPLATE_KEYS.includes(f.key));
    });
    const resolved = resolveBinding(without);
    expect(resolved.issues).toEqual([]);
    for (const key of TEMPLATE_KEYS) {
      expect(Object.keys(resolved.bindings?.inbox_message.fields ?? {})).not.toContain(key);
    }
    const wrongType = changed((s) => {
      fieldOf(s, 'inbox_message', 'template_params').type = 'number';
    });
    const typed = resolveBinding(wrongType);
    expect(typed.issues).toEqual([]);
    expect(typed.bindings?.inbox_message.fields.template_params).toBeUndefined();
    expect(typed.bindings?.inbox_message.fields.template_name).toBe(`${P}000000036216`);
  });

  it('binds the optional attachments key to the attachment field; without it, or of another type, binds all the same (TINB2S08b)', () => {
    expect(resolveBinding(crmSchema()).bindings?.inbox_message.fields.attachments).toBe(
      `${P}000000036215`,
    );
    const without = changed((s) => {
      const message = typeOf(s, 'inbox_message');
      message.fields = message.fields.filter((f) => f.key !== 'attachments');
    });
    const resolved = resolveBinding(without);
    expect(resolved.issues).toEqual([]);
    expect(resolved.bindings?.inbox_message.fields.attachments).toBeUndefined();
    const wrongType = changed((s) => {
      fieldOf(s, 'inbox_message', 'attachments').type = 'longText';
    });
    const typed = resolveBinding(wrongType);
    expect(typed.issues).toEqual([]);
    expect(typed.bindings?.inbox_message.fields.attachments).toBeUndefined();
  });

  it('finds the types by key, wherever they are and whatever else the type has', () => {
    const schema = changed((s) => {
      s.types.reverse();
      typeOf(s, 'lead').fields.push({ id: `${P}000000036399`, key: 'x_extra', type: 'number' });
    });
    expect(resolveBinding(schema).bindings).toEqual(resolveBinding(crmSchema()).bindings);
  });
});

describe('staleKeys', () => {
  const bindings = resolveBinding(crmSchema()).bindings as InboxBindings;

  it('a binding without ai_state, or with its field gone or retyped, is not stale', () => {
    const before = structuredClone(bindings);
    delete before.inbox_conversation.fields.ai_state;
    expect(staleKeys(before, crmSchema())).toEqual([]);
    const gone = changed((s) => {
      const conversation = typeOf(s, 'inbox_conversation');
      conversation.fields = conversation.fields.filter((f) => f.key !== 'ai_state');
    });
    expect(staleKeys(bindings, gone)).toEqual([]);
    expect(withoutGoneOptional(bindings, gone).inbox_conversation.fields).not.toHaveProperty(
      'ai_state',
    );
    const retyped = changed((s) => {
      fieldOf(s, 'inbox_conversation', 'ai_state').type = 'text';
    });
    expect(staleKeys(bindings, retyped)).toEqual([]);
    expect(withoutGoneOptional(bindings, retyped).inbox_conversation.fields).not.toHaveProperty(
      'ai_state',
    );
    // Still bound while it fits.
    expect(withoutGoneOptional(bindings, crmSchema())).toEqual(bindings);
  });

  it('compares ids only: renamed keys and labels change nothing', () => {
    const renamed = changed((s) => {
      for (const type of s.types) {
        type.key = `x_${type.key}`;
        for (const field of type.fields) field.key = `x_${field.key}`;
      }
    });
    expect(resolveBinding(renamed).bindings).toBeNull();
    expect(staleKeys(bindings, renamed)).toEqual([]);
  });

  it('names a gone type, a gone field, a changed field type and a moved reference', () => {
    const schema = changed((s) => {
      s.types = s.types.filter((t) => t.key !== 'inbox_message');
      const lead = typeOf(s, 'lead');
      lead.fields = lead.fields.filter((f) => f.key !== 'phone');
      fieldOf(s, 'lead', 'channels').type = 'choice';
      fieldOf(s, 'inbox_conversation', 'lead').targetTypeId = DEAL;
    });
    expect(staleKeys(bindings, schema)).toEqual([
      'inbox_conversation.lead',
      'inbox_message',
      'lead.phone',
      'lead.channels',
    ]);
  });
});

// ---------- in the database ----------

let db: TenantDb;

/** A tenant provisioned on the seeded CRM template, without a binding. */
async function crmTenant(): Promise<TenantDb> {
  const seeded = await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, actor, join(templatesDir, 'crm')),
  );
  const pin: Pin = { templateId: crm.id, version: seeded.version };
  const tenant = await seedTenant({
    subdomain: unique('inbind'),
    plan: 'standard',
    users: [`${unique('o')}@inbox-binding.test`],
  });
  const tenantDb = getTenantDb(tenant.tenantId);
  await commitVersion(tenantDb, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [pin],
    doc: { schemaVersion: crm.doc.schemaVersion, objects: [] },
  });
  return tenantDb;
}

async function publishOps(ops: Parameters<typeof applyDraftOps>[2]['ops']): Promise<void> {
  const draft = await getDraft(db);
  if (!draft) throw new Error('the tenant has no configuration');
  const next = await applyDraftOps(db, actor, { expectedRev: draft.rev, ops });
  await publish(db, actor, { baseVersion: next.baseVersion, expectedRev: next.rev });
}

const settingsRow = () =>
  db.read(async (tx) => {
    const [row] = await tx.query<{ bindings: unknown; version: number }>(
      'select bindings, version from tenant.inbox_settings where tenant_id = $1::uuid',
      [tx.tenantId],
    );
    return row;
  });
/** Rows of the tenant's tables as the migrator reads them (audit and outbox are not the app's). */
const asMigrator = <T>(text: string, params: unknown[] = []): Promise<T[]> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [db.tenantId]);
    const rows = (await c.query(text, params)) as T[];
    await c.query('commit');
    return rows;
  });
const auditCount = async () =>
  (
    await asMigrator<{ n: number }>(
      `select count(*)::int as n from tenant.audit_log
        where tenant_id = $1::uuid and action = 'inbox.settings.bind'`,
      [db.tenantId],
    )
  )[0]?.n ?? 0;

describe('bindInbox and readBinding', () => {
  beforeAll(async () => {
    db = await crmTenant();
  }, 60_000);

  it('a tenant without a binding reads as not bound, without an issue', async () => {
    expect(await readBinding(db)).toEqual({ bindings: null, stored: null, issues: [] });
  });

  it('refuses a schema with issues and writes nothing', async () => {
    const schema = changed((s) => {
      s.types = s.types.filter((t) => t.key !== 'lead');
    });
    const refused = await bindInbox(db, actor, schema).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as ValidationError).issues).toEqual([
      { path: 'lead', code: 'inbox_type_missing' },
    ]);
    expect(await settingsRow()).toBeUndefined();
    expect(await auditCount()).toBe(0);
  });

  it('stores the ids through commitChange with the audit action inbox.settings.bind', async () => {
    const bindings = await bindInbox(db, actor, crmSchema());
    expect(bindings).toEqual(resolveBinding(crmSchema()).bindings);
    expect(await settingsRow()).toEqual({ bindings, version: 1 });
    expect(await auditCount()).toBe(1);
    const events = await asMigrator<{ payload: { types: Record<string, string> } }>(
      `select payload from tenant.outbox where tenant_id = $1::uuid and topic = 'inbox.settings.bind'`,
      [db.tenantId],
    );
    expect(events.map((e) => e.payload.types)).toEqual([
      { inbox_conversation: CONVERSATION, inbox_message: MESSAGE, lead: LEAD },
    ]);
    expect(await readBinding(db)).toEqual({ bindings, stored: bindings, issues: [] });
    // Binding again replaces the row and counts its version up.
    await bindInbox(db, actor, crmSchema());
    expect((await settingsRow())?.version).toBe(2);
  });

  it('after a renamed label in the published configuration, the same ids stay bound', async () => {
    const before = (await readBinding(db)).bindings;
    const type = crm.doc.objects.find((o) => o.id === CONVERSATION) as ConfigObject;
    await publishOps([
      {
        op: 'update',
        id: CONVERSATION,
        body: { ...(type.body as object), name: { en: 'Chat' }, pluralName: { en: 'Chats' } },
      },
    ]);
    const after = await readBinding(db);
    expect(after.issues).toEqual([]);
    expect(after.bindings).toEqual(before);
  });

  it('a stored binding without the optional template keys keeps working; a template send on it is refused inbox_template_unbound', async () => {
    const bindings = structuredClone(resolveBinding(crmSchema()).bindings) as InboxBindings;
    const fields = bindings.inbox_message.fields as Record<string, string>;
    delete fields.template_name;
    delete fields.template_language;
    delete fields.template_params;
    await asMigrator(
      'update tenant.inbox_settings set bindings = $2::jsonb where tenant_id = $1::uuid',
      [db.tenantId, JSON.stringify(bindings)],
    );
    const state = await readBinding(db, crmSchema());
    expect(state.issues).toEqual([]);
    expect(state.bindings).toEqual(bindings);
    // A bound optional field that is gone from the schema is left out, never stale.
    const all = resolveBinding(crmSchema()).bindings as InboxBindings;
    await asMigrator(
      'update tenant.inbox_settings set bindings = $2::jsonb where tenant_id = $1::uuid',
      [db.tenantId, JSON.stringify(all)],
    );
    const gone = changed((s) => {
      const message = typeOf(s, 'inbox_message');
      message.fields = message.fields.filter((f) => f.key !== 'template_params');
    });
    const kept = await readBinding(db, gone);
    expect(kept.issues).toEqual([]);
    expect(kept.bindings?.inbox_message.fields.template_params).toBeUndefined();
    expect(kept.bindings?.inbox_message.fields.template_name).toBe(`${P}000000036216`);
    expect(staleKeys(all, gone)).toEqual([]);

    // The send of a template on the binding without the keys: refused before anything is read.
    await asMigrator(
      'update tenant.inbox_settings set bindings = $2::jsonb where tenant_id = $1::uuid',
      [db.tenantId, JSON.stringify(bindings)],
    );
    const refused = await queueOutbound(
      db,
      actor,
      {
        conversationId: newId(),
        author: 'system',
        template: { name: 'follow_up', language: 'en_US', params: [] },
      },
      {} as RecordStore,
    ).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as ValidationError).issues).toMatchObject([
      { path: 'template', code: 'inbox_template_unbound' },
    ]);
  });

  it('a stored binding without the optional attachments key keeps working, never stale (TINB2S08b)', async () => {
    const all = resolveBinding(crmSchema()).bindings as InboxBindings;
    const bindings = structuredClone(all);
    delete (bindings.inbox_message.fields as Record<string, string>).attachments;
    await asMigrator(
      'update tenant.inbox_settings set bindings = $2::jsonb where tenant_id = $1::uuid',
      [db.tenantId, JSON.stringify(bindings)],
    );
    const state = await readBinding(db, crmSchema());
    expect(state.issues).toEqual([]);
    expect(state.bindings).toEqual(bindings);
    expect(state.bindings?.inbox_message.fields.attachments).toBeUndefined();
    // The inbox's store works on it (`inboxRecords` throws on a stale binding).
    const { bindings: served } = await inboxRecords(db.tenantId, {
      schemaOf: async () => crmSchema(),
    });
    expect(served.inbox_message.fields.attachments).toBeUndefined();
    // Bound, then gone from the schema: left out, never stale.
    await asMigrator(
      'update tenant.inbox_settings set bindings = $2::jsonb where tenant_id = $1::uuid',
      [db.tenantId, JSON.stringify(all)],
    );
    const gone = changed((s) => {
      const message = typeOf(s, 'inbox_message');
      message.fields = message.fields.filter((f) => f.key !== 'attachments');
    });
    const kept = await readBinding(db, gone);
    expect(kept.issues).toEqual([]);
    expect(kept.bindings?.inbox_message.fields.attachments).toBeUndefined();
    expect(staleKeys(all, gone)).toEqual([]);
  });

  it('a field removed from the published configuration makes the binding stale', async () => {
    await publishOps([{ op: 'remove', id: LEAD_PHONE }]);
    const state = await readBinding(db);
    expect(state.bindings).toBeNull();
    expect(state.stored?.lead.fields.phone).toBe(LEAD_PHONE);
    expect(state.issues).toEqual([{ code: 'inbox_binding_stale', key: 'lead.phone' }]);
    // Binding again is refused while the key has no field.
    const refused = await bindInbox(db, actor, await publishedSchema(db.tenantId)).catch(
      (e: unknown) => e,
    );
    expect((refused as ValidationError).issues).toEqual([
      { path: 'lead.phone', code: 'inbox_field_missing' },
    ]);
  });

  it('a binding stored before ai_state stays valid, and a gone ai_state is unbound, not stale', async () => {
    const bindings = structuredClone(resolveBinding(crmSchema()).bindings) as InboxBindings;
    const before = structuredClone(bindings);
    delete before.inbox_conversation.fields.ai_state;
    await asMigrator(
      'update tenant.inbox_settings set bindings = $2::jsonb where tenant_id = $1::uuid',
      [db.tenantId, JSON.stringify(before)],
    );
    expect(await readBinding(db, crmSchema())).toEqual({
      bindings: before,
      stored: before,
      issues: [],
    });
    await asMigrator(
      'update tenant.inbox_settings set bindings = $2::jsonb where tenant_id = $1::uuid',
      [db.tenantId, JSON.stringify(bindings)],
    );
    expect((await readBinding(db, crmSchema())).bindings).toEqual(bindings);
    const gone = changed((s) => {
      const conversation = typeOf(s, 'inbox_conversation');
      conversation.fields = conversation.fields.filter((f) => f.key !== 'ai_state');
    });
    expect(await readBinding(db, gone)).toEqual({ bindings: before, stored: bindings, issues: [] });
  });

  it('a stored binding that lacks a key of INBOX_FIELD_KEYS is stale at that key', async () => {
    const bindings = structuredClone(resolveBinding(crmSchema()).bindings) as InboxBindings;
    delete (bindings.inbox_message.fields as Record<string, string>).kind;
    await asMigrator(
      'update tenant.inbox_settings set bindings = $2::jsonb where tenant_id = $1::uuid',
      [db.tenantId, JSON.stringify(bindings)],
    );
    expect((await readBinding(db, crmSchema())).issues).toEqual([
      { code: 'inbox_binding_stale', key: 'inbox_message.kind' },
    ]);
  });
});
