// How long origins, receipts, day counts and forms are kept (autobuild/SPEC.md Q41.1606, Q41.1628,
// Q41.1642). The job of `jobs.ts` runs this daily for every tenant, also one without advertising,
// because personal data goes away there too. One call is one slice: a look, and only when something
// is due one change of at most 1,000 rows.
import { type Change, commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import { BULK_BATCH_ROWS } from '../limits/bulk.ts';

/** Click ids, landing and referrer: no platform takes a result later than 90 days after the click. */
export const CLICK_DAYS = 120;
/** A lead that found no record: its answers go this long after it was received. */
export const RECEIPT_WAIT_DAYS = 60;
/** The rows themselves. */
export const ORIGIN_MONTHS = 25;
export const RECEIPT_MONTHS = 25;
export const DAY_COUNT_MONTHS = 25;
export const FORM_MONTHS = 25;

/** `now` ($2) less a period, by the calendar of UTC whatever the session's time zone. */
const before = (period: string) =>
  `(($2::timestamptz at time zone 'UTC') - interval '${period}') at time zone 'UTC'`;

interface KeepRule {
  /** Names the rule in the counts of the audit row and the event. */
  name: string;
  table: string;
  /** The primary key without the tenant. */
  key: readonly string[];
  /** Which rows are due; `$2` is `now`. */
  due: string;
  /** What is emptied; without it the row is deleted. */
  set?: string;
}

/** In this order: a row that goes is not emptied first. */
const RULES: readonly KeepRule[] = [
  {
    name: 'originsDeleted',
    table: 'record_origins',
    key: ['id'],
    due: `at <= ${before(`${ORIGIN_MONTHS} months`)}`,
  },
  {
    name: 'originsEmptied',
    table: 'record_origins',
    key: ['id'],
    due: `at <= ${before(`${CLICK_DAYS} days`)}
      and (click_ids <> '{}' or landing is not null or referrer_host is not null)`,
    set: `click_ids = '{}', landing = null, referrer_host = null`,
  },
  {
    // One that names a record never expires: the record is there, and the sweep finishes the receipt.
    name: 'receiptsExpired',
    table: 'ads_lead_receipts',
    key: ['id'],
    due: `state in ('new', 'writing', 'waiting') and record_id is null
      and seen_at <= ${before(`${RECEIPT_WAIT_DAYS} days`)}`,
    set: `state = 'expired', fields_box = null, person_keys = null, click_id = null`,
  },
  {
    // `left_box` is a person's message and stays as long as the record (`clean.ts` empties it). One
    // that is not at its end still holds answers that are in no record.
    name: 'receiptsDeleted',
    table: 'ads_lead_receipts',
    key: ['id'],
    due: `state in ('done', 'test', 'refused', 'expired') and left_box is null
      and seen_at <= ${before(`${RECEIPT_MONTHS} months`)}`,
  },
  {
    name: 'dayCountsDeleted',
    table: 'ads_lead_days',
    key: ['day', 'platform', 'account_key', 'campaign_key', 'ad_group_key', 'ad_key'],
    due: `day <= (($2::timestamptz at time zone 'UTC') - interval '${DAY_COUNT_MONTHS} months')::date`,
  },
  {
    // A form the platform's list never showed counts from when it was written here.
    name: 'formsDeleted',
    table: 'ads_lead_forms',
    key: ['id'],
    due: `coalesce(seen_at, created_at) <= ${before(`${FORM_MONTHS} months`)}`,
  },
];

export interface KeepOptions {
  actor: Change<unknown>['actor'];
  /** The most rows of this slice; default `BULK_BATCH_ROWS`. */
  rows?: number;
  /** Asked between two rules: true ends the slice. At least one rule runs. */
  stop?: () => boolean;
}

/** One slice: how many rows each rule took, and whether something may be left. */
export interface Kept {
  counts: Record<string, number>;
  more: boolean;
}

/** The rules with a row that is due. Reads only. */
async function dueRules(db: TenantDb, now: string): Promise<KeepRule[]> {
  const looks = RULES.map(
    (r) => `exists (select 1 from tenant.${r.table}
                     where tenant_id = $1::uuid and ${r.due}) as "${r.name}"`,
  );
  const [found] = await db.read((tx) =>
    tx.query<Record<string, boolean>>(`select ${looks.join(', ')}`, [tx.tenantId, now]),
  );
  return RULES.filter((r) => found?.[r.name]);
}

/** At most `limit` rows of one rule. A row another transaction holds is left for the next day. */
async function applyRule(
  tx: TenantWriteTx,
  rule: KeepRule,
  now: string,
  limit: number,
): Promise<number> {
  const table = `tenant.${rule.table}`;
  const same = rule.key.map((column) => `t.${column} = due.${column}`).join(' and ');
  const rows = await tx.query(
    `with due as materialized (
       select ${rule.key.join(', ')} from ${table}
        where tenant_id = $1::uuid and ${rule.due}
        limit $3 for update skip locked)
     ${
       rule.set
         ? `update ${table} t set ${rule.set}, updated_at = now() from due`
         : `delete from ${table} t using due`
     }
      where t.tenant_id = $1::uuid and ${same}
      returning 1`,
    [tx.tenantId, now, limit],
  );
  return rows.length;
}

/**
 * One slice of the tidying at `now` (ISO text in UTC). When nothing is due it writes nothing: no
 * row, no audit row, no event.
 */
export async function keepSlice(db: TenantDb, now: string, options: KeepOptions): Promise<Kept> {
  // Step TADIS09c adds its own look here, before the periods.

  const rules = await dueRules(db, now);
  if (rules.length === 0) return { counts: {}, more: false };
  const limit = options.rows ?? BULK_BATCH_ROWS;
  return commitChange<Kept>(db, {
    actor: options.actor,
    action: 'origins.keep',
    object: { kind: 'record_origins', id: db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const counts: Record<string, number> = {};
      let left = limit;
      for (const [i, rule] of rules.entries()) {
        if (left === 0 || (i > 0 && options.stop?.())) return { counts, more: true };
        counts[rule.name] = await applyRule(tx, rule, now, left);
        left -= counts[rule.name] ?? 0;
      }
      return { counts, more: left === 0 };
    },
    audit: ({ counts }) => counts,
    events: ({ counts }) => [{ topic: 'origins.kept', payload: counts }],
  });
}
