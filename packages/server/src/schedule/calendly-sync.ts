// The schedule `schedule.calendly.sync` (step TSCHS08; docs/design/part-37.md 4; autobuild/SPEC.md
// Q37.37): once a day, the tenant's Calendly subscription is looked for, and one that has
// disappeared is made again. Reuse, not a port: the platform's queue and schedules run it
// (`jobs.ts`).
//
// A tenant without a `tenant.schedule_calendly` row does nothing. Otherwise `webhook_get` asks
// Calendly (source `schedule`, the run's idempotency key) and the answer decides:
//   - an active subscription: `synced_at` is stored and a stale `error_code` cleared;
//   - a `404`, or any other state than `active` (or a link that holds no subscription): the
//     subscription is made again, in this order: `current_user` (Calendly's `webhook_subscribe`
//     needs the user and the organization), the old one deleted with `webhook_delete` (a `404`
//     is fine), then `webhook_subscribe` with the link's own callback URL and its sealed signing
//     key (sent once, in the body, and named in `clean`). The new URI is stored and `error_code`
//     cleared. The key is opened before anything is deleted, so a box that cannot be opened
//     deletes nothing;
//   - a refusal (`401`, `403`, `409`, any other answer that trying again cannot change, an
//     unopenable box): its code is stored in `error_code` and the run ends without a retry and
//     without a new subscription;
//   - a transient failure (a timeout, a `429`, a `5xx`, no connection) throws
//     `ScheduleCalendlyCallError`, so the queue retries the run (the next run starts at
//     `webhook_get` again, so a half-done re-subscribe is finished);
//   - a workspace that moves: nothing is made in its window (`callConnector`), and a subscription
//     made right before it, whose URI is refused, is deleted again; the run comes after the move.
// Only `tenant.schedule_calendly` is written, never the settings `version`. The audit row and the
// event hold the result and a code, never a key, a URI or a token.
import type { JsonObject } from '@erp/config';
import type { JobContext, JobResult } from '@erp/jobs';
import { scrubError } from '../adapters/scrub.ts';
import { calendly, callConnector, SecretsUnavailableError } from '../connectors/index.ts';
import { hostingRefusal } from '../middleware/hosting.ts';
import {
  type CalendlyRow,
  calendlyCallbackUrl,
  openCalendlySigningKey,
  readCalendly,
  ScheduleCalendlyCallError,
  subscriptionIdOf,
} from './calendly.ts';

export const SCHEDULE_CALENDLY_SYNC_JOB = 'schedule.calendly.sync';
/** How often the sync runs for every tenant with `schedule.calendly`. */
export const CALENDLY_SYNC_EVERY_SECONDS = 86_400;
/** The event of a run that wrote the link: `{ result }`. */
export const SCHEDULE_CALENDLY_SYNCED = 'schedule.calendly.synced';

type Result = 'active' | 'resubscribed' | 'refused';

/** A call that failed in a way trying again cannot change: the code goes to `error_code`. */
class Refusal extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'CalendlySyncRefusal';
  }
}

interface Calls {
  ctx: JobContext;
  row: CalendlyRow;
}

/** One call of the link's connection; a transient failure is thrown, any other is `ok: false`. */
async function call(
  { ctx, row }: Calls,
  operation: string,
  input: JsonObject,
  suffix = '',
  clean: readonly string[] = [],
  takesBack = false,
) {
  const res = await callConnector(ctx.db, ctx.actor, {
    connectionId: row.connectionId,
    operation,
    input,
    source: 'schedule',
    features: [calendly.feature],
    idempotencyKey: `${ctx.idempotencyKey}${suffix}`,
    ...(clean.length > 0 ? { clean } : {}),
    ...(takesBack ? { takesBack } : {}),
  });
  if (!res.ok && res.transient) throw new ScheduleCalendlyCallError(operation, res.code, true);
  return res;
}

/** Writes the link's row (only the run's link: a link made again meanwhile stays); the rows hit. */
async function store(
  ctx: JobContext,
  row: CalendlyRow,
  result: Result,
  set: { uri?: string; errorCode?: string },
): Promise<number> {
  return ctx.commit<number>({
    actor: ctx.actor,
    action: SCHEDULE_CALENDLY_SYNC_JOB,
    object: { kind: 'schedule_calendly', id: row.connectionId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const hit = await tx.query(
        result === 'refused'
          ? `update tenant.schedule_calendly set error_code = $3, updated_at = now()
              where tenant_id = $1::uuid and route_key = $2 returning tenant_id`
          : `update tenant.schedule_calendly
                set synced_at = now(), error_code = null, updated_at = now(),
                    subscription_uri = coalesce($3, subscription_uri)
              where tenant_id = $1::uuid and route_key = $2 returning tenant_id`,
        [
          tx.tenantId,
          row.routeKey,
          result === 'refused' ? (set.errorCode ?? null) : (set.uri ?? null),
        ],
      );
      return hit.length;
    },
    audit: () => ({
      result,
      ...(set.errorCode === undefined ? {} : { code: set.errorCode }),
    }),
    events: () => [{ topic: SCHEDULE_CALENDLY_SYNCED, payload: { result } }],
  });
}

/** The handler of the schedule `schedule.calendly.sync`. */
export async function syncCalendly(ctx: JobContext): Promise<JobResult> {
  const row = await readCalendly(ctx.db);
  if (row === null) return undefined;
  const calls: Calls = { ctx, row };

  try {
    // 1. Is the subscription there, and active?
    if (row.subscriptionUri !== null) {
      const got = await call(calls, 'webhook_get', { uri: row.subscriptionUri });
      if (got.ok && got.output.state === 'active') {
        await store(ctx, row, 'active', {});
        return undefined;
      }
      if (!got.ok && got.code !== 'http_404') throw new Refusal(got.code);
    }

    // 2. Make it again. The key first: a box that cannot be opened deletes nothing.
    let signingKey: string;
    try {
      signingKey = openCalendlySigningKey(row);
    } catch (error) {
      if (error instanceof SecretsUnavailableError) throw new Refusal('secrets_unavailable');
      throw error;
    }
    const url = await calendlyCallbackUrl(ctx.tenantId, row.routeKey);
    const me = await call(calls, 'current_user', {}, ':user');
    if (!me.ok) throw new Refusal(me.code);
    const { userUri, organizationUri } = me.output;
    if (typeof userUri !== 'string' || typeof organizationUri !== 'string') {
      throw new Refusal('invalid_answer');
    }
    if (row.subscriptionUri !== null) {
      const gone = await call(calls, 'webhook_delete', { uri: row.subscriptionUri }, ':delete');
      if (!gone.ok && gone.code !== 'http_404') throw new Refusal(gone.code);
    }
    const made = await call(
      calls,
      'webhook_subscribe',
      { url, organizationUri, userUri, signingKey },
      ':subscribe',
      [signingKey, row.routeKey],
    );
    if (!made.ok) throw new Refusal(made.code);
    const uri = made.output.uri;
    if (typeof uri !== 'string' || subscriptionIdOf(uri) === null) {
      throw new Refusal('invalid_answer');
    }
    /** The new subscription belongs to no one: a failure to delete it is logged. */
    const undo = async (): Promise<void> => {
      const gone = await call(calls, 'webhook_delete', { uri }, ':undo', [], true);
      if (!gone.ok && gone.code !== 'http_404') {
        console.error(`schedule: calendly subscription_delete_failed code=${gone.code}`);
      }
    };
    let hit: number;
    try {
      hit = await store(ctx, row, 'resubscribed', { uri });
    } catch (error) {
      // The workspace moves since: the run comes again after it and makes a new one, so this one,
      // which nothing names, must go. An undo that fails too hides no refusal.
      if (hostingRefusal(error)) {
        await undo().catch((failed: unknown) =>
          console.error(`schedule: calendly subscription_delete_failed ${scrubError(failed)}`),
        );
      }
      throw error;
    }
    // The link was removed while the run was calling.
    if (hit === 0) await undo();
  } catch (error) {
    if (error instanceof Refusal) {
      await store(ctx, row, 'refused', { errorCode: error.code.slice(0, 64) });
      return undefined;
    }
    throw error;
  }
  return undefined;
}
