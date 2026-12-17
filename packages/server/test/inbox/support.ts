// Test support of the inbox's ingest (step TINBS07): a tenant on the CRM template, published and
// bound (`bindInbox`), with the feature `inbox.core`; its channels; normalized inbound messages
// of the test and email channels; a job context to run the handler directly (parallel runs) and
// readers of the rows and records the ingest writes.
import { join } from 'node:path';
import type { ConfigDoc, Pin } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { commitChange, getTenantDb, type Json, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import type { RecordRow, SchemaView } from '@erp/records';
import { testIndexTable, testRecordTable } from '@erp/records/testing';
import { readTemplate, seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { bindInbox, type InboxBindings, publishedSchema } from '../../src/inbox/binding.ts';
import type { ChannelKind, NormalizedInbound } from '../../src/inbox/channels/contract.ts';
import { INBOX_INGEST_JOB, INBOX_MESSAGE_STAGED } from '../../src/inbox/ingest.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { refusalHooks } from '../../src/inbox/refusal.ts';
import type { StageChannel } from '../../src/inbox/stage.ts';
import { seedTenant } from '../../src/testing.ts';

// The refusals of the open inbox routes are sent at once in the inbox's tests (TINB2S15b): only
// `hooks-timing.test.ts` and the timing attack of TINB2S11 wait for the real floor.
refusalHooks.floorMs = 0;

const actor = { userId: null, staffId: null, requestId: 'inbox-ingest-test' };
export const unique = (p: string) => `${p}${Math.random().toString(36).slice(2, 8)}`;

export interface InboxTenant {
  tenantId: string;
  db: TenantDb;
  schema: SchemaView;
  bindings: InboxBindings;
}

/**
 * The tables a KPI run of the inbox fills, in the order `removeKpiRows` empties them: the inbox
 * rows that name records first, the records and their index last.
 */
const KPI_FILLED_TABLES = [
  'inbox_message_parts',
  'inbox_messages',
  'inbox_lead_state',
  'inbox_identity_keys',
  'inbox_identities',
  'inbox_threads',
] as const;

/**
 * Removes the rows a full KPI run (`INBOX_KPI=1`) made in its own tenants and analyzes, so the
 * database the other test files share keeps the shape of their own data: the records the full
 * forms of KINB1, KINB3 and KINB12 left behind changed the plans
 * `packages/records/test/index-plan-statements.test.ts` checks (TINBS15). Answers the records
 * left in those tenants (0).
 */
export async function removeKpiRows(tenantIds: readonly string[]): Promise<number> {
  let left = 0;
  for (const tenantId of tenantIds) {
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      for (const table of [
        ...KPI_FILLED_TABLES.map((t) => `tenant.${t}`),
        testIndexTable(),
        testRecordTable(),
      ]) {
        await c.query(`delete from ${table} where tenant_id = $1::uuid`, [tenantId]);
      }
      const [row] = await c.query<{ n: number }>(
        `select count(*)::int as n from ${testRecordTable()} where tenant_id = $1::uuid`,
        [tenantId],
      );
      left += row?.n ?? 0;
      await c.query('commit');
    });
  }
  await withConn('migrator', 'tenant', async (c) => {
    await c.query(`analyze ${testRecordTable()}`);
    await c.query(`analyze ${testIndexTable()}`);
  });
  return left;
}

/** One write of a test, through `commitChange` (audit row and outbox event included). */
export function inChange<T>(db: TenantDb, apply: (tx: TenantWriteTx) => Promise<T>): Promise<T> {
  return commitChange(db, {
    actor: { ...actor, requestId: newId() },
    action: 'inboxtest.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'inboxtest.noise', payload: {} }],
  });
}

/** Grants `features` to the tenant (inbox keys are on no plan: they start off). */
export async function grantFeatures(tenantId: string, features: readonly string[]): Promise<void> {
  const grant = Object.fromEntries(features.map((key) => [key, true]));
  await withConn('migrator', 'platform', async (c) => {
    for (const key of features) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [tenantId, JSON.stringify(grant)],
    );
  });
}

/** A new tenant with the CRM template published, the inbox bound and `inbox.core` granted. */
export async function inboxTenant(prefix = 'ining'): Promise<InboxTenant> {
  const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
  const seeded = await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, actor, join(templatesDir, 'crm')),
  );
  const pin: Pin = { templateId: crm.id, version: seeded.version };
  const tenant = await seedTenant({
    subdomain: unique(prefix),
    plan: 'standard',
    users: [`${unique('o')}@inbox-ingest.test`],
  });
  const db = getTenantDb(tenant.tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [pin],
    doc: { schemaVersion: crm.doc.schemaVersion, objects: [] },
  });
  const schema = await publishedSchema(tenant.tenantId);
  const bindings = await bindInbox(db, actor, schema);
  await grantFeatures(tenant.tenantId, ['inbox.core']);
  return { tenantId: tenant.tenantId, db, schema, bindings };
}

/** A channel of the tenant (`tenant.inbox_channels`). */
export async function addChannel(t: InboxTenant, kind: ChannelKind): Promise<StageChannel> {
  const id = newId();
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_channels (tenant_id, id, kind, name, external_id)
       values ($1::uuid, $2::uuid, $3, $4, $5)`,
      [tx.tenantId, id, kind, `${kind} channel`, unique(`${kind}-account-`)],
    ),
  );
  return { id, kind };
}

export interface MessageInput {
  id?: string;
  from?: string;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  text?: string | null;
  sentAt?: string;
}

/** An inbound message of the test channel, as its adapter would normalize it. */
export function testMessage(input: MessageInput = {}): NormalizedInbound {
  return {
    channel: 'test',
    externalAccountId: 'test-account',
    externalMessageId: input.id ?? unique('msg-'),
    externalThreadId: null,
    sender: {
      externalId: input.from ?? unique('visitor-'),
      displayName: input.name === undefined ? 'Pat' : input.name,
      phone: input.phone ?? null,
      email: input.email ?? null,
    },
    sentAt: input.sentAt ?? new Date().toISOString(),
    kind: 'text',
    text: input.text === undefined ? 'Hello' : input.text,
    attachments: [],
    location: null,
    interactiveReply: null,
    reaction: null,
    replyToExternalMessageId: null,
    email: null,
    metadata: {},
  };
}

/** An inbound email from `from`, in the thread `thread`, as the email adapter normalizes it. */
export function emailMessage(input: {
  from: string;
  name?: string | null;
  thread: string | null;
  subject?: string;
  text?: string;
  id?: string;
  sentAt?: string;
}): NormalizedInbound {
  const id = input.id ?? `<${unique('m')}@example.test>`;
  return {
    channel: 'email',
    externalAccountId: 'inbox@example.test',
    externalMessageId: id,
    externalThreadId: input.thread,
    sender: {
      externalId: input.from,
      displayName: input.name ?? null,
      phone: null,
      email: input.from,
    },
    sentAt: input.sentAt ?? new Date().toISOString(),
    kind: 'text',
    text: input.text ?? 'Hello by email',
    attachments: [],
    location: null,
    interactiveReply: null,
    reaction: null,
    replyToExternalMessageId: null,
    email: {
      messageIdHeader: id,
      inReplyTo: null,
      references: [],
      subject: input.subject ?? 'A question',
      from: { address: input.from, name: input.name ?? null },
      to: [{ address: 'inbox@example.test', name: null }],
      cc: [],
    },
    metadata: {},
  };
}

/** A job context of `inbox.ingest` for an event naming `messageId`, to run the handler directly. */
export function jobContext(t: InboxTenant, messageId: string): JobContext {
  const eventId = newId();
  return {
    job: INBOX_INGEST_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
    event: {
      id: eventId,
      topic: INBOX_MESSAGE_STAGED,
      payload: { messageId } as Json,
      createdAt: new Date(),
    },
    idempotencyKey: `${INBOX_INGEST_JOB}:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  };
}

/** The staging row of a message. */
export async function messageRow(t: InboxTenant, messageId: string) {
  const [row] = await t.db.read((tx) =>
    tx.query<{
      state: string;
      conversation_id: string;
      conversation_command_id: string | null;
      command_id: string;
      payload: unknown;
      type_id: string;
    }>(
      `select state, conversation_id, conversation_command_id, command_id, payload, type_id
         from tenant.inbox_messages where tenant_id = $1::uuid and message_id = $2::uuid`,
      [tx.tenantId, messageId],
    ),
  );
  return row;
}

/** Rows of a query in the tenant. */
export function rows<R extends Record<string, unknown>>(
  t: InboxTenant,
  sql: string,
  params: unknown[] = [],
): Promise<R[]> {
  return t.db.read((tx) => tx.query<R>(sql, [tx.tenantId, ...params]));
}

/** Every record of an inbox type of the tenant, read through the inbox's store. */
export async function recordsOf(
  t: InboxTenant,
  key: 'lead' | 'inbox_conversation' | 'inbox_message',
): Promise<RecordRow[]> {
  const { store } = await inboxRecords(t.tenantId);
  const out: RecordRow[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await store.list({
      typeId: t.bindings[key].typeId,
      limit: 200,
      ...(cursor ? { cursor } : {}),
    });
    out.push(...page.rows);
    if (!page.nextCursor) return out;
    cursor = page.nextCursor;
  }
}

/** The value of a bound field of a record. */
export function fieldValue<K extends keyof InboxBindings>(
  t: InboxTenant,
  key: K,
  row: RecordRow | undefined,
  field: keyof InboxBindings[K]['fields'] & string,
): unknown {
  const fields = t.bindings[key].fields as Record<string, string>;
  return row?.values[fields[field] as string];
}
