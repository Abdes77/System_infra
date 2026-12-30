// @vitest-environment node
// `wireContext` is the one maker of a `WireContext`: the digits are those of `@erp/money`, and a currency
// that a wire would refuse never gets as far as a request (docs/DECISIONS.md, chain E, 25 December 2026).
import { readFileSync } from 'node:fs';
import { CURRENCY_CODES, currencyDigits } from '@erp/money';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { wire as googleWire } from '../../../ads-wire-google/src/index.ts';
import { wire as linkedinWire } from '../../../ads-wire-linkedin/src/index.ts';
import { wire as metaWire } from '../../../ads-wire-meta/src/index.ts';
import { wire as microsoftWire } from '../../../ads-wire-microsoft/src/index.ts';
import { wire as tiktokWire } from '../../../ads-wire-tiktok/src/index.ts';
import {
  type ContextAccount,
  stopContext,
  wireContext,
} from '../../src/advertising/core/context.ts';
import { AdsRefusal } from '../../src/advertising/core/refuse.ts';
import type { BuiltAdsPlatform } from '../../src/advertising/transport/platforms.ts';
import { onlyReduces } from '../../src/advertising/transport/reduces.ts';
import type { AdsWire, WireContext, WireOperation } from '../../src/advertising/wire.ts';
import { ADVERTISING, PLATFORMS, type Source, serverSources } from './binding-setup.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

const WIRES = {
  google: googleWire,
  meta: metaWire,
  microsoft: microsoftWire,
  tiktok: tiktokWire,
  linkedin: linkedinWire,
} as Record<BuiltAdsPlatform, AdsWire>;
const NOW = '2027-01-04T15:00:00.000Z';
const row = (platform: BuiltAdsPlatform, over: Partial<ContextAccount> = {}): ContextAccount => ({
  platform,
  externalId: '510000001',
  parentExternalId: '520000002',
  identityId: '530000003',
  currency: 'USD',
  timeZone: 'America/New_York',
  ...over,
});

const refusalOf = (account: ContextAccount): string | null => {
  try {
    wireContext(account, NOW);
    return null;
  } catch (error) {
    if (!(error instanceof AdsRefusal)) throw error;
    return error.code;
  }
};
const taken = (platform: BuiltAdsPlatform): string[] =>
  CURRENCY_CODES.filter((currency) => refusalOf(row(platform, { currency })) === null);

describe('the context', () => {
  it.each(PLATFORMS)('of an account at %s', (platform) => {
    const hasManager = ['google', 'microsoft', 'tiktok'].includes(platform);
    expect(wireContext(row(platform), NOW)).toEqual({
      accountId: '510000001',
      managerId: hasManager ? '520000002' : null,
      currency: 'USD',
      currencyDigits: 2,
      timeZone: 'America/New_York',
      identityId: '530000003',
      now: NOW,
    });
  });

  it('has null where the row has none, and no account is no context', () => {
    const bare = row('google', { parentExternalId: null, identityId: null });
    expect(wireContext(bare, NOW)).toMatchObject({ managerId: null, identityId: null });
    expect(refusalOf(row('google', { externalId: null }))).toBe('no_account');
    expect(refusalOf({ ...row('google'), platform: 'amazon' })).toBe('currency_unknown');
  });

  it('has the digits of @erp/money for every code', () => {
    expect(CURRENCY_CODES.length).toBeGreaterThan(150);
    for (const currency of CURRENCY_CODES) {
      const { currencyDigits: digits } = wireContext(row('google', { currency }), NOW);
      expect(digits, currency).toBe(currencyDigits(currency));
    }
    const digits = ['KWD', 'JPY', 'HUF', 'CLF', 'EUR'].map(
      (currency) => wireContext(row('google', { currency }), NOW).currencyDigits,
    );
    expect(digits).toEqual([3, 0, 0, 4, 2]);
  });

  it.each(PLATFORMS)('%s: a code nobody knows is refused before the door is asked', (platform) => {
    const door = vi.fn();
    const send = (currency: string) => door(wireContext(row(platform, { currency }), NOW));
    // `currencyDigits` would answer 2 for each. SLL was withdrawn, XXX is no currency.
    for (const code of [
      'usd',
      'Usd',
      'jpy',
      ' USD',
      'USD ',
      'XXX',
      'XTS',
      'SLL',
      'ZZZ',
      '',
      '__proto__',
    ]) {
      expect(() => send(code), code).toThrow(new AdsRefusal('currency_unknown', 'currency'));
    }
    expect(() => send(null as never)).toThrow(AdsRefusal);
    expect(door).not.toHaveBeenCalled();
    send('USD');
    expect(door).toHaveBeenCalledTimes(1);
  });
});

// ---------- what each wire wants ----------

const FIXTURES = new URL('../../../', import.meta.url);
const tableOf = (path: string) => JSON.parse(readFileSync(new URL(path, FIXTURES), 'utf8'));
/** The wire's own word on a currency: its digits, or that it takes it. LinkedIn's table is no file. */
const TABLES: Record<Exclude<BuiltAdsPlatform, 'linkedin'>, () => string[]> = {
  google: () => Object.keys(tableOf('ads-wire-google/src/vendor/currency-digits.json')),
  meta: () => {
    const { whole, hundredths } = tableOf('ads-wire-meta/src/vendor/currencies.json');
    return [...whole, ...hundredths];
  },
  microsoft: () => Object.keys(tableOf('ads-wire-microsoft/src/vendor/currencies.json')),
  tiktok: () => Object.keys(tableOf('ads-wire-tiktok/src/vendor/currency.json').digits),
};

/** A budget of 5,000 whole units, as the platform keeps it, built by the real wire. */
function budget(
  platform: BuiltAdsPlatform,
  ctx: WireContext,
  dailyMinor = 5_000 * 10 ** ctx.currencyDigits,
): string {
  const kind = ['tiktok', 'linkedin'].includes(platform) ? 'ad_group' : 'campaign';
  const id = platform === 'google' ? '610000001~710000001~S' : '610000001';
  const { body } = WIRES[platform].operations.setBudget.build(ctx, { kind, id, dailyMinor });
  return String(body);
}
/** The context as somebody who trusted a wrong number would make it. */
const handMade = (platform: BuiltAdsPlatform, currency: string, digits: number): WireContext => ({
  ...wireContext(row(platform), NOW),
  currency,
  currencyDigits: digits,
});

/** An answer with amounts that each wire was recorded with, and the account it is of. */
const ANSWERS: Record<BuiltAdsPlatform, [file: string, account: string]> = {
  google: ['readFigures/answer.json', '1234567890'],
  meta: ['readFigures/answer-usd.json', '1001'],
  microsoft: ['downloadReport/answer.json', '9000000101'],
  tiktok: ['readFigures/answer-campaigns.json', '7000000000000000001'],
  linkedin: ['readFigures/answer.json', '510000001'],
};
/** Reads that answer with a context, by the real wire. */
function figuresOf(platform: BuiltAdsPlatform) {
  const fixture = tableOf(`ads-wire-${platform}/test/fixtures/${ANSWERS[platform][0]}`);
  // Google's has the answer beside the input.
  const { input, response = fixture } = fixture;
  const { json, text = json, body = text, base64 = body?.$base64 } = response;
  const said = typeof body === 'string' ? body : JSON.stringify(body);
  const bytes = base64 === undefined ? Buffer.from(said) : Buffer.from(base64, 'base64');
  const { downloadReport, readFigures = downloadReport } = WIRES[platform].operations;
  const answer = { status: response.status, headers: response.headers ?? {}, body: bytes };
  return (ctx: WireContext) =>
    (readFigures as WireOperation<unknown, unknown>).parse(ctx, input, answer);
}

describe('a currency that a wire would refuse', () => {
  it.each(PLATFORMS)('%s: is refused here, and every other is built by the wire', (platform) => {
    const ours = taken(platform);
    expect(ours).toEqual(expect.arrayContaining(['USD', 'EUR', 'JPY', 'HUF', 'TWD']));
    if (platform !== 'linkedin') {
      const theirs = TABLES[platform]();
      expect(ours).toEqual(CURRENCY_CODES.filter((code) => theirs.includes(code)));
    }
    for (const currency of CURRENCY_CODES) {
      if (ours.includes(currency)) {
        const said = budget(platform, wireContext(row(platform, { currency }), NOW));
        expect(said, currency).toContain('5000');
      } else {
        const digits = currencyDigits(currency);
        expect(() => budget(platform, handMade(platform, currency, digits)), currency).toThrow(
          TypeError,
        );
      }
    }
  });

  it('is one of Kuwait at Meta and none at Google and TikTok', () => {
    expect(
      ['google', 'meta', 'microsoft', 'tiktok', 'linkedin'].map((platform) =>
        refusalOf(row(platform as BuiltAdsPlatform, { currency: 'KWD' })),
      ),
    ).toEqual([null, 'currency_unknown', null, null, null]);
  });

  it.each(PLATFORMS)('%s: no answer is unreadable for its digits', (platform) => {
    const [, externalId] = ANSWERS[platform];
    const readIn = figuresOf(platform);
    for (const currency of taken(platform)) {
      const ctx = wireContext(row(platform, { currency, externalId }), NOW);
      const found = readIn(ctx);
      expect(found.ok ? null : found.error, currency).toBeNull();
    }
    // The same answer with digits that somebody made up.
    const wrong = readIn({ ...wireContext(row(platform, { externalId }), NOW), currencyDigits: 7 });
    expect(wrong.ok).toBe(false);
  });
});

// ---------- the request that only stops ----------

describe('the context of a request that only stops', () => {
  /** Codes that `wireContext` refuses everywhere, and one that only this platform's wire lacks. */
  const refused = (platform: BuiltAdsPlatform): string[] => {
    const own = CURRENCY_CODES.find((code) => !taken(platform).includes(code));
    return ['usd', ' USD', 'XXX', 'SLL', '', ...(own === undefined ? [] : [own])];
  };
  /** A pause and a removal of each kind of thing, built by the real wire. */
  const stops = (platform: BuiltAdsPlatform, ctx: WireContext) => {
    const group = '620000002';
    const campaign = platform === 'google' ? '610000001~710000001~S' : '610000001';
    const ad = platform === 'google' ? `${group}~630000003` : '630000003';
    const { setStatus } = WIRES[platform].operations;
    return (['paused', 'removed'] as const).flatMap((status) =>
      [
        { kind: 'campaign', id: campaign, parentId: null, status } as const,
        { kind: 'ad_group', id: group, parentId: campaign, status } as const,
        { kind: 'ad', id: ad, parentId: group, status } as const,
      ].map((input) => setStatus.build(ctx, input)),
    );
  };

  it.each(PLATFORMS)('%s: is the usual one while the currency is taken', (platform) => {
    for (const currency of ['USD', 'JPY', 'HUF']) {
      const account = row(platform, { currency });
      expect(stopContext(account, NOW)).toEqual(wireContext(account, NOW));
    }
    // The door lets each of them leave at every stage: they stop and do nothing beside it.
    const usual = stops(platform, wireContext(row(platform), NOW));
    expect(usual).toHaveLength(6);
    expect(usual.map((request) => onlyReduces(platform, request))).toEqual(usual.map(() => true));
  });

  it.each(PLATFORMS)(
    '%s: a pause leaves in a currency nobody takes, an amount never',
    (platform) => {
      const [, externalId] = ANSWERS[platform];
      const usual = stops(platform, wireContext(row(platform, { externalId }), NOW));
      const codes = refused(platform);
      if (platform === 'meta' || platform === 'tiktok') expect(codes).toHaveLength(6);
      for (const currency of codes) {
        const account = row(platform, { currency, externalId });
        expect(refusalOf(account), currency).toBe('currency_unknown');
        const ctx = stopContext(account, NOW);
        expect(ctx).toEqual({
          ...wireContext(row(platform, { externalId }), NOW),
          currency,
          currencyDigits: Number.NaN,
        });
        // The very requests of an account in dollars: a pause has nothing of the currency in it.
        const built = stops(platform, ctx);
        expect(built, currency).toEqual(usual);
        expect(built.every((request) => onlyReduces(platform, request))).toBe(true);
        // No budget is written with it, be the amount one that every currency can hold, and no amount is read.
        expect(budget(platform, wireContext(row(platform), NOW), 500_000)).toContain('5000');
        expect(() => budget(platform, ctx, 500_000), currency).toThrow(TypeError);
        expect(figuresOf(platform)(ctx).ok, currency).toBe(false);
      }
    },
  );

  it('has no context for an account that is not at the platform', () => {
    for (const currency of ['USD', 'XXX']) {
      const account = row('tiktok', { currency, externalId: null });
      expect(() => stopContext(account, NOW)).toThrow(new AdsRefusal('no_account', 'externalId'));
    }
  });
});

// ---------- the one maker ----------

/** Where a text gives something the member `currencyDigits`. Reading it (`ctx.currencyDigits`) does not. */
const makes = (code: string): boolean =>
  /(?<![.\w])['"]?currencyDigits['"]?\]?\s*(?:[,:}]|=(?!=))|\.currencyDigits\s*=(?!=)/.test(
    code.replace(/^import\b[^;]*;/gms, ''),
  );

describe('the one maker of the digits', () => {
  const advertising = (sources: readonly Source[]) =>
    sources.filter(
      ({ file, code }) => file.startsWith(ADVERTISING) || /\bWireContext\b/.test(code),
    );

  it('is core/context.ts, beside the type itself', () => {
    const sources = advertising(serverSources());
    expect(sources.length).toBeGreaterThan(50);
    expect(
      sources
        .filter(({ code }) => makes(code))
        .map(({ file }) => file)
        .sort(),
    ).toEqual([`${ADVERTISING}core/context.ts`, `${ADVERTISING}wire.ts`]);
  });

  it.each([
    'const ctx = { currencyDigits: 2 };',
    'const ctx = { currency, currencyDigits };',
    "const ctx = { 'currencyDigits': 2 };",
    "ctx['currencyDigits'] = 2;",
    'ctx.currencyDigits = 2;',
    'return { currencyDigits, ...rest };',
  ])('finds a second one: %s', (code) => {
    expect(makes(`import { currencyDigits } from '@erp/money';\n${code}`)).toBe(true);
  });

  it.each([
    "import { currencyDigits, isRate } from '@erp/money';",
    "import {\n  currencyDigits,\n  isRate,\n} from '@erp/money';",
    'const n = 10 ** ctx.currencyDigits;',
    'if (ctx.currencyDigits === 2) return;',
    'const n = 10n ** BigInt(currencyDigits(to));',
  ])('and lets a reader be: %s', (code) => {
    expect(makes(code)).toBe(false);
  });
});
