// The store of the `recordTypeMoves` staff procedures (docs/design/part-33.md 2.13 and 4.2; Q33.21
// to Q33.23): `platform.record_type_moves` and `platform.record_type_move_settings`, read and
// written as erp_admin. Staff only write requests; the tenant's job answers them and reports the
// state (`platform_api.record_type_move_report`). Every request is one statement that carries its
// state condition, so two staff members, or a staff member and a report, can never both win.
import type {
  RecordTypeMoveItem,
  RecordTypeMoveSettings,
  RecordTypeMoveSettingsInput,
  RecordTypeMoveStateValue,
} from '@erp/api-contract-admin';
import { authDb, type SqlRunner } from '@erp/db';
import {
  encodeMoveCursor,
  MOVE_REQUEST_STATES,
  type MoveCursor,
  type MoveRequest,
  type MoveRow,
  type MoveSettingsRow,
  moveItemOf,
  moveSettingsOf,
} from './rules.ts';

type Row = Record<string, unknown>;

/** The move is in no state that allows the request, or the type has no move at all. */
export class MoveStateError extends Error {
  override name = 'MoveStateError';
  constructor(request: MoveRequest) {
    super(`the state of the move does not allow "${request}"`);
  }
}

/** The request names a tenant that does not exist or is not active. */
export class UnknownTenantError extends Error {
  override name = 'UnknownTenantError';
  constructor() {
    super('unknown or closed tenant');
  }
}

/** The columns of a `MoveRow` but the tenant's name, of the row `m`. */
const COLUMNS = `m.tenant_id::text as tenant_id, m.type_id::text as type_id, m.type_key, m.state,
  m.live_count, m.counted_at, m.copied, m.total, m.ddl_pending, m.last_error, m.window_ms,
  m.moved_at, m.cleaned_at, m.requested_at, m.confirmed_at, m.cancel_requested_at,
  m.retry_requested_at, m.updated_at`;

// ---- the list ----

export interface MoveListInput {
  states?: readonly RecordTypeMoveStateValue[];
  tenantId?: string;
  /** Where the page before stopped; null for the first page. */
  cursor: MoveCursor | null;
  limit: number;
}

/**
 * The statement of one page of the moves, last changed first, `limit + 1` of them. The page is
 * chosen before the names are joined, so the join never sees more rows than that; the join does
 * not keep the order of its input, so the page is ordered again after it.
 */
export function moveListQuery({ states, tenantId, cursor, limit }: MoveListInput): {
  text: string;
  params: unknown[];
} {
  const params: unknown[] = [];
  const param = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };
  const where: string[] = [];
  // One state as an equality: then the index (state, updated_at desc, ...) also gives the order.
  if (states?.length === 1) where.push(`r.state = ${param(states[0])}::text`);
  else if (states) where.push(`r.state = any(${param(states)}::text[])`);
  if (tenantId !== undefined) where.push(`r.tenant_id = ${param(tenantId)}::uuid`);
  if (cursor) {
    // The directions differ (newest first, then the ids upwards), so no single row comparison.
    const at = `${param(cursor.u)}::timestamptz`;
    const ids = `(${param(cursor.t)}::uuid, ${param(cursor.y)}::uuid)`;
    where.push(
      `(r.updated_at < ${at} or (r.updated_at = ${at} and (r.tenant_id, r.type_id) > ${ids}))`,
    );
  }
  return {
    text: `select ${COLUMNS}, t.name as tenant_name,
             to_char(m.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as updated_key
        from (select r.* from platform.record_type_moves r
               ${where.length ? `where ${where.join(' and ')}` : ''}
               order by r.updated_at desc, r.tenant_id, r.type_id
               limit ${param(limit + 1)}::int) m
        join platform.tenants t on t.id = m.tenant_id
       order by m.updated_at desc, m.tenant_id, m.type_id`,
    params,
  };
}

/** One page of the moves; `next` is the cursor of the next page as text, null on the last one. */
export async function listMoves(
  input: MoveListInput,
  conn: SqlRunner = authDb('admin'),
): Promise<{ items: RecordTypeMoveItem[]; next: string | null }> {
  const { text, params } = moveListQuery(input);
  const rows = await conn.query<MoveRow & { updated_key: string } & Row>(text, params);
  const page = rows.slice(0, input.limit);
  const last = page.at(-1);
  return {
    items: page.map(moveItemOf),
    next:
      rows.length > input.limit && last
        ? encodeMoveCursor({ u: last.updated_key, t: last.tenant_id, y: last.type_id })
        : null,
  };
}

// ---- the settings ----

const SETTINGS_COLUMNS = `auto_switch, quiet_from, quiet_to, max_tables_per_database, updated_at,
  updated_by::text as updated_by`;

/** The one settings row, which migration 3300 writes. */
function settingsOf([row]: MoveSettingsRow[]): RecordTypeMoveSettings {
  if (!row) throw new Error('platform.record_type_move_settings has no row');
  return moveSettingsOf(row);
}

export const readMoveSettings = async (
  conn: SqlRunner = authDb('admin'),
): Promise<RecordTypeMoveSettings> =>
  settingsOf(
    await conn.query<MoveSettingsRow & Row>(
      `select ${SETTINGS_COLUMNS} from platform.record_type_move_settings where id = 1`,
    ),
  );

/**
 * Writes the settings; the table refuses a value outside its bounds. `clock_timestamp()`: of two
 * writes, the one that is stored last has the later time, whenever its transaction began.
 */
export const writeMoveSettings = async (
  input: RecordTypeMoveSettingsInput,
  staffId: string,
  conn: SqlRunner = authDb('admin'),
): Promise<RecordTypeMoveSettings> =>
  settingsOf(
    await conn.query<MoveSettingsRow & Row>(
      `update platform.record_type_move_settings
          set auto_switch = $1::boolean, quiet_from = $2::smallint, quiet_to = $3::smallint,
              max_tables_per_database = $4::int, updated_at = clock_timestamp(),
              updated_by = $5::uuid
        where id = 1
        returning ${SETTINGS_COLUMNS}`,
      [input.autoSwitch, input.quietFrom, input.quietTo, input.maxTablesPerDatabase, staffId],
    ),
  );

// ---- the requests ----

/** The item after a request: the row as written, with the tenant's name. */
const RETURNING = `returning ${COLUMNS},
  (select t.name from platform.tenants t where t.id = m.tenant_id) as tenant_name`;

// The times of a request are `clock_timestamp()`, written in the `set` list itself: PostgreSQL
// works that list out again after a wait for the row lock. `now()` (the start of the transaction)
// and `excluded.*` (worked out before the wait) would make a request that waited for a report look
// older than the state it answers, and the job acts only on a newer one.

/**
 * The tenant of every request, inside the write: only an active one, because no job runs for a
 * closed tenant and the request would act when the tenant is opened again. The lock makes a request
 * and the closing of the tenant follow one another: a running closing is waited for and seen.
 */
const ACTIVE_TENANT = `with tenant as (
    select t.id from platform.tenants t where t.id = $1::uuid and t.status = 'active' for share)`;

/** The assignments that take back older requests: one of an earlier round must never act again. */
const clear = (...requests: string[]): string =>
  requests.map((request) => `${request}_at = null, ${request}_by = null`).join(', ');

const PREPARE = `${ACTIVE_TENANT}
  insert into platform.record_type_moves as m
    (tenant_id, type_id, state, requested_at, requested_by, updated_at)
  select tenant.id, $2::uuid, 'requested', clock_timestamp(), $3::uuid, clock_timestamp()
    from tenant
  on conflict (tenant_id, type_id) do update
    set state = 'requested', requested_at = clock_timestamp(), requested_by = $3::uuid,
        ${clear('confirmed', 'cancel_requested', 'retry_requested')},
        updated_at = clock_timestamp()
    where m.state = any($4::text[])
  ${RETURNING}`;

/** `confirm`, `cancel` and `retry` leave the state to the tenant's job. */
const mark = (
  request: 'confirmed' | 'cancel_requested' | 'retry_requested',
  ...cleared: string[]
): string =>
  `${ACTIVE_TENANT}
  update platform.record_type_moves m
      set ${[`${request}_at = clock_timestamp()`, `${request}_by = $3::uuid`, ...cleared].join(', ')},
          updated_at = clock_timestamp()
     from tenant
    where m.tenant_id = tenant.id and m.type_id = $2::uuid and m.state = any($4::text[])
  ${RETURNING}`;

// A retry leads to a new `ready`, which has to be confirmed anew. `confirm` and `retry` never clear
// a cancel: the job answers it first.
const REQUEST_SQL: Readonly<Record<MoveRequest, string>> = {
  prepare: PREPARE,
  confirm: mark('confirmed'),
  cancel: mark('cancel_requested'),
  retry: mark('retry_requested', clear('confirmed')),
};

/**
 * Writes one staff request and answers the item after it. `UnknownTenantError` when the tenant does
 * not exist or is not active; `MoveStateError` when the state does not allow the request, also when
 * `confirm`, `cancel` or `retry` find no move.
 */
export async function requestMove(
  request: MoveRequest,
  { tenantId, typeId }: { tenantId: string; typeId: string },
  staffId: string,
  conn: SqlRunner = authDb('admin'),
): Promise<RecordTypeMoveItem> {
  const [row] = await conn.query<MoveRow & Row>(REQUEST_SQL[request], [
    tenantId,
    typeId,
    staffId,
    MOVE_REQUEST_STATES[request],
  ]);
  if (row) return moveItemOf(row);
  // Nothing was written; this read only chooses which refusal is told.
  const [active] = await conn.query(
    `select 1 from platform.tenants where id = $1::uuid and status = 'active'`,
    [tenantId],
  );
  throw active ? new MoveStateError(request) : new UnknownTenantError();
}
