// The switches over all of advertising (docs/design/part-41.md 4.7 and 4.9, Q41.1117 and Q41.1141,
// TADSS19b; tables of platform migrations 4115, 4117 and 4119): stop, start or seal a platform or
// everything, close a breaker, set the ceiling on the exposure. `platformSwitch` is the whole of a
// command, in the caller's transaction; `pnpm ads:switch` (tools/ads/platform-switch.mjs) and the
// staff procedures call it. Nothing here reads the clock of this process or a tenant's own tables,
// and no answer names a tenant.
//
// A live route is one that is held and not kept after its account was closed
// (`released_at is null and not kept_closed`).
//
// Order of locks: the tenants (`for key share`), then the rows of `ads_due`, both in the order of the
// tenant ids, then the one row of `ads_platforms`, which every claim needs, as late and as short as
// can be. A seal that must find no account running first closes `ads_routes` to writers
// (`accountsRun`) and touches no `ads_due`.
import {
  ADS_PLATFORM_KEYS,
  type AdsBreakerReason,
  type AdsPlatformKey,
  type SqlRunner,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { staffAudit } from '../audit.ts';
import { editorRights } from '../auth/managers.ts';

/** A platform, or `all`: the one row that counts for every platform. */
export type PlatformSwitchTarget = AdsPlatformKey | 'all';

/** What a command does, and what it needs besides who, why and when. */
export type PlatformSwitchCommand =
  | { command: 'stop' | 'start' | 'unseal' | 'close-breaker'; platform: PlatformSwitchTarget }
  /** `whileRunning`: the second confirmation, needed while an account has a live route there. */
  | { command: 'seal'; platform: PlatformSwitchTarget; whileRunning?: boolean }
  /** The ceiling for all tenants together; null: no managed spending. */
  | { command: 'exposure'; maxUsdCents: number | null };

export type PlatformSwitchInput = PlatformSwitchCommand & {
  /** An active staff user. */
  staffId: string;
  /** Why, 1 to 500 characters on one line; it goes into the audit row. */
  reason: string;
  /** The present instant, ISO; the database refuses one more than 5 minutes off (`ADS_CLOCK`). */
  now: string;
  /** The request this belongs to, for the audit row. */
  requestId: string;
};

/** A row of `platform.ads_platforms`; times are ISO texts in UTC. */
export interface PlatformSwitchState {
  platform: PlatformSwitchTarget;
  stoppedAt: string | null;
  stoppedBy: string | null;
  /** Why it was stopped; the reason of any other command stands in its audit row only. */
  reason: string | null;
  sealedAt: string | null;
  /** `infinity` for a breaker that stays open until staff close it. */
  breakerUntil: string | null;
  breakerReason: AdsBreakerReason | null;
  /** Only on the row `all`. */
  exposureMaxUsdCents: number | null;
  updatedAt: string;
}

export type PlatformSwitchRefusal =
  /** No staff user with this id, or a disabled one. */
  | 'staff_unknown'
  | 'invalid_reason'
  | 'unknown_platform'
  | 'invalid_amount'
  /** A seal without `whileRunning` while an account has a live route on the platform. */
  | 'accounts_running';

export interface PlatformSwitchDone {
  /** False when everything stood already as the command wants it; no stored value changed then. */
  changed: boolean;
  before: PlatformSwitchState;
  after: PlatformSwitchState;
  /** The tenants made due for `watch` at once (`stop` and `start`, also a repeated one). */
  woken: number;
}

export const PLATFORM_SWITCH_TARGETS: readonly PlatformSwitchTarget[] = [
  'all',
  ...ADS_PLATFORM_KEYS,
];

const LIVE = 'r.released_at is null and not r.kept_closed';
const utc = (column: string): string =>
  `case when isfinite(p.${column})
        then to_char(p.${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
        else p.${column}::text end`;
const STATE = `p.platform, ${utc('stopped_at')} as stopped_at, p.stopped_by::text as stopped_by,
  p.reason, ${utc('sealed_at')} as sealed_at, ${utc('breaker_until')} as breaker_until,
  p.breaker_reason, p.exposure_max_usd_cents::text as exposure_max, ${utc('updated_at')} as updated_at`;

type StateRow = {
  platform: PlatformSwitchTarget;
  stopped_at: string | null;
  stopped_by: string | null;
  reason: string | null;
  sealed_at: string | null;
  breaker_until: string | null;
  breaker_reason: AdsBreakerReason | null;
  exposure_max: string | null;
  updated_at: string;
};

const stateOf = (r: StateRow): PlatformSwitchState => ({
  platform: r.platform,
  stoppedAt: r.stopped_at,
  stoppedBy: r.stopped_by,
  reason: r.reason,
  sealedAt: r.sealed_at,
  breakerUntil: r.breaker_until,
  breakerReason: r.breaker_reason,
  exposureMaxUsdCents: r.exposure_max === null ? null : Number(r.exposure_max),
  updatedAt: r.updated_at,
});

/**
 * Makes every active tenant with a live route on the platform due for `watch` now, by the rule of
 * `platform_api.ads_due_put` (the earlier time, `woken`), and answers how many. The claim hands out
 * the earliest first, so each gets the time now less its rank in milliseconds, counted from the
 * smallest up by the greater of its exposure and its hint; one without a row counts as smallest.
 *
 * `now` may be up to 5 minutes ahead, and the tenants would sleep on for as long: the database's own
 * time counts when it is earlier.
 *
 * `for key share` waits for nothing but the deletion of a tenant and keeps a later one waiting: a
 * tenant closed and deleted while this runs is left out, and does not fail the stop of all others.
 */
async function wake(tx: SqlRunner, platform: PlatformSwitchTarget, now: string): Promise<number> {
  const rows = await tx.query<{ n: number }>(
    `with live as (
       select t.id as tenant_id
         from platform.tenants t
        where t.status = 'active' and exists (
                select 1 from platform.ads_routes r
                 where r.tenant_id = t.id and ${LIVE}
                   and ($1::text = 'all' or r.platform = $1::text)
              )
        order by t.id
          for key share of t
     ), ranked as (
       select l.tenant_id,
              row_number() over (
                order by greatest(e.worst_usd_cents, e.budget_usd_cents) nulls first, l.tenant_id
              ) as place
         from live l
         left join platform.ads_exposure e on e.tenant_id = l.tenant_id
     ), woke as (
       insert into platform.ads_due as d (tenant_id, kind, due_at, woken)
       select k.tenant_id, 'watch',
              least($2::timestamptz, statement_timestamp()) - k.place * interval '1 millisecond',
              true
         from ranked k
        order by k.tenant_id
       on conflict (tenant_id, kind) do update
         set due_at = least(d.due_at, excluded.due_at), woken = true
       returning 1
     )
     select count(*)::int as n from woke`,
    [platform, now],
  );
  return Number(rows[0]?.n ?? 0);
}

/**
 * Whether an account has a live route on the platform, and until the commit no other can get one: a
 * route is written by a tenant at any moment, and one that is not committed yet is waited for. A
 * seal is short and rare, so the lock on the whole table hurts nobody.
 */
async function accountsRun(tx: SqlRunner, platform: PlatformSwitchTarget): Promise<boolean> {
  await tx.query('lock table platform.ads_routes in share mode');
  const rows = await tx.query(
    `select 1 as one from platform.ads_routes r
      where r.kind = 'account' and ${LIVE} and ($1::text = 'all' or r.platform = $1::text)
      limit 1`,
    [platform],
  );
  return rows.length > 0;
}

/** The columns a command writes, or null when the row stands already as the command wants it. */
function changeOf(
  input: PlatformSwitchInput,
  reason: string,
  row: PlatformSwitchState,
): { set: string; values: unknown[] } | null {
  switch (input.command) {
    case 'stop':
      return row.stoppedAt === null
        ? {
            set: 'stopped_at = $2::timestamptz, stopped_by = $3::uuid, reason = $4::text',
            values: [input.staffId, reason],
          }
        : null;
    case 'start':
      return row.stoppedAt !== null
        ? { set: 'stopped_at = null, stopped_by = null, reason = null', values: [] }
        : null;
    case 'seal':
      return row.sealedAt === null ? { set: 'sealed_at = $2::timestamptz', values: [] } : null;
    case 'unseal':
      return row.sealedAt !== null ? { set: 'sealed_at = null', values: [] } : null;
    case 'close-breaker':
      return row.breakerUntil !== null
        ? { set: 'breaker_until = null, breaker_reason = null', values: [] }
        : null;
    case 'exposure':
      return row.exposureMaxUsdCents !== input.maxUsdCents
        ? { set: 'exposure_max_usd_cents = $3::bigint', values: [input.maxUsdCents] }
        : null;
  }
}

/**
 * Carries out one command in the transaction `tx` of the caller: it checks, wakes, writes the row
 * of `ads_platforms` and last the row of the staff log (`advertising.platform.<command>`, target
 * `platform:<platform>`), also when nothing changed. A refusal writes nothing. What throws must
 * roll the transaction back; `ADS_CLOCK` for a wrong `now`.
 *
 * `all` is a row of its own: starting, unsealing or closing it leaves what is set on a single
 * platform as it is.
 *
 * `seal` means that nothing at all is sent to the platform, pauses too: campaigns that run there go
 * on spending until their end day. `stop` is the one that pauses them.
 */
export async function platformSwitch(
  tx: SqlRunner,
  input: PlatformSwitchInput,
): Promise<PlatformSwitchDone | { refused: PlatformSwitchRefusal }> {
  const { command } = input;
  const platform = command === 'exposure' ? 'all' : input.platform;
  const reason = input.reason.trim();
  if (reason === '' || reason.length > 500 || /\p{Cc}|\p{Cs}/u.test(reason)) {
    return { refused: 'invalid_reason' };
  }
  if (!PLATFORM_SWITCH_TARGETS.includes(platform)) return { refused: 'unknown_platform' };
  if (command === 'exposure' && input.maxUsdCents !== null) {
    if (!Number.isSafeInteger(input.maxUsdCents) || input.maxUsdCents < 0) {
      return { refused: 'invalid_amount' };
    }
  }
  // Null: no such staff user, or a disabled one. Which right a person needs is the caller's to ask.
  if ((await editorRights(tx, input.staffId)) === null) return { refused: 'staff_unknown' };
  // It writes nothing, and throws for a time that is not the present: due times made from a clock
  // that is ahead would let the tenants sleep on.
  await tx.query('select 1 from platform_api.ads_platform_state($1::text, $2::timestamptz)', [
    platform,
    input.now,
  ]);
  if (command === 'seal' && input.whileRunning !== true && (await accountsRun(tx, platform))) {
    return { refused: 'accounts_running' };
  }

  const woken = command === 'stop' || command === 'start' ? await wake(tx, platform, input.now) : 0;

  const [locked] = await tx.query<StateRow>(
    `select ${STATE} from platform.ads_platforms p where p.platform = $1::text for update`,
    [platform],
  );
  if (!locked) throw new Error(`platform.ads_platforms has no row ${platform}`);
  const before = stateOf(locked);
  const change = changeOf(input, reason, before);
  let after = before;
  if (change) {
    const [written] = await tx.query<StateRow>(
      `update platform.ads_platforms as p set ${change.set}, updated_at = $2::timestamptz
        where p.platform = $1::text
        returning ${STATE}`,
      [platform, input.now, ...change.values],
    );
    if (!written) throw new Error(`platform.ads_platforms lost its row ${platform}`);
    after = stateOf(written);
  }
  const done: PlatformSwitchDone = { changed: change !== null, before, after, woken };
  await staffAudit(
    {
      id: newId(),
      staffId: input.staffId,
      procedure: `advertising.platform.${command}`,
      target: `platform:${platform}`,
      input: {
        platform,
        reason,
        ...(command === 'seal' ? { whileRunning: input.whileRunning === true } : {}),
        ...(command === 'exposure' ? { maxUsdCents: input.maxUsdCents } : {}),
      },
      requestId: input.requestId,
      detail: { ...done },
    },
    tx,
  );
  return done;
}

export interface PlatformSwitchOverview {
  /** The row `all`, then each platform. */
  platforms: (PlatformSwitchState & {
    /** Advertising accounts with a live route there (on `all`: on any platform). */
    accounts: number;
    /** Those of closed tenants among them: such a tenant runs nothing, so no stop pauses them. */
    closedAccounts: number;
    /** The active tenants with a live route there: as many as a stop wakes. */
    tenants: number;
  })[];
  /** What all tenants together may still spend, which the ceiling is compared with. */
  exposure: {
    usdCents: bigint;
    tenants: number;
    /** The part of closed tenants: it takes room from the others until the tenant is deleted. */
    closedUsdCents: bigint;
    closedTenants: number;
  };
}

/** How everything stands: numbers only, no tenant is named. It writes nothing. */
export async function platformSwitchOverview(db: SqlRunner): Promise<PlatformSwitchOverview> {
  const rows = await db.query<
    StateRow & { accounts: number; closed_accounts: number; tenants: number }
  >(
    `select ${STATE}, coalesce(l.accounts, 0) as accounts,
            coalesce(l.closed_accounts, 0) as closed_accounts, coalesce(l.tenants, 0) as tenants
       from platform.ads_platforms p
       left join (
         select coalesce(r.platform, 'all') as platform,
                (count(*) filter (where r.kind = 'account'))::int as accounts,
                (count(*) filter (where r.kind = 'account' and t.status <> 'active'))::int
                  as closed_accounts,
                (count(distinct r.tenant_id) filter (where t.status = 'active'))::int as tenants
           from platform.ads_routes r
           join platform.tenants t on t.id = r.tenant_id
          where ${LIVE}
          group by grouping sets ((r.platform), ())
       ) l on l.platform = p.platform`,
  );
  const [sum] = await db.query<{ all: string; n: number; closed: string; closed_n: number }>(
    `select coalesce(sum(e.worst_usd_cents), 0)::text as all,
            (count(*) filter (where e.worst_usd_cents > 0))::int as n,
            coalesce(sum(e.worst_usd_cents) filter (where t.status <> 'active'), 0)::text as closed,
            (count(*) filter (where e.worst_usd_cents > 0 and t.status <> 'active'))::int as closed_n
       from platform.ads_exposure e
       join platform.tenants t on t.id = e.tenant_id`,
  );
  const order = (r: { platform: PlatformSwitchTarget }) =>
    PLATFORM_SWITCH_TARGETS.indexOf(r.platform);
  return {
    platforms: rows
      .map((r) => ({
        ...stateOf(r),
        accounts: r.accounts,
        closedAccounts: r.closed_accounts,
        tenants: r.tenants,
      }))
      .sort((a, b) => order(a) - order(b)),
    exposure: {
      usdCents: BigInt(sum?.all ?? 0),
      tenants: sum?.n ?? 0,
      closedUsdCents: BigInt(sum?.closed ?? 0),
      closedTenants: sum?.closed_n ?? 0,
    },
  };
}
