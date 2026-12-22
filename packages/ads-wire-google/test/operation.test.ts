import { describe, expect, it, vi } from 'vitest';
import { type OperationParts, operation } from '../src/operation.ts';
import { textAt } from '../src/read.ts';
import { refusal } from '../src/refuse.ts';
import { search } from '../src/request.ts';
import type { WireContext, WireResponse } from '../src/wire.ts';

const CTX: WireContext = {
  accountId: '1234567890',
  managerId: null,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: null,
  now: '2026-12-21T15:00:00.000Z',
};
type Input = { name: string };
type Output = { id: string };

/** A made-up operation: `bad` breaks the contract, `never` is refused. */
const PARTS: OperationParts<Input, Output> = {
  effect: 'change',
  check(_ctx, input) {
    if (input.name === 'bad') throw new TypeError('name is not valid');
  },
  refuse: (_ctx, input) =>
    input.name === 'never' ? refusal('not_supported', 'name', 'Google has no such thing.') : null,
  build: (ctx, input) => search(ctx, input.name),
  read: (_ctx, _input, json) => ({ ok: true, value: { id: textAt(json, 'id') } }),
};
const made = operation(PARTS);
const input = { name: 'good' };

function response(status: number, body: unknown): WireResponse {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return { status, headers: {}, body: new TextEncoder().encode(text) };
}
const unknown = (message: string) => ({
  ok: false,
  error: {
    class: 'unknown',
    code: 'unreadable_answer',
    message,
    retryAfterMs: null,
    field: null,
    outcome: 'unknown',
  },
});

describe('operation', () => {
  it('has the effect and members of a WireOperation', () => {
    expect(Object.keys(made).sort()).toEqual(['build', 'effect', 'parse']);
    expect(made.effect).toBe('change');
  });

  it('builds the request and reads the answer', () => {
    expect(made.build(CTX, input)).toEqual(search(CTX, 'good'));
    expect(made.parse(CTX, input, response(200, { id: '5' }))).toEqual({
      ok: true,
      value: { id: '5' },
    });
    const { effect, build, read } = PARTS;
    const plain = operation({ effect, build, read });
    expect(plain.build(CTX, { name: 'never' })).toEqual(search(CTX, 'never'));
  });

  it('gives an error that read finds in a 2xx answer', () => {
    const answer = unknown('A part failed.') as never;
    expect(operation({ ...PARTS, read: () => answer }).parse(CTX, input, response(200, {}))).toBe(
      answer,
    );
  });

  it('check throws in build and never in parse', () => {
    expect(() => made.build(CTX, { name: 'bad' })).toThrow(new TypeError('name is not valid'));
    expect(made.parse(CTX, { name: 'bad' }, response(200, { id: '5' }))).toEqual(
      unknown('The answer of Google cannot be read.'),
    );
  });

  it('checks before it refuses', () => {
    const refuse = vi.fn(() => null);
    const both = operation({ ...PARTS, refuse });
    expect(() => both.build(CTX, { name: 'bad' })).toThrow(TypeError);
    expect(refuse).not.toHaveBeenCalled();
  });

  it('a refusal reads one row and answers the same whatever came back', () => {
    const never = { name: 'never' };
    const query = 'SELECT customer.id FROM customer LIMIT 1';
    expect(made.build(CTX, never)).toEqual(search(CTX, query));
    const managed = operation({ ...PARTS, manager: true });
    expect(managed.build(CTX, never)).toEqual(search(CTX, query, { manager: true }));
    for (const got of [response(200, { id: '5' }), response(500, ''), response(401, {}), null]) {
      expect(made.parse(CTX, never, got as WireResponse)).toEqual({
        ok: false,
        error: {
          class: 'invalid',
          code: 'not_supported',
          message: 'Google has no such thing.',
          retryAfterMs: null,
          field: 'name',
          outcome: 'not_applied',
        },
      });
    }
  });

  it('gives the error of another status, or what onError makes of it', () => {
    const body = { error: { status: 'NOT_FOUND', message: 'Gone.' } };
    const error = {
      class: 'notFound',
      code: 'NOT_FOUND',
      message: 'Gone.',
      retryAfterMs: null,
      field: null,
      outcome: 'not_applied',
    };
    expect(made.parse(CTX, input, response(404, body))).toEqual({ ok: false, error });

    const onError = vi.fn<NonNullable<typeof PARTS.onError>>(() => null);
    const kept = operation({ ...PARTS, onError });
    expect(kept.parse(CTX, input, response(404, body))).toEqual({ ok: false, error });
    expect(onError).toHaveBeenCalledWith(CTX, input, error, body);
    kept.parse(CTX, input, response(502, '<html>'));
    expect(onError.mock.lastCall?.[3]).toBeNull();
    kept.parse(CTX, input, response(200, { id: '5' }));
    expect(onError).toHaveBeenCalledTimes(2);

    onError.mockReturnValue({ ok: true, value: { id: 'none' } });
    expect(kept.parse(CTX, input, response(404, body))).toEqual({
      ok: true,
      value: { id: 'none' },
    });
  });

  it.each(['', '[]', 'null', '"done"', '{"id":', '<html>'])(
    'an answer %j that is no JSON object is unknown',
    (body) => {
      expect(made.parse(CTX, input, response(200, body))).toEqual(
        unknown('The answer of Google cannot be read: it is not a JSON object.'),
      );
    },
  );

  it('names a member it cannot read', () => {
    expect(made.parse(CTX, input, response(200, { id: 5 }))).toEqual(
      unknown('The answer of Google cannot be read: id is not a text.'),
    );
  });

  it('never throws and never quotes what was thrown', () => {
    const fail = () => {
      throw new Error('private value');
    };
    const plain = unknown('The answer of Google cannot be read.');
    for (const part of ['check', 'refuse', 'read'] as const) {
      const failing = operation({ ...PARTS, [part]: fail });
      expect(failing.parse(CTX, input, response(200, { id: '5' })), part).toEqual(plain);
    }
    const failing = operation({ ...PARTS, onError: fail });
    expect(failing.parse(CTX, input, response(400, {}))).toEqual(plain);
    expect(made.parse(CTX, input, undefined as unknown as WireResponse)).toEqual(plain);
  });
});
