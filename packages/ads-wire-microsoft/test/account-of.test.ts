// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { campaignRequest, downloadRequest } from '../src/request.ts';
import type { WireRequest } from '../src/wire.ts';
import { BASE_CONTEXT, loadAccountCases } from './fixtures.ts';

const request = (body: string | Uint8Array, host = 'campaign'): WireRequest => ({
  method: 'POST',
  url: `https://${host}.api.bingads.microsoft.com/X`,
  headers: host === 'campaign' ? { CustomerAccountId: '9000000101' } : {},
  body,
  secrets: [],
});

describe('cases of accountOf', () => {
  for (const c of loadAccountCases()) {
    it(c.name, () => {
      if ('throws' in c) expect(() => accountOf(c.request)).toThrow(TypeError);
      else expect(accountOf(c.request)).toBe(c.account);
    });
  }
});

describe('accountOf', () => {
  it('reads the requests of the frame', () => {
    expect(accountOf(campaignRequest(BASE_CONTEXT, 'POST', 'Campaigns', {}))).toBe('9000000101');
    const link = 'https://example.blob.core.windows.net/1.zip';
    expect(accountOf(downloadRequest(link, 1))).toBeNull();
  });

  it('reads a body of bytes', () => {
    const bytes = (text: string) => new TextEncoder().encode(text);
    expect(accountOf(request(bytes('{"AccountId":"9000000101"}')))).toBe('9000000101');
    expect(() => accountOf(request(bytes('{"AccountId":"9000000102"}')))).toThrow(/two_accounts/);
    expect(() => accountOf(request(new Uint8Array([0xff])))).toThrow(/unreadable_body/);
  });

  it('finds a second account under any spelling of the member', () => {
    for (const body of [
      '{"accountId":"9000000102"}',
      '{"ACCOUNTIDS":["9000000101","9000000102"]}',
      '{"\\u0041ccountId":"9000000102"}',
      '{"AccountIds":9000000102}',
      '[[{"__proto__":{"AccountId":"9000000102"}}]]',
    ]) {
      expect(() => accountOf(request(body)), body).toThrow(/two_accounts/);
    }
  });

  it('refuses a member that stands twice, because JSON.parse shows only the last', () => {
    const twice = '{"AccountId":"9000000102","AccountId":"9000000101"}';
    expect(() => accountOf(request(twice))).toThrow(/unreadable_body/);
  });

  it('does not take a text for a member', () => {
    const body = JSON.stringify({ Name: '"AccountId":"9000000102"', Path: 'a\\', Text: 'x":"' });
    expect(accountOf(request(body))).toBe('9000000101');
  });

  it('refuses an account that is no id', () => {
    for (const value of ['""', '"x"', 'true', '{}', '9007199254740993', '-1', '[[1]]', '[null]']) {
      expect(() => accountOf(request(`{"AccountId":${value}}`)), value).toThrow(/bad_id/);
    }
    const headers = { CustomerAccountId: '' };
    expect(() => accountOf({ ...request('{}'), headers })).toThrow(/bad_id/);
  });

  it('reads null as no account', () => {
    expect(accountOf(request('{"AccountId":null,"AccountIds":null}'))).toBe('9000000101');
    expect(accountOf(request('{"AccountId":null,"ParentCustomerId":"9"}', 'clientcenter'))).toBe(
      '9',
    );
  });

  it('refuses an empty body and one that is cut', () => {
    for (const body of ['', '{', 'null null']) {
      expect(() => accountOf(request(body))).toThrow(/unreadable_body/);
    }
  });
});
