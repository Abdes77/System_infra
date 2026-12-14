// The inbox's system store (step TINBS02; design part 36 D1, 7, 11; QINB.4): `inboxRecords`
// refuses a tenant without a usable binding, writes and reads the three bound types as the
// system, and throws for any other type id on every method, `getMany`, `labels`, `history`,
// `computed` and `recompute` included, before the record store is reached.
import { join } from 'node:path';
import type { ConfigDoc, Pin } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRecordStore, type RecordStore, type SchemaView } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { beforeAll, describe, expect, it } from 'vitest';
import { readTemplate, seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { bindInbox, type InboxBindings, publishedSchema } from '../../src/inbox/binding.ts';
import {
  InboxBindingError,
  type InboxRecords,
  InboxTypeNotBoundError,
  inboxRecords,
} from '../../src/inbox/records.ts';
import { seedTenant } from '../../src/testing.ts';

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const P = '0190f200-0000-7000-8000-';
const DEAL = `${P}000000000103`;
const NOTE = `${P}000000000105`;
const actor = { userId: null, staffId: null, requestId: 'inbox-records-test' };
const unique = (p: string) => `${p}${Math.random().toString(36).slice(2, 8)}`;

let tenantId: string;
let db: TenantDb;
let schema: SchemaView;

beforeAll(async () => {
  const seeded = await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, actor, join(templatesDir, 'crm')),
  );
  const pin: Pin = { templateId: crm.id, version: seeded.version };
  const tenant = await seedTenant({
    subdomain: unique('inrec'),
    plan: 'standard',
    users: [`${unique('o')}@inbox-records.test`],
  });
  tenantId = tenant.tenantId;
  db = getTenantDb(tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [pin],
    doc: { schemaVersion: crm.doc.schemaVersion, objects: [] },
  });
  schema = await publishedSchema(tenantId);
}, 60_000);

/** Writes a lead, a conversation of it and a message of that, through the inbox store. */
async function thread({ store, bindings: b }: InboxRecords) {
  const lead = await store.create(b.lead.typeId, {
    id: newId(),
    values: { [b.lead.fields.name]: 'Ada', [b.lead.fields.channels]: ['test'] },
  });
  const conversation = await store.create(b.inbox_conversation.typeId, {
    values: {
      [b.inbox_conversation.fields.subject]: 'Hello',
      [b.inbox_conversation.fields.channel]: 'test',
      [b.inbox_conversation.fields.status]: 'open',
      [b.inbox_conversation.fields.lead]: lead.id,
    },
  });
  const message = await store.create(b.inbox_message.typeId, {
    values: {
      [b.inbox_message.fields.conversation]: conversation.id,
      [b.inbox_message.fields.direction]: 'in',
      [b.inbox_message.fields.author]: 'customer',
      [b.inbox_message.fields.body]: 'Hello there',
      [b.inbox_message.fields.preview]: 'Hello there',
      [b.inbox_message.fields.sent_at]: '2031-01-02T03:04:05.000Z',
    },
  });
  return { lead, conversation, message };
}

/** Every method of the store, called with `typeId`. */
const calls = (store: RecordStore, typeId: string, id: string) => ({
  list: () => store.list({ typeId }),
  get: () => store.get(typeId, id),
  totals: () => store.totals({ typeId, measures: [{ fn: 'count' }] }),
  labels: () => store.labels(typeId, [id]),
  getMany: () => store.getMany(typeId, [id]),
  create: () => store.create(typeId, { values: {} }),
  update: () => store.update(typeId, id, { expectedVersion: 1, values: {} }),
  remove: () => store.remove(typeId, id, { expectedVersion: 1 }),
  history: () => store.history(typeId, id),
  computed: () => store.computed(typeId, [id]),
  recompute: () => store.recompute(typeId, [id]),
});

const dealCount = async () => {
  const all = createRecordStore({ db, schema, policy: systemPolicy(), actor });
  const result = await all.totals({ typeId: DEAL, measures: [{ fn: 'count' }] });
  return result.groups[0]?.values[0];
};

describe('inboxRecords', () => {
  it('refuses a tenant without a binding: inbox_not_bound', async () => {
    const refused = await inboxRecords(tenantId).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(InboxBindingError);
    expect((refused as InboxBindingError).code).toBe('inbox_not_bound');
  });

  it('writes and reads the three bound types as the system', async () => {
    await bindInbox(db, actor, schema);
    const inbox = await inboxRecords(tenantId);
    expect(inbox.bindings.lead.typeId).toBe(`${P}000000036003`);
    const { lead, conversation, message } = await thread(inbox);
    const b = inbox.bindings;
    expect(conversation.values[b.inbox_conversation.fields.lead]).toBe(lead.id);
    expect(message.createdBy).toBeNull();
    expect(await inbox.store.get(b.lead.typeId, lead.id)).toMatchObject({ id: lead.id });
    const listed = await inbox.store.list({ typeId: b.inbox_message.typeId });
    expect(listed.rows.map((r) => r.id)).toEqual([message.id]);
    const many = await inbox.store.getMany(b.inbox_conversation.typeId, [conversation.id]);
    expect(many.map((r) => r.id)).toEqual([conversation.id]);
    expect(await inbox.store.labels(b.inbox_conversation.typeId, [conversation.id])).toEqual({
      [conversation.id]: 'Hello',
    });
    // The audit rows of the writes name no user.
    const audit = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = await c.query(
        `select actor_user_id, request_id from tenant.audit_log
          where tenant_id = $1::uuid and object_id = $2`,
        [tenantId, message.id],
      );
      await c.query('commit');
      return rows;
    });
    expect(audit).toEqual([{ actor_user_id: null, request_id: 'inbox' }]);
  });

  it('throws on every method for a type id the tenant did not bind, and writes nothing', async () => {
    const inbox = await inboxRecords(tenantId);
    const before = await dealCount();
    // A deal of the tenant exists, so a refused read is not just an empty answer.
    const deal = await createRecordStore({ db, schema, policy: systemPolicy(), actor }).create(
      DEAL,
      { values: { [`${P}000000011301`]: 'Big', [`${P}000000011305`]: 'lead' } },
    );
    for (const typeId of [DEAL, NOTE, newId(), '', inbox.bindings.lead.typeId.toUpperCase()]) {
      for (const [name, call] of Object.entries(calls(inbox.store, typeId, deal.id))) {
        await expect(call(), `${name} ${typeId}`).rejects.toBeInstanceOf(InboxTypeNotBoundError);
      }
    }
    expect(await dealCount()).toBe((before as number) + 1);
  });

  it('a query cannot show one type id to the check and another to the store', async () => {
    const inbox = await inboxRecords(tenantId);
    let reads = 0;
    const tricky = {
      get typeId() {
        reads += 1;
        return reads === 1 ? inbox.bindings.lead.typeId : DEAL;
      },
    };
    const result = await inbox.store.list(tricky).catch((e: unknown) => e);
    // Either refused or answered for the checked (bound) type: never rows of the deal type.
    if (result instanceof Error) {
      expect(result).toBeInstanceOf(InboxTypeNotBoundError);
    } else {
      const rows = (result as { rows: { values: Record<string, unknown> }[] }).rows;
      const name = inbox.bindings.lead.fields.name;
      for (const row of rows) expect(row.values).toHaveProperty(name);
    }
  });

  it('its bindings are frozen: changing them neither works nor widens the store', async () => {
    const inbox = await inboxRecords(tenantId);
    const b = inbox.bindings as { lead: { typeId: string } };
    expect(() => {
      b.lead.typeId = DEAL;
    }).toThrow(TypeError);
    expect(Object.isFrozen(inbox.store)).toBe(true);
    await expect(inbox.store.list({ typeId: DEAL })).rejects.toBeInstanceOf(InboxTypeNotBoundError);
  });

  it('refuses a stale binding: inbox_binding_stale with the key', async () => {
    const withoutSentAt: SchemaView = structuredClone(schema);
    const message = withoutSentAt.types.find((t) => t.id === `${P}000000036002`);
    if (!message) throw new Error('no message type');
    message.fields = message.fields.filter((f) => f.key !== 'sent_at');
    const refused = await inboxRecords(tenantId, { schemaOf: async () => withoutSentAt }).catch(
      (e: unknown) => e,
    );
    expect(refused).toBeInstanceOf(InboxBindingError);
    expect((refused as InboxBindingError).code).toBe('inbox_binding_stale');
    expect((refused as InboxBindingError).issues).toEqual([
      { code: 'inbox_binding_stale', key: 'inbox_message.sent_at' },
    ]);
  });

  it('reads the binding anew on each call: the stored ids, not the keys of the moment', async () => {
    const inbox = await inboxRecords(tenantId);
    const renamed: SchemaView = structuredClone(schema);
    for (const type of renamed.types) type.key = `x_${type.key}`;
    const again = await inboxRecords(tenantId, { schemaOf: async () => renamed });
    expect(again.bindings).toEqual(inbox.bindings as InboxBindings);
  });
});
