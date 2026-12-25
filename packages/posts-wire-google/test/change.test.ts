// @vitest-environment node
// Other words for a post, taking it back, and what proves that either was done. The ids here are not those
// of the recorded answers.
import { NO_ACCOUNT_FACTS, type WireAccount, type WireRequest } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { bare, json } from '../../posts/test/walk/run.ts';
import { edit, remove } from '../src/change.ts';
import { errorOf } from '../src/errors.ts';

const PLACE: WireAccount = {
  externalId: 'locations/71',
  parentExternalId: 'accounts/72',
  facts: NO_ACCOUNT_FACTS,
};
const MOVED = { ...PLACE, parentExternalId: 'accounts/88' };
const NAME = 'accounts/72/locations/71/localPosts/73';
const URL_OF_POST = `https://mybusiness.googleapis.com/v4/${NAME}`;
const HTML = '<!DOCTYPE html><html><body>Sorry</body></html>';
const UNREADABLE = { class: 'unclear', code: 'unreadable', retryAfterMs: null };
const UNKNOWN = { class: 'unclear', code: 'unknown', retryAfterMs: null };

const changed = edit(PLACE, NAME, 'New words');
const removed = remove(PLACE, NAME);
const said = (sent: WireRequest, body: unknown, status = 200) => errorOf(json(status, body), sent);
const post = (more: object = {}) => ({ name: NAME, summary: 'New words', state: 'LIVE', ...more });
function thrown(run: () => unknown): Error {
  try {
    run();
  } catch (error) {
    return error as Error;
  }
  throw new Error('nothing was thrown');
}

describe('the requests', () => {
  it('changes the text alone', () => {
    expect(changed.method).toBe('PATCH');
    expect(changed.url).toBe(`${URL_OF_POST}?updateMask=summary`);
    expect(changed.body).toBe('{"summary":"New words"}');
  });

  it('takes the empty text', () => {
    expect(edit(PLACE, NAME, '').body).toBe('{"summary":""}');
  });

  it('deletes the one post, without a body', () => {
    expect(removed.method).toBe('DELETE');
    expect(removed.url).toBe(URL_OF_POST);
    expect(removed).not.toHaveProperty('body');
  });

  it('are built with the account of now when the place has moved', () => {
    const url = 'https://mybusiness.googleapis.com/v4/accounts/88/locations/71/localPosts/73';
    expect(edit(MOVED, NAME, 'x').url).toBe(`${url}?updateMask=summary`);
    expect(remove(MOVED, NAME).url).toBe(url);
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['a number', 5],
    ['a Map', new Map([['summary', 'x']])],
    ['a list', ['x']],
    ['a text as an object', new String('x')],
  ])('refuses %s for the new text', (_name, text) => {
    expect(() => edit(PLACE, NAME, text as string)).toThrowError(
      new TypeError('the new words of a post must be a text'),
    );
  });

  const secret = 'Zq9Planted';
  it.each([
    ['of another place', `accounts/72/locations/${secret}/localPosts/73`],
    ['with ..', `accounts/72/locations/71/localPosts/..${secret}`],
    ['with a way up', `accounts/72/locations/71/localPosts/${secret}/../74`],
    ['with %2F', `${NAME}%2F${secret}`],
    ['with a colon', `${NAME}:${secret}`],
    ['with a query', `${NAME}?${secret}`],
    ['of a place', 'accounts/72/locations/71'],
    ['for all posts', 'accounts/72/locations/71/localPosts/-'],
    ['that is its last part alone', '73'],
    ['that is empty', ''],
    ['that is no text', null],
  ])('refuse an id %s, with fixed words', (_name, id) => {
    for (const run of [
      () => edit(PLACE, id as string, `${secret} text`),
      () => remove(PLACE, id as string),
    ]) {
      const error = thrown(run);
      expect(error).toBeInstanceOf(TypeError);
      for (const not of [secret, '71', '72', '73']) expect(error.message).not.toContain(not);
    }
  });

  it('refuse a channel without its account, and half a character', () => {
    const alone = { ...PLACE, parentExternalId: null };
    expect(() => edit(alone, NAME, 'x')).toThrowError(TypeError);
    expect(() => remove(alone, NAME)).toThrowError(TypeError);
    expect(thrown(() => edit(PLACE, NAME, 'Zq9\ud800')).message).not.toContain('Zq9');
  });
});

describe('a change is done', () => {
  it.each([
    ['when the answer names the post and the words', post()],
    ['whatever state the post has now', post({ state: 'REJECTED' })],
    ['when only blanks differ', post({ summary: ' New \n words ' })],
    ['when the place has moved', post({ name: 'accounts/88/locations/71/localPosts/73' })],
  ])('%s', (_name, body) => {
    expect(said(changed, body)).toBeNull();
  });

  it('when the same words come in another composition', () => {
    expect(said(edit(PLACE, NAME, 'Cafe\u0301'), post({ summary: 'Caf\u00e9' }))).toBeNull();
  });

  it('when the empty text was sent and no summary comes back', () => {
    const emptied = edit(PLACE, NAME, '');
    expect(said(emptied, post({ summary: undefined }))).toBeNull();
    expect(said(emptied, post({ summary: '' }))).toBeNull();
    expect(said(emptied, post())).toEqual(UNREADABLE);
    expect(said(emptied, post({ summary: null }))).toEqual(UNREADABLE);
  });

  it('also when the request holds its body as bytes', () => {
    const body = new TextEncoder().encode(changed.body as string);
    expect(said({ ...changed, body }, post())).toBeNull();
    expect(said({ ...changed, body }, post({ summary: 'Old' }))).toEqual(UNREADABLE);
  });
});

describe('a change is unclear', () => {
  it.each([
    ['another post', post({ name: 'accounts/72/locations/71/localPosts/74' })],
    ['another place', post({ name: 'accounts/72/locations/70/localPosts/73' })],
    ['no name', post({ name: undefined })],
    ['a name that is no text', post({ name: [NAME] })],
    ['other words', post({ summary: 'Old words' })],
    ['other letters', post({ summary: 'new words' })],
    ['no summary', post({ summary: undefined })],
    ['a summary that is null', post({ summary: null })],
    ['a summary that is a list', post({ summary: ['New words'] })],
    ['nothing', {}],
    ['a list', [post()]],
  ])('with %s in the answer', (_name, body) => {
    expect(said(changed, body)).toEqual(UNREADABLE);
  });

  it('when the request that was sent cannot be read', () => {
    for (const odd of [
      { ...changed, body: undefined },
      { ...changed, body: '{}' },
      { ...changed, body: '{' },
      { ...changed, url: 'https://example.com/v4/x' },
      { ...changed, url: undefined },
    ]) {
      expect(said(odd as WireRequest, post())).toEqual(UNREADABLE);
      expect(said(odd as WireRequest, post({ summary: undefined }))).toEqual(UNREADABLE);
    }
  });
});

describe('a removal', () => {
  it('is done with exactly an empty object', () => {
    expect(said(removed, {})).toBeNull();
    expect(errorOf(bare(200, {}, ' { }\n'), removed)).toBeNull();
  });

  it.each([
    ['an object with a member', '{"done":true}'],
    ['the post', JSON.stringify(post())],
    ['a member __proto__', '{"__proto__":{}}'],
    ['an empty body', ''],
    ['HTML', HTML],
    ['a list', '[]'],
    ['a text', '""'],
    ['null', 'null'],
    ['half an object', '{'],
  ])('is unclear with %s', (_name, text) => {
    expect(errorOf(bare(200, {}, text), removed)).toEqual(UNREADABLE);
  });

  it('is not_found when it is asked again', () => {
    expect(said(removed, { error: { code: 404, status: 'NOT_FOUND' } }, 404)).toEqual({
      class: 'not_found',
      code: 'gone',
      retryAfterMs: null,
    });
  });
});

describe.each([
  ['a change', changed, post()],
  ['a removal', removed, {}],
])('%s, by its status', (_name, sent, good) => {
  it.each([
    [403, 'PERMISSION_DENIED', 'refused', 'no_right'],
    [404, 'NOT_FOUND', 'not_found', 'gone'],
    [429, 'RESOURCE_EXHAUSTED', 'later', 'rate'],
    [500, 'INTERNAL', 'unclear', 'unknown'],
  ])('%i is what errorOf says without the request', (status, word, kind, code) => {
    const answer = json(status, { error: { code: status, status: word } });
    expect(errorOf(answer, sent)).toEqual({ class: kind, code, retryAfterMs: null });
    expect(errorOf(answer)).toEqual(errorOf(answer, sent));
  });

  it.each([201, 202, 204, 206, 302, 408, 500, 503])('%i proves nothing', (status) => {
    expect(said(sent, good, status)).toEqual(UNKNOWN);
    expect(said(sent, {}, status)).toEqual(UNKNOWN);
    expect(errorOf(bare(status), sent)).toEqual(UNKNOWN);
  });

  it('200 with an error is unclear, also beside a good answer', () => {
    const error = { code: 404, status: 'NOT_FOUND' };
    expect(said(sent, { error })).toEqual(UNKNOWN);
    expect(said(sent, { ...good, error })).toEqual(UNKNOWN);
  });

  it('a 4xx that cannot be read is unclear', () => {
    for (const status of [400, 401, 403, 404, 429]) {
      for (const text of ['', HTML, '{}']) {
        expect(errorOf(bare(status, {}, text), sent)).toEqual(UNREADABLE);
      }
    }
  });
});

it('a request with a reader of its own is judged by the answer alone', () => {
  const get: WireRequest = { method: 'GET', url: URL_OF_POST, headers: {}, secrets: [] };
  for (const method of ['GET', 'POST'] as const)
    expect(said({ ...get, method }, post())).toBeNull();
});

describe('what a second reading found', () => {
  it.each([
    ['null', null],
    ['a text', 'DELETE'],
    ['a number', 5],
    ['a list', []],
  ])('is unclear, and never throws, when sent is %s', (_name, sent) => {
    expect(errorOf(json(200, {}), sent as unknown as WireRequest)).toEqual(UNREADABLE);
  });

  it.each([
    'https://example.com/v4/accounts/72/locations/71/localPosts/73',
    'https://mybusiness.googleapis.com/v4/accounts/72/locations/71/localPosts',
    'https://mybusiness.googleapis.com/v4/accounts/72/locations/71',
    undefined,
  ])('never counts a removal at %s as done', (url) => {
    const sent = { method: 'DELETE', url, headers: {}, secrets: [] } as unknown as WireRequest;
    expect(said(sent, {})).toEqual(UNREADABLE);
  });

  it.each(['PUT', 'delete', 'HEAD', undefined])(
    'never counts a request with the method %s as done',
    (method) => {
      const sent = { ...removed, method } as unknown as WireRequest;
      expect(said(sent, {})).toEqual(UNREADABLE);
      expect(said(sent, post())).toEqual(UNREADABLE);
    },
  );

  it.each([
    ['null', null],
    ['a list', []],
    ['a removal at another host', { ...removed, url: 'https://example.com/v4/x' }],
    ['a removal of the whole list', { ...removed, url: URL_OF_POST.replace(/\/73$/, '') }],
    ['a removal without an address', { ...removed, url: undefined }],
    ['a change at another host', { ...changed, url: 'https://example.com/v4/x' }],
    ['a method that is none of ours', { ...removed, method: 'PUT' }],
  ])('never takes a 404 for a post that is gone when sent is %s', (_name, sent) => {
    const gone = { error: { code: 404, status: 'NOT_FOUND' } };
    expect(said(sent as unknown as WireRequest, gone, 404)).toEqual(UNREADABLE);
    expect(said(removed, gone, 404)?.class).toBe('not_found');
    expect(said(changed, gone, 404)?.class).toBe('not_found');
    // Every other error speaks of the answer alone.
    const lost = { error: { code: 401, status: 'UNAUTHENTICATED' } };
    expect(said(sent as unknown as WireRequest, lost, 401)?.class).toBe('sign_in');
  });

  it('is unclear for a change at an address that is not ours', () => {
    const url = changed.url.replace('mybusiness.googleapis.com', 'example.com');
    expect(said({ ...changed, url }, post())).toEqual(UNREADABLE);
  });

  it('sends a text with blanks at both ends and one of 1,501 signs as they are', () => {
    for (const text of ['  New words \n ', 'a'.repeat(1_501)]) {
      expect(JSON.parse(edit(PLACE, NAME, text).body as string)).toEqual({ summary: text });
    }
  });

  it('is unclear when the answer holds only the beginning of what was sent', () => {
    const sent = edit(PLACE, NAME, 'New words and more');
    expect(said(sent, post({ summary: 'New words' }))).toEqual(UNREADABLE);
  });

  it('keeps the wait of an error', () => {
    const body = { error: { code: 429, status: 'RESOURCE_EXHAUSTED' } };
    for (const sent of [changed, removed]) {
      expect(errorOf(json(429, body, { 'retry-after': '30' }), sent)).toEqual({
        class: 'later',
        code: 'rate',
        retryAfterMs: 30_000,
      });
    }
  });
});

describe('an answer with more words than Google could have made of ours', () => {
  // 9 signs were sent: four times as many and 64 more are 100.
  const padded = (length: number) => post({ summary: `New words${' '.repeat(length - 9)}` });

  it('is compared up to four times the sent signs and 64 more', () => {
    expect(said(changed, padded(100))).toBeNull();
    expect(said(changed, padded(101))).toEqual(UNREADABLE);
  });

  it('is unclear when it is long and would be hostile to normalise', () => {
    const summary = `${'\u0301'.repeat(255)}a`.repeat(1700);
    expect(said(changed, post({ summary }))).toEqual(UNREADABLE);
  });
});
