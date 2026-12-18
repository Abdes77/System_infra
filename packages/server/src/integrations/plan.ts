// Planning (docs/design/part-37.md section 3; autobuild/SPEC.md Q37.74): which sync rules a record
// event goes to, written as one `pending` row of `tenant.integration_events` per rule, worked
// later by `integrations.deliver` (TINTS09).
//
// Ported from the owner's repository (https://github.com/Abdes77/customer-support branch
// claude/autobuild, owner's own code, see THIRD_PARTY.md): the rule of `insertDeliveries` of
// `packages/integrations/src/server/plan.ts`, "an idempotency key per event and target, inserted
// on conflict do nothing", adapted: the target is a sync rule, the key `<event id>:<rule id>`,
// and only the rows this run actually inserted are returned (`returning id`), so an event
// delivered twice plans nothing and announces nothing twice. The source's settings logic
// (`crmWanted`, `EVENT_OPTION`, `sync_events`, `minimum_score`, webhook targets) is not ported:
// a rule's events and its JSON conditions (records.md §4) say which records go.
//
// For each active rule of the record's type and event:
//   1. its connection's connector feature must be on for the tenant (`readConnection`,
//      `getConnector(...).feature`); a missing connection or an unknown connector counts as off:
//      the rule is skipped, nothing planned;
//   2. `readForRule` (`records.ts`): the record as the rule's role reads it, its conditions
//      held; null: nothing planned. A role that is gone plans nothing for that rule and the
//      other rules go on.
// Then one `ctx.commit` (audit action `integrations.plan`) inserts the rows and names the event
// `integrations.event.planned { id }` for each row inserted, and always `integrations.plan.done
// { typeId, id, planned }` (ids and a count; `commitChange` needs an event): a repeated event
// plans nothing and still commits. No record value is in a row, an event or the audit row.
import type { JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import type { JobContext } from '@erp/jobs';
import { getConnector, readConnection } from '../connectors/index.ts';
import { RunFailure } from '../workflows/errors.ts';
import { readForRule } from './records.ts';
import { activeRulesFor, type SyncEvent, type SyncRule } from './rules.ts';

/** The event a planned row announces; `integrations.deliver` (TINTS09) takes it. */
export const PLANNED_TOPIC = 'integrations.event.planned';
/** The event every plan commit names; no job takes it. */
export const PLAN_DONE_TOPIC = 'integrations.plan.done';
/** The audit action of a plan commit. */
export const PLAN_ACTION = 'integrations.plan';

/** A record event to plan: the outbox event's id and what it names. */
export interface RecordEvent {
  /** The outbox event's id: half of each row's idempotency key. */
  eventId: string;
  event: SyncEvent;
  typeId: string;
  recordId: string;
}

/** The idempotency key of the row of `ruleId` for the event `eventId`. */
export const planKeyOf = (eventId: string, ruleId: string): string => `${eventId}:${ruleId}`;

const noCheck = async (): Promise<void> => {};

/** The rules whose connector feature is among the tenant's `features`. */
async function rulesWithFeature(
  ctx: JobContext,
  rules: SyncRule[],
  tenantFeatures: readonly string[],
): Promise<SyncRule[]> {
  const features = new Set<string>(tenantFeatures);
  const on = new Map<string, boolean>();
  const out: SyncRule[] = [];
  for (const rule of rules) {
    let allowed = on.get(rule.connectionId);
    if (allowed === undefined) {
      const connection = await readConnection(ctx.db, rule.connectionId);
      const def = connection ? getConnector(connection.connector) : undefined;
      allowed = def !== undefined && features.has(def.feature);
      on.set(rule.connectionId, allowed);
    }
    if (allowed) out.push(rule);
  }
  return out;
}

/**
 * Plans the record event `event` in the job's tenant: one pending journal row per active rule of
 * its type and event that is planned (see the top of this file), in the job's one `ctx.commit`.
 * `features` are the tenant's feature keys now (the job reads them). Returns the ids of the rows
 * inserted now (none for a repeated event). No rule read the record: nothing is committed.
 */
export async function planRecordEvent(
  ctx: JobContext,
  event: RecordEvent,
  features: readonly string[],
): Promise<string[]> {
  const rules = await rulesWithFeature(
    ctx,
    await activeRulesFor(ctx.db, event.typeId, event.event),
    features,
  );
  if (rules.length === 0) return [];
  const requestId = `integrations:plan:${event.eventId}`;
  const wanted: SyncRule[] = [];
  for (const rule of rules) {
    try {
      const row = await readForRule(ctx.db, rule, event.recordId, requestId);
      if (row) wanted.push(rule);
    } catch (error) {
      if (error instanceof RunFailure && error.code === 'role_gone') {
        console.warn('integrations.role_gone', { ruleId: rule.id });
        continue;
      }
      throw error;
    }
  }
  if (wanted.length === 0) return [];
  return ctx.commit<string[]>({
    actor: ctx.actor,
    action: PLAN_ACTION,
    object: { kind: 'record', id: event.recordId },
    authorize: noCheck,
    validate: noCheck,
    async apply(tx) {
      const inserted: string[] = [];
      for (const rule of wanted) {
        const rows = await tx.query<{ id: string }>(
          `insert into tenant.integration_events
             (tenant_id, id, rule_id, record_id, type_id, event, idempotency_key, state)
           values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6, $7, 'pending')
           on conflict (tenant_id, rule_id, idempotency_key) do nothing
           returning id::text`,
          [
            tx.tenantId,
            newId(),
            rule.id,
            event.recordId,
            event.typeId,
            event.event,
            planKeyOf(event.eventId, rule.id),
          ],
        );
        for (const row of rows) inserted.push(row.id);
      }
      return inserted;
    },
    audit: (ids): JsonObject => ({
      typeId: event.typeId,
      recordId: event.recordId,
      event: event.event,
      eventId: event.eventId,
      rules: wanted.map((r) => r.id),
      planned: ids,
    }),
    events: (ids) => [
      ...ids.map((id) => ({ topic: PLANNED_TOPIC, payload: { id } })),
      {
        topic: PLAN_DONE_TOPIC,
        payload: { typeId: event.typeId, id: event.recordId, planned: ids.length },
      },
    ],
  });
}
