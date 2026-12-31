// Test support of the inbox's ingest (step TINBS07): a tenant on the CRM template, published and
// bound (`bindInbox`), with the feature `inbox.core`; its channels; normalized inbound messages
// of the test and email channels; a job context to run the handler directly (parallel runs) and
// readers of the rows and records the ingest writes.
import { join } from 'node:path';
import type { ConfigDoc, Pin } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import {
  commitChange,
  getTenantDb,
  type Json,
  platformApi,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { type JobContext, registeredJobs } from '@erp/jobs';
import type { RecordRow, SchemaView } from '@erp/records';
import { testIndexTable, testRecordTable } from '@erp/records/testing';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { readFakeInboxSince, type StoredEmail } from '../../src/adapters/email.ts';
import { createConnection, metaMessaging, whatsappCloud } from '../../src/connectors/index.ts';
import { bindInbox, type InboxBindings, publishedSchema } from '../../src/inbox/binding.ts';
import type { ChannelKind, NormalizedInbound } from '../../src/inbox/channels/contract.ts';
import { sealChannelSecrets } from '../../src/inbox/channels/secrets.ts';
import type { EmailChannelSettings } from '../../src/inbox/email/config.ts';
import { INBOX_INGEST_JOB, INBOX_MESSAGE_STAGED, ingestHooks } from '../../src/inbox/ingest.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { refusalHooks } from '../../src/inbox/refusal.ts';
import type { StageChannel } from '../../src/inbox/stage.ts';
import { seedTenant } from '../../src/testing.ts';
import { crmVersion } from '../procedures/support.ts';

// The refusals of the open inbox routes are sent at once in the inbox's tests (TINB2S15b): only
// `hooks-timing.test.ts` and the timing attack of TINB2S11 wait for the real floor.
refusalHooks.floorMs = 0;

const actor = { userId: null, staffId: null, requestId: 'inbox-ingest-test' };
/**
 * `p` and six random letters. No digits: in a message, a digit beside three letters that are the code of
 * a currency ("CASE6Q6AUD") names a currency, and the budget beside it is then read as unknown.
 */
export const unique = (p: string) => {
  const random = Math.random().toString(36).slice(2, 8);
  return p + random.replace(/\d/g, (digit) => 'abcdefghij'.charAt(Number(digit)));
};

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

/** One handler run timed by `timeJobRuns`: epoch milliseconds, like `Date.now()`. */
export interface TimedRun {
  job: string;
  tenantId: string;
  /** The message id the run's event names (`inbox.ingest`), else null. */
  messageId: string | null;
  start: number;
  end: number;
}

/** The times (epoch ms) at which an ingest of a message finished its steps 2, 3 and 4. */
export type IngestSteps = Partial<Record<2 | 3 | 4, number>>;

export interface JobTimer {
  /** Every handler run since `timeJobRuns`, in the order they ended. */
  runs: TimedRun[];
  /** The step times of `inbox.ingest`, by message id (the last run of each message). */
  steps: Map<string, IngestSteps>;
  /** Puts the handlers and the ingest's step hook back. */
  stop(): void;
}

/**
 * Times every job registered now (`registeredJobs()`, so call it after `registerServerJobs()`):
 * each handler run's job, tenant, message id, start and end, and the time `inbox.ingest` ended
 * its steps 2, 3 and 4 (`ingestHooks.afterStep`). It only measures: the handler is called with
 * the same context and its result and error pass through unchanged. For the breakdown of a KPI
 * (KINB1, TINB2S17): which runs a message waited for, and where its own run spent its time.
 */
export function timeJobRuns(): JobTimer {
  const runs: TimedRun[] = [];
  const steps = new Map<string, IngestSteps>();
  const restore: (() => void)[] = [];
  for (const def of registeredJobs()) {
    const handler = def.handler;
    def.handler = async (ctx) => {
      const start = Date.now();
      try {
        return await handler.call(def, ctx);
      } finally {
        const payload = ctx.event?.payload as { messageId?: unknown } | null | undefined;
        const messageId = typeof payload?.messageId === 'string' ? payload.messageId : null;
        runs.push({ job: def.name, tenantId: ctx.tenantId, messageId, start, end: Date.now() });
      }
    };
    restore.push(() => {
      def.handler = handler;
    });
  }
  const before = ingestHooks.afterStep;
  ingestHooks.afterStep = (step, messageId) => {
    const at = steps.get(messageId) ?? {};
    if (step === 2) steps.set(messageId, { 2: Date.now() });
    else steps.set(messageId, { ...at, [step]: Date.now() });
  };
  return {
    runs,
    steps,
    stop() {
      for (const undo of restore) undo();
      ingestHooks.afterStep = before;
    },
  };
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
  const pin: Pin = { templateId: crm.id, version: await crmVersion() };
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
export async function addChannel(
  t: InboxTenant,
  kind: ChannelKind,
): Promise<StageChannel & { externalId: string }> {
  const id = newId();
  const externalId = unique(`${kind}-account-`);
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_channels (tenant_id, id, kind, name, external_id)
       values ($1::uuid, $2::uuid, $3, $4, $5)`,
      [tx.tenantId, id, kind, `${kind} channel`, externalId],
    ),
  );
  return { id, kind, externalId };
}

// ---- verified mailboxes (TINB2S16) ----

/** The routes `addVerifiedEmailChannel` and `metaChannel` claimed, for `releaseFixtureRoutes`. */
const fixtureRoutes: { tenantId: string; kind: ChannelKind; externalId: string }[] = [];

/**
 * An email channel as a finished mailbox proof leaves it (TINB2S16): `active`, its passwords
 * sealed (design D8), no token, and the route of its address claimed for it, unless `route` is
 * false (a verified channel whose address another tenant took meanwhile). For the tests of what
 * a verified mailbox does; `ownership.test.ts` runs the proof itself.
 */
export async function addVerifiedEmailChannel(
  t: { tenantId: string; db: TenantDb },
  input: {
    address: string;
    settings: EmailChannelSettings;
    password: string;
    name?: string;
    route?: boolean;
  },
): Promise<string> {
  const id = newId();
  const address = input.address.toLowerCase();
  const box = sealChannelSecrets(
    t.tenantId,
    { id, kind: 'email', externalId: address, settings: input.settings },
    { imapPassword: input.password, smtpPassword: input.password },
  );
  if (input.route !== false) {
    await platformApi().inbox_route_claim(t.tenantId, 'email', address, id);
    fixtureRoutes.push({ tenantId: t.tenantId, kind: 'email', externalId: address });
  }
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_channels
         (tenant_id, id, kind, name, status, external_id, settings, secret_box, secret_names)
       values ($1::uuid, $2::uuid, 'email', $3, 'active', $4, $5::jsonb, $6::jsonb,
               array['imapPassword', 'smtpPassword'])`,
      [
        tx.tenantId,
        id,
        input.name ?? 'Mailbox',
        address,
        JSON.stringify(input.settings),
        JSON.stringify(box),
      ],
    ),
  );
  return id;
}

/** Releases the routes `addVerifiedEmailChannel` and `metaChannel` claimed (a file's `afterAll`). */
export async function releaseFixtureRoutes(): Promise<void> {
  for (const route of fixtureRoutes.splice(0)) {
    await platformApi().inbox_route_release(route.tenantId, route.kind, route.externalId);
  }
}

// ---- Meta channels (TINB2S04) ----

/** The kinds of channel that send through a Meta connection. */
export type MetaKind = 'whatsapp' | 'messenger' | 'instagram';

/** A channel `metaChannel` made: the stage channel, its account id and its connection. */
export interface MetaChannel extends StageChannel {
  kind: MetaKind;
  externalId: string;
  connectionId: string;
}

/** The token sealed in a fixture connection: planted, so a test can look for it anywhere. */
export const META_FIXTURE_TOKEN = 'EAAGplantedFixtureToken7c41d09e';

/** A Graph account id (digits) no other test uses: the account ids are routes of one platform. */
export const uniqueGraphId = (): string =>
  `9${Date.now().toString().slice(-8)}${Math.floor(Math.random() * 1e6)
    .toString()
    .padStart(6, '0')}`;

/**
 * A Meta channel as the later procedures (TINB2S10) make it: a connection of the kind's connector
 * (`whatsapp_cloud`, or `meta_messaging` for Messenger and Instagram) with the account ids in its
 * settings and the token sealed (`createConnection`), the connector's feature granted, the channel
 * row with `connection_id` and `external_id` the account id (the phone number id, the Page id or
 * the Instagram account id), its settings repeating no account id, and its route claimed. The
 * routes are released by `releaseFixtureRoutes`.
 */
export async function metaChannel(
  t: { tenantId: string; db: TenantDb },
  kind: MetaKind,
  input: {
    externalId: string;
    /** WhatsApp: the business account (default a new id). */
    businessAccountId?: string;
    /** Instagram: the Page the account is linked to (default a new id). */
    pageId?: string;
    token?: string;
    name?: string;
  },
): Promise<MetaChannel> {
  const connector = kind === 'whatsapp' ? whatsappCloud : metaMessaging;
  const token = input.token ?? META_FIXTURE_TOKEN;
  const settings: Record<string, string> =
    kind === 'whatsapp'
      ? {
          phoneNumberId: input.externalId,
          businessAccountId: input.businessAccountId ?? uniqueGraphId(),
        }
      : kind === 'messenger'
        ? { pageId: input.externalId }
        : { pageId: input.pageId ?? uniqueGraphId(), instagramAccountId: input.externalId };
  const secrets: Record<string, string> =
    kind === 'whatsapp' ? { accessToken: token } : { pageAccessToken: token };
  await grantFeatures(t.tenantId, [connector.feature]);
  const connectionId = newId();
  await createConnection(
    t.db,
    { ...actor, requestId: newId() },
    {
      id: connectionId,
      key: unique(`${kind}_`),
      name: `${kind} connection`,
      connector: connector.key,
      settings,
      secrets,
    },
    { features: [connector.feature] },
  );
  const id = newId();
  await platformApi().inbox_route_claim(t.tenantId, kind, input.externalId, id);
  fixtureRoutes.push({ tenantId: t.tenantId, kind, externalId: input.externalId });
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_channels
         (tenant_id, id, kind, name, status, external_id, connection_id)
       values ($1::uuid, $2::uuid, $3, $4, 'active', $5, $6::uuid)`,
      [tx.tenantId, id, kind, input.name ?? `${kind} channel`, input.externalId, connectionId],
    ),
  );
  return { id, kind, externalId: input.externalId, connectionId };
}

/** The verification messages the platform sent to `address` since `since` (the test provider). */
export async function verificationMails(address: string, since: number): Promise<StoredEmail[]> {
  return (await readFakeInboxSince(address, since)).filter((m) => m.tenantId === null);
}

/**
 * A captured platform message as it arrives in the mailbox: raw MIME with its sender, recipient
 * and subject (each may be replaced, to forge one).
 */
export function arrivedRaw(
  mail: StoredEmail,
  over: { from?: string; subject?: string; date?: Date } = {},
): string {
  return [
    `From: ${over.from ?? mail.from}`,
    `To: ${mail.to}`,
    `Subject: ${over.subject ?? mail.subject}`,
    `Date: ${(over.date ?? new Date(mail.sentAt)).toUTCString()}`,
    `Message-ID: <${mail.id}@platform.example.test>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    '',
    mail.text,
    '',
  ].join('\r\n');
}

/**
 * The real proof of a mailbox the tests reach: the verification message the platform sent to
 * the address since `since` is put into the mailbox with `deliver`, so the channel's own poll
 * (or `inbox.channels.verify`) finds it. Answers the message delivered.
 */
export async function deliverVerification(
  address: string,
  since: number,
  deliver: (raw: string) => unknown,
): Promise<StoredEmail> {
  const mails = await verificationMails(address, since);
  const last = mails.at(-1);
  if (last === undefined) throw new Error(`no verification message was sent to ${address}`);
  deliver(arrivedRaw(last));
  return last;
}

/**
 * Gives the leads `leadIds` one address that the channel of somebody on each of them gave: what a
 * `shared_channel_key` suggestion says of a pair. Verified where that person's channel verifies it.
 */
export const shareKey = (t: Pick<InboxTenant, 'db'>, ...leadIds: string[]) =>
  inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_identity_keys
         (tenant_id, kind, value, identity_id, lead_id, source)
       select distinct on (i.lead_id) $1::uuid, 'email', $3, i.id, i.lead_id, 'channel'
         from tenant.inbox_identities i
        where i.tenant_id = $1::uuid and i.lead_id = any($2::uuid[])
        order by i.lead_id, i.id
       returning lead_id`,
      [tx.tenantId, leadIds, `${unique('shared')}@example.test`],
    ),
  );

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

/**
 * An inbound email from `from`, in the thread `thread`, as the email adapter normalizes it: a genuine
 * one, whose sender the receiving server proved (`email/sender-proof.ts`).
 */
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
    metadata: { senderProven: true },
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
    remainingMs: () => 20_000,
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
