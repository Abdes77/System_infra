// The schedule `inbox.routes.reconcile` (step TINBS12; docs/design/part-36.md D4; QINB.13): the
// tenant's routes in `platform.inbox_routes` are made to match its channel rows. An orphan route
// (its channel gone) is released once it is old enough; a missing route of a receiving channel is
// claimed again; a claim another tenant holds sets the channel `error` with `inbox_route_taken`
// and tells the administrators once; another tenant's routes are never released or claimed.
import { commitChange, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { type JobContext, jobByName, registeredSchedules } from '@erp/jobs';
import { describe, expect, it } from 'vitest';
import { listTenantMembers } from '../../src/auth/index.ts';
import type { ChannelKind } from '../../src/inbox/channels/contract.ts';
import { registerInboxJobs } from '../../src/inbox/jobs.ts';
import {
  INBOX_ROUTES_RECONCILE_JOB,
  ORPHAN_AFTER_SECONDS,
  RECONCILE_EVERY_SECONDS,
  reconcileRoutes,
} from '../../src/inbox/routes.ts';
import { grantFeatures, type InboxTenant, inboxTenant, inChange, rows, unique } from './support.ts';

/** A bound inbox tenant with notifications; its owner pays, so `tenantAdmins` finds them. */
async function fresh(): Promise<InboxTenant & { ownerId: string }> {
  const t = await inboxTenant('inroute');
  await grantFeatures(t.tenantId, ['notifications.inbox']);
  const [owner] = await listTenantMembers(t.tenantId);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, billing_user_id) values ($1, $2)
       on conflict (tenant_id) do update set billing_user_id = excluded.billing_user_id`,
      [t.tenantId, owner?.userId],
    ),
  );
  return { ...t, ownerId: owner?.userId as string };
}

/** The job context of a scheduled run of `inbox.routes.reconcile` (no event). */
function reconcileContext(t: InboxTenant): JobContext {
  const runId = newId();
  return {
    job: INBOX_ROUTES_RECONCILE_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${runId}` },
    idempotencyKey: `${INBOX_ROUTES_RECONCILE_JOB}:${t.tenantId}:${new Date().toISOString()}`,
    commit: (change) => commitChange(t.db, change),
  };
}

const reconcile = (t: InboxTenant) => reconcileRoutes(reconcileContext(t));

/** A channel row of the tenant without a route; its id and account id. */
async function channel(
  t: InboxTenant,
  input: { kind?: ChannelKind; externalId?: string; status?: string } = {},
): Promise<{ id: string; kind: ChannelKind; externalId: string }> {
  const id = newId();
  const kind = input.kind ?? 'test';
  const externalId = input.externalId ?? unique('route-account-');
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_channels (tenant_id, id, kind, name, external_id, status)
       values ($1::uuid, $2::uuid, $3, 'A channel', $4, $5)`,
      [tx.tenantId, id, kind, externalId, input.status ?? 'active'],
    ),
  );
  return { id, kind, externalId };
}

/** Moves the tenant's routes' `created_at` back by `seconds`. */
const ageRoutes = (tenantId: string, seconds: number) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.inbox_routes set created_at = now() - make_interval(secs => $2)
        where tenant_id = $1::uuid`,
      [tenantId, seconds],
    ),
  );

/** The tenant's routes, as `kind|account|channel`, sorted. */
const routesOf = async (tenantId: string) =>
  (await platformApi().inbox_routes_of(tenantId))
    .map((r) => `${r.kind}|${r.externalId}|${r.channelId}`)
    .sort();

const channelState = async (t: InboxTenant, id: string) =>
  (
    await rows<{ status: string; last_error_code: string | null }>(
      t,
      `select status, last_error_code from tenant.inbox_channels
        where tenant_id = $1::uuid and id = $2::uuid`,
      [id],
    )
  )[0];

const errorNotifications = (t: InboxTenant) =>
  rows<{ user_id: string; subject: unknown }>(
    t,
    `select user_id, subject from tenant.notifications
      where tenant_id = $1::uuid and kind = 'inbox.channel.error' order by created_at`,
  );

describe('inbox.routes.reconcile: the schedule', () => {
  it('runs daily on the automation queue with the feature inbox.core', () => {
    registerInboxJobs();
    expect(jobByName(INBOX_ROUTES_RECONCILE_JOB)).toMatchObject({
      queue: 'automation',
      feature: 'inbox.core',
    });
    const schedule = registeredSchedules().find((s) => s.name === INBOX_ROUTES_RECONCILE_JOB);
    expect(schedule?.everySeconds).toBe(RECONCILE_EVERY_SECONDS);
    expect(RECONCILE_EVERY_SECONDS).toBe(86_400);
  });
});

describe('inbox.routes.reconcile', () => {
  it('releases an orphan route, re-claims a missing one and leaves a matching one', async () => {
    const t = await fresh();
    const kept = await channel(t);
    await platformApi().inbox_route_claim(t.tenantId, kept.kind, kept.externalId, kept.id);
    const missing = await channel(t);
    const orphanAccount = unique('gone-account-');
    const goneChannel = newId();
    await platformApi().inbox_route_claim(t.tenantId, 'test', orphanAccount, goneChannel);
    await ageRoutes(t.tenantId, ORPHAN_AFTER_SECONDS + 1);

    expect(await reconcile(t)).toBeUndefined();
    expect(await routesOf(t.tenantId)).toEqual(
      [`test|${kept.externalId}|${kept.id}`, `test|${missing.externalId}|${missing.id}`].sort(),
    );
    expect(await platformApi().inbox_route_find('test', orphanAccount)).toBeNull();
    expect(await platformApi().inbox_route_find('test', missing.externalId)).toEqual({
      tenantId: t.tenantId,
      channelId: missing.id,
    });
    expect((await channelState(t, missing.id))?.status).toBe('active');
    // The audited change names channel ids and counts, never an account id.
    const [event] = await rows<{ payload: Record<string, unknown> }>(
      t,
      `select payload from tenant.outbox
        where tenant_id = $1::uuid and topic = 'inbox.routes.reconciled'`,
    );
    expect(event?.payload).toEqual({ released: 1, claimed: [missing.id], taken: [] });
    expect(JSON.stringify(event?.payload)).not.toContain('account');

    // A second run finds nothing to do and writes nothing.
    expect(await reconcile(t)).toBeUndefined();
    const events = await rows<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.outbox
        where tenant_id = $1::uuid and topic = 'inbox.routes.reconciled'`,
    );
    expect(events[0]?.n).toBe(1);
  });

  it('keeps an orphan route younger than the limit (a create claims before it writes its row)', async () => {
    const t = await fresh();
    const account = unique('new-account-');
    await platformApi().inbox_route_claim(t.tenantId, 'test', account, newId());
    expect(await reconcile(t)).toBeUndefined();
    expect(await platformApi().inbox_route_find('test', account)).not.toBeNull();
  });

  it('a route whose channel was replaced by another of the same account is moved to it', async () => {
    const t = await fresh();
    const replaced = await channel(t);
    await platformApi().inbox_route_claim(t.tenantId, 'test', replaced.externalId, newId());
    await ageRoutes(t.tenantId, ORPHAN_AFTER_SECONDS + 1);
    await reconcile(t);
    expect(await routesOf(t.tenantId)).toEqual([`test|${replaced.externalId}|${replaced.id}`]);
  });

  it('claims nothing for a paused or disabled channel', async () => {
    const t = await fresh();
    const paused = await channel(t, { status: 'paused' });
    const disabled = await channel(t, { status: 'disabled' });
    expect(await reconcile(t)).toBeUndefined();
    expect(await routesOf(t.tenantId)).toEqual([]);
    expect((await channelState(t, paused.id))?.status).toBe('paused');
    expect((await channelState(t, disabled.id))?.status).toBe('disabled');
  });

  it('a claim another tenant holds sets the channel error with inbox_route_taken, tells the administrators once, and never takes the route', async () => {
    const a = await fresh();
    const b = await fresh();
    const account = unique('shared-account-');
    const bChannel = await channel(b, { externalId: account });
    await platformApi().inbox_route_claim(b.tenantId, 'test', account, bChannel.id);
    const aChannel = await channel(a, { externalId: account });

    await reconcile(a);
    expect(await channelState(a, aChannel.id)).toEqual({
      status: 'error',
      last_error_code: 'inbox_route_taken',
    });
    expect(await platformApi().inbox_route_find('test', account)).toEqual({
      tenantId: b.tenantId,
      channelId: bChannel.id,
    });
    const notes = await errorNotifications(a);
    expect(notes).toEqual([
      { user_id: a.ownerId, subject: { channelId: aChannel.id, code: 'inbox_route_taken' } },
    ]);
    // Still in error the next day: no second notification.
    await reconcile(a);
    expect(await errorNotifications(a)).toHaveLength(1);
    expect(await errorNotifications(b)).toHaveLength(0);

    // B lets the account go: A's next run claims it and the channel works again.
    await platformApi().inbox_route_release(b.tenantId, 'test', account);
    await reconcile(a);
    expect(await platformApi().inbox_route_find('test', account)).toEqual({
      tenantId: a.tenantId,
      channelId: aChannel.id,
    });
    expect(await channelState(a, aChannel.id)).toEqual({ status: 'active', last_error_code: null });
  });

  it('two overlapping runs with a new claim for a new channel between them leave the new route in place (TINB2S15a)', async () => {
    const t = await fresh();
    const account = unique('moved-account-');
    const goneChannel = newId();
    await platformApi().inbox_route_claim(t.tenantId, 'test', account, goneChannel);
    await ageRoutes(t.tenantId, ORPHAN_AFTER_SECONDS + 1);
    const newChannel = newId();

    // Run 1 reads its routes (the orphan of goneChannel among them), then, before it reads its
    // channels, run 2 releases the orphan and `inbox.channels.create` claims the account for a
    // new channel (it claims before it writes its row).
    const first = reconcileContext(t);
    let between = false;
    first.db = new Proxy(t.db, {
      get(target, key, receiver) {
        if (key !== 'read') return Reflect.get(target, key, receiver);
        return async (...args: Parameters<typeof target.read>) => {
          if (!between) {
            between = true;
            await reconcile(t);
            expect(await platformApi().inbox_route_find('test', account)).toBeNull();
            await platformApi().inbox_route_claim(t.tenantId, 'test', account, newChannel);
          }
          return target.read(...args);
        };
      },
    });
    expect(await reconcileRoutes(first)).toBeUndefined();
    expect(between).toBe(true);
    // Run 1's release named goneChannel: the route of the new channel stays.
    expect(await platformApi().inbox_route_find('test', account)).toEqual({
      tenantId: t.tenantId,
      channelId: newChannel,
    });
    expect(await routesOf(t.tenantId)).toEqual([`test|${account}|${newChannel}`]);
  });

  it("never releases or claims another tenant's routes", async () => {
    const a = await fresh();
    const b = await fresh();
    // B: a route with its channel, an orphan of its own and a channel without its route.
    const bKept = await channel(b);
    await platformApi().inbox_route_claim(b.tenantId, 'test', bKept.externalId, bKept.id);
    const bOrphan = unique('b-orphan-');
    await platformApi().inbox_route_claim(b.tenantId, 'test', bOrphan, newId());
    const bMissing = await channel(b);
    // A: an old orphan route of its own.
    await platformApi().inbox_route_claim(a.tenantId, 'test', unique('a-orphan-'), newId());
    await ageRoutes(a.tenantId, ORPHAN_AFTER_SECONDS + 1);
    await ageRoutes(b.tenantId, ORPHAN_AFTER_SECONDS + 1);
    const before = await routesOf(b.tenantId);
    const bStates = [await channelState(b, bKept.id), await channelState(b, bMissing.id)];

    await reconcile(a);
    expect(await routesOf(a.tenantId)).toEqual([]);
    expect(await routesOf(b.tenantId)).toEqual(before);
    expect(await platformApi().inbox_route_find('test', bMissing.externalId)).toBeNull();
    expect([await channelState(b, bKept.id), await channelState(b, bMissing.id)]).toEqual(bStates);
  });
});
