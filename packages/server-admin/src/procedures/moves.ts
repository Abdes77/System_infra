// `moves.*` of the staff API (TS6DS11a; docs/design/part-30.md 2.17, 2.22, 2.23 and 4.4): the moves of
// tenants between databases. The rules of a schedule are those of `pnpm db:move`
// (`packages/db/src/move-schedule.ts`); the copy itself is run by that command, and nothing of
// `@erp/db/copy` is imported here.
//   list        (`databases.read`) newest first (`created_at`, `id`).
//   schedule    (`databases.move`) the runner adds the expected minutes later. To a region that another
//               deployment serves no tenant moves. For another region of the same deployment it is
//               asked first whether the tenant has stored files: the one look into a tenant, noted in
//               its own log before (`staff_access.move`), and made while no platform row is locked.
//               Whether a hook would take the tenant along is not known here, so both are refused.
//   reschedule  (`databases.move`) another window; the tenant is told again.
//   cancel      (`databases.move`) `scheduled` ends at once; of `copying` and `ready` the runner is asked
//               to end it, by the key `abort_requested` in the cursor. Never past `ready`.
// Each change is one short transaction with its staff audit row, and locks in the order of
// `tenant-lock.ts`: the tenant, the target database, the move.
import {
  authDb,
  filesDecideMove,
  lockMoveDatabases,
  type MoveProblem,
  type MoveProblemCode,
  type MoveState,
  rescheduleTenantMove,
  type SqlRunner,
  scheduleTenantMove,
  tenantHasFiles,
} from '@erp/db';
import { storableText } from '../audit.ts';
import { staffTenantDb } from '../tenant-access.ts';
import { lockTenant } from '../tenant-lock.ts';
import type { AdminContext } from './base.ts';
import { impl } from './base.ts';
import { decodeCursor, encodeCursor } from './tenant-restore.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_PAGE = 50;
const REASON_MIN = 3;
const REASON_MAX = 500;
/** The key the runner looks for (`ABORT` of `@erp/db/copy`). */
const ABORT = 'abort_requested';

type Issue = { path: string; code: string };

/** The field of the input each rule is about. */
const PATHS: Record<MoveProblemCode, string> = {
  same_database: 'to',
  target_not_active: 'to',
  target_full: 'to',
  target_not_empty: 'to',
  target_not_served: 'to',
  cross_region: 'to',
  too_soon: 'windowAt',
  open_move: 'tenantId',
  tenant_not_active: 'tenantId',
  operation_open: 'tenantId',
  not_reschedulable: 'id',
};
const issuesOf = (problems: readonly MoveProblem[]): Issue[] =>
  problems.map(({ code }) => ({ path: PATHS[code], code }));

// ---------- the list ----------

type ListRow = {
  id: string;
  tenant_id: string;
  tenant_name: string;
  from_database_id: string;
  to_database_id: string;
  state: MoveState;
  window_at: Date;
  expected_minutes: number | null;
  tables: number;
  tables_done: number;
  rows_copied: string;
  read_only_seconds: number | null;
  error: string | null;
  created_at: Date;
  created_key: string;
};

export const movesList = impl.moves.list.handler(async ({ input, errors }) => {
  const issues: Issue[] = [];
  if (input.tenantId !== undefined && !UUID.test(input.tenantId)) {
    issues.push({ path: 'tenantId', code: 'invalid_id' });
  }
  const cursor = input.cursor === undefined ? null : decodeCursor(input.cursor);
  if (input.cursor !== undefined && !cursor) {
    issues.push({ path: 'cursor', code: 'invalid_cursor' });
  }
  if (issues.length > 0) throw errors.VALIDATION({ data: { issues } });
  const limit = input.limit ?? DEFAULT_PAGE;
  const rows = await authDb('admin').query<ListRow>(
    `select m.id::text as id, m.tenant_id::text as tenant_id, t.name as tenant_name,
            m.from_database_id, m.to_database_id, m.state, m.window_at, m.expected_minutes,
            coalesce((m.stats ->> 'tables')::int, 0) as tables,
            coalesce((m.stats ->> 'tablesDone')::int, 0) as tables_done,
            coalesce((m.stats ->> 'rowsCopied')::bigint, 0)::text as rows_copied,
            round(extract(epoch from m.read_only_ended_at - m.read_only_started_at))::int
              as read_only_seconds,
            m.error, m.created_at,
            to_char(m.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as created_key
       from platform.tenant_moves m
       join platform.tenants t on t.id = m.tenant_id
      where ($1::uuid is null or m.tenant_id = $1::uuid)
        and ($2::text is null or m.state = $2::text)
        and ($3::timestamptz is null or (m.created_at, m.id) < ($3::timestamptz, $4::uuid))
      order by m.created_at desc, m.id desc
      limit $5`,
    [
      input.tenantId ?? null,
      input.state ?? null,
      cursor?.createdAt ?? null,
      cursor?.id ?? null,
      limit + 1,
    ],
  );
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    rows: page.map((row) => ({
      id: row.id,
      tenantId: row.tenant_id,
      tenantName: row.tenant_name,
      from: row.from_database_id,
      to: row.to_database_id,
      state: row.state,
      windowAt: row.window_at.toISOString(),
      expectedMinutes: row.expected_minutes,
      progress: {
        tables: row.tables,
        tablesDone: row.tables_done,
        rowsCopied: Number(row.rows_copied),
      },
      readOnlySeconds: row.read_only_seconds,
      error: row.error,
      createdAt: row.created_at.toISOString(),
    })),
    nextCursor: rows.length > limit && last ? encodeCursor(last.created_key, last.id) : null,
  };
});

// ---------- the changes ----------

type Move = {
  tenantId: string;
  from: string;
  to: string;
  state: MoveState;
  aborting: boolean;
  windowAt: Date;
  noticeHours: number;
  reason: string;
};

/** The move, locked until the transaction ends; its tenant's row is locked already. */
async function lockedMove(tx: SqlRunner, id: string): Promise<Move | undefined> {
  const [move] = await tx.query<Move>(
    `select tenant_id::text as "tenantId", from_database_id as "from", to_database_id as "to", state,
            cursor ? '${ABORT}' as aborting, window_at as "windowAt", notice_hours as "noticeHours",
            reason
       from platform.tenant_moves where id = $1::uuid for update`,
    [id],
  );
  return move;
}

/** The same for a caller that knows the move alone: first its tenant and its target are locked. */
async function lockToMove(tx: SqlRunner, id: string): Promise<Move | undefined> {
  const [found] = await tx.query<{ tenantId: string; to: string }>(
    `select tenant_id::text as "tenantId", to_database_id as "to"
       from platform.tenant_moves where id = $1::uuid`,
    [id],
  );
  // A deletion of the tenant may have been quicker, and took the move with it.
  if (!found || !(await lockTenant(tx, found.tenantId, 'no key update'))) return undefined;
  await tx.query('select 1 from platform.databases where id = $1 for no key update', [found.to]);
  return lockedMove(tx, id);
}

/** The staff audit row of a change, in its transaction. */
const audited = (
  context: AdminContext,
  tx: SqlRunner,
  id: string,
  { tenantId, from, to, windowAt, noticeHours, reason }: Move,
  more: Record<string, unknown> = {},
): Promise<void> =>
  context.audit.record(tx, {
    target: `tenant:${tenantId}`,
    detail: {
      moveId: id,
      from,
      to,
      windowAt: windowAt.toISOString(),
      noticeHours,
      reason,
      ...more,
    },
  });

/** Why a move cannot be changed any more, for `fields` of the answer. */
const standOf = ({ state, aborting }: Move): string[] => [
  aborting && state !== 'aborted' ? ABORT : state,
];

/**
 * Whether the tenant has files that would stay in another region. It is looked at only where that
 * decides: between two regions of one deployment. Otherwise no tenant is opened and the answer is yes:
 * in one region it counts for nothing, and between two deployments the move is refused either way.
 * `open move`: not looked at, because such a tenant is refused for its move, and in its window it takes
 * no log row of the look. The caller schedules nothing on that answer, for the move may end meanwhile.
 */
async function mayLeaveFiles(
  context: AdminContext,
  tenantId: string,
  to: string,
): Promise<boolean | 'open move'> {
  const [place] = await authDb('admin').query<{ from: string; to: string; moving: boolean }>(
    `select f.region as "from", d.region as "to",
            exists (select from platform.tenant_moves m where m.tenant_id = t.id
                     and m.state not in ('done', 'aborted', 'failed')) as moving
       from platform.tenants t
       join platform.databases f on f.id = t.database_id
       join platform.databases d on d.id = $2
      where t.id = $1::uuid`,
    [tenantId, to],
  );
  if (!place || !filesDecideMove(place.from, place.to)) return true;
  if (place.moving) return 'open move';
  const db = await staffTenantDb(context, tenantId, 'move', 'admin');
  return db.read(tenantHasFiles);
}

export const movesSchedule = impl.moves.schedule.handler(async ({ input, context, errors }) => {
  const reason = storableText(input.reason).trim();
  // The characters the database counts: a surrogate pair is one.
  const length = [...reason].length;
  const issues: Issue[] = [];
  if (!UUID.test(input.tenantId)) issues.push({ path: 'tenantId', code: 'invalid_id' });
  if (length < REASON_MIN || length > REASON_MAX) issues.push({ path: 'reason', code: 'length' });
  if (issues.length > 0) throw errors.VALIDATION({ data: { issues } });
  const tenantId = input.tenantId.toLowerCase();
  const { to, windowAt, noticeHours } = input;

  const files = await mayLeaveFiles(context, tenantId, to);
  return authDb('admin').transaction(async (tx) => {
    await lockTenant(tx, tenantId, 'no key update');
    await lockMoveDatabases(tx, tenantId, to);
    const made = await scheduleTenantMove(
      tx,
      {
        tenantId,
        toDatabaseId: to,
        windowAt: new Date(windowAt),
        reason,
        ...(noticeHours === undefined ? {} : { noticeHours }),
        staffId: context.staff.staffId,
      },
      { hasFiles: files === true },
    );
    if ('problems' in made) {
      throw errors.VALIDATION({ data: { issues: issuesOf(made.problems) } });
    }
    if (files === 'open move') {
      // It ended since, and nobody has looked for files: what was written goes back with this throw.
      throw errors.VALIDATION({ data: { issues: [{ path: PATHS.open_move, code: 'open_move' }] } });
    }
    await audited(context, tx, made.id, (await lockedMove(tx, made.id)) as Move);
    return { id: made.id };
  });
});

export const movesReschedule = impl.moves.reschedule.handler(async ({ input, context, errors }) => {
  if (!UUID.test(input.id)) {
    throw errors.VALIDATION({ data: { issues: [{ path: 'id', code: 'invalid_id' }] } });
  }
  const id = input.id.toLowerCase();
  const windowAt = new Date(input.windowAt);
  return authDb('admin').transaction(async (tx) => {
    const move = await lockToMove(tx, id);
    if (!move) throw errors.NOT_FOUND();
    const changed = await rescheduleTenantMove(tx, { id, windowAt });
    if ('problems' in changed) {
      if (changed.problems.some(({ code }) => code === 'not_reschedulable')) {
        throw errors.CONFLICT({ data: { reason: 'not_reschedulable', fields: standOf(move) } });
      }
      throw errors.VALIDATION({ data: { issues: issuesOf(changed.problems) } });
    }
    const previousWindowAt = move.windowAt.toISOString();
    await audited(context, tx, id, { ...move, windowAt }, { previousWindowAt });
    return { ok: true as const };
  });
});

export const movesCancel = impl.moves.cancel.handler(async ({ input, context, errors }) => {
  if (!UUID.test(input.id)) {
    throw errors.VALIDATION({ data: { issues: [{ path: 'id', code: 'invalid_id' }] } });
  }
  const id = input.id.toLowerCase();
  return authDb('admin').transaction(async (tx) => {
    const move = await lockToMove(tx, id);
    if (!move) throw errors.NOT_FOUND();
    // As `requestAbort` of the runner writes it. The rest of the cursor is the runner's.
    const [changed] = await tx.query<{ state: MoveState }>(
      `update platform.tenant_moves
          set cursor = jsonb_set(cursor, '{${ABORT}}', 'true'), updated_at = now(),
              error = case when state = 'scheduled' then null else error end,
              state = case when state = 'scheduled' then 'aborted' else state end
        where id = $1::uuid and state in ('scheduled', 'copying', 'ready')
          and not cursor ? '${ABORT}'
        returning state`,
      [id],
    );
    if (!changed) {
      throw errors.CONFLICT({ data: { reason: 'not_cancellable', fields: standOf(move) } });
    }
    await audited(context, tx, id, move, { state: move.state });
    return { ok: true as const };
  });
});
