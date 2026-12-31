// Which endpoints of a workspace want an event (`../jobs/webhooks-fanout.ts` queues a call for
// each), and what the assistant is told of it: a saved record that goes to an address outside the
// workspace is never saved unasked.
import type { SqlRunner } from '@erp/db';
import { type RecordReaction, registerRecordReaction } from '../assistant/reactions.ts';

/** What of an event selects its endpoints. */
export interface Wanted {
  topic: string;
  /** The type of the record the event is about; null: only endpoints of every type want it. */
  typeId: string | null;
}

// $1 tenant, $2 topic, $3 record type.
export const WANTS = `from tenant.webhook_endpoints e
  where e.tenant_id = $1::uuid and e.status in ('active', 'paused') and $2 = any(e.events)
    and (e.type_ids is null or $3::uuid = any(e.type_ids))`;

export const wantedBy = async (tx: SqlRunner & { tenantId: string }, w: Wanted): Promise<boolean> =>
  (await tx.query(`select 1 ${WANTS} limit 1`, [tx.tenantId, w.topic, w.typeId])).length > 0;

/**
 * Whether an update of a record of the type can reach an address outside. A call reads its record
 * when it is made, also one for the record's creation, and it can wait for a day (a retry, or a
 * paused endpoint): so an endpoint that asks for new records alone gets the values of an update
 * too, and so does one that asked for them when a call that still waits was queued.
 */
const updateLeaves = async (tx: SqlRunner & { tenantId: string }, typeId: string) =>
  (await wantedBy(tx, { topic: 'record.created', typeId })) ||
  (await wantedBy(tx, { topic: 'record.updated', typeId })) ||
  (
    await tx.query(
      `select 1 from tenant.webhook_deliveries d
        where d.tenant_id = $1::uuid and d.type_id = $2::uuid and d.status in ('queued', 'held')
        limit 1`,
      [tx.tenantId, typeId],
    )
  ).length > 0;

/**
 * The reaction `webhooks`, registered by each file that reads record events for the webhooks: yes
 * when an endpoint wants the event of that type. A paused one counts, for it gets what was held
 * once it is started again; so does one whose role may see nothing of the record. The features of
 * the request say nothing here: the jobs read those of their own moment.
 */
export const webhooksReact: RecordReaction = async (ctx, typeId, event) =>
  ctx.db.read((tx) =>
    event === 'created'
      ? wantedBy(tx, { topic: 'record.created', typeId })
      : updateLeaves(tx, typeId),
  );
registerRecordReaction('webhooks', webhooksReact);
