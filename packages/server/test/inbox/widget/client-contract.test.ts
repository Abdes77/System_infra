// The website chat's contract against the real routes and database (track TWEM, step TWEMS05). The
// browser package `@erp/inbox-widget-client` was built against a fake of these routes. This file
// runs its 24 contract cases, which the fake passes too, on the real ones, compares its constants
// and its rules for texts, files and the start form with the server's own, and lets the client itself
// talk to them through a browser's CORS rules. Red here means that the contract moved: the case, the
// fake and the client change together, so that both servers still pass the same cases.
import { commitChange, type Json } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import {
  browserFetch,
  CONTRACT_CASES,
  type ContractTarget,
  FILE_SAMPLES,
  INPUT_SAMPLES,
  sha256Hex,
} from '@erp/inbox-widget-client/testing';
import type { JobContext } from '@erp/jobs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { checkFile, type FileFacts } from '../../../../inbox-widget-client/src/files.ts';
import {
  type ClockPort,
  createWidgetClient,
  FILE_TYPES,
  MAX_FILE_BYTES,
  type StoragePort,
  type WidgetMessage,
  type WidgetStatus,
} from '../../../../inbox-widget-client/src/index.ts';
import { checkProfile, checkText } from '../../../../inbox-widget-client/src/input.ts';
import type { FetchPort, PutPort } from '../../../../inbox-widget-client/src/ports.ts';
import * as wire from '../../../../inbox-widget-client/src/wire.ts';
import { checkUploadStart } from '../../../src/files/complete.ts';
import { ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES } from '../../../src/files/detect.ts';
import { ingestStaged } from '../../../src/inbox/ingest.ts';
import { fetchMedia, INBOX_MEDIA_FETCH_JOB } from '../../../src/inbox/media.ts';
import { queueOutbound } from '../../../src/inbox/outbound.ts';
import { inboxRecords } from '../../../src/inbox/records.ts';
import { WIDGET_KEY_PATTERN } from '../../../src/inbox/widget/connection.ts';
import {
  WIDGET_LIST_LIMIT,
  WIDGET_TEXT_MAX,
  WIDGET_VISIBLE_AUTHORS,
  WidgetMessageBody,
  WidgetSessionBody,
  WidgetUploadStartBody,
} from '../../../src/inbox/widget/contract.ts';
import {
  countWidgetMessage,
  WIDGET_MESSAGE_LIMIT,
  WIDGET_SESSION_LIMIT,
} from '../../../src/inbox/widget/limits.ts';
import { WIDGET_MAX_PENDING_FILES } from '../../../src/inbox/widget/service.ts';
import {
  peekWidgetToken,
  WIDGET_TOKEN_MAX_LENGTH,
  WIDGET_TOKEN_TTL_SECONDS,
} from '../../../src/inbox/widget/token.ts';
import { OPEN_ROUTE_LIMITS } from '../../../src/middleware/route-limiter.ts';
import { UPLOAD_LINK_SECONDS } from '../../../src/procedures/files.ts';
import {
  INBOX_WIDGET_MESSAGES_PATH,
  INBOX_WIDGET_SESSION_PATH,
} from '../../../src/routes/inbox-widget.ts';
import { useLocalStore } from '../../files/support.ts';
import { endTrial, removeOffers, startTrialWithout } from '../billing-support.ts';
import {
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  rows,
} from '../support.ts';
import {
  address,
  EVIL_SITE,
  hostOf,
  OTHER_SITE,
  releaseWidgetRoutes,
  SITE,
  type WidgetChannel,
  widgetApp,
  widgetChannel,
} from './http-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const SECOND = 1000;
const actor = { userId: null, staffId: null, requestId: 'inbox-widget-contract-test' };

let t: InboxTenant;
let host: string;
let ch: WidgetChannel;
/** The cases' server. */
let target: ContractTarget;

beforeAll(async () => {
  useLocalStore();
  t = await inboxTenant('inwcc');
  await grantFeatures(t.tenantId, ['inbox.widget']);
  host = await hostOf(t.tenantId);
  ch = await widgetChannel(t);
  target = realTarget();
}, 120_000);

afterAll(async () => {
  await removeOffers();
  await releaseWidgetRoutes();
  vi.unstubAllEnvs();
});

async function conversationOf(messageId: string): Promise<string> {
  const [row] = await rows<{ id: string }>(
    t,
    `select conversation_id::text as id from tenant.inbox_messages
      where tenant_id = $1::uuid and message_id = $2::uuid`,
    [messageId],
  );
  if (!row) throw new Error(`no conversation holds the message ${messageId}`);
  return row.id;
}

/** The rows of sessions the channel has. */
async function sessionsOfChannel(): Promise<number> {
  const [row] = await rows<{ n: number }>(
    t,
    `select count(*)::int as n from tenant.inbox_widget_sessions
      where tenant_id = $1::uuid and channel_id = $2::uuid`,
    [ch.id],
  );
  return row?.n as number;
}

/** A run of the job that hangs a message's files on it, as the runner gives it. */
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
    commit: (change) => commitChange(t.db, change),
  };
}

/** The real app over the tenant's database, with a clock of its own for tokens and sessions. */
function realTarget(): ContractTarget {
  let moved = 0;
  const app = widgetApp({ now: () => new Date(Date.now() + moved) });
  return {
    handle: app.fetch,
    base: `https://${host}`,
    key: ch.key,
    site: SITE,
    otherSite: OTHER_SITE,
    strangerSite: EVIL_SITE,
    advance(ms) {
      moved += ms;
    },
    async store(messageId) {
      await ingestStaged(jobContext(t, messageId));
    },
    async reply(messageId, text, author, state) {
      const conversationId = await conversationOf(messageId);
      const { store } = await inboxRecords(t.tenantId);
      // The inbox's own store writes as the assistant; a member's reply differs in its author.
      const queued = await queueOutbound(
        t.db,
        actor,
        { conversationId, author: 'ai', text },
        store,
      );
      if (author === 'member') {
        const { typeId, fields } = t.bindings.inbox_message;
        await store.update(typeId, queued.messageId, {
          expectedVersion: 1,
          values: { [fields.author]: 'member' },
        });
      }
      // What the send job writes once the message is out.
      const settle = () =>
        inChange(t.db, async (tx) => {
          await tx.query(
            `update tenant.inbox_messages set state = 'sent', sent_at = now()
              where tenant_id = $1::uuid and message_id = $2::uuid`,
            [tx.tenantId, queued.messageId],
          );
        });
      if (state === 'sent') await settle();
      return { id: queued.messageId, settle };
    },
    async fillMessages(token, count) {
      const named = peekWidgetToken(token);
      if (!named) throw new Error('not a token of the widget');
      for (let i = 0; i < count; i++) await countWidgetMessage(t.tenantId, named.sid);
    },
    async closeConversation(messageId) {
      const conversationId = await conversationOf(messageId);
      await inChange(t.db, (tx) =>
        tx.query(
          `update tenant.inbox_threads set state = 'closed'
            where tenant_id = $1::uuid and conversation_id = $2::uuid`,
          [tx.tenantId, conversationId],
        ),
      );
    },
    sessions: sessionsOfChannel,
    setOpen: (open) =>
      open ? endTrial(t.tenantId) : startTrialWithout(t.tenantId, ['inbox.widget']),
  };
}

describe('the contract against the real routes', () => {
  // A hundred replies, each queued and sent on its own.
  const LONGER: Record<string, number> = { W13: 30_000 };

  for (const c of CONTRACT_CASES) {
    it(`real ${c.id}: ${c.title}`, { timeout: LONGER[c.id] ?? 5_000 }, async () => {
      await c.run(target);
    });
  }
});

describe('the constants of src/wire.ts', () => {
  it("constants: each is the server's own", () => {
    expect({
      sessionPath: wire.SESSION_PATH,
      messagesPath: wire.MESSAGES_PATH,
      textMax: wire.TEXT_MAX,
      listLimit: wire.LIST_LIMIT,
      tokenTtlMs: wire.TOKEN_TTL_MS,
      tokenMaxLength: wire.TOKEN_MAX_LENGTH,
      keyPattern: wire.KEY_PATTERN,
      newSessions: { window: 3600, max: wire.NEW_SESSIONS_PER_HOUR },
      messages: { window: 60, max: wire.MESSAGES_PER_MINUTE },
      visibleAuthors: wire.VISIBLE_AUTHORS,
      fileTypes: FILE_TYPES,
      maxFileBytes: MAX_FILE_BYTES,
      unfinishedFiles: wire.UNFINISHED_FILES_MAX,
      uploadTtlMs: wire.UPLOAD_TTL_MS,
    }).toEqual({
      sessionPath: INBOX_WIDGET_SESSION_PATH,
      messagesPath: INBOX_WIDGET_MESSAGES_PATH,
      textMax: WIDGET_TEXT_MAX,
      listLimit: WIDGET_LIST_LIMIT,
      tokenTtlMs: WIDGET_TOKEN_TTL_SECONDS * SECOND,
      tokenMaxLength: WIDGET_TOKEN_MAX_LENGTH,
      keyPattern: WIDGET_KEY_PATTERN,
      newSessions: WIDGET_SESSION_LIMIT,
      messages: WIDGET_MESSAGE_LIMIT,
      visibleAuthors: WIDGET_VISIBLE_AUTHORS,
      fileTypes: Object.fromEntries(
        ATTACHMENT_TYPES.map(({ contentType, extensions }) => [contentType, extensions]),
      ),
      maxFileBytes: MAX_ATTACHMENT_BYTES,
      unfinishedFiles: WIDGET_MAX_PENDING_FILES,
      uploadTtlMs: UPLOAD_LINK_SECONDS * SECOND,
    });
  });

  it('constants: the limit in memory stands on the session path alone', () => {
    const limited = OPEN_ROUTE_LIMITS.filter((l) =>
      [wire.SESSION_PATH, wire.MESSAGES_PATH].includes(l.route),
    );
    expect(limited).toEqual([
      { route: wire.SESSION_PATH, windowSeconds: 60, max: wire.SESSION_PATH_CALLS_PER_MINUTE },
    ]);
  });
});

describe('what may be sent', () => {
  type Field = keyof typeof INPUT_SAMPLES;
  const FIELDS: Field[] = ['text', 'name', 'email', 'phone'];

  /** What the client would send, or null when it refuses. */
  const byClient = (field: Field, value: string): string | null => {
    try {
      return field === 'text'
        ? checkText(value)
        : (checkProfile({ [field]: value })[field] as string);
    } catch {
      return null;
    }
  };
  /** What the server would keep, or null when it refuses. */
  const byServer = (field: Field, value: string): string | null => {
    const parsed =
      field === 'text'
        ? WidgetMessageBody.safeParse({ text: value })
        : WidgetSessionBody.safeParse({ key: ch.key, [field]: value });
    return parsed.success ? ((parsed.data as Record<string, string>)[field] as string) : null;
  };
  const shown = (field: Field, value: string) => `${field} ${JSON.stringify(value).slice(0, 60)}`;

  it.each(FIELDS)('shapes: every sample (%s) is judged and trimmed alike', (field) => {
    for (const { value, ok } of INPUT_SAMPLES[field]) {
      const kept = byServer(field, value);
      expect(kept !== null, shown(field, value)).toBe(ok);
      expect(byClient(field, value), shown(field, value)).toBe(kept);
    }
  });

  it('shapes: every single character is judged alike, inside and at the end', () => {
    // One UTF-16 unit for a text and a name; an address and a number take ASCII only.
    const last: Record<Field, number> = { text: 0xffff, name: 0xffff, email: 0x17f, phone: 0x17f };
    const around: Record<Field, [string, string][]> = {
      text: [
        ['a', 'b'],
        ['a', ''],
      ],
      name: [
        ['a', 'b'],
        ['a', ''],
      ],
      email: [
        ['a', 'b@example.org'],
        ['', 'a@example.org'],
        ['a', '@example.org'],
        ['a@ex', 'ample.org'],
        ['a@example', 'org'],
        ['a@example.org', ''],
      ],
      phone: [
        ['12', '345'],
        ['', '12345'],
        ['12345', ''],
      ],
    };
    const apart: string[] = [];
    for (const field of FIELDS) {
      for (let unit = 0; unit <= last[field]; unit++) {
        for (const [before, after] of around[field]) {
          const value = `${before}${String.fromCharCode(unit)}${after}`;
          if (byClient(field, value) !== byServer(field, value)) apart.push(shown(field, value));
        }
      }
    }
    expect(apart).toEqual([]);
  }, 30_000);
});

describe('which files may be sent', () => {
  /** The type the client would announce, or null when it refuses. */
  const byClient = (file: FileFacts): string | null => {
    try {
      return checkFile(file).type;
    } catch {
      return null;
    }
  };
  /** The type the server would keep, or null when it refuses. */
  const byServer = (file: FileFacts): string | null => {
    const uploadStart = { ...file, sha256: 'a'.repeat(64) };
    const parsed = WidgetUploadStartBody.safeParse({ uploadStart });
    if (!parsed.success) return null;
    const { type: contentType, ...rest } = parsed.data.uploadStart;
    const checked = checkUploadStart({ ...rest, contentType });
    return 'refused' in checked ? null : checked.contentType;
  };

  it('files: every sample is judged alike, and as the sample says', () => {
    for (const { problem, ...file } of FILE_SAMPLES) {
      const shown = `${JSON.stringify(file.name).slice(0, 40)} ${file.type} ${file.size}`;
      expect(byServer(file) !== null, shown).toBe(problem === undefined);
      expect(byClient(file), shown).toBe(byServer(file));
    }
  });

  it('files: every single character of a name and of a type is judged alike', () => {
    const apart: string[] = [];
    const around: ((c: string) => FileFacts)[] = [
      (c) => ({ name: `${c}.pdf`, type: 'application/pdf', size: 1 }),
      (c) => ({ name: `a${c}pdf`, type: 'application/pdf', size: 1 }),
      (c) => ({ name: `a.p${c}df`, type: 'application/pdf', size: 1 }),
      (c) => ({ name: `a.pdf${c}`, type: 'application/pdf', size: 1 }),
      (c) => ({ name: 'a.pdf', type: `application/pdf${c}`, size: 1 }),
      (c) => ({ name: 'a.pdf', type: `${c}application/pdf`, size: 1 }),
      (c) => ({ name: 'a.pdf', type: `applic${c}tion/pdf`, size: 1 }),
    ];
    for (let unit = 0; unit <= 0xffff; unit++) {
      for (const [i, make] of around.entries()) {
        const file = make(String.fromCharCode(unit));
        if (byClient(file) !== byServer(file)) apart.push(`${i} ${unit.toString(16)}`);
      }
    }
    expect(apart).toEqual([]);
  }, 60_000);
});

describe('the client on a website', () => {
  /**
   * One load of the page: the client behind `browserFetch`, with a clock whose timers run when the
   * test lets time pass. The visitor's clock knows nothing of what `advance` does to the server's.
   */
  function openPage(
    server: ContractTarget,
    entries: Map<string, string>,
    ip: string,
    nameRequired = false,
  ) {
    let now = Date.now();
    let nextId = 1;
    let underWay = 0;
    const timers = new Map<number, { at: number; run: () => void }>();
    const clock: ClockPort = {
      now: () => now,
      setTimeout: (run, ms) => {
        timers.set(nextId, { at: now + ms, run });
        return nextId++;
      },
      clearTimeout: (handle) => void timers.delete(handle as number),
    };
    const counted = async <T>(work: () => Promise<T>): Promise<T> => {
      underWay++;
      try {
        return await work();
      } finally {
        underWay--;
      }
    };
    const net = browserFetch(server.handle, { origin: server.site, address: ip });
    /** Every call, as `POST session`, and what the page learnt of its answer. */
    const calls: string[] = [];
    const fetch: FetchPort = (url, init) =>
      counted(async () => {
        const call = `${init.method} ${new URL(url).pathname.split('/').at(-1)}`;
        try {
          const answer = await net(url, init);
          calls.push(`${call} ${answer.status}`);
          return { ...answer, json: () => counted(() => answer.json()) };
        } catch (error) {
          calls.push(`${call} ${(error as Error).name}`);
          throw error;
        }
      });
    /**
     * The local store stands in for a bucket and answers with no CORS headers, so the bytes go to it
     * without a browser's rules; those are proven on the fake.
     */
    const put: PutPort = (url, { headers, body }) =>
      counted(async () => {
        const init = { method: 'PUT', headers, body: body as Uint8Array<ArrayBuffer> };
        const { status } = await server.handle(new Request(url, init));
        calls.push(`PUT file ${status}`);
        return { status };
      });
    const storage: StoragePort = {
      getItem: (k) => entries.get(k) ?? null,
      setItem: (k, v) => void entries.set(k, v),
      removeItem: (k) => void entries.delete(k),
    };
    const client = createWidgetClient({
      baseUrl: server.base,
      key: server.key,
      storage,
      fetch,
      clock,
      upload: { put, sha256: sha256Hex },
      nameRequired,
    });
    let messages: readonly WidgetMessage[] = [];
    let status: WidgetStatus = 'idle';
    client.onMessages((m, s) => {
      messages = m;
      status = s;
    });

    /** Until no call is under way and none follows. */
    async function settle(): Promise<void> {
      for (let quiet = 0; quiet < 4; quiet = underWay === 0 ? quiet + 1 : 0) {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
    }
    return {
      client,
      calls,
      status: () => status,
      shown: () => messages.map(({ id, author, body, state }) => ({ id, author, body, state })),
      settle,
      /** Time passes; each timer runs at its moment and what it starts is answered. */
      async pass(ms: number): Promise<void> {
        const until = now + ms;
        await settle();
        for (;;) {
          const due = [...timers].filter(([, timer]) => timer.at <= until);
          if (due.length === 0) break;
          const [id, timer] = due.reduce((a, b) => (b[1].at < a[1].at ? b : a));
          timers.delete(id);
          now = Math.max(now, timer.at);
          timer.run();
          await settle();
        }
        now = until;
      },
    };
  }

  it('client-real: start, send, a reply, a reload with the token, and one new session after the end', async () => {
    const server = realTarget();
    const entries = new Map<string, string>();
    const ip = address();
    const before = await sessionsOfChannel();

    const first = openPage(server, entries, ip);
    const profile = { name: 'Grace Hopper', email: 'grace@contract.test' };
    expect(await first.client.start(profile)).toEqual({
      greeting: expect.any(String),
      resumed: false,
      profileTaken: true,
    });
    const { messageId } = await first.client.send('  hello,\n 😀 <b>you</b> ');
    await server.store(messageId);
    await first.pass(4 * SECOND);
    const mine = {
      id: messageId,
      author: 'customer',
      body: 'hello,\n 😀 <b>you</b>',
      state: 'sent',
    };
    expect(first.shown()).toEqual([mine]);
    const person = await server.reply(messageId, 'good morning', 'member', 'sent');
    await first.pass(4 * SECOND);
    const answer = { id: person.id, author: 'member', body: 'good morning', state: 'sent' };
    expect(first.shown()).toEqual([mine, answer]);
    expect(first.status()).toBe('live');
    first.client.stop();

    const second = openPage(server, entries, ip);
    expect(await second.client.start()).toMatchObject({ resumed: true });
    await second.settle();
    expect(second.shown()).toEqual([mine, answer]);
    expect(await sessionsOfChannel()).toBe(before + 1);

    // The end: the page sees no status, only calls that fail, and asks for the session once.
    server.advance(wire.TOKEN_TTL_MS + 60 * SECOND);
    const held = [...entries.values()];
    second.calls.length = 0;
    await second.pass(60 * SECOND);
    expect(second.calls.filter((call) => call.startsWith('POST session'))).toEqual([
      'POST session 200',
    ]);
    const failed = second.calls.slice(0, second.calls.indexOf('POST session 200'));
    expect(failed).toEqual(['GET messages TypeError', 'GET messages TypeError']);
    expect(await sessionsOfChannel()).toBe(before + 2);
    expect([...entries.values()]).not.toEqual(held);
    expect(second.status()).toBe('live');
    expect(second.shown()).toEqual([]);

    const again = await second.client.send('still there?');
    await server.store(again.messageId);
    await second.pass(4 * SECOND);
    expect(second.shown()).toEqual([
      { id: again.messageId, author: 'customer', body: 'still there?', state: 'sent' },
    ]);
    expect(await sessionsOfChannel()).toBe(before + 2);
    second.client.stop();
  });

  it('client-real: a file goes through sendFile and is found on the message', async () => {
    const server = realTarget();
    const page = openPage(server, new Map(), address());
    await page.client.start({ name: 'Grace Hopper' });
    await page.settle();
    page.calls.length = 0;
    const bytes = new TextEncoder().encode('what the visitor wrote down\n');
    const file = {
      name: 'my notes.txt',
      type: '',
      size: bytes.byteLength,
      bytes: async () => bytes,
    };
    const { messageId } = await page.client.sendFile(file, ' see my notes ');
    expect(page.calls).toEqual(['POST messages 200', 'PUT file 200', 'POST messages 200']);
    await server.store(messageId);
    await page.pass(4 * SECOND);
    expect(page.shown()).toEqual([
      { id: messageId, author: 'customer', body: 'see my notes', state: 'sent' },
    ]);
    page.client.stop();

    // The job the message queued hangs the file on it.
    const events = await rows<{ id: string; payload: Json; created_at: Date }>(
      t,
      `select id::text as id, payload, created_at from tenant.outbox
        where tenant_id = $1::uuid and topic = $2 and payload->>'messageId' = $3`,
      [`job.${INBOX_MEDIA_FETCH_JOB}`, messageId],
    );
    expect(events).toHaveLength(1);
    for (const event of events) await fetchMedia(mediaContext(event));
    const { store, bindings } = await inboxRecords(t.tenantId);
    const { typeId, fields } = bindings.inbox_message;
    const record = await store.get(typeId, messageId);
    const attached = record?.values[fields.attachments as string] as string[];
    expect(attached).toHaveLength(1);
    const files = await rows<{ name: string; size: string; type: string; hash: string }>(
      t,
      `select name, size::text as size, content_type as type, sha256 as hash
        from tenant.file_objects where tenant_id = $1::uuid and id = $2::uuid`,
      [attached[0]],
    );
    expect(files).toEqual([
      {
        name: 'my notes.txt',
        size: String(bytes.byteLength),
        type: 'text/plain',
        hash: await sha256Hex(bytes),
      },
    ]);
  });

  it('client-real: a look says what is new, and makes no session, also with an ended token', async () => {
    const server = realTarget();
    const entries = new Map<string, string>();
    const ip = address();
    const nobody = openPage(server, entries, ip);
    expect(await nobody.client.peek()).toEqual({ alive: false, unread: false });
    expect(nobody.calls).toEqual([]);

    const first = openPage(server, entries, ip);
    await first.client.start({ name: 'Grace Hopper' });
    const { messageId } = await first.client.send('hello');
    await server.store(messageId);
    await first.pass(4 * SECOND);
    first.client.stop();
    const stored = () => JSON.parse([...entries.values()][0] as string) as Record<string, string>;
    expect(stored()).toEqual({
      v: 1,
      token: expect.any(String),
      seen: expect.stringMatching(/^[A-Za-z0-9_-]{1,200}$/),
    });

    const held = stored();
    const before = await sessionsOfChannel();
    const look = async () => {
      const page = openPage(server, entries, ip);
      const answer = await page.client.peek();
      return { answer, calls: page.calls };
    };
    expect(await look()).toEqual({
      answer: { alive: true, unread: false },
      calls: ['GET messages 200'],
    });
    await server.reply(messageId, 'good morning', 'ai', 'sent');
    expect(await look()).toEqual({
      answer: { alive: true, unread: true },
      calls: ['GET messages 200'],
    });
    expect(stored()).toEqual(held);

    const shows = openPage(server, entries, ip);
    await shows.client.start();
    await shows.settle();
    expect(shows.shown().map((m) => m.body)).toEqual(['hello', 'good morning']);
    shows.client.stop();
    expect((await look()).answer).toEqual({ alive: true, unread: false });

    server.advance(wire.TOKEN_TTL_MS + 60 * SECOND);
    const kept = stored();
    expect(await look()).toEqual({
      answer: { alive: false, unread: false },
      calls: ['GET messages TypeError'],
    });
    expect(stored()).toEqual(kept);
    expect(await sessionsOfChannel()).toBe(before);
  });

  it('client-real: with an ended token and a name required, one empty session and one with the name', async () => {
    const server = realTarget();
    const entries = new Map<string, string>();
    const ip = address();
    const first = openPage(server, entries, ip, true);
    await first.client.start({ name: 'Grace Hopper' });
    first.client.stop();
    server.advance(wire.TOKEN_TTL_MS + 60 * SECOND);
    const before = await sessionsOfChannel();

    const page = openPage(server, entries, ip, true);
    expect(await page.client.start()).toMatchObject({ resumed: false, profileTaken: false });
    expect(page.status()).toBe('profile');
    expect(entries.size).toBe(0);
    const sent = page.client.send('are you there?');
    await page.pass(60 * SECOND);
    expect(page.calls).toEqual(['POST session 200']);
    expect(await sessionsOfChannel()).toBe(before + 1);

    await page.client.start({ name: 'Grace Hopper' });
    const { messageId } = await sent;
    await server.store(messageId);
    await page.pass(4 * SECOND);
    expect(page.shown().map((m) => m.body)).toEqual(['are you there?']);
    expect(await sessionsOfChannel()).toBe(before + 2);
    const names = await rows<{ name: string | null }>(
      t,
      `select profile ->> 'name' as name from tenant.inbox_widget_sessions
        where tenant_id = $1::uuid and channel_id = $2::uuid order by id desc limit 2`,
      [ch.id],
    );
    expect(names.map((row) => row.name)).toEqual(['Grace Hopper', null]);
    page.client.stop();
  });
});
