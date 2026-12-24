// The stored figures as the report and later tracks read them (Q41.1186, Q41.1189). Days are those of
// each account's zone. Nothing here asks a platform.
import type { TenantDb, TenantReadTx } from '@erp/db';
import { type AdsAccountRow, accountsIn, isAccountId } from '../accounts/rows.ts';
import { addDays, adsNow, localDayOf } from '../core/clock.ts';
import { KEEP_MONTHS } from '../core/keep.ts';
import { checkedMinor } from '../limits/money.ts';
import type { FigureLevel } from '../sync/figures-store.ts';
import type { AdsPlatform } from '../wire.ts';
import { type Counts, countsOf, NOTHING, plus } from './math.ts';

/** The most days of one question, the first and the last included. */
export const REPORT_DAYS_MAX = 400;

export interface Span {
  from: string;
  to: string;
}

/** A `RangeError` unless both are real days, in this order and at most 400. */
export function checkSpan({ from, to }: Span): void {
  try {
    addDays(from, 0);
    addDays(to, 0);
  } catch (cause) {
    throw new RangeError('not a day', { cause });
  }
  if (to < from) throw new RangeError('the days end before they begin');
  if (to > addDays(from, REPORT_DAYS_MAX - 1)) {
    throw new RangeError(`more than ${REPORT_DAYS_MAX} days`);
  }
}

/** The span begins before the days whose figures are kept: a sum over it would be too low. */
export class DaysNotKeptError extends RangeError {
  readonly code = 'DAYS_NOT_KEPT';

  constructor(readonly firstKept: string) {
    super(`figures are kept from ${firstKept} on`);
    this.name = 'DaysNotKeptError';
  }
}

/** `DaysNotKeptError` for a day that `clearOld` may have cleared; only the total of those is known. */
export async function checkKept(db: TenantDb, from: string, now: string): Promise<void> {
  const [row] = await db.read((tx) =>
    // The same day as the cleaning works out.
    tx.query<{ day: string }>(
      'select ($1::date - make_interval(months => $2::integer))::date::text as day',
      [localDayOf(now, 'UTC'), KEEP_MONTHS],
    ),
  );
  const firstKept = (row as { day: string }).day;
  if (from < firstKept) throw new DaysNotKeptError(firstKept);
}

/** One stored figure. */
export interface AdsFigure {
  accountId: string;
  platform: AdsPlatform;
  /** Of the account; amounts are its whole minor units. */
  currency: string;
  day: string;
  level: FigureLevel;
  /** The platform's id of the object; at level `account` the account's own. */
  externalId: string;
  spendMinor: number;
  impressions: number;
  clicks: number;
  /** The platform's own count, which may be a fraction. */
  leads: number;
  valueMinor: number | null;
  /** The start of the reading it came with, in UTC. */
  readAt: string;
}

/**
 * The figures of one level, by account, day and object; `accountIds` left out: of every account, closed
 * ones too. An id that is not this tenant's has no figure. `DaysNotKeptError` for days before those kept.
 */
export async function figuresOf(
  db: TenantDb,
  input: Span & { accountIds?: readonly string[]; level: FigureLevel; now?: string },
): Promise<AdsFigure[]> {
  checkSpan(input);
  await checkKept(db, input.from, input.now ?? adsNow());
  const { rows, accounts } = await db.read(async (tx) => ({
    rows: await tx.query<
      Pick<AdsFigure, 'accountId' | 'day' | 'externalId'> & {
        spend: string;
        impressions: string;
        clicks: string;
        leads: string;
        value: string | null;
        at: Date;
      }
    >(
      `select account_id as "accountId", day::text as day, external_id as "externalId",
              spend_minor::text as spend, impressions::text as impressions, clicks::text as clicks,
              platform_leads::text as leads, platform_value_minor::text as value, read_at as at
         from tenant.ads_figures
        where tenant_id = $1::uuid and day between $2::date and $3::date and level = $4
          and ($5::uuid[] is null or account_id = any($5::uuid[]))
        order by account_id, day, external_id`,
      [
        tx.tenantId,
        input.from,
        input.to,
        input.level,
        input.accountIds?.filter((id) => isAccountId(id)) ?? null,
      ],
    ),
    // After the figures: an account is never deleted, so the one of every figure is among them.
    accounts: await accountsById(tx),
  }));
  return rows.flatMap(({ spend, impressions, clicks, leads, value, at, ...row }) => {
    const account = accounts.get(row.accountId);
    if (account === undefined) return [];
    return {
      ...row,
      platform: account.platform,
      currency: account.currency,
      level: input.level,
      spendMinor: checkedMinor(Number(spend), 'a stored figure'),
      impressions: checkedMinor(Number(impressions), 'a stored figure'),
      clicks: checkedMinor(Number(clicks), 'a stored figure'),
      leads: Number(leads),
      valueMinor: value === null ? null : checkedMinor(Number(value), 'a stored figure'),
      readAt: at.toISOString(),
    };
  });
}

/** The tenant's accounts by id: read once beside the figures or objects, never joined to them. */
export const accountsById = async (tx: TenantReadTx): Promise<ReadonlyMap<string, AdsAccountRow>> =>
  new Map((await accountsIn(tx)).map((account) => [account.id, account]));

/** What is stored of an account's day. */
export interface AccountDay {
  account: AdsAccountRow;
  day: string;
  campaigns: Counts;
  /** The account's own figure; nothing where the platform gives none. */
  own: Counts;
  /** Every ad with a figure, by the platform's id; empty unless asked for. */
  ads: Map<string, Counts>;
  /** How many figures of campaigns and ads were added. */
  rows: number;
}

/** The tenant's accounts, closed ones too, and what each did on each day of the span that has a figure. */
export function readDays(
  db: TenantDb,
  { from, to, ads }: Span & { ads: boolean },
): Promise<{ accounts: AdsAccountRow[]; days: AccountDay[]; adIds: Map<string, string> }> {
  return db.read(async (tx) => {
    // Before the figures: `figures_through` never says more than they hold.
    const accounts = await accountsIn(tx);
    const byId = new Map(accounts.map((a) => [a.id, a]));
    // One statement for all levels, so that no reading ends between two of them.
    const rows = await tx.query<
      { accountId: string; day: string; level: string; ad: string | null; rows: number } & Record<
        keyof Counts,
        string
      >
    >(
      `select account_id as "accountId", day::text as day, level, ad, count(*)::integer as rows,
              sum(spend_minor)::text as spend, sum(impressions)::text as impressions,
              sum(clicks)::text as clicks, trunc(sum(platform_leads) * 10000)::text as leads
         from (select *, case when level = 'ad' then external_id end as ad
                 from tenant.ads_figures
                where tenant_id = $1::uuid and day between $2::date and $3::date
                  and level = any($4::text[])) f
        group by account_id, day, level, ad
        order by day, account_id, level, ad`,
      [tx.tenantId, from, to, ['account', 'campaign', ...(ads ? ['ad'] : [])]],
    );
    const days = new Map<string, AccountDay>();
    for (const row of rows) {
      const account = byId.get(row.accountId);
      // Figures are only ever stored below an account of the tenant.
      if (account === undefined) continue;
      const key = accountDayKey(account.id, row.day);
      const day = days.get(key) ?? {
        account,
        day: row.day,
        campaigns: NOTHING,
        own: NOTHING,
        ads: new Map(),
        rows: 0,
      };
      days.set(key, day);
      const counts = countsOf(row);
      if (row.level === 'account') day.own = counts;
      else {
        day.rows += row.rows;
        if (row.ad === null) day.campaigns = plus(day.campaigns, counts);
        else day.ads.set(row.ad, counts);
      }
    }
    return { accounts, days: [...days.values()], adIds: ads ? await knownAds(tx) : new Map() };
  });
}

export const accountDayKey = (accountId: string, day: string): string => `${accountId} ${day}`;
/** The key of `adIds`; an id of a platform says nothing without its account. */
export const adKey = (accountId: string, externalId: string): string =>
  `${accountId} ${externalId}`;

/** Our id of every ad of the tenant, by `adKey`; one that is gone at the platform keeps its row. */
async function knownAds(tx: TenantReadTx): Promise<Map<string, string>> {
  const rows = await tx.query<{ id: string; accountId: string; externalId: string }>(
    `select id, account_id as "accountId", external_id as "externalId"
       from tenant.ads_objects where tenant_id = $1::uuid and kind = 'ad'`,
    [tx.tenantId],
  );
  return new Map(rows.map((r) => [adKey(r.accountId, r.externalId), r.id]));
}

const LABEL_MAX = 200;

/** A text of ours for display: one line, at most 200 characters, null when nothing is left. */
function labelText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const line = value.replace(/[\s\p{Cc}\p{Cs}]+/gu, ' ').trim();
  // The schema counts UTF-16 units; half of a pair is cut off, too.
  return line.slice(0, LABEL_MAX).replace(/\p{Cs}$/u, '') || null;
}

/** Per ad its first headline, else its name, else its id at the platform; never another member of `data`. */
export async function adLabels(
  db: TenantDb,
  ids: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db.read((tx) =>
    tx.query<{ id: string; headline: unknown; name: unknown; externalId: string }>(
      `select id, data->'headlines'->0 as headline, data->'name' as name,
              external_id as "externalId"
         from tenant.ads_objects where tenant_id = $1::uuid and id = any($2::uuid[])`,
      [tx.tenantId, ids],
    ),
  );
  return new Map(
    rows.map((r) => [
      r.id,
      labelText(r.headline) ?? labelText(r.name) ?? labelText(r.externalId) ?? r.id,
    ]),
  );
}
