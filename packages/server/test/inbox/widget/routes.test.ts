// The website chat's open routes (step TINB2S18; autobuild/SPEC.md QINB.31): each route's success,
// resume, a body over the app's cap, CORS on the preflight and on real requests, `429` past the
// session and message limits (an upload start counts as a message), and a file sent the way a
// visitor's browser sends it: started, put through the local object store's signed link, sent,
// then scanned and attached by the jobs; a file whose bytes are not its type; a `fileId` of another
// session. Ported in part from the owner's repository (`apps/web/src/server/widget/widget.test.ts`,
// see THIRD_PARTY.md): its CORS and oversized-body cases on this platform's routes; its multipart
// photo is the signed direct upload here.
import { commitChange, type Json } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { localObjectStore } from '../../../src/adapters/object-store.ts';
import { ingestStaged } from '../../../src/inbox/ingest.ts';
import { fetchMedia, INBOX_MEDIA_FETCH_JOB } from '../../../src/inbox/media.ts';
import { inboxRecords } from '../../../src/inbox/records.ts';
import {
  countWidgetMessage,
  WIDGET_MESSAGE_LIMIT,
  WIDGET_SESSION_LIMIT,
} from '../../../src/inbox/widget/limits.ts';
import { peekWidgetToken } from '../../../src/inbox/widget/token.ts';
import { FILES_SCAN_JOB, scanUpload } from '../../../src/jobs/file-jobs.ts';
import type { TestApp } from '../../../src/testing.ts';
import { contextOf } from '../../files/jobs-support.ts';
import { sha256Hex, useLocalStore } from '../../files/support.ts';
import { grantFeatures, type InboxTenant, inboxTenant, jobContext, rows } from '../support.ts';
import {
  address,
  EVIL_SITE,
  getMessages,
  hostOf,
  OTHER_SITE,
  postMessages,
  postSession,
  releaseWidgetRoutes,
  SITE,
  shapeOf,
  type WidgetChannel,
  widgetApp,
  widgetChannel,
} from './http-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const cat = (...parts: number[][]) => new Uint8Array(parts.flat());
/** A PNG of one pixel's header: signature and IHDR. */
const PNG = cat(
  [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  [0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52],
  [0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89],
);
/** Text announced as a PDF. */
const NOT_PDF = new TextEncoder().encode('this is plain text, not a PDF document at all\n');

let t: InboxTenant;
let host: string;
let ch: WidgetChannel;
let app: TestApp;

beforeAll(async () => {
  useLocalStore();
  t = await inboxTenant('inwgr');
  await grantFeatures(t.tenantId, ['inbox.widget']);
  host = await hostOf(t.tenantId);
  ch = await widgetChannel(t);
  app = widgetApp();
}, 120_000);

afterAll(async () => {
  await releaseWidgetRoutes();
  vi.unstubAllEnvs();
});

interface Session {
  token: string;
  greeting: string;
  expiresAt: string;
  resumed: boolean;
  sid: string;
}

async function start(extra: Record<string, unknown> = {}, origin = SITE): Promise<Session> {
  const res = await postSession(app, host, { key: ch.key, ...extra }, { origin });
  expect(res.status).toBe(200);
  const body = (await res.json()) as Omit<Session, 'sid'>;
  return { ...body, sid: peekWidgetToken(body.token)?.sid as string };
}

interface Started {
  fileId: string;
  upload: { url: string; method: string; headers: Record<string, string> };
  expiresAt: string;
}

async function uploadStart(
  token: string,
  bytes: Uint8Array,
  name: string,
  type: string,
): Promise<Response> {
  return postMessages(app, host, token, {
    uploadStart: { name, size: bytes.byteLength, type, sha256: sha256Hex(bytes) },
  });
}

/** Puts `bytes` to the signed link, as the browser does (the local store's link is on the host). */
async function put(started: Started, bytes: Uint8Array): Promise<Response> {
  return app.fetch(
    new Request(new URL(started.upload.url, `https://${host}`), {
      method: started.upload.method,
      headers: started.upload.headers,
      body: bytes as BodyInit,
    }),
  );
}

async function fileRow(fileId: string) {
  const [row] = await rows<{ status: string; uploaded_by: string | null; content_type: string }>(
    t,
    `select status, uploaded_by::text as uploaded_by, content_type from tenant.file_objects
      where tenant_id = $1::uuid and id = $2::uuid`,
    [fileId],
  );
  return row;
}

async function pendingOf(sid: string): Promise<string[]> {
  const [row] = await rows<{ pending: string[] }>(
    t,
    `select pending_files::text[] as pending from tenant.inbox_widget_sessions
      where tenant_id = $1::uuid and id = $2::uuid`,
    [sid],
  );
  return row?.pending ?? [];
}

/** A run of `inbox.media.fetch` for one outbox event, as the runner gives it. */
function mediaContext(event: { id: string; payload: Json; created_at: Date }): JobContext {
  return {
    job: INBOX_MEDIA_FETCH_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${event.id}` },
    event: {
      id: event.id,
      topic: `job.${INBOX_MEDIA_FETCH_JOB}`,
      payload: event.payload,
      createdAt: event.created_at,
    },
    idempotencyKey: `${INBOX_MEDIA_FETCH_JOB}:${event.id}`,
    commit: (change) => commitChange(t.db, change),
  };
}

/** Runs the jobs a message queued: the ingest, its media job, then the scans of `fileIds`. */
async function runJobs(messageId: string, fileIds: string[]): Promise<void> {
  await ingestStaged(jobContext(t, messageId));
  const events = await rows<{ id: string; payload: Json; created_at: Date }>(
    t,
    `select id::text as id, payload, created_at from tenant.outbox
      where tenant_id = $1::uuid and topic = $2 and payload->>'messageId' = $3
      order by created_at, id`,
    [`job.${INBOX_MEDIA_FETCH_JOB}`, messageId],
  );
  expect(events.length).toBeGreaterThan(0);
  for (const event of events) await fetchMedia(mediaContext(event));
  for (const fileId of fileIds) {
    expect(await scanUpload(contextOf(FILES_SCAN_JOB, t.db, { fileId }))).toBeUndefined();
  }
}

/** The message record's attachments, read through the inbox's store. */
async function attachmentsOf(messageId: string): Promise<string[]> {
  const { store, bindings } = await inboxRecords(t.tenantId);
  const binding = bindings.inbox_message;
  const record = await store.get(binding.typeId, messageId);
  return (record?.values[binding.fields.attachments as string] ?? []) as string[];
}

describe('the routes', () => {
  it('starts a session, posts a message and lists it back, each with CORS for the site only', async () => {
    const res = await postSession(app, host, { key: ch.key, name: 'Ann Lee' });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe(SITE);
    expect(res.headers.get('vary')).toContain('Origin');
    expect(res.headers.get('access-control-allow-credentials')).toBeNull();
    expect(res.headers.get('cache-control')).toBe('no-store');
    const session = (await res.json()) as Session;
    expect(session).toMatchObject({ greeting: 'Hi! How can we help you today?', resumed: false });
    expect(Object.keys(session).sort()).toEqual(['expiresAt', 'greeting', 'resumed', 'token']);

    const posted = await postMessages(app, host, session.token, { text: 'Do you ship to Oslo?' });
    expect(posted.status).toBe(200);
    expect(posted.headers.get('access-control-allow-origin')).toBe(SITE);
    const { messageId } = (await posted.json()) as { messageId: string };
    await ingestStaged(jobContext(t, messageId));

    const listed = await getMessages(app, host, session.token);
    expect(listed.status).toBe(200);
    expect(listed.headers.get('access-control-allow-origin')).toBe(SITE);
    const page = (await listed.json()) as {
      items: { id: string; author: string; body: string }[];
      cursor: string;
    };
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({
      id: messageId,
      author: 'customer',
      body: 'Do you ship to Oslo?',
    });
    // After the cursor: nothing new.
    const after = await getMessages(app, host, session.token, page.cursor);
    expect(((await after.json()) as { items: unknown[] }).items).toEqual([]);
  });

  it('resumes a live session of the same site with its token', async () => {
    const first = await start();
    const again = await start({ token: first.token });
    expect(again).toMatchObject({ resumed: true, sid: first.sid });
    // From the other allowed site, the token does not resume: a new session starts.
    const elsewhere = await start({ token: first.token }, OTHER_SITE);
    expect(elsewhere.resumed).toBe(false);
    expect(elsewhere.sid).not.toBe(first.sid);
  });

  it('refuses a body over the 2 MB cap with 413 before any route runs', async () => {
    const session = await start();
    const big = 'x'.repeat(2 * 1024 * 1024 + 1);
    const tooBig = await postSession(app, host, JSON.stringify({ key: ch.key, name: big }));
    expect(tooBig.status).toBe(413);
    const tooBigMessage = await postMessages(app, host, session.token, { text: big });
    expect(tooBigMessage.status).toBe(413);
    expect(tooBigMessage.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('answers a preflight for any origin without credentials, and a real request only for the channel', async () => {
    for (const path of ['/api/inbox/widget/session', '/api/inbox/widget/messages']) {
      const pre = await app.fetch(
        new Request(`https://${host}${path}`, {
          method: 'OPTIONS',
          headers: {
            origin: EVIL_SITE,
            'access-control-request-method': 'POST',
            'access-control-request-headers': 'authorization, content-type',
          },
        }),
      );
      expect(pre.status).toBe(204);
      expect(pre.headers.get('access-control-allow-origin')).toBe(EVIL_SITE);
      expect(pre.headers.get('access-control-allow-methods')).toBe('GET,POST,OPTIONS');
      expect(pre.headers.get('access-control-allow-headers')).toBe('authorization,content-type');
      expect(pre.headers.get('access-control-max-age')).toBe('600');
      expect(pre.headers.get('access-control-allow-credentials')).toBeNull();
    }

    const session = await start();
    const refusals = [
      await postSession(app, host, { key: ch.key }, { origin: EVIL_SITE }),
      await postSession(app, host, { key: ch.key }, { origin: null }),
      await postMessages(app, host, session.token, { text: 'hi' }, { origin: EVIL_SITE }),
      // The session started on SITE: another allowed site does not get its answers either.
      await postMessages(app, host, session.token, { text: 'hi' }, { origin: OTHER_SITE }),
      await getMessages(app, host, session.token, null, { origin: EVIL_SITE }),
      await getMessages(app, host, session.token, null, { origin: null }),
    ];
    const shapes = await Promise.all(refusals.map(shapeOf));
    for (const [index, res] of refusals.entries()) {
      expect([index, res.status]).toEqual([index, 401]);
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
      expect(res.headers.get('access-control-allow-credentials')).toBeNull();
      expect(shapes[index]).toEqual(shapes[0]);
    }
    const allowed = await getMessages(app, host, session.token);
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get('access-control-allow-origin')).toBe(SITE);
    expect(allowed.headers.get('access-control-allow-credentials')).toBeNull();
  });

  it('refuses bodies the shapes do not take with the one refusal', async () => {
    const session = await start();
    const refusals = [
      await postSession(app, host, '{'),
      await postSession(app, host, { key: ch.key, admin: true }),
      await postMessages(app, host, session.token, '{'),
      await postMessages(app, host, session.token, { text: '' }),
      await postMessages(app, host, session.token, { text: 'x'.repeat(2001) }),
      await postMessages(app, host, session.token, { text: 'hi', extra: 1 }),
      await postMessages(app, host, session.token, {
        uploadStart: { name: 'a.png', size: 3, type: 'image/png', sha256: 'f'.repeat(64) },
        text: 'both',
      }),
      await postMessages(app, host, undefined, { text: 'hi' }),
    ];
    const first = await shapeOf(refusals[0] as Response);
    expect(first.status).toBe(401);
    expect(first.body).not.toContain(ch.key);
    for (const res of refusals.slice(1)) expect(await shapeOf(res)).toEqual(first);
  });
});

describe('the limits', () => {
  it(`answers 429 with retry-after past ${WIDGET_SESSION_LIMIT.max} new sessions an hour per address and key`, async () => {
    const ip = address();
    for (let i = 0; i < WIDGET_SESSION_LIMIT.max; i++) {
      const res = await postSession(app, host, { key: ch.key }, { ip });
      expect([i, res.status]).toEqual([i, 200]);
    }
    const limited = await postSession(app, host, { key: ch.key }, { ip });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(limited.headers.get('access-control-allow-origin')).toBe(SITE);
    // Another address is counted on its own.
    expect((await postSession(app, host, { key: ch.key }, { ip: address() })).status).toBe(200);
  });

  it(`counts uploads with messages: 429 past ${WIDGET_MESSAGE_LIMIT.max} a minute per session`, async () => {
    const session = await start();
    // The session's counter, filled to two below the limit as earlier calls would.
    for (let i = 0; i < WIDGET_MESSAGE_LIMIT.max - 2; i++) {
      expect((await countWidgetMessage(t.tenantId, session.sid)).allowed).toBe(true);
    }
    expect((await uploadStart(session.token, PNG, 'photo.png', 'image/png')).status).toBe(200);
    expect((await postMessages(app, host, session.token, { text: 'last one' })).status).toBe(200);
    const limited = [
      await postMessages(app, host, session.token, { text: 'one too many' }),
      await uploadStart(session.token, PNG, 'photo.png', 'image/png'),
    ];
    for (const res of limited) {
      expect(res.status).toBe(429);
      expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
      expect(res.headers.get('access-control-expose-headers')).toBe('retry-after');
    }
    // Another session of the same visitor's site is not limited by this one.
    const other = await start();
    expect((await postMessages(app, host, other.token, { text: 'hello' })).status).toBe(200);
  });
});

describe('uploads', () => {
  it('starts an upload, takes the bytes through the signed link, sends, scans and attaches the file', async () => {
    const session = await start();
    const res = await uploadStart(session.token, PNG, 'photo.png', 'image/png');
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe(SITE);
    const started = (await res.json()) as Started;
    expect(started.upload.method).toBe('PUT');
    expect(await fileRow(started.fileId)).toMatchObject({ status: 'uploading', uploaded_by: null });
    expect(await pendingOf(session.sid)).toEqual([started.fileId]);

    expect((await put(started, PNG)).status).toBe(200);
    const sent = await postMessages(app, host, session.token, {
      text: 'Here is a photo',
      fileId: started.fileId,
    });
    expect(sent.status).toBe(200);
    const { messageId } = (await sent.json()) as { messageId: string };
    expect(await fileRow(started.fileId)).toMatchObject({
      status: 'scanning',
      content_type: 'image/png',
    });
    expect(await pendingOf(session.sid)).toEqual([]);
    const scans = await rows<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.outbox
        where tenant_id = $1::uuid and topic = $2 and payload->>'fileId' = $3`,
      [`job.${FILES_SCAN_JOB}`, started.fileId],
    );
    expect(scans[0]?.n).toBe(1);

    await runJobs(messageId, [started.fileId]);
    expect(await fileRow(started.fileId)).toMatchObject({ status: 'clean', uploaded_by: null });
    expect(await attachmentsOf(messageId)).toEqual([started.fileId]);
    // Sent once: the same file again is refused.
    const again = await postMessages(app, host, session.token, { fileId: started.fileId });
    expect(again.status).toBe(401);
  });

  it('makes a file whose bytes are not its type failed, removes its bytes and lets go of it', async () => {
    const session = await start();
    const res = await uploadStart(session.token, NOT_PDF, 'offer.pdf', 'application/pdf');
    expect(res.status).toBe(200);
    const started = (await res.json()) as Started;
    expect((await put(started, NOT_PDF)).status).toBe(200);
    const store = localObjectStore();
    const ref = { tenantId: t.tenantId, fileId: started.fileId };
    expect(await store?.stat(ref)).not.toBeNull();

    const sent = await postMessages(app, host, session.token, { fileId: started.fileId });
    expect(sent.status).toBe(401);
    expect(sent.headers.get('access-control-allow-origin')).toBeNull();
    expect((await fileRow(started.fileId))?.status).toBe('failed');
    expect(await store?.stat(ref)).toBeNull();
    expect(await pendingOf(session.sid)).toEqual([]);
  });

  it('refuses a fileId of another session, a type that is no attachment and a fourth pending upload', async () => {
    const mine = await start();
    const theirs = await start();
    const started = (await (
      await uploadStart(mine.token, PNG, 'photo.png', 'image/png')
    ).json()) as Started;
    expect((await put(started, PNG)).status).toBe(200);

    const stolen = await postMessages(app, host, theirs.token, { fileId: started.fileId });
    expect(stolen.status).toBe(401);
    expect(await fileRow(started.fileId)).toMatchObject({ status: 'uploading' });
    expect(await pendingOf(mine.sid)).toEqual([started.fileId]);
    expect(await pendingOf(theirs.sid)).toEqual([]);

    const program = await uploadStart(mine.token, PNG, 'setup.exe', 'application/x-msdownload');
    expect(program.status).toBe(401);
    const misnamed = await uploadStart(mine.token, PNG, 'photo.pdf', 'image/png');
    expect(misnamed.status).toBe(401);

    // At most three started uploads per session.
    expect((await uploadStart(mine.token, PNG, 'b.png', 'image/png')).status).toBe(200);
    expect((await uploadStart(mine.token, PNG, 'c.png', 'image/png')).status).toBe(200);
    expect((await uploadStart(mine.token, PNG, 'd.png', 'image/png')).status).toBe(401);
    expect(await pendingOf(mine.sid)).toHaveLength(3);

    // The owner sends it.
    const sent = await postMessages(app, host, mine.token, { fileId: started.fileId });
    expect(sent.status).toBe(200);
    expect(await pendingOf(mine.sid)).toHaveLength(2);
  });
});
