// The error of a data call as a block sees it: the API error code and message, and on
// `CONFLICT` the server's current row and, when it names them, the clashing `fields` and the
// `reason`, and on `VALIDATION` the `path`, `code` and `ruleId` of its issues; on `QUERY_LIMIT` its
// own code and field as the one issue (docs/ARCHITECTURE.md section 9 and 10; design part 03
// section 4.9; design part 10 section 4.2).
import type { BlockDataError } from '@erp/blocks';
import type { RecordRow } from '@erp/records/model';

type Issues = NonNullable<BlockDataError['issues']>;

/** A `BlockDataError` that is also an `Error`, so it can be thrown and rejected with. */
export class RuntimeDataError extends Error implements BlockDataError {
  readonly code: string;
  readonly current?: RecordRow;
  readonly fields?: string[];
  readonly reason?: string;
  readonly issues?: Issues;
  constructor(
    code: string,
    message: string,
    current?: RecordRow,
    detail: { fields?: string[]; reason?: string; issues?: Issues } = {},
  ) {
    super(message);
    this.name = 'RuntimeDataError';
    this.code = code;
    if (current) this.current = current;
    if (detail.fields) this.fields = detail.fields;
    if (detail.reason) this.reason = detail.reason;
    if (detail.issues) this.issues = detail.issues;
  }
}

/** The code of a read that neither the server nor this device could answer (part 21). */
export const OFFLINE_CODE = 'OFFLINE';

/**
 * Not available offline (docs/design/part-21.md 2.13): the server gave no answer and nothing on
 * this device may answer instead. As with the queue's own errors, the message is the stable code
 * and the text a view shows is the catalog key `textKey`.
 */
export class OfflineError extends RuntimeDataError {
  readonly textKey = 'offline:errors.unavailable';
  constructor() {
    super(OFFLINE_CODE, OFFLINE_CODE);
    this.name = 'OfflineError';
  }
}

/** The error code of an API answer, when it is one of ours. */
export function errorCodeOf(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
}

/** Turns whatever a call threw (an oRPC error, a network failure) into a `RuntimeDataError`. */
export function toDataError(error: unknown): RuntimeDataError {
  if (error instanceof RuntimeDataError) return error;
  const code = errorCodeOf(error) ?? 'UNKNOWN';
  const message =
    typeof (error as { message?: unknown } | null)?.message === 'string'
      ? (error as { message: string }).message
      : 'Request failed';
  const data = (error as { data?: unknown } | null)?.data;
  const conflict =
    code === 'CONFLICT' && data && typeof data === 'object'
      ? (data as { current?: RecordRow; fields?: unknown; reason?: unknown })
      : undefined;
  const fields =
    Array.isArray(conflict?.fields) && conflict.fields.every((f) => typeof f === 'string')
      ? (conflict.fields as string[])
      : undefined;
  const reason = typeof conflict?.reason === 'string' ? conflict.reason : undefined;
  const issues =
    code === 'VALIDATION' ? issuesOf(data) : code === 'QUERY_LIMIT' ? limitIssue(data) : undefined;
  return new RuntimeDataError(code, message, conflict?.current, {
    ...(fields ? { fields } : {}),
    ...(reason ? { reason } : {}),
    ...(issues ? { issues } : {}),
  });
}

/**
 * The `path` and `code` of each issue of a `VALIDATION` answer, and the `ruleId` of a rule that
 * did not hold; nothing else of them is kept.
 */
function issuesOf(data: unknown): Issues | undefined {
  const raw = (data as { issues?: unknown } | null | undefined)?.issues;
  if (!Array.isArray(raw)) return undefined;
  const issues = raw.flatMap((issue: unknown) => {
    const { path, code, ruleId } = (issue ?? {}) as Record<string, unknown>;
    if (typeof path !== 'string' || typeof code !== 'string') return [];
    return [{ path, code, ...(typeof ruleId === 'string' ? { ruleId } : {}) }];
  });
  return issues.length > 0 ? issues : undefined;
}

/** Why a `QUERY_LIMIT` was refused: its `code`, at the field it names (`''` when it names none). */
function limitIssue(data: unknown): { path: string; code: string }[] | undefined {
  const { code, field } = (data ?? {}) as { code?: unknown; field?: unknown };
  if (typeof code !== 'string') return undefined;
  return [{ path: typeof field === 'string' ? field : '', code }];
}

/**
 * True when the server cannot go on from the `cursor` it was given: it says nothing of the rows
 * that were read before. A release may change what a cursor holds while a list is open.
 */
export const isInvalidCursor = (error: unknown): boolean =>
  toDataError(error).issues?.some((issue) => issue.code === 'invalid_cursor') ?? false;

/** The connection was switched off or removed: the server then withholds the rows it kept as well. */
const CONNECTION_STOPPED = new Set(['connection_disabled', 'connection_missing']);

/**
 * True when a data source gave no rows this time (`dataSources.rows`), though the user may have
 * them: the server judged that before, so it says nothing of the rows that were read earlier.
 */
export const isOutsideFailure = (error: unknown): boolean =>
  toDataError(error).issues?.every(
    ({ path, code }) => path === 'dataSource' && !CONNECTION_STOPPED.has(code),
  ) ?? false;

const NO_ANSWER_NAMES = new Set(['AbortError', 'TimeoutError', 'NetworkError']);

/**
 * True when the request ended without an HTTP answer: `fetch` rejects with a `TypeError` on a
 * network failure and with an `AbortError` (or `TimeoutError`) on an abort. An API error (it has a
 * `code` or a `status`) is an answer and is never repeated.
 */
export function endedWithoutAnswer(error: unknown): boolean {
  if (error === null || typeof error !== 'object') return false;
  const e = error as { code?: unknown; status?: unknown; name?: unknown };
  if (typeof e.code === 'string' || typeof e.status === 'number') return false;
  return error instanceof TypeError || (typeof e.name === 'string' && NO_ANSWER_NAMES.has(e.name));
}
