// The rules of a request for a caller that is not advertising (autobuild/SPEC.md Q58.101, step
// TPO1S01): its own table of hosts, its own secrets and its own place for the bytes of a file. The
// rules themselves are proven by the suites of advertising, which go through the same functions.
import { describe, expect, it } from 'vitest';
import * as accounts from '../../../src/advertising/transport/accounts.ts';
import type { SendRequest } from '../../../src/connectors/send/outcome.ts';
import { asksForPageToken, isPlainMetaRead } from '../../../src/connectors/send/page-tokens.ts';
import {
  addressParts,
  checkRequest,
  isDownloadHost,
  isUpload,
  type RequestRules,
} from '../../../src/connectors/send/request.ts';

const BEARER = { authorization: 'Bearer {{secret:oauthAccessToken}}' };
const rules = (change: Partial<RequestRules> = {}): RequestRules => ({
  vendor: 'linkedin',
  table: ['api.example.test', 'up.example.test', '*.files.example.test'],
  hosts: ['api.example.test', 'up.example.test', '*.files.example.test'],
  secrets: ['oauthAccessToken'],
  upload: { host: 'up.example.test', path: '/bytes/' },
  bodyLimit: () => 100,
  name: { text: 'posting', log: 'posts' },
  ...change,
});
const to = (url: string, change: Partial<SendRequest> = {}): SendRequest => ({
  method: 'PUT',
  url,
  headers: BEARER,
  secrets: ['oauthAccessToken'],
  ...change,
});
const refusal = (request: SendRequest, change: Partial<RequestRules> = {}): string | null => {
  try {
    checkRequest(rules(change), request);
    return null;
  } catch (error) {
    expect(error).toBeInstanceOf(TypeError);
    return (error as Error).message;
  }
};

describe('checkRequest with the rules of another caller', () => {
  it('takes the hosts of its table and no other', () => {
    expect(refusal(to('https://api.example.test/v1'))).toBeNull();
    // A host of advertising's table is none of this caller's.
    const hosts = ['api.linkedin.com'];
    expect(refusal(to('https://api.linkedin.com/rest'), { hosts })).toBe(
      'posting request: a host outside the table',
    );
    expect(refusal(to('https://api.linkedin.com/rest'))).toBe('posting request: host');
  });

  it('takes the secrets it is given', () => {
    expect(refusal(to('https://api.example.test/v1'), { secrets: [] })).toBe(
      'posting request: a secret the platform does not have',
    );
    expect(refusal(to('https://a.files.example.test/1'))).toBe(
      'posting request: a secret for a download host',
    );
  });

  it('bytes go to its upload place alone, and there without a content type', () => {
    const body = new Uint8Array([1, 2]);
    expect(refusal(to('https://up.example.test/bytes/1', { body }))).toBeNull();
    expect(refusal(to('https://api.example.test/bytes/1', { body }))).toBe(
      'posting request: content type',
    );
    for (const url of ['https://up.example.test/other', 'https://up.example.test/bytes/a%2fb'])
      expect(refusal(to(url)), url).toBe('posting request: a secret for this path');
    // Without a place no address is one, and no host has a path of its own.
    expect(refusal(to('https://up.example.test/bytes/1', { body }), { upload: null })).toBe(
      'posting request: content type',
    );
    expect(refusal(to('https://up.example.test/other'), { upload: null })).toBeNull();
    const at = addressParts('https://up.example.test/bytes/1');
    if (at === null) throw new Error('unreadable');
    expect([isUpload(rules().upload, at), isUpload(null, at)]).toEqual([true, false]);
  });

  it('a body may have the size its caller says, and a size it may not ask for is refused', () => {
    const url = 'https://up.example.test/bytes/1';
    expect(refusal(to(url, { body: 'x'.repeat(100) }))).toBeNull();
    expect(refusal(to(url, { body: 'x'.repeat(101) }))).toBe('posting request: body too large');
    const bodyLimit: RequestRules['bodyLimit'] = (refuse) => refuse('too much asked for');
    expect(refusal(to(url), { bodyLimit })).toBe('posting request: too much asked for');
    expect(refusal(to(url, { maxResponseBytes: 8_388_609 }))).toBe(
      'posting request: maxResponseBytes',
    );
  });

  it('a download host is a pattern of the table', () => {
    expect(isDownloadHost(rules().table, 'a.files.example.test')).toBe(true);
    expect(isDownloadHost(rules().table, 'api.example.test')).toBe(false);
  });
});

describe('the token of a Page', () => {
  it('is one rule: advertising has the function of the sender', () => {
    expect(accounts.asksForPageToken).toBe(asksForPageToken);
  });

  const plain = (tail: string): boolean => {
    const url = `https://graph.facebook.com/v27.0/${tail}`;
    const at = addressParts(url);
    if (at === null) throw new Error(`unreadable: ${url}`);
    return isPlainMetaRead(to(url, { method: 'GET' }), at);
  };
  it.each([
    'me/accounts?fields=id%2Cname',
    'me/accounts?fields=id&limit=100',
    '17?fields=id',
    '17/feed',
  ])('a plain read: %s', (tail) => expect(plain(tail)).toBe(true));
  it.each([
    'me/accounts',
    'me/accounts?fields=',
    'me/accounts?Fields=id',
    'me/accounts?fields=id&fields=name',
    'me/accounts?fields=id%2Caccess_token',
    'me/accounts?fields=%69d&access%5Ftoken=1',
    '17/accounts?fields=id',
    '17?fields=page_token',
    '17?fields=accounts%7Bid%7D',
    '?ids=1,2',
    '17?id=18',
    '17?x=%E0%A4%A',
  ])('no plain read: %s', (tail) => expect(plain(tail)).toBe(false));
});
