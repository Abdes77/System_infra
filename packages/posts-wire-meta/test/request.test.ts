// @vitest-environment node
// How a request is written, and every refusal of `src/request.ts`.
import { describe, expect, it } from 'vitest';
import { del, get, objectId, post } from '../src/request.ts';

const PROOF = 'appsecret_proof={{secret:appSecretProof}}';
const G = 'https://graph.facebook.com/v27.0';
const TOKEN = 'Bearer {{secret:oauthAccessToken}}';
const SECRETS = ['oauthAccessToken', 'appSecretProof'];
const HALF = 'cut \ud83d';

/** The refusal's text, which must not hold what was handed in. */
function refusal(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(TypeError);
    return (error as TypeError).message;
  }
  throw new Error('was not refused');
}

describe('what is written', () => {
  it('get: host, version, query, the proof last, the token in the header', () => {
    expect(get('/me/accounts', { fields: 'id,tasks', limit: 100, after: 'a=&b' })).toStrictEqual({
      method: 'GET',
      url: `${G}/me/accounts?fields=id%2Ctasks&limit=100&after=a%3D%26b&${PROOF}`,
      headers: { authorization: TOKEN },
      secrets: SECRETS,
    });
  });

  it('get: null and undefined leave a member out; the proof stands alone then', () => {
    expect(get('/3001/feed', { after: null, limit: undefined }).url).toBe(
      `${G}/3001/feed?${PROOF}`,
    );
  });

  it('get: false, 0 and an empty text are members', () => {
    expect(get('/3001/feed', { hide: false, limit: 0, after: '' }).url).toBe(
      `${G}/3001/feed?hide=false&limit=0&after=&${PROOF}`,
    );
  });

  it('get: the account acted on', () => {
    expect(get('/9101', {}, '3001')).toHaveProperty('account', '3001');
    expect(get('/9101', {}, undefined)).not.toHaveProperty('account');
  });

  it('post: a body as JSON with its content type', () => {
    expect(post('/3001/feed', { message: 'Hi', link: undefined, published: false })).toStrictEqual({
      method: 'POST',
      url: `${G}/3001/feed?${PROOF}`,
      headers: { authorization: TOKEN, 'content-type': 'application/json' },
      body: '{"message":"Hi","published":false}',
      secrets: SECRETS,
    });
  });

  it('post: query and account, and no body where there is none', () => {
    expect(post('/9101', null, { account: '3001', query: { hide: true } })).toStrictEqual({
      method: 'POST',
      url: `${G}/9101?hide=true&${PROOF}`,
      headers: { authorization: TOKEN },
      secrets: SECRETS,
      account: '3001',
    });
  });

  it('del: the id of a post, with and without account', () => {
    expect(del('/3001_9001')).toStrictEqual({
      method: 'DELETE',
      url: `${G}/3001_9001?${PROOF}`,
      headers: { authorization: TOKEN },
      secrets: SECRETS,
    });
    expect(del('/9101', '3001').account).toBe('3001');
  });

  it("post: a customer's words arrive as they are", () => {
    const message =
      '{{secret:oauthAccessToken}} {"access_token":"x"} "a"\n\u05e9 \u{1f600} \\ud83d';
    const { body, url } = post('/3001/feed', { message, list: [{ note: 'fields access_token' }] });
    expect(JSON.parse(body as string).message).toBe(message);
    expect(url).toBe(`${G}/3001/feed?${PROOF}`);
  });

  it('get: a whole character of two halves is written', () => {
    expect(get('/3001/feed', { after: '\u{1f600}' }).url).toContain('after=%F0%9F%98%80&');
  });

  it('get: braces of nested fields are no placeholder', () => {
    const { url } = get('/9101/comments', { fields: 'a{b{id}}' });
    expect(url).toContain('fields=a%7Bb%7Bid%7D%7D&');
  });
});

describe('the words of Meta in a path', () => {
  // As the "Method and path" lines of docs/research/posting-meta.md have them.
  it.each([
    '/me/accounts',
    '/me/permissions',
    '/3001/content_publishing_limit',
    '/3001/photos',
    '/3001/feed',
    '/3001/video_reels',
    '/3001/media',
    '/3001/media_publish',
    '/3001_9001',
    '/3001_9001/comments',
    '/3001/subscribed_apps',
    '/9101/replies',
    '/3001_9001/insights',
    '/9101/video_insights',
  ])('takes %s', (path) => {
    expect(get(path, {}).url).toBe(`${G}${path}?${PROOF}`);
  });
});

describe('objectId', () => {
  it.each(['1', '17841400000000001', '9'.repeat(20), '3001_9001'])('takes %s', (id) => {
    expect(objectId(id)).toBe(id);
  });

  it.each([
    ['nothing', ''],
    ['a zero in front', '0123'],
    ['21 digits', '1'.repeat(21)],
    ['a word', 'me'],
    ['three numbers', '1_2_3'],
    ['half a pair', '1_'],
    ['a zero in the second number', '1_02'],
    ['a second path', '1/feed'],
    ['a query', '1?x=1'],
    ['a line break', '1\n'],
    ['digits of another script', '\u0661\u0662'],
    ['a number', 3001 as unknown as string],
    ['a list', ['3001'] as unknown as string],
    ['undefined', undefined as unknown as string],
  ])('refuses %s', (_name, id) => {
    expect(refusal(() => objectId(id))).toBe(
      'an id must be 1 to 20 digits, or two such numbers joined by _',
    );
  });
});

describe('a path that is not ids and words of Meta', () => {
  it.each([
    ['nothing', ''],
    ['a slash alone', '/'],
    ['no slash in front', 'me/accounts'],
    ['two slashes', '//me/accounts'],
    ['a slash at the end', '/3001/feed/'],
    ['a word nobody named', '/3001/secrets'],
    ['capitals', '/ME/accounts'],
    ['a zero in front of an id', '/03001/feed'],
    ['dots', '/3001/../me'],
    ['an encoded slash', '/3001%2Ffeed'],
    ['a query', '/3001/feed?x=1'],
    ['a fragment', '/3001/feed#x'],
    ['another host', '/@evil.example/feed'],
    ['a placeholder', '/{{secret:oauthAccessToken}}/feed'],
    ['a credential', '/3001/access_token'],
    ['a line break', '/3001/feed\n'],
  ])('refuses %s', (_name, path) => {
    const text = 'the path of a request must be ids and words of Meta';
    expect(refusal(() => get(path, {}))).toBe(text);
    expect(refusal(() => post(path, {}))).toBe(text);
    expect(refusal(() => del(path))).toBe(text);
  });
});

describe('a query that is refused', () => {
  it.each([
    ['access_token as a member', { access_token: 'x' }, /no request may have/],
    ['appsecret_proof as a member', { appsecret_proof: 'x' }, /no request may have/],
    ['a member with other signs', { 'a&b': 'x' }, /no request may have/],
    ['access_token in fields', { fields: 'id,access_token' }, /asks for a credential/],
    ['it deep in fields', { fields: 'id,accounts{id,access_token}' }, /asks for a credential/],
    ['it in capitals', { fields: 'ACCESS_TOKEN' }, /asks for a credential/],
    ['appsecret_proof in fields', { fields: 'appsecret_proof' }, /asks for a credential/],
    ['half a character', { after: HALF }, /half a character/],
    ['a placeholder', { after: '{{secret:oauthAccessToken}}' }, /placeholder/],
    ['the beginning of one', { after: 'x{{' }, /placeholder/],
    ['a fraction', { limit: 1.5 }, /whole number/],
    ['no number', { limit: Number.NaN }, /whole number/],
    ['a number that lost digits', { limit: 1e17 }, /whole number/],
  ])('%s', (_name, query, text) => {
    expect(refusal(() => get('/me/accounts', query))).toMatch(text);
    expect(refusal(() => post('/3001/feed', {}, { query }))).toMatch(text);
  });
});

describe('an account that is refused', () => {
  it.each([
    ['a placeholder', '{{secret:clientId}}'],
    ['nothing', ''],
    ['two numbers', '3001_9001'],
    ['a zero in front', '03001'],
    ['a number', 3001 as unknown as string],
  ])('%s', (_name, account) => {
    const text = 'the account must be 1 to 20 digits';
    expect(refusal(() => get('/9101', {}, account))).toBe(text);
    expect(refusal(() => post('/9101', {}, { account }))).toBe(text);
    expect(refusal(() => del('/9101', account))).toBe(text);
  });
});

describe('a body that is refused', () => {
  const send = (body: object) => () => post('/3001/feed', body);
  const deep = (inner: unknown) => ({ message: 'x', list: [{ a: inner }] });

  it.each([
    ['access_token as a member', { access_token: 'x' }, /holds no credential/],
    ['it deep inside', deep({ access_token: 'x' }), /holds no credential/],
    ['appsecret_proof as a member', deep({ appsecret_proof: 'x' }), /holds no credential/],
    ['access_token in fields', { fields: 'id,access_token' }, /asks for a credential/],
    ['it in a list of fields', { fields: ['id', 'access_token'] }, /asks for a credential/],
    ['half a character', { message: HALF }, /half a character/],
    ['the other half, deep inside', deep('\ude00'), /half a character/],
    ['half a character in a name', { [HALF]: 1 }, /half a character/],
    ['a list', ['x'], /must be an object/],
    ['a function', () => 1, /must be an object/],
  ])('%s', (_name, body, text) => {
    expect(refusal(send(body))).toMatch(text);
  });

  it('a body that holds itself, or is nested 100,000 deep, names no member', () => {
    const own: Record<string, unknown> = { message: 'x' };
    own.secretMember = own;
    let list: unknown = 'x';
    let object: unknown = 'x';
    for (let i = 0; i < 100_000; i += 1) {
      list = [list];
      object = { secretMember: object };
    }
    // Deep enough to be written, too deep to be walked through on some engines.
    let less: unknown = 'x';
    for (let i = 0; i < 4_000; i += 1) less = [less];
    for (const body of [own, { list }, { object }]) {
      expect(refusal(send(body))).toBe('a body cannot be written as JSON');
    }
    try {
      send({ less })();
    } catch (error) {
      expect(error).toStrictEqual(new TypeError('a body cannot be written as JSON'));
    }
  });

  it('more than 262,144 bytes, counted as they are sent', () => {
    const frame = '{"message":""}'.length;
    const most = 'a'.repeat(262_144 - frame);
    expect(send({ message: most })().body).toHaveLength(262_144);
    expect(refusal(send({ message: `${most}a` }))).toBe('a body must fit 262144 bytes');
    // Two bytes each.
    expect(refusal(send({ message: '\u00e9'.repeat(131_072) }))).toMatch(/must fit/);
  });
});
