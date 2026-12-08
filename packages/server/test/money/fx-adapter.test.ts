import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FX_DEFAULT_MAX_BYTES,
  FX_DEFAULT_TIMEOUT_MS,
  type FxAdapter,
  fxAdapter,
  parseEcbXml,
} from '../../src/adapters/index.ts';

const fixtures = join(import.meta.dirname, 'fixtures');
const DAILY = readFileSync(join(fixtures, 'eurofxref-daily.xml'), 'utf8');
const RECENT = readFileSync(join(fixtures, 'eurofxref-hist-90d.xml'), 'utf8');
const MALFORMED = readFileSync(join(fixtures, 'eurofxref-malformed.xml'), 'utf8');

const TEST_SET =
  'AUD BGN BRL CAD CHF CNY CZK DKK GBP HKD HUF IDR ILS INR ISK JPY KRW MXN MYR NOK NZD PHP PLN RON SEK SGD THB TRY USD ZAR'.split(
    ' ',
  );

/** A fetch that never touches the network: answers from `answer`, records every call. */
function fakeFetch(answer: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    calls.push({ url, init });
    return answer(url, init);
  }) as typeof fetch;
  return { fn, calls };
}

const xml = (text: string, headers: Record<string, string> = {}) =>
  new Response(text, { status: 200, headers: { 'content-type': 'text/xml', ...headers } });

/** A body streamed in chunks, with no content-length. */
function streamed(chunks: number, size: number): Response {
  let sent = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= chunks) return controller.close();
      sent++;
      controller.enqueue(new Uint8Array(size).fill(0x20));
    },
  });
  return new Response(body, { status: 200 });
}

const redirect = (location: string, status = 302) =>
  new Response(null, { status, headers: { location } });

function ecb(
  fetch: typeof globalThis.fetch,
  env: Record<string, string> = {},
  extra: { timeoutMs?: number; maxBytes?: number } = {},
): FxAdapter {
  const adapter = fxAdapter({ FX_SOURCE: 'ecb', ...env }, { fetch, ...extra });
  if (!adapter) throw new Error('expected an adapter');
  return adapter;
}

describe('fxAdapter: choosing the source', () => {
  const sourceOf = (env: Record<string, string | undefined>) => {
    const { fn, calls } = fakeFetch(() => xml(DAILY));
    const adapter = fxAdapter(env, { fetch: fn, now: () => new Date('2026-12-09T12:00:00Z') });
    return { adapter, calls };
  };
  // The fixture never calls fetch; ecb does.
  const kind = async (env: Record<string, string | undefined>) => {
    const { adapter, calls } = sourceOf(env);
    if (!adapter) return 'off';
    await adapter.latest();
    return calls.length > 0 ? 'ecb' : 'fixture';
  };

  it('defaults to ecb unless APP_ENV is a local environment', async () => {
    expect(await kind({})).toBe('ecb');
    expect(await kind({ APP_ENV: 'staging' })).toBe('ecb');
    expect(await kind({ APP_ENV: 'production' })).toBe('ecb');
    expect(await kind({ APP_ENV: 'production', FX_SOURCE: '' })).toBe('ecb');
    expect(await kind({ APP_ENV: 'development' })).toBe('fixture');
    expect(await kind({ APP_ENV: 'test' })).toBe('fixture');
    expect(await kind({ APP_ENV: ' Test ' })).toBe('fixture');
  });

  it('follows FX_SOURCE when it is set', async () => {
    expect(await kind({ APP_ENV: 'development', FX_SOURCE: 'ecb' })).toBe('ecb');
    expect(await kind({ APP_ENV: 'production', FX_SOURCE: 'fixture' })).toBe('fixture');
    expect(fxAdapter({ FX_SOURCE: 'off' })).toBeNull();
    expect(fxAdapter({ FX_SOURCE: 'off', APP_ENV: 'production' })).toBeNull();
  });

  it('refuses an unknown value, naming the allowed ones', () => {
    expect(() => fxAdapter({ FX_SOURCE: 'yahoo' })).toThrow(/ecb, fixture, off/);
    expect(() => fxAdapter({ FX_SOURCE: 'ECB' })).toThrow(/ecb, fixture, off/);
  });

  it('defaults to the real clock, the global fetch, 10 s and 20 MB', () => {
    expect(FX_DEFAULT_TIMEOUT_MS).toBe(10_000);
    expect(FX_DEFAULT_MAX_BYTES).toBe(20 * 1024 * 1024);
    expect(fxAdapter({ FX_SOURCE: 'ecb' })?.provider).toBe('ecb');
  });
});

describe('fxAdapter: the fixture', () => {
  const fixture = (now: string) => {
    const adapter = fxAdapter({ FX_SOURCE: 'fixture' }, { now: () => new Date(now) });
    if (!adapter) throw new Error('expected an adapter');
    return adapter;
  };

  it('on a Monday gives the five weekdays before it, across the weekend', async () => {
    const adapter = fixture('2026-12-07T00:30:00Z');
    const days = (await adapter.recent()).map((d) => d.day);
    expect(days).toEqual(['2026-12-04', '2026-12-03', '2026-12-02', '2026-12-01', '2026-11-30']);
    expect((await adapter.history()).map((d) => d.day)).toEqual(days);
    expect((await adapter.latest()).map((d) => d.day)).toEqual(['2026-12-04']);
  });

  it('on a Wednesday reaches back over the weekend before', async () => {
    const adapter = fixture('2026-12-09T23:59:59Z');
    expect((await adapter.recent()).map((d) => d.day)).toEqual([
      '2026-12-08',
      '2026-12-07',
      '2026-12-04',
      '2026-12-03',
      '2026-12-02',
    ]);
  });

  it('has the same 30 currencies with the same valid rates each day', async () => {
    const days = await fixture('2026-12-09T08:00:00Z').recent();
    expect(days).toHaveLength(5);
    for (const day of days) {
      expect(day.rates.map((r) => r.currency).sort()).toEqual(TEST_SET);
      expect(day.rates).toEqual(days[0]?.rates);
      for (const { rate } of day.rates) {
        expect(rate).toMatch(/^[0-9]{1,12}(\.[0-9]{1,12})?$/);
        expect(Number(rate)).toBeGreaterThan(0);
      }
    }
  });
});

describe('fxAdapter: the ECB files', () => {
  it('reads the three file names under a custom FX_ECB_URL, adding the slash', async () => {
    const { fn, calls } = fakeFetch((url) => xml(url.endsWith('daily.xml') ? DAILY : RECENT));
    const adapter = ecb(fn, { FX_ECB_URL: 'https://mirror.example.test/rates' });
    const latest = await adapter.latest();
    await adapter.recent();
    await adapter.history();
    expect(calls.map((c) => c.url)).toEqual([
      'https://mirror.example.test/rates/eurofxref-daily.xml',
      'https://mirror.example.test/rates/eurofxref-hist-90d.xml',
      'https://mirror.example.test/rates/eurofxref-hist.xml',
    ]);
    expect(calls[0]?.init?.redirect).toBe('manual');
    expect(calls[0]?.init?.signal).toBeInstanceOf(AbortSignal);
    expect(latest).toHaveLength(1);
    expect(latest[0]?.rates).toHaveLength(30);
  });

  it('uses the ECB address by default', async () => {
    const { fn, calls } = fakeFetch(() => xml(DAILY));
    await ecb(fn).latest();
    expect(calls[0]?.url).toBe('https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml');
  });

  it('gives up after timeoutMs when no answer comes', async () => {
    const { fn } = fakeFetch(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        }),
    );
    await expect(ecb(fn, {}, { timeoutMs: 30 }).latest()).rejects.toThrow(/within 30 ms/);
  });

  it('refuses a body over maxBytes by its content-length', async () => {
    const { fn } = fakeFetch(() => xml(DAILY, { 'content-length': '5000' }));
    await expect(ecb(fn, {}, { maxBytes: 4000 }).latest()).rejects.toThrow(/larger than 4000/);
  });

  it('refuses a body over maxBytes by counting, without content-length', async () => {
    const { fn } = fakeFetch(() => streamed(10, 1000));
    const res = streamed(1, 1);
    expect(res.headers.get('content-length')).toBeNull();
    await expect(ecb(fn, {}, { maxBytes: 4000 }).latest()).rejects.toThrow(/larger than 4000/);
  });

  it('accepts a body at the limit', async () => {
    const size = new TextEncoder().encode(DAILY).byteLength;
    const { fn } = fakeFetch(() => xml(DAILY));
    expect(await ecb(fn, {}, { maxBytes: size }).latest()).toHaveLength(1);
  });

  it('follows a same-origin redirect, absolute and relative', async () => {
    const { fn, calls } = fakeFetch((url) => {
      if (url.endsWith('/eurofxref-daily.xml')) {
        return redirect('https://www.ecb.europa.eu/moved/daily.xml', 301);
      }
      if (url.endsWith('/moved/daily.xml')) return redirect('../final/daily.xml', 307);
      return xml(DAILY);
    });
    expect(await ecb(fn).latest()).toHaveLength(1);
    expect(calls.map((c) => c.url)).toEqual([
      'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml',
      'https://www.ecb.europa.eu/moved/daily.xml',
      'https://www.ecb.europa.eu/final/daily.xml',
    ]);
  });

  it.each([
    ['another host', 'https://evil.example.test/eurofxref-daily.xml'],
    ['another port', 'https://www.ecb.europa.eu:8443/eurofxref-daily.xml'],
    ['http instead of https', 'http://www.ecb.europa.eu/eurofxref-daily.xml'],
    ['user info', 'https://user:pass@www.ecb.europa.eu/eurofxref-daily.xml'],
    ['no location', ''],
  ])('refuses a redirect to %s', async (_name, location) => {
    const { fn, calls } = fakeFetch((url) =>
      url.endsWith('/stats/eurofxref/eurofxref-daily.xml') ? redirect(location) : xml(DAILY),
    );
    await expect(ecb(fn).latest()).rejects.toThrow(/redirect/);
    expect(calls).toHaveLength(1);
  });

  it('refuses more than five hops', async () => {
    let hop = 0;
    const { fn, calls } = fakeFetch(() => redirect(`/hop/${++hop}`));
    await expect(ecb(fn).latest()).rejects.toThrow(/more than 5 redirects/);
    expect(calls).toHaveLength(6);
  });

  it('follows exactly five hops', async () => {
    let hop = 0;
    const { fn, calls } = fakeFetch(() => (hop < 5 ? redirect(`/hop/${++hop}`) : xml(DAILY)));
    expect(await ecb(fn).latest()).toHaveLength(1);
    expect(calls).toHaveLength(6);
  });

  it('refuses a status other than 200, without the body', async () => {
    const { fn } = fakeFetch(() => new Response('secret page body', { status: 503 }));
    const error = await ecb(fn)
      .latest()
      .then(
        () => null,
        (e: unknown) => e as Error,
      );
    expect(error?.message).toMatch(/answered 503/);
    expect(error?.message).not.toContain('secret page body');
    const { fn: notFound } = fakeFetch(() => new Response(null, { status: 204 }));
    await expect(ecb(notFound).latest()).rejects.toThrow(/answered 204/);
  });
});

describe('parseEcbXml', () => {
  const day = (time: string, rates: [string, string][], q = "'") =>
    `<Cube time=${q}${time}${q}>${rates
      .map(([c, r]) => `<Cube currency=${q}${c}${q} rate=${q}${r}${q}/>`)
      .join('')}</Cube>`;
  const wrap = (inner: string) =>
    `<?xml version="1.0"?><gesmes:Envelope><Cube>${inner}</Cube></gesmes:Envelope>`;
  const rates20 = TEST_SET.slice(0, 20).map((c): [string, string] => [c, '1.5']);

  it('reads the daily file (single quotes): one day of 30 currencies, text as published', () => {
    const days = parseEcbXml(DAILY);
    expect(days).toHaveLength(1);
    expect(days[0]?.day).toBe('2026-12-07');
    expect(days[0]?.rates.map((r) => r.currency).sort()).toEqual(TEST_SET);
    expect(days[0]?.rates).toContainEqual({ currency: 'USD', rate: '1.0865' });
    expect(days[0]?.rates).toContainEqual({ currency: 'ISK', rate: '137' });
  });

  it('reads the 90-day extract (double quotes), newest first', () => {
    const days = parseEcbXml(RECENT);
    expect(days.length).toBeGreaterThanOrEqual(5);
    const names = days.map((d) => d.day);
    expect(names).toEqual([...names].sort().reverse());
    for (const d of days) expect(d.rates.length).toBeGreaterThanOrEqual(20);
  });

  it('accepts both quote styles and sorts days newest first', () => {
    const days = parseEcbXml(
      wrap(day('2026-12-01', rates20, '"') + day('2026-12-03', rates20, "'")),
    );
    expect(days.map((d) => d.day)).toEqual(['2026-12-03', '2026-12-01']);
    expect(days[0]?.rates[0]).toEqual({ currency: 'AUD', rate: '1.5' });
  });

  it('refuses a day with fewer than 20 currencies', () => {
    expect(() => parseEcbXml(wrap(day('2026-12-01', rates20.slice(0, 19))))).toThrow(
      /fewer than 20/,
    );
  });

  it.each(['0', '0.000', '-1.2', '1,2', '1.', '.5', '1e3', '1234567890123', '1.1234567890123', ''])(
    'refuses the bad rate %j',
    (bad) => {
      const rates: [string, string][] = [...rates20, ['ZAR', bad]];
      expect(() => parseEcbXml(wrap(day('2026-12-01', rates)))).toThrow(/rate of ZAR/);
    },
  );

  it.each(['usd', 'US', 'USDX', 'U1D'])('refuses the bad code %j', (bad) => {
    const rates: [string, string][] = [...rates20, [bad, '1.2']];
    expect(() => parseEcbXml(wrap(day('2026-12-01', rates)))).toThrow(/not a code/);
  });

  it('refuses a day holding an element that is not a rate, instead of dropping it', () => {
    const reversed = `<Cube rate='1.2' currency='ZAR'/>`;
    expect(() =>
      parseEcbXml(wrap(day('2026-12-01', rates20).replace('</Cube>', `${reversed}</Cube>`))),
    ).toThrow(/not a rate/);
    // A rate closed explicitly ends the day early: the rates after it would be lost.
    const closed = `<Cube time='2026-12-01'>${rates20
      .map(([c, r]) => `<Cube currency='${c}' rate='${r}'/>`)
      .join('')}<Cube currency='ZAR' rate='1.2'></Cube><Cube currency='USD' rate='1.1'/></Cube>`;
    expect(() => parseEcbXml(wrap(closed))).toThrow(/not a rate/);
    // A day left open would swallow the next day's opening tag.
    const open = day('2026-12-01', rates20).replace('</Cube>', '');
    const others = TEST_SET.slice(20).map((c): [string, string] => [c, '1.5']);
    expect(() => parseEcbXml(wrap(open + day('2026-12-02', others)))).toThrow(/not a rate/);
  });

  it('refuses a day that is not a date', () => {
    expect(() => parseEcbXml(wrap(day('2026-02-30', rates20)))).toThrow(/not a date/);
  });

  it('refuses the malformed file and a text without any day', () => {
    expect(() => parseEcbXml(MALFORMED)).toThrow(/no day/);
    expect(() => parseEcbXml('')).toThrow(/no day/);
    expect(() => parseEcbXml('<html>Service unavailable</html>')).toThrow(/no day/);
  });

  it('expands no entity', () => {
    const text = wrap(day('2026-12-01', [...rates20.slice(1), ['AUD', '&one;']]));
    expect(() => parseEcbXml(`<!DOCTYPE x [<!ENTITY one "1.5">]>${text}`)).toThrow(/rate of AUD/);
  });
});
