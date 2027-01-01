// What a send of a queued command came to (docs/design/part-21.md 2.12, 4.1 `classify.ts`): one
// `SendOutcome` for whatever the send threw, so the replayer and the reference model never read a
// raw error. A send that resolves is `applied`; that is the replayer's, nothing is thrown.
import { endedWithoutAnswer, toDataError } from '../data/errors.ts';
import { OFFLINE_QUEUE_TEXT } from './texts.ts';
import type { QueueItem, QueueProblem, SendOutcome } from './types.ts';

/** Codes of a server that did not answer properly; the send is repeated. */
const RETRY_CODES: ReadonlySet<string> = new Set([
  'INTERNAL_SERVER_ERROR',
  'BAD_GATEWAY',
  'SERVICE_UNAVAILABLE',
  'GATEWAY_TIMEOUT',
]);
/** Codes that say "not now"; the item stays `pending` and is tried again later. */
const WAIT_CODES: ReadonlySet<string> = new Set([
  'TOO_MANY_REQUESTS',
  'RATE_LIMITED',
  'QUOTA_EXCEEDED',
  'TENANT_READ_ONLY',
  'TENANT_LOCKED',
]);

/** The HTTP status of an answer, when it has one (`toDataError` drops it). */
function statusOf(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : undefined;
}

/** Tells what a thrown value means for the item that was being sent. */
export function classify(error: unknown, item: QueueItem): SendOutcome {
  if (endedWithoutAnswer(error)) return { kind: 'retry' };
  const status = statusOf(error);
  const e = toDataError(error);
  const { code } = e;
  if ((status !== undefined && status >= 500) || RETRY_CODES.has(code)) return { kind: 'retry' };
  if (code === 'UNAUTHENTICATED') return { kind: 'auth' };
  // The sign-in is too old or too weak (TUI01S14b): the change waits for a better one.
  if (code === 'SIGNIN_REQUIRED') {
    const reason = (error as { data?: { reason?: unknown } } | null)?.data?.reason;
    return {
      kind: 'auth',
      problem: {
        code,
        message: OFFLINE_QUEUE_TEXT.signIn,
        ...(typeof reason === 'string' ? { reason } : {}),
      },
    };
  }
  if (code === 'REFRESH_REQUIRED') return { kind: 'refresh' };

  const problem: QueueProblem = {
    code,
    message: typeof error === 'string' && error !== '' ? error : e.message,
    ...(e.current ? { current: e.current } : {}),
    ...(e.fields ? { fields: e.fields } : {}),
    ...(e.reason ? { reason: e.reason } : {}),
    // What was refused of the change itself; a `QUERY_LIMIT` names an index, nothing of the change.
    ...(e.issues && code !== 'QUERY_LIMIT' ? { issues: e.issues } : {}),
  };
  if (status === 429 || WAIT_CODES.has(code)) return { kind: 'wait', problem };
  if (code === 'CONFLICT') {
    if (e.reason === 'referenced') return { kind: 'refused', problem };
    return e.current ? { kind: 'conflict', problem } : { kind: 'refused', problem };
  }
  if (
    code === 'VALIDATION' &&
    item.kind === 'create' &&
    e.issues?.some((i) => i.path === 'id' && i.code === 'id_taken')
  ) {
    return { kind: 'verify' };
  }
  return { kind: 'refused', problem };
}
