// What the door reads before a ticket (`sites/door/request.ts`): the content type, the origin and
// the body with its limits on bytes, time, encoding and fields.
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { isFormPost, isFromHost, readForm } from '../../../src/sites/door/request.ts';
import { newSite, sending } from './support.ts';

const FORM = 'application/x-www-form-urlencoded';
const site = newSite();
const post = (body: BodyInit, headers: Record<string, string> = {}) =>
  sending(site, { body, headers });
const typed = async (body: BodyInit) => {
  const form = await readForm(post(body));
  return typeof form === 'string' ? form : form.body;
};
/** A stream that gives `chunk(n)` until that is null, and tells whether it was cancelled. */
function streamOf(chunk: (n: number) => Uint8Array | null | Promise<Uint8Array | null>) {
  const seen = { cancelled: false, given: 0 };
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await chunk(seen.given);
      if (seen.cancelled) return;
      if (next === null) return controller.close();
      seen.given += 1;
      controller.enqueue(next);
    },
    cancel() {
      seen.cancelled = true;
    },
  });
  return { stream, seen };
}
const letters = (n: number) => new Uint8Array(n).fill(97);

describe('method, content type and encoding', () => {
  const ok = (type: string, headers: Record<string, string> = {}) =>
    isFormPost(post('a=1', { 'content-type': type, ...headers }));

  it('takes a form post in UTF-8', () => {
    for (const type of [
      FORM,
      `${FORM}; charset=UTF-8`,
      `${FORM};charset="utf-8"`,
      'Application/X-WWW-Form-Urlencoded ; charset=utf8',
    ]) {
      expect(ok(type), type).toBe(true);
    }
    expect(ok(FORM, { 'content-encoding': 'Identity' })).toBe(true);
  });

  it('refuses everything else', () => {
    for (const type of [
      'application/json',
      'text/plain',
      'multipart/form-data; boundary=x',
      `${FORM}x`,
      `${FORM}; charset=iso-8859-1`,
      `${FORM}; charset=utf-8; charset=utf-16`,
      `${FORM}; charset`,
      `${FORM}, text/plain`,
    ]) {
      expect(ok(type), type).toBe(false);
    }
    for (const encoding of ['gzip', 'br', 'identity, gzip']) {
      expect(ok(FORM, { 'content-encoding': encoding }), encoding).toBe(false);
    }
    const headers = { 'content-type': FORM };
    expect(isFormPost(new Request('https://a.test/', { method: 'PUT', headers }))).toBe(false);
    expect(isFormPost(new Request('https://a.test/', { headers }))).toBe(false);
    const bare = new Request('https://a.test/', { method: 'POST' });
    expect(isFormPost(bare)).toBe(false);
  });
});

describe('the origin', () => {
  const from = (headers: Record<string, string>, host = 'www.shop.test') =>
    isFromHost(new Request('https://www.shop.test/_s/form', { method: 'POST', headers }), host);

  it('is the Origin header when one is sent that is not null', () => {
    expect(from({ origin: 'https://www.shop.test' })).toBe(true);
    expect(from({ origin: 'https://WWW.Shop.TEST' })).toBe(true);
    expect(from({ origin: 'https://xn--mnchen-3ya.test' }, 'münchen.test')).toBe(true);
    for (const origin of [
      '',
      'https://shop.test',
      'https://a.www.shop.test',
      'https://www.shop.test.evil.test',
      'https://www.shop.test@evil.test',
      'https://www.shop.test.',
      'https://www.shop.test, https://evil.test',
      'file://www.shop.test',
      'www.shop.test',
    ]) {
      // A right Referer does not help a wrong Origin.
      expect(from({ origin, referer: 'https://www.shop.test/contact' }), origin).toBe(false);
    }
  });

  it('of a host with an umlaut is answered the same the 20,000th time as the first (order 679)', () => {
    // `URL.canParse` of Node 22 answers false for a text with an umlaut after some thousand calls,
    // for good, when the text lies in memory in one piece. `https://` and a host of 5 characters or
    // more do not, once joined; a host of 4 characters and a header do.
    for (const [host, sent, headers] of [
      ['www.müller.test', 'an ordinary host', { origin: 'https://www.xn--mller-kva.test' }],
      ['ü.de', 'a host of 4 characters', { origin: 'https://xn--tda.de' }],
      ['www.müller.test', 'a Referer as typed', { referer: 'https://www.müller.test/a' }],
    ] as const) {
      const right = new Request('https://internal.invalid/', { method: 'POST', headers });
      const evil = { origin: 'https://evil.test' };
      const wrong = new Request('https://internal.invalid/', { method: 'POST', headers: evil });
      let refused = 0;
      let taken = 0;
      for (let i = 0; i < 20_000; i += 1) {
        if (!isFromHost(right, host)) refused += 1;
        if (isFromHost(wrong, host)) taken += 1;
      }
      expect({ refused, taken }, sent).toEqual({ refused: 0, taken: 0 });
    }
  }, 30_000);

  it('is the Referer header without one, and refused without both', () => {
    expect(from({ referer: 'https://www.shop.test/contact?x=1' })).toBe(true);
    expect(from({ origin: 'null', referer: 'https://www.shop.test/' })).toBe(true);
    expect(from({ origin: 'null', referer: 'https://evil.test/www.shop.test' })).toBe(false);
    expect(from({ origin: 'null' })).toBe(false);
    // Neither the request's URL nor its Host header stands in for them.
    expect(from({ host: 'www.shop.test' })).toBe(false);
  });

  it('compares the port only when the host of the site names one', () => {
    expect(from({ origin: 'http://localhost:3000' }, 'localhost')).toBe(true);
    expect(from({ origin: 'http://localhost:3000' }, 'localhost:3000')).toBe(true);
    expect(from({ origin: 'http://localhost:3001' }, 'localhost:3000')).toBe(false);
    expect(from({ origin: 'http://localhost' }, 'localhost:3000')).toBe(false);
    expect(from({ origin: 'https://a.test' }, 'a.test:443')).toBe(true);
    expect(from({ origin: 'http://[::1]:3000' }, '[::1]:3000')).toBe(true);
    expect(from({ origin: 'https://a.test' }, '')).toBe(false);
  });
});

describe('the size and the time of the body', () => {
  it('takes 65,536 bytes and refuses 65,537, whatever Content-Length says', async () => {
    const full = `a=${'x'.repeat(65_534)}`;
    expect(await typed(full)).toEqual({ a: ['x'.repeat(65_534)] });
    for (const length of ['3', '65536', '999999999', 'x']) {
      const request = post(`${full}y`, { 'content-length': length });
      expect(request.headers.get('content-length')).toBe(length);
      expect(await readForm(request), length).toBe('too_large');
    }
    expect(await readForm(post('a=1', { 'content-length': '999999999' }))).toMatchObject({
      body: { a: ['1'] },
    });
  });

  it('cancels a body without end at the first byte too many', async () => {
    const { stream, seen } = streamOf(() => letters(1000));
    expect(await readForm(post(stream))).toBe('too_large');
    expect(seen.cancelled).toBe(true);
    // 66 chunks of 1,000 are over the limit; a stream may have one or two more waiting.
    expect(seen.given).toBeLessThanOrEqual(70);
  });

  it('gives up on a body that drips, and on one that stops', async () => {
    const drip = streamOf(async () => {
      await new Promise((go) => setTimeout(go, 10));
      return letters(1);
    });
    const start = performance.now();
    expect(await readForm(post(drip.stream), 120)).toBe('bad_request');
    expect(performance.now() - start).toBeLessThan(2_000);
    expect(drip.seen.cancelled).toBe(true);

    const stopped = streamOf((n) => (n === 0 ? letters(1) : new Promise(() => {})));
    expect(await readForm(post(stopped.stream), 50)).toBe('bad_request');
    expect(stopped.seen.cancelled).toBe(true);
  });

  it('gives up on endless empty chunks that never let a timer run', async () => {
    const { stream, seen } = streamOf(() => new Uint8Array(0));
    expect(await readForm(post(stream), 50)).toBe('bad_request');
    expect(seen.cancelled).toBe(true);
  });

  it('holds a few kB for a body of three bytes that then waits, not the whole limit (TWS18-F3)', async () => {
    setFlagsFromString('--expose-gc');
    const collect = runInNewContext('gc') as () => void;
    // Off again: left on, every thread a later file of this worker starts has a global `gc` that
    // cannot be deleted, and the threads of the picture maker end at it.
    setFlagsFromString('--no-expose-gc');
    const waiting = 300;
    const requests = Array.from({ length: waiting }, () =>
      post(streamOf((n) => (n === 0 ? letters(3) : new Promise(() => {}))).stream),
    );
    collect();
    const before = process.memoryUsage().arrayBuffers;
    const forms = Promise.all(requests.map((request) => readForm(request, 1_000)));
    await new Promise((go) => setTimeout(go, 300));
    const held = (process.memoryUsage().arrayBuffers - before) / waiting;
    expect(new Set(await forms)).toEqual(new Set(['bad_request']));
    expect(held).toBeLessThan(16_384);
  });

  it('puts a body together from chunks of any size, up to the last byte allowed', async () => {
    const full = new TextEncoder().encode(
      `a=${Array.from({ length: 65_534 }, (_, i) => 'abcdefghijk'[i % 11]).join('')}`,
    );
    for (const size of [1, 1_000, 1_024, 1_025, 40_000, 65_536]) {
      const { stream } = streamOf((n) => {
        const chunk = full.slice(n * size, (n + 1) * size);
        return chunk.length > 0 ? chunk : null;
      });
      const body = await typed(stream);
      expect(typeof body === 'string' ? body : `a=${body.a?.[0]}`, String(size)).toBe(
        new TextDecoder().decode(full),
      );
    }
  });

  it('answers bad_request when the sender breaks off', async () => {
    const { stream } = streamOf((n) => {
      if (n > 0) throw new Error('reset');
      return letters(3);
    });
    expect(await readForm(post(stream))).toBe('bad_request');
  });

  it('a body the caller read already is the caller’s mistake', async () => {
    const request = post('a=1');
    await request.text();
    await expect(readForm(request)).rejects.toBeInstanceOf(TypeError);
  });
});

describe('the fields', () => {
  it('decodes a form as a browser encodes it', async () => {
    const values = new URLSearchParams([
      ['name', 'Åsa & Öst = 100%+'],
      ['topic', 'a'],
      ['topic', 'b'],
      ['empty', ''],
      ['emoji', '\u{1F600}\r\nnew line'],
    ]);
    expect(await typed(`${values}&&bare`)).toEqual({
      name: ['Åsa & Öst = 100%+'],
      topic: ['a', 'b'],
      empty: [''],
      emoji: ['\u{1F600}\r\nnew line'],
      bare: [''],
    });
    expect(await typed('')).toEqual({});
  });

  it('has no prototype, whatever the names', async () => {
    const body = await typed('constructor=y&toString=z');
    expect(Object.getPrototypeOf(body)).toBeNull();
    expect(Object.keys(body)).toEqual(['constructor', 'toString']);
  });

  it('refuses the name __proto__, which a copy by assignment would take as its prototype (TWS18-F5)', async () => {
    for (const body of ['__proto__=a&__proto__=b', 'a=1&__proto__', '%5F_proto%5f_=x']) {
      expect(await typed(body), body).toBe('bad_request');
    }
    expect(await typed('proto=x&a=__proto__')).toEqual({ proto: ['x'], a: ['__proto__'] });
  });

  it('keeps the door fields apart from what was typed', async () => {
    const form = await readForm(
      post('_ticket=t&_proof=p&_more=&_version=v&_page=g&_section=s&a=1'),
    );
    expect(form).toEqual({
      body: { a: ['1'] },
      door: {
        ticket: ['t'],
        proof: ['p'],
        trap: [''],
        version: ['v'],
        page: ['g'],
        section: ['s'],
      },
    });
  });

  it('refuses wrong UTF-8, sent raw or behind %, a broken % and a NUL', async () => {
    const raw = (...bytes: number[]) => new Uint8Array([97, 61, ...bytes]);
    expect(await typed(raw(0xc3, 0xa5))).toEqual({ a: ['å'] });
    for (const body of [
      raw(0xff),
      raw(0xc3),
      raw(0xed, 0xa0, 0x80),
      raw(0),
      'a=%ff',
      'a=%C3',
      'a=%c0%af',
      'a=%ED%A0%80',
      '%ff=a',
      'a=%',
      'a=%zz',
      'a=x%00y',
      'a%00=x',
    ]) {
      expect(await typed(body as BodyInit), String(body)).toBe('bad_request');
    }
  });

  it('takes 200 fields and names of 100 characters, not more', async () => {
    const fields = (n: number) => Array.from({ length: n }, (_, i) => `f${i}=1`).join('&');
    expect(Object.keys(await typed(fields(200)))).toHaveLength(200);
    expect(await typed(fields(201))).toBe('bad_request');
    expect(await typed('a=1&'.repeat(201))).toBe('bad_request');
    expect(await typed(`${'n'.repeat(100)}=1`)).toEqual({ ['n'.repeat(100)]: ['1'] });
    expect(await typed(`${'n'.repeat(101)}=1`)).toBe('bad_request');
  });
});
