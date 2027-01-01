// One id per unchanged input, and which failures leave open whether a write took effect
// (spec fact 13), for the inbox and the meetings.
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Attempt,
  asked,
  attemptFor,
  noAnswer,
  once,
  repeated,
  toRefusal,
} from '../../src/data/live/attempts.ts';
import { RuntimeDataError } from '../../src/index.ts';
import { deferred, FakeApiError } from '../data/helpers.tsx';

/** The refusals that name their cause (spec fact 13), written out apart from the code. */
const NAMED = [
  'VALIDATION',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'UNAUTHENTICATED',
  'SIGNIN_REQUIRED',
  'TENANT_LOCKED',
  'TENANT_READ_ONLY',
  'RATE_LIMITED',
  'QUOTA_EXCEEDED',
  'NETWORK_NOT_ALLOWED',
  'REFRESH_REQUIRED',
];

describe('noAnswer', () => {
  it.each(NAMED)('%s is a refusal: nothing was done', (code) => {
    expect(noAnswer(new FakeApiError(code))).toBe(false);
    expect(noAnswer(toRefusal(new FakeApiError(code)))).toBe(false);
    expect(toRefusal(new FakeApiError(code)).noAnswer).toBe(false);
  });

  it.each([
    ['TENANT_BUSY', new FakeApiError('TENANT_BUSY')],
    ['SERVICE_UNAVAILABLE', new FakeApiError('SERVICE_UNAVAILABLE')],
    ['TENANT_MOVING', new FakeApiError('TENANT_MOVING')],
    ['an unknown code', new FakeApiError('SOMETHING_NEW')],
    ['a 500', new FakeApiError('INTERNAL_SERVER_ERROR')],
    ['a 5xx without a code of ours', Object.assign(new Error('Bad gateway'), { status: 502 })],
    ['a network failure', new TypeError('Failed to fetch')],
    ['an abort', new DOMException('aborted', 'AbortError')],
    ['a time-out', new DOMException('timed out', 'TimeoutError')],
    ['nothing at all', undefined],
  ])('%s is not known', (_name, error) => {
    expect(noAnswer(error)).toBe(true);
    expect(toRefusal(error).noAnswer).toBe(true);
  });
});

describe('toRefusal', () => {
  it('names the first issue, else the reason, else the code', () => {
    const issues = [
      { path: 'text', code: 'inbox_window_closed' },
      { path: 'text', code: 'too_long' },
    ];
    expect(toRefusal(new FakeApiError('VALIDATION', { issues }))).toMatchObject({
      code: 'VALIDATION',
      refusal: 'inbox_window_closed',
      issues,
    });
    expect(toRefusal(new FakeApiError('CONFLICT', { reason: 'draft' }))).toMatchObject({
      code: 'CONFLICT',
      refusal: 'draft',
    });
    expect(toRefusal(new FakeApiError('FORBIDDEN')).refusal).toBe('FORBIDDEN');
    expect(toRefusal(new TypeError('Failed to fetch')).refusal).toBe('UNKNOWN');
    // Its issue says which index is missing; the texts of the inbox and the meetings know its code.
    const limit = { code: 'FILTER_NOT_INDEXED', typeId: 't', field: 'f' };
    expect(toRefusal(new FakeApiError('QUERY_LIMIT', limit)).refusal).toBe('QUERY_LIMIT');
  });

  it('keeps the current row of a conflict, and is an Error to throw', () => {
    const current = { id: 'a', version: 3 };
    const refusal = toRefusal(new FakeApiError('CONFLICT', { current }));
    expect(refusal).toBeInstanceOf(RuntimeDataError);
    expect(refusal.current).toEqual(current);
    expect(toRefusal(refusal)).toBe(refusal);
  });

  it('is what `asked` rejects with', async () => {
    await expect(asked(async () => 7)).resolves.toBe(7);
    await expect(
      asked(async () => {
        throw new FakeApiError('NOT_FOUND');
      }),
    ).rejects.toMatchObject({ refusal: 'NOT_FOUND', noAnswer: false });
  });
});

describe('attemptFor', () => {
  interface Input {
    conversationId: string;
    text?: string | undefined;
    params?: Record<string, string>;
  }
  const input: Input = { conversationId: 'c1', text: 'Hello', params: { a: '1', b: '2' } };
  const id = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

  it('gives the same id for the unchanged input of an attempt without an answer', () => {
    const first = attemptFor<Input>(undefined, input);
    expect(first).toEqual({ commandId: expect.stringMatching(id), input });
    const same: Input = { params: { b: '2', a: '1' }, text: 'Hello', conversationId: 'c1' };
    expect(attemptFor<Input>(first, same)).toBe(first);
  });

  it('gives a new id for any change of the input', () => {
    const first = attemptFor<Input>(undefined, input);
    const changes: Input[] = [
      { ...input, text: 'Hello ' },
      { ...input, conversationId: 'c2' },
      { ...input, params: { a: '1', b: '3' } },
      { conversationId: 'c1', text: 'Hello' },
    ];
    const ids = changes.map((changed) => {
      const next: Attempt<Input> = attemptFor(first, changed);
      expect(next.input).toEqual(changed);
      return next.commandId;
    });
    expect(new Set([first.commandId, ...ids]).size).toBe(5);
  });

  it('gives a new id once the attempt was answered and forgotten', () => {
    const first = attemptFor<Input>(undefined, input);
    expect(attemptFor<Input>(undefined, input).commandId).not.toBe(first.commandId);
  });
});

describe('repeated', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const busy = () => new FakeApiError('TENANT_BUSY');

  it('calls again after 500 ms and after 1 s, then gives up', async () => {
    const call = vi.fn(async () => {
      throw busy();
    });
    const result = repeated(call, () => true).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(499);
    expect(call).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(call).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(call).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(call).toHaveBeenCalledTimes(3);
    expect(await result).toMatchObject({ refusal: 'TENANT_BUSY', noAnswer: true });
  });

  it('gives the answer of a later call, and ends at a refusal', async () => {
    const answers = vi.fn<() => Promise<number>>().mockRejectedValueOnce(busy());
    answers.mockResolvedValueOnce(7);
    const seven = repeated(answers, () => true);
    await vi.advanceTimersByTimeAsync(500);
    expect(await seven).toBe(7);

    const refused = vi.fn(async () => {
      throw new FakeApiError('FORBIDDEN');
    });
    await expect(repeated(refused, () => true)).rejects.toMatchObject({ refusal: 'FORBIDDEN' });
    expect(refused).toHaveBeenCalledTimes(1);
  });

  it('makes no further call once it is told so, also while it waits', async () => {
    let goesOn = true;
    const call = vi.fn(async () => {
      throw busy();
    });
    const result = repeated(call, () => goesOn).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(100);
    goesOn = false;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(call).toHaveBeenCalledTimes(1);
    expect(await result).toMatchObject({ noAnswer: true });
  });
});

describe('once', () => {
  it('gives a run that has not ended to the second press, per client and name', async () => {
    const [client, other] = [new QueryClient(), new QueryClient()];
    const answer = deferred<number>();
    const run = vi.fn(() => answer.promise);
    const first = once(client, 'a', run);
    expect(once(client, 'a', run)).toBe(first);
    void once(client, 'b', run);
    void once(other, 'a', run);
    expect(run).toHaveBeenCalledTimes(3);
    answer.resolve(1);
    expect(await first).toBe(1);
    await once(client, 'a', run);
    expect(run).toHaveBeenCalledTimes(4);
  });

  it('forgets a run that failed', async () => {
    const client = new QueryClient();
    const fail = async () => {
      throw new FakeApiError('FORBIDDEN');
    };
    await expect(once(client, 'a', fail)).rejects.toThrow();
    await expect(once(client, 'a', async () => 2)).resolves.toBe(2);
  });
});
