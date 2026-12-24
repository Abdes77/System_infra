// Pages of figures become rows, and a reading counts only when it reached its end (Q41.1171). Each
// row carries the start of the reading it came with in `read_at`, so an older reading that ends
// later never writes over a newer one. `figures_read_at` of an account says: no figure since the
// first day that was not settled is older than this. That is why it is the instant before the first
// page was asked for, and why only `completeRead` moves it.
//
// It knows no platform's settle hours and sends nothing: the caller asks for the pages, says from
// which day on the days are open (`mustStartBy`), and holds no transaction open meanwhile.
//
// Nothing is looked up per row: a `not in (select ...)` is read once and hashed, whatever the
// statistics say (`core/keep.ts` tells why). None of its columns can be null.
//
// Locks, in this order: the account, its row of `ads_reads`, its figures. A caller that needs the
// tenant's lock (`lockSettings`) takes it before.
import {
  type Actor,
  commitChange,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
} from '@erp/db';
import { addDays, localDayOf, notAfter } from '../core/clock.ts';
import { KEEP_MONTHS } from '../core/keep.ts';
import { checkedMinor } from '../limits/money.ts';
import type { WireFigure } from '../wire.ts';

/** How long a worker owns a reading after each page, before another one may go on with it. */
const LEASE_SECONDS = 300;
/** No reading reaches further back: older days may be cleared and counted in the archive already. */
const OLDEST_MONTHS = KEEP_MONTHS - 1;
/** `platform_leads` has ten digits before its point. */
const MOST_LEADS = 9_999_999_999;
/** 1 to 200 characters that can be stored: no control characters and no broken ones. */
const ID = /^[^\p{C}]{1,200}$/u;
const CODE = /^[a-z][a-z0-9_]{0,39}$/;

export type FigureLevel = WireFigure['level'];
export type FiguresKind = 'watch' | 'daily' | 'corrections';

/** A reading under way, as one worker owns it. Each step answers the next one; none is changed. */
export interface FiguresRead {
  readonly accountId: string;
  readonly kind: FiguresKind;
  /** The instant before the first page was asked for, also after a stop. */
  readonly startedAt: string;
  /** The first and the last day, in the account's zone. */
  readonly from: string;
  readonly to: string;
  readonly levels: readonly FigureLevel[];
  /** The level to ask for; null: every level reached its end, only `completeRead` is left. */
  readonly level: FigureLevel | null;
  /** Where to go on in that level (the caller's own text), null for its start. */
  readonly page: string | null;
  /** Pages of that level stored so far: with `page` what `readPages` wants back. */
  readonly pages: number;
  /** The end of the lease as the row holds it: another value there means another owner. */
  readonly lease: string;
}
type Cursor = Omit<FiguresRead, 'accountId' | 'kind' | 'lease'>;

export type StoredPage =
  | { state: 'stored'; read: FiguresRead }
  /** The reading is over and nothing of the page was kept. `code` is in `last_error`. */
  | { state: 'failed'; code: string };

export type CompletedRead =
  | {
      state: 'complete';
      /** Whether `figures_read_at` and `figures_through` moved. */
      moved: boolean;
      /** Campaigns with a figure of this reading that the mirror does not have: make structure due. */
      unknownCampaigns: string[];
    }
  | { state: 'failed'; code: string };

class NotOurs extends Error {}

/**
 * Begins a reading of `levels` from `from` to `to`, or goes on where a stopped one of this kind was:
 * then with that one's days, levels and start, whatever is asked for here. One that began so long ago
 * that its days may be cleared is not gone on with. `now` is the time before the first page is asked
 * for. No reading starts after its lease was taken, by the database's clock: a worker whose clock is
 * ahead would mark its figures as newer than they are, and right ones would not be written over them.
 * Null: another worker has it.
 */
export async function beginRead(
  db: TenantDb,
  actor: Actor,
  input: {
    accountId: string;
    kind: FiguresKind;
    from: string;
    to: string;
    levels: readonly FigureLevel[];
    now: string;
  },
): Promise<FiguresRead | null> {
  const { accountId, kind, from, to, levels, now } = input;
  // `addDays` refuses what is no real day.
  if (addDays(from, 0) > addDays(to, 0)) throw new RangeError('a reading ends before it begins');
  if (levels.length === 0 || new Set(levels).size !== levels.length) {
    throw new RangeError('a reading has each of its levels once, and at least one');
  }
  try {
    return await commitChange<FiguresRead>(db, {
      actor,
      action: 'advertising.figures.read',
      object: { kind: 'ads_account', id: accountId },
      // A worker has nobody to ask.
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const [account] = await tx.query<{ zone: string; oldest: string; leased: Date }>(
          `select time_zone as zone,
                  ($3::date - make_interval(months => $4::integer))::date::text as oldest,
                  now() as leased -- lease
             from tenant.ads_accounts
            where tenant_id = $1::uuid and id = $2::uuid and external_id is not null
              for update`,
          [tx.tenantId, accountId, localDayOf(now, 'UTC'), OLDEST_MONTHS],
        );
        if (account === undefined) throw new Error('beginRead: no such account at a platform');
        const { zone, oldest } = account;
        const startedAt = notAfter(now, account.leased);
        if (from < oldest) throw new RangeError('a reading begins before the days that are kept');
        if (to > localDayOf(startedAt, zone)) {
          throw new RangeError('a reading ends after today');
        }
        await tx.query(
          `insert into tenant.ads_reads (tenant_id, account_id, kind) values ($1::uuid, $2::uuid, $3)
           on conflict (tenant_id, account_id, kind) do nothing`,
          [tx.tenantId, accountId, kind],
        );
        const [row] = await tx.query<{ cursor: Cursor | null; free: boolean }>(
          `select cursor,
                  lease_until is null or lease_until <= now() as free -- lease
             from tenant.ads_reads
            where tenant_id = $1::uuid and account_id = $2::uuid and kind = $3
              for update`,
          [tx.tenantId, accountId, kind],
        );
        if (row === undefined || !row.free) throw new NotOurs();
        const stopped = row.cursor !== null && row.cursor.from >= oldest ? row.cursor : null;
        const cursor: Cursor = stopped ?? {
          startedAt,
          from,
          to,
          levels: [...levels],
          level: levels[0] as FigureLevel,
          page: null,
          pages: 0,
        };
        const [taken] = await tx.query<{ lease: string }>(
          `update tenant.ads_reads
              set cursor = $4::jsonb, updated_at = now(),
                  lease_until = now() + make_interval(secs => $5) -- lease
            where tenant_id = $1::uuid and account_id = $2::uuid and kind = $3
            returning lease_until::text as lease`,
          [tx.tenantId, accountId, kind, JSON.stringify(cursor), LEASE_SECONDS],
        );
        return { ...cursor, accountId, kind, lease: (taken as { lease: string }).lease };
      },
      audit: (read) => ({ kind, from: read.from, to: read.to, startedAt: read.startedAt }),
      events: () => [{ topic: 'advertising.figures.changed', payload: { accountId, kind } }],
    });
  } catch (error) {
    if (error instanceof NotOurs) return null;
    throw error;
  }
}

/** What identifies the reading's row while this worker owns it: the first four parameters. */
const OURS = `tenant_id = $1::uuid and account_id = $2::uuid and kind = $3
  and lease_until = $4::timestamptz`;
const ours = (tx: TenantWriteTx, read: FiguresRead) => [
  tx.tenantId,
  read.accountId,
  read.kind,
  read.lease,
];

/** The first lock of every step: the cleaning and other readings of the account wait. */
async function lockAccount(tx: TenantWriteTx, accountId: string): Promise<void> {
  await tx.query(
    'select 1 from tenant.ads_accounts where tenant_id = $1::uuid and id = $2::uuid for update',
    [tx.tenantId, accountId],
  );
}

/** Why a figure cannot be stored, as a code, or null. */
function wrongWith(read: FiguresRead, figure: WireFigure): string | null {
  if (figure.level !== read.level) return 'figure_level';
  if (!isDayFrom(figure.day, read.from, read.to)) return 'figure_day';
  if (typeof figure.id !== 'string' || !ID.test(figure.id)) return 'figure_id';
  const { spendMinor, impressions, clicks, valueMinor, leads } = figure;
  const whole = [spendMinor, impressions, clicks, valueMinor];
  if (whole.some((n) => !Number.isSafeInteger(n) || n < 0)) return 'figure_amount';
  // A platform may count a part of a lead; `NaN` fails both comparisons.
  if (typeof leads !== 'number' || !(leads >= 0 && leads <= MOST_LEADS)) return 'figure_amount';
  return null;
}

/** Whether `day` is a real day, in its one form, from `from` to `to`. */
function isDayFrom(day: string, from: string, to: string): boolean {
  try {
    return addDays(day, 0) === day && day >= from && day <= to;
  } catch {
    return false;
  }
}

const SAME = ['spendMinor', 'impressions', 'clicks', 'leads', 'valueMinor'] as const;

/** The figures of a page, each once; a code when one is wrong or two say different things. */
function checkedPage(read: FiguresRead, figures: readonly WireFigure[]): WireFigure[] | string {
  const found = new Map<string, WireFigure>();
  for (const figure of figures) {
    const wrong = wrongWith(read, figure);
    if (wrong !== null) return wrong;
    const key = `${figure.day} ${figure.id}`;
    const twin = found.get(key);
    if (twin !== undefined && SAME.some((name) => twin[name] !== figure[name])) {
      return 'figure_twice';
    }
    found.set(key, figure);
  }
  return [...found.values()];
}

/**
 * Stores one page of `read.level` and moves the cursor in the same transaction. `next` is where the
 * level goes on, null when this was its last page. A figure that cannot be true fails the reading.
 * Null: the reading is no longer this worker's, and nothing was written.
 */
export async function storePage(
  tx: TenantWriteTx,
  read: FiguresRead,
  figures: readonly WireFigure[],
  next: string | null,
): Promise<StoredPage | null> {
  if (read.level === null) throw new Error('storePage: the reading has no level left');
  const checked = checkedPage(read, figures);
  if (typeof checked === 'string') return failRead(tx, read, checked);

  await lockAccount(tx, read.accountId);
  const { startedAt, from, to, levels } = read;
  const place: Pick<Cursor, 'level' | 'page' | 'pages'> =
    next === null
      ? { level: levels[levels.indexOf(read.level) + 1] ?? null, page: null, pages: 0 }
      : { level: read.level, page: next, pages: read.pages + 1 };
  const cursor: Cursor = { startedAt, from, to, levels, ...place };
  const [row] = await tx.query<{ lease: string }>(
    `update tenant.ads_reads
        set cursor = $5::jsonb, updated_at = now(),
            lease_until = now() + make_interval(secs => $6) -- lease
      where ${OURS}
      returning lease_until::text as lease`,
    [...ours(tx, read), JSON.stringify(cursor), LEASE_SECONDS],
  );
  if (row === undefined) return null;
  await tx.query(
    `insert into tenant.ads_figures as f
       (tenant_id, account_id, level, read_at, day, external_id, spend_minor, impressions, clicks,
        platform_leads, platform_value_minor)
     select $1::uuid, $2::uuid, $3, $4::timestamptz, p.day, p.id, p."spendMinor", p.impressions,
            p.clicks, p.leads, p."valueMinor"
       from jsonb_to_recordset($5::jsonb) as p(day date, id text, "spendMinor" bigint,
              impressions bigint, clicks bigint, leads numeric, "valueMinor" bigint)
     on conflict (tenant_id, account_id, day, level, external_id) do update
        set spend_minor = excluded.spend_minor, impressions = excluded.impressions,
            clicks = excluded.clicks, platform_leads = excluded.platform_leads,
            platform_value_minor = excluded.platform_value_minor, read_at = excluded.read_at,
            updated_at = now()
      where f.read_at <= excluded.read_at`,
    [tx.tenantId, read.accountId, read.level, startedAt, JSON.stringify(checked)],
  );
  return { state: 'stored', read: { ...read, ...place, lease: row.lease } };
}

/**
 * Ends a reading that cannot go on: the next one begins anew. `code` is a code of ours, never the
 * platform's words. What earlier pages stored stays, marked with this reading's start. Null: the
 * reading is no longer this worker's.
 */
export async function failRead(
  tx: TenantWriteTx,
  read: FiguresRead,
  code: string,
): Promise<{ state: 'failed'; code: string } | null> {
  if (!CODE.test(code)) throw new TypeError('failRead: the error is no code');
  const rows = await tx.query(
    `update tenant.ads_reads
        set cursor = null, lease_until = null, report_id = null, failures = failures + 1,
            last_error = $5, updated_at = now()
      where ${OURS} returning 1`,
    [...ours(tx, read), code],
  );
  return rows.length === 0 ? null : { state: 'failed', code };
}

/** Lets go of a reading that a later run goes on with; false: it was no longer this worker's. */
export async function stopRead(tx: TenantWriteTx, read: FiguresRead): Promise<boolean> {
  const rows = await tx.query(
    `update tenant.ads_reads set lease_until = null, updated_at = now()
      where ${OURS} returning 1`,
    ours(tx, read),
  );
  return rows.length === 1;
}

/** The levels without which an account's spending is not known, beside those the caller names. */
const ALWAYS_NEEDED: Readonly<Record<string, readonly FigureLevel[]>> = {
  // Campaigns that are in no list spend as well.
  tiktok: ['account'],
};

/**
 * Ends a reading whose levels all reached their end. What it did not find any more in its days is 0
 * at the platform, and at level `account` so is a day the platform gave no row for. Then
 * `figures_read_at` and `figures_through` move, never back, and only when the reading vouches for
 * every open day: it began at `mustStartBy` or before, it reached the day on which it began, and it
 * has every level of `levelsNeeded`.
 *
 * `mustStartBy` is the first day that was not settled at `judgedFrom`, the `figures_read_at` the
 * caller worked it out from (null: the account's first day). When the row holds another value by
 * now, nothing moves: the next reading does it.
 *
 * It fails with `account_missing` when a day has spending of a campaign and none of the account.
 * Null: the reading is no longer this worker's.
 */
export async function completeRead(
  tx: TenantWriteTx,
  read: FiguresRead,
  input: {
    judgedFrom: string | null;
    mustStartBy: string;
    levelsNeeded: readonly FigureLevel[];
  },
): Promise<CompletedRead | null> {
  if (read.level !== null) throw new Error('completeRead: the reading is not at its end');
  const { accountId, startedAt, from, to, levels } = read;
  const [account] = await tx.query<{ platform: string; zone: string; as_judged: boolean }>(
    `select platform, time_zone as zone,
            figures_read_at is not distinct from $3::timestamptz as as_judged
       from tenant.ads_accounts where tenant_id = $1::uuid and id = $2::uuid for update`,
    [tx.tenantId, accountId, input.judgedFrom],
  );
  if (account === undefined) return null;

  const span = [tx.tenantId, accountId, from, to, startedAt];
  const inSpan = `f.tenant_id = $1::uuid and f.account_id = $2::uuid
                  and f.day between $3::date and $4::date`;
  if (levels.includes('account')) {
    const missing = await tx.query(
      `select 1 from tenant.ads_figures f
        where ${inSpan} and f.level = 'campaign' and f.spend_minor > 0
          and (f.read_at >= $5::timestamptz or not $6::boolean)
          and f.day not in (
            select a.day from tenant.ads_figures a
             where a.tenant_id = $1::uuid and a.account_id = $2::uuid
               and a.day between $3::date and $4::date
               and a.level = 'account' and a.read_at >= $5::timestamptz)
        limit 1`,
      // Without the level `campaign` this reading says nothing against what is stored of it.
      [...span, levels.includes('campaign')],
    );
    if (missing.length > 0) return failRead(tx, read, 'account_missing');
  }

  const ended = await tx.query(
    `update tenant.ads_reads
        set cursor = null, lease_until = null, report_id = null, failures = 0, last_error = null,
            complete_at = greatest(complete_at, $5::timestamptz), updated_at = now()
      where ${OURS} returning 1`,
    [...ours(tx, read), startedAt],
  );
  if (ended.length === 0) return null;

  // Before the rows that are gone get this reading's start.
  const unknown = await tx.query<{ id: string }>(
    `select distinct f.external_id as id from tenant.ads_figures f
      where ${inSpan} and f.level = 'campaign' and f.read_at >= $5::timestamptz
        and f.external_id not in (
          select o.external_id from tenant.ads_objects o
           where o.tenant_id = $1::uuid and o.account_id = $2::uuid and o.kind = 'campaign')
      order by 1`,
    span,
  );
  await tx.query(
    `update tenant.ads_figures f
        set spend_minor = 0, impressions = 0, clicks = 0, platform_leads = 0,
            platform_value_minor = 0, read_at = $5::timestamptz, updated_at = now()
      where ${inSpan} and f.level = any($6::text[]) and f.read_at < $5::timestamptz`,
    [...span, levels],
  );
  if (levels.includes('account')) {
    await tx.query(
      `insert into tenant.ads_figures
         (tenant_id, account_id, day, level, external_id, spend_minor, impressions, clicks,
          platform_leads, platform_value_minor, read_at)
       select a.tenant_id, a.id, $3::date + n, 'account', a.external_id, 0, 0, 0, 0, 0,
              $5::timestamptz
         from tenant.ads_accounts a, generate_series(0, $4::date - $3::date) n
        where a.tenant_id = $1::uuid and a.id = $2::uuid
          and $3::date + n not in (
            select f.day from tenant.ads_figures f where ${inSpan} and f.level = 'account')`,
      span,
    );
  }

  const today = localDayOf(startedAt, account.zone);
  const needed = [...input.levelsNeeded, ...(ALWAYS_NEEDED[account.platform] ?? [])];
  const vouches =
    account.as_judged &&
    from <= input.mustStartBy &&
    to === today &&
    needed.length > 0 &&
    needed.every((level) => levels.includes(level));
  const moved = vouches
    ? await tx.query(
        `update tenant.ads_accounts
            set figures_read_at = $3::timestamptz,
                figures_through = greatest(figures_through, $4::date), updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid
            and (figures_read_at is null or figures_read_at < $3::timestamptz)
          returning 1`,
        [tx.tenantId, accountId, startedAt, addDays(today, -1)],
      )
    : [];
  return {
    state: 'complete',
    moved: moved.length === 1,
    unknownCampaigns: unknown.map(({ id }) => id),
  };
}

/**
 * Everything an account ever spent, in its currency: the archive and the figures of level `account`,
 * never a sum of campaigns. 0 when no campaign ever ran. Null when it is not known: a day since the
 * first one has no row of that level (today counts only when it is that first day; days old enough to
 * be cleared are in the archive), a campaign spent on any day without such a row, today and a day
 * that waits to be cleared too, a connected account was never read, or there is no such account.
 */
export async function accountSpent(
  on: TenantDb | TenantReadTx | TenantWriteTx,
  accountId: string,
  now: string,
): Promise<number | null> {
  if ('read' in on) return on.read((tx) => accountSpent(tx, accountId, now));
  const [account] = await on.query<{ zone: string; first: Date | null; closed: Date | null }>(
    `select time_zone as zone, first_active_at as first, closed_at as closed
       from tenant.ads_accounts
      where tenant_id = $1::uuid and id = $2::uuid
        and (origin = 'managed' or figures_read_at is not null)`,
    [on.tenantId, accountId],
  );
  if (account === undefined) return null;
  const dayOf = (at: Date | null) => at && localDayOf(at.toISOString(), account.zone);
  const yesterday = addDays(localDayOf(now, account.zone), -1);
  const closedOn = dayOf(account.closed);
  // One statement: the cleaning moves spending from the rows to the archive.
  const [row] = await on.query<{ spent: string; known: boolean }>(
    `with figures as materialized (
       select day, level, spend_minor, spend_minor > 0 or impressions > 0 or clicks > 0 as ran
         from tenant.ads_figures
        where tenant_id = $1::uuid and account_id = $2::uuid and level in ('account', 'campaign')
     ), days as (
       select spent_archived_minor as archived, k.first_kept,
              least($3::date, (select min(day) from figures where ran),
                    case when spent_archived_minor > 0 then k.first_kept end) as first
         from tenant.ads_accounts,
              (select ($6::date - make_interval(months => $7::integer))::date as first_kept) k
        where tenant_id = $1::uuid and id = $2::uuid
     ), open as (
       select archived, first, greatest(first, first_kept) as start,
              case when first > $4::date then first else $5::date end as last
         from days
     )
     select (archived + coalesce((select sum(spend_minor) from figures where level = 'account'), 0))
              ::text as spent,
            first is null or (select count(distinct day) from figures
              where level = 'account' and day between start and last) >= last - start + 1
              and not exists (select 1 from figures where level = 'campaign' and spend_minor > 0
                and day not in (select day from figures where level = 'account')) as known
       from open`,
    [
      on.tenantId,
      accountId,
      dayOf(account.first),
      yesterday,
      closedOn !== null && closedOn < yesterday ? closedOn : yesterday,
      localDayOf(now, 'UTC'),
      KEEP_MONTHS,
    ],
  );
  return row?.known ? checkedMinor(Number(row.spent), 'what the account spent') : null;
}
