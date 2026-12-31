// The lead hook (Q41.917): one header form is believed, and `read` takes ids and nothing else.
// The fixtures run in `conformance.test.ts`; `lead-hook.node.test.ts` compares with node:crypto.
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { describe, expect, it } from 'vitest';
import { wire } from '../src/index.ts';
import type { WireLeadHook } from '../src/wire.ts';

const hook = wire.leadHook as WireLeadHook;
const secret = 'made-up-app-secret-0001';
const sign = (data: string, key = secret) =>
  bytesToHex(hmac(sha256, utf8ToBytes(key), utf8ToBytes(data)));

const text =
  '{"object":1,"entry":[{"id":7300000000000000001,"advertiser_id":7000000000000000001}]}';
const body = utf8ToBytes(text);
const right = sign(text);
const signed = { 'x-open-signature': right };
const header = (value: string): Record<string, string> => ({ 'x-open-signature': value });

/** `right` with another first or last character. */
const other = (char: string) => (char === '0' ? '1' : '0');
const firstWrong = other(right.charAt(0)) + right.slice(1);
const lastWrong = right.slice(0, -1) + other(right.charAt(63));
const stamped = `t=1614334356,s=${sign(`1614334356.${text}`)}`;

const REFUSED: [string, Record<string, string>][] = [
  ['no header at all', {}],
  ['only other headers', { 'content-type': 'application/json' }],
  ['only tiktok-signature, however right', { 'tiktok-signature': stamped }],
  ['only tiktok-signature with the right hex', { 'tiktok-signature': right }],
  ['the other form under the right name', header(stamped)],
  ['the header under another name', { 'x-signature': right }],
  ['the name not in lower case', { 'X-Open-Signature': right }],
  ['an empty value', header('')],
  ['upper case', header(right.toUpperCase())],
  ['a prefix sha256=', header(`sha256=${right}`)],
  ['a prefix 0x', header(`0x${right}`)],
  ['a space before', header(` ${right}`)],
  ['a space after', header(`${right} `)],
  ['a line break after', header(`${right}\n`)],
  ['quotes', header(`"${right}"`)],
  ['two values joined by a comma', header(`${right}, ${right}`)],
  ['two values without a space', header(`${right},${right}`)],
  ['a list of two values', header([right, right] as unknown as string)],
  ['a list of one value', header([right] as unknown as string)],
  ['one character short', header(right.slice(0, 63))],
  ['one character long', header(`${right}0`)],
  ['the first character wrong', header(firstWrong)],
  ['the last character wrong', header(lastWrong)],
  ['64 characters that are no hex', header('g'.repeat(64))],
  ['64 zeros', header('0'.repeat(64))],
  ['a value of 1,000,000 characters', header(right.repeat(15_625))],
  ['the signature of another secret', header(sign(text, `${secret}x`))],
  ['a hash without the secret', header(bytesToHex(sha256(body)))],
  ['an inherited header', Object.create(signed) as Record<string, string>],
];

describe('leadHook.verify', () => {
  it('believes the signature of the raw bytes', () => {
    expect(hook.verify(signed, body, secret)).toBe(true);
    expect(hook.verify({ ...signed, 'tiktok-signature': 'x' }, body, secret)).toBe(true);
  });

  it('has more than fifteen headers to refuse', () => {
    expect(REFUSED.length).toBeGreaterThanOrEqual(15);
  });

  it.each(REFUSED)('refuses %s', (_, headers) => {
    expect(hook.verify(headers, body, secret)).toBe(false);
  });

  it('refuses every header when the secret is empty, the signature with an empty key too', () => {
    expect(hook.verify(header(sign(text, '')), body, '')).toBe(false);
    expect(hook.verify(signed, body, '')).toBe(false);
  });

  it('refuses the same JSON written with other spaces, both ways', () => {
    const spaced = JSON.stringify({ object: 1, entry: [{ id: '1', advertiser_id: '2' }] }, null, 1);
    const tight = JSON.stringify(JSON.parse(spaced));
    expect(hook.verify(header(sign(tight)), utf8ToBytes(spaced), secret)).toBe(false);
    expect(hook.verify(header(sign(spaced)), utf8ToBytes(tight), secret)).toBe(false);
    expect(hook.verify(header(sign(spaced)), utf8ToBytes(spaced), secret)).toBe(true);
  });

  it('takes the bytes as they are: it neither escapes nor unescapes', () => {
    const escaped = '{"name":"\\u00e4\\u00f6\\u00e5"}';
    const unescaped = '{"name":"\u00e4\u00f6\u00e5"}';
    expect(hook.verify(header(sign(escaped)), utf8ToBytes(escaped), secret)).toBe(true);
    expect(hook.verify(header(sign(escaped)), utf8ToBytes(unescaped), secret)).toBe(false);
    expect(hook.verify(header(sign(unescaped)), utf8ToBytes(escaped), secret)).toBe(false);
  });
});

const read = (json: string) => hook.read(utf8ToBytes(json));
const call = (...entries: string[]) => `{"object":1,"entry":[${entries.join(',')}]}`;
const account = (routeId: string, ...leadIds: string[]) => ({
  routeKind: 'account',
  routeId,
  leadIds,
});
const form = (routeId: string, ...leadIds: string[]) => ({ routeKind: 'form', routeId, leadIds });

describe('leadHook.read', () => {
  it('reads ids of 19 digits alike as numbers and as text, digit for digit', () => {
    const numbers = call(
      '{"id":7300000000000000001,"advertiser_id":7000000000000000001}',
      '{"id":9223372036854775807,"page_id":7200000000000000003}',
    );
    const texts = numbers.replace(/(\d{19})/g, '"$1"');
    const routes = [
      account('7000000000000000001', '7300000000000000001'),
      form('7200000000000000003', '9223372036854775807'),
    ];
    expect(read(numbers)).toStrictEqual(routes);
    expect(read(texts)).toStrictEqual(routes);
  });

  it('joins the entries of one route, in order, and keeps every id', () => {
    const entry = (id: number, rest: string) => `{"id":${id},${rest}}`;
    const json = call(
      entry(11, '"advertiser_id":1'),
      entry(12, '"page_id":1'),
      entry(13, '"advertiser_id":2,"page_id":1'),
      entry(14, '"advertiser_id":1'),
      entry(14, '"advertiser_id":1,"lead_source":"INSTANT_FORM"'),
      entry(15, '"advertiser_id":0,"page_id":1'),
      entry(16, '"advertiser_id":"","page_id":1'),
      entry(17, '"advertiser_id":null,"page_id":1'),
    );
    // An account and a form with the same number are two routes.
    expect(read(json)).toStrictEqual([
      account('1', '11', '14', '14'),
      form('1', '12', '15', '16', '17'),
      account('2', '13'),
    ]);
  });

  it('takes 1,000 entries of one call', () => {
    const entries = Array.from({ length: 1000 }, (_, i) => `{"id":${i + 1},"advertiser_id":5}`);
    const ids = entries.map((_, i) => String(i + 1));
    expect(read(call(...entries))).toStrictEqual([account('5', ...ids)]);
  });

  it('leaves out leads from direct messages, whatever else they name', () => {
    const direct = '{"lead_source":"DIRECT_MESSAGE"}';
    expect(read(call(direct))).toStrictEqual([]);
    expect(read(call(direct, '{"id":1,"advertiser_id":2}'))).toStrictEqual([account('2', '1')]);
    expect(read(call())).toStrictEqual([]);
  });

  it('gives no answer of the person', () => {
    const changes =
      '[{"field":"email","value":"made-up@example.com"},{"field":"id","value":{"id":9}}]';
    const entry = `{"id":1,"advertiser_id":2,"page_name":"Name","changes":${changes}}`;
    expect(read(call(entry))).toStrictEqual([account('2', '1')]);
  });

  const good = '{"id":1,"advertiser_id":2}';
  it.each<[string, string]>([
    ['an empty body', ''],
    ['no JSON', 'lead'],
    ['cut JSON', call(good).slice(0, -1)],
    ['null', 'null'],
    ['a list', `[${call(good)}]`],
    ['no object', `{"entry":[${good}]}`],
    ['another object', `{"object":2,"entry":[${good}]}`],
    ['object as text', `{"object":"1","entry":[${good}]}`],
    ['no entry', '{"object":1}'],
    ['an entry that is no list', `{"object":1,"entry":${good}}`],
    ['an entry that is null', call(good, 'null')],
    ['no lead id', call(good, '{"advertiser_id":2}')],
    ['a lead id 0', call(good, '{"id":0,"advertiser_id":2}')],
    ['a lead id of zeros', call(good, '{"id":"000","advertiser_id":2}')],
    ['an empty lead id', call(good, '{"id":"","advertiser_id":2}')],
    ['a lead id that is no number', call(good, '{"id":"abc","advertiser_id":2}')],
    ['a lead id with a sign', call(good, '{"id":-1,"advertiser_id":2}')],
    ['a lead id of 19 digits with a fraction', call('{"id":7300000000000000001.5,"page_id":1}')],
    ['a lead id with an exponent', call('{"id":7.3e18,"page_id":1}')],
    ['neither account nor form', call(good, '{"id":3}')],
    ['account and form 0', call(good, '{"id":3,"advertiser_id":0,"page_id":"0"}')],
    ['only a form library', call('{"id":3,"library_id":7400000000000000001}')],
    ['nesting too deep to read', `{"object":1,"entry":${'['.repeat(500_000)}`],
    ['nesting too deep, closed', `${'['.repeat(500_000)}${']'.repeat(500_000)}`],
  ])('answers null for %s', (_, json) => {
    expect(read(json)).toBeNull();
  });

  it('answers null for bytes that are not UTF-8', () => {
    const bytes = utf8ToBytes(call('{"id":1,"advertiser_id":2,"page_name":"x"}'));
    bytes[bytes.indexOf('x'.charCodeAt(0))] = 0xff;
    expect(hook.read(bytes)).toBeNull();
  });
});
