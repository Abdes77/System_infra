// Files from outside stop at the workspace's storage limit, and no customer's message is lost for it
// (TINB4S08g; QINB.70). A website visitor's upload goes through the widget's public routes, an email
// through `pollEmail`, a WhatsApp picture through Meta's webhook, the ingest and `inbox.media.fetch`.
// Every case sets the limits it needs (`storage.bytes`, and whether they enforce) and starts without
// a stored file, so a limit is the number of bytes there is room for. The file at the limit is a PNG
// of `SIZE` bytes. Also here: the text of the notice about a stranger's emergency (F-TINB4-S08f-6).
//
// That the limits of one workspace are never read for another is a case of `isolation/inbox.test.ts`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import {
  createTestEgress,
  type RecordedRequest,
  startTestServer,
  type TestReply,
  type TestServer,
} from '@erp/egress/testing';
import type { JobContext } from '@erp/jobs';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { modelHooks } from '../../src/adapters/model.ts';
import { WHATSAPP_MEDIA_HOST } from '../../src/connectors/index.ts';
import { inboxModelHooks } from '../../src/inbox/ai/model.ts';
import { replyHooks } from '../../src/inbox/ai/reply/claim.ts';
import { INBOX_REPLY_JOB, runReply } from '../../src/inbox/ai/reply/job.ts';
import { setMailTransportForTests } from '../../src/inbox/email/mailbox.ts';
import { INBOX_EMAIL_POLL_JOB, pollEmail } from '../../src/inbox/email/poll.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../src/inbox/ingest.ts';
import { bindLeads, type LeadMap } from '../../src/inbox/leads/binding.ts';
import { assessAsked } from '../../src/inbox/leads/job.ts';
import { INBOX_LEADS_ASSESS_JOB } from '../../src/inbox/leads/match.ts';
import { lockAll } from '../../src/inbox/leads-resolve.ts';
import { fetchMedia, INBOX_MEDIA_FETCH_JOB } from '../../src/inbox/media.ts';
import { GRAPH_HOST } from '../../src/inbox/meta/graph.ts';
import { metaSignature } from '../../src/inbox/meta/signature.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { inboxText } from '../../src/inbox/text.ts';
import { WIDGET_MAX_PENDING_FILES } from '../../src/inbox/widget/service.ts';
import { tenantAllowance } from '../../src/middleware/allowance.ts';
import type { TenantState } from '../../src/middleware/tenant-state.ts';
import { renderWithAccess } from '../../src/notifications/render.ts';
import { INBOX_META_HOOK_PATH } from '../../src/routes/inbox-hooks.ts';
import type { TestApp } from '../../src/testing.ts';
import { sha256Hex, useLocalStore } from '../files/support.ts';
import { callTools, say } from './ai/conversations.ts';
import { TEST_BUSINESS } from './ai/fixtures.ts';
import {
  CUSTOMER,
  IMAP_HOST,
  INBOX,
  MAIL_PASSWORD,
  rawEmail,
  SMTP_HOST,
} from './email/fixtures.ts';
import { createFakeMailTransport, type FakeMailTransport } from './email/mail-server.ts';
import { mid, inboundMessage as pageMessage } from './messenger/fixtures.ts';
import {
  addVerifiedEmailChannel,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  type MetaChannel,
  messageRow,
  metaChannel,
  releaseFixtureRoutes,
  rows,
  unique,
  uniqueGraphId,
} from './support.ts';
import { createFakeGraph } from './whatsapp/fake-graph.ts';
import { inboundMessage as whatsappMessage } from './whatsapp/fixtures.ts';
import {
  hostOf,
  postMessages,
  postSession,
  releaseWidgetRoutes,
  shapeOf,
  type WidgetChannel,
  widgetApp,
  widgetChannel,
} from './widget/http-support.ts';

vi.mock('../../src/binding/by-keys.ts', async (original) =>
  (await import('./published-once.ts')).publishedOnce(await original(), { bindings: true }),
);
// Counted: nothing but a file from outside asks for the limits in the runs of this file.
vi.mock('../../src/middleware/allowance.ts', async (original) => {
  const real = await original<typeof import('../../src/middleware/allowance.ts')>();
  return { ...real, tenantAllowance: vi.fn(real.tenantAllowance) };
});

/** A PNG of one pixel's header: signature and IHDR. */
const PNG = new Uint8Array([
  ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  ...[0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52],
  ...[0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89],
]);
const SIZE = PNG.byteLength;
/** A host of Meta's CDN, from which the pictures of a Messenger message are downloaded. */
const CDN_HOST = 'scontent.xx.fbcdn.net';
/** The start of a Windows program: a type the inbox does not keep. */
const PROGRAM = new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0, 0xff, 0xff, 0, 0]);
const NOTE = inboxText('message.attachmentNotStored');
const ANSWER = 'We will have a look at your roof tomorrow.';
const APP_SECRET = `meta-app-secret-${newId()}`;
const savedSecret = process.env.META_APP_SECRET;
const defaultRuntime = inboxModelHooks.runtime;

let t: InboxTenant;
let app: TestApp;
let host: string;
let widget: WidgetChannel;
let whatsapp: MetaChannel;
let messenger: MetaChannel;
let mailbox: FakeMailTransport;
let meta: TestServer;
/** The size `media_info` declares of the next picture. */
let declared = SIZE;
/** What the CDN answers next for a path, before the picture it has for every path. */
const cdnFirst = new Map<string, TestReply>();

beforeAll(async () => {
  useLocalStore();
  process.env.META_APP_SECRET = APP_SECRET;
  const graph = createFakeGraph({ mediaBytes: PNG });
  meta = await startTestServer((req: RecordedRequest): TestReply => {
    if (req.path.startsWith('/v/')) {
      const first = cdnFirst.get(req.path);
      cdnFirst.delete(req.path);
      return first ?? { status: 200, headers: { 'content-type': 'image/png' }, body: PNG };
    }
    const reply = graph.handle(req);
    if (!/^\/v\d+\.\d+\/\d+$/.test(req.path)) return reply;
    const info = { ...JSON.parse(String(reply.body)), file_size: declared };
    return { ...reply, body: JSON.stringify(info) };
  });
  const hosts = [GRAPH_HOST, WHATSAPP_MEDIA_HOST, CDN_HOST];
  const target = { address: '127.0.0.1', port: meta.port };
  setEgressForTests(
    createTestEgress({
      resolve: Object.fromEntries(hosts.map((h) => [h, ['127.0.0.1']])),
      allowAddresses: ['127.0.0.1'],
      connect: Object.fromEntries(hosts.map((h) => [h, target])),
    }),
  );
  mailbox = createFakeMailTransport();
  setMailTransportForTests(mailbox);

  t = await inboxTenant('instore');
  await grantFeatures(t.tenantId, ['inbox.widget', 'inbox.email', 'inbox.ai.reply']);
  host = await hostOf(t.tenantId);
  app = widgetApp();
  widget = await widgetChannel(t);
  whatsapp = await metaChannel(t, 'whatsapp', { externalId: uniqueGraphId() });
  messenger = await metaChannel(t, 'messenger', { externalId: uniqueGraphId() });
  await addVerifiedEmailChannel(t, {
    address: `${unique('office-')}@${INBOX.split('@')[1]}`,
    settings: {
      imap: { host: IMAP_HOST, port: 993, username: INBOX },
      smtp: { host: SMTP_HOST, port: 587, username: INBOX },
      fromName: null,
      folder: 'INBOX',
    },
    password: MAIL_PASSWORD,
  });
  const ai = { enabled: true, hours: { afterHoursMode: 'normal' }, business: TEST_BUSINESS };
  await inChange(t.db, async (tx) => {
    await tx.query(
      `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set ai = excluded.ai`,
      [tx.tenantId, JSON.stringify(ai)],
    );
    await tx.query(`update tenant.inbox_channels set ai_mode = 'auto' where tenant_id = $1::uuid`, [
      tx.tenantId,
    ]);
  });
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
  replyHooks.now = () => new Date(Date.now() + 6_000); // past the debounce
  modelHooks.languageModel = new MockLanguageModelV4({ doGenerate: async () => say(ANSWER) });
  await poll(); // the cursor of an empty folder
}, 120_000);

afterAll(async () => {
  modelHooks.languageModel = null;
  inboxModelHooks.runtime = defaultRuntime;
  replyHooks.now = () => new Date();
  setMailTransportForTests(null);
  setEgressForTests(null);
  if (savedSecret === undefined) delete process.env.META_APP_SECRET;
  else process.env.META_APP_SECRET = savedSecret;
  await meta?.close();
  await releaseWidgetRoutes();
  await releaseFixtureRoutes();
  vi.unstubAllEnvs();
}, 30_000);

beforeEach(async () => {
  declared = SIZE;
  await setLimits({});
  // No case starts with a file of the one before.
  await inChange(t.db, (tx) =>
    tx.query(
      `update tenant.file_objects set deleted_at = now()
        where tenant_id = $1::uuid and deleted_at is null`,
      [tx.tenantId],
    ),
  );
  vi.mocked(tenantAllowance).mockClear();
});

// ---- the limits, and what is stored ----

const LIMIT = 'storage.bytes';
/** The limits that refuse past `bytes`, those that only observe, and none for files. */
const enforced = (bytes: number) => ({ [LIMIT]: bytes, 'limits.enforce': 1 });
const observed = (bytes: number) => ({ [LIMIT]: bytes, 'limits.enforce': 0 });
const NO_LIMIT = { 'limits.enforce': 1 };

const platform = (sql: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(sql, params));
/** The workspace's own limits, in place of those of the case before. */
const setLimits = (limits: Record<string, number>) =>
  platform('update platform.tenant_overrides set limits = $2::jsonb where tenant_id = $1::uuid', [
    t.tenantId,
    JSON.stringify(limits),
  ]);

/** The files of the workspace: state, size, and whether a record holds them. */
const files = () =>
  rows<{ id: string; status: string; size: number; held: boolean }>(
    t,
    `select id::text as id, status, size::int as size, record_id is not null as held
       from tenant.file_objects where tenant_id = $1::uuid and deleted_at is null order by id`,
  );

// ---- a website visitor ----

async function visitor(): Promise<string> {
  const res = await postSession(app, host, { key: widget.key });
  expect(res.status).toBe(200);
  return ((await res.json()) as { token: string }).token;
}
const startUpload = (token: string, size = SIZE) =>
  postMessages(app, host, token, {
    uploadStart: { name: 'roof.png', size, type: 'image/png', sha256: sha256Hex(PNG) },
  });
/** The status of each start, sorted. */
const statuses = async (starts: Promise<Response>[]) =>
  (await Promise.all(starts)).map((res) => res.status).sort((x, y) => x - y);

describe("a website visitor's upload", () => {
  it.each([
    ['one byte under the limit', enforced(SIZE + 1), 200],
    ['at the limit', enforced(SIZE), 200],
    ['one byte past the limit', enforced(SIZE - 1), 401],
    ['past a limit of 0', enforced(0), 401],
    ['without a limit', NO_LIMIT, 200],
    ['past a limit that only observes', observed(1), 200],
  ])('%s', async (_name, limits, status) => {
    await setLimits(limits);
    const token = await visitor();
    expect((await startUpload(token)).status).toBe(status);
    expect(await files()).toHaveLength(status === 200 ? 1 : 0);
  });

  it('is refused like anything else, without a row, a link or a number, and the visitor can still write', async () => {
    await setLimits(enforced(SIZE - 1));
    const token = await visitor();
    const refused = await shapeOf(await startUpload(token));
    expect(refused).toEqual(await shapeOf(await startUpload('no.token')));
    // The one number is the status, which every refusal has.
    expect(refused.body.replaceAll(String(refused.status), '')).not.toMatch(/\d|limit|stor|plan/i);
    expect(await files()).toEqual([]);
    const [session] = await rows<{ pending: number }>(
      t,
      `select cardinality(pending_files) as pending from tenant.inbox_widget_sessions
        where tenant_id = $1::uuid order by created_at desc limit 1`,
    );
    expect(session?.pending).toBe(0);
    const text = await postMessages(app, host, token, { text: 'My roof leaks.' });
    expect(text.status).toBe(200);
  });

  it.each([
    ['the limits enforce', enforced(3 * SIZE)],
    ['the amounts of this company hold', { [LIMIT]: 3 * SIZE, 'limits.enforce_quotas': 1 }],
  ])(
    'where %s: counts what other visitors started and did not send, also at the same moment',
    async (_where, limits) => {
      await setLimits(limits);
      const tokens = await Promise.all(Array.from({ length: 5 }, visitor));
      expect(await statuses(tokens.map((token) => startUpload(token)))).toEqual([
        200, 200, 200, 401, 401,
      ]);
      expect(await files()).toHaveLength(3);
      const late = await visitor();
      expect((await startUpload(late, 1)).status).toBe(401);
    },
  );

  it(`a session holds at most ${WIDGET_MAX_PENDING_FILES} unsent uploads, whatever room there is`, async () => {
    await setLimits(enforced(100 * SIZE));
    const token = await visitor();
    const starts = Array.from({ length: WIDGET_MAX_PENDING_FILES + 2 }, () => startUpload(token));
    expect(await statuses(starts)).toEqual([200, 200, 200, 401, 401]);
  });

  it('past a limit that only observes waits for no other start, and is counted once it is written', async () => {
    const counted = async () => {
      const [found] = await platform(
        `select coalesce(sum(value), 0)::int as n from platform.usage_daily
          where tenant_id = $1::uuid and metric = 'over.storage.bytes'`,
        [t.tenantId],
      );
      return Number(found?.n);
    };
    await setLimits(observed(1));
    const token = await visitor();
    const before = await counted();
    // Another start holds the workspace's lock to the end of its change.
    const during = await inChange(t.db, async (tx) => {
      await lockAll(tx, [`inbox.widget.upload:${tx.tenantId}`]);
      return Promise.race([
        startUpload(token).then((res) => res.status),
        new Promise((resolve) => setTimeout(() => resolve('waited'), 1_500)),
      ]);
    });
    expect(during).toBe(200);
    expect(await counted()).toBe(before + 1);
    await startUpload(token);
    await startUpload(token);
    expect(await counted()).toBe(before + WIDGET_MAX_PENDING_FILES);
    // A start that is refused for the session's own three writes nothing, and counts nothing.
    expect((await startUpload(token)).status).toBe(401);
    expect(await counted()).toBe(before + WIDGET_MAX_PENDING_FILES);
  });

  it('started while there was room is sent when other files took it since: at most what was unsent passes the limit', async () => {
    await setLimits(enforced(2 * SIZE));
    const started = await Promise.all(
      Array.from({ length: 2 }, async () => {
        const token = await visitor();
        const res = await startUpload(token);
        expect(res.status).toBe(200);
        const { fileId, upload } = (await res.json()) as {
          fileId: string;
          upload: { url: string; method: string; headers: Record<string, string> };
        };
        const { method, headers } = upload;
        const link = new URL(upload.url, `https://${host}`);
        const put = await app.fetch(new Request(link, { method, headers, body: PNG as BodyInit }));
        expect(put.status).toBe(200);
        return { token, fileId };
      }),
    );
    // The attachments of messages do not count what visitors have not sent.
    for (let i = 0; i < 2; i += 1) expect((await shown(await picture())).files).toBe(1);
    expect((await shown(await picture())).files).toBe(0);
    for (const { token, fileId } of started) {
      const sent = await postMessages(app, host, token, { text: 'My roof', fileId });
      expect(sent.status).toBe(200);
    }
    expect((await files()).map((file) => file.status)).toEqual(Array(4).fill('scanning'));
    expect((await startUpload(await visitor(), 1)).status).toBe(401);
  });

  it('a trial has the storage limit of its offer', async () => {
    const offer = newId();
    await platform(
      `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, limits, created_by)
       values ($1::uuid, 'campaign', $2, 'standard', 14, false, $3::jsonb, $4::uuid)`,
      [offer, `ins-${offer.slice(-12)}`, JSON.stringify(enforced(SIZE)), newId()],
    );
    const trial = (ends: string | null, id: string | null) =>
      platform(
        `insert into platform.tenant_billing (tenant_id, trial_ends_at, trial_offer_id)
         values ($1::uuid, $2::timestamptz, $3::uuid)
         on conflict (tenant_id) do update
           set trial_ends_at = excluded.trial_ends_at, trial_offer_id = excluded.trial_offer_id`,
        [t.tenantId, ends, id],
      );
    await trial(new Date(Date.now() + 86_400_000).toISOString(), offer);
    try {
      const token = await visitor();
      expect((await startUpload(token, SIZE + 1)).status).toBe(401);
      expect((await startUpload(token)).status).toBe(200);
      const message = await picture();
      expect(await shown(message)).toEqual({ body: 'The ceiling', files: 1 });
    } finally {
      await trial(null, null);
    }
  });
});

// ---- messages with files ----

/** The message as members read it: its text and how many files it has. */
async function shown(messageId: string) {
  const { store, bindings } = await inboxRecords(t.tenantId);
  const { typeId, fields } = bindings.inbox_message;
  const values = (await store.get(typeId, messageId))?.values;
  const held = values?.[fields.attachments as string];
  return { body: values?.[fields.body], files: Array.isArray(held) ? held.length : 0 };
}

/** The events a run finished (the runner's "done" mark of `ctx.commit`). */
const done = new Set<string>();

function contextOf(
  job: string,
  event?: JobContext['event'],
  over: Partial<JobContext> = {},
): JobContext {
  const id = event?.id ?? newId();
  return {
    job,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${id}` },
    ...(event ? { event } : {}),
    idempotencyKey: `${job}:${id}`,
    commit: async (change) => {
      const out = await commitChange(t.db, change);
      done.add(id);
      return out;
    },
    ...over,
  };
}

const mediaEvents = async (messageId: string) =>
  (
    await rows<{ id: string; payload: Json; at: Date }>(
      t,
      `select id::text as id, payload, created_at as at from tenant.outbox
        where tenant_id = $1::uuid and topic = $2 and payload->>'messageId' = $3
        order by created_at, id`,
      [`job.${INBOX_MEDIA_FETCH_JOB}`, messageId],
    )
  ).map(({ id, payload, at }) => ({
    id,
    topic: `job.${INBOX_MEDIA_FETCH_JOB}`,
    payload,
    createdAt: at,
  }));
/** One run of the media job for the message's oldest event that is not finished; false without one. */
async function mediaRun(messageId: string, over: Partial<JobContext> = {}): Promise<boolean> {
  const event = (await mediaEvents(messageId)).find((e) => !done.has(e.id));
  if (!event) return false;
  // Nothing of this job waits for a later run of the same event.
  expect(await fetchMedia(contextOf(INBOX_MEDIA_FETCH_JOB, event, over))).toBeUndefined();
  done.add(event.id);
  return true;
}
/** The media job as the worker runs it, until no event of the message is left. */
async function runMedia(messageId: string): Promise<void> {
  while (await mediaRun(messageId));
}
/** The staged message stored as the ingest does it, its files not fetched yet. */
async function ingest(messageId: string): Promise<string> {
  await ingestStaged(jobContext(t, messageId));
  expect((await messageRow(t, messageId))?.state).toBe('stored');
  return messageId;
}
/** The staged message stored as the jobs do it, with its files. */
async function store(messageId: string): Promise<string> {
  await runMedia(await ingest(messageId));
  return messageId;
}
const stagedAs = async (externalId: string) => {
  const found = await rows<{ id: string }>(
    t,
    `select message_id::text as id from tenant.inbox_messages
      where tenant_id = $1::uuid and direction = 'in' and external_id = $2`,
    [externalId],
  );
  expect(found).toHaveLength(1);
  return found[0]?.id as string;
};

/** A body Meta signs, sent to the webhook. */
async function hook(raw: string): Promise<void> {
  const res = await app.fetch(
    new Request(`https://app.erp.test${INBOX_META_HOOK_PATH}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': metaSignature(APP_SECRET, raw),
      },
      body: raw,
    }),
  );
  expect(res.status).toBe(200);
}

/** A picture a customer sends on WhatsApp, through Meta's webhook; nothing fetched yet. */
async function pictureArrives(): Promise<string> {
  const id = unique('wamid.');
  const image = { id: uniqueGraphId(), mime_type: 'image/png', caption: 'The ceiling' };
  const from = `1650${Math.floor(1e6 + Math.random() * 8e6)}`;
  const options = { phoneNumberId: whatsapp.externalId, from, fromUserId: null, id };
  await hook(JSON.stringify(whatsappMessage('image', { image }, options)));
  return ingest(await stagedAs(id));
}
/** The same, with the jobs that fetch it. */
const picture = async () => {
  const message = await pictureArrives();
  await runMedia(message);
  return message;
};

/** A Messenger message with a picture at each of `paths`; nothing fetched yet. */
async function pageMessageArrives(paths: string[]): Promise<string> {
  const id = mid();
  const attachments = paths.map((path) => ({
    type: 'image',
    payload: { url: `https://${CDN_HOST}${path}` },
  }));
  const options = { accountId: messenger.externalId, from: uniqueGraphId() };
  await hook(JSON.stringify(pageMessage({ mid: id, text: 'Three', attachments }, options)));
  return ingest(await stagedAs(id));
}
/** Paths of pictures no other case has, and how often each was downloaded. */
const paths = (count: number) => Array.from({ length: count }, () => `/v/${unique('p')}.png`);
const downloads = (of: string[]) =>
  of.map((path) => meta.requests.filter((req) => req.path === path).length);

const poll = () => pollEmail(contextOf(INBOX_EMAIL_POLL_JOB));
/** The mail of a provider id, staged by a poll. */
const polled = async (id: string) => {
  await poll();
  return stagedAs(id);
};
/** An email with `count` pictures comes into the mailbox; its message id. */
function mailArrives(count: number): string {
  const id = `<${unique('mail')}@example.com>`;
  const uid = (mailbox.folder.messages.at(-1)?.uid ?? 0) + 1;
  const attachments = Array.from({ length: count }, (_, i) => ({
    fileName: `roof-${i + 1}.png`,
    mimeType: 'image/png',
    bytes: PNG,
  }));
  const from = `${unique('c')}.${CUSTOMER}`;
  const raw = rawEmail({ messageId: id, from, text: 'The roof', attachments });
  mailbox.folder.messages.push({ uid, raw });
  return id;
}
/** An email with `count` pictures, through the poll and the jobs; its text is "The roof". */
async function email(count: number): Promise<string> {
  const id = mailArrives(count);
  await poll();
  await poll(); // a second run finds nothing new
  return store(await stagedAs(id));
}

/** What a message is told as: its own text, with one note for each file that was not kept. */
const withNotes = (text: string, notes: number) =>
  [text, Array.from({ length: notes }, () => NOTE).join('\n')].filter((x) => x !== '').join('\n\n');

/** One turn of the AI in the conversation of the message; the texts that wait to go out after it. */
async function answers(messageId: string): Promise<unknown[]> {
  const conversationId = (await messageRow(t, messageId))?.conversation_id as string;
  const payload = { conversationId, messageId, direction: 'in', author: 'customer' };
  const event = { id: newId(), topic: INBOX_MESSAGE_STORED, payload, createdAt: new Date() };
  await runReply(contextOf(INBOX_REPLY_JOB, event));
  const sent = await rows<{ id: string }>(
    t,
    `select message_id::text as id from tenant.inbox_messages
      where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'`,
    [conversationId],
  );
  return Promise.all(sent.map(async ({ id }) => (await shown(id)).body));
}

const noticesOfFiles = () =>
  rows(t, 'select id from tenant.notifications where tenant_id = $1::uuid');

describe.each([
  ['a WhatsApp picture', 'The ceiling', picture],
  ['an email attachment', 'The roof', () => email(1)],
] as const)('%s', (_kind, text, arrives) => {
  it.each([
    ['one byte under the limit', enforced(SIZE + 1), 1],
    ['at the limit', enforced(SIZE), 1],
    ['one byte past the limit', enforced(SIZE - 1), 0],
    ['past a limit of 0', enforced(0), 0],
    ['without a limit', NO_LIMIT, 1],
    ['past a limit that only observes', observed(1), 1],
  ])('%s: the message is there, with its file or a note', async (_name, limits, kept) => {
    await setLimits(limits);
    const message = await arrives();
    expect(await shown(message)).toEqual({ body: withNotes(text, 1 - kept), files: kept });
    const held = { status: 'scanning', size: SIZE, held: true };
    expect(await files()).toMatchObject(kept === 1 ? [held] : []);
  });

  it('that is not kept: the customer is answered, and nobody gets a notice of it', async () => {
    await setLimits(enforced(SIZE - 1));
    const before = (await noticesOfFiles()).length;
    expect(await answers(await arrives())).toEqual([expect.stringContaining(ANSWER)]);
    expect(await noticesOfFiles()).toHaveLength(before);
  });
});

describe('more of the files that come with a message', () => {
  it('the bytes that came count, not the size that was declared', async () => {
    await setLimits(enforced(SIZE - 1));
    declared = 1;
    expect(await shown(await picture())).toEqual({ body: withNotes('The ceiling', 1), files: 0 });
    expect(await files()).toEqual([]);
  });

  it('of three files of one email those are kept there is room for', async () => {
    await setLimits(enforced(2 * SIZE + 1));
    expect(await shown(await email(3))).toEqual({ body: withNotes('The roof', 1), files: 2 });
    expect(await files()).toHaveLength(2);
  });

  it('a job that runs twice writes one note', async () => {
    await setLimits(enforced(SIZE - 1));
    const message = await picture();
    const refused = { body: withNotes('The ceiling', 1), files: 0 };
    expect(await shown(message)).toEqual(refused);
    const events = await mediaEvents(message);
    expect(events).toHaveLength(1);
    for (const event of events) await fetchMedia(contextOf(INBOX_MEDIA_FETCH_JOB, event));
    expect(await shown(message)).toEqual(refused);
  });

  it('a file once refused is not fetched again when there is room', async () => {
    await setLimits(enforced(SIZE - 1));
    const [sent, mailed] = [await picture(), await email(1)];
    await setLimits(NO_LIMIT);
    const before = meta.requests.length;
    // Whatever the job left to do, and the next poll.
    await runMedia(sent);
    await poll();
    await runMedia(mailed);
    expect(meta.requests).toHaveLength(before);
    expect(await shown(sent)).toEqual({ body: withNotes('The ceiling', 1), files: 0 });
    expect(await shown(mailed)).toEqual({ body: withNotes('The roof', 1), files: 0 });
    expect(await files()).toEqual([]);
  });

  it('a run that fails on a later picture of a message fetches none again that there was no room for', async () => {
    await setLimits(enforced(SIZE - 1));
    const three = paths(3);
    cdnFirst.set(three[1] as string, { status: 503 });
    const message = await pageMessageArrives(three);
    await expect(runMedia(message)).rejects.toThrow('the download failed for now');
    await runMedia(message);
    expect(await shown(message)).toEqual({ body: withNotes('Three', 3), files: 0 });
    expect(downloads(three)).toEqual([1, 2, 1]);
  });

  it('a picture that fits is kept beside those there was no room for', async () => {
    await setLimits(enforced(2 * SIZE - 1));
    const message = await pageMessageArrives(paths(3));
    await runMedia(message);
    expect(await shown(message)).toEqual({ body: withNotes('Three', 2), files: 1 });
  });

  it('one run of the media job reads the limits once, whatever it looks at', async () => {
    await setLimits(enforced(100 * SIZE));
    const two = paths(2);
    cdnFirst.set(two[0] as string, { status: 200, body: PROGRAM });
    const message = await pageMessageArrives(two);
    vi.mocked(tenantAllowance).mockClear();
    expect(await mediaRun(message)).toBe(true);
    expect(downloads(two)).toEqual([1, 1]);
    expect(tenantAllowance).toHaveBeenCalledTimes(1);
  });

  it('a message without a file never asks for the limits, one with files asks once', async () => {
    await setLimits(enforced(0));
    expect(await shown(await email(0))).toEqual({ body: 'The roof', files: 0 });
    expect(tenantAllowance).not.toHaveBeenCalled();
    await email(3);
    expect(tenantAllowance).toHaveBeenCalledTimes(1);
  });

  it('the message of a file that was not kept is assessed like any other', async () => {
    await grantFeatures(t.tenantId, ['inbox.ai.leads']);
    const map = readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8');
    const actor = { userId: null, staffId: null, requestId: 'inbound-storage-test' };
    await bindLeads(t.db, actor, t.schema, JSON.parse(map) as LeadMap);
    await setLimits(enforced(SIZE - 1));
    const messageId = await picture();
    const conversationId = (await messageRow(t, messageId))?.conversation_id as string;
    const nothing = callTools({ name: 'record_lead_facts', input: { facts: [] } });
    const model = new MockLanguageModelV4({ doGenerate: async () => nothing });
    const was = modelHooks.languageModel;
    modelHooks.languageModel = model;
    try {
      const payload = { conversationId, messageId, direction: 'in' };
      const event = { id: newId(), topic: INBOX_MESSAGE_STORED, payload, createdAt: new Date() };
      await assessAsked(contextOf(INBOX_LEADS_ASSESS_JOB, event));
    } finally {
      modelHooks.languageModel = was;
    }
    expect(JSON.stringify(model.doGenerateCalls.at(-1)?.prompt)).toContain('The ceiling');
    const turns = await rows<{ outcome: string }>(
      t,
      `select outcome from tenant.inbox_ai_turns
        where tenant_id = $1::uuid and conversation_id = $2::uuid and task = 'inbox.leads'`,
      [conversationId],
    );
    expect(turns).toHaveLength(1);
  });
});

describe('when the limits cannot be read', () => {
  const unreadable = () => vi.mocked(tenantAllowance).mockRejectedValueOnce(new Error('no answer'));

  it('an email waits in the mailbox, and the next poll takes it with its file, once', async () => {
    await setLimits(enforced(SIZE));
    const [id, behind] = [mailArrives(1), mailArrives(0)];
    unreadable();
    await expect(poll()).rejects.toThrow('no answer');
    expect(await files()).toEqual([]);
    const message = await store(await polled(id));
    expect(await shown(message)).toEqual({ body: 'The roof', files: 1 });
    expect(await shown(await store(await stagedAs(behind)))).toEqual({
      body: 'The roof',
      files: 0,
    });
  });

  it('the next attempt of the media job keeps the file', async () => {
    await setLimits(enforced(SIZE));
    const message = await pictureArrives();
    unreadable();
    await expect(runMedia(message)).rejects.toThrow('no answer');
    await runMedia(message);
    expect(await shown(message)).toEqual({ body: 'The ceiling', files: 1 });
  });

  it('on the last attempt of the media job the message says that its file was not kept', async () => {
    await setLimits(enforced(SIZE));
    const message = await pictureArrives();
    unreadable();
    await mediaRun(message, { attempt: 5, lastAttempt: true });
    expect(await shown(message)).toEqual({ body: withNotes('The ceiling', 1), files: 0 });
    expect(await files()).toEqual([]);
  });
});

// ---- the notice about a stranger's emergency ----

describe('inbox.handoff', () => {
  /** The notice as a member reads it who may see the conversation, or its label not. */
  const read = (subject: object, label = 'Roof leak') => {
    const ids = { id: newId(), actorUserId: null, typeId: newId(), recordId: newId() };
    const row = { ...ids, kind: 'inbox.handoff', subject, text: null };
    const { title, body } = renderWithAccess(row, { readable: true, label }, 'en', new Map());
    return { title, body };
  };
  const HANDED_OVER = {
    title: 'The AI handed Roof leak to the team',
    body: 'The AI stopped answering this customer. Please reply yourself, or give the conversation back to the AI when you are done.',
  };

  it("of a stranger's emergency says whose message it is and that the AI goes on", () => {
    const subject = { conversationId: newId(), emergencySeq: 3, cause: 'other_sender' };
    const body =
      'An urgent message came into this conversation from somebody who is not proven to be the customer. The AI does not act on it and goes on answering the customer. Please read it now and act yourself.';
    expect(read(subject)).toEqual({
      title: 'Urgent message from an unconfirmed sender in Roof leak',
      body,
    });
    expect(read(subject, '')).toEqual({
      title: 'Urgent message from an unconfirmed sender',
      body,
    });
  });

  it.each([
    ['a handover', {}],
    ["a customer's own emergency", { emergencySeq: 3 }],
    ['a marked message', { cause: 'marked' }],
    ['a handover with a live booking', { bookingId: newId() }],
  ])('of %s keeps its text', (_name, subject) => {
    expect(read({ conversationId: newId(), ...subject })).toEqual(HANDED_OVER);
  });

  it('of a meeting keeps its text', () => {
    expect(read({ meeting: 'stands', bookingId: newId() }).title).toBe(
      'Roof leak has a meeting they were not told of',
    );
  });
});
