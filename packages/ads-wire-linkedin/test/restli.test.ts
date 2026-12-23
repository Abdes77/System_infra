// @vitest-environment node
// Q41.1007: no id, URN, text or cursor leaves its place in an address, the credential stands in one
// header by its name, and the limits hold. Also the ids with their URNs, and the JSON of answers.
import { describe, expect, it } from 'vitest';
import { bareId, idOf, idOrUrn, type UrnKind, urn } from '../src/ids.ts';
import { nextStart, readJson } from '../src/json.ts';
import { type RestRequest, restRequest } from '../src/request.ts';
import { fields, list, record, value } from '../src/restli.ts';

const ROOT = 'https://api.linkedin.com/rest/';
const get = (r: Partial<RestRequest>) => restRequest({ method: 'GET', path: ['adAccounts'], ...r });

const HOSTILE = [
  ...[
    '/',
    '?',
    '#',
    '&',
    ',',
    ')',
    '%',
    '..',
    '../../v2/me',
    '\r\nX-Other: 1',
    '\n',
    '{{secret:x}}',
  ],
  ...["!'()*", 'a=b&account=9', '%2F', '+ ;:@$[]\\"<>', 'Dächer Ünal', '屋根', 'سقف', '🏠'],
  '1),account:(values:List(2',
];

describe('a value in an address', () => {
  it.each(HOSTILE)('%j stays inside its place', (text) => {
    const { written } = value(text);
    expect(written).toMatch(/^(?:[A-Za-z0-9_.~-]|%[0-9A-F]{2})+$/);
    expect(decodeURIComponent(written)).toBe(text);

    const { url } = get({
      path: ['adAccounts', value(`x${text}`), 'creatives'],
      query: [
        ['q', value(text)],
        ['ids', list([value(text), value('2')])],
        ['search', record([['name', record([['values', list([value(text)])]])]])],
        ['pageToken', value(text)],
      ],
    });
    expect(url).not.toContain('{{');
    const read = new URL(url);
    const place = read.pathname.split('/');
    expect([place.length, place[2], place[4]]).toEqual([5, 'adAccounts', 'creatives']);
    expect(decodeURIComponent(place[3] ?? '')).toBe(`x${text}`);
    expect([...read.searchParams]).toEqual([
      ['q', text],
      ['ids', `List(${text},2)`],
      ['search', `(name:(values:List(${text})))`],
      ['pageToken', text],
    ]);
    // Before decoding, only our own signs of Rest.li are plain.
    expect(read.search.replace(/[^(),]/g, '')).toBe('(,)((()))');
    expect(read.hash).toBe('');
  });

  it('is refused as a path segment of dots or of nothing, and with half a character', () => {
    for (const text of ['', '.', '..']) {
      expect(() => get({ path: ['adAccounts', value(text)] })).toThrow(TypeError);
    }
    expect(() => value('')).toThrow(TypeError);
    expect(() => value('a\ud83d')).toThrow(TypeError);
    expect(() => value(5 as never)).toThrow(TypeError);
  });

  it('must go through value(): a plain part is a name of ours', () => {
    for (const text of ['1', '..', 'a/b', 'a?b', 'a%2F', '', 'a:b', 'a,b']) {
      expect(() => get({ path: [text] })).toThrow(TypeError);
      expect(() => get({ query: [[text, value('1')]] })).toThrow(TypeError);
      expect(() => record([[text, value('1')]])).toThrow(TypeError);
      expect(() => fields([text])).toThrow(TypeError);
    }
    expect(() => get({ path: [] })).toThrow(TypeError);
    expect(fields(['id', 'name']).written).toBe('id,name');
  });
});

describe('a request', () => {
  const always = {
    Authorization: 'Bearer {{secret:oauthAccessToken}}',
    'LinkedIn-Version': '202611',
    'X-Restli-Protocol-Version': '2.0.0',
  };

  it('has the headers, and only the members it needs', () => {
    expect(get({})).toEqual({
      ...{ method: 'GET', url: `${ROOT}adAccounts`, headers: always },
      secrets: ['oauthAccessToken'],
    });
    const post = { method: 'POST', body: { a: '1' }, maxResponseBytes: 5 } as const;
    expect(get({ ...post, restliMethod: 'PARTIAL_UPDATE' })).toEqual({
      method: 'POST',
      url: `${ROOT}adAccounts`,
      headers: {
        ...always,
        'Content-Type': 'application/json',
        'X-RestLi-Method': 'PARTIAL_UPDATE',
      },
      body: '{"a":"1"}',
      secrets: ['oauthAccessToken'],
      maxResponseBytes: 5,
    });
  });

  it('is as long as the limits allow and not one byte longer', () => {
    const query = (n: number) => get({ query: [['q', value('a'.repeat(n - 2))]] });
    expect(new URL(query(4_000).url).search).toHaveLength(4_001);
    expect(() => query(4_001)).toThrow(TypeError);
    const address = (n: number) => get({ path: [value('a'.repeat(n - ROOT.length))] });
    expect(address(8_000).url).toHaveLength(8_000);
    expect(() => address(8_001)).toThrow(TypeError);
    // Two bytes a letter, and the two quotes.
    const body = (letters: number) => get({ method: 'POST', body: 'é'.repeat(letters) });
    expect(new TextEncoder().encode(body(131_071).body as string)).toHaveLength(262_144);
    expect(() => body(131_072)).toThrow(TypeError);
  });

  it('is refused with a placeholder anywhere in the body, or a body that is no JSON', () => {
    const bad = ['{{secret:x}}', { a: [{ b: 'x {{secret:' }] }, { '{{secret:a}}': 1 }, () => 1];
    for (const body of bad) expect(() => get({ method: 'POST', body })).toThrow(TypeError);
    expect(get({ method: 'POST', body: '{{name}}' }).body).toBe('"{{name}}"');
  });
});

describe('ids and URNs', () => {
  it.each<[UrnKind, string, string]>([
    ['sponsoredAccount', '510000001', 'urn:li:sponsoredAccount:510000001'],
    ['image', 'C4E10AQFoyyAjHPMQuQ', 'urn:li:image:C4E10AQFoyyAjHPMQuQ'],
    ['person', '-f_Ut43FoQ', 'urn:li:person:-f_Ut43FoQ'],
    ['leadGenFormResponse', 'aaaa-0000-5', 'urn:li:leadGenFormResponse:aaaa-0000-5'],
    ['llaPartnerConversion', '104012', 'urn:lla:llaPartnerConversion:104012'],
  ])('%s: there and back', (kind, id, text) => {
    expect(urn(kind, id)).toBe(text);
    for (const form of [text, encodeURIComponent(text)]) {
      expect([idOf(form, kind), idOrUrn(form, kind)]).toEqual([id, id]);
    }
    expect([idOf(id, kind), idOrUrn(id, kind)]).toEqual([null, id]);
  });

  it('of another form are refused', () => {
    const bad = [...HOSTILE, '', '-1', '1.0', '1e3', ' 1', '1\n', '٣', '1'.repeat(31), 'abc'];
    for (const id of bad) {
      expect(() => urn('sponsoredCampaign', id), id).toThrow(TypeError);
      expect(() => bareId('sponsoredCampaign', id), id).toThrow(TypeError);
      expect(idOf(`urn:li:sponsoredCampaign:${id}`, 'sponsoredCampaign'), id).toBeNull();
      expect(idOrUrn(id, 'sponsoredCampaign'), id).toBeNull();
    }
    for (const id of HOSTILE) expect(() => urn('person', id), id).toThrow(TypeError);
    expect(() => urn('sponsoredCampaign', 5 as never)).toThrow(TypeError);
    for (const other of [
      'urn:li:sponsoredCampaignGroup:1',
      'x urn:li:sponsoredCampaign:1',
      1,
      null,
    ]) {
      expect(idOf(other, 'sponsoredCampaign')).toBeNull();
    }
  });
});

describe('the JSON of an answer', () => {
  const read = (text: string) => readJson(new TextEncoder().encode(text));

  it('keeps as text each number that is not a safe integer in plain digits', () => {
    const text = '{"id":6755260984438374400,"n":[12.50,1e3,-7,9007199254740991,"5"],"x":null}';
    const n = ['12.50', '1e3', -7, 9007199254740991, '5'];
    expect(read(text)).toEqual({ ok: true, value: { id: '6755260984438374400', n, x: null } });
  });

  it('is not ok when it is cut, empty, not UTF-8 or very deep', () => {
    for (const text of ['', '{"a":', '<html>', '['.repeat(200_000) + ']'.repeat(200_000)]) {
      expect(read(text)).toEqual({ ok: false });
    }
    expect(readJson(new Uint8Array([0x22, 0xff, 0x22]))).toEqual({ ok: false });
  });

  const link = [{ rel: 'next', href: '/rest/x' }];
  it.each<[string, number, object | undefined, string | null]>([
    ['a full page', 100, { start: 200, count: 100, links: [] }, '300'],
    ['a short page', 99, { start: 200, count: 100, links: [] }, null],
    ['an empty page', 0, { start: 200, count: 100, links: link, total: 900 }, null],
    ['a server that allows less', 50, { start: 200, count: 50, links: [] }, '250'],
    ['a next link on a short page', 7, { count: 100, links: link }, '207'],
    ['another link on a short page', 7, { count: 100, links: [{ rel: 'prev' }] }, null],
    ['a total above the rows read', 7, { count: 100, total: 208 }, '207'],
    ['a total that is reached', 7, { count: 100, total: 207 }, null],
    ['no paging, full', 100, undefined, '300'],
    ['no paging, short', 99, undefined, null],
    ['paging of wrong types', 7, { count: '5', total: '900', links: 'next' }, null],
  ])('nextStart: %s', (_, rows, paging, next) => {
    expect(nextStart({ elements: Array(rows).fill({}), paging }, 200, 100)).toBe(next);
  });

  it('nextStart: the end when there are no elements to count', () => {
    for (const answer of [null, [], 'x', {}, { elements: {} }]) {
      expect(nextStart(answer, 0, 100)).toBeNull();
    }
  });
});
