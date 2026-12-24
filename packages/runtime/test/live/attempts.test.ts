// One id per unchanged input, and which failures leave open whether a write took effect
// (spec fact 13), for the inbox and the meetings.
import { describe, expect, it } from 'vitest';
import {
  type Attempt,
  asked,
  attemptFor,
  noAnswer,
  toRefusal,
} from '../../src/data/live/attempts.ts';
import { RuntimeDataError } from '../../src/index.ts';
import { FakeApiError } from '../data/helpers.tsx';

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
