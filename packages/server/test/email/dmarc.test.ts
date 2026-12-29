// The DMARC verdict of a sending domain (T09CS07, design part 9, 2.27): each verdict through an
// injected resolver, a lookup that does not answer in time, DNS errors, and the fake resolver
// chosen whenever the fake email provider is active (no RESEND_API_KEY), so no test queries DNS.
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkDmarc,
  DMARC_TIMEOUT_MS,
  defaultTxtResolver,
  dmarcVerdict,
  dnsTxtResolver,
  fakeTxtResolver,
  type TxtResolver,
} from '../../src/email/dmarc.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** A resolver answering `records` for `_dmarc.example.test` and recording the names asked. */
function resolverOf(records: string[][]): TxtResolver & { asked: string[] } {
  const asked: string[] = [];
  const fn = (async (name: string) => {
    asked.push(name);
    return records;
  }) as TxtResolver & { asked: string[] };
  fn.asked = asked;
  return fn;
}

const dnsError =
  (code: string): TxtResolver =>
  async () => {
    throw Object.assign(new Error(`dns ${code}`), { code });
  };

const savedKey = process.env.RESEND_API_KEY;
afterEach(() => {
  vi.useRealTimers();
  vi.stubEnv('RESEND_API_KEY', savedKey);
});

describe('each verdict through an injected resolver', () => {
  it('asks _dmarc.<domain> and reads the policy', async () => {
    const resolve = resolverOf([['v=DMARC1; p=reject; rua=mailto:d@example.test']]);
    expect(await checkDmarc('example.test', { resolveTxt: resolve })).toBe('reject');
    expect(resolve.asked).toEqual(['_dmarc.example.test']);
  });

  it.each([
    [[['v=DMARC1; p=none']], 'none'],
    [[['v=DMARC1;p=quarantine;pct=50']], 'quarantine'],
    [[['v=DMARC1; p=REJECT']], 'reject'],
    // A record split in several strings is one record.
    [[['v=DMARC1; ', 'p=quarantine']], 'quarantine'],
    // Other TXT records at the name are not DMARC records.
    [[['google-site-verification=abc'], ['v=DMARC1; p=none']], 'none'],
    [[], 'missing'],
    [[['v=spf1 -all']], 'missing'],
    [[['v=DMARC1; p=none'], ['v=DMARC1; p=reject']], 'invalid'],
    [[['v=DMARC1; rua=mailto:d@example.test']], 'invalid'],
    [[['v=DMARC1; p=block']], 'invalid'],
    [[['v=DMARC1; p=']], 'invalid'],
  ] as [string[][], string][])('%j is %s', async (records, verdict) => {
    expect(await checkDmarc('example.test', { resolveTxt: resolverOf(records) })).toBe(verdict);
    expect(dmarcVerdict(records)).toBe(verdict);
  });

  it('takes "no record" errors as missing and every other DNS error as invalid', async () => {
    for (const code of ['ENODATA', 'ENOTFOUND']) {
      expect(await checkDmarc('example.test', { resolveTxt: dnsError(code) }), code).toBe(
        'missing',
      );
    }
    for (const code of ['ESERVFAIL', 'ECONNREFUSED', 'ETIMEOUT', 'EREFUSED']) {
      expect(await checkDmarc('example.test', { resolveTxt: dnsError(code) }), code).toBe(
        'invalid',
      );
    }
    const broken: TxtResolver = async () => {
      throw new Error('no code');
    };
    expect(await checkDmarc('example.test', { resolveTxt: broken })).toBe('invalid');
  });
});

describe('the timeout', () => {
  it('waits 3 seconds and then answers invalid without throwing', async () => {
    vi.useFakeTimers();
    const never: TxtResolver = () => new Promise(() => {});
    const verdict = checkDmarc('example.test', { resolveTxt: never });
    let settled = false;
    void verdict.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(DMARC_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await verdict).toBe('invalid');
    expect(DMARC_TIMEOUT_MS).toBe(3000);
  });

  it('a slow answer after the timeout changes nothing', async () => {
    let answered: Promise<string[][]> | undefined;
    const late: TxtResolver = () => {
      answered = new Promise((done) => setTimeout(() => done([['v=DMARC1; p=reject']]), 200));
      return answered;
    };
    const verdict = checkDmarc('example.test', { resolveTxt: late, timeoutMs: 20 });
    expect(await verdict).toBe('invalid');
    await answered;
    expect(await verdict).toBe('invalid');
  });
});

describe('the default resolver', () => {
  it('is the fake, which finds no record, while RESEND_API_KEY is unset', async () => {
    vi.stubEnv('RESEND_API_KEY', undefined);
    expect(defaultTxtResolver()).toBe(fakeTxtResolver);
    expect(await fakeTxtResolver('_dmarc.example.com')).toEqual([]);
    // Without an injected resolver the check never reaches DNS: `missing`.
    expect(await checkDmarc('example.com')).toBe('missing');
  });

  it('is the real lookup when RESEND_API_KEY is set', () => {
    vi.stubEnv('RESEND_API_KEY', 're_test_not_a_key');
    const resolver = defaultTxtResolver();
    expect(resolver).not.toBe(fakeTxtResolver);
    expect(typeof dnsTxtResolver()).toBe('function');
  });
});
