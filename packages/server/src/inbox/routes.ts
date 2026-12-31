// The schedule `inbox.routes.reconcile` (docs/design/part-36.md D4; autobuild/SPEC.md QINB.13):
// once a day, the tenant's routes in `platform.inbox_routes` are made to match its channel rows.
// New code: the owner's repository keeps its routes in the same table as its channels, so it has
// nothing to reconcile.
//
// The order of one run, for the run's tenant only:
//   1. Its routes, through `platformApi().inbox_routes_of(tenantId)` (the platform function
//      answers that tenant's routes only), then its channel rows of `tenant.inbox_channels`
//      through `ctx.db`. Routes first: a channel removed after its routes were read keeps its
//      route in the list, so it is not claimed again.
//   2. A route whose channel no longer exists (no channel row of this tenant with its channel id,
//      kind and account id) and that was claimed more than `ORPHAN_AFTER_SECONDS` ago is
//      released with `inbox_route_release_channel(tenantId, …, channel id)`, which releases only
//      this tenant's own route and only while it still names the channel id the run read: a
//      route claimed meanwhile for another channel (by `inbox.channels.create` after an
//      overlapping run released the orphan) stays (TINB2S15a). The age keeps a route claimed by
//      `inbox.channels.create` before its row is written (the create claims first) from being
//      released under it. A route held by an `unverified` channel (a mailbox that must be proven
//      again, whose release failed; TINB2S16) goes the same way: it keeps the address from its
//      real owner. Its status is read again before the release and after it, and a channel that
//      became active meanwhile keeps the route or claims it again; the proof does the same after
//      it activates (`email/poll.ts`), so neither order leaves an active channel without it.
//   3. A channel that receives messages (`active` or `error`; a `paused` or `disabled` one is an
//      administrator's state) without its route claims it with
//      `inbox_route_claim(tenantId, kind, account id, channel id)`. `ROUTE_TAKEN` (another
//      tenant, or another channel, holds the account) sets the channel `error` with
//      `inbox_route_taken`, and the administrators get `inbox.channel.error` when the channel
//      was not in error before (as the email poll raises it). A channel in error with
//      `inbox_route_taken` whose claim now succeeds is `active` again.
//   4. The channel states, in the run's one `ctx.commit`, re-checked there (an administrator's
//      pause or disable meanwhile stays theirs); the audit row and the event hold channel ids and
//      counts only, never an account id.
// Each list is bounded to `RECONCILE_BATCH` routes or channels; the run answers `again` when one
// had more. No SQL joins the platform and tenant schemas.
//
// The route of a WhatsApp business account (kind `whatsapp_account`, TINB2S10) belongs to the
// tenant's WhatsApp channels of that account (their connection's `businessAccountId`), not to one
// channel row: it is no orphan while one of them exists. A route that names a channel no longer
// on the account (removed, or moved to another connection) and is older than
// `ORPHAN_AFTER_SECONDS` is released with `inbox_route_release_channel` and claimed again for the
// account's first channel when one is left (the hooks need the route to name a WhatsApp channel);
// an account with a receiving channel and no route claims it again once the account is proven
// again (`whatsappAccountProven`: a receiving channel's connection lists its number among the
// account's numbers with its own token, no transaction open; a connection edited to name another
// business account claims nothing), and `ROUTE_TAKEN` sets its receiving channels `error` with
// `inbox_route_taken` as above. `settleAccountRoutes` does the
// same at once for one channel when `inbox.channels.remove` or `.update` moves it off its account.
import { type Json, PlatformApiError, platformApi, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { JobContext, JobResult } from '@erp/jobs';
import { INBOX_CHANNEL_ERROR } from '../notifications/kinds.ts';
import { notifyAll } from '../notifications/notify.ts';
import { tenantAdmins } from '../tenant-admins.ts';
import { whatsappAccountProven } from './channels/store.ts';
import { whatsappChannelsOfAccount } from './signals.ts';

export const INBOX_ROUTES_RECONCILE_JOB = 'inbox.routes.reconcile';
/** Once a day. */
export const RECONCILE_EVERY_SECONDS = 86_400;
/** A route without its channel is released only once it is older than this. */
export const ORPHAN_AFTER_SECONDS = 900;
/** The most releases, and the most claims, of one run. */
export const RECONCILE_BATCH = 200;
/** The error code of a channel whose account another tenant or channel holds. */
export const ROUTE_TAKEN_CODE = 'inbox_route_taken';
/** The event of a run that changed anything: channel ids and counts only. */
export const INBOX_ROUTES_RECONCILED = 'inbox.routes.reconciled';
/** When a run that left work waiting runs again. */
const AGAIN_AFTER_SECONDS = 1;
/** The route kind of a WhatsApp business account (the hooks' `WHATSAPP_ACCOUNT_ROUTE`). */
export const WHATSAPP_ACCOUNT_ROUTE = 'whatsapp_account';

/** The statuses of a channel that receives messages, so its route must exist. */
const RECEIVING = ['active', 'error'];
/** The status of a mailbox not proven (again) yet: it holds no route. */
const UNVERIFIED = 'unverified';

interface ChannelRow {
  id: string;
  kind: string;
  externalId: string;
  status: string;
  lastErrorCode: string | null;
  /** A WhatsApp channel's business account, from its connection's settings. */
  businessAccountId: string | null;
  /** The connection a Meta channel sends through. */
  connectionId: string | null;
}

export interface ReconcileOutcome {
  /** The channel ids the released routes named. */
  released: string[];
  /** The channels whose route was claimed now. */
  claimed: string[];
  /** The channels whose account another tenant or channel holds. */
  taken: string[];
}

/** The handler of the schedule `inbox.routes.reconcile`. */
export async function reconcileRoutes(ctx: JobContext): Promise<JobResult> {
  const tenantId = ctx.tenantId;
  // 1. The routes first, then the channels.
  const routes = await platformApi().inbox_routes_of(tenantId);
  const channels = await readChannels(ctx.db);
  const byId = new Map(channels.map((c) => [c.id, c]));
  const routeKey = (kind: string, externalId: string, channelId: string) =>
    JSON.stringify([kind, externalId, channelId]);
  const held = new Set(routes.map((r) => routeKey(r.kind, r.externalId, r.channelId)));

  // 2. Routes without their channel.
  const cutoff = Date.now() - ORPHAN_AFTER_SECONDS * 1000;
  const accountRoutes = routes.filter((r) => r.kind === WHATSAPP_ACCOUNT_ROUTE);
  const orphans = routes.filter((r) => {
    if (r.kind === WHATSAPP_ACCOUNT_ROUTE) return false;
    const channel = byId.get(r.channelId);
    const gone =
      !channel ||
      channel.kind !== r.kind ||
      channel.externalId !== r.externalId ||
      channel.status === UNVERIFIED;
    return gone && new Date(r.createdAt).getTime() <= cutoff;
  });
  // The accounts this tenant holds, for any of its channels: one held for another channel that
  // is not released in this run (too young) is not claimed over it.
  const accountKey = (kind: string, externalId: string) => JSON.stringify([kind, externalId]);
  const ownAccounts = new Set(routes.map((r) => accountKey(r.kind, r.externalId)));
  const released: string[] = [];
  for (const route of orphans.slice(0, RECONCILE_BATCH)) {
    const unproven = byId.get(route.channelId)?.status === UNVERIFIED;
    if (unproven && (await statusOf(ctx.db, route.channelId)) !== UNVERIFIED) continue;
    const gone = await platformApi().inbox_route_release_channel(
      tenantId,
      route.kind,
      route.externalId,
      route.channelId,
    );
    if (gone && unproven && RECEIVING.includes((await statusOf(ctx.db, route.channelId)) ?? '')) {
      try {
        await platformApi().inbox_route_claim(
          tenantId,
          route.kind,
          route.externalId,
          route.channelId,
        );
      } catch (error) {
        // Taken in between: the next run finds the channel without its route (step 3).
        if (!(error instanceof PlatformApiError && error.code === 'ROUTE_TAKEN')) throw error;
      }
      continue;
    }
    if (gone) {
      released.push(route.channelId);
      ownAccounts.delete(accountKey(route.kind, route.externalId));
    }
  }

  // 3. Channels without their route.
  const missing = channels.filter(
    (c) =>
      RECEIVING.includes(c.status) &&
      !held.has(routeKey(c.kind, c.externalId, c.id)) &&
      !ownAccounts.has(accountKey(c.kind, c.externalId)),
  );
  const claimed: ChannelRow[] = [];
  const taken: ChannelRow[] = [];
  for (const channel of missing.slice(0, RECONCILE_BATCH)) {
    try {
      await platformApi().inbox_route_claim(tenantId, channel.kind, channel.externalId, channel.id);
      claimed.push(channel);
    } catch (error) {
      if (error instanceof PlatformApiError && error.code === 'ROUTE_TAKEN') taken.push(channel);
      else throw error;
    }
  }

  // 3b. The business accounts' routes: they follow the tenant's WhatsApp channels of the account.
  const accounts = new Map<string, ChannelRow[]>();
  for (const channel of channels) {
    if (channel.kind !== 'whatsapp' || channel.businessAccountId === null) continue;
    const holders = accounts.get(channel.businessAccountId) ?? [];
    holders.push(channel);
    accounts.set(channel.businessAccountId, holders);
  }
  const heldAccounts = new Set(accountRoutes.map((r) => r.externalId));
  const stale = accountRoutes.filter(
    (r) =>
      !(accounts.get(r.externalId) ?? []).some((c) => c.id === r.channelId) &&
      new Date(r.createdAt).getTime() <= cutoff,
  );
  const accountClaimed: string[] = [];
  for (const route of stale.slice(0, RECONCILE_BATCH)) {
    const gone = await platformApi().inbox_route_release_channel(
      tenantId,
      route.kind,
      route.externalId,
      route.channelId,
    );
    if (!gone) continue;
    released.push(route.channelId);
    heldAccounts.delete(route.externalId);
    // Moved to the account's first channel left, whatever its status: not an orphan while one is.
    const next = accounts.get(route.externalId)?.[0];
    if (next === undefined) continue;
    try {
      await platformApi().inbox_route_claim(tenantId, route.kind, route.externalId, next.id);
      heldAccounts.add(route.externalId);
      accountClaimed.push(next.id);
    } catch (error) {
      if (!(error instanceof PlatformApiError && error.code === 'ROUTE_TAKEN')) throw error;
    }
  }
  const missingAccounts = [...accounts].filter(
    ([account, holders]) =>
      !heldAccounts.has(account) && holders.some((c) => RECEIVING.includes(c.status)),
  );
  let features: readonly string[] | null = null;
  for (const [account, holders] of missingAccounts.slice(0, RECONCILE_BATCH)) {
    const receiving = holders.filter((c) => RECEIVING.includes(c.status));
    // Proven again before it is claimed: the connection's settings name the account, and an
    // administrator may have edited them since the channel's own proof.
    features ??= (await platformApi().tenant_runtime(tenantId))?.features ?? [];
    let first: ChannelRow | undefined;
    for (const channel of receiving) {
      if (channel.connectionId === null) continue;
      const proven = await whatsappAccountProven(
        ctx.db,
        ctx.actor,
        {
          connectionId: channel.connectionId,
          phoneNumberId: channel.externalId,
          businessAccountId: account,
        },
        features,
      );
      if (proven) {
        first = channel;
        break;
      }
    }
    if (first === undefined) {
      console.error(`inbox: route_claim_skipped kind=${WHATSAPP_ACCOUNT_ROUTE} code=unproven`);
      continue;
    }
    try {
      await platformApi().inbox_route_claim(tenantId, WHATSAPP_ACCOUNT_ROUTE, account, first.id);
      accountClaimed.push(first.id);
    } catch (error) {
      if (!(error instanceof PlatformApiError && error.code === 'ROUTE_TAKEN')) throw error;
      for (const channel of receiving) {
        if (!taken.some((c) => c.id === channel.id)) taken.push(channel);
      }
    }
  }

  const more =
    orphans.length > RECONCILE_BATCH ||
    missing.length > RECONCILE_BATCH ||
    stale.length > RECONCILE_BATCH ||
    missingAccounts.length > RECONCILE_BATCH;
  const again = more ? { again: { afterSeconds: AGAIN_AFTER_SECONDS } } : undefined;
  if (released.length + claimed.length + accountClaimed.length + taken.length === 0) return again;

  // 4. The channel states, in the run's one `ctx.commit`.
  const turning = taken.some((c) => c.status !== 'error');
  const admins = turning ? (await tenantAdmins(tenantId)).map((a) => a.userId) : [];
  const recovered = claimed.filter(
    (c) => c.status === 'error' && c.lastErrorCode === ROUTE_TAKEN_CODE,
  );
  await ctx.commit({
    actor: ctx.actor,
    action: INBOX_ROUTES_RECONCILE_JOB,
    object: { kind: 'inbox_routes', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx): Promise<ReconcileOutcome> => {
      const nowTaken: string[] = [];
      for (const channel of taken) {
        const [row] = await tx.query<{ status: string }>(
          `select status from tenant.inbox_channels
            where tenant_id = $1::uuid and id = $2::uuid for update`,
          [tx.tenantId, channel.id],
        );
        if (!row || !RECEIVING.includes(row.status)) continue;
        await tx.query(
          `update tenant.inbox_channels
              set status = 'error', last_error_code = $3,
                  updated_at = case when status <> 'error' then now() else updated_at end
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, channel.id, ROUTE_TAKEN_CODE],
        );
        nowTaken.push(channel.id);
        if (row.status !== 'error') {
          await notifyAll(tx, {
            kind: INBOX_CHANNEL_ERROR.key,
            userIds: admins,
            subject: { channelId: channel.id, code: ROUTE_TAKEN_CODE },
          });
        }
      }
      for (const channel of recovered) {
        await tx.query(
          `update tenant.inbox_channels
              set status = 'active', last_error_code = null, updated_at = now()
            where tenant_id = $1::uuid and id = $2::uuid and status = 'error'
              and last_error_code = $3`,
          [tx.tenantId, channel.id, ROUTE_TAKEN_CODE],
        );
      }
      const claimedIds = [...new Set([...claimed.map((c) => c.id), ...accountClaimed])];
      return { released: [...new Set(released)], claimed: claimedIds, taken: nowTaken };
    },
    audit: (done) => ({
      released: done.released,
      claimed: done.claimed,
      taken: done.taken,
    }),
    events: (done) => [
      {
        topic: INBOX_ROUTES_RECONCILED,
        payload: {
          released: done.released.length,
          claimed: done.claimed as unknown as Json,
          taken: done.taken as unknown as Json,
        },
      },
    ],
  });
  return again;
}

/** The channel's status now; null when its row is gone. */
async function statusOf(db: TenantDb, channelId: string): Promise<string | null> {
  const [row] = await db.read((tx) =>
    tx.query<{ status: string }>(
      'select status from tenant.inbox_channels where tenant_id = $1::uuid and id = $2::uuid',
      [tx.tenantId, channelId],
    ),
  );
  return row?.status ?? null;
}

async function readChannels(db: TenantDb): Promise<ChannelRow[]> {
  // Both tables are the tenant's (schema `tenant`): the connection only names the account.
  const found = await db.read((tx) =>
    tx.query<{
      id: string;
      kind: string;
      external_id: string;
      status: string;
      last_error_code: string | null;
      business_account_id: string | null;
      connection_id: string | null;
    }>(
      `select c.id, c.kind, c.external_id, c.status, c.last_error_code,
              case when c.kind = 'whatsapp' and k.connector = 'whatsapp_cloud'
                   then k.settings ->> 'businessAccountId' end as business_account_id,
              c.connection_id::text as connection_id
         from tenant.inbox_channels c
         left join tenant.integration_connections k
           on k.tenant_id = c.tenant_id and k.id = c.connection_id
        where c.tenant_id = $1::uuid order by c.created_at, c.id`,
      [tx.tenantId],
    ),
  );
  return found.map((r) => ({
    id: r.id,
    kind: r.kind,
    externalId: r.external_id,
    status: r.status,
    lastErrorCode: r.last_error_code,
    businessAccountId: r.business_account_id,
    connectionId: r.connection_id,
  }));
}

/**
 * After the WhatsApp channel `channelId` of `db`'s tenant left its business account (removed, or
 * moved to another connection): each account route that names it moves to another WhatsApp
 * channel of the tenant on that account, or is released when none is left. A route that names it
 * while it is still on the account stays. Released only while the route names that channel
 * (`inbox_route_release_channel`); a claim another tenant made in between is logged and left to
 * the daily reconcile.
 */
export async function settleAccountRoutes(db: TenantDb, channelId: string): Promise<void> {
  const routes = (await platformApi().inbox_routes_of(db.tenantId)).filter(
    (r) => r.kind === WHATSAPP_ACCOUNT_ROUTE && r.channelId === channelId,
  );
  for (const route of routes) {
    const holders = await whatsappChannelsOfAccount(db, route.externalId);
    if (holders.includes(channelId)) continue;
    const gone = await platformApi().inbox_route_release_channel(
      db.tenantId,
      route.kind,
      route.externalId,
      channelId,
    );
    const next = holders[0];
    if (!gone || next === undefined) continue;
    try {
      await platformApi().inbox_route_claim(db.tenantId, route.kind, route.externalId, next);
    } catch (error) {
      if (!(error instanceof PlatformApiError && error.code === 'ROUTE_TAKEN')) throw error;
      console.error(`inbox: route_claim_failed kind=${WHATSAPP_ACCOUNT_ROUTE} code=ROUTE_TAKEN`);
    }
  }
}
