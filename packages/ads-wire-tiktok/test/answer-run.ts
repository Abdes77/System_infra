import { describe, expect, it } from 'vitest';
import { at, idAt, listAt, readAnswer, readJson, textAt, wholeAt } from '../src/answer.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const answer = (text: string, status = 200) =>
  readAnswer({ status, headers: {}, body: bytes(text) });

/** The answer tests; `windowType` is `typeof window` in the environment they are meant for. */
export function registerAnswerTests(windowType: string): void {
  describe(`numbers in an answer (window: ${windowType})`, () => {
    it('runs in the environment it is meant for', () => {
      expect(typeof window).toBe(windowType);
    });

    it('gives whole numbers of 16 digits and more as text', () => {
      const text =
        '{"a":7000000000000000001,"b":[1234567890123456,-7000000000000000001],"c":{"d":12345678901234567890123}}';
      expect(readJson(text)).toEqual({
        a: '7000000000000000001',
        b: ['1234567890123456', '-7000000000000000001'],
        c: { d: '12345678901234567890123' },
      });
      expect(readJson('7000000000000000001')).toBe('7000000000000000001');
    });

    it('leaves every number a double holds a number', () => {
      const text = '[0,-0,1,123456789012345,1.10,25.5,0.01,1e3,1.5E-7,0.30000000000000004,1.2e25]';
      const numbers = [0, -0, 1, 123456789012345, 1.1, 25.5, 0.01, 1_000, 1.5e-7];
      expect(readJson(text)).toEqual([...numbers, 0.30000000000000004, 1.2e25]);
    });

    it('gives any other number a double would change as text', () => {
      const texts = ['90071992547409.91', '0.12345678901234567891', '1e400', '1e-400'];
      expect(readJson(`[${texts.join(',')}]`)).toEqual(texts);
      const long = `0.${'0'.repeat(200_000)}1`;
      expect(readJson(long)).toBe(long);
    });

    it('changes nothing in a string', () => {
      const text = 'Sale 7000000000000000001 \u00e5 "x": 7000000000000000001, 1e400';
      expect(readJson(JSON.stringify({ [text]: text }))).toEqual({ [text]: text });
      expect(readJson('"7000000000000000001"')).toBe('7000000000000000001');
    });
  });

  describe(`readAnswer (window: ${windowType})`, () => {
    it('gives the data of code 0', () => {
      const text = '{"code":0,"message":"OK","request_id":"1","data":{"id":7000000000000000001}}';
      expect(answer(text)).toEqual({ ok: true, data: { id: '7000000000000000001' } });
      expect(answer(`\ufeff${text}`).ok).toBe(true);
      expect(answer('{"code":0,"message":"OK"}')).toEqual({ ok: true, data: undefined });
    });

    it('goes by the code, whatever the HTTP status says', () => {
      const body = '{"code":40105,"message":"Invalid access\\ntoken","data":{}}';
      for (const status of [200, 401, 404, 503]) {
        expect(answer(body, status)).toEqual({
          ok: false,
          error: {
            class: 'auth',
            code: '40105',
            message: 'Invalid accesstoken',
            retryAfterMs: null,
            field: null,
            outcome: 'not_applied',
          },
        });
        expect(answer('{"code":0,"data":{}}', status)).toEqual({ ok: true, data: {} });
      }
    });

    it('keeps a code it does not know, without a message too', () => {
      expect(answer('{"code":7000000000000000001}')).toMatchObject({
        ok: false,
        error: { class: 'unknown', code: '7000000000000000001', message: '' },
      });
      expect(answer('{"code":20001,"data":{}}')).toMatchObject({
        ok: false,
        error: { class: 'unknown', code: '20001', outcome: 'unknown' },
      });
      // Text is not the form TikTok's page gives: an error is still an error, a success is none.
      expect(answer('{"code":"40105"}')).toMatchObject({ ok: false, error: { class: 'auth' } });
      expect(answer('{"code":"0","data":{}}')).toMatchObject({
        ok: false,
        error: { class: 'unknown', outcome: 'unknown' },
      });
    });

    it.each([
      '',
      ' ',
      '<html>404 page not found Eva</html>',
      '{"code":0,"data":{"id":"70',
      '{"message":"Eva"}',
      '{"code":null}',
      '{"code":"ok"}',
      '{"code":true}',
      '{"code":[0]}',
      '[{"code":0}]',
      '0',
      'null',
      '"code"',
      '{"__proto__":{"code":0}}',
      '['.repeat(200_000),
      '['.repeat(200_000) + ']'.repeat(200_000),
    ])('goes by the HTTP status when there is no code to read (%#)', (text) => {
      expect(answer(text, 401)).toMatchObject({
        ok: false,
        error: { class: 'auth', code: 'http_401', outcome: 'not_applied' },
      });
      expect(answer(text, 503)).toMatchObject({
        ok: false,
        error: { class: 'transient', code: 'http_503', outcome: 'unknown' },
      });
      const other = answer(text);
      expect(other).toMatchObject({ ok: false, error: { class: 'unknown', outcome: 'unknown' } });
      expect(JSON.stringify(other)).not.toContain('Eva');
    });

    it('does not throw on bytes that are no text, or on no bytes at all', () => {
      const broken = new Uint8Array([...bytes('{"code":0,"data":"'), 0xff, ...bytes('"}')]);
      for (const body of [broken, new Uint8Array([0, 255]), undefined as never, 'x' as never]) {
        expect(readAnswer({ status: 200, headers: {}, body })).toMatchObject({
          ok: false,
          error: { class: 'unknown', outcome: 'unknown' },
        });
      }
    });
  });

  describe(`the small readers (window: ${windowType})`, () => {
    const row = readJson(
      '{"text":"a","empty":"","id":"7000000000000000001","long":7000000000000000002,"n":12,"neg":-3,"count":"34","float":1.5,"list":[1],"none":null,"on":true,"big":"9007199254740993","minus":-0}',
    );

    it('read what is there', () => {
      expect(at(row, 'on')).toBe(true);
      expect(at(row, 'none')).toBeNull();
      expect(textAt(row, 'text')).toBe('a');
      expect(textAt(row, 'empty')).toBe('');
      expect(idAt(row, 'id')).toBe('7000000000000000001');
      expect(idAt(row, 'long')).toBe('7000000000000000002');
      expect(idAt(row, 'n')).toBe('12');
      expect(listAt(row, 'list')).toEqual([1]);
      expect(wholeAt(row, 'n')).toBe(12);
      expect(wholeAt(row, 'neg')).toBe(-3);
      expect(wholeAt(row, 'count')).toBe(34);
      expect(Object.is(wholeAt(row, 'minus'), 0)).toBe(true);
    });

    it('answer undefined for a value of another form', () => {
      for (const key of ['n', 'list', 'none', 'on']) expect(textAt(row, key)).toBeUndefined();
      for (const key of ['text', 'empty', 'neg', 'float', 'none', 'list']) {
        expect(idAt(row, key)).toBeUndefined();
      }
      for (const key of ['text', 'n', 'none']) expect(listAt(row, key)).toBeUndefined();
      // The last two would come out changed as numbers.
      for (const key of ['text', 'empty', 'float', 'none', 'on', 'list', 'long', 'big']) {
        expect(wholeAt(row, key)).toBeUndefined();
      }
    });

    it('answer undefined for a missing key and for no row, and never throw', () => {
      for (const read of [at, textAt, idAt, listAt, wholeAt]) {
        for (const key of ['other', 'constructor', '__proto__', 'toString']) {
          expect(read(row, key)).toBeUndefined();
        }
        for (const none of [undefined, null, 5, 'length', true, []]) {
          expect(read(none, 'text')).toBeUndefined();
        }
      }
    });
  });
}
