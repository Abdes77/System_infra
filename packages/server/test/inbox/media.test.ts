// The media of inbound messages (step TINB2S08b; autobuild/SPEC.md QINB.29; design D1, D3): a
// picture or file a customer sends arrives as an attachment of the message record, scanned and
// downloadable through the record like every other attachment. The ingest writes
// `job.inbox.media.fetch` with the stored message; the job downloads a WhatsApp media id
// (`media_info`, then `media_download`) or a Meta URL (`media_download`) through the channel's
// connection and the outgoing-call gate, stores the bytes with `storeSystemAttachment`, and adds
// the file to the message's `attachments`; an email's attachment the poll stored already (a
// `storage` reference) is only attached. A declared or streamed oversize file, a refused type and
// a failed download are a catalog note in the body; a retry cut off between the writes and the
// record's update stores each item once; a binding without `attachments` gets the notes. The file
// is downloaded with `files.download` by a member who may read the message, and is NOT_FOUND for
// one who may not.
//
// The channels are made as the channel procedures make them (`metaChannel`); Meta's hosts are a
// local HTTPS server reached through the real gate. Files are a few bytes, but one streamed
// oversize answer that stops at the limit.
import { commitChange, type Json } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import {
  createTestEgress,
  startTestServer,
  type TestReply,
  type TestServer,
} from '@erp/egress/testing';
import type { JobContext } from '@erp/jobs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { LOCAL_DOWNLOAD_PATH, MAX_ATTACHMENT_BYTES } from '../../src/adapters/object-store.ts';
import { WHATSAPP_MEDIA_HOST } from '../../src/connectors/index.ts';
import { bindInbox, type InboxBindings, publishedSchema } from '../../src/inbox/binding.ts';
import type { InboundAttachment, NormalizedInbound } from '../../src/inbox/channels/contract.ts';
import { parseEmail } from '../../src/inbox/email/mime/parse.ts';
import { keepAttachments, selectAttachments } from '../../src/inbox/email/normalize.ts';
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { fetchMedia, INBOX_MEDIA_FETCH_JOB, mediaHooks } from '../../src/inbox/media.ts';
import { GRAPH_HOST } from '../../src/inbox/meta/graph.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import { inboxText } from '../../src/inbox/text.ts';
import { FILES_SCAN_JOB, scanUpload } from '../../src/jobs/file-jobs.ts';
import { testApp } from '../../src/testing.ts';
import { contextOf } from '../files/jobs-support.ts';
import { useLocalStore } from '../files/support.ts';
import { answer, crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';
import { rawEmail } from './email/fixtures.ts';
import {
  addChannel,
  grantFeatures,
  type InboxTenant,
  jobContext,
  type MetaChannel,
  messageRow,
  metaChannel,
  releaseFixtureRoutes,
  rows,
  unique,
  uniqueGraphId,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const actor = { userId: null, staffId: null, requestId: 'inbox-media-test' };
const cat = (...parts: (number[] | Uint8Array)[]) => new Uint8Array(parts.flatMap((p) => [...p]));
/** A PNG of one pixel's header: signature and IHDR. */
const PNG = cat(
  [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  [0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52],
  [0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89],
);
const PDF = new TextEncoder().encode(
  '%PDF-1.7\n%\u00e2\u00e3\u00cf\u00d3\n1 0 obj\n<< /Type /Catalog >>\nendobj\n',
);
/** The start of a Windows program (`MZ`, the DOS header). */
const PROGRAM = cat([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0, 0xff, 0xff, 0, 0]);
/** A host of Meta's CDN (`*.fbcdn.net`, the `meta_messaging` connector's media hosts). */
const CDN_HOST = 'scontent.xx.fbcdn.net';
const NOTE = () => inboxText('message.attachmentNotStored');

// ---- Meta's hosts: one local HTTPS server ----

interface FakeMedia {
  bytes: Uint8Array;
  type: string;
  /** The size `media_info` declares; default the bytes' length. */
  declared?: number;
}

/** WhatsApp media by id, and the CDN's answers by path. */
const whatsappMedia = new Map<string, FakeMedia>();
const cdn = new Map<string, TestReply>();
let server: TestServer;

const json = (body: unknown, status = 200): TestReply => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

function handle(req: { path: string; query: Record<string, string> }): TestReply {
  const info = /^\/v\d+\.\d+\/([0-9]+)$/.exec(req.path);
  if (info) {
    const id = info[1] as string;
    const media = whatsappMedia.get(id);
    if (!media) return json({ error: { message: 'Unknown media', code: 100 } }, 400);
    return json({
      messaging_product: 'whatsapp',
      url: `https://${WHATSAPP_MEDIA_HOST}/whatsapp_business/attachments/?mid=${id}`,
      mime_type: media.type,
      sha256: 'abc',
      file_size: media.declared ?? media.bytes.byteLength,
      id,
    });
  }
  if (req.path === '/whatsapp_business/attachments/') {
    const media = whatsappMedia.get(req.query.mid ?? '');
    if (!media) return { status: 404 };
    return { status: 200, headers: { 'content-type': media.type }, body: media.bytes };
  }
  return cdn.get(req.path) ?? { status: 404, body: 'not found' };
}

/** The requests the server answered for WhatsApp media `id` (its info and its download). */
const whatsappCalls = (id: string) =>
  server.requests.filter((r) => r.path.endsWith(`/${id}`) || r.query.mid === id).length;
const cdnCalls = (path: string) => server.requests.filter((r) => r.path === path).length;

// ---- the tenant ----

const app = testApp();
let ws: Workspace;
let t: InboxTenant;
let b: InboxBindings;
let whatsapp: MetaChannel;
let messenger: MetaChannel;
let email: StageChannel;

beforeAll(async () => {
  useLocalStore();
  server = await startTestServer(handle);
  const hosts = [GRAPH_HOST, WHATSAPP_MEDIA_HOST, CDN_HOST];
  const target = { address: '127.0.0.1', port: server.port };
  setEgressForTests(
    createTestEgress({
      resolve: Object.fromEntries(hosts.map((h) => [h, ['127.0.0.1']])),
      allowAddresses: ['127.0.0.1'],
      connect: Object.fromEntries(hosts.map((h) => [h, target])),
    }),
  );
  ws = await crmWorkspace('standard');
  await grantFeatures(ws.tenantId, ['inbox.core', 'files.attachments']);
  const schema = await publishedSchema(ws.tenantId);
  b = await bindInbox(ws.db, actor, schema);
  t = { tenantId: ws.tenantId, db: ws.db, schema, bindings: b };
  whatsapp = await metaChannel(t, 'whatsapp', { externalId: uniqueGraphId() });
  messenger = await metaChannel(t, 'messenger', { externalId: uniqueGraphId() });
  email = await addChannel(t, 'email');
}, 120_000);

beforeEach(() => {
  mediaHooks.beforeAttach = null;
});

afterAll(async () => {
  mediaHooks.beforeAttach = null;
  setEgressForTests(null);
  await server?.close();
  await releaseFixtureRoutes();
  vi.unstubAllEnvs();
}, 30_000);

// ---- messages, the job and what it wrote ----

/** An inbound message of a Meta channel with `attachments`, as its adapter normalizes it. */
function metaMessage(
  channel: MetaChannel,
  attachments: InboundAttachment[],
  text: string | null = null,
): NormalizedInbound {
  return {
    channel: channel.kind,
    externalAccountId: channel.externalId,
    externalMessageId: unique(channel.kind === 'whatsapp' ? 'wamid.media-' : 'm_media-'),
    externalThreadId: null,
    sender: { externalId: uniqueGraphId(), displayName: 'Ada Lovelace', phone: null, email: null },
    sentAt: new Date().toISOString(),
    kind: 'media',
    text,
    attachments,
    location: null,
    interactiveReply: null,
    reaction: null,
    replyToExternalMessageId: null,
    email: null,
    metadata: {},
  };
}

const whatsappItem = (mediaId: string, type = 'image/png'): InboundAttachment => ({
  kind: 'image',
  mimeType: type,
  fileName: null,
  sizeBytes: null,
  source: { type: 'provider_media', mediaId },
});
const urlItem = (path: string): InboundAttachment => ({
  kind: 'image',
  mimeType: null,
  fileName: null,
  sizeBytes: null,
  source: { type: 'url', url: `https://${CDN_HOST}${path}?oh=1` },
});

/** Stages `message` on `channel` and runs the ingest; the message id. */
async function receive(channel: StageChannel, message: NormalizedInbound): Promise<string> {
  const { messageId } = await stageInbound(t.db, channel, message);
  await ingestStaged(jobContext(t, messageId));
  expect((await messageRow(t, messageId))?.state).toBe('stored');
  return messageId;
}

/** The events of `inbox.media.fetch` the outbox holds for a message, oldest first. */
const mediaEvents = (messageId: string) =>
  rows<{ id: string; payload: Json; created_at: Date }>(
    t,
    `select id::text as id, payload, created_at from tenant.outbox
      where tenant_id = $1::uuid and topic = $2 and payload->>'messageId' = $3
      order by created_at, id`,
    [`job.${INBOX_MEDIA_FETCH_JOB}`, messageId],
  );

/** The events a run finished (the runner's "done" mark of `ctx.commit`). */
const done = new Set<string>();

/** A run of `inbox.media.fetch` for one event, as the runner gives it. */
function mediaContext(event: { id: string; payload: Json; created_at: Date }): JobContext {
  return {
    job: INBOX_MEDIA_FETCH_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${event.id}` },
    event: {
      id: event.id,
      topic: `job.${INBOX_MEDIA_FETCH_JOB}`,
      payload: event.payload,
      createdAt: event.created_at,
    },
    idempotencyKey: `${INBOX_MEDIA_FETCH_JOB}:${event.id}`,
    commit: async (change) => {
      const out = await commitChange(t.db, change);
      done.add(event.id);
      return out;
    },
  };
}

/**
 * Runs the message's media events until none is left, as the worker would: an event whose run
 * failed stays to be tried again (the error is thrown); answers the runs it took.
 */
async function drainMedia(messageId: string): Promise<number> {
  let runs = 0;
  for (;;) {
    const next = (await mediaEvents(messageId)).find((e) => !done.has(e.id));
    if (!next) return runs;
    runs += 1;
    await fetchMedia(mediaContext(next));
    done.add(next.id);
    if (runs > 20) throw new Error('the media job did not finish');
  }
}

/** The message record, read through the inbox's store. */
async function record(messageId: string) {
  const { store } = await inboxRecords(t.tenantId);
  return store.get(b.inbox_message.typeId, messageId);
}
const attachmentsOf = async (messageId: string) =>
  ((await record(messageId))?.values[b.inbox_message.fields.attachments as string] ??
    []) as string[];
const bodyOf = async (messageId: string) =>
  (await record(messageId))?.values[b.inbox_message.fields.body] ?? null;

interface FileRow extends Record<string, unknown> {
  id: string;
  status: string;
  uploaded_by: string | null;
  type_id: string | null;
  record_id: string | null;
  field_id: string | null;
  content_type: string;
  size: string;
}
/** The tenant's system files, of one message's record or all of them. */
const systemFiles = (messageId?: string) =>
  rows<FileRow>(
    t,
    `select id::text as id, status, uploaded_by::text as uploaded_by, type_id::text as type_id,
            record_id::text as record_id, field_id::text as field_id, content_type,
            size::text as size
       from tenant.file_objects
      where tenant_id = $1::uuid and uploaded_by is null
        and ($2::uuid is null or record_id = $2::uuid)
      order by created_at, id`,
    [messageId ?? null],
  );

/** The tenant's system files no record holds. */
const unclaimed = async () =>
  (
    await rows<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.file_objects
        where tenant_id = $1::uuid and uploaded_by is null and record_id is null`,
    )
  )[0]?.n;

/** Runs the scan of each file and expects it `clean`, held by the message's `attachments`. */
async function expectStoredScannedAttached(messageId: string, types: string[]): Promise<string[]> {
  const ids = await attachmentsOf(messageId);
  expect(ids).toHaveLength(types.length);
  for (const fileId of ids) {
    expect(await scanUpload(contextOf(FILES_SCAN_JOB, t.db, { fileId }))).toBeUndefined();
  }
  const files = await systemFiles(messageId);
  expect(files.map((f) => f.id).sort()).toEqual([...ids].sort());
  const byId = new Map(files.map((f) => [f.id, f]));
  ids.forEach((fileId, index) => {
    expect(byId.get(fileId)).toMatchObject({
      status: 'clean',
      uploaded_by: null,
      type_id: b.inbox_message.typeId,
      record_id: messageId,
      field_id: b.inbox_message.fields.attachments,
      content_type: types[index],
    });
  });
  return ids;
}

const call = <T = unknown>(path: string, input: unknown, as: Member) =>
  answer<T>(app.as(as.session, ws.host).call(path, input));

describe('inbox.media.fetch', () => {
  it('stores, scans and attaches a WhatsApp media id: media_info, then media_download, through the connection', async () => {
    const mediaId = uniqueGraphId();
    whatsappMedia.set(mediaId, { bytes: PNG, type: 'image/png' });
    const messageId = await receive(whatsapp, metaMessage(whatsapp, [whatsappItem(mediaId)]));
    // The ingest's one event, written with the stored row.
    const [event] = await mediaEvents(messageId);
    expect(event?.payload).toMatchObject({
      messageId,
      items: [
        {
          index: 0,
          kind: 'image',
          type: 'image/png',
          name: null,
          size: null,
          source: { type: 'provider_media', mediaId },
        },
      ],
    });

    // One run stores the file and writes its reference with the run's end; the next attaches.
    expect(await drainMedia(messageId)).toBe(2);
    await expectStoredScannedAttached(messageId, ['image/png']);
    expect(whatsappCalls(mediaId)).toBe(2);
    // Both calls went through the channel's connection, recorded with the source `inbox`.
    const calls = await rows<{ source: string; host: string }>(
      t,
      `select source, host from tenant.connector_calls
        where tenant_id = $1::uuid and connection_id = $2::uuid order by at, id`,
      [whatsapp.connectionId],
    );
    expect(calls.slice(-2)).toEqual([
      { source: 'inbox', host: GRAPH_HOST },
      { source: 'inbox', host: WHATSAPP_MEDIA_HOST },
    ]);
    expect(await bodyOf(messageId)).toBeNull();
  });

  it('stores, scans and attaches a Meta URL (Messenger) with media_download, beside the caption', async () => {
    cdn.set('/v/roof.png', { status: 200, headers: { 'content-type': 'image/png' }, body: PNG });
    const messageId = await receive(
      messenger,
      metaMessage(messenger, [urlItem('/v/roof.png')], 'The ceiling, here'),
    );
    expect(await drainMedia(messageId)).toBe(2);
    await expectStoredScannedAttached(messageId, ['image/png']);
    expect(cdnCalls('/v/roof.png')).toBe(1);
    expect(await bodyOf(messageId)).toBe('The ceiling, here');
  });

  it("attaches an email's attachments the poll stored (IMAP), without a download", async () => {
    const raw = rawEmail({
      messageId: `<${unique('media')}@example.com>`,
      attachments: [
        { fileName: 'roof.png', mimeType: 'image/png', bytes: PNG },
        { fileName: 'quote.pdf', mimeType: 'application/pdf', bytes: PDF },
      ],
    });
    const parsed = await parseEmail(new TextEncoder().encode(raw));
    const kept = await keepAttachments(t.db, actor, selectAttachments(parsed));
    expect(kept.notStored).toBe(0);
    expect(kept.attachments.map((a) => a.source.type)).toEqual(['storage', 'storage']);
    const before = server.requests.length;
    const messageId = await receive(email, {
      ...emailMessageOf(parsed.messageId as string),
      kind: 'text',
      attachments: [...kept.attachments],
    });
    // Nothing to fetch: one run attaches the two files.
    expect(await drainMedia(messageId)).toBe(1);
    await expectStoredScannedAttached(messageId, ['image/png', 'application/pdf']);
    expect(server.requests.length).toBe(before);
  });

  it("attaches a message's clean files when the scan found another of its files infected first: that one is a note", async () => {
    const raw = rawEmail({
      messageId: `<${unique('infected')}@example.com>`,
      attachments: [
        { fileName: 'roof.png', mimeType: 'image/png', bytes: PNG },
        { fileName: 'quote.pdf', mimeType: 'application/pdf', bytes: PDF },
      ],
    });
    const parsed = await parseEmail(new TextEncoder().encode(raw));
    const kept = await keepAttachments(t.db, actor, selectAttachments(parsed));
    const [clean, infected] = kept.attachments.map(
      (a) => (a.source as { type: 'storage'; fileId: string }).fileId,
    );
    // The scan ran before the record's update and called the PDF infected.
    await asMigrator(
      `update tenant.file_objects set status = 'infected'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [t.tenantId, infected],
    );
    const messageId = await receive(email, {
      ...emailMessageOf(parsed.messageId as string),
      attachments: [...kept.attachments],
    });
    expect(await drainMedia(messageId)).toBe(1);
    expect(await attachmentsOf(messageId)).toEqual([clean]);
    expect(await bodyOf(messageId)).toBe(`The photo and the quote\n\n${NOTE()}`);
    const [held] = await rows<{ record_id: string | null }>(
      t,
      `select record_id::text as record_id from tenant.file_objects
        where tenant_id = $1::uuid and id = $2::uuid`,
      [infected],
    );
    expect(held?.record_id).toBeNull();
    // The sweep's work, done here: the other tests count the tenant's unclaimed system files.
    await asMigrator(
      'delete from tenant.file_objects where tenant_id = $1::uuid and id = $2::uuid',
      [t.tenantId, infected],
    );
  });

  it('attaches the clean file at the first try when a module took another file of the message: that one is a note', async () => {
    const raw = rawEmail({
      messageId: `<${unique('taken')}@example.com>`,
      attachments: [
        { fileName: 'roof.png', mimeType: 'image/png', bytes: PNG },
        { fileName: 'quote.pdf', mimeType: 'application/pdf', bytes: PDF },
      ],
    });
    const parsed = await parseEmail(new TextEncoder().encode(raw));
    const kept = await keepAttachments(t.db, actor, selectAttachments(parsed));
    const [free, taken] = kept.attachments.map(
      (a) => (a.source as { type: 'storage'; fileId: string }).fileId,
    );
    await asMigrator(
      `update tenant.file_objects set attached_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [t.tenantId, taken],
    );
    const messageId = await receive(email, {
      ...emailMessageOf(parsed.messageId as string),
      attachments: [...kept.attachments],
    });
    expect(await drainMedia(messageId)).toBe(1);
    // Were the taken file asked of the record, five refused saves would end with two notes and no
    // attachment.
    expect(await attachmentsOf(messageId)).toEqual([free]);
    expect(await bodyOf(messageId)).toBe(`The photo and the quote\n\n${NOTE()}`);
    const [held] = await rows<{ record_id: string | null }>(
      t,
      `select record_id::text as record_id from tenant.file_objects
        where tenant_id = $1::uuid and id = $2::uuid`,
      [taken],
    );
    expect(held?.record_id).toBeNull();
    // The other tests count the tenant's unclaimed system files.
    await asMigrator(
      'delete from tenant.file_objects where tenant_id = $1::uuid and id = $2::uuid',
      [t.tenantId, taken],
    );
  });

  it('refuses a declared oversize file before downloading it, and stops a streamed one at the limit: each a note', async () => {
    const big = uniqueGraphId();
    whatsappMedia.set(big, { bytes: PNG, type: 'image/png', declared: MAX_ATTACHMENT_BYTES + 1 });
    const declared = await receive(whatsapp, metaMessage(whatsapp, [whatsappItem(big)], 'Look'));
    expect(await drainMedia(declared)).toBe(1);
    // Only the info was asked; nothing was downloaded or stored.
    expect(whatsappCalls(big)).toBe(1);
    expect(await attachmentsOf(declared)).toEqual([]);
    expect(await systemFiles(declared)).toEqual([]);
    expect(await bodyOf(declared)).toBe(`Look\n\n${NOTE()}`);

    // No declared size: the answer is read up to the limit and the download refused there.
    cdn.set('/v/huge.png', {
      status: 200,
      headers: { 'content-type': 'image/png' },
      body: new Uint8Array(MAX_ATTACHMENT_BYTES + 1),
    });
    const filesBefore = (await systemFiles()).length;
    const streamed = await receive(messenger, metaMessage(messenger, [urlItem('/v/huge.png')]));
    expect(await drainMedia(streamed)).toBe(1);
    expect(cdnCalls('/v/huge.png')).toBe(1);
    expect(await attachmentsOf(streamed)).toEqual([]);
    expect(await bodyOf(streamed)).toBe(NOTE());
    expect(await systemFiles()).toHaveLength(filesBefore);
    const [failed] = await rows<{ error_code: string | null }>(
      t,
      `select error_code from tenant.connector_calls
        where tenant_id = $1::uuid and connection_id = $2::uuid and host = $3
        order by at desc limit 1`,
      [messenger.connectionId, CDN_HOST],
    );
    expect(failed?.error_code).toBe('response_too_large');
  });

  it('notes a refused type and a failed download, and attaches the rest of the message', async () => {
    const program = uniqueGraphId();
    whatsappMedia.set(program, { bytes: PROGRAM, type: 'image/jpeg' });
    const good = uniqueGraphId();
    whatsappMedia.set(good, { bytes: PNG, type: 'image/png' });
    const filesBefore = (await systemFiles()).length;
    const messageId = await receive(
      whatsapp,
      metaMessage(whatsapp, [whatsappItem(program, 'image/jpeg'), whatsappItem(good)], 'Two'),
    );
    expect(await drainMedia(messageId)).toBe(2);
    await expectStoredScannedAttached(messageId, ['image/png']);
    expect(await bodyOf(messageId)).toBe(`Two\n\n${NOTE()}`);
    // The program was refused by the writer: nothing of it was stored.
    expect(await systemFiles()).toHaveLength(filesBefore + 1);

    // A link the CDN no longer serves (404): a note, and the run ends.
    const gone = await receive(messenger, metaMessage(messenger, [urlItem('/v/gone.png')]));
    expect(await drainMedia(gone)).toBe(1);
    expect(cdnCalls('/v/gone.png')).toBe(1);
    expect(await attachmentsOf(gone)).toEqual([]);
    expect(await bodyOf(gone)).toBe(NOTE());
  });

  it('stores each item once when a run is cut off between the writes and the record update', async () => {
    const first = uniqueGraphId();
    const second = uniqueGraphId();
    whatsappMedia.set(first, { bytes: PNG, type: 'image/png' });
    whatsappMedia.set(second, { bytes: PDF, type: 'application/pdf' });
    const messageId = await receive(
      whatsapp,
      metaMessage(whatsapp, [whatsappItem(first), whatsappItem(second, 'application/pdf')]),
    );
    let cuts = 0;
    mediaHooks.beforeAttach = () => {
      cuts += 1;
      if (cuts === 1) throw new Error('cut off');
    };
    // Two runs store the two files; the third is cut off before the record's update.
    await expect(drainMedia(messageId)).rejects.toThrow('cut off');
    expect(await attachmentsOf(messageId)).toEqual([]);
    // The two files are written, held by no record yet.
    expect(await unclaimed()).toBe(2);

    // The retry of the cut run attaches the two files: nothing downloaded or stored again.
    expect(await drainMedia(messageId)).toBe(1);
    await expectStoredScannedAttached(messageId, ['image/png', 'application/pdf']);
    expect(whatsappCalls(first)).toBe(2);
    expect(whatsappCalls(second)).toBe(2);
    expect(await unclaimed()).toBe(0);
    // A further run of the same event (a repeat after its end) changes nothing.
    const [last] = (await mediaEvents(messageId)).slice(-1);
    const version = (await record(messageId))?.version;
    await fetchMedia(mediaContext(last as { id: string; payload: Json; created_at: Date }));
    expect((await record(messageId))?.version).toBe(version);
    expect(await attachmentsOf(messageId)).toHaveLength(2);
  });

  it('gives a message whose binding has no attachments field the note, and downloads nothing', async () => {
    const mediaId = uniqueGraphId();
    whatsappMedia.set(mediaId, { bytes: PNG, type: 'image/png' });
    await setBinding((fields) => {
      delete fields.attachments;
    });
    try {
      const messageId = await receive(
        whatsapp,
        metaMessage(whatsapp, [whatsappItem(mediaId)], 'Unbound'),
      );
      expect(await drainMedia(messageId)).toBe(1);
      expect(whatsappCalls(mediaId)).toBe(0);
      expect(await systemFiles(messageId)).toEqual([]);
      expect(await bodyOf(messageId)).toBe(`Unbound\n\n${NOTE()}`);
    } finally {
      await bindInbox(t.db, actor, t.schema);
    }
  });

  it('serves the attachment with files.download to a member who may read the message; NOT_FOUND to one who may not', async () => {
    const mediaId = uniqueGraphId();
    whatsappMedia.set(mediaId, { bytes: PNG, type: 'image/png' });
    const messageId = await receive(whatsapp, metaMessage(whatsapp, [whatsappItem(mediaId)]));
    await drainMedia(messageId);
    const [fileId] = await expectStoredScannedAttached(messageId, ['image/png']);
    const input = {
      typeId: b.inbox_message.typeId,
      recordId: messageId,
      fieldId: b.inbox_message.fields.attachments,
      fileId,
    };
    const res = await call<{ url: string }>('files.download', input, ws.members.admin);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.url.startsWith(LOCAL_DOWNLOAD_PATH)).toBe(true);
    const got = await app.fetch(new Request(new URL(res.data.url, `https://${ws.host}`)));
    expect(got.status).toBe(200);
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(PNG);

    // `limited` has no right on the inbox's types: the message is no message to it.
    const refused = await call('files.download', input, ws.members.limited);
    expect(refused.status).toBe(404);
    expect(JSON.stringify(refused.data)).not.toContain(LOCAL_DOWNLOAD_PATH);
  });
});

/** An inbound email's message shape (its envelope), for a message staged on the email channel. */
function emailMessageOf(messageIdHeader: string): NormalizedInbound {
  const from = `${unique('maria')}@example.com`;
  return {
    channel: 'email',
    externalAccountId: 'inbox@example.test',
    externalMessageId: messageIdHeader,
    externalThreadId: `mid:${messageIdHeader}`,
    sender: { externalId: from, displayName: 'Maria Lopez', phone: null, email: from },
    sentAt: new Date().toISOString(),
    kind: 'text',
    text: 'The photo and the quote',
    attachments: [],
    location: null,
    interactiveReply: null,
    reaction: null,
    replyToExternalMessageId: null,
    email: {
      messageIdHeader,
      inReplyTo: null,
      references: [],
      subject: 'Roof photos',
      from: { address: from, name: 'Maria Lopez' },
      to: [{ address: 'inbox@example.test', name: null }],
      cc: [],
    },
    metadata: {},
  };
}

/** Runs one statement in the test tenant as the migrator (a state no procedure writes). */
async function asMigrator(sql: string, params: unknown[]): Promise<void> {
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    await c.query(sql, params);
    await c.query('commit');
  });
}

/** Changes the stored binding's message fields (as a binding stored before a key existed). */
async function setBinding(change: (fields: Record<string, string>) => void): Promise<void> {
  const bindings = structuredClone(b) as InboxBindings;
  change(bindings.inbox_message.fields as Record<string, string>);
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    await c.query(
      'update tenant.inbox_settings set bindings = $2::jsonb where tenant_id = $1::uuid',
      [t.tenantId, JSON.stringify(bindings)],
    );
    await c.query('commit');
  });
}
