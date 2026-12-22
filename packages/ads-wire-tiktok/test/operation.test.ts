import { describe, expect, it } from 'vitest';
import { missing } from '../src/errors.ts';
import { operation } from '../src/operation.ts';
import { refuse } from '../src/refuse.ts';
import { get } from '../src/request.ts';
import type { WireContext, WireResponse } from '../src/wire.ts';
import { expectRefusal } from './refusal.ts';

const ctx: WireContext = {
  accountId: '7000000000000000001',
  managerId: null,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'Europe/Stockholm',
  identityId: null,
  now: '2026-12-22T00:00:00Z',
};
const response: WireResponse = { status: 200, headers: {}, body: new Uint8Array() };
const build = () => get('/advertiser/info/', {});

describe('operation', () => {
  it('passes the effect, the request and the answer through', () => {
    const op = operation<{ id: string }, string>({
      effect: 'read',
      build: (c, input) => get('/advertiser/info/', { a: c.accountId, b: input.id }),
      parse: (c, input, r) => ({ ok: true, value: `${c.currency} ${input.id} ${r.status}` }),
    });
    expect(op.effect).toBe('read');
    expect(op.build(ctx, { id: '5' }).url).toMatch(/\?a=7000000000000000001&b=5$/);
    expect(op.parse(ctx, { id: '5' }, response)).toEqual({ ok: true, value: 'USD 5 200' });
  });

  it('passes an error of the reader through', () => {
    const error = missing('list');
    const op = operation({ effect: 'change', build, parse: () => ({ ok: false, error }) });
    expect(op.effect).toBe('change');
    expect(op.parse(ctx, {}, response)).toEqual({ ok: false, error });
  });

  it.each<[string, () => never]>([
    [
      'an error',
      () => {
        throw new Error('Berg, Eva');
      },
    ],
    [
      'a text',
      () => {
        throw 'Berg, Eva';
      },
    ],
    [
      'nothing',
      () => {
        throw undefined;
      },
    ],
    ['a refusal', () => refuse('cursor', 'cursor')],
    ['a missing property', () => (undefined as never as { a: { b: never } }).a.b],
    [
      'a stack that overflows',
      () => {
        const deeper = (): never => deeper();
        return deeper();
      },
    ],
  ])('turns %s thrown by the reader into class unknown', (_name, parse) => {
    const answer = operation({ effect: 'read', build, parse }).parse(ctx, {}, response);
    expect(answer).toEqual({
      ok: false,
      error: {
        class: 'unknown',
        code: 'answer_unreadable',
        message: 'The answer of TikTok could not be read',
        retryAfterMs: null,
        field: null,
        outcome: 'unknown',
      },
    });
  });

  it('leaves a refusal of the builder as it is', () => {
    const op = operation({
      effect: 'change',
      build: () => refuse('emoji', 'name'),
      parse: () => ({ ok: true, value: null }),
    });
    expectRefusal(() => op.build(ctx, {}), 'emoji', 'name');
  });
});
