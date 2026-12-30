// What a refused or failed question says: the key under `builder:assist.error.`. Nothing of the
// error's own text is shown.

export type RefusalKey =
  | 'off'
  | 'forbidden'
  | 'pageGone'
  | 'dailyLimit'
  | 'quota'
  | 'notSetUp'
  | 'unavailable'
  | 'declined'
  | 'busy'
  | 'readOnly'
  | 'changed'
  | 'tooLong'
  | 'failed';

const BY_CODE: ReadonlyMap<unknown, RefusalKey> = new Map([
  ['NOT_FOUND', 'off'],
  ['FORBIDDEN', 'forbidden'],
  ['QUOTA_EXCEEDED', 'quota'],
  ['AI_DECLINED', 'declined'],
  ['RATE_LIMITED', 'busy'],
  ['TENANT_BUSY', 'busy'],
  ['SERVICE_UNAVAILABLE', 'busy'],
  ['TENANT_MOVING', 'busy'],
  // Only a write of records answers it, and `aiBuilder.propose` writes none; it passes by itself.
  ['RECORD_TYPE_MOVING', 'busy'],
  ['TENANT_READ_ONLY', 'readOnly'],
  ['TENANT_LOCKED', 'readOnly'],
  ['CONFLICT', 'changed'],
]);

/** The refusals the server names as `VALIDATION` with one issue: `path` and `code`. */
const BY_ISSUE: ReadonlyMap<string, RefusalKey> = new Map([
  ['feature feature_off', 'off'],
  ['focus not_allowed', 'forbidden'],
  ['pageId not_found', 'pageGone'],
  ['aiRequests daily_limit', 'dailyLimit'],
]);

interface Refusal {
  code?: unknown;
  status?: unknown;
  name?: unknown;
  data?: { reason?: unknown; issues?: unknown } | null;
}

export function refusalKey(error: unknown): RefusalKey {
  const e = (typeof error === 'object' && error !== null ? error : {}) as Refusal;
  if (e.code === 'VALIDATION') {
    const issues: unknown[] = Array.isArray(e.data?.issues) ? e.data.issues : [];
    for (const issue of issues) {
      const { path, code } = (issue ?? {}) as { path?: unknown; code?: unknown };
      if (typeof path !== 'string' || typeof code !== 'string') continue;
      const key = BY_ISSUE.get(`${path} ${code}`);
      if (key) return key;
    }
    return 'failed';
  }
  if (e.code === 'AI_UNAVAILABLE') {
    if (e.data?.reason === 'route') return 'notSetUp';
    return e.data?.reason === 'provider' ? 'unavailable' : 'failed';
  }
  const byCode = BY_CODE.get(e.code);
  if (byCode) return byCode;
  if (e.status === 502 || e.status === 504) return 'tooLong';
  // No answer at all: `fetch` rejects with a `TypeError`, a given-up request with these names.
  const unanswered =
    e.status === undefined &&
    (error instanceof TypeError || e.name === 'AbortError' || e.name === 'TimeoutError');
  return unanswered ? 'tooLong' : 'failed';
}
