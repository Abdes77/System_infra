import { describe, expect, it } from 'vitest';
import { accountOfNotBuilt, leadHookNotBuilt, notBuilt } from '../src/not-built.ts';
import type { WireContext, WireResponse } from '../src/wire.ts';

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

describe('a stand-in', () => {
  it('refuses to build and names itself', () => {
    const standIn = notBuilt('manager.moveBalance');
    expect(() => standIn.build(ctx, undefined as never)).toThrow(
      new TypeError('ads-wire-tiktok: not_built: manager.moveBalance'),
    );
    expect(standIn.effect).toBe('change');
  });

  it('parses any answer as an error of class unknown', () => {
    const answer = notBuilt('listAccounts').parse(ctx, undefined as never, response);
    expect(answer).toEqual({
      ok: false,
      error: {
        class: 'unknown',
        code: 'not_built',
        message: 'ads-wire-tiktok: not_built: listAccounts',
        retryAfterMs: null,
        field: null,
        outcome: 'unknown',
      },
    });
  });

  it('of the lead hook accepts nothing and reads nothing', () => {
    expect(leadHookNotBuilt.verify({}, new Uint8Array(), 'made-up')).toBe(false);
    expect(leadHookNotBuilt.read(new Uint8Array())).toBeNull();
  });

  it('of accountOf never answers', () => {
    expect(() => accountOfNotBuilt()).toThrow(
      new TypeError('ads-wire-tiktok: not_built: accountOf'),
    );
  });
});
