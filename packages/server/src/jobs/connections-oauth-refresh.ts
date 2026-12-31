// The job `connections.oauth.refresh` (autobuild/SPEC.md Q37.64; design part 37 section 3): every
// 30 minutes, for every tenant with `connectors.oauth` (and `connectors.core`), it keeps the OAuth
// tokens of the tenant's connections fresh even when no workflow calls them. `callConnector`
// refreshes only a token it is about to use (within 60 seconds of its end); this run refreshes
// every token that runs out within the hour.
//
// Which connections: the run's own tenant only (`ctx.db`), active, of a connector that is usable
// with the tenant's features (`oauthFlowUsable`: `connectors.core`, `connectors.oauth` and the
// connector's own, the rule of the sign-in too; none while `connectors.core` is off) and whose
// platform client is configured (`oauthClient`: a connector whose client is the connection's own has
// none, so the job leaves it out and the next call gets its token), whose OAuth row
// (`tenant.integration_oauth`) expires within the
// next hour; plus the connections of a client-credentials connector whose box
// holds no `oauthAccessToken` (no row, or a row made by a lease alone). Skipped: a code-flow row
// marked because its token is dead (it waits for a new sign-in), a row whose vendor is not to be
// asked yet (`refresh_retry_at`: a pause, a wait, a mark that may still heal), a token stored less than 5 minutes ago
// (a one-hour token is always "within the hour"; without this an `again` would refresh what the run
// just refreshed), a client-credentials row refused less than 15 minutes ago (the rule of
// `connectors/oauth/refresh.ts`) and a row whose refresh lease another caller holds now. At most 20
// connections per run, and the run stops when its signal aborts or 15 seconds have passed; when
// rows are left it returns `again` after 60 seconds, provided the run refreshed or marked at least
// one connection (a slice that only failed for a passing reason waits for the next tick).
// A row changed by something other than the store answers `secrets_unavailable`. It stays due and
// sorts first, so it takes no place of the 20: twenty such rows would keep every other one waiting.
//
// The order: first those whose last refresh went well, then those the vendor refused or did not answer,
// the one asked longest ago first; in both, the vendors take turns, each with its oldest expiry. So
// the connections of a vendor that is away keep no other vendor's out of the run.
//
// Each connection goes through `refreshConnection` (`connectors/oauth/refresh.ts`), which claims
// the lease, calls the vendor through the egress gate with no transaction open and writes through
// the store's `commitChange(ctx.db, …)` as `inbox.send` writes its claims. The run itself writes
// nothing of its own, so it ends as `inbox/send/job.ts` ends a run that has nothing to commit:
// with `undefined` or `again`. A refusal the vendor gives is marked by the store, which tells the
// administrators once (`connections.oauth.failed`). A failure keeps no text: an error of one
// connection does not stop the others, and the run then fails with a fixed message that names the
// error's class only (`withholdJobMessage` keeps the queue's copy empty too).
//
// Expected audit volume, per connection and day: one lease claim (`connection.oauth.lease`) and
// one `connection.oauth.refresh` row per token lifetime, about 48 rows a day for one-hour tokens
// (plus a rare `connection.oauth.lease_renew` when the claim ran short before the vendor call);
// none for a connection that is not due (the due rows are read, never written).
import { platformApi } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { oauthClient } from '../connectors/oauth/flow.ts';
import {
  CLIENT_CREDENTIALS_RETRY_MS,
  DEAD_TOKEN_CODES,
  type RefreshResult,
  refreshConnection,
} from '../connectors/oauth/refresh.ts';
import { REFUSED_CODE, REFUSED_LAST_DAYS } from '../connectors/oauth/store.ts';
import { connectorTypes, oauthFlowUsable } from '../connectors/registry.ts';
import { hostingRefusal } from '../middleware/hosting.ts';

export const CONNECTIONS_OAUTH_REFRESH_JOB = 'connections.oauth.refresh';
/** The schedule's period. */
export const OAUTH_REFRESH_EVERY_SECONDS = 1800;
/** A token that runs out within this many seconds is refreshed. */
export const OAUTH_REFRESH_WITHIN_SECONDS = 3600;
/** The most connections one run refreshes. */
export const OAUTH_REFRESH_SLICE = 20;
/**
 * A token stored (connected or refreshed) less than this many seconds ago is left alone: a token
 * of one hour is always "within the hour", and without this the run that follows an `again` (or
 * the next one) would refresh the tokens it just refreshed.
 */
export const OAUTH_REFRESH_SETTLE_SECONDS = 300;
/** The run stops starting new refreshes after this many milliseconds. */
export const OAUTH_REFRESH_BUDGET_MS = 15_000;
/** The wait before a run that left connections behind is started again. */
export const OAUTH_REFRESH_AGAIN_SECONDS = 60;

const ACCESS = 'oauthAccessToken';

/** The ids of the connections due now without those `tried` in this run, at most `limit`. */
async function dueConnections(
  ctx: JobContext,
  usable: readonly string[],
  clientCredentials: readonly string[],
  tried: readonly string[],
  limit: number,
): Promise<string[]> {
  const rows = await ctx.db.read((tx) =>
    tx.query<{ id: string }>(
      `select due.id::text as id from (
       select c.id, o.expires_at, trouble.is_so as troubled,
              row_number() over (partition by c.connector, trouble.is_so
                order by case when trouble.is_so then o.updated_at end nulls first,
                         o.expires_at nulls first, c.id) as turn
         from tenant.integration_connections c
         left join tenant.integration_oauth o
           on o.tenant_id = c.tenant_id and o.connection_id = c.id
        cross join lateral (select coalesce(o.refresh_refused_since, o.refresh_away_since,
                                            o.refresh_failed_at) is not null as is_so) trouble
        where c.status = 'active'
          and c.connector = any($1::text[])
          and (o.refresh_retry_at is null or o.refresh_retry_at <= now())
          and (o.refresh_failed_at is null
               or (o.flow = 'code' and o.refresh_failed_code is not null
                   and not (o.refresh_failed_code = any($9::text[]))
                   and (o.refresh_failed_code <> $10
                        or o.refresh_failed_at > now() - make_interval(days => $11::int)))
               or (o.flow = 'client_credentials'
                   and o.refresh_failed_at < now() - make_interval(secs => $3::int)))
          and (o.refresh_lease_until is null or o.refresh_lease_until < now())
          and ((o.expires_at is not null
                and o.expires_at <= now() + make_interval(secs => $4::int)
                and (greatest(o.connected_at, o.refreshed_at) is null
                     or greatest(o.connected_at, o.refreshed_at)
                          < now() - make_interval(secs => $7::int)))
               or (c.connector = any($2::text[]) and not ($5::text = any(c.secret_names))))
          and not (c.id = any($8::uuid[]))
       ) due
        order by due.troubled, due.turn, due.expires_at nulls first, due.id
        limit $6`,
      [
        usable,
        clientCredentials,
        Math.floor(CLIENT_CREDENTIALS_RETRY_MS / 1000),
        OAUTH_REFRESH_WITHIN_SECONDS,
        ACCESS,
        limit,
        OAUTH_REFRESH_SETTLE_SECONDS,
        tried,
        DEAD_TOKEN_CODES,
        REFUSED_CODE,
        REFUSED_LAST_DAYS,
      ],
    ),
  );
  return rows.map((r) => r.id);
}

/** One run of `connections.oauth.refresh`: one slice of the due connections. */
export async function refreshOAuthConnections(ctx: JobContext): Promise<JobResult> {
  const runtime = await platformApi().tenant_runtime(ctx.tenantId);
  const features = runtime?.features ?? [];
  const usable = connectorTypes().filter(
    (def) => def.oauth !== undefined && oauthFlowUsable(def, features) && oauthClient(def) !== null,
  );
  if (usable.length === 0) return;
  const keys = usable.map((def) => def.key);
  const clientCredentials = usable
    .filter((def) => def.oauth?.flow === 'client_credentials')
    .map((def) => def.key);
  const started = Date.now();
  const over = () => ctx.signal.aborted || Date.now() - started >= OAUTH_REFRESH_BUDGET_MS;
  const tried: string[] = [];
  let counted = 0;
  let settled = 0;
  let failure: string | null = null;
  /** Due connections this run did not try. */
  let left = true;
  while (left && counted < OAUTH_REFRESH_SLICE) {
    const room = OAUTH_REFRESH_SLICE - counted;
    // One more than there is room for says that rows are left.
    const due = await dueConnections(ctx, keys, clientCredentials, tried, room + 1);
    let done = 0;
    for (const id of due.slice(0, room)) {
      if (over()) break;
      done += 1;
      tried.push(id);
      counted += 1;
      try {
        const result = await refreshConnection(ctx.db, ctx.actor, id, {
          within: OAUTH_REFRESH_WITHIN_SECONDS,
          features,
        });
        // A row nobody can refresh takes no place.
        if (!result.ok && result.code === 'secrets_unavailable') counted -= 1;
        if (!leftDue(result)) settled += 1;
      } catch (error) {
        // The workspace moves: every other one would be refused too, and the run comes again.
        if (hostingRefusal(error)) throw error;
        // One connection's error never stops the others; only its class is kept.
        failure = error instanceof Error ? error.name : 'Error';
      }
    }
    left = done < due.length;
    if (over()) break;
  }
  if (failure !== null)
    throw new Error(`${CONNECTIONS_OAUTH_REFRESH_JOB}: a refresh failed (${failure})`);
  // `again` only when this run moved something out of the due list: a slice that failed for a
  // passing reason only (the vendor down, a 5xx, a timeout) stays due, and an `again` would ask
  // the vendor for the same connections every minute; the next tick of the schedule tries them.
  return left && settled > 0 ? { again: { afterSeconds: OAUTH_REFRESH_AGAIN_SECONDS } } : undefined;
}

/**
 * The connection is still due after this answer: a failure other than a marked refusal (a marked
 * code-flow row waits for a new sign-in, a client-credentials one 15 minutes) or a pause. An `ok` answer
 * means the token now runs out later than the hour (stored here or by another caller).
 */
function leftDue(result: RefreshResult): boolean {
  return (
    !result.ok && result.code !== 'oauth_refresh_failed' && result.code !== 'oauth_refresh_paused'
  );
}

/** Defines `connections.oauth.refresh` and its schedule, unless this process knows it already. */
export function registerConnectionsOAuthRefreshJob(): void {
  if (jobByName(CONNECTIONS_OAUTH_REFRESH_JOB)) return;
  const job = defineJob({
    name: CONNECTIONS_OAUTH_REFRESH_JOB,
    queue: 'automation',
    feature: 'connectors.oauth',
    handler: (ctx) => refreshOAuthConnections(ctx),
  });
  defineSchedule({
    name: CONNECTIONS_OAUTH_REFRESH_JOB,
    job,
    everySeconds: OAUTH_REFRESH_EVERY_SECONDS,
  });
}
