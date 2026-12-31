// What a page reads from a refused call (`@erp/ui/problem`). A page chooses a text of ours by the
// code, the reason or the issue of the answer; the server's own message is never shown. Pure: no
// React, and not exported from `@erp/ui` itself.

/** The error code of an API answer, when it is one of ours. */
export function errorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
}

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

/**
 * What a page says to a refused call: `CODE:reason`, `CODE:<issue code>` or `CODE` to the key of
 * its text.
 */
export type ProblemMap = Readonly<Record<string, string>>;

export interface Problem {
  /** The key of the text: the line of the map, or the fallback. */
  key: string;
  /** The numbers and strings at the top of the error's data, for the places in the text. */
  values?: Record<string, string | number>;
  /** Where the issue is that gave the key. */
  path?: string;
}

function valuesOf(data: unknown): Problem['values'] {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return undefined;
  const values = Object.entries(data).filter(
    (entry): entry is [string, string | number] =>
      typeof entry[1] === 'string' || typeof entry[1] === 'number',
  );
  return values.length > 0 ? Object.fromEntries(values) : undefined;
}

/**
 * The key of our text for a refused call. The map is asked for `CODE:reason`, then for
 * `CODE:<issue code>` (the first issue that has a line), then for `CODE`; without a line it is
 * `fallback`. Any value may be handed in: what is no refusal of ours gives the fallback.
 */
export function problemOf(error: unknown, map: ProblemMap, fallback = 'generic'): Problem {
  const values = valuesOf(dataOf(error));
  const problem = (key: string, path?: unknown): Problem => ({
    key,
    ...(values ? { values } : {}),
    ...(typeof path === 'string' ? { path } : {}),
  });
  const line = (name: string) => (Object.hasOwn(map, name) ? map[name] : undefined);

  const code = errorCode(error);
  if (code === undefined) return problem(fallback);
  const reason = dataOf(error)?.reason;
  const byReason = typeof reason === 'string' ? line(`${code}:${reason}`) : undefined;
  if (byReason !== undefined) return problem(byReason);
  for (const issue of issuesOf(error)) {
    const byIssue = line(`${code}:${issue.code}`);
    if (byIssue !== undefined) return problem(byIssue, issue.path);
  }
  return problem(line(code) ?? fallback);
}
