// The alert rules of the tenant databases (track TS6D, TS6DS11c; docs/design/part-30.md 2.12 and 4.4,
// Q30.62; docs/HOWTO.md "Add an alert rule"). The `rules` part of the fleet tick evaluates them after
// the rules of T11D and T11F (`fleet/tick.ts`, `defaultFleetParts`).
//
//   database_move_failed  critical, database   300 s  a move of a tenant that failed in the last 7
//                                                     days and was not scheduled anew, one that is
//                                                     open with an `error`, and one whose runner died
//                                                     in its window or right after its switch
//   database_capacity     warning, database  3600 s   a shared database that takes no new tenants
//                                                     and is 90 % full (`fullness` of `capacity.ts`)
//
// `database_last_open` (`fleet/alert-rules.ts`) speaks of a full database that stays open, so it and
// `database_capacity` are never open together. Both rules read platform tables only.
import { authDb } from '@erp/db';
import {
  type AlertCondition,
  type AlertRule,
  defineAlertRule,
  fitsParamKind,
} from '../fleet/alerts.ts';
import { fullness, type SharedDatabaseState, tenantsPerDatabase } from './capacity.ts';

const DAY_MS = 86_400_000;
const fitsDatabaseId = (id: string): boolean => fitsParamKind('databaseId', id);

/** `database_move_failed`: a failed move counts this many days. */
export const MOVE_FAILED_DAYS = 7;
/** The row of a move in its window is touched every 10 seconds; one older than this has no runner. */
export const MOVE_SILENT_MS = 5 * 60_000;
/** The code of a move whose runner died; the engine stores none for it. */
export const RUNNER_GONE = 'runner_gone';

/**
 * The codes the engine (`packages/db/src/copy`) stores in `error` of a move; any other, an SQLSTATE
 * or the code of a hook, is `other`.
 */
export const MOVE_ERROR_CODES: readonly string[] = Object.freeze([
  // The checks before a move and before its window (preflight.ts, generated.ts, hooks.ts).
  'replica_refused',
  'stats_refused',
  'version_differs',
  'migrations_differ',
  'policy_missing',
  'columns_differ',
  'whole_too_large',
  'storage_copying',
  'type_move_running',
  'generated_failed',
  'storage_default_differs',
  'logs_flag_differs',
  'target_not_empty',
  'not_migrated',
  'database_state',
  'own_id_differs',
  'route_differs',
  'not_hosted',
  'target_not_served',
  'online_step_running',
  'migration_running',
  'operation_open',
  'archived_month',
  'client_urls_missing',
  'cross_region',
  // The copy (move.ts).
  'lock_busy',
  'parts_busy',
  'tool_running',
  'row_locked',
  // The window and the switch (window.ts, switch.ts).
  'notice_missing',
  'window_missed',
  'reporting_behind',
  'window_lock',
  'copy_too_old',
  'verify_failed',
  'target_restored',
  'database_not_active',
  'database_in_use',
  'move_state_changed',
  'interrupted',
  'stopped',
  'connection_lost',
  'unexpected',
  'rebuild_missing',
  'rebuild_failed',
  'hook_failed',
  'hook_missing',
  // The abort and the cleaning (clean.ts, purge.ts).
  'abort_requested',
  'copy_running',
  'archive_run_open',
  'lives_here',
  'tenant_unknown',
  'state_differs',
  RUNNER_GONE,
  'other',
]);

/** In the window no run ends these by itself, so they say more than that the runner is gone. */
const NEEDS_LOOK: readonly string[] = ['route_differs', 'not_hosted'];

/** The code shown for a move: `error` holds one code of the engine, or several split by `, `. */
function shownCode(error: string | null, silent: boolean): string {
  const codes = (error ?? '').split(', ');
  if (silent) return codes.find((code) => NEEDS_LOOK.includes(code)) ?? RUNNER_GONE;
  return codes.find((code) => MOVE_ERROR_CODES.includes(code)) ?? 'other';
}

export const DATABASE_MOVE_FAILED_RULE: AlertRule = defineAlertRule({
  code: 'database_move_failed',
  severity: 'critical',
  subjectKind: 'database',
  everySeconds: 300,
  params: {
    moveId: 'uuid',
    tenantId: 'uuid',
    fromId: 'databaseId',
    toId: 'databaseId',
    code: MOVE_ERROR_CODES,
  },
  async evaluate(ctx) {
    const now = ctx.now.getTime();
    const rows = await authDb('admin').query<{
      id: string;
      tenant_id: string;
      from_id: string;
      to_id: string;
      error: string | null;
      silent: boolean;
    }>(
      `select id, tenant_id, from_id, to_id, error, silent
         from (select m.id::text as id, m.tenant_id::text as tenant_id, m.state, m.error,
                      m.from_database_id as from_id, m.to_database_id as to_id, m.updated_at,
                      m.updated_at < $2::timestamptz
                        and (m.state in ('read_only', 'verifying', 'switching')
                             or (m.state = 'switched'
                                 and not coalesce(m.stats @> '{"sourceMoved": true, "queueRebuilt": true}',
                                                  false))) as silent,
                      exists (select 1 from platform.tenant_moves n
                               where n.tenant_id = m.tenant_id and n.created_at > m.created_at)
                        as anew
                 from platform.tenant_moves m
                where m.state not in ('done', 'aborted')
                  and ($3::text[] is null or m.from_database_id = any($3::text[]))) s
        where case when state = 'failed' then updated_at >= $1::timestamptz and not anew
                   else error is not null or silent end
        order by id`,
      [
        new Date(now - MOVE_FAILED_DAYS * DAY_MS).toISOString(),
        new Date(now - MOVE_SILENT_MS).toISOString(),
        ctx.databaseIds !== undefined ? [...ctx.databaseIds] : null,
      ],
    );
    return rows
      .filter((row) => fitsDatabaseId(row.from_id) && fitsDatabaseId(row.to_id))
      .map(
        (row): AlertCondition => ({
          key: `database_move_failed:${row.id}`,
          subjectId: row.from_id,
          params: {
            moveId: row.id,
            tenantId: row.tenant_id,
            fromId: row.from_id,
            toId: row.to_id,
            code: shownCode(row.error, row.silent),
          },
        }),
      );
  },
});

export const DATABASE_CAPACITY_RULE: AlertRule = defineAlertRule({
  code: 'database_capacity',
  severity: 'warning',
  subjectKind: 'database',
  everySeconds: 3600,
  params: { databaseId: 'databaseId', tenants: 'count', limit: 'count' },
  async evaluate(ctx) {
    const db = authDb('admin');
    const closed = await db.query<
      SharedDatabaseState & {
        max_tenants: number;
        max_bytes: number | string;
        size_bytes: number | string | null;
      }
    >(
      `select id, state, accepts_new, max_tenants, max_bytes, size_bytes from platform.databases
        where kind = 'shared' and state = 'active' and not accepts_new
          and ($1::text[] is null or id = any($1::text[]))
        order by id`,
      [ctx.databaseIds !== undefined ? [...ctx.databaseIds] : null],
    );
    if (closed.length === 0) return [];
    const counts = await tenantsPerDatabase(db);
    return closed.flatMap((row): AlertCondition[] => {
      const tenants = counts.get(row.id) ?? 0;
      const maxTenants = Number(row.max_tenants);
      const full = fullness({
        tenants,
        maxTenants,
        bytes: row.size_bytes === null ? null : Number(row.size_bytes),
        maxBytes: Number(row.max_bytes),
      });
      if (!full || !fitsDatabaseId(row.id)) return [];
      return [
        {
          key: `database_capacity:${row.id}`,
          subjectId: row.id,
          params: { databaseId: row.id, tenants, limit: maxTenants },
        },
      ];
    });
  },
});

/** The rules of the tenant databases, in the order the part evaluates them. */
export const DATABASE_RULES: readonly AlertRule[] = Object.freeze([
  DATABASE_MOVE_FAILED_RULE,
  DATABASE_CAPACITY_RULE,
]);
