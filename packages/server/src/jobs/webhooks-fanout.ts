// The job `webhooks.fanout` (docs/design/part-09.md 2.17, section 5): one outbox event becomes
// one row of `tenant.webhook_deliveries` per endpoint that wants it, on queue `automation`, so a
// save does no work for the workspace's webhooks.
//   1. A topic that is no event to subscribe to, a workspace that is not active, without
//      `webhooks.core` or the event's own feature, or in stage `restricted` or `shut`: nothing.
//   2. A read asks whether any endpoint wants the event (its topic, its record type, not
//      disabled). None: nothing, and no transaction for a write.
//   3. One `ctx.commit` (audit action and event `webhook.queue`, ids and the topic only) reads the
//      endpoints again `for share`, so a pause or `resume` under way ends first and the status
//      that counts is the one in force: an `active` endpoint gets a `queued` row with its job
//      `webhooks.deliver`, a `paused` one a `held` row without a job. The unique key (endpoint,
//      event) keeps it to one row however often the job runs; a run that adds none writes nothing.
import type { Json, SqlRunner, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { defineJob, enqueueJob, type JobContext, jobByName, onEvent } from '@erp/jobs';
import { type RuntimeReader, runtimeReader } from '../middleware/tenant-state.ts';
import { WEBHOOKS_FANOUT_JOB, webhookEvent, webhookEvents } from '../webhooks/events.ts';

export { WEBHOOKS_FANOUT_JOB };

/** The job that makes the call; it is queued by name, with `{ deliveryId }`. */
const DELIVER_JOB = 'webhooks.deliver';

/**
 * The named test seam of this job: `runtime`, when set, is the reader of the tenant's state in
 * place of the shared one (30 s cache). Null outside tests.
 */
export const fanoutJobHooks: { runtime: RuntimeReader | null } = { runtime: null };

const sharedRuntime = runtimeReader();

/** What of the event selects its endpoints. */
interface Wanted {
  topic: string;
  /** The type of the record the event is about; null: only endpoints of every type want it. */
  typeId: string | null;
}

// $1 tenant, $2 topic, $3 record type.
const WANTS = `from tenant.webhook_endpoints e
  where e.tenant_id = $1::uuid and e.status in ('active', 'paused') and $2 = any(e.events)
    and (e.type_ids is null or $3::uuid = any(e.type_ids))`;

const wantedBy = async (tx: SqlRunner & { tenantId: string }, w: Wanted): Promise<boolean> =>
  (await tx.query(`select 1 ${WANTS} limit 1`, [tx.tenantId, w.topic, w.typeId])).length > 0;

/** The endpoints that want the event, locked `for share` until the transaction ends. */
const lockEndpoints = (tx: TenantWriteTx, w: Wanted) =>
  tx.query<{ id: string; status: 'active' | 'paused' }>(
    `select e.id::text as id, e.status ${WANTS} order by e.id for share`,
    [tx.tenantId, w.topic, w.typeId],
  );

// `next_at` is the clock after the endpoints are locked, not the time the transaction began.
const INSERT_DELIVERY = `insert into tenant.webhook_deliveries
    (tenant_id, id, endpoint_id, event_id, topic, type_id, record_id, status, next_at, created_at)
  values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6::uuid, $7::uuid, $8,
    case when $8 = 'queued' then clock_timestamp() end, $9::timestamptz)
  on conflict (tenant_id, endpoint_id, event_id) do nothing
  returning id`;

/** Every endpoint has its row already, or none wants the event any more: nothing is written. */
class NothingToQueue extends Error {}

const noCheck = async (): Promise<void> => {};

async function runFanout(ctx: JobContext): Promise<void> {
  const event = ctx.event;
  const def = event && webhookEvent(event.topic);
  if (!event || !def || def.subscribable === false) return;
  const state = await (fanoutJobHooks.runtime ?? sharedRuntime).get(ctx.tenantId);
  if (
    state?.status !== 'active' ||
    state.billing.stage === 'restricted' ||
    state.billing.stage === 'shut' ||
    !state.features.includes('webhooks.core') ||
    !state.features.includes(def.feature)
  ) {
    return;
  }
  const subject = def.subject(event.payload);
  // A `record.*` event always names its record; one that does not is malformed.
  if (!subject && event.topic.startsWith('record.')) return;
  const wanted: Wanted = { topic: event.topic, typeId: subject?.typeId ?? null };
  if (!(await ctx.db.read((tx) => wantedBy(tx, wanted)))) return;
  try {
    await ctx.commit<{ queued: string[]; held: string[] }>({
      actor: ctx.actor,
      action: 'webhook.queue',
      object: { kind: 'webhook_event', id: event.id },
      authorize: noCheck,
      validate: noCheck,
      async apply(tx) {
        const out = { queued: [] as string[], held: [] as string[] };
        for (const endpoint of await lockEndpoints(tx, wanted)) {
          const id = newId();
          const status = endpoint.status === 'active' ? 'queued' : 'held';
          const added = await tx.query(INSERT_DELIVERY, [
            tx.tenantId,
            id,
            endpoint.id,
            event.id,
            event.topic,
            wanted.typeId,
            subject?.recordId ?? null,
            status,
            event.createdAt,
          ]);
          if (added.length === 0) continue;
          out[status].push(id);
          if (status === 'held') continue;
          const outboxId = await enqueueJob(tx, DELIVER_JOB, { deliveryId: id });
          await tx.query(
            `update tenant.webhook_deliveries set outbox_id = $3::uuid
              where tenant_id = $1::uuid and id = $2::uuid`,
            [tx.tenantId, id, outboxId],
          );
        }
        if (out.queued.length + out.held.length === 0) throw new NothingToQueue();
        return out;
      },
      audit: (r) => ({ topic: event.topic, queued: r.queued, held: r.held }),
      events: (r) => [
        {
          topic: 'webhook.queue',
          payload: { eventId: event.id, queued: r.queued, held: r.held } satisfies Json,
        },
      ],
    });
  } catch (error) {
    if (!(error instanceof NothingToQueue)) throw error;
  }
}

/** Defines the job once and subscribes it to every event that can be subscribed to. */
export function registerWebhooksFanoutJob(): void {
  if (jobByName(WEBHOOKS_FANOUT_JOB)) return;
  const job = defineJob({
    name: WEBHOOKS_FANOUT_JOB,
    queue: 'automation',
    feature: 'webhooks.core',
    handler: runFanout,
  });
  for (const def of webhookEvents()) {
    if (def.subscribable !== false) onEvent(def.topic, job);
  }
}
