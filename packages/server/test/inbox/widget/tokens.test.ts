// KINB6 (autobuild/SPEC.md; step TINB2S18): no request with a token that is not a live token of
// the channel, from the origin its session started on, is accepted by either message route. Each
// bad token is sent to `POST /api/inbox/widget/messages` (a text) and `GET
// /api/inbox/widget/messages` through the app: forged (a bad signature, changed claims, the
// signature of another domain prefix, truncated), expired (the token, and the session row),
// revoked, of a rotated key, from a wrong origin, and of another tenant. The accepted ones are
// counted, must be 0, and printed as `KINB6 ...`; every refusal is the one answer, and nothing is
// staged. A live token is accepted on both routes, so the cases reach the routes.
import { createHmac } from 'node:crypto';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { rotateWidgetKey } from '../../../src/inbox/widget/connection.ts';
import { peekWidgetToken, signWidgetToken } from '../../../src/inbox/widget/token.ts';
import type { TestApp } from '../../../src/testing.ts';
import { grantFeatures, type InboxTenant, inboxTenant, inChange, rows } from '../support.ts';
import {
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
  await closeConnections();
  vi.resetModules();
});

const actor = { userId: null, staffId: null, requestId: 'inbox-widget-kinb6' };
const DAY = 24 * 60 * 60;

let a: InboxTenant;
let b: InboxTenant;
let hostA: string;
let chA: WidgetChannel;
let chB: WidgetChannel;
let chRotated: WidgetChannel;
let app: TestApp;

beforeAll(async () => {
  a = await inboxTenant('inwgka');
  b = await inboxTenant('inwgkb');
  await grantFeatures(a.tenantId, ['inbox.widget']);
  await grantFeatures(b.tenantId, ['inbox.widget']);
  hostA = await hostOf(a.tenantId);
  chA = await widgetChannel(a);
  chB = await widgetChannel(b);
  chRotated = await widgetChannel(a);
  app = widgetApp();
}, 120_000);

afterAll(async () => {
  await releaseWidgetRoutes();
});

interface Live {
  token: string;
  sid: string;
}

async function start(ch: WidgetChannel, origin = SITE): Promise<Live> {
  const res = await postSession(app, hostA, { key: ch.key }, { origin });
  expect(res.status).toBe(200);
  const { token } = (await res.json()) as { token: string };
  return { token, sid: peekWidgetToken(token)?.sid as string };
}

const b64 = (text: string) => Buffer.from(text).toString('base64url');
const payloadOf = (token: string) =>
  JSON.parse(Buffer.from(token.split('.')[0] as string, 'base64url').toString('utf8')) as Record<
    string,
    unknown
  >;
/** A token whose signature is an HMAC with `secret` under `prefix` instead of the widget's. */
function signedUnder(prefix: string, secret: string, claims: Record<string, unknown>): string {
  const payload = b64(JSON.stringify(claims));
  const signature = createHmac('sha256', secret).update(prefix).update(payload).digest();
  return `${payload}.${signature.toString('base64url')}`;
}
const future = () => Math.floor(Date.now() / 1000) + DAY;

async function stagedCount(t: InboxTenant): Promise<number> {
  const [row] = await rows<{ n: number }>(
    t,
    `select count(*)::int as n from tenant.inbox_messages
      where tenant_id = $1::uuid and channel_id in ($2::uuid, $3::uuid, $4::uuid)`,
    [chA.id, chB.id, chRotated.id],
  );
  return row?.n ?? 0;
}

describe('KINB6: widget tokens', () => {
  it('KINB6: accepts none of the forged, expired, revoked, rotated-key, wrong-origin and other-tenant tokens on either message route', async () => {
    const live = await start(chA);
    const claims = payloadOf(live.token);
    const [payload, signature] = live.token.split('.') as [string, string];
    const flipped = `${signature.slice(0, -2)}${signature.endsWith('AA') ? 'BB' : 'AA'}`;

    // Expired session row with a token still in date; revoked session.
    const expiredRow = await start(chA);
    const revoked = await start(chA);
    await inChange(a.db, async (tx) => {
      await tx.query(
        `update tenant.inbox_widget_sessions set expires_at = now() - interval '1 minute'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, expiredRow.sid],
      );
      await tx.query(
        `update tenant.inbox_widget_sessions set revoked_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, revoked.sid],
      );
    });

    // A rotated key: the token from before, and the old secret signing a session from after.
    const beforeRotation = await start(chRotated);
    await rotateWidgetKey(a.db, actor, chRotated.id);
    const afterRotation = await start(chRotated);
    const oldSecretNewSession = signWidgetToken(chRotated.secret, {
      sid: afterRotation.sid,
      cid: chRotated.id,
      tid: a.tenantId,
      exp: future(),
    });

    // Tenant B's live session, for the other-tenant cases.
    const liveB = await start(chB);

    const cases: { name: string; token: string; origin?: string }[] = [
      { name: 'forged: bad signature', token: `${payload}.${flipped}` },
      { name: 'forged: no signature', token: `${payload}.` },
      {
        name: 'forged: changed claims (another session)',
        token: `${b64(JSON.stringify({ ...claims, sid: revoked.sid }))}.${signature}`,
      },
      {
        name: 'forged: changed claims (later expiry)',
        token: `${b64(JSON.stringify({ ...claims, exp: future() + DAY }))}.${signature}`,
      },
      {
        name: 'forged: signed under another domain prefix',
        token: signedUnder('erp-inbox-widget-ip\n', chA.secret, claims),
      },
      { name: 'forged: signed with no domain prefix', token: signedUnder('', chA.secret, claims) },
      {
        name: 'forged: signed with a secret of its own',
        token: signWidgetToken('x'.repeat(48), {
          sid: live.sid,
          cid: chA.id,
          tid: a.tenantId,
          exp: future(),
        }),
      },
      { name: 'truncated: signature cut', token: live.token.slice(0, -6) },
      { name: 'truncated: payload only', token: payload },
      { name: 'truncated: half', token: live.token.slice(0, Math.floor(live.token.length / 2)) },
      {
        name: 'expired: token',
        token: signWidgetToken(chA.secret, {
          sid: live.sid,
          cid: chA.id,
          tid: a.tenantId,
          exp: Math.floor(Date.now() / 1000) - 60,
        }),
      },
      { name: 'expired: session row', token: expiredRow.token },
      { name: 'revoked', token: revoked.token },
      { name: 'rotated key: token from before', token: beforeRotation.token },
      { name: 'rotated key: old secret, new session', token: oldSecretNewSession },
      { name: 'wrong origin: a site not on the list', token: live.token, origin: EVIL_SITE },
      { name: 'wrong origin: another listed site', token: live.token, origin: OTHER_SITE },
      {
        name: "other tenant: A's secret naming B's channel",
        token: signWidgetToken(chA.secret, {
          sid: liveB.sid,
          cid: chB.id,
          tid: b.tenantId,
          exp: future(),
        }),
      },
      {
        name: "other tenant: B's secret naming A's channel",
        token: signWidgetToken(chB.secret, {
          sid: live.sid,
          cid: chA.id,
          tid: a.tenantId,
          exp: future(),
        }),
      },
      {
        name: "other tenant: A's channel and session with B's tenant id",
        token: signWidgetToken(chA.secret, {
          sid: live.sid,
          cid: chA.id,
          tid: b.tenantId,
          exp: future(),
        }),
      },
      {
        name: "other tenant: B's channel and secret with A's session",
        token: signWidgetToken(chB.secret, {
          sid: live.sid,
          cid: chB.id,
          tid: b.tenantId,
          exp: future(),
        }),
      },
      {
        name: 'unknown session',
        token: signWidgetToken(chA.secret, {
          sid: newId(),
          cid: chA.id,
          tid: a.tenantId,
          exp: future(),
        }),
      },
    ];

    const stagedBefore = (await stagedCount(a)) + (await stagedCount(b));
    let requests = 0;
    const accepted: string[] = [];
    const shapes: Awaited<ReturnType<typeof shapeOf>>[] = [];
    for (const c of cases) {
      const origin = c.origin ?? SITE;
      const answers = [
        ['POST', await postMessages(app, hostA, c.token, { text: 'KINB6' }, { origin })],
        ['GET', await getMessages(app, hostA, c.token, null, { origin })],
      ] as const;
      for (const [method, res] of answers) {
        requests += 1;
        if (res.status !== 401) accepted.push(`${method} ${c.name}: ${res.status}`);
        expect(res.headers.get('access-control-allow-origin')).toBeNull();
        shapes.push(await shapeOf(res));
      }
    }
    process.stdout.write(
      `KINB6 widget tokens: ${accepted.length} accepted of ${requests} requests (${cases.length} forged, expired, revoked, rotated-key, wrong-origin and other-tenant tokens, each on POST and GET /api/inbox/widget/messages)\n`,
    );
    expect(accepted).toEqual([]);
    for (const shape of shapes) expect(shape).toEqual(shapes[0]);
    expect((await stagedCount(a)) + (await stagedCount(b))).toBe(stagedBefore);

    // The harness reaches the routes: the live tokens of both tenants are accepted on both.
    for (const token of [live.token, liveB.token, afterRotation.token]) {
      expect((await getMessages(app, hostA, token)).status).toBe(200);
      expect((await postMessages(app, hostA, token, { text: 'live' })).status).toBe(200);
    }
    expect((await stagedCount(a)) + (await stagedCount(b))).toBe(stagedBefore + 3);
  });
});
