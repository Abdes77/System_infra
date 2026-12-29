// The parts of the `recordTypeMoves` staff procedures that need no table (docs/design/part-33.md
// 4.2): which state allows which request, the list cursor and the mapping of a database row to the
// contract's item and settings.
import type {
  RecordTypeMoveItem,
  RecordTypeMoveSettings,
  RecordTypeMoveStateValue,
} from '@erp/api-contract-admin';
import { MICRO_TIME, microTimeExists } from '../keyset.ts';

export type MoveRequest = 'prepare' | 'confirm' | 'cancel' | 'retry';

/**
 * The states in which a row that exists accepts the request. `prepare` is also allowed when there
 * is no row.
 */
export const MOVE_REQUEST_STATES: Readonly<
  Record<MoveRequest, readonly RecordTypeMoveStateValue[]>
> = {
  prepare: ['cancelled', 'reverted'],
  confirm: ['ready'],
  cancel: ['requested', 'flagged', 'planned', 'created', 'copying', 'ready', 'failed'],
  retry: ['failed'],
};

// ---- the list cursor (the scheme of `fleet.ts`: base64url JSON, refused when not ours) ----

/** Where the list stopped: `u` updated_at to the microsecond, `t` tenant id, `y` type id. */
export interface MoveCursor {
  u: string;
  t: string;
  y: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

export const encodeMoveCursor = ({ u, t, y }: MoveCursor): string =>
  Buffer.from(JSON.stringify({ u, t, y }), 'utf8').toString('base64url');

/** The cursor of `recordTypeMoves.list`; null when it is not one this list wrote. */
export function decodeMoveCursor(text: string): MoveCursor | null {
  // Buffer skips characters outside the alphabet, so they are refused first.
  if (!BASE64URL.test(text)) return null;
  try {
    const c = JSON.parse(Buffer.from(text, 'base64url').toString('utf8')) as Partial<MoveCursor>;
    if (
      c &&
      typeof c === 'object' &&
      typeof c.u === 'string' &&
      MICRO_TIME.test(c.u) &&
      microTimeExists(c.u) &&
      isUuid(c.t) &&
      isUuid(c.y)
    ) {
      return { u: c.u, t: c.t, y: c.y };
    }
  } catch {}
  return null;
}

// ---- rows ----

type Time = Date | string;

/** A row of `platform.record_type_moves` with the tenant's name, as the driver answers it. */
export interface MoveRow {
  tenant_id: string;
  tenant_name: string;
  type_id: string;
  type_key: string | null;
  state: RecordTypeMoveStateValue;
  /** `bigint`, as are `copied` and `total`. */
  live_count: string | null;
  counted_at: Time | null;
  copied: string;
  total: string;
  ddl_pending: boolean;
  last_error: unknown;
  window_ms: number | null;
  moved_at: Time | null;
  cleaned_at: Time | null;
  requested_at: Time | null;
  confirmed_at: Time | null;
  cancel_requested_at: Time | null;
  retry_requested_at: Time | null;
  updated_at: Time;
}

/** The one row of `platform.record_type_move_settings`, as the driver answers it. */
export interface MoveSettingsRow {
  auto_switch: boolean;
  quiet_from: number;
  quiet_to: number;
  max_tables_per_database: number;
  updated_at: Time;
  updated_by: string | null;
}

const iso = (value: Time): string => new Date(value).toISOString();
const isoOrNull = (value: Time | null): string | null => (value === null ? null : iso(value));

const ERROR_CODE = /^[a-z][a-z_]{0,39}$/;

/**
 * The table only checks that `last_error` is an object, so a staff answer takes its code and its
 * ids when they are UUIDs, and nothing else of it: no tenant text may reach staff.
 */
function lastErrorOf(value: unknown): RecordTypeMoveItem['lastError'] {
  if (value === null) return null;
  let error = value;
  if (typeof error === 'string') {
    try {
      error = JSON.parse(error);
    } catch {}
  }
  const { code, recordId, fieldId } = (error && typeof error === 'object' ? error : {}) as Record<
    string,
    unknown
  >;
  if (typeof code !== 'string' || !ERROR_CODE.test(code)) return { code: 'unknown' };
  return {
    code,
    ...(isUuid(recordId) ? { recordId } : {}),
    ...(isUuid(fieldId) ? { fieldId } : {}),
  };
}

export const moveItemOf = (row: MoveRow): RecordTypeMoveItem => ({
  tenantId: row.tenant_id,
  tenantName: row.tenant_name,
  typeId: row.type_id,
  typeKey: row.type_key,
  state: row.state,
  liveCount: row.live_count === null ? null : Number(row.live_count),
  countedAt: isoOrNull(row.counted_at),
  copied: Number(row.copied),
  total: Number(row.total),
  ddlPending: row.ddl_pending,
  lastError: lastErrorOf(row.last_error),
  windowMs: row.window_ms,
  movedAt: isoOrNull(row.moved_at),
  cleanedAt: isoOrNull(row.cleaned_at),
  requestedAt: isoOrNull(row.requested_at),
  confirmedAt: isoOrNull(row.confirmed_at),
  cancelRequestedAt: isoOrNull(row.cancel_requested_at),
  retryRequestedAt: isoOrNull(row.retry_requested_at),
  updatedAt: iso(row.updated_at),
});

export const moveSettingsOf = (row: MoveSettingsRow): RecordTypeMoveSettings => ({
  autoSwitch: row.auto_switch,
  quietFrom: row.quiet_from,
  quietTo: row.quiet_to,
  maxTablesPerDatabase: row.max_tables_per_database,
  updatedAt: iso(row.updated_at),
  updatedBy: row.updated_by,
});
