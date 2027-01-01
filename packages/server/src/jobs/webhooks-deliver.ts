// The job `webhooks.deliver` (docs/design/part-09.md 2.18 to 2.20, section 5), on a queue of its
// own (`webhooks`), because a receiver may take 10 seconds to answer. For `{ deliveryId }`:
//   1. The delivery is `queued` with this job, else nothing. An earlier run claimed a call and its
//      time has not come (`next_at`): the job waits.
//   2. The endpoint is gone, disabled or paused, the workspace may not send, or no attempt is
//      left: the delivery ends or is held, without a call.
//   3. The payload as the endpoint's role may see it now (`principalOf`, ../webhooks/payload.ts).
//      The role is gone: held, and the endpoint pauses. Nothing to see, the event gone, the month's
//      quota reached: the delivery ends, without a call.
//   4. The attempt is claimed, the call made with no transaction open, one usage item written, and
//      the answer saved: delivered, queued again, or failed for good.
// For `{ resume: <endpoint id> }`: the rows `webhooks.resume` queued get their jobs, 200 a run.
// The rules for every one of these changes are in ../webhooks/deliver.ts. Whatever is thrown here
// is a database error: the runner tries the job again, and the claim keeps the calls apart.
import type { TenantDb } from '@erp/db';
import { defineJob, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { scrubError } from '../adapters/scrub.ts';
import { noteLocalUsage, quotaRefusal } from '../limits/quota.ts';
import type { TenantState } from '../middleware/context.ts';
import { type RuntimeReader, runtimeReader } from '../middleware/tenant-state.ts';
import { defaultUsageWriter } from '../usage.ts';
import {
  claimAttempt,
  type DeliveryRef,
  type EndWithoutCall,
  endWithoutCall,
  recordOutcome,
  resumeSlice,
  sendWebhook,
  WEBHOOK_MAX_ATTEMPTS,
  WEBHOOKS_DELIVER_JOB,
} from '../webhooks/deliver.ts';
import { webhookEvent } from '../webhooks/events.ts';
import { WEBHOOK_DELIVERIES_MONTH } from '../webhooks/limits.ts';
import {
  type DeliverySubject,
  eventOfDelivery,
  webhookBody,
  webhookData,
} from '../webhooks/payload.ts';
import { RunFailure } from '../workflows/errors.ts';
import { principalOf, type RunPrincipal } from '../workflows/principal.ts';

/**
 * The named test seam of this job: `runtime`, when set, is the reader of the tenant's state in
 * place of the shared one (30 s cache). Null outside tests.
 */
export const deliverJobHooks: { runtime: RuntimeReader | null } = { runtime: null };

const sharedRuntime = runtimeReader();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What the job is asked: exactly one of the two. */
function workOf(payload: unknown): { deliveryId: string } | { resume: string } | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const { deliveryId, resume } = payload as Record<string, unknown>;
  if (typeof deliveryId === 'string' && UUID.test(deliveryId)) return { deliveryId };
  return typeof resume === 'string' && UUID.test(resume) ? { resume } : null;
}

/** The delivery and its endpoint as read before the commits, which look at both again. */
interface QueuedDelivery extends DeliverySubject {
  attempts: number;
  createdAt: Date;
  /** Seconds until the next call may be made; 0 when it may now. */
  waitSeconds: number;
  endpoint: { active: boolean; roleId: string; urlSince: string } | null;
}

/** The delivery while it is `queued` with the job `jobId`; null for any other state. */
async function queuedDelivery(
  db: TenantDb,
  deliveryId: string,
  jobId: string,
): Promise<QueuedDelivery | null> {
  const [row] = await db.read((tx) =>
    tx.query(
      `select d.endpoint_id::text as endpoint_id, d.event_id::text as event_id, d.topic,
              d.type_id::text as type_id, d.record_id::text as record_id, d.attempts, d.created_at,
              greatest(0, extract(epoch from d.next_at - clock_timestamp()))::float8 as wait_seconds,
              e.status as endpoint_status, e.role_id::text as role_id, e.url_since::text as url_since
         from tenant.webhook_deliveries d
         left join tenant.webhook_endpoints e
           on e.tenant_id = d.tenant_id and e.id = d.endpoint_id
        where d.tenant_id = $1::uuid and d.id = $2::uuid
          and d.status = 'queued' and d.outbox_id = $3::uuid`,
      [tx.tenantId, deliveryId, jobId],
    ),
  );
  if (!row) return null;
  return {
    endpointId: row.endpoint_id as string,
    eventId: row.event_id as string,
    topic: row.topic as string,
    typeId: row.type_id as string | null,
    recordId: row.record_id as string | null,
    attempts: Number(row.attempts),
    createdAt: new Date(row.created_at as string | Date),
    waitSeconds: Number(row.wait_seconds ?? 0),
    endpoint:
      row.endpoint_status === null
        ? null
        : {
            active: row.endpoint_status === 'active',
            roleId: row.role_id as string,
            urlSince: row.url_since as string,
          },
  };
}

/** Whether the workspace may send this event now: as the fan-out asks before it queues one. */
function maySend(state: TenantState | null, topic: string): state is TenantState {
  const def = webhookEvent(topic);
  return (
    state?.status === 'active' &&
    state.billing.stage !== 'restricted' &&
    state.billing.stage !== 'shut' &&
    state.features.includes('webhooks.core') &&
    (!def || state.features.includes(def.feature))
  );
}

/** One `webhook_deliveries` item for the UTC day; a failed write is logged and swallowed. */
async function countCall(tenantId: string): Promise<void> {
  const day = new Date().toISOString().slice(0, 10);
  const items = [{ tenantId, day, metric: WEBHOOK_DELIVERIES_MONTH.metric, value: 1 }];
  try {
    await defaultUsageWriter(items);
    noteLocalUsage(tenantId, items);
  } catch (error) {
    console.error(`webhooks: usage.write_failed ${scrubError(error)}`);
  }
}

/** The body of the call, or why none is made. */
async function bodyOrEnd(
  ctx: JobContext,
  deliveryId: string,
  found: QueuedDelivery,
  endpoint: { roleId: string; urlSince: string },
  limits: Readonly<Record<string, number>>,
): Promise<{ body: string } | { end: EndWithoutCall }> {
  let principal: RunPrincipal;
  try {
    principal = await principalOf(
      ctx.db,
      { kind: 'role', userId: null, roleId: endpoint.roleId },
      `webhook:${deliveryId}`,
    );
  } catch (error) {
    if (!(error instanceof RunFailure) || error.code !== 'role_gone') throw error;
    return { end: { status: 'held', code: 'role_gone' } };
  }
  const event = await eventOfDelivery(ctx.db, found);
  if (!event) return { end: { status: 'expired', code: 'event_gone' } };
  const data = await webhookData(ctx.db, found, endpoint.urlSince, event, principal);
  if (data === null) return { end: { status: 'skipped', code: 'not_visible' } };
  if (await quotaRefusal({ tenantId: ctx.tenantId, limits }, WEBHOOK_DELIVERIES_MONTH.key)) {
    return { end: { status: 'failed', code: 'quota' } };
  }
  return { body: webhookBody({ ...event, createdAt: found.createdAt }, data) };
}

const lookAgain = (seconds: number | null): JobResult =>
  seconds === null ? undefined : { again: { afterSeconds: seconds } };

async function deliver(ctx: JobContext, deliveryId: string, jobId: string): Promise<JobResult> {
  const found = await queuedDelivery(ctx.db, deliveryId, jobId);
  if (!found) return;
  if (found.waitSeconds > 0) return lookAgain(found.waitSeconds);
  const ref: DeliveryRef = { deliveryId, endpointId: found.endpointId, jobId };
  const state = await (deliverJobHooks.runtime ?? sharedRuntime).get(ctx.tenantId);
  const { endpoint } = found;
  if (!maySend(state, found.topic)) {
    return lookAgain(await endWithoutCall(ctx, ref, { workspaceOff: true }));
  }
  if (!endpoint?.active || found.attempts >= WEBHOOK_MAX_ATTEMPTS) {
    return lookAgain(await endWithoutCall(ctx, ref, { workspaceOff: false }));
  }

  const made = await bodyOrEnd(ctx, deliveryId, found, endpoint, state.limits);
  if ('end' in made) {
    return lookAgain(await endWithoutCall(ctx, ref, { workspaceOff: false, end: made.end }));
  }

  const claimed = await claimAttempt(ctx, ref, endpoint.urlSince);
  if ('again' in claimed) return lookAgain(claimed.again);
  // From here only what the claim returned is used: the endpoint may change during the call.
  const outcome = await sendWebhook(
    claimed.target,
    { id: found.eventId, body: made.body },
    ctx.signal,
  );
  if (outcome.called) await countCall(ctx.tenantId);
  await recordOutcome(ctx, ref, claimed, outcome);
}

async function runDeliver(ctx: JobContext): Promise<JobResult> {
  const work = workOf(ctx.event?.payload);
  if (!ctx.event || !work) return;
  if ('deliveryId' in work) return deliver(ctx, work.deliveryId, ctx.event.id);
  if (await resumeSlice(ctx, work.resume)) return { again: { afterSeconds: 0 } };
}

/** Defines the job once. */
export function registerWebhooksDeliverJob(): void {
  if (jobByName(WEBHOOKS_DELIVER_JOB)) return;
  defineJob({
    name: WEBHOOKS_DELIVER_JOB,
    queue: 'webhooks',
    feature: 'webhooks.core',
    handler: runDeliver,
  });
}
