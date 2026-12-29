// What a thrown send answer means for a queued command (T21AS04, docs/design/part-21.md 2.12).
// One table: a row per line of the design table, each as an oRPC-shaped error and, where the code
// reaches the client that way, as a `RuntimeDataError`.
import type { RecordRow } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { classify, type QueueItem, RuntimeDataError, type SendOutcome } from '../../src/index.ts';

const current: RecordRow = {
  id: 'r',
  typeId: 'deal',
  ownerId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  createdBy: 'u',
  updatedAt: '2026-01-02T00:00:00.000Z',
  updatedBy: 'other',
  version: 5,
  values: { a: 'theirs' },
};

function item(kind: QueueItem['kind']): QueueItem {
  return {
    seq: 1,
    commandId: 'c1',
    kind,
    typeId: 'deal',
    recordId: 'r',
    base: kind === 'create' ? null : 4,
    after: null,
    values: kind === 'remove' ? null : { a: 'mine' },
    madeAt: '2026-12-17T12:00:00.000Z',
    tenantId: 'ten',
    userId: 'u',
    state: 'sending',
    attempts: 0,
    nextAttemptAt: null,
    problem: null,
  };
}

/** An API answer as oRPC delivers it: an `Error` with `code`, `status` and `data`. */
const orpc = (code: string, status: number, data?: unknown, message = `${code} message`) =>
  Object.assign(new Error(message), { code, status, defined: true, data });
const idTaken = { issues: [{ path: 'id', code: 'id_taken' }] };
const idTakenIssues = [{ path: 'id', code: 'id_taken' }];
const titleIssues = [{ path: 'title', code: 'required' }];

const create = item('create');
const update = item('update');

type Row = [string, unknown, QueueItem, SendOutcome];
const rows: Row[] = [
  // retry: no answer
  ['a failed fetch (TypeError)', new TypeError('Failed to fetch'), update, { kind: 'retry' }],
  ['an AbortError', new DOMException('aborted', 'AbortError'), update, { kind: 'retry' }],
  [
    'a TimeoutError',
    Object.assign(new Error('slow'), { name: 'TimeoutError' }),
    update,
    { kind: 'retry' },
  ],
  [
    'a NetworkError',
    Object.assign(new Error('down'), { name: 'NetworkError' }),
    update,
    { kind: 'retry' },
  ],
  // retry: 5xx
  [
    'a 503 on a TypeError',
    Object.assign(new TypeError('bad gateway'), { status: 503 }),
    update,
    { kind: 'retry' },
  ],
  [
    'status 500 without a code',
    Object.assign(new Error('x'), { status: 500 }),
    update,
    { kind: 'retry' },
  ],
  ['INTERNAL_SERVER_ERROR (oRPC)', orpc('INTERNAL_SERVER_ERROR', 500), update, { kind: 'retry' }],
  ['BAD_GATEWAY (oRPC)', orpc('BAD_GATEWAY', 502), update, { kind: 'retry' }],
  ['SERVICE_UNAVAILABLE (oRPC)', orpc('SERVICE_UNAVAILABLE', 503), update, { kind: 'retry' }],
  ['GATEWAY_TIMEOUT (oRPC)', orpc('GATEWAY_TIMEOUT', 504), update, { kind: 'retry' }],
  [
    'INTERNAL_SERVER_ERROR (RuntimeDataError)',
    new RuntimeDataError('INTERNAL_SERVER_ERROR', 'boom'),
    update,
    { kind: 'retry' },
  ],
  // auth, refresh
  ['UNAUTHENTICATED (oRPC)', orpc('UNAUTHENTICATED', 401), update, { kind: 'auth' }],
  ...['fresh', 'second-factor'].map((reason): Row => {
    const message = 'offlineQueue:reasons.signIn';
    return [
      `SIGNIN_REQUIRED, ${reason}`,
      orpc('SIGNIN_REQUIRED', 403, { reason }),
      update,
      { kind: 'auth', problem: { code: 'SIGNIN_REQUIRED', message, reason } },
    ];
  }),
  [
    'UNAUTHENTICATED (RuntimeDataError)',
    new RuntimeDataError('UNAUTHENTICATED', 'Sign-in required'),
    update,
    { kind: 'auth' },
  ],
  [
    'REFRESH_REQUIRED (oRPC)',
    orpc('REFRESH_REQUIRED', 409, { minBuild: 'b2' }),
    update,
    { kind: 'refresh' },
  ],
  [
    'REFRESH_REQUIRED (RuntimeDataError)',
    new RuntimeDataError('REFRESH_REQUIRED', 'Reload required'),
    update,
    { kind: 'refresh' },
  ],
  // wait
  [
    'TOO_MANY_REQUESTS (main\u2019s 429 answer)',
    orpc('TOO_MANY_REQUESTS', 429, undefined, 'Too many requests'),
    update,
    {
      kind: 'wait',
      problem: { code: 'TOO_MANY_REQUESTS', message: 'Too many requests' },
    },
  ],
  [
    'status 429 without a known code',
    Object.assign(new Error('Slow down'), { code: 'SOMETHING', status: 429 }),
    update,
    { kind: 'wait', problem: { code: 'SOMETHING', message: 'Slow down' } },
  ],
  [
    'RATE_LIMITED (oRPC)',
    orpc('RATE_LIMITED', 429, undefined, 'Rate limited'),
    update,
    { kind: 'wait', problem: { code: 'RATE_LIMITED', message: 'Rate limited' } },
  ],
  [
    'RATE_LIMITED (RuntimeDataError)',
    new RuntimeDataError('RATE_LIMITED', 'Rate limited'),
    update,
    { kind: 'wait', problem: { code: 'RATE_LIMITED', message: 'Rate limited' } },
  ],
  [
    'QUOTA_EXCEEDED (oRPC)',
    orpc('QUOTA_EXCEEDED', 402, undefined, 'Quota used'),
    update,
    { kind: 'wait', problem: { code: 'QUOTA_EXCEEDED', message: 'Quota used' } },
  ],
  [
    'TENANT_READ_ONLY (oRPC)',
    orpc('TENANT_READ_ONLY', 402, undefined, 'Read-only'),
    update,
    { kind: 'wait', problem: { code: 'TENANT_READ_ONLY', message: 'Read-only' } },
  ],
  [
    'TENANT_READ_ONLY (RuntimeDataError)',
    new RuntimeDataError('TENANT_READ_ONLY', 'Read-only'),
    update,
    { kind: 'wait', problem: { code: 'TENANT_READ_ONLY', message: 'Read-only' } },
  ],
  [
    'TENANT_LOCKED (oRPC)',
    orpc('TENANT_LOCKED', 402, undefined, 'Locked'),
    update,
    { kind: 'wait', problem: { code: 'TENANT_LOCKED', message: 'Locked' } },
  ],
  [
    'TENANT_LOCKED (RuntimeDataError)',
    new RuntimeDataError('TENANT_LOCKED', 'Locked'),
    update,
    { kind: 'wait', problem: { code: 'TENANT_LOCKED', message: 'Locked' } },
  ],
  // CONFLICT
  [
    'CONFLICT with reason referenced (oRPC)',
    orpc('CONFLICT', 409, { reason: 'referenced' }, 'In use'),
    update,
    { kind: 'refused', problem: { code: 'CONFLICT', message: 'In use', reason: 'referenced' } },
  ],
  [
    'CONFLICT with reason referenced and a current row',
    orpc('CONFLICT', 409, { reason: 'referenced', current }, 'In use'),
    update,
    {
      kind: 'refused',
      problem: { code: 'CONFLICT', message: 'In use', current, reason: 'referenced' },
    },
  ],
  [
    'CONFLICT with reason referenced (RuntimeDataError)',
    new RuntimeDataError('CONFLICT', 'In use', undefined, { reason: 'referenced' }),
    update,
    { kind: 'refused', problem: { code: 'CONFLICT', message: 'In use', reason: 'referenced' } },
  ],
  [
    'CONFLICT with current (oRPC)',
    orpc('CONFLICT', 409, { current }, 'Changed by someone else'),
    update,
    {
      kind: 'conflict',
      problem: { code: 'CONFLICT', message: 'Changed by someone else', current },
    },
  ],
  [
    'CONFLICT with current and fields (oRPC)',
    orpc('CONFLICT', 409, { current, fields: ['a', 'b'] }, 'Changed by someone else'),
    update,
    {
      kind: 'conflict',
      problem: {
        code: 'CONFLICT',
        message: 'Changed by someone else',
        current,
        fields: ['a', 'b'],
      },
    },
  ],
  [
    'CONFLICT with current and fields (RuntimeDataError)',
    new RuntimeDataError('CONFLICT', 'Changed by someone else', current, { fields: ['a'] }),
    update,
    {
      kind: 'conflict',
      problem: { code: 'CONFLICT', message: 'Changed by someone else', current, fields: ['a'] },
    },
  ],
  [
    'CONFLICT without current (oRPC)',
    orpc('CONFLICT', 409, undefined, 'Clash'),
    update,
    { kind: 'refused', problem: { code: 'CONFLICT', message: 'Clash' } },
  ],
  [
    'CONFLICT without current (RuntimeDataError)',
    new RuntimeDataError('CONFLICT', 'Clash'),
    update,
    { kind: 'refused', problem: { code: 'CONFLICT', message: 'Clash' } },
  ],
  // VALIDATION
  [
    'VALIDATION id_taken on a create (oRPC)',
    orpc('VALIDATION', 422, idTaken),
    create,
    { kind: 'verify' },
  ],
  [
    'VALIDATION id_taken on a create (RuntimeDataError)',
    new RuntimeDataError('VALIDATION', 'Invalid input', undefined, { issues: idTakenIssues }),
    create,
    { kind: 'verify' },
  ],
  [
    'VALIDATION id_taken among other issues on a create',
    orpc('VALIDATION', 422, { issues: [...titleIssues, ...idTakenIssues] }),
    create,
    { kind: 'verify' },
  ],
  [
    'VALIDATION id_taken on an update',
    orpc('VALIDATION', 422, idTaken, 'Invalid input'),
    update,
    {
      kind: 'refused',
      problem: { code: 'VALIDATION', message: 'Invalid input', issues: idTakenIssues },
    },
  ],
  [
    'VALIDATION id_taken on a remove',
    orpc('VALIDATION', 422, idTaken, 'Invalid input'),
    item('remove'),
    {
      kind: 'refused',
      problem: { code: 'VALIDATION', message: 'Invalid input', issues: idTakenIssues },
    },
  ],
  [
    'VALIDATION with other issues on a create (oRPC)',
    orpc('VALIDATION', 422, { issues: titleIssues }, 'Invalid input'),
    create,
    {
      kind: 'refused',
      problem: { code: 'VALIDATION', message: 'Invalid input', issues: titleIssues },
    },
  ],
  [
    'VALIDATION with other issues (RuntimeDataError)',
    new RuntimeDataError('VALIDATION', 'Invalid input', undefined, { issues: titleIssues }),
    update,
    {
      kind: 'refused',
      problem: { code: 'VALIDATION', message: 'Invalid input', issues: titleIssues },
    },
  ],
  [
    'VALIDATION without issues',
    orpc('VALIDATION', 422, undefined, 'Invalid input'),
    create,
    { kind: 'refused', problem: { code: 'VALIDATION', message: 'Invalid input' } },
  ],
  // refused
  [
    'FORBIDDEN (oRPC)',
    orpc('FORBIDDEN', 403, undefined, 'Not allowed'),
    update,
    { kind: 'refused', problem: { code: 'FORBIDDEN', message: 'Not allowed' } },
  ],
  [
    'FORBIDDEN (RuntimeDataError)',
    new RuntimeDataError('FORBIDDEN', 'Not allowed'),
    update,
    { kind: 'refused', problem: { code: 'FORBIDDEN', message: 'Not allowed' } },
  ],
  [
    'NOT_FOUND (oRPC)',
    orpc('NOT_FOUND', 404, undefined, 'Not found'),
    update,
    { kind: 'refused', problem: { code: 'NOT_FOUND', message: 'Not found' } },
  ],
  [
    'SEAT_LIMIT (oRPC)',
    orpc('SEAT_LIMIT', 402, { used: 5, limit: 5 }, 'No seat left'),
    create,
    { kind: 'refused', problem: { code: 'SEAT_LIMIT', message: 'No seat left' } },
  ],
  [
    'QUERY_LIMIT (oRPC)',
    orpc('QUERY_LIMIT', 422, { code: 'QUERY_TOO_SLOW', typeId: 'deal' }, 'Needs an index'),
    update,
    { kind: 'refused', problem: { code: 'QUERY_LIMIT', message: 'Needs an index' } },
  ],
  [
    'an unlisted code with an answer',
    orpc('BAD_REQUEST', 400, undefined, 'Bad request'),
    update,
    { kind: 'refused', problem: { code: 'BAD_REQUEST', message: 'Bad request' } },
  ],
  // anything else: a bug in the caller, never silently retried
  [
    'a plain Error',
    new Error('boom'),
    update,
    { kind: 'refused', problem: { code: 'UNKNOWN', message: 'boom' } },
  ],
  [
    'a thrown string',
    'oops',
    update,
    { kind: 'refused', problem: { code: 'UNKNOWN', message: 'oops' } },
  ],
  [
    'undefined',
    undefined,
    update,
    { kind: 'refused', problem: { code: 'UNKNOWN', message: 'Request failed' } },
  ],
  [
    'an answer status 400 without a code',
    Object.assign(new Error('Nope'), { status: 400 }),
    update,
    { kind: 'refused', problem: { code: 'UNKNOWN', message: 'Nope' } },
  ],
];

describe('classify', () => {
  it.each(rows)('%s', (_name, thrown, queued, expected) => {
    expect(classify(thrown, queued)).toStrictEqual(expected);
  });

  it('never turns a lost answer into a refusal', () => {
    for (const lost of [
      new TypeError('Failed to fetch'),
      new DOMException('aborted', 'AbortError'),
    ]) {
      for (const kind of ['create', 'update', 'remove'] as const) {
        expect(classify(lost, item(kind)).kind).toBe('retry');
      }
    }
  });
});
