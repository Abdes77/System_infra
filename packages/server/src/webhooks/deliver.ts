// The sending of an outgoing webhook (docs/design/part-09.md 2.18 to 2.20, section 5), in two
// parts. The job that uses them step by step is ../jobs/webhooks-deliver.ts.
//
// `sendWebhook` is the call itself: signed, through the gate, never to the platform's own hosts,
// with no transaction open. Nothing of the answer but its status is kept.
//
// The rest is every change this job makes to a delivery's row or to its endpoint. The rules are
// kept here, once:
// - The endpoint's row is locked first, then the delivery's. A commit that may change the endpoint
//   locks it `for update` from its first statement, every other one `for share`; never first the
//   one and then the other, or two jobs would wait for each other.
// - What was read before the commit decides nothing: `lockRows` reads it again under the locks.
//   The time comes from the database's clock, read once the locks are held.
// - A job changes a delivery only while it is `queued` with this job as its `outbox_id`. When it
//   is not, another job or a person was faster: the marker `NothingToWrite` undoes the whole
//   transaction, the endpoint's part included, and the job ends.
// - A call is claimed before it is made: the claim counts the attempt and sets `next_at`, before
//   which no other run may call or end the delivery. So whatever ends the run after the call, there are never more
//   than seven calls, and never two closer than the retry times.
// - Only an `active` endpoint is counted for or paused, so a pause gives one event and a disabled
//   endpoint stays disabled.
// - Audit rows and events hold ids, statuses and codes: never the address, a secret or a payload.
// What a person changes (store.ts) follows the same rules, with `lockEndpoint`, `clockOf` and
// `moveTo` of this file.
import { setTimeout as delay } from 'node:timers/promises';
import { type Change, commitChange, type Json, TenantBusyError, type TenantWriteTx } from '@erp/db';
import { EgressError, type EgressPolicy } from '@erp/egress';
import { enqueueJob, type JobContext } from '@erp/jobs';
import { egress } from '../adapters/egress.ts';
import { openSecrets, type SecretBox, SecretsUnavailableError } from '../connectors/secret-box.ts';
import { isOwnHost } from '../domain.ts';
import { secretKey, signWebhook, WEBHOOK_HEADERS } from './sign.ts';

/** The job that makes the calls: `{ deliveryId }`, or `{ resume: <endpoint id> }`. */
export const WEBHOOKS_DELIVER_JOB = 'webhooks.deliver';
/** The wait after a failed attempt 1 to 6, in seconds: about 24 hours in all. */
export const WEBHOOK_RETRY_SECONDS = [60, 300, 1800, 7200, 21600, 54000] as const;
/** The most calls of one delivery. */
export const WEBHOOK_MAX_ATTEMPTS = WEBHOOK_RETRY_SECONDS.length + 1;
/** An endpoint is paused after this many deliveries in a row failed for good. */
export const WEBHOOK_PAUSE_AFTER = 10;
/** How long a receiver may take to answer. */
export const WEBHOOK_TIMEOUT_MS = 10_000;
/** The most rows one `{ resume }` run gives their jobs. */
export const WEBHOOK_RESUME_SLICE = 200;
/** The wait before the answer of a call is saved again when the workspace was busy. */
const BUSY_RETRY_MS = 250;

export type WebhookPauseReason = 'failing' | 'role_gone';

// ---------- the call ----------

/** Where a call goes and what it is signed with, as one read of the endpoint gave it. */
export interface WebhookTarget {
  tenantId: string;
  endpointId: string;
  url: string;
  host: string;
  /** Sealed `{ current, previous? }`. */
  secretBox: SecretBox;
  /** Whether the previous secret still signs too (its end is in the future). */
  previousValid: boolean;
}

/** What came of a call. */
export interface WebhookOutcome {
  /** null: delivered (a `2xx`). Else `http_<status>`, a code of the gate, or why no call was made. */
  code: string | null;
  /** The status of the answer; null without one. */
  status: number | null;
  /** How long the call took; null when none was made. */
  ms: number | null;
  /** The size of the body. */
  bytes: number;
  /** Whether the gate was asked to make the call. */
  called: boolean;
}

/** The secrets a call is signed with, the current one first. */
function signingSecrets(target: WebhookTarget): string[] {
  const { current, previous } = openSecrets(target.tenantId, target.endpointId, target.secretBox);
  const wanted = target.previousValid && previous ? [current, previous] : [current];
  const secrets = wanted.filter((s): s is string => s !== undefined && secretKey(s) !== null);
  if (secrets.length !== wanted.length) {
    throw new SecretsUnavailableError('the endpoint has no usable signing secret');
  }
  return secrets;
}

/**
 * Sends `body` to the endpoint as event `id`, signed, and answers what came of it. Never throws
 * for the receiver, the gate or the secrets. Call it with no transaction open: it may take
 * `WEBHOOK_TIMEOUT_MS`. A job passes its `signal`: a run that was cut off before the call makes
 * none (it throws), because the answer could not be saved any more.
 */
export async function sendWebhook(
  target: WebhookTarget,
  message: { id: string; body: string },
  signal?: AbortSignal,
): Promise<WebhookOutcome> {
  const bytes = Buffer.byteLength(message.body, 'utf8');
  const notCalled = (code: string): WebhookOutcome => ({
    code,
    status: null,
    ms: null,
    bytes,
    called: false,
  });
  let secrets: string[];
  try {
    secrets = signingSecrets(target);
  } catch (error) {
    if (error instanceof SecretsUnavailableError) return notCalled(error.code);
    throw error;
  }
  if (await isOwnHost(target.host)) return notCalled('self_host');
  const policy: EgressPolicy = { hosts: [target.host], timeoutMs: WEBHOOK_TIMEOUT_MS };
  // The gate's request throws a TypeError for a host no policy can name; its check has a code.
  const checked = egress().check(target.url, policy);
  if (!checked.ok) return notCalled(checked.code);

  const timestamp = Math.floor(Date.now() / 1000);
  const headers = {
    'content-type': 'application/json',
    [WEBHOOK_HEADERS.id]: message.id,
    [WEBHOOK_HEADERS.timestamp]: String(timestamp),
    [WEBHOOK_HEADERS.signature]: signWebhook(secrets, message.id, timestamp, message.body),
  };
  signal?.throwIfAborted();
  const started = Date.now();
  try {
    const { status, ms } = await egress().request(
      { method: 'POST', url: target.url, headers, body: message.body },
      policy,
    );
    const code = status >= 200 && status <= 299 ? null : `http_${status}`;
    return { code, status, ms: Math.round(ms), bytes, called: true };
  } catch (error) {
    if (!(error instanceof EgressError)) throw error;
    return { code: error.code, status: null, ms: Date.now() - started, bytes, called: true };
  }
}

// ---------- the rows, under their locks ----------

/** A delivery and the job that may change it. */
export interface DeliveryRef {
  deliveryId: string;
  endpointId: string;
  /** The outbox id of the running job. */
  jobId: string;
}

type EndpointLock = 'update' | 'share';
type FinalStatus = 'delivered' | 'failed' | 'skipped' | 'expired';

export interface LockedEndpoint {
  status: 'active' | 'paused' | 'disabled';
  version: number;
  role_id: string;
  url: string;
  host: string;
  secret_box: SecretBox;
  previous_until: Date | string | null;
  /** As text: compared to the microsecond. */
  url_since: string;
}

interface LockedRows {
  /** null: the endpoint is gone. */
  endpoint: LockedEndpoint | null;
  attempts: number;
  nextAt: Date | null;
  /** The database's clock once the locks were held, in whole milliseconds. */
  now: Date;
}

/** Undoes a transaction that found nothing to change; `again`: the job looks once more. */
class NothingToWrite extends Error {
  constructor(readonly again: number | null = null) {
    super('nothing to write');
    this.name = 'NothingToWrite';
  }
}

/** Locks the endpoint's row, the first lock of every change; null when it is gone. */
export async function lockEndpoint(
  tx: TenantWriteTx,
  endpointId: string,
  lock: EndpointLock,
): Promise<LockedEndpoint | null> {
  const [endpoint] = await tx.query<LockedEndpoint & Record<string, unknown>>(
    `select status, version, role_id::text as role_id, url, host, secret_box, previous_until,
            url_since::text as url_since
       from tenant.webhook_endpoints
      where tenant_id = $1::uuid and id = $2::uuid for ${lock}`,
    [tx.tenantId, endpointId],
  );
  return endpoint ?? null;
}

/** A statement of its own: one that also takes a lock may read the clock before it waits. */
export async function clockOf(tx: TenantWriteTx): Promise<Date> {
  const [row] = await tx.query<{ now: Date | string }>('select clock_timestamp() as now');
  return new Date((row as { now: Date | string }).now);
}

/** Locks the endpoint, then the delivery; gives the transaction up when the row is not this job's. */
async function lockRows(
  tx: TenantWriteTx,
  ref: DeliveryRef,
  lock: EndpointLock,
): Promise<LockedRows> {
  const endpoint = await lockEndpoint(tx, ref.endpointId, lock);
  const [row] = await tx.query<{ attempts: number; next_at: Date | string | null }>(
    `select attempts, next_at from tenant.webhook_deliveries
      where tenant_id = $1::uuid and id = $2::uuid and endpoint_id = $3::uuid
        and status = 'queued' and outbox_id = $4::uuid
        for update`,
    [tx.tenantId, ref.deliveryId, ref.endpointId, ref.jobId],
  );
  if (!row) throw new NothingToWrite();
  return {
    endpoint,
    attempts: Number(row.attempts),
    nextAt: row.next_at === null ? null : new Date(row.next_at),
    now: await clockOf(tx),
  };
}

/**
 * Gives way to another run of the same job that claimed an attempt since this one read the row:
 * its call may be under way, and its answer decides.
 */
function giveWay({ nextAt, now }: LockedRows): void {
  const wait = nextAt === null ? 0 : nextAt.getTime() - now.getTime();
  if (wait > 0) throw new NothingToWrite(wait / 1000);
}

/** The next state of a locked delivery; `code` goes to `last_code`, which else stays. */
type NextState =
  | { status: 'queued'; nextAt: Date }
  | { status: 'held'; code?: string }
  | { status: FinalStatus; code?: string };

/**
 * Moves locked deliveries to `next`: a `queued` one gets its job (due at `nextAt`), a `held` one
 * has neither time nor job, any other one has its end.
 */
export async function moveTo(
  tx: TenantWriteTx,
  ids: readonly string[],
  next: NextState,
  now: Date,
): Promise<void> {
  const queued = next.status === 'queued';
  const jobs: (string | null)[] = [];
  for (const deliveryId of ids) {
    jobs.push(
      queued
        ? await enqueueJob(tx, WEBHOOKS_DELIVER_JOB, { deliveryId }, { runAt: next.nextAt })
        : null,
    );
  }
  await tx.query(
    `update tenant.webhook_deliveries d
        set status = $4, next_at = $5::timestamptz, outbox_id = m.job, finished_at = $6::timestamptz,
            last_code = coalesce($7, d.last_code)
       from unnest($2::uuid[], $3::uuid[]) as m(id, job)
      where d.tenant_id = $1::uuid and d.id = m.id`,
    [
      tx.tenantId,
      ids,
      jobs,
      next.status,
      queued ? next.nextAt : null,
      queued || next.status === 'held' ? null : now,
      queued ? null : (next.code ?? null),
    ],
  );
}

/** Pauses the endpoint when it is active; whether it was. */
async function pauseEndpoint(
  tx: TenantWriteTx,
  endpointId: string,
  reason: WebhookPauseReason,
  now: Date,
): Promise<boolean> {
  const rows = await tx.query(
    `update tenant.webhook_endpoints
        set status = 'paused', paused_reason = $3, updated_at = $4::timestamptz
      where tenant_id = $1::uuid and id = $2::uuid and status = 'active' returning 1`,
    [tx.tenantId, endpointId, reason, now],
  );
  return rows.length > 0;
}

/** Counts one delivery that failed for good; pauses the endpoint at `WEBHOOK_PAUSE_AFTER`. */
async function countFailure(tx: TenantWriteTx, endpointId: string, now: Date): Promise<boolean> {
  const [row] = await tx.query<{ consecutive_failures: number }>(
    `update tenant.webhook_endpoints set consecutive_failures = consecutive_failures + 1
      where tenant_id = $1::uuid and id = $2::uuid and status = 'active'
      returning consecutive_failures`,
    [tx.tenantId, endpointId],
  );
  if (!row || Number(row.consecutive_failures) < WEBHOOK_PAUSE_AFTER) return false;
  return pauseEndpoint(tx, endpointId, 'failing', now);
}

// ---------- the commits ----------

const noCheck = async (): Promise<void> => {};

/** What a commit did: ids and codes for the audit row, and the pause when it made one. */
interface Written {
  status: string;
  code?: string | null;
  attempt?: number;
  paused?: WebhookPauseReason | null;
}

/**
 * One change of a delivery under its locks. Its action and event are `webhook.deliver`, or
 * `webhook.pause` `{ endpointId, reason }` when it paused the endpoint: known only once it is
 * applied, which is before the audit row is written.
 */
function deliveryChange(
  ctx: JobContext,
  ref: DeliveryRef,
  lock: EndpointLock,
  act: (tx: TenantWriteTx, rows: LockedRows) => Promise<Written>,
): Change<Written> {
  const { deliveryId, endpointId } = ref;
  let action = 'webhook.deliver';
  return {
    actor: ctx.actor,
    get action() {
      return action;
    },
    object: { kind: 'webhook_delivery', id: deliveryId },
    authorize: noCheck,
    validate: noCheck,
    async apply(tx) {
      const written = await act(tx, await lockRows(tx, ref, lock));
      action = written.paused ? 'webhook.pause' : 'webhook.deliver';
      return written;
    },
    audit: ({ status, code, attempt, paused }) => ({
      endpointId,
      status,
      code: code ?? null,
      ...(attempt === undefined ? {} : { attempt }),
      ...(paused ? { reason: paused } : {}),
    }),
    events({ status, code, paused }) {
      const payload: Json = paused
        ? { endpointId, reason: paused }
        : { deliveryId, endpointId, status, code: code ?? null };
      return [{ topic: action, payload }];
    },
  };
}

/** Runs a commit; the wait after which the job looks again, null when it is through. */
async function unlessNothing(commit: Promise<unknown>): Promise<number | null> {
  try {
    await commit;
    return null;
  } catch (error) {
    if (error instanceof NothingToWrite) return error.again;
    throw error;
  }
}

/** Why a delivery ends without a call, as the job found it. */
export type EndWithoutCall =
  | { status: 'skipped'; code: 'not_visible' }
  | { status: 'failed'; code: 'quota' }
  | { status: 'expired'; code: 'event_gone' }
  | { status: 'held'; code: 'role_gone' };

/**
 * Ends the run without a call, by the state the locked rows have: the endpoint gone or disabled,
 * paused, the workspace off (`workspaceOff`), no attempt left, then `end`. When none of them holds
 * any more, or another run claimed a call meanwhile, nothing is written and the job looks again after the seconds this resolves to; null
 * when the job is through. A role that is gone pauses the endpoint.
 */
export function endWithoutCall(
  ctx: JobContext,
  ref: DeliveryRef,
  why: { workspaceOff: boolean; end?: EndWithoutCall },
): Promise<number | null> {
  const { workspaceOff, end } = why;
  const roleGone = end?.code === 'role_gone';
  const nextOf = ({ endpoint, attempts }: LockedRows): NextState => {
    if (!endpoint || endpoint.status === 'disabled') {
      return { status: 'expired', code: 'endpoint_off' };
    }
    if (roleGone) return { status: 'held', code: 'role_gone' };
    if (endpoint.status === 'paused') return { status: 'held' };
    if (workspaceOff) return { status: 'expired', code: 'workspace_off' };
    if (attempts >= WEBHOOK_MAX_ATTEMPTS) return { status: 'failed', code: 'interrupted' };
    if (end) return end;
    throw new NothingToWrite(1);
  };
  return unlessNothing(
    ctx.commit(
      deliveryChange(ctx, ref, roleGone ? 'update' : 'share', async (tx, rows) => {
        giveWay(rows);
        const next = nextOf(rows);
        await moveTo(tx, [ref.deliveryId], next, rows.now);
        const paused =
          roleGone &&
          next.status === 'held' &&
          (await pauseEndpoint(tx, ref.endpointId, 'role_gone', rows.now));
        return {
          status: next.status,
          code: next.status === 'queued' ? null : (next.code ?? null),
          paused: paused ? 'role_gone' : null,
        };
      }),
    ),
  );
}

/** An attempt that was claimed: the only thing the rest of the run may use of the endpoint. */
export interface ClaimedAttempt {
  attempt: number;
  /** The database's time of the claim. */
  at: Date;
  target: WebhookTarget;
}

const secondsAfter = (from: Date, seconds: number): Date =>
  new Date(from.getTime() + seconds * 1000);
/** The wait after attempt `n`. The last one has no retry; its claim keeps the first wait. */
const waitAfter = (attempt: number): number =>
  WEBHOOK_RETRY_SECONDS[attempt - 1] ?? WEBHOOK_RETRY_SECONDS[0];

/**
 * Claims the next attempt before its call: counted, and no other run may call before `next_at`.
 * Refused, with the seconds to wait, when the endpoint is not active, has no longer the address
 * (`urlSince`) the payload was made for, or another run claimed meanwhile; with null when the
 * delivery is no longer this job's.
 */
export async function claimAttempt(
  ctx: JobContext,
  ref: DeliveryRef,
  urlSince: string,
): Promise<ClaimedAttempt | { again: number | null }> {
  ctx.signal.throwIfAborted();
  try {
    return await commitChange<ClaimedAttempt>(ctx.db, {
      actor: ctx.actor,
      action: 'webhook.claim',
      object: { kind: 'webhook_delivery', id: ref.deliveryId },
      authorize: noCheck,
      validate: noCheck,
      async apply(tx) {
        const rows = await lockRows(tx, ref, 'share');
        giveWay(rows);
        const { endpoint, attempts, now } = rows;
        if (
          endpoint?.status !== 'active' ||
          endpoint.url_since !== urlSince ||
          attempts >= WEBHOOK_MAX_ATTEMPTS
        ) {
          throw new NothingToWrite(1);
        }
        const attempt = attempts + 1;
        await tx.query(
          `update tenant.webhook_deliveries set attempts = $3, next_at = $4::timestamptz
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, ref.deliveryId, attempt, secondsAfter(now, waitAfter(attempt))],
        );
        return {
          attempt,
          at: now,
          target: {
            tenantId: tx.tenantId,
            endpointId: ref.endpointId,
            url: endpoint.url,
            host: endpoint.host,
            secretBox: endpoint.secret_box,
            previousValid:
              endpoint.previous_until !== null && new Date(endpoint.previous_until) > now,
          },
        };
      },
      audit: ({ attempt }) => ({ endpointId: ref.endpointId, attempt }),
      events: ({ attempt }) => {
        // The last step before the commit: a run that was cut off claims nothing.
        ctx.signal.throwIfAborted();
        return [
          {
            topic: 'webhook.claim',
            payload: { deliveryId: ref.deliveryId, endpointId: ref.endpointId, attempt },
          },
        ];
      },
    });
  } catch (error) {
    if (error instanceof NothingToWrite) return { again: error.again };
    throw error;
  }
}

/** Failures that are the platform's or the event's, not the receiver's: never counted. */
const NOT_COUNTED: ReadonlySet<string> = new Set(['secrets_unavailable', 'body_too_large']);

/**
 * Writes what came of the claimed attempt: `delivered` (dated by the claim, so a change of the
 * address during the call comes after it), queued again with its next job, or `failed` for good,
 * which counts towards the pause. While the workspace is busy only the saving is repeated, never
 * the call, until the run's own limit ends it.
 */
export async function recordOutcome(
  ctx: JobContext,
  ref: DeliveryRef,
  claimed: ClaimedAttempt,
  outcome: WebhookOutcome,
): Promise<void> {
  const { attempt } = claimed;
  const { code } = outcome;
  const delivered = code === null;
  // A body that is too large never gets smaller.
  const final = code === 'body_too_large' || attempt >= WEBHOOK_MAX_ATTEMPTS;
  const changesEndpoint = delivered || (final && code !== 'body_too_large');
  const change = deliveryChange(
    ctx,
    ref,
    changesEndpoint ? 'update' : 'share',
    async (tx, { now }) => {
      await tx.query(
        `update tenant.webhook_deliveries
            set last_status = $3, last_code = $4, last_ms = $5, payload_bytes = $6,
                delivered_at = coalesce($7::timestamptz, delivered_at)
          where tenant_id = $1::uuid and id = $2::uuid`,
        [
          tx.tenantId,
          ref.deliveryId,
          outcome.status,
          code,
          outcome.ms,
          outcome.bytes,
          delivered ? claimed.at : null,
        ],
      );
      const next: NextState = delivered
        ? { status: 'delivered' }
        : final
          ? { status: 'failed' }
          : { status: 'queued', nextAt: secondsAfter(now, waitAfter(attempt)) };
      await moveTo(tx, [ref.deliveryId], next, now);
      let paused = false;
      if (delivered) {
        await tx.query(
          `update tenant.webhook_endpoints set consecutive_failures = 0
            where tenant_id = $1::uuid and id = $2::uuid and status = 'active'
              and consecutive_failures <> 0`,
          [tx.tenantId, ref.endpointId],
        );
      } else if (final && !NOT_COUNTED.has(code)) {
        paused = await countFailure(tx, ref.endpointId, now);
      }
      return { status: next.status, code, attempt, paused: paused ? 'failing' : null };
    },
  );
  for (;;) {
    try {
      await unlessNothing(ctx.commit(change));
      return;
    } catch (error) {
      if (!(error instanceof TenantBusyError)) throw error;
    }
    await delay(BUSY_RETRY_MS, undefined, { signal: ctx.signal });
  }
}

/**
 * One slice of `{ resume }`: the endpoint's queued rows that have no job yet get one, or follow
 * the endpoint when it was paused, disabled or removed again. True while more may be left.
 */
export async function resumeSlice(ctx: JobContext, endpointId: string): Promise<boolean> {
  let count = 0;
  await unlessNothing(
    commitChange<{ status: string; count: number }>(ctx.db, {
      actor: ctx.actor,
      action: 'webhook.queue',
      object: { kind: 'webhook_endpoint', id: endpointId },
      authorize: noCheck,
      validate: noCheck,
      async apply(tx) {
        const endpoint = await lockEndpoint(tx, endpointId, 'share');
        const rows = await tx.query<{ id: string }>(
          `select id::text as id from tenant.webhook_deliveries
            where tenant_id = $1::uuid and endpoint_id = $2::uuid
              and status = 'queued' and outbox_id is null
            order by created_at, id limit $3 for update`,
          [tx.tenantId, endpointId, WEBHOOK_RESUME_SLICE],
        );
        if (rows.length === 0) throw new NothingToWrite();
        const now = await clockOf(tx);
        const next: NextState =
          endpoint?.status === 'active'
            ? { status: 'queued', nextAt: now }
            : endpoint?.status === 'paused'
              ? { status: 'held' }
              : { status: 'expired', code: 'endpoint_off' };
        await moveTo(
          tx,
          rows.map((r) => r.id),
          next,
          now,
        );
        count = rows.length;
        return { status: next.status, count };
      },
      audit: (r) => ({ endpointId, ...r }),
      events: (r) => [{ topic: 'webhook.queue', payload: { endpointId, ...r } }],
    }),
  );
  return count === WEBHOOK_RESUME_SLICE;
}
