// @vitest-environment node
// A new text for a post and its removal: the exact requests, and what each answer says of them.
import type { WireRequest, WireResponse } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { bare, json, planOf } from '../../posts/test/walk/run.ts';
import { linkedin } from '../src/index.ts';
import { fromLittle } from '../src/little.ts';

const { account } = planOf('1000001');
const SHARE = 'urn:li:share:7000000000000000001';
const UGC = 'urn:li:ugcPost:7000000000000000002';
const edit = linkedin.edit as NonNullable<typeof linkedin.edit>;
const remove = linkedin.remove as NonNullable<typeof linkedin.remove>;
const HEADERS = {
  authorization: 'Bearer {{secret:oauthAccessToken}}',
  'linkedin-version': '202611',
  'x-restli-protocol-version': '2.0.0',
};
const textIn = (r: WireRequest): string => JSON.parse(r.body as string).patch.$set.commentary;

describe('a new text', () => {
  it.each([SHARE, UGC])('is a partial update of %s and names the account', (id) => {
    const r = edit(account, id, 'A new text');
    expect(r).toStrictEqual({
      method: 'POST',
      url: `https://api.linkedin.com/rest/posts/${encodeURIComponent(id)}`,
      headers: {
        ...HEADERS,
        'x-restli-method': 'PARTIAL_UPDATE',
        'content-type': 'application/json',
      },
      body: '{"patch":{"$set":{"commentary":"A new text"}}}',
      secrets: ['oauthAccessToken'],
      account: '1000001',
    });
    expect(linkedin.accountOf(r)).toBe('1000001');
  });

  it('carries every reserved sign, and nothing of it is a template', () => {
    const text = 'All: \\|{}@[]()<>#*_~ and @[Ann](urn:li:person:x) {hashtag|\\#|no} #tag_1\nend';
    const sent = textIn(edit(account, SHARE, text));
    expect(sent).toContain('All: \\\\\\|\\{\\}\\@\\[\\]\\(\\)\\<\\>\\#\\*\\_\\~ and');
    expect(sent).toContain('{hashtag|\\#|tag\\_1}');
    expect(fromLittle(sent)).toBe(text);
  });

  it('is never empty', () => {
    expect(() => edit(account, SHARE, '')).toThrow(TypeError);
  });
});

describe('a removal', () => {
  it.each([SHARE, UGC])('deletes %s and names the account', (id) => {
    const r = remove(account, id);
    expect(r).toStrictEqual({
      method: 'DELETE',
      url: `https://api.linkedin.com/rest/posts/${encodeURIComponent(id)}`,
      headers: { ...HEADERS, 'x-restli-method': 'DELETE' },
      secrets: ['oauthAccessToken'],
      account: '1000001',
    });
    expect(linkedin.accountOf(r)).toBe('1000001');
  });

  it('is a success a second time too', () => {
    const [first, second] = [remove(account, SHARE), remove(account, SHARE)];
    expect(second).toStrictEqual(first);
    for (const r of [first, second]) expect(linkedin.errorOf(bare(204), r)).toBeNull();
  });
});

describe.each([
  ['edit', (id: string) => edit(account, id, 'New')],
  ['remove', (id: string) => remove(account, id)],
] as const)('%s', (_name, make) => {
  it.each([
    'urn:li:activity:7000000000000000001',
    'urn:li:comment:(urn:li:activity:7,8)',
    'urn:li:organization:1000001',
    '7000000000000000001',
    `${SHARE}/comments`,
    `${SHARE}\n`,
    '',
  ])('refuses an id that is no post: %j', (id) => {
    expect(() => make(id)).toThrow(TypeError);
    // The text of the error says nothing of the id.
    expect(() => make(id)).toThrow(/^a post must be named by its URN$/);
  });

  it('refuses an account that is no number', () => {
    const other = { ...account, externalId: 'x' };
    expect(() => edit(other, SHARE, 'New')).toThrow(TypeError);
    expect(() => remove(other, SHARE)).toThrow(TypeError);
  });

  const readable = (status: number) => json(status, { message: 'Something', status });
  const cases: [string, WireResponse, string | null][] = [
    ['204', bare(204), null],
    ['204 with a body', json(204, {}), null],
    ['200', bare(200), 'unclear unclear'],
    ['200 with a body', json(200, {}), 'unclear unclear'],
    ['202', bare(202), 'unclear unclear'],
    ['202 with a body', json(202, {}), 'unclear unclear'],
    ['500', bare(500), 'unclear unclear'],
    ['500 with a body', readable(500), 'unclear unclear'],
    ['404', bare(404), 'unclear unclear'],
    ['404 with a body', readable(404), 'refused gone_or_no_right'],
    ['403', bare(403), 'unclear unclear'],
    ['403 with a body', readable(403), 'refused no_right'],
    ['409', bare(409), 'unclear unclear'],
    ['409 with a body', readable(409), 'unclear conflict'],
    ['401', bare(401), 'unclear unclear'],
    ['401 with a body', readable(401), 'sign_in signed_out'],
  ];
  it.each(cases)('answered by %s', (_what, answer, expected) => {
    const error = linkedin.errorOf(answer, make(SHARE));
    expect(error && `${error.class} ${error.code}`).toBe(expected);
  });
});
