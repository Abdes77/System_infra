// The store of the economic nexus alerts (Q15.150, Q15.152, Q15.153, track T15N): one row of
// `tenant.tax_nexus_alerts` says that a legal entity reached the sales tax threshold of a US state
// in a period. `raiseNexusAlert` raises an alert once, `newestNexusAlerts` reads the newest per
// region, `acknowledgeNexusAlert` closes it. No row, audit detail or event holds an amount or a
// count: the figures are computed through the caller's store each time.
//
// Raising an alert tells the people of `nexusAudience`, in the same change (`notify`, kind
// `finance.nexus.reached`); `notified_at` is set when at least one of them got a notification and
// stays null otherwise.
//
// This file does not check that the legal entity exists, nor who may call: the procedures check
// the grant (T15NS05), and the daily check works through the entities it has read (T15NS06).
import {
  type Actor,
  commitChange,
  platformApi,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type { NexusRange } from '@erp/tax';
import { listTenantMembers } from '../auth/index.ts';
import { FINANCE_NEXUS_REACHED } from '../notifications/kinds.ts';
import { MAX_RECIPIENTS, notify } from '../notifications/notify.ts';
import { grantHolders } from '../tenant-admins.ts';
import { isUncovered } from './nexus-figures.ts';

export interface NexusAlertContext {
  db: TenantDb;
  actor: Actor;
}

export interface NexusAlert {
  id: string;
  legalEntityId: string;
  /** The two-letter code of the state. */
  region: string;
  /** Days as `YYYY-MM-DD`. */
  reachedOn: string;
  periodFrom: string;
  periodTo: string;
  packVersion: string;
  /** ISO, UTC; `null` while the alert is open. */
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
}

/** Who is told of an alert, and the tenant's features, both read before the change. */
export interface NexusAudience {
  /** At most `MAX_RECIPIENTS`; empty: the alert is raised and nobody is told. */
  userIds: string[];
  features: readonly string[];
}

export interface RaiseNexusAlertInput {
  legalEntityId: string;
  region: string;
  range: NexusRange;
  /** The day the threshold was found reached. */
  day: string;
  packVersion: string;
  /**
   * `nexusAudience` of the same tenant, worked out before the call: read inside the change, it
   * would ask for a second connection while the lock of the company is held.
   */
  audience: NexusAudience;
}

export interface NewestNexusAlert {
  /** The alert with the greatest `periodFrom` of the region. */
  alert: NexusAlert;
  /** The greatest `period_to` of all alerts of the region, for `newAlertRange`. */
  lastPeriodTo: string;
}

/** An id the tenant does not hold: unknown, malformed or another tenant's, all alike. */
export class NexusAlertNotFound extends Error {
  readonly code = 'NOT_FOUND';
  constructor() {
    super('nexus alert not found');
    this.name = 'NexusAlertNotFound';
  }
}

/** Thrown inside the change when an earlier alert covers the range: rolls back, no audit row. */
class AlreadyCovered extends Error {
  constructor() {
    super('an alert already covers the range');
  }
}

/** Thrown inside the change when the alert is closed already: rolls back, no audit row. */
class AlreadyAcknowledged extends Error {
  constructor(readonly alert: NexusAlert) {
    super('the alert is acknowledged already');
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const COLUMNS = `id::text as id, legal_entity_id::text as "legalEntityId", region,
  reached_on::text as "reachedOn", period_from::text as "periodFrom",
  period_to::text as "periodTo", pack_version as "packVersion",
  to_char(acknowledged_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "acknowledgedAt",
  acknowledged_by::text as "acknowledgedBy"`;

/**
 * Every change of a company's alerts takes this lock first and no other, so the changes of one
 * company run one after the other, and the statements after it see what the one before committed.
 * The casts give one key for an id, however it is written.
 */
async function lockAlerts(tx: TenantWriteTx, legalEntityId: string): Promise<void> {
  await tx.query(
    `select pg_advisory_xact_lock(hashtextextended(
       'tenant.tax_nexus_alerts:' || ($1::uuid)::text || ':' || ($2::uuid)::text, 0))`,
    [tx.tenantId, legalEntityId],
  );
}

async function alertOf(tx: TenantReadTx, id: string): Promise<NexusAlert> {
  const [alert] = await tx.query<NexusAlert & Record<string, unknown>>(
    `select ${COLUMNS} from tenant.tax_nexus_alerts where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, id],
  );
  if (alert === undefined) throw new NexusAlertNotFound();
  return alert;
}

/** True for the unique refusal of one alert per company, region and period start. */
function isAlertKeyViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const e = error as { code?: unknown; constraint_name?: unknown };
  return e.code === '23505' && e.constraint_name === 'tax_nexus_alerts_key';
}

/**
 * The people an alert of the tenant is told to: the members whose roles hold `customize`, oldest
 * member first, at most `MAX_RECIPIENTS` (`notify` refuses more). Empty when nobody holds it: the
 * person responsible for payment is not told instead, as they may not read the figures.
 */
export async function nexusAudience(tenantId: string): Promise<NexusAudience> {
  const members = (await listTenantMembers(tenantId)).map((m) => m.userId);
  const holders = await grantHolders(tenantId, members, 'customize');
  const runtime = await platformApi().tenant_runtime(tenantId);
  return {
    userIds: members.filter((id) => holders.has(id)).slice(0, MAX_RECIPIENTS),
    features: runtime?.features ?? [],
  };
}

/**
 * Raises the alert that the company reached the threshold of `region` in `range`; `null`, with
 * nothing written, when an earlier alert covers the range (`isUncovered`, decided under the lock).
 * One `commitChange`: the row, audit and event `finance.nexus.reached`, and one notification for
 * each of `audience` who has a channel on. `notified_at` is set when one was created, else null.
 */
export async function raiseNexusAlert(
  ctx: NexusAlertContext,
  input: RaiseNexusAlertInput,
): Promise<{ id: string } | null> {
  const { region, range, day, packVersion, audience } = input;
  // The stored form, so the audit row and the event name the company as the row does.
  const legalEntityId = input.legalEntityId.toLowerCase();
  const id = newId();
  try {
    return await commitChange(ctx.db, {
      actor: ctx.actor,
      action: 'finance.nexus.reached',
      object: { kind: 'nexus_alert', id },
      authorize: async () => {},
      validate: async (tx) => {
        await lockAlerts(tx, legalEntityId);
        const [last] = await tx.query<{ periodTo: string | null }>(
          `select max(period_to)::text as "periodTo" from tenant.tax_nexus_alerts
            where tenant_id = $1::uuid and legal_entity_id = $2::uuid and region = $3`,
          [tx.tenantId, legalEntityId, region],
        );
        if (!isUncovered(range, last?.periodTo ?? null)) throw new AlreadyCovered();
      },
      apply: async (tx) => {
        await tx.query(
          `insert into tenant.tax_nexus_alerts
             (tenant_id, id, legal_entity_id, region, reached_on, period_from, period_to, pack_version)
           values ($1::uuid, $2::uuid, $3::uuid, $4, $5::date, $6::date, $7::date, $8)`,
          [tx.tenantId, id, legalEntityId, region, day, range.from, range.to, packVersion],
        );
        const told = await notify(
          tx,
          {
            kind: FINANCE_NEXUS_REACHED.key,
            userIds: audience.userIds,
            subject: { legalEntityId, region, alertId: id },
            dedupeKey: `${FINANCE_NEXUS_REACHED.key}:${id}`,
          },
          { features: audience.features },
        );
        if (told.created > 0) {
          await tx.query(
            `update tenant.tax_nexus_alerts set notified_at = now()
              where tenant_id = $1::uuid and id = $2::uuid`,
            [tx.tenantId, id],
          );
        }
        return { id };
      },
      audit: () => ({
        legalEntityId,
        region,
        periodFrom: range.from,
        periodTo: range.to,
        packVersion,
      }),
      events: () => [{ topic: 'finance.nexus.reached', payload: { legalEntityId, region } }],
    });
  } catch (error) {
    if (error instanceof AlreadyCovered || isAlertKeyViolation(error)) return null;
    throw error;
  }
}

/** The newest alert of each region of the company, by region code; open and closed ones alike. */
export async function newestNexusAlerts(
  db: TenantDb,
  legalEntityId: string,
): Promise<Map<string, NewestNexusAlert>> {
  const rows = await db.read((tx) =>
    tx.query<NexusAlert & { lastPeriodTo: string } & Record<string, unknown>>(
      `select distinct on (region) ${COLUMNS},
              (max(period_to) over (partition by region))::text as "lastPeriodTo"
         from tenant.tax_nexus_alerts
        where tenant_id = $1::uuid and legal_entity_id = $2::uuid
        order by region, period_from desc`,
      [tx.tenantId, legalEntityId],
    ),
  );
  return new Map(
    rows.map(({ lastPeriodTo, ...alert }) => [alert.region, { alert, lastPeriodTo }] as const),
  );
}

/**
 * Closes the alert and, in the same change and by the same user, every older open alert of its
 * company and region: only the newest is listed, so an older one could not be closed otherwise. A
 * newer one stays open. An alert closed already is answered as it is stored and nothing is
 * written. One `commitChange`: audit `finance.nexus.acknowledged` with the ids closed, the newest
 * first, and one event. Unknown, malformed or another tenant's id: `NexusAlertNotFound`.
 */
export async function acknowledgeNexusAlert(
  ctx: NexusAlertContext,
  input: { alertId: string },
): Promise<NexusAlert> {
  if (typeof input.alertId !== 'string' || !UUID.test(input.alertId)) {
    throw new NexusAlertNotFound();
  }
  const id = input.alertId.toLowerCase();
  try {
    const { alert } = await commitChange(ctx.db, {
      actor: ctx.actor,
      action: 'finance.nexus.acknowledged',
      object: { kind: 'nexus_alert', id },
      authorize: async () => {},
      validate: async (tx) => {
        // The company of an alert never changes, so it is read before the lock that it names.
        await lockAlerts(tx, (await alertOf(tx, id)).legalEntityId);
        const alert = await alertOf(tx, id);
        if (alert.acknowledgedAt !== null) throw new AlreadyAcknowledged(alert);
      },
      apply: async (tx) => {
        const closed = await tx.query<{ id: string }>(
          `with closed as (
             update tenant.tax_nexus_alerts a
                set acknowledged_at = now(), acknowledged_by = $3::uuid
               from tenant.tax_nexus_alerts t
              where t.tenant_id = $1::uuid and t.id = $2::uuid
                and a.tenant_id = t.tenant_id and a.legal_entity_id = t.legal_entity_id
                and a.region = t.region and a.period_from <= t.period_from
                and a.acknowledged_at is null
             returning a.id, a.period_from)
           select id::text as id from closed order by period_from desc`,
          [tx.tenantId, id, ctx.actor.userId],
        );
        return { alert: await alertOf(tx, id), closed: closed.map((row) => row.id) };
      },
      audit: ({ alert, closed }) => ({
        legalEntityId: alert.legalEntityId,
        region: alert.region,
        closed,
      }),
      events: ({ alert }) => [
        {
          topic: 'finance.nexus.acknowledged',
          payload: { legalEntityId: alert.legalEntityId, region: alert.region },
        },
      ],
    });
    return alert;
  } catch (error) {
    if (error instanceof AlreadyAcknowledged) return error.alert;
    throw error;
  }
}
