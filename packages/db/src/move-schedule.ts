// The rules of a move's schedule (docs/design/part-30.md 2.17, 2.22 and 2.23), in one place for
// `pnpm db:move` and the staff API: which tenant may move where, and from what time on. The staff
// API may not import `@erp/db/copy`, so this file imports nothing of `copy/` and is exported from
// `@erp/db`. It writes the move's row of `platform.tenant_moves` and nothing else; the runner looks
// at everything again when the move starts and when its window opens.
import type { MoveState, SqlRunner } from './contract.ts';
import { newId } from './id.ts';
import { crossRegionRefusal, stateForMoveSql, takesTenantSql } from './move-rules.ts';
import { pausedDeletionSql, removalBegunSql } from './paused-deletion.ts';

/** How long before its window a move is announced, when nobody says otherwise. */
export const NOTICE_HOURS = 48;
const HOUR = 60 * 60_000;

/**
 * A move is over in these states; the unique index `tenant_moves_one_open_idx` and the trigger
 * `databases_state_move_guard` have the same ones. One that is not may hold rows in both databases.
 */
export const OPEN = `state not in ('done', 'aborted', 'failed')`;
/** Until the switch the tenant does not count as one of the target's yet. */
const BEFORE_SWITCH = `state in ('scheduled', 'copying', 'ready', 'read_only', 'verifying', 'switching')`;
/** The states whose window may still get another time. */
const RESCHEDULED: readonly MoveState[] = ['scheduled', 'copying', 'ready'];

export type MoveProblemCode =
  | 'same_database'
  | 'target_not_active'
  | 'target_full'
  | 'target_not_empty'
  | 'target_not_served'
  | 'cross_region'
  | 'too_soon'
  | 'open_move'
  | 'tenant_not_active'
  | 'operation_open'
  /** Only of a new time: the move is over, in its window, past it, or being given up. */
  | 'not_reschedulable';

/** Why a move cannot be scheduled; the text names ids, times and states only. */
export interface MoveProblem {
  code: MoveProblemCode;
  message: string;
}

export interface ScheduleMoveInput {
  tenantId: string;
  toDatabaseId: string;
  windowAt: Date;
  /** 3 to 500 characters. */
  reason: string;
  /** A whole number; default `NOTICE_HOURS`. */
  noticeHours?: number;
  /** How long the workspace will be read-only; left out, `pnpm db:move` measures it later. */
  expectedMinutes?: number | null;
  /** The staff member who asked for the move. */
  staffId?: string | null;
}

export interface ScheduleMoveDeps {
  /** Milliseconds since 1970; default the clock of this process. */
  clock?: () => number;
  /** `tenantHasFiles` of the tenant; it counts only where `filesDecideMove` says so. */
  hasFiles: boolean;
  /** Whether a worker serves the target; left out by a caller that cannot look there. */
  served?: boolean;
}

/**
 * The kinds of work that are open for a tenant and that no move may run beside. A paused automatic
 * deletion does nothing and is none (as for a restore, `lifecycleOperationGuard`). One past its line is
 * open for good, also when it failed: it closed the tenant's database (part 11, 2.10).
 */
export async function openOperations(platform: SqlRunner, tenantId: string): Promise<string[]> {
  const open = await platform.query<{ kind: string }>(
    `select distinct 'deletion' as kind from platform.tenant_operations o
      where o.tenant_id = $1::uuid and o.kind = 'delete'
        and ((o.state in ('queued', 'running') and not ${pausedDeletionSql('o')})
             or ${removalBegunSql('o')})
     union all
     select 'restore' from platform.tenant_restore_runs
      where tenant_id = $1::uuid and state not in ('done', 'failed', 'cancelled')`,
    [tenantId],
  );
  return open.map((row) => row.kind);
}

/** Whether a deletion of the tenant is past its line: its `read_only` is not a move's to take away. */
export async function removalBegun(platform: SqlRunner, tenantId: string): Promise<boolean> {
  const rows = await platform.query(
    `select 1 from platform.tenant_operations o
      where o.tenant_id = $1::uuid and ${removalBegunSql('o')} limit 1`,
    [tenantId],
  );
  return rows.length > 0;
}

const checkedHours = (hours: number): number => {
  if (!Number.isInteger(hours) || hours < 0) {
    throw new TypeError('schedule of a move: the notice is a whole number of hours from 0');
  }
  return hours;
};
const checkedTime = (at: Date): number => {
  const time = at.getTime();
  if (Number.isNaN(time)) throw new TypeError('schedule of a move: the window is not a time');
  return time;
};

const tooSoon = (windowAt: number, noticeHours: number, now: number): MoveProblem | null => {
  const first = now + noticeHours * HOUR;
  if (windowAt >= first) return null;
  const notice = noticeHours === 0 ? 'has passed' : `is less than ${noticeHours} hours from now`;
  return {
    code: 'too_soon',
    message: `the window ${notice}; the earliest is ${new Date(first).toISOString()}`,
  };
};

const openMove = (tenantId: string): MoveProblem => ({
  code: 'open_move',
  message: `the tenant ${tenantId} has an open move already`,
});

interface Facts {
  status: string | null;
  from: string | null;
  fromRegion: string | null;
  kind: string | null;
  state: string | null;
  toRegion: string | null;
  acceptsNew: boolean | null;
  maxTenants: number | null;
  /** The tenants of the target, whatever their status, and those on their way to it. */
  held: number;
  open: boolean;
}

/** One row whether the tenant and the target exist or not. */
async function factsOf(platform: SqlRunner, tenantId: string, to: string): Promise<Facts> {
  const [facts] = await platform.query<Facts & Record<string, unknown>>(
    `select t.status, t.database_id as "from", f.region as "fromRegion",
            d.kind, ${stateForMoveSql('d')} as state, d.region as "toRegion", d.accepts_new as "acceptsNew",
            d.max_tenants as "maxTenants",
            ((select count(*) from platform.tenants h where h.database_id = $2 and h.id <> $1::uuid)
              + (select count(*) from platform.tenant_moves m
                  where m.to_database_id = $2 and m.tenant_id <> $1::uuid
                    and m.${BEFORE_SWITCH}))::int as held,
            exists (select from platform.tenant_moves m
                     where m.tenant_id = $1::uuid and m.${OPEN}) as open
       from (select 1) one
       left join platform.tenants t on t.id = $1::uuid
       left join platform.databases f on f.id = t.database_id
       left join platform.databases d on d.id = $2`,
    [tenantId, to],
  );
  return facts as Facts;
}

function targetProblem(to: string, facts: Facts): MoveProblem | null {
  const { kind, state, acceptsNew, maxTenants, held } = facts;
  if (state !== 'active' || (kind !== 'shared' && kind !== 'dedicated')) {
    const is = state === null ? 'not registered' : `${kind}, ${state}`;
    return { code: 'target_not_active', message: `"${to}" takes no tenant: it is ${is}` };
  }
  if (kind === 'dedicated') {
    if (held === 0) return null;
    const message = `the dedicated database "${to}" has a tenant already, or one on its way`;
    return { code: 'target_not_empty', message };
  }
  if (acceptsNew !== true) {
    return { code: 'target_full', message: `"${to}" does not accept new tenants` };
  }
  if (held < Number(maxTenants)) return null;
  return {
    code: 'target_full',
    message: `"${to}" holds ${held} tenants, those on their way included, of at most ${maxTenants}`,
  };
}

/** Every reason why the move cannot be scheduled now; `pnpm db:move` asks before it measures. */
export async function moveProblems(
  platform: SqlRunner,
  input: ScheduleMoveInput,
  { clock = Date.now, hasFiles, served }: ScheduleMoveDeps,
): Promise<MoveProblem[]> {
  const { tenantId, toDatabaseId: to } = input;
  const windowAt = checkedTime(input.windowAt);
  const noticeHours = checkedHours(input.noticeHours ?? NOTICE_HOURS);
  const facts = await factsOf(platform, tenantId, to);
  const problems: (MoveProblem | null)[] = [];
  if (facts.status !== 'active') {
    const is = facts.status === null ? 'does not exist' : `is ${facts.status}`;
    problems.push({ code: 'tenant_not_active', message: `the tenant ${tenantId} ${is}` });
  }
  if (facts.from === to) {
    problems.push({ code: 'same_database', message: `the tenant lives in "${to}" already` });
  } else {
    const target = targetProblem(to, facts);
    problems.push(target);
    if (target === null && served === false) {
      const message = `no worker was seen in "${to}" in the last 5 minutes`;
      problems.push({ code: 'target_not_served', message });
    }
  }
  const { fromRegion, toRegion } = facts;
  if (fromRegion !== null && toRegion !== null) {
    // Whether a hook takes the tenant to another region, only the runner knows; here it is refused.
    const regions = { from: fromRegion, to: toRegion };
    problems.push(crossRegionRefusal({ ...regions, hasFiles, handled: false }));
  }
  problems.push(tooSoon(windowAt, noticeHours, clock()));
  if (facts.open) problems.push(openMove(tenantId));
  const operations = await openOperations(platform, tenantId);
  if (operations.length > 0) {
    const message = `the tenant has an open ${operations.join(' and ')}`;
    problems.push({ code: 'operation_open', message });
  }
  return problems.filter((problem) => problem !== null);
}

/**
 * Locks the database the move goes to until the transaction ends, so that of two tenants scheduled to
 * it at the same moment the second is judged after the first is written. The caller holds the tenant's
 * row by then, and calls `scheduleTenantMove` in the same transaction. The source is locked with it, both
 * by their id as the look at capacity locks them: the foreign key of the move's row asks for it too.
 */
export async function lockMoveDatabases(
  tx: SqlRunner,
  tenantId: string,
  toDatabaseId: string,
): Promise<void> {
  await tx.query(
    `select 1 from platform.databases
      where id = $2 or id = (select database_id from platform.tenants where id = $1::uuid)
      order by id for no key update`,
    [tenantId, toDatabaseId],
  );
}

/**
 * Schedules a move of the tenant from the database it lives in now, or answers every reason against
 * it, with nothing written. Called in a transaction, it holds the tenant's row from before it looks
 * until the move's row is committed (the order of `tenant-lock.ts` of `@erp/server-admin`, which this
 * package may not import): a closing, a deletion or a restore of the tenant under way is waited for
 * and then seen, and one that comes later finds the move. Of two calls at once one gets `open_move`,
 * and no error that would end its transaction; outside a transaction the unique index sees to that.
 *
 * The row is written only for a target that is in service at that moment, and keeps it so: the target
 * is locked by the same statement, and with the row committed `databases_state_move_guard` refuses to
 * close or remove either database (finding TS6B-F45).
 */
export async function scheduleTenantMove(
  platform: SqlRunner,
  input: ScheduleMoveInput,
  deps: ScheduleMoveDeps,
): Promise<{ id: string } | { problems: MoveProblem[] }> {
  await platform.query('select 1 from platform.tenants where id = $1::uuid for no key update', [
    input.tenantId,
  ]);
  const problems = await moveProblems(platform, input, deps);
  if (problems.length > 0) return { problems };
  const { tenantId, toDatabaseId, windowAt, reason, expectedMinutes, staffId } = input;
  const [move] = await platform.query<{ id: string }>(
    `insert into platform.tenant_moves
       (id, tenant_id, from_database_id, to_database_id, window_at, notice_hours, reason,
        expected_minutes, requested_by_staff_id)
     select $1::uuid, t.id, t.database_id, $3, $4::timestamptz, $5::int, $6, $7::int, $8::uuid
       from platform.tenants t
       join platform.databases d on d.id = $3 and ${takesTenantSql('d')}
      where t.id = $2::uuid and t.status = 'active' and t.database_id <> $3
        for no key update of t for share of d
     on conflict (tenant_id) where state not in ('done', 'aborted', 'failed') do nothing
     returning id::text as id`,
    [
      newId(),
      tenantId,
      toDatabaseId,
      windowAt.toISOString(),
      input.noticeHours ?? NOTICE_HOURS,
      reason,
      expectedMinutes ?? null,
      staffId ?? null,
    ],
  );
  if (move) return { id: move.id };
  // Another call was quicker, or the tenant was closed or moved, or the target closed, since the look.
  const now = await moveProblems(platform, input, deps);
  return { problems: now.length > 0 ? now : [openMove(tenantId)] };
}

/**
 * Gives a move another window, as far ahead as its own notice asks, while the tenant still works on
 * the source: `scheduled`, `copying` or `ready`, and not being given up. The new time is announced
 * again, and what the last window ended with is forgotten, so the runner goes on.
 */
export async function rescheduleTenantMove(
  platform: SqlRunner,
  { id, windowAt }: { id: string; windowAt: Date },
  { clock = Date.now }: { clock?: () => number } = {},
): Promise<{ id: string } | { problems: MoveProblem[] }> {
  const time = checkedTime(windowAt);
  const now = clock();
  const changed = await platform.query(
    `update platform.tenant_moves
        set window_at = $2::timestamptz, notice_sent_at = null, error = null, updated_at = now()
      where id = $1::uuid and state in ('${RESCHEDULED.join("', '")}')
        and not cursor ? 'abort_requested'
        and $2::timestamptz >= $3::timestamptz + make_interval(hours => notice_hours)
      returning id`,
    [id, new Date(time).toISOString(), new Date(now).toISOString()],
  );
  if (changed.length > 0) return { id };
  const [move] = await platform.query<{ state: MoveState; notice: number; aborting: boolean }>(
    `select state, notice_hours as notice, cursor ? 'abort_requested' as aborting
       from platform.tenant_moves where id = $1::uuid`,
    [id],
  );
  if (move && RESCHEDULED.includes(move.state) && !move.aborting) {
    const late = tooSoon(time, move.notice, now);
    if (late) return { problems: [late] };
  }
  const is = !move ? 'not known' : move.aborting ? 'being given up' : `in state ${move.state}`;
  const message = `the move ${id} is ${is}, so its window cannot change`;
  return { problems: [{ code: 'not_reschedulable', message }] };
}
