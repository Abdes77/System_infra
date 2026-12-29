// @vitest-environment node
// Q41.1020: the token goes to the address of the upload, so most of this file is addresses that must
// be refused, by both operations; then the bytes, and the errors by their status alone.
import { describe, expect, it } from 'vitest';
import { startImageUpload } from '../src/images.ts';
import { linkedinAds, WIRE_NOTES, wire } from '../src/index.ts';
import type { WireContext, WireErrorClass } from '../src/wire.ts';
import { BASE_CONTEXT, buildFixture, fixtureFile } from './fixtures.ts';

const { uploadImage } = wire.operations;
type Upload = Parameters<typeof uploadImage.build>[1];
const { input: IMAGE } = buildFixture<Upload>(fixtureFile('uploadImage', 'build'));

const bytesOf = (text: string) => new TextEncoder().encode(text);
const build = (input: object) => uploadImage.build(BASE_CONTEXT, { ...IMAGE, ...input });
const started = (value: unknown, status = 200) =>
  startImageUpload.parse(
    BASE_CONTEXT,
    { name: 'roof.jpg' },
    { status, headers: {}, body: bytesOf(JSON.stringify({ value })) },
  );
const uploaded = (uploadUrl: string | null, status = 201, body = '', headers = {}) =>
  uploadImage.parse(
    BASE_CONTEXT,
    { ...IMAGE, uploadUrl },
    { status, headers, body: bytesOf(body) },
  );

const UNKNOWN = { ok: false, error: { class: 'unknown', outcome: 'unknown' } };
const URN = 'urn:li:image:C4E10AQExampleImage';
const HOST = 'https://www.linkedin.com';
const GOOD = `${HOST}/dms-uploads/C4E10AQExampleImage/uploaded-image/0?ca=vector_ads&ut=example`;
const REST = GOOD.slice(HOST.length);

/** Whether the address is taken. Both operations must agree. */
function taken(uploadUrl: string): boolean {
  const answer = started({ image: URN, uploadUrl });
  try {
    const request = build({ uploadUrl });
    expect(request.url).toBe(uploadUrl);
    expect(answer).toEqual({ ok: true, value: { id: 'C4E10AQExampleImage', uploadUrl } });
    return true;
  } catch (error) {
    expect(error).toBeInstanceOf(TypeError);
    expect(answer).toMatchObject(UNKNOWN);
    // The address is never handed on, also not in the text of the error.
    expect(JSON.stringify(answer)).not.toContain('dms-uploads');
    return false;
  }
}

const HOSTILE: [string, string][] = [
  ['nothing', ''],
  ['no scheme', `//www.linkedin.com${REST}`],
  ['http', `http://www.linkedin.com${REST}`],
  ['another scheme', `ftp://www.linkedin.com${REST}`],
  ['another host', `https://example.com${REST}`],
  ['the host of the API', `https://api.linkedin.com${REST}`],
  ['the bare domain', `https://linkedin.com${REST}`],
  ['a host that begins as ours', `https://www.linkedin.com.evil.example${REST}`],
  ['a host that ends as ours', `https://evil-www.linkedin.com${REST}`],
  ['a host with a dot at its end', `https://www.linkedin.com.${REST}`],
  ['a host with a letter of another script', `https://www.l\u0456nkedin.com${REST}`],
  ['a host in full-width letters', `https://\uff57ww.linkedin.com${REST}`],
  ['an encoded host', `https://www%2Elinkedin.com${REST}`],
  ['a user', `https://user@www.linkedin.com${REST}`],
  ['a user and a password', `https://user:word@www.linkedin.com${REST}`],
  ['an empty user', `https://@www.linkedin.com${REST}`],
  ['our host as the user', `https://www.linkedin.com@evil.example${REST}`],
  [
    'our host as the user, with the password as path',
    `https://www.linkedin.com:a@evil.example${REST}`,
  ],
  ['port 443', `${HOST}:443${REST}`],
  ['another port', `${HOST}:8443${REST}`],
  ['an empty port', `${HOST}:${REST}`],
  ['a fragment', `${GOOD}#a`],
  ['an empty fragment', `${GOOD}#`],
  ['a fragment in the path', `${HOST}/dms-uploads/#/a`],
  ['another path', `${HOST}/rest/images`],
  ['no path', HOST],
  ['the folder without its slash', `${HOST}/dms-uploads`],
  ['a folder that begins as ours', `${HOST}/dms-uploads-other/a`],
  ['our folder further down', `${HOST}/redir/dms-uploads/a`],
  ['dots out of the folder', `${HOST}/dms-uploads/../redir?url=a`],
  ['dots inside the folder', `${HOST}/dms-uploads/a/../b`],
  ['dots out and back', `${HOST}/dms-uploads/../dms-uploads/a`],
  ['one dot', `${HOST}/dms-uploads/./a`],
  ['dots at the end', `${HOST}/dms-uploads/a/..`],
  ['encoded dots', `${HOST}/dms-uploads/%2e%2E/redir`],
  ['dots with an encoded slash', `${HOST}/dms-uploads/..%2fredir`],
  ['encoded slashes', `${HOST}/dms-uploads/a%2F..%2F..%2Fredir`],
  ['an encoded backslash', `${HOST}/dms-uploads/..%5credir`],
  ['a slash encoded twice', `${HOST}/dms-uploads/..%252fredir`],
  ['an encoded folder', `${HOST}/dms-uploads%2Fa`],
  ['a scheme in upper case', `HTTPS://www.linkedin.com${REST}`],
  ['a host in upper case', `https://WWW.LinkedIn.com${REST}`],
  ['a folder in upper case', `${HOST}/DMS-uploads/a`],
  ['backslashes after the scheme', `https:\\\\www.linkedin.com${REST}`],
  ['a backslash before a host', `${HOST}\\@evil.example${REST}`],
  ['a backslash in the path', `${HOST}/dms-uploads/..\\redir`],
  ['a backslash in the query', `${GOOD}\\`],
  ['a line break in the host', `https://www.linkedin.com\n.evil.example${REST}`],
  ['a line break in the path', `${HOST}/dms-uploads/a\r\nX-Other: 1`],
  ['a line break at the end', `${GOOD}\n`],
  ['a tab in the dots', `${HOST}/dms-uploads/.\t./redir`],
  ['a blank before', ` ${GOOD}`],
  ['a blank after', `${GOOD} `],
  ['a blank in the query', `${GOOD}&a=b c`],
  ['a no-break space', `${GOOD}\u00a0`],
  ['a zero', `${HOST}/dms-uploads/a\0`],
  ['a sign that is not ASCII', `${HOST}/dms-uploads/\u00e9`],
  ['a placeholder in the query', `${GOOD}&a={{secret:oauthAccessToken}}`],
  ['a placeholder in the path', `${HOST}/dms-uploads/{{secret:clientId}}`],
  ['half a placeholder', `${GOOD}&a={{`],
  ['a query over 4,000 bytes', `${HOST}/dms-uploads/a?${'a'.repeat(4_001)}`],
  ['more than 8,000 bytes', `${HOST}/dms-uploads/`.padEnd(8_001, 'a')],
];

describe('the address the token goes to', () => {
  it.each([
    GOOD,
    `${HOST}/dms-uploads/D4D10AQ_-x/feedshare-uploadedImage/0`,
    `${HOST}/dms-uploads/a?ut=a%2Fb%3D&url=https://example.com/../x&n={1}`,
    `${HOST}/dms-uploads/a?${'a'.repeat(4_000)}`,
    `${HOST}/dms-uploads/`.padEnd(8_000, 'a'),
  ])('is taken unchanged, %s', (address) => {
    expect(taken(address)).toBe(true);
  });

  it('is refused in at least 25 hostile forms', () => {
    expect(new Set(HOSTILE.map(([, address]) => address)).size).toBe(HOSTILE.length);
    expect(HOSTILE.length).toBeGreaterThanOrEqual(25);
  });
  it.each(HOSTILE)('is refused with %s', (_, address) => {
    expect(taken(address)).toBe(false);
  });

  it.each([null, undefined, 7, [GOOD], { href: GOOD }])('is refused when it is %j', (uploadUrl) => {
    expect(() => build({ uploadUrl })).toThrow(TypeError);
    expect(started({ image: URN, uploadUrl })).toMatchObject(UNKNOWN);
  });

  it('stays LinkedIn\u2019s with any sign put in at any place', () => {
    const signs = [...Array.from({ length: 128 }, (_, i) => String.fromCharCode(i))];
    signs.push(
      '..',
      '/../',
      '//',
      '%2f',
      '{{',
      '\\\\',
      ':443',
      '\u00a0',
      '\u2028',
      '\uff0f',
      '\u3002',
    );
    let accepted = 0;
    for (let at = 0; at <= GOOD.length; at += 1) {
      for (const sign of signs) {
        const uploadUrl = GOOD.slice(0, at) + sign + GOOD.slice(at);
        let request: { url: string };
        try {
          request = build({ uploadUrl });
        } catch {
          continue;
        }
        accepted += 1;
        const { href, host, pathname, username } = new URL(request.url);
        const right =
          request.url.startsWith(`${HOST}/dms-uploads/`) &&
          host === 'www.linkedin.com' &&
          username === '' &&
          pathname.startsWith('/dms-uploads/') &&
          href.startsWith(HOST + pathname) &&
          request.url.startsWith(HOST + pathname) &&
          !/[\s\\#]|\{\{/.test(request.url);
        if (!right) expect.fail(`accepted ${JSON.stringify(uploadUrl)}`);
      }
    }
    // Letters in the id or the query are harmless: the loop did try right addresses too.
    expect(accepted).toBeGreaterThan(1_000);
  });
});

describe('startImageUpload', () => {
  const start = (name: unknown, ctx: Partial<WireContext> = {}) =>
    startImageUpload.build({ ...BASE_CONTEXT, ...ctx }, { name: name as string });

  it.each<[string, unknown, Partial<WireContext>?]>([
    ['no name', undefined],
    ['an empty name', ''],
    ['a name of white space', ' \t'],
    ['a placeholder in the name', '{{secret:oauthAccessToken}}'],
    ['no page', 'a', { identityId: null }],
    ['a page that is no number', 'a', { identityId: 'example' }],
    ['an account that is no number', 'a', { accountId: 'x' }],
  ])('refuses %s', (_, name, ctx) => {
    expect(() => start(name, ctx)).toThrow(TypeError);
  });

  it.each([
    ['no image', { uploadUrl: GOOD }],
    ['an image of another kind', { uploadUrl: GOOD, image: 'urn:li:video:a' }],
    ['a bare id', { uploadUrl: GOOD, image: 'C4E10AQExampleImage' }],
    ['an id with a slash', { uploadUrl: GOOD, image: `${URN}/a` }],
    ['no address', { image: URN }],
    ['no value', undefined],
    ['a value that is a list', [URN, GOOD]],
  ])('is unknown with %s', (_, value) => {
    expect(started(value)).toMatchObject(UNKNOWN);
  });

  it('is unknown for another success status, and for an answer that is not JSON', () => {
    expect(started({ image: URN, uploadUrl: GOOD }, 201)).toMatchObject(UNKNOWN);
    const response = { status: 200, headers: {}, body: bytesOf('<html>') };
    expect(startImageUpload.parse(BASE_CONTEXT, { name: 'a' }, response)).toMatchObject(UNKNOWN);
  });
});

describe('uploadImage', () => {
  it('sends the bytes as they are, with two headers', () => {
    const bytes = new Uint8Array([0, 255, 10, 13]);
    expect(build({ bytes, mime: 'image/jpeg', url: 'https://example.com/a.jpg' })).toStrictEqual({
      method: 'PUT',
      url: IMAGE.uploadUrl,
      headers: {
        Authorization: 'Bearer {{secret:oauthAccessToken}}',
        'Content-Type': 'image/jpeg',
      },
      body: bytes,
      secrets: ['oauthAccessToken'],
    });
  });

  it.each([
    [1, undefined],
    [262_144, undefined],
    [262_145, 6_291_456],
    [6_291_456, 6_291_456],
  ])('asks for %i bytes the limit %s', (length, limit) => {
    expect(build({ bytes: new Uint8Array(length) }).maxRequestBytes).toBe(limit);
  });

  it.each<[string, object]>([
    ['no bytes', { bytes: null }],
    ['no bytes but a link', { bytes: null, url: 'https://example.com/a.jpg' }],
    ['empty bytes', { bytes: new Uint8Array() }],
    ['a text for the bytes', { bytes: 'abc' }],
    ['one byte too many', { bytes: new Uint8Array(6_291_457) }],
    ['another type', { mime: 'image/gif' }],
    ['a type with a line break', { mime: 'image/png\r\nX-Other: 1' }],
  ])('refuses %s', (_, input) => {
    expect(() => build(input)).toThrow(TypeError);
  });

  it.each<[string, string | null]>([
    ['C4E10AQExampleImage', GOOD],
    ['D4D10AQ_-x', `${HOST}/dms-uploads/D4D10AQ_-x/feedshare-uploadedImage/0`],
    ['D4D10AQ_-x', `${HOST}/dms-uploads/D4D10AQ_-x/uploaded-image/0?ut=b/c`],
    ['D4D10AQ_-x', `${HOST}/dms-uploads/sp/v2/D4D10AQ_-x/uploaded-image/B4DZ.4a_uDJ8AA-/0?ut=b`],
    ['D4D10AQ_-x', `${HOST}/dms-uploads/sp/D4D10AQ_-x/uploaded-image/0?ut=b`],
    ['D4D10AQ_-x', `${HOST}/dms-uploads/sp/sync/D4D10AQ_-x/uploaded-image/0?ut=b`],
    [`D4${'a'.repeat(98)}`, `${HOST}/dms-uploads/D4${'a'.repeat(98)}/uploaded-image/0`],
  ])('gives the id %s from the address', (id, address) => {
    expect(uploaded(address)).toEqual({ ok: true, value: { id } });
  });

  it.each<[string, string | null]>([
    ['is empty', `${HOST}/dms-uploads/`],
    ['is empty before a slash', `${HOST}/dms-uploads//a`],
    ['is too long', `${HOST}/dms-uploads/D4${'a'.repeat(99)}/uploaded-image/0`],
    ['is a word of the address', `${HOST}/dms-uploads/sp/v2/uploaded-image/0`],
    ['stands behind a word nobody knows', `${HOST}/dms-uploads/sp/v3/D4D10AQ_-x/uploaded-image/0`],
    ['has nothing behind it', `${HOST}/dms-uploads/D4D10AQ_-x`],
    ['has a second one behind it', `${HOST}/dms-uploads/D4D10AQ_-x/D4D10AQ_-y/uploaded-image/0`],
    ['has another sign', `${HOST}/dms-uploads/a.b/0`],
    ['is a URN', `${HOST}/dms-uploads/urn:li:image:a/0`],
    ['is on another host', `https://example.com${REST}`],
    ['is not there', null],
  ])('is unknown when the id %s', (_, address) => {
    expect(uploaded(address)).toMatchObject(UNKNOWN);
  });

  it.each([200, 202, 204, 302])('is unknown for the status %i', (status) => {
    expect(uploaded(GOOD, status)).toMatchObject(UNKNOWN);
  });

  it.each<[number, WireErrorClass]>([
    [400, 'invalid'],
    [401, 'auth'],
    [403, 'permission'],
    [404, 'notFound'],
    [409, 'conflict'],
    [413, 'invalid'],
    [415, 'invalid'],
    [422, 'invalid'],
    [429, 'rate'],
    [500, 'transient'],
    [503, 'transient'],
  ])('reads %i as %s, whatever the body', (status, kind) => {
    const words = 'daily BILLING_HOLD, the member is not authorized';
    const bodies = ['', '<html>', '{', JSON.stringify({ message: words, code: 'BILLING_HOLD' })];
    for (const body of bodies) {
      expect(uploaded(GOOD, status, body, { 'retry-after': '3' })).toMatchObject({
        ok: false,
        error: {
          class: kind,
          code: `${status}`,
          retryAfterMs: 3_000,
          outcome: kind === 'transient' ? 'unknown' : 'not_applied',
        },
      });
    }
  });

  it('has a note that names the id to use, and forbids a redirect', () => {
    const { confirmed, note } = WIRE_NOTES.uploadImage ?? {};
    expect(confirmed).toBe(false);
    expect(note).toContain('use the id that startImageUpload gave');
    expect(note).toContain('must not follow a redirect');
  });
});

describe('imageState', () => {
  const { imageState } = linkedinAds;
  const imageId = 'a_B-9';
  const read = (body: object, status = 200) =>
    imageState.parse(
      BASE_CONTEXT,
      { imageId },
      { status, headers: {}, body: bytesOf(JSON.stringify(body)) },
    );
  const of = (status: unknown, id: unknown = `urn:li:image:${imageId}`) => read({ id, status });

  it('asks by the URN of the image, with its _ and -', () => {
    const { method, url } = imageState.build(BASE_CONTEXT, { imageId });
    expect(method).toBe('GET');
    expect(url).toBe('https://api.linkedin.com/rest/images/urn%3Ali%3Aimage%3Aa_B-9');
  });

  it.each(['', 'a/b', 'urn:li:image:a', 'a'.repeat(101)])('refuses the id %s', (id) => {
    expect(() => imageState.build(BASE_CONTEXT, { imageId: id })).toThrow(TypeError);
  });

  it.each([
    ['AVAILABLE', 'ready'],
    ['PROCESSING_FAILED', 'failed'],
    ['PROCESSING', 'waiting'],
    ['WAITING_UPLOAD', 'waiting'],
    ['A_WORD_NOBODY_KNOWS', 'waiting'],
    ['available', 'waiting'],
  ])('reads %s as %s', (status, state) => {
    expect(of(status)).toStrictEqual({ ok: true, value: { id: imageId, state } });
  });

  it.each([undefined, null, '', 1, true, ['AVAILABLE']])('cannot read the status %j', (status) => {
    expect(of(status)).toMatchObject(UNKNOWN);
  });

  it.each([null, 'urn:li:image:other', 'urn:li:video:a_B-9', 7])(
    'is unknown for the id %j',
    (id) => {
      expect(of('AVAILABLE', id)).toMatchObject(UNKNOWN);
    },
  );

  it('is ready at 200 alone, and names no account', () => {
    for (const status of [201, 204, 404, 500]) {
      expect(read({ id: `urn:li:image:${imageId}`, status: 'AVAILABLE' }, status).ok).toBe(false);
    }
    expect(wire.accountOf(imageState.build(BASE_CONTEXT, { imageId }))).toBeNull();
  });
});
