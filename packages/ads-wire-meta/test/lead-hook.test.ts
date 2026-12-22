// @vitest-environment node
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { leadHook } from '../src/lead-hook.ts';
import { brokenAnswers } from './broken.ts';

const HEADER = 'x-hub-signature-256';
const SECRET = '0123456789abcdef0123456789abcdef';

const bytes = (text: string) => new TextEncoder().encode(text);
const hexOf = (body: Uint8Array, secret = SECRET) =>
  createHmac('sha256', secret).update(body).digest('hex');
const signed = (body: Uint8Array, secret = SECRET) => ({
  [HEADER]: `sha256=${hexOf(body, secret)}`,
});

const change = (leadgen_id: unknown, more: object = {}) => ({
  field: 'leadgen',
  value: { leadgen_id, page_id: '3001', form_id: '9001', created_time: 1_797_724_800 },
  ...more,
});
const entry = (id: unknown, ...changes: unknown[]) => ({ id, time: 1_797_724_801, changes });
const notice = (...entries: unknown[]) => ({ object: 'page', entry: entries });
const read = (json: unknown) =>
  leadHook.read(bytes(typeof json === 'string' ? json : JSON.stringify(json)));
const page = (routeId: string, ...leadIds: string[]) => ({ routeKind: 'page', routeId, leadIds });

const BODY = bytes(JSON.stringify(notice(entry('3001', change('910000000000001')))));

describe('verify', () => {
  it('hook-cut: a right header is true, also over bytes that are no UTF-8, and over none', () => {
    const escaped = bytes('{"name":"\\u00e4"}');
    for (const body of [BODY, escaped, Uint8Array.of(0xff, 0, 0xc3, 0x28), new Uint8Array()]) {
      expect(leadHook.verify(signed(body), body, SECRET)).toBe(true);
      expect(leadHook.verify({ host: 'x', ...signed(body) }, Buffer.from(body), SECRET)).toBe(true);
    }
    // RFC 4231, test cases 2 and 6: a short key and one longer than a block.
    const known = '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843';
    const text = bytes('what do ya want for nothing?');
    expect(leadHook.verify({ [HEADER]: `sha256=${known}` }, text, 'Jefe')).toBe(true);
    for (const secret of ['a'.repeat(64), 'a'.repeat(65), 'ä'.repeat(5_000)]) {
      expect(leadHook.verify(signed(BODY, secret), BODY, secret)).toBe(true);
    }
  });

  it('hook-forged: another secret, another body or an empty secret is false', () => {
    const good = signed(BODY);
    for (const secret of [`${SECRET}0`, SECRET.slice(1), SECRET.toUpperCase(), 'x']) {
      expect(leadHook.verify(good, BODY, secret)).toBe(false);
    }
    const other = BODY.slice();
    other[10] = (other[10] ?? 0) ^ 1;
    for (const body of [other, BODY.slice(1), BODY.slice(0, -1), Uint8Array.of(...BODY, 10)]) {
      expect(leadHook.verify(good, body, SECRET)).toBe(false);
    }
    for (const secret of ['', ' ', '\n']) {
      expect(leadHook.verify(signed(BODY, secret), BODY, secret)).toBe(false);
    }
    // The same JSON, written again.
    const spaced = bytes(JSON.stringify(JSON.parse(new TextDecoder().decode(BODY)), null, 1));
    expect(leadHook.verify(good, spaced, SECRET)).toBe(false);
  });

  it('hook-forged: every single changed digit is false, the last byte included', () => {
    const hex = hexOf(BODY);
    for (let at = 0; at < 64; at += 1) {
      const digit = (Number.parseInt(hex.charAt(at), 16) ^ 1).toString(16);
      const forged = `sha256=${hex.slice(0, at)}${digit}${hex.slice(at + 1)}`;
      expect(leadHook.verify({ [HEADER]: forged }, BODY, SECRET)).toBe(false);
    }
  });

  it('hook-forged: another prefix, or a good signature under another name, is false', () => {
    const hex = hexOf(BODY);
    for (const prefix of ['', 'sha1=', 'SHA256=', 'sha256', 'sha256:', 'sha256==', ' sha256=']) {
      expect(leadHook.verify({ [HEADER]: `${prefix}${hex}` }, BODY, SECRET)).toBe(false);
    }
    const sha1 = createHmac('sha1', SECRET).update(BODY).digest('hex');
    for (const headers of [
      { 'x-hub-signature': `sha1=${sha1}` },
      { 'x-hub-signature': `sha256=${hex}` },
      Object.create(signed(BODY)),
      JSON.parse(`{"__proto__":{"${HEADER}":"sha256=${hex}"}}`),
    ]) {
      expect(leadHook.verify(headers, BODY, SECRET)).toBe(false);
    }
  });

  it('hook-cut: a missing, short, long, upper-case or other header is false, never a throw', () => {
    const hex = hexOf(BODY);
    const good = `sha256=${hex}`;
    const headers: unknown[] = [
      ...['', 'sha256=', good.slice(0, -1), good.slice(0, -2), `${good}0`, `${good}00`],
      ...[`sha256=${hex.toUpperCase()}`, `sha256=${'g'.repeat(64)}`, `sha256=0x${hex.slice(2)}`],
      ...[`${good}\n`, `${good} `, `\n${good}`, `${good},${good}`, `${good}, ${good}`],
      ...[`sha256=${hex.slice(0, 32)}\n ${hex.slice(32)}`, `sha256=${'٣'.repeat(64)}`],
      ...[undefined, null, 7, {}, [good], good.repeat(10_000)],
    ];
    for (const header of headers) {
      expect(leadHook.verify({ [HEADER]: header } as never, BODY, SECRET)).toBe(false);
    }
    for (const none of [{}, null, undefined, 'x', [good]]) {
      expect(leadHook.verify(none as never, BODY, SECRET)).toBe(false);
    }
  });

  it('hook-cut: a secret or a body of another type is false, never a throw', () => {
    for (const odd of [undefined, null, 7, {}, []]) {
      expect(leadHook.verify(signed(BODY), BODY, odd as never)).toBe(false);
      expect(leadHook.verify(signed(BODY), odd as never, SECRET)).toBe(false);
    }
    const text = new TextDecoder().decode(BODY);
    expect(leadHook.verify(signed(BODY), text as never, SECRET)).toBe(false);
  });
});

describe('read', () => {
  it("hook-read: Meta's own example", () => {
    const example =
      '{"object":"page","entry":[{"id":153125381133,"time":1438292065,"changes":[{"field":"leadgen",' +
      '"value":{"leadgen_id":123123123123,"page_id":123123123,"form_id":12312312312,' +
      '"adgroup_id":12312312312,"ad_id":12312312312,"created_time":1440120384}}]}]}';
    expect(read(example)).toEqual([page('153125381133', '123123123123')]);
  });

  it('hook-read: one entry per Page with all its leads, each once', () => {
    const json = notice(
      entry('3001', change('1'), change('2')),
      entry('3002', change('3')),
      entry(3001, change('2'), change('4')),
    );
    expect(read(json)).toEqual([page('3001', '1', '2', '4'), page('3002', '3')]);
  });

  it('hook-read: no digit of a long bare id is lost', () => {
    const json =
      '{"object":"page","entry":[{"id":10000000000000003,"changes":' +
      '[{"field":"leadgen","value":{"leadgen_id":91000000000000001}}]}]}';
    expect(read(json)).toEqual([page('10000000000000003', '91000000000000001')]);
  });

  it('hook-read: other changes and ids that are none are left out, the leads beside them stay', () => {
    const odd = ['x', '', '1 ', '-1', -1, 1.5, null, {}, ['1'], true, '9'.repeat(400), '٣'];
    const json = notice(
      entry('3001', change('9', { field: 'feed' }), change('1'), null, 7, { field: 'leadgen' }),
      entry('3001', ...odd.map((id) => change(id)), change('2')),
      ...odd.map((id) => entry(id, change('8'))),
      entry('3002', change('9', { field: 'feed' })),
    );
    expect(read(json)).toEqual([page('3001', '1', '2')]);
  });

  it('hook-read: no lead, or no notification of a Page, gives null', () => {
    for (const json of [
      ...['', '{', 'null', '[]', '7', '"page"', {}, notice(), notice(entry('3001'))],
      ...[{ object: 'page' }, { object: 'page', entry: { 0: entry('3001', change('1')) } }],
      { ...notice(entry('3001', change('1'))), object: 'user' },
      notice(entry('3001', change('1', { field: 'feed' }))),
      notice({ id: '3001', changes: { 0: change('1') } }),
      '{"__proto__":{"object":"page","entry":[{"id":"1","changes":[]}]}}',
      '{"object":"page","entry":[{"__proto__":{"id":"1"},"changes":[{"field":"leadgen"}]}]}',
    ]) {
      expect(read(json)).toBeNull();
    }
    expect(leadHook.read(Uint8Array.of(0xff, 0xfe))).toBeNull();
    for (const none of [null, undefined, 7]) expect(leadHook.read(none as never)).toBeNull();
  });

  it('hook-read: a huge notification is read whole', () => {
    const ids = Array.from({ length: 50_000 }, (_, i) => `${910_000_000_000_000 + i}`);
    expect(read(notice(entry('3001', ...ids.map((id) => change(id)))))).toEqual([
      page('3001', ...ids),
    ]);
    expect(read('['.repeat(1_000_000))).toBeNull();
    expect(read(`${'['.repeat(100_000)}${']'.repeat(100_000)}`)).toBeNull();
  });

  it('hook-read: 1,000 broken bodies never throw, and only ids come out', () => {
    const samples = [notice(entry('3001', change('1'), change('2')), entry('3002', change('3')))];
    let found = 0;
    for (const { body } of brokenAnswers(10, 1_000, samples)) {
      const pages = leadHook.read(body);
      if (pages === null) continue;
      found += 1;
      expect(pages.length).toBeGreaterThan(0);
      for (const { routeKind, routeId, leadIds } of pages) {
        expect(routeKind).toBe('page');
        expect(leadIds.length).toBeGreaterThan(0);
        for (const id of [routeId, ...leadIds]) expect(id).toMatch(/^\d{1,20}$/);
      }
    }
    expect(found).toBeGreaterThan(0);
    expect(found).toBeLessThan(1_000);
  });
});
