// The error of a data call as a block sees it: the API error code and message, and on
// `CONFLICT` the server's current row (docs/ARCHITECTURE.md section 9 and 10).
import type { BlockDataError } from '@erp/blocks';
import type { RecordRow } from '@erp/records/model';

/** A `BlockDataError` that is also an `Error`, so it can be thrown and rejected with. */
export class RuntimeDataError extends Error implements BlockDataError {
  readonly code: string;
  readonly current?: RecordRow;
  constructor(code: string, message: string, current?: RecordRow) {
    super(message);
    this.name = 'RuntimeDataError';
    this.code = code;
    if (current) this.current = current;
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
  const current =
    code === 'CONFLICT' && data && typeof data === 'object'
      ? (data as { current?: RecordRow }).current
      : undefined;
  return new RuntimeDataError(code, message, current);
}
