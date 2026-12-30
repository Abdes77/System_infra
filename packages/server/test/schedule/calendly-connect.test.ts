// Calendly connect and disconnect (step TSCHS07a): against the fake of Calendly's API behind the
// real gate. Connecting leaves one route, one sealed key and one subscription; every failure and
// a lost race leave none of them behind; no key, token or URI reaches the answer, the audit rows,
// the events or the call records.
import type { Actor } from '@erp/db';
import { platformApi, ValidationError } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { ConnectionNotFoundError } from '../../src/connectors/index.ts';
import { tenantDomain } from '../../src/domain.ts';
import {
  CALENDLY_HOOK_PATH,
  CALENDLY_ROUTE_KIND,
  calendlyBoxOwner,
  calendlyCallbackUrl,
  calendlyHooks,
  connectCalendly,
  disconnectCalendly,
  openCalendlySigningKey,
  readCalendly,
  ScheduleCalendlyCallError,
  ScheduleCalendlyConnectedError,
} from '../../src/schedule/calendly.ts';
import { readScheduleSettings } from '../../src/schedule/settings.ts';
import {
  addCalendlyConnection,
  CALENDLY_FEATURES,
  CALENDLY_ORG,
  CALENDLY_TOKEN,
  CALENDLY_USER,
  type CalendlyFake,
  calendlyTenant,
  connectTenant,
  routesOf,
  signCalendlyDelivery,
  startCalendlyFake,
} from './calendly-support.ts';
import { asMigrator, type ScheduleTenant } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  setEgressForTests(null);
});

const actor: Actor = { userId: null, staffId: null, requestId: 'calendly-connect-test' };
let fake: CalendlyFake;

beforeAll(async () => {
  fake = await startCalendlyFake();
}, 60_000);
afterAll(async () => {
  await fake.close();
});
beforeEach(() => fake.reset());
afterEach(() => {
  calendlyHooks.beforeWrite = null;
});

const ops = () => fake.requests.map((r) => r.op);
const rowsOf = (t: ScheduleTenant) =>
  asMigrator<{ route_key: string; subscription_uri: string; connection_id: string }>(
    t.tenantId,
    'select route_key, subscription_uri, connection_id from tenant.schedule_calendly',
  );
/** Everything a tenant's audit rows, events and call records hold, as one text. */
async function traces(t: ScheduleTenant): Promise<string> {
  const audit = await asMigrator(
    t.tenantId,
    'select action, object_kind, detail from tenant.audit_log',
  );
  const outbox = await asMigrator(t.tenantId, 'select topic, payload from tenant.outbox');
  const calls = await asMigrator(t.tenantId, 'select * from tenant.connector_calls');
  return JSON.stringify({ audit, outbox, calls });
}

/** Connects a new connection of `t`; answers the connection id and the thrown error, if any. */
async function tryConnect(t: ScheduleTenant): Promise<{ connectionId: string; error: unknown }> {
  const connectionId = await addCalendlyConnection(t.db, actor);
  try {
    await connectCalendly(t.db, actor, { connectionId, features: CALENDLY_FEATURES });
    return { connectionId, error: null };
  } catch (error) {
    return { connectionId, error };
  }
}

describe('calendly connect', () => {
  it('claims the route before any call, subscribes with the URL and the key, writes one row', async () => {
    const t = await calendlyTenant('calc');
    const versionBefore = (await readScheduleSettings(t.db)).version;
    const routesAtCall: number[] = [];
    fake.onRequest = async (op) => {
      if (op === 'current_user') routesAtCall.push((await routesOf(t.tenantId)).length);
    };
    const connectionId = await addCalendlyConnection(t.db, actor);
    const answer = await connectCalendly(t.db, actor, {
      connectionId,
      features: CALENDLY_FEATURES,
    });
    expect(answer).toEqual({ connectionId });

    // The route was held when the first call went out.
    expect(ops()).toEqual(['current_user', 'webhook_subscribe']);
    expect(routesAtCall).toEqual([1]);

    const row = await readCalendly(t.db);
    expect(row).not.toBeNull();
    if (row === null) return;
    expect(row).toMatchObject({ tenantId: t.tenantId, connectionId, syncedAt: null });
    expect(row.routeKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await routesOf(t.tenantId)).toEqual([
      { kind: CALENDLY_ROUTE_KIND, external_id: row.routeKey, connection_id: connectionId },
    ]);
    expect(await platformApi().schedule_route_find(CALENDLY_ROUTE_KIND, row.routeKey)).toEqual({
      tenantId: t.tenantId,
      connectionId,
    });

    // The subscribe body: the callback URL with the key, the events and the sealed signing key.
    const url = await calendlyCallbackUrl(t.tenantId, row.routeKey);
    const subdomain = (await platformApi().email_tenant_info(t.tenantId)).subdomain;
    expect(url).toBe(`https://${subdomain}.${tenantDomain()}${CALENDLY_HOOK_PATH}${row.routeKey}`);
    const signingKey = openCalendlySigningKey(row);
    expect(signingKey).toMatch(/^whsec_[A-Za-z0-9_-]{43}$/);
    const subscribe = fake.requests[1]?.req;
    expect(subscribe?.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.parse(subscribe?.body ?? '{}')).toEqual({
      url,
      events: ['invitee.created', 'invitee.canceled'],
      organization: CALENDLY_ORG,
      user: CALENDLY_USER,
      scope: 'user',
      signing_key: signingKey,
    });
    expect([...fake.subscriptions.keys()]).toEqual([row.subscriptionUri]);

    // The box opens only for its own tenant, connection and route key.
    expect(row.signingBox).not.toHaveProperty('signingKey');
    expect(JSON.stringify(row.signingBox)).not.toContain(signingKey);
    expect(() => openCalendlySigningKey({ ...row, routeKey: 'x'.repeat(43) })).toThrow(
      'the secret box cannot be opened',
    );
    expect(calendlyBoxOwner(row)).toBe(
      JSON.stringify(['schedule_calendly', t.tenantId, connectionId, row.routeKey]),
    );

    // The settings version is not bumped; the audit names the connect.
    expect((await readScheduleSettings(t.db)).version).toBe(versionBefore);
    const audit = await asMigrator<{ action: string; detail: unknown }>(
      t.tenantId,
      `select action, detail from tenant.audit_log where action like 'schedule.calendly.%'`,
    );
    expect(audit).toEqual([{ action: 'schedule.calendly.connect', detail: { connectionId } }]);

    // A delivery signed with the key verifies with the support's signer.
    expect(signCalendlyDelivery(signingKey, '{}', new Date(0))).toMatch(/^t=0,v1=[0-9a-f]{64}$/);
  });

  it('puts no key, token or URI in the answer, the audit rows, the events or the call records', async () => {
    const t = await calendlyTenant('calx');
    const connectionId = await addCalendlyConnection(t.db, actor);
    const answer = await connectCalendly(t.db, actor, {
      connectionId,
      features: CALENDLY_FEATURES,
    });
    const row = await readCalendly(t.db);
    if (row === null || row.subscriptionUri === null) throw new Error('no link');
    const secrets = [
      openCalendlySigningKey(row),
      row.routeKey,
      row.subscriptionUri,
      await calendlyCallbackUrl(t.tenantId, row.routeKey),
      CALENDLY_TOKEN,
      CALENDLY_USER,
      CALENDLY_ORG,
    ];
    const seen = `${JSON.stringify(answer)}${await traces(t)}`;
    // Positive control: the call records are there.
    expect(seen).toContain('/webhook_subscriptions');
    for (const secret of secrets) expect(seen).not.toContain(secret);
  });

  it('refuses a second connect with schedule_calendly_connected and calls nothing', async () => {
    const t = await calendlyTenant('cal2');
    const first = await connectTenant(t, actor);
    fake.requests.length = 0;
    const { error } = await tryConnect(t);
    expect(error).toBeInstanceOf(ScheduleCalendlyConnectedError);
    expect(error).toMatchObject({ code: 'CONFLICT', reason: 'schedule_calendly_connected' });
    expect(ops()).toEqual([]);
    expect((await routesOf(t.tenantId)).map((r) => r.external_id)).toEqual([first.routeKey]);
    expect(await rowsOf(t)).toHaveLength(1);
    expect([...fake.subscriptions.keys()]).toEqual([first.subscriptionUri]);
  });

  it('a failed current_user releases the route and subscribes nothing', async () => {
    const t = await calendlyTenant('calu');
    let claimed: string[] = [];
    fake.onRequest = async (op) => {
      if (op === 'current_user') claimed = (await routesOf(t.tenantId)).map((r) => r.external_id);
    };
    fake.fail.current_user = 401;
    const { error } = await tryConnect(t);
    expect(error).toBeInstanceOf(ScheduleCalendlyCallError);
    expect(error).toMatchObject({ operation: 'current_user', callCode: 'http_401' });
    expect(claimed).toHaveLength(1);
    expect(ops()).toEqual(['current_user']);
    expect(await routesOf(t.tenantId)).toEqual([]);
    expect(await rowsOf(t)).toEqual([]);
    expect(fake.made).toEqual([]);
  });

  it('a failed subscribe releases the route; nothing is left at Calendly', async () => {
    const t = await calendlyTenant('cals');
    fake.fail.webhook_subscribe = 500;
    const { error } = await tryConnect(t);
    expect(error).toMatchObject({
      operation: 'webhook_subscribe',
      callCode: 'http_500',
      transient: true,
    });
    expect(ops()).toEqual(['current_user', 'webhook_subscribe']);
    expect(await routesOf(t.tenantId)).toEqual([]);
    expect(await rowsOf(t)).toEqual([]);
    expect(fake.subscriptions.size).toBe(0);
  });

  it('a failed final write releases the route and deletes the subscription', async () => {
    const t = await calendlyTenant('calw');
    calendlyHooks.beforeWrite = () => {
      throw new Error('planted write failure');
    };
    const { error } = await tryConnect(t);
    expect((error as Error).message).toBe('planted write failure');
    expect(ops()).toEqual(['current_user', 'webhook_subscribe', 'webhook_delete']);
    expect(fake.made).toHaveLength(1);
    expect(fake.requests[2]?.req.path).toBe(fake.made[0]?.slice('https://api.calendly.com'.length));
    expect(fake.subscriptions.size).toBe(0);
    expect(await routesOf(t.tenantId)).toEqual([]);
    expect(await rowsOf(t)).toEqual([]);
    // The record of the delete names no subscription.
    const seen = await traces(t);
    expect(seen).toContain('webhook_subscriptions/[secret]');
    expect(seen).not.toContain(fake.made[0] as string);
  });

  it('two concurrent connects end with one row, one route and one subscription', async () => {
    const t = await calendlyTenant('calr');
    // Both subscribes are held until both arrived: both connects passed their first check.
    let release: () => void = () => {};
    const both = new Promise<void>((resolve) => {
      release = resolve;
    });
    let arrived = 0;
    fake.onRequest = async (op) => {
      if (op !== 'webhook_subscribe') return;
      arrived += 1;
      if (arrived === 2) release();
      await both;
    };
    const results = await Promise.all([tryConnect(t), tryConnect(t)]);
    const winners = results.filter((r) => r.error === null);
    const losers = results.filter((r) => r.error !== null);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);
    expect(losers[0]?.error).toBeInstanceOf(ScheduleCalendlyConnectedError);

    const rows = await rowsOf(t);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.connection_id).toBe(winners[0]?.connectionId);
    expect(await routesOf(t.tenantId)).toEqual([
      {
        kind: CALENDLY_ROUTE_KIND,
        external_id: rows[0]?.route_key,
        connection_id: winners[0]?.connectionId,
      },
    ]);
    // Two were made; the loser's is deleted, the winner's is the row's.
    expect(fake.made).toHaveLength(2);
    expect([...fake.subscriptions.keys()]).toEqual([rows[0]?.subscription_uri]);
    expect(ops().filter((op) => op === 'webhook_delete')).toHaveLength(1);
  });

  it("another tenant's connection id is NOT_FOUND, and nothing is claimed or called", async () => {
    const t = await calendlyTenant('cala');
    const other = await calendlyTenant('calb');
    const foreign = await addCalendlyConnection(other.db, actor);
    await expect(
      connectCalendly(t.db, actor, { connectionId: foreign, features: CALENDLY_FEATURES }),
    ).rejects.toBeInstanceOf(ConnectionNotFoundError);
    await expect(
      connectCalendly(t.db, actor, { connectionId: 'not-a-uuid', features: CALENDLY_FEATURES }),
    ).rejects.toBeInstanceOf(ConnectionNotFoundError);
    expect(ops()).toEqual([]);
    expect(await routesOf(t.tenantId)).toEqual([]);
    expect(await routesOf(other.tenantId)).toEqual([]);
    expect(await rowsOf(t)).toEqual([]);
  });

  it("the tenant's own connection of another connector is NOT_FOUND, and nothing is claimed", async () => {
    const t = await calendlyTenant('calk');
    const connectionId = await addCalendlyConnection(t.db, actor);
    await asMigrator(
      t.tenantId,
      `update tenant.integration_connections set connector = 'http' where id = $1::uuid`,
      [connectionId],
    );
    await expect(
      connectCalendly(t.db, actor, { connectionId, features: CALENDLY_FEATURES }),
    ).rejects.toBeInstanceOf(ConnectionNotFoundError);
    expect(ops()).toEqual([]);
    expect(await routesOf(t.tenantId)).toEqual([]);
    expect(await rowsOf(t)).toEqual([]);
  });

  it('is refused with feature_off without schedule.calendly', async () => {
    const t = await calendlyTenant('calf');
    const connectionId = await addCalendlyConnection(t.db, actor);
    const refused = await connectCalendly(t.db, actor, {
      connectionId,
      features: ['schedule.core'],
    }).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as ValidationError).issues).toEqual([
      { path: 'connectionId', code: 'feature_off' },
    ]);
    expect(ops()).toEqual([]);
    expect(await routesOf(t.tenantId)).toEqual([]);
  });
});

describe('calendly disconnect', () => {
  it('deletes the subscription, releases the route and deletes the row', async () => {
    const t = await calendlyTenant('cald');
    const link = await connectTenant(t, actor);
    fake.requests.length = 0;
    const versionBefore = (await readScheduleSettings(t.db)).version;

    expect(await disconnectCalendly(t.db, actor)).toEqual({
      disconnected: true,
      subscriptionDeleted: true,
    });
    expect(ops()).toEqual(['webhook_delete']);
    expect(fake.subscriptions.size).toBe(0);
    expect(await routesOf(t.tenantId)).toEqual([]);
    expect(await platformApi().schedule_route_find(CALENDLY_ROUTE_KIND, link.routeKey)).toBeNull();
    expect(await readCalendly(t.db)).toBeNull();
    expect((await readScheduleSettings(t.db)).version).toBe(versionBefore);
    const audit = await asMigrator<{ action: string; detail: unknown }>(
      t.tenantId,
      `select action, detail from tenant.audit_log where action = 'schedule.calendly.disconnect'`,
    );
    expect(audit).toEqual([
      {
        action: 'schedule.calendly.disconnect',
        detail: { connectionId: link.connectionId, subscriptionDeleted: true },
      },
    ]);
    const seen = await traces(t);
    for (const secret of [link.signingKey, link.routeKey, link.subscriptionUri, CALENDLY_TOKEN]) {
      expect(seen).not.toContain(secret);
    }

    // Again: nothing to do. Then the tenant may connect anew.
    expect(await disconnectCalendly(t.db, actor)).toEqual({
      disconnected: false,
      subscriptionDeleted: false,
    });
    const again = await connectTenant(t, actor);
    expect(again.routeKey).not.toBe(link.routeKey);
    expect(await routesOf(t.tenantId)).toHaveLength(1);
  });

  it('a subscription already gone (404) disconnects too', async () => {
    const t = await calendlyTenant('cal4');
    await connectTenant(t, actor);
    fake.subscriptions.clear();
    expect(await disconnectCalendly(t.db, actor)).toEqual({
      disconnected: true,
      subscriptionDeleted: true,
    });
    expect(await routesOf(t.tenantId)).toEqual([]);
    expect(await readCalendly(t.db)).toBeNull();
  });

  it('a transient failure of the delete changes nothing; a lasting one disconnects anyway', async () => {
    const t = await calendlyTenant('cal5');
    const link = await connectTenant(t, actor);
    fake.fail.webhook_delete = 503;
    await expect(disconnectCalendly(t.db, actor)).rejects.toMatchObject({
      operation: 'webhook_delete',
      callCode: 'http_503',
      transient: true,
    });
    expect((await routesOf(t.tenantId)).map((r) => r.external_id)).toEqual([link.routeKey]);
    expect(await readCalendly(t.db)).not.toBeNull();

    // The token revoked: the subscription cannot be deleted by us; the link goes anyway.
    fake.fail.webhook_delete = 401;
    expect(await disconnectCalendly(t.db, actor)).toEqual({
      disconnected: true,
      subscriptionDeleted: false,
    });
    expect(await routesOf(t.tenantId)).toEqual([]);
    expect(await readCalendly(t.db)).toBeNull();
  });
});
