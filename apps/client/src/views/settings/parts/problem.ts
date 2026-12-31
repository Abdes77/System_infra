// What the settings pages read from a refused call. The pages choose a text of ours by the code
// (and the path); the server's own message is never shown.
import { errorCode } from '../../../api';

export type Issue = { path: string; code: string; message?: string };

const dataOf = (error: unknown) =>
  (error as { data?: { issues?: unknown; reason?: unknown } } | null)?.data;

/** The issues of a `VALIDATION` answer; none for any other error. */
export function issuesOf(error: unknown): Issue[] {
  if (errorCode(error) !== 'VALIDATION') return [];
  const issues = dataOf(error)?.issues;
  return Array.isArray(issues)
    ? (issues as Issue[]).filter((i) => typeof i?.code === 'string')
    : [];
}

/** The reason of a `CONFLICT` answer (`version`, `code_taken`); `undefined` for any other error. */
export function conflictReason(error: unknown): string | undefined {
  if (errorCode(error) !== 'CONFLICT') return undefined;
  const reason = dataOf(error)?.reason;
  return typeof reason === 'string' ? reason : undefined;
}
