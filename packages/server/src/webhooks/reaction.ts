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
 * The reaction `webhooks`, registered by each file that reads record events for the webhooks: yes
 * when an endpoint wants the event of that type. A paused one counts, for it gets what was held
 * once it is started again; so does one whose role may see nothing of the record.
 */
export const webhooksReact: RecordReaction = async (ctx, typeId, event) =>
  ctx.features.includes('webhooks.core') &&
  ctx.db.read((tx) => wantedBy(tx, { topic: `record.${event}`, typeId }));
registerRecordReaction('webhooks', webhooksReact);
