// The website chat's service against the database (step TINB2S09; autobuild/SPEC.md QINB.30,
// QINB.35): start and resume (sliding expiry; a foreign or dead token starts afresh), post, list
// (only the session's conversation, only sent replies of the visible authors), expiry, revocation,
// rotation, a token of tenant A with tenant B's channel, another origin, the limits, and the lead's
// keys from the start form only. Ported from the owner's repository
// (`packages/channels/widget/src/service.db.test.ts`, see THIRD_PARTY.md): its session, message,
// limit, history and key-rotation cases with this platform's tables, the ingest job run directly
// and a fixed clock instead of waiting; its config, pre-chat, photo and typing cases are not ported
// (no config or pre-chat call; uploads are TINB2S18's; no typing indicator).
import { type Json, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { modelHooks } from '../../../src/adapters/model.ts';
import { replyHooks } from '../../../src/inbox/ai/reply/claim.ts';
import { INBOX_REPLY_JOB, runReply } from '../../../src/inbox/ai/reply/job.ts';
import { sealChannelSecrets } from '../../../src/inbox/channels/secrets.ts';
import { ingestStaged } from '../../../src/inbox/ingest.ts';
import { queueOutbound } from '../../../src/inbox/outbound.ts';
import { inboxRecords } from '../../../src/inbox/records.ts';
import { refusalHooks } from '../../../src/inbox/refusal.ts';
import { INBOX_SEND_JOB, runSend } from '../../../src/inbox/send/job.ts';
import {
  generateWidgetKey,
  newWidgetSigningSecret,
  rotateWidgetKey,
} from '../../../src/inbox/widget/connection.ts';
import { WIDGET_MESSAGE_LIMIT, WIDGET_SESSION_LIMIT } from '../../../src/inbox/widget/limits.ts';
import { createWidgetService } from '../../../src/inbox/widget/service.ts';
import { peekWidgetToken, signWidgetToken } from '../../../src/inbox/widget/token.ts';
import { TEST_BUSINESS } from '../ai/fixtures.ts';
import {
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  rows,
  unique,
} from '../support.ts';
import { address } from './http-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const SITE = 'https://shop.widget.test';
const OTHER_SITE = 'https://blog.widget.test';
const REFUSED = { ok: false, code: 'inbox_widget_refused' };
const actor = { userId: null, staffId: null, requestId: 'inbox-widget-test' };

let now = new Date(Math.floor(Date.now() / 1000) * 1000);
const service = createWidgetService({ now: () => now });
const advance = (ms: number) => {
  now = new Date(now.getTime() + ms);
};
const HOUR = 60 * 60 * 1000;

interface WidgetChannel {
  id: string;
  key: string;
  secret: string;
}
const routes: { tenantId: string; key: string }[] = [];

/** A widget channel as TINB2S10's procedure makes it: route claimed, secret sealed in its box. */
async function widgetChannel(
  t: InboxTenant,
  input: { origins?: string[]; greeting?: string; status?: string } = {},
): Promise<WidgetChannel> {
  const id = newId();
  const key = generateWidgetKey();
  const secret = newWidgetSigningSecret();
  const settings = {
    allowedOrigins: input.origins ?? [SITE, OTHER_SITE],
    ...(input.greeting ? { greeting: input.greeting } : {}),
  };
  const box = sealChannelSecrets(
    t.tenantId,
    { id, kind: 'widget', externalId: key, settings },
    { signingSecret: secret },
  );
  await platformApi().inbox_route_claim(t.tenantId, 'widget', key, id);
  routes.push({ tenantId: t.tenantId, key });
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_channels
         (tenant_id, id, kind, name, status, external_id, settings, secret_box, secret_names)
       values ($1::uuid, $2::uuid, 'widget', 'Website chat', $3, $4, $5::jsonb, $6::jsonb,
               array['signingSecret'])`,
      [
        tx.tenantId,
        id,
        input.status ?? 'active',
        key,
        JSON.stringify(settings),
        JSON.stringify(box),
      ],
    ),
  );
  return { id, key, secret };
}

let a: InboxTenant;
let b: InboxTenant;
let chA: WidgetChannel;
let chB: WidgetChannel;

beforeAll(async () => {
  a = await inboxTenant('inwga');
  b = await inboxTenant('inwgb');
  await grantFeatures(a.tenantId, ['inbox.widget']);
  await grantFeatures(b.tenantId, ['inbox.widget']);
  chA = await widgetChannel(a, { greeting: 'Welcome to the shop!' });
  chB = await widgetChannel(b);
}, 120_000);

afterAll(async () => {
  for (const route of routes.splice(0)) {
    await platformApi().inbox_route_release(route.tenantId, 'widget', route.key);
  }
});

async function start(
  ch: WidgetChannel,
  extra: Record<string, unknown> = {},
  origin = SITE,
): Promise<{ token: string; sid: string; expiresAt: string; resumed: boolean; greeting: string }> {
  const outcome = await service.startSession({
    key: ch.key,
    origin,
    address: address(),
    ...extra,
  });
  if (!outcome.ok) throw new Error(`expected a session, got ${outcome.code}`);
  const sid = peekWidgetToken(outcome.value.token)?.sid as string;
  return { ...outcome.value, sid };
}

async function sessionRow(t: InboxTenant, sid: string) {
  const [row] = await rows<{
    visitor_id: string;
    origin: string;
    ip_hash: string | null;
    profile: Record<string, string>;
    expires_at: Date;
    revoked_at: Date | null;
    last_message_at: Date | null;
  }>(
    t,
    `select visitor_id, origin, ip_hash, profile, expires_at, revoked_at, last_message_at
       from tenant.inbox_widget_sessions where tenant_id = $1::uuid and id = $2::uuid`,
    [sid],
  );
  return row;
}

/** Posts `text` and runs the ingest of the staged message. */
async function postAndIngest(t: InboxTenant, token: string, text: string, origin = SITE) {
  const posted = await service.postMessage({ token, origin, text });
  if (!posted.ok) throw new Error(`expected the message to be taken, got ${posted.code}`);
  await ingestStaged(jobContext(t, posted.value.messageId));
  return posted.value.messageId;
}

async function conversationOf(t: InboxTenant, messageId: string): Promise<string> {
  const [row] = await rows<{ conversation_id: string }>(
    t,
    `select conversation_id::text from tenant.inbox_messages
      where tenant_id = $1::uuid and message_id = $2::uuid`,
    [messageId],
  );
  return row?.conversation_id as string;
}

describe('sessions', () => {
  it('starts a session with the greeting and keeps only the hash of the address', async () => {
    const outcome = await service.startSession({
      key: chA.key,
      origin: SITE,
      address: '203.0.113.7',
      name: 'Ann Lee',
      email: 'ann@example.com',
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.value).toMatchObject({ greeting: 'Welcome to the shop!', resumed: false });
    expect(outcome.value.expiresAt).toBe(new Date(now.getTime() + 24 * HOUR).toISOString());
    const claims = peekWidgetToken(outcome.value.token);
    expect(claims).toMatchObject({ tid: a.tenantId, cid: chA.id });
    const row = await sessionRow(a, claims?.sid as string);
    expect(row?.origin).toBe(SITE);
    expect(row?.ip_hash).toHaveLength(32);
    // The whole address: three digits stand in a hash by chance.
    expect(row?.ip_hash).not.toContain('203.0.113.7');
    expect(row?.profile).toEqual({ name: 'Ann Lee', email: 'ann@example.com' });
    expect(row?.visitor_id).toMatch(/^v_[A-Za-z0-9_-]{22}$/);
    // Channel B has no greeting of its own: the catalog's.
    expect((await start(chB)).greeting).toBe('Hi! How can we help you today?');
  });

  it('resumes a live session of the same channel and site, sliding its expiry', async () => {
    const first = await start(chA);
    advance(2 * HOUR);
    const resumed = await start(chA, { token: first.token });
    expect(resumed).toMatchObject({ resumed: true, sid: first.sid });
    expect(resumed.expiresAt).toBe(new Date(now.getTime() + 24 * HOUR).toISOString());
    expect(new Date((await sessionRow(a, first.sid))?.expires_at as Date).toISOString()).toBe(
      resumed.expiresAt,
    );
    // The resumed token works, the visitor is the same.
    expect((await service.listMessages({ token: resumed.token, origin: SITE })).ok).toBe(true);
  });

  it('starts afresh for a foreign, forged, dead or other-site token, never telling why', async () => {
    const mine = await start(chA);
    const foreign = await start(chB);
    // Another channel's token on this key.
    const fromForeign = await start(chA, { token: foreign.token });
    expect(fromForeign.resumed).toBe(false);
    expect(fromForeign.sid).not.toBe(foreign.sid);
    // Forged: right ids, wrong secret.
    const forged = signWidgetToken(newWidgetSigningSecret(), {
      sid: mine.sid,
      cid: chA.id,
      tid: a.tenantId,
      exp: Math.floor(now.getTime() / 1000) + 600,
    });
    expect((await start(chA, { token: forged })).resumed).toBe(false);
    expect((await start(chA, { token: 'garbage' })).resumed).toBe(false);
    // Another site of the channel: its own session.
    expect((await start(chA, { token: mine.token }, OTHER_SITE)).resumed).toBe(false);
    // Revoked.
    await inChange(a.db, (tx) =>
      tx.query(
        `update tenant.inbox_widget_sessions set revoked_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, mine.sid],
      ),
    );
    expect((await start(chA, { token: mine.token })).resumed).toBe(false);
    // Expired.
    const old = await start(chA);
    advance(25 * HOUR);
    const later = await start(chA, { token: old.token });
    expect(later.resumed).toBe(false);
    expect(later.sid).not.toBe(old.sid);
  });

  it('refuses an unknown key, a site not on the list, a paused channel and a tenant without the feature', async () => {
    const outcomes = [
      await service.startSession({ key: generateWidgetKey(), origin: SITE, address: address() }),
      await service.startSession({ key: 'not a key', origin: SITE, address: address() }),
      await service.startSession({
        key: chA.key,
        origin: 'https://elsewhere.test',
        address: address(),
      }),
      await service.startSession({ key: chA.key, origin: null, address: address() }),
      await service.startSession({ key: chA.key, origin: SITE, address: null, email: 'no' }),
      // A name a jsonb column cannot hold: the one refusal, never a database error.
      await service.startSession({ key: chA.key, origin: SITE, address: null, name: 'a\u0000b' }),
      await service.startSession({ key: chA.key, origin: SITE, address: null, name: 'a\ud800b' }),
    ];
    const paused = await widgetChannel(a, { status: 'paused' });
    outcomes.push(await service.startSession({ key: paused.key, origin: SITE, address: null }));
    const c = await inboxTenant('inwgc');
    const off = await widgetChannel(c);
    outcomes.push(await service.startSession({ key: off.key, origin: SITE, address: null }));
    for (const outcome of outcomes) expect(outcome).toEqual(REFUSED);
  });

  it('opens one box and checks one signature on every call, refused or not', async () => {
    const work: string[] = [];
    refusalHooks.onWork = (kind) => work.push(kind);
    try {
      const mine = await start(chA);
      await service.listMessages({ token: mine.token, origin: SITE });
      await service.listMessages({ token: 'garbage', origin: SITE });
      await service.postMessage({ token: mine.token, origin: 'https://elsewhere.test', text: 'x' });
      await service.startSession({ key: generateWidgetKey(), origin: SITE, address: null });
    } finally {
      refusalHooks.onWork = null;
    }
    expect(work).toEqual(Array.from({ length: 5 }, () => ['box', 'hmac']).flat());
  });
});

describe('tokens on every call', () => {
  it('refuses a token after expiry, after revocation and from another origin', async () => {
    const mine = await start(chA);
    expect((await service.postMessage({ token: mine.token, origin: SITE, text: 'Hi' })).ok).toBe(
      true,
    );
    // Another origin, even one the channel allows: the session belongs to its site.
    expect(
      await service.postMessage({ token: mine.token, origin: OTHER_SITE, text: 'Hi' }),
    ).toEqual(REFUSED);
    expect(await service.listMessages({ token: mine.token, origin: OTHER_SITE })).toEqual(REFUSED);
    expect(await service.listMessages({ token: mine.token, origin: null })).toEqual(REFUSED);

    const saved = now;
    advance(24 * HOUR + 1000);
    expect(await service.postMessage({ token: mine.token, origin: SITE, text: 'Hi' })).toEqual(
      REFUSED,
    );
    expect(await service.listMessages({ token: mine.token, origin: SITE })).toEqual(REFUSED);
    now = saved;

    // The token's own expiry is far, but the row is revoked.
    await inChange(a.db, (tx) =>
      tx.query(
        `update tenant.inbox_widget_sessions set revoked_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, mine.sid],
      ),
    );
    expect(await service.postMessage({ token: mine.token, origin: SITE, text: 'Hi' })).toEqual(
      REFUSED,
    );
    expect(await service.listMessages({ token: mine.token, origin: SITE })).toEqual(REFUSED);
  });

  it('refuses once the site is taken off the channel list', async () => {
    const ch = await widgetChannel(a, { origins: [SITE] });
    const mine = await start(ch);
    expect((await service.listMessages({ token: mine.token, origin: SITE })).ok).toBe(true);
    // The box is bound to the settings: seal it again for the new list, as an update does.
    const secret = newWidgetSigningSecret();
    const settings = { allowedOrigins: [OTHER_SITE] };
    const box = sealChannelSecrets(
      a.tenantId,
      { id: ch.id, kind: 'widget', externalId: ch.key, settings },
      { signingSecret: secret },
    );
    await inChange(a.db, (tx) =>
      tx.query(
        `update tenant.inbox_channels set settings = $3::jsonb, secret_box = $4::jsonb
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, ch.id, JSON.stringify(settings), JSON.stringify(box)],
      ),
    );
    const resigned = signWidgetToken(secret, {
      sid: mine.sid,
      cid: ch.id,
      tid: a.tenantId,
      exp: Math.floor(now.getTime() / 1000) + 600,
    });
    expect(await service.listMessages({ token: resigned, origin: SITE })).toEqual(REFUSED);
  });

  it("refuses a token of tenant A with tenant B's channel, and a session of another channel", async () => {
    const mine = await start(chA);
    // Signed with A's secret, naming B's channel: B's secret does not prove it.
    const withB = signWidgetToken(chA.secret, {
      sid: mine.sid,
      cid: chB.id,
      tid: b.tenantId,
      exp: Math.floor(now.getTime() / 1000) + 600,
    });
    // Signed with B's secret, naming tenant A: no such channel in A.
    const tenantA = signWidgetToken(chB.secret, {
      sid: mine.sid,
      cid: chB.id,
      tid: a.tenantId,
      exp: Math.floor(now.getTime() / 1000) + 600,
    });
    // Signed with B's own secret for B's channel, naming A's session: no such row in B.
    const sessionOfA = signWidgetToken(chB.secret, {
      sid: mine.sid,
      cid: chB.id,
      tid: b.tenantId,
      exp: Math.floor(now.getTime() / 1000) + 600,
    });
    // A session of another channel of the same tenant, signed with this channel's secret.
    const other = await widgetChannel(a);
    const otherSession = await start(other);
    const crossChannel = signWidgetToken(chA.secret, {
      sid: otherSession.sid,
      cid: chA.id,
      tid: a.tenantId,
      exp: Math.floor(now.getTime() / 1000) + 600,
    });
    for (const token of [withB, tenantA, sessionOfA, crossChannel]) {
      expect(await service.postMessage({ token, origin: SITE, text: 'Hi' })).toEqual(REFUSED);
      expect(await service.listMessages({ token, origin: SITE })).toEqual(REFUSED);
    }
    // A's token as the resume token of B's key: a new session of B.
    const started = await start(chB, { token: mine.token });
    expect(started.resumed).toBe(false);
    expect(peekWidgetToken(started.token)?.tid).toBe(b.tenantId);
  });

  it('rotation gives a new secret and revokes every session of the channel at once', async () => {
    const ch = await widgetChannel(a);
    const one = await start(ch);
    const two = await start(ch, {}, OTHER_SITE);
    const rotated = await rotateWidgetKey(a.db, actor, ch.id);
    expect(rotated).toEqual({ channelId: ch.id, revokedSessions: 2 });
    expect((await sessionRow(a, one.sid))?.revoked_at).not.toBeNull();
    expect((await sessionRow(a, two.sid))?.revoked_at).not.toBeNull();
    expect(await service.listMessages({ token: one.token, origin: SITE })).toEqual(REFUSED);
    expect(await service.postMessage({ token: two.token, origin: OTHER_SITE, text: 'Hi' })).toEqual(
      REFUSED,
    );
    // A token signed with the old secret for a new session row would not be proven either.
    const fresh = await start(ch, { token: one.token });
    expect(fresh.resumed).toBe(false);
    const oldSecret = signWidgetToken(ch.secret, {
      sid: fresh.sid,
      cid: ch.id,
      tid: a.tenantId,
      exp: Math.floor(now.getTime() / 1000) + 600,
    });
    expect(await service.listMessages({ token: oldSecret, origin: SITE })).toEqual(REFUSED);
    expect((await service.listMessages({ token: fresh.token, origin: SITE })).ok).toBe(true);
    // The audit row names the count, never a secret.
    const [audit] = await withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
      const found = await c.query<{ detail: unknown }>(
        `select detail from tenant.audit_log
          where tenant_id = $1::uuid and action = 'inbox.widget.rotateKey' and object_id = $2
          order by at desc limit 1`,
        [a.tenantId, ch.id],
      );
      await c.query('rollback');
      return found;
    });
    expect(audit?.detail).toEqual({ revokedSessions: 2 });
    await expect(rotateWidgetKey(a.db, actor, newId())).rejects.toThrow('not found');
  });
});

describe('messages', () => {
  it('stages a message with the visitor from the session, and refuses bad bodies', async () => {
    const mine = await start(chA, { name: 'Bo', phone: '+1 303 555 0142' });
    const posted = await service.postMessage({ token: mine.token, origin: SITE, text: '  Hi  ' });
    expect(posted.ok).toBe(true);
    if (!posted.ok) return;
    const [row] = await rows<{ state: string; channel_id: string; payload: unknown }>(
      a,
      `select state, channel_id::text, payload from tenant.inbox_messages
        where tenant_id = $1::uuid and message_id = $2::uuid`,
      [posted.value.messageId],
    );
    const session = await sessionRow(a, mine.sid);
    expect(row?.state).toBe('staged');
    expect(row?.channel_id).toBe(chA.id);
    expect(row?.payload).toMatchObject({
      channel: 'widget',
      externalAccountId: chA.key,
      text: 'Hi',
      sender: {
        externalId: session?.visitor_id,
        displayName: 'Bo',
        email: null,
        phone: '+1 303 555 0142',
      },
    });
    expect(session?.last_message_at).not.toBeNull();
    for (const body of [
      { text: '' },
      { text: 'x'.repeat(2001) },
      {},
      { fileId: 'nope' },
      // Text a jsonb column cannot hold: the one refusal, never a database error.
      { text: 'a\u0000b' },
      { text: 'a\ud800b' },
    ]) {
      expect(await service.postMessage({ token: mine.token, origin: SITE, ...body })).toEqual(
        REFUSED,
      );
    }
    // A file that is not one of the session's started uploads.
    expect(await service.postMessage({ token: mine.token, origin: SITE, fileId: newId() })).toEqual(
      REFUSED,
    );
  });

  it("makes the start form's email the lead's key at the first message, never one from the text", async () => {
    const email = `${unique('ann')}@example.com`;
    const written = `${unique('other')}@example.org`;
    const mine = await start(chA, { email: email.toUpperCase() });
    await postAndIngest(a, mine.token, 'Hello there');
    await postAndIngest(a, mine.token, `Or write to ${written}`);
    // A visitor who gave no email and writes one.
    const silent = await start(chA);
    const silentWritten = `${unique('typed')}@example.net`;
    await postAndIngest(a, silent.token, `My email is ${silentWritten}`);
    const keys = await rows<{ value: string }>(
      a,
      `select value from tenant.inbox_identity_keys where tenant_id = $1::uuid and kind = 'email'
          and value = any($2::text[])`,
      [[email, written, silentWritten]],
    );
    expect(keys.map((k) => k.value)).toEqual([email]);
  });

  it('limits new sessions per address and key, and messages per session', async () => {
    const ch = await widgetChannel(a);
    const ip = address();
    for (let i = 0; i < WIDGET_SESSION_LIMIT.max; i++) {
      expect((await service.startSession({ key: ch.key, origin: SITE, address: ip })).ok).toBe(
        true,
      );
    }
    const refused = await service.startSession({ key: ch.key, origin: SITE, address: ip });
    expect(refused).toMatchObject({ ok: false, code: 'inbox_widget_limited' });
    if (!refused.ok && refused.code === 'inbox_widget_limited') {
      expect(refused.retryAfter).toBeGreaterThan(0);
    }
    // Another address, or the same address on another key, is not affected.
    expect((await service.startSession({ key: ch.key, origin: SITE, address: address() })).ok).toBe(
      true,
    );
    expect((await service.startSession({ key: chB.key, origin: SITE, address: ip })).ok).toBe(true);

    const mine = await start(ch);
    for (let i = 0; i < WIDGET_MESSAGE_LIMIT.max; i++) {
      expect(
        (await service.postMessage({ token: mine.token, origin: SITE, text: `m${i}` })).ok,
      ).toBe(true);
    }
    expect(
      await service.postMessage({ token: mine.token, origin: SITE, text: 'one more' }),
    ).toMatchObject({ ok: false, code: 'inbox_widget_limited' });
    // Another session of the same visitor's site is not affected.
    const next = await start(ch);
    expect((await service.postMessage({ token: next.token, origin: SITE, text: 'hi' })).ok).toBe(
      true,
    );
  });
});

describe('a request that carries no client address (review repair F-5)', () => {
  it('is not counted: no bucket shared by every visitor locks them out', async () => {
    const ch = await widgetChannel(a);
    for (let i = 0; i <= WIDGET_SESSION_LIMIT.max; i++) {
      const started = await start(ch, { address: null });
      expect((await sessionRow(a, started.sid))?.ip_hash).toBeNull();
    }
  });
});

describe('history', () => {
  /** An outbound message of the conversation by `author`, left in `state`. */
  async function outbound(
    conversationId: string,
    author: 'member' | 'ai' | 'system',
    text: string,
    state: 'sent' | 'failed' | 'queued' | 'draft',
  ): Promise<string> {
    const { store } = await inboxRecords(a.tenantId);
    const queued = await queueOutbound(
      a.db,
      actor,
      {
        conversationId,
        author: author === 'member' ? 'ai' : author,
        text,
        ...(state === 'draft' ? { draft: { reason: 'test' } } : {}),
      },
      store,
    );
    if (author === 'member') {
      // A member's reply: the record's author as the member's own send would write it.
      const fields = a.bindings.inbox_message.fields;
      await store.update(a.bindings.inbox_message.typeId, queued.messageId, {
        expectedVersion: 1,
        values: { [fields.author]: 'member' },
      });
    }
    if (state === 'sent' || state === 'failed') {
      await inChange(a.db, (tx) =>
        tx.query(
          `update tenant.inbox_messages
              set state = $3, sent_at = case when $3 = 'sent' then now() else null end,
                  failed_at = case when $3 = 'failed' then now() else null end
            where tenant_id = $1::uuid and message_id = $2::uuid`,
          [tx.tenantId, queued.messageId, state],
        ),
      );
    }
    return queued.messageId;
  }

  it("lists only the session's conversation, only sent replies of visible authors, after the cursor", async () => {
    const mine = await start(chA);
    const empty = await service.listMessages({ token: mine.token, origin: SITE });
    expect(empty).toEqual({ ok: true, value: { items: [], cursor: '' } });

    const firstId = await postAndIngest(a, mine.token, 'My roof leaks');
    const conversationId = await conversationOf(a, firstId);
    const aiId = await outbound(conversationId, 'ai', 'Where is the leak?', 'sent');
    const memberId = await outbound(conversationId, 'member', 'This is Sam.', 'sent');
    await outbound(conversationId, 'ai', 'draft that waits', 'draft');
    await outbound(conversationId, 'ai', 'failed send', 'failed');
    await outbound(conversationId, 'system', 'system note', 'sent');
    // Another visitor of the same channel.
    const stranger = await start(chA);
    await postAndIngest(a, stranger.token, 'not yours');

    const first = await service.listMessages({ token: mine.token, origin: SITE });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.value.items.map((m) => [m.id, m.author, m.body])).toEqual([
      [firstId, 'customer', 'My roof leaks'],
      [aiId, 'ai', 'Where is the leak?'],
      [memberId, 'member', 'This is Sam.'],
    ]);
    for (const item of first.value.items) {
      expect(Object.keys(item).sort()).toEqual(['at', 'author', 'body', 'id']);
      expect(Number.isNaN(Date.parse(item.at))).toBe(false);
    }
    expect(JSON.stringify(first.value)).not.toContain('not yours');
    expect(JSON.stringify(first.value)).not.toContain('draft that waits');
    expect(JSON.stringify(first.value)).not.toContain('failed send');
    expect(JSON.stringify(first.value)).not.toContain('system note');

    // Nothing new: the same cursor's answer is empty.
    const none = await service.listMessages({
      token: mine.token,
      origin: SITE,
      after: first.value.cursor,
    });
    expect(none).toMatchObject({ ok: true, value: { items: [] } });

    // A queued reply, then a later visitor message: the cursor waits for the reply.
    const queuedId = await outbound(conversationId, 'ai', 'queued reply', 'queued');
    const laterId = await postAndIngest(a, mine.token, 'Also the gutter');
    const second = await service.listMessages({
      token: mine.token,
      origin: SITE,
      after: first.value.cursor,
    });
    if (!second.ok) throw new Error('expected messages');
    expect(second.value.items.map((m) => m.id)).toEqual([laterId]);
    await inChange(a.db, (tx) =>
      tx.query(
        // Sent at a time before the visitor's later message became visible.
        `update tenant.inbox_messages set state = 'sent', sent_at = created_at
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [tx.tenantId, queuedId],
      ),
    );
    const third = await service.listMessages({
      token: mine.token,
      origin: SITE,
      after: second.value.cursor,
    });
    if (!third.ok) throw new Error('expected messages');
    // Not skipped: the cursor had waited before the queued reply.
    expect(third.value.items.map((m) => m.id)).toEqual([queuedId, laterId]);
    // A cursor that is not one starts from the beginning.
    const fromStart = await service.listMessages({ token: mine.token, origin: SITE, after: '!!' });
    expect(fromStart.ok && fromStart.value.items[0]?.id).toBe(firstId);
  });

  it('a draft the AI wrote in a real run of the reply job never reaches the visitor, nor does its send job', async () => {
    const DRAFT = 'We can come by on Monday.';
    await grantFeatures(a.tenantId, ['inbox.ai.reply']);
    await inChange(a.db, async (tx) => {
      const ai = { enabled: true, hours: { afterHoursMode: 'normal' }, business: TEST_BUSINESS };
      await tx.query('update tenant.inbox_settings set ai = $2::jsonb where tenant_id = $1::uuid', [
        tx.tenantId,
        JSON.stringify(ai),
      ]);
      await tx.query(
        `update tenant.inbox_channels set ai_mode = 'draft' where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, chA.id],
      );
    });
    const mine = await start(chA);
    const firstId = await postAndIngest(a, mine.token, 'Can you come by?');
    const conversationId = await conversationOf(a, firstId);
    const job = (name: string, payload: Json): JobContext => ({
      ...jobContext(a, newId()),
      job: name,
      event: { id: newId(), topic: `job.${name}`, payload, createdAt: new Date() },
    });
    replyHooks.now = () => new Date(Date.now() + 60_000);
    modelHooks.languageModel = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text', text: DRAFT }],
        finishReason: { unified: 'stop', raw: 'end_turn' },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        },
        warnings: [],
      }),
    });
    try {
      await runReply(job(INBOX_REPLY_JOB, { conversationId }));
    } finally {
      modelHooks.languageModel = null;
      replyHooks.now = () => new Date();
    }
    const written = await rows<{ message_id: string; state: string }>(
      a,
      `select message_id, state from tenant.inbox_messages
        where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'`,
      [conversationId],
    );
    expect(written.map((m) => m.state)).toEqual(['draft']);
    // Not even when its send job ran by mistake.
    await runSend(job(INBOX_SEND_JOB, { messageId: written[0]?.message_id as string }));
    const seen = await service.listMessages({ token: mine.token, origin: SITE });
    expect(seen).toMatchObject({ ok: true, value: { items: [{ id: firstId }] } });
    expect(JSON.stringify(seen)).not.toContain(DRAFT);
  });
});
