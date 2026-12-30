// `push.subscribe` and `push.unsubscribe` (step T07AS18, docs/design/part-07.md 2.6 to 2.8, 4.1): a
// member registers a device and removes it again; the row holds the endpoint's sha256 and the
// caller's id, the audit row and the events hold ids only. An endpoint another member registered
// moves to the caller (one device, one user); the same member again refreshes the row. Unsubscribe
// removes the caller's own row only. An endpoint off `PUSH_HOSTS`, not `https:`, or whose host
// resolves to a private address is `push_host`; without VAPID `push_off`; a support session is
// refused; a tenant without `notifications.push` answers 404.
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { generateVapidKeys } from '../../../../tools/push/keys.mjs';
import { setPushLookup } from '../../src/adapters/push.ts';
import { createSupportSession } from '../../src/auth/index.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { redeemedSupportHandoff, rowsOf } from '../notifications/support.ts';
import { unique } from '../request-path/support.ts';
import { answer, crmWorkspace, type Member, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

interface Refusal {
  code: string;
  data?: { issues?: { path: unknown; code: string }[] };
}
interface SubscriptionRow {
  id: string;
  user_id: string;
  endpoint: string;
  endpoint_hash: string;
  user_agent: string | null;
  failures: number;
}

const app = testApp();
let ws: Workspace;
const keys = generateVapidKeys();

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
/** A fresh endpoint on a listed push service. */
const endpoint = (host = 'fcm.googleapis.com') => `https://${host}/fcm/send/pt-${newId()}`;

const call = <T = unknown>(m: Member, path: string, input?: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));

const rowsOfEndpoint = (e: string) =>
  rowsOf<SubscriptionRow>(
    ws.tenantId,
    `select id::text as id, user_id::text as user_id, endpoint, endpoint_hash, user_agent, failures
       from tenant.push_subscriptions where endpoint_hash = $1`,
    [sha256(e)],
  );

const auditOf = (id: string) =>
  rowsOf<{ action: string; detail: unknown; actor: string | null }>(
    ws.tenantId,
    `select action, detail, actor_user_id::text as actor from tenant.audit_log
      where object_kind = 'push_subscription' and object_id = $1 order by at, action`,
    [id],
  );

const eventsOf = (id: string) =>
  rowsOf<{ topic: string; payload: unknown }>(
    ws.tenantId,
    `select topic, payload from tenant.outbox
      where topic like 'push.%' and payload->>'subscriptionId' = $1 order by created_at, topic`,
    [id],
  );

const issuesOf = (data: unknown) => (data as Refusal).data?.issues ?? [];

/** Switches features on for a tenant by an override row, before any request reads it. */
async function switchOn(tenantId: string, features: string[]): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    for (const key of features) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features) values ($1, $2::text::jsonb)
       on conflict (tenant_id) do update
         set features = coalesce(platform.tenant_overrides.features, '{}'::jsonb) || excluded.features`,
      [tenantId, JSON.stringify(Object.fromEntries(features.map((k) => [k, true])))],
    );
  });
}

const saved = {
  dir: process.env.FAKE_PUSH_DIR,
  pub: process.env.VAPID_PUBLIC_KEY,
  priv: process.env.VAPID_PRIVATE_KEY,
  sub: process.env.VAPID_SUBJECT,
};
const restore = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
const vapidOn = () => {
  process.env.VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.VAPID_PRIVATE_KEY = keys.privateKey;
  process.env.VAPID_SUBJECT = 'mailto:push@example.test';
};

beforeAll(async () => {
  process.env.FAKE_PUSH_DIR = mkdtempSync(join(tmpdir(), 'push-procedures-'));
  vapidOn();
  // Hosts with `private` in their name resolve to a private address; every other to a public one.
  setPushLookup(async (host) =>
    host.includes('private')
      ? [{ address: '10.1.2.3', family: 4 }]
      : [{ address: '142.250.74.10', family: 4 }],
  );
  ws = await crmWorkspace();
  await switchOn(ws.tenantId, ['notifications.inbox', 'notifications.push']);
}, 120_000);

afterAll(() => {
  setPushLookup(null);
  restore('FAKE_PUSH_DIR', saved.dir);
  restore('VAPID_PUBLIC_KEY', saved.pub);
  restore('VAPID_PRIVATE_KEY', saved.priv);
  restore('VAPID_SUBJECT', saved.sub);
});

describe('push.subscribe and push.unsubscribe', () => {
  it("stores the caller's device: the endpoint's sha256, the caller, the user agent; audit and events with ids only", async () => {
    const m = ws.members.viewer;
    const e = endpoint();
    const res = await call(m, 'push.subscribe', { endpoint: e, userAgent: 'Firefox/130' });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ ok: true });
    const [row] = await rowsOfEndpoint(e);
    expect(row).toMatchObject({
      user_id: m.userId,
      endpoint: e,
      endpoint_hash: sha256(e),
      user_agent: 'Firefox/130',
      failures: 0,
    });
    const id = row?.id as string;
    const audit = await auditOf(id);
    expect(audit).toEqual([
      { action: 'push.subscribed', detail: { moved: false }, actor: m.userId },
    ]);
    expect(await eventsOf(id)).toEqual([
      { topic: 'push.subscribed', payload: { subscriptionId: id, userId: m.userId } },
    ]);
    expect(JSON.stringify([audit, await eventsOf(id)])).not.toContain(e);

    // The same member again: the same row, refreshed.
    const again = await call(m, 'push.subscribe', { endpoint: e, userAgent: 'Firefox/131' });
    expect(again.status).toBe(200);
    const rows = await rowsOfEndpoint(e);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id, user_id: m.userId, user_agent: 'Firefox/131' });
  });

  it('an endpoint another member registered moves to the caller: one device, one user', async () => {
    const e = endpoint('web.push.apple.com');
    const first = await call(ws.members.sales, 'push.subscribe', { endpoint: e });
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    const second = await call(ws.members.admin, 'push.subscribe', { endpoint: e });
    expect(second.status, JSON.stringify(second.data)).toBe(200);
    const rows = await rowsOfEndpoint(e);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.user_id).toBe(ws.members.admin.userId);
    const audit = await auditOf(rows[0]?.id as string);
    expect(audit.map((a) => a.detail)).toEqual([{ moved: false }, { moved: true }]);
    expect(audit.map((a) => a.actor)).toEqual([ws.members.sales.userId, ws.members.admin.userId]);
  });

  it("unsubscribe removes the caller's own row only; another member's endpoint stays", async () => {
    const owner = ws.members.sales;
    const other = ws.members.viewer;
    const e = endpoint('updates.push.services.mozilla.com');
    expect((await call(owner, 'push.subscribe', { endpoint: e })).status).toBe(200);
    const [row] = await rowsOfEndpoint(e);

    const refused = await call(other, 'push.unsubscribe', { endpoint: e });
    expect(refused.status, JSON.stringify(refused.data)).toBe(200);
    expect(refused.data).toEqual({ ok: true });
    expect(await rowsOfEndpoint(e)).toHaveLength(1);

    const own = await call(owner, 'push.unsubscribe', { endpoint: e });
    expect(own.status).toBe(200);
    expect(await rowsOfEndpoint(e)).toEqual([]);
    const audit = await auditOf(row?.id as string);
    expect(audit.map((a) => [a.action, a.detail])).toEqual([
      ['push.subscribed', { moved: false }],
      ['push.unsubscribed', { removed: 1 }],
    ]);
    expect(await eventsOf(row?.id as string)).toEqual([
      { topic: 'push.subscribed', payload: { subscriptionId: row?.id, userId: owner.userId } },
      { topic: 'push.unsubscribed', payload: { subscriptionId: row?.id, userId: owner.userId } },
    ]);
  });

  it('refuses an endpoint the server may not call with push_host, and stores nothing', async () => {
    const m = ws.members.viewer;
    for (const e of [
      `http://fcm.googleapis.com/fcm/send/pt-${newId()}`,
      `https://push.example.com/send/pt-${newId()}`,
      `https://fcm.googleapis.com:8443/fcm/send/pt-${newId()}`,
      `https://private.push.apple.com/pt-${newId()}`,
      'not a url',
    ]) {
      const res = await call(m, 'push.subscribe', { endpoint: e });
      expect(res.status, e).toBe(422);
      expect((res.data as Refusal).code).toBe('VALIDATION');
      expect(issuesOf(res.data)).toEqual([{ path: 'endpoint', code: 'push_host' }]);
      expect(await rowsOfEndpoint(e)).toEqual([]);
    }
  });

  it('refuses with push_off while the VAPID variables are not set', async () => {
    const m = ws.members.viewer;
    const e = endpoint();
    delete process.env.VAPID_PRIVATE_KEY;
    try {
      const res = await call(m, 'push.subscribe', { endpoint: e });
      expect(res.status).toBe(422);
      expect(issuesOf(res.data)).toEqual([{ path: '', code: 'push_off' }]);
    } finally {
      vapidOn();
    }
    expect(await rowsOfEndpoint(e)).toEqual([]);
  });

  it('refuses a support session with FORBIDDEN and stores nothing', async () => {
    const m = ws.members.viewer;
    const handoff = await redeemedSupportHandoff(m.userId, ws.tenantId);
    const support = await createSupportSession(m.userId, ws.tenantId, handoff.id, handoff.staffId);
    const cookie = support.setCookie.split(';')[0] as string;
    const e = endpoint();
    const res = await answer(app.as({ cookie }, ws.host).call('push.subscribe', { endpoint: e }));
    expect(res.status, JSON.stringify(res.data)).toBe(403);
    expect(await rowsOfEndpoint(e)).toEqual([]);
    // The same session works otherwise.
    const me = await answer(app.as({ cookie }, ws.host).call('me.get'));
    expect(me.status).toBe(200);
  });
});

describe('without the feature notifications.push', () => {
  it('answers 404 to both procedures', async () => {
    const name = unique('pushoff').toLowerCase();
    const email = `owner.${name}@example.test`;
    const seeded = await seedTenant({ subdomain: name, plan: 'standard', users: [email] });
    await switchOn(seeded.tenantId, ['notifications.inbox']);
    const session = await signInAs(email, seeded.host);
    const e = endpoint();
    for (const [path, input] of [
      ['push.subscribe', { endpoint: e }],
      ['push.unsubscribe', { endpoint: e }],
    ] as const) {
      const res = await answer(app.as(session, seeded.host).call(path, input));
      expect(res.status, path).toBe(404);
    }
    expect(
      await rowsOf(
        seeded.tenantId,
        'select 1 from tenant.push_subscriptions where endpoint_hash = $1',
        [sha256(e)],
      ),
    ).toEqual([]);
  }, 60_000);
});
