// Contract of the tax-provider adapter (design part 15, R4): input checks, partial-reversal tax,
// rate text and the provider choice rule; then the shared cases on each driver (`describe('fake')`
// here, `describe('stripe_tax')` from T15PS03) and the fake's own tests (`describe('fake driver')`).
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import fixture from '../../src/adapters/fixtures/tax-provider-fake.json' with { type: 'json' };
import {
  type FakeTaxProvider,
  fakeTaxProvider,
  normalizeTaxRate,
  readFakeEgress,
  reversedLineTax,
  STRIPE_TAX_HOST,
  stripeTaxProvider,
  TAX_MAX_LINES,
  type TaxCalcRequest,
  type TaxProvider,
  taxAccountProblem,
  taxProviderChoice,
  taxRecordProblem,
  taxRequestProblem,
  taxReverseProblem,
} from '../../src/adapters/index.ts';
import {
  CALCULATIONS_KEY,
  DOWN,
  type RecordedCalls,
  recordedKey,
  recordedStripeCalculation,
  recordedStripeRecord,
  recordedStripeReversal,
  serveStripe,
} from './fixtures/stripe-tax/index.ts';
import {
  runSharedCase,
  TAX_CASES_NOW,
  TAX_PROVIDER_CASES,
  type TaxCaseHarness,
} from './tax-provider-cases.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const here = dirname(fileURLToPath(import.meta.url));

function request(): TaxCalcRequest {
  return {
    currency: 'USD',
    taxDate: '2026-12-20',
    customer: {
      line1: '1 Market St',
      city: 'San Francisco',
      region: 'CA',
      postalCode: '94105',
      country: 'US',
      exempt: false,
    },
    lines: [{ reference: 'line-1', amount: 10000, quantity: '1', taxCode: 'txcd_99999999' }],
  };
}

function withCustomer(patch: Record<string, unknown>) {
  return { ...request(), customer: { ...request().customer, ...patch } };
}

function withLine(patch: Record<string, unknown>) {
  return { ...request(), lines: [{ ...request().lines[0], ...patch }] };
}

function expectRejected(problem: ReturnType<typeof taxRequestProblem>, planted?: string) {
  expect(problem).not.toBeNull();
  expect(problem?.ok).toBe(false);
  expect(problem?.kind).toBe('rejected');
  expect(problem?.detail.length).toBeGreaterThan(0);
  expect(problem?.detail.startsWith('bad_input')).toBe(true);
  if (planted !== undefined) expect(problem?.detail).not.toContain(planted);
}

describe('contract', () => {
  describe('taxAccountProblem', () => {
    it('accepts a connected account id', () => {
      expect(taxAccountProblem('acct_1A2b3C4d5E')).toBeNull();
      expect(taxAccountProblem(`acct_${'a'.repeat(64)}`)).toBeNull();
    });

    it('refuses other shapes without echoing them', () => {
      for (const bad of [
        'acct_short',
        `acct_${'a'.repeat(65)}`,
        'sk_live_abcdefghijkl',
        'acct_abc-defghij',
        '',
        42,
        null,
        undefined,
      ]) {
        expectRejected(taxAccountProblem(bad));
      }
      expectRejected(taxAccountProblem('acct_SECRETid!!'), 'SECRETid');
    });
  });

  describe('taxRequestProblem', () => {
    it('accepts a good request, empty street and city included', () => {
      expect(taxRequestProblem(request())).toBeNull();
      expect(taxRequestProblem(withCustomer({ line1: '', city: '' }))).toBeNull();
      expect(taxRequestProblem(withCustomer({ postalCode: '94105-1234' }))).toBeNull();
      expect(taxRequestProblem(withLine({ amount: 0, quantity: '0.000001' }))).toBeNull();
      expect(taxRequestProblem(withLine({ quantity: '123456789012.123456' }))).toBeNull();
    });

    it('refuses what is not an object', () => {
      for (const bad of [null, undefined, 'x', 3, []]) expectRejected(taxRequestProblem(bad));
      expectRejected(taxRequestProblem({ ...request(), customer: null }));
    });

    it('refuses a bad currency and a bad or unreal date', () => {
      for (const currency of ['usd', 'US', 'USDD', 1, undefined]) {
        expectRejected(taxRequestProblem({ ...request(), currency }));
      }
      for (const taxDate of ['2026-02-30', '2026-13-01', '20261220', '2026-12-20T00:00:00Z', 5]) {
        expectRejected(taxRequestProblem({ ...request(), taxDate }));
      }
      expect(taxRequestProblem({ ...request(), taxDate: '2028-02-29' })).toBeNull();
      expectRejected(taxRequestProblem({ ...request(), taxDate: '2027-02-29' }));
    });

    it('refuses a bad country, region and postal code, never echoing the value', () => {
      for (const country of ['us', 'USA', 'U', 1])
        expectRejected(taxRequestProblem(withCustomer({ country })));
      for (const region of ['ca', '', 'CALI', 'C-'])
        expectRejected(taxRequestProblem(withCustomer({ region })));
      for (const postalCode of ['', 'x'.repeat(21), '94105;DROP', 94105]) {
        expectRejected(taxRequestProblem(withCustomer({ postalCode })));
      }
      expectRejected(taxRequestProblem(withCustomer({ postalCode: '94105#PLANTED' })), 'PLANTED');
      expectRejected(taxRequestProblem(withCustomer({ postalCode: '94105#PLANTED' })), '94105');
    });

    it('refuses a street or city over 200 characters or not text, and a non-boolean exempt', () => {
      expect(taxRequestProblem(withCustomer({ line1: 'x'.repeat(200) }))).toBeNull();
      expectRejected(taxRequestProblem(withCustomer({ line1: 'x'.repeat(201) })), 'xxxxx');
      expectRejected(taxRequestProblem(withCustomer({ city: 'y'.repeat(201) })), 'yyyyy');
      expectRejected(taxRequestProblem(withCustomer({ line1: null })));
      expectRejected(taxRequestProblem(withCustomer({ city: 5 })));
      expectRejected(taxRequestProblem(withCustomer({ exempt: 'no' })));
      expectRejected(taxRequestProblem(withCustomer({ exempt: undefined })));
    });

    it('refuses no lines and too many lines', () => {
      expectRejected(taxRequestProblem({ ...request(), lines: [] }));
      expectRejected(taxRequestProblem({ ...request(), lines: undefined }));
      const many = (n: number) =>
        Array.from({ length: n }, (_, i) => ({ ...request().lines[0], reference: `l${i}` }));
      expect(taxRequestProblem({ ...request(), lines: many(TAX_MAX_LINES) })).toBeNull();
      expectRejected(taxRequestProblem({ ...request(), lines: many(TAX_MAX_LINES + 1) }));
      expect(TAX_MAX_LINES).toBe(100);
    });

    it('refuses a bad or repeated line reference', () => {
      for (const reference of ['', 'a b', 'x'.repeat(201), 'a/b', 3]) {
        expectRejected(taxRequestProblem(withLine({ reference })));
      }
      expect(taxRequestProblem(withLine({ reference: 'inv.1:line_2-a' }))).toBeNull();
      const first = request().lines[0];
      expectRejected(taxRequestProblem({ ...request(), lines: [first, { ...first }] }));
      expectRejected(taxRequestProblem({ ...request(), lines: [first, null] }));
    });

    it('refuses a bad amount', () => {
      for (const amount of [-1, 1.5, '100', Number.NaN, 2 ** 53, undefined]) {
        expectRejected(taxRequestProblem(withLine({ amount })));
      }
    });

    it('refuses a bad quantity, zero in any spelling included', () => {
      for (const quantity of [
        '0',
        '0.0',
        '0.000000',
        '',
        '-1',
        '01',
        '1.',
        '1.1234567',
        '1234567890123',
        1,
      ]) {
        expectRejected(taxRequestProblem(withLine({ quantity })));
      }
    });

    it('refuses a bad product tax code', () => {
      for (const taxCode of [
        'txcd_1234567',
        'txcd_123456789',
        'TXCD_12345678',
        '12345678',
        undefined,
      ]) {
        expectRejected(taxRequestProblem(withLine({ taxCode })));
      }
    });
  });

  describe('taxRecordProblem', () => {
    it('accepts a good request', () => {
      expect(taxRecordProblem({ calculationId: 'taxcalc_1Abc', reference: 'inv:1' })).toBeNull();
      expect(
        taxRecordProblem({ calculationId: 'a'.repeat(255), reference: 'x'.repeat(200) }),
      ).toBeNull();
    });

    it('refuses bad ids and references without echoing them', () => {
      for (const calculationId of ['', 'a'.repeat(256), 'taxcalc-1', 'a b', 1]) {
        expectRejected(taxRecordProblem({ calculationId, reference: 'r' }));
      }
      for (const reference of ['', 'a b', 'x'.repeat(201), undefined]) {
        expectRejected(taxRecordProblem({ calculationId: 'taxcalc_1', reference }));
      }
      expectRejected(taxRecordProblem(null));
      expectRejected(
        taxRecordProblem({ calculationId: 'taxcalc_SECRET!', reference: 'r' }),
        'SECRET',
      );
    });
  });

  describe('taxReverseProblem', () => {
    const good = { transactionId: 'tax_1Abc', reference: 'cn:1' };

    it('accepts a whole reversal and a partial one', () => {
      expect(taxReverseProblem(good)).toBeNull();
      expect(taxReverseProblem({ ...good, lines: [{ reference: 'l1', amount: 500 }] })).toBeNull();
    });

    it('refuses bad ids and references', () => {
      for (const transactionId of ['', 'a'.repeat(256), 'tax-1', 3]) {
        expectRejected(taxReverseProblem({ ...good, transactionId }));
      }
      for (const reference of ['', 'a b', undefined])
        expectRejected(taxReverseProblem({ ...good, reference }));
      expectRejected(taxReverseProblem(undefined));
      expectRejected(taxReverseProblem({ ...good, transactionId: 'tax_SECRET!' }), 'SECRET');
    });

    it('refuses bad lines', () => {
      expectRejected(taxReverseProblem({ ...good, lines: [] }));
      expectRejected(taxReverseProblem({ ...good, lines: 'x' }));
      const many = Array.from({ length: TAX_MAX_LINES + 1 }, (_, i) => ({
        reference: `l${i}`,
        amount: 1,
      }));
      expectRejected(taxReverseProblem({ ...good, lines: many }));
      for (const amount of [0, -5, 1.5, '5', undefined]) {
        expectRejected(taxReverseProblem({ ...good, lines: [{ reference: 'l1', amount }] }));
      }
      expectRejected(taxReverseProblem({ ...good, lines: [{ reference: 'a b', amount: 5 }] }));
      expectRejected(
        taxReverseProblem({
          ...good,
          lines: [
            { reference: 'l1', amount: 5 },
            { reference: 'l1', amount: 6 },
          ],
        }),
      );
    });
  });

  describe('reversedLineTax', () => {
    it('rounds an exact half away from zero', () => {
      expect(reversedLineTax(5, 1, 2)).toBe(3);
      expect(reversedLineTax(-5, 1, 2)).toBe(-3);
      expect(reversedLineTax(7, 1, 4)).toBe(2);
      expect(reversedLineTax(10, 1, 3)).toBe(3);
    });

    it('gives the whole tax for a whole refund and none for no tax', () => {
      expect(reversedLineTax(725, 10000, 10000)).toBe(725);
      expect(reversedLineTax(0, 3, 10)).toBe(0);
    });

    it('does not lose precision beyond 2^53', () => {
      const big = 9_007_199_254_740_991;
      expect(reversedLineTax(big, big, big)).toBe(big);
      expect(reversedLineTax(big, 1, big)).toBe(1);
    });

    it('throws a RangeError on figures out of range', () => {
      for (const args of [
        [1, 0, 10],
        [1, -1, 10],
        [1, 11, 10],
        [1, 1, 0],
        [1, 1, -5],
        [1.5, 1, 10],
        [1, 1.5, 10],
        [1, 1, 10.5],
        [Number.NaN, 1, 10],
        [2 ** 53, 1, 10],
        [1, 1, 2 ** 53],
      ] as [number, number, number][]) {
        expect(() => reversedLineTax(...args)).toThrow(RangeError);
      }
    });
  });

  describe('normalizeTaxRate', () => {
    it('writes a rate without leading or trailing zeros', () => {
      const cases: [string, string][] = [
        ['06.50', '6.5'],
        ['7.250', '7.25'],
        ['0.0', '0'],
        ['8', '8'],
        ['000', '0'],
        ['00.000001', '0.000001'],
        ['100', '100'],
        ['100.000', '100'],
        ['10.123456', '10.123456'],
      ];
      for (const [input, output] of cases) expect(normalizeTaxRate(input)).toBe(output);
    });

    it('returns null for anything else', () => {
      for (const bad of [
        '',
        '.5',
        '5.',
        '-1',
        '1,5',
        '1.1234567',
        '1000',
        '100.5',
        '101',
        '7%',
        ' 7',
        'abc',
      ]) {
        expect(normalizeTaxRate(bad)).toBeNull();
      }
    });
  });

  describe('taxProviderChoice', () => {
    it('is fail-safe when TAX_PROVIDER is empty: fake only in a local environment', () => {
      for (const APP_ENV of ['development', 'test', ' Test ', 'DEVELOPMENT']) {
        expect(taxProviderChoice({ APP_ENV })).toBe('fake');
        expect(taxProviderChoice({ APP_ENV, TAX_PROVIDER: '  ' })).toBe('fake');
      }
      for (const APP_ENV of ['production', 'staging', 'preview', '', undefined]) {
        expect(taxProviderChoice({ APP_ENV })).toBe('stripe');
      }
      expect(taxProviderChoice({})).toBe('stripe');
    });

    it('gives a Vercel preview with TAX_PROVIDER unset the stripe driver', () => {
      expect(taxProviderChoice({ VERCEL_ENV: 'preview', APP_ENV: 'staging' })).toBe('stripe');
      expect(taxProviderChoice({ VERCEL_ENV: 'preview', APP_ENV: 'production' })).toBe('stripe');
    });

    it('takes stripe or fake as written, trimmed, whatever APP_ENV is', () => {
      for (const APP_ENV of ['development', 'test', 'production', undefined]) {
        expect(taxProviderChoice({ APP_ENV, TAX_PROVIDER: 'stripe' })).toBe('stripe');
        expect(taxProviderChoice({ APP_ENV, TAX_PROVIDER: ' fake ' })).toBe('fake');
      }
    });

    it('throws on any other value', () => {
      for (const TAX_PROVIDER of ['avalara', 'Stripe', 'stripe_tax', 'off', '1']) {
        expect(() => taxProviderChoice({ APP_ENV: 'test', TAX_PROVIDER })).toThrow(
          'tax: TAX_PROVIDER must be stripe or fake',
        );
      }
    });

    it('reads process.env by default', () => {
      // Restore the two keys in place: replacing `process.env` with a plain object would change how
      // the rest of this file (the later `fake` and `stripe_tax` blocks) sees the environment.
      const saved = { TAX_PROVIDER: process.env.TAX_PROVIDER, APP_ENV: process.env.APP_ENV };
      try {
        process.env.TAX_PROVIDER = 'fake';
        expect(taxProviderChoice()).toBe('fake');
        process.env.TAX_PROVIDER = '';
        process.env.APP_ENV = 'production';
        expect(taxProviderChoice()).toBe('stripe');
      } finally {
        for (const [key, value] of Object.entries(saved)) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }
    });
  });

  describe('type cases and isolation', () => {
    it('keeps at least six @ts-expect-error lines in the type-cases file', () => {
      const text = readFileSync(
        join(here, '../../src/adapters/tax-provider.type-cases.ts'),
        'utf8',
      );
      expect((text.match(/@ts-expect-error/g) ?? []).length).toBeGreaterThanOrEqual(6);
    });

    it('never imports tenant data or names a tenant in the contract file', () => {
      const text = readFileSync(join(here, '../../src/adapters/tax-provider.ts'), 'utf8');
      expect(text).not.toMatch(/@erp\/(db|records)/);
      expect(text).not.toMatch(/getTenantDb|tenantId/);
    });
  });
});

// ---------- the fake driver ----------

// This file's own store and egress folders (FAKE_TAX_DIR, FAKE_EGRESS_DIR), removed afterwards.
let taxDir = '';
let egressDir = '';
const savedDirs = {
  FAKE_TAX_DIR: process.env.FAKE_TAX_DIR,
  FAKE_EGRESS_DIR: process.env.FAKE_EGRESS_DIR,
};

beforeAll(async () => {
  taxDir = await mkdtemp(join(tmpdir(), 'tax-fake-'));
  egressDir = await mkdtemp(join(tmpdir(), 'tax-fake-egress-'));
  process.env.FAKE_TAX_DIR = taxDir;
  process.env.FAKE_EGRESS_DIR = egressDir;
});

afterAll(async () => {
  for (const [key, value] of Object.entries(savedDirs)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await rm(taxDir, { recursive: true, force: true });
  await rm(egressDir, { recursive: true, force: true });
});

const fixedNow = () => new Date(TAX_CASES_NOW);

/** A fresh store folder under this file's FAKE_TAX_DIR. */
const freshDir = () => join(taxDir, `run-${randomUUID()}`);

let current: FakeTaxProvider | null = null;
const fakeHarness: TaxCaseHarness = {
  make() {
    current = fakeTaxProvider({ dir: freshDir(), now: fixedNow });
    return current;
  },
  down() {
    if (!current) throw new Error('fake harness: no driver yet');
    current.switches.unavailable_n = 1;
  },
};

describe('fake', () => {
  for (const c of TAX_PROVIDER_CASES) {
    it(c.id, () => runSharedCase(fakeHarness, c));
  }
});

const WEST = 'acct_fakeWestCoast01';
const EAST = 'acct_fakeEastCoast01';
/** Not listed in the fixture: collects in its default states, CA among them. */
const OTHER = 'acct_fakeUnlisted01';

function caRequest(): TaxCalcRequest {
  return {
    currency: 'USD',
    taxDate: '2026-12-20',
    customer: {
      line1: '100 Invented Way',
      city: 'Bayside Harbor',
      region: 'CA',
      postalCode: '94105',
      country: 'US',
      exempt: false,
    },
    lines: [
      { reference: 'l-1', amount: 10000, quantity: '1', taxCode: 'txcd_99999999' },
      { reference: 'l-2', amount: 2550, quantity: '1', taxCode: 'txcd_99999999' },
    ],
  };
}

async function calcId(driver: FakeTaxProvider, account = WEST): Promise<string> {
  const a = await driver.calculate(account, caRequest());
  if (!a.ok) throw new Error(`calculate failed: ${a.kind} ${a.detail}`);
  return a.calculationId;
}

async function recorded(driver: FakeTaxProvider, reference: string, account = WEST) {
  const a = await driver.recordTransaction(account, {
    calculationId: await calcId(driver, account),
    reference,
  });
  if (!a.ok) throw new Error(`record failed: ${a.kind} ${a.detail}`);
  return a.transactionId;
}

/** Every file under `dir`, names relative to it. */
async function filesUnder(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir, { recursive: true, withFileTypes: true }))
      .filter((d) => d.isFile())
      .map((d) => join(d.parentPath, d.name).slice(dir.length + 1));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

const unavailable = {
  ok: false,
  kind: 'unavailable',
  detail: expect.stringMatching(/^fake_unavailable/),
};

describe('fake driver', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('gives ids of the fake shape from randomUUID and an expiry 90 days after now', async () => {
    const driver = fakeTaxProvider({ dir: freshDir(), now: fixedNow });
    const calc = await driver.calculate(WEST, caRequest());
    expect(calc).toMatchObject({ ok: true, totalTax: 1036 });
    if (!calc.ok) return;
    expect(calc.calculationId).toMatch(/^taxcalc_fake_[0-9a-f]{32}$/);
    expect(calc.expiresAt).toBe('2027-03-20T12:00:00.000Z');
    const tx = await driver.recordTransaction(WEST, {
      calculationId: calc.calculationId,
      reference: 'inv-1',
    });
    expect(tx.ok && tx.transactionId).toMatch(/^tax_fake_[0-9a-f]{32}$/);
    expect(driver.provider).toBe('fake');
  });

  it('answers every call unavailable while the instance switch is on, after the input checks', async () => {
    const dir = freshDir();
    const driver = fakeTaxProvider({ dir, now: fixedNow, switches: { unavailable: true } });
    expect(await driver.calculate(WEST, caRequest())).toEqual(unavailable);
    expect(
      await driver.recordTransaction(WEST, { calculationId: 'taxcalc_x', reference: 'r' }),
    ).toEqual(unavailable);
    expect(
      await driver.reverseTransaction(WEST, { transactionId: 'tax_x', reference: 'r' }),
    ).toEqual(unavailable);
    // A bad input is rejected before the switches.
    expect(await driver.calculate('acct_x', caRequest())).toMatchObject({
      ok: false,
      kind: 'rejected',
      detail: expect.stringMatching(/^bad_input/),
    });
    expect(await filesUnder(dir)).toEqual([]);
    driver.switches.unavailable = false;
    expect((await driver.calculate(WEST, caRequest())).ok).toBe(true);
  });

  it('fails each of the next unavailable_n calls once; a bad input does not consume one', async () => {
    const driver = fakeTaxProvider({
      dir: freshDir(),
      now: fixedNow,
      switches: { unavailable_n: 2 },
    });
    expect(await driver.calculate(WEST, { ...caRequest(), currency: 'usd' })).toMatchObject({
      kind: 'rejected',
    });
    expect(driver.switches.unavailable_n).toBe(2);
    expect(await driver.calculate(WEST, caRequest())).toEqual(unavailable);
    expect(await driver.calculate(WEST, caRequest())).toEqual(unavailable);
    expect(driver.switches.unavailable_n).toBe(0);
    expect((await driver.calculate(WEST, caRequest())).ok).toBe(true);
  });

  it('reads the switches of the folder file, so another process can turn them on', async () => {
    const dir = freshDir();
    await mkdir(dir, { recursive: true });
    const a = fakeTaxProvider({ dir, now: fixedNow });
    const b = fakeTaxProvider({ dir, now: fixedNow });
    await writeFile(join(dir, 'switches.json'), JSON.stringify({ unavailable: true }));
    expect(await a.calculate(WEST, caRequest())).toEqual(unavailable);
    expect(await b.calculate(WEST, caRequest())).toEqual(unavailable);
    await rm(join(dir, 'switches.json'));
    expect((await a.calculate(WEST, caRequest())).ok).toBe(true);

    // A count is shared by every instance on the folder and consumed once per failure.
    await writeFile(join(dir, 'switches.json'), JSON.stringify({ unavailable_n: 2 }));
    expect(await a.calculate(WEST, caRequest())).toEqual(unavailable);
    expect(await b.calculate(WEST, caRequest())).toEqual(unavailable);
    expect((await a.calculate(WEST, caRequest())).ok).toBe(true);
    expect((await b.calculate(WEST, caRequest())).ok).toBe(true);

    // Concurrent calls consume the count exactly: one failure per unit.
    await rm(join(dir, 'switches.json'));
    await writeFile(join(dir, 'switches.json'), JSON.stringify({ unavailable_n: 3 }));
    const drivers = Array.from({ length: 8 }, () => fakeTaxProvider({ dir, now: fixedNow }));
    const answers = await Promise.all(drivers.map((d) => d.calculate(WEST, caRequest())));
    expect(answers.filter((x) => !x.ok && x.kind === 'unavailable')).toHaveLength(3);
    expect(answers.filter((x) => x.ok)).toHaveLength(5);
  });

  it('lets a second instance see the first one data, on FAKE_TAX_DIR by default', async () => {
    const first = fakeTaxProvider({ now: fixedNow });
    const id = await calcId(first);
    const second = fakeTaxProvider({ now: fixedNow });
    const tx = await second.recordTransaction(WEST, { calculationId: id, reference: 'inv-shared' });
    expect(tx.ok).toBe(true);
    const third = fakeTaxProvider({ now: fixedNow });
    expect(
      await third.recordTransaction(WEST, { calculationId: id, reference: 'inv-shared' }),
    ).toEqual(tx);
    expect((await filesUnder(taxDir)).some((f) => f.startsWith(`${WEST}/calc/`))).toBe(true);
  });

  it('records one reference once when many instances race', async () => {
    const dir = freshDir();
    const id = await calcId(fakeTaxProvider({ dir, now: fixedNow }));
    const drivers = Array.from({ length: 10 }, () => fakeTaxProvider({ dir, now: fixedNow }));
    const answers = await Promise.all(
      drivers.map((d) => d.recordTransaction(WEST, { calculationId: id, reference: 'inv-race' })),
    );
    const ids = new Set(answers.map((a) => (a.ok ? a.transactionId : `${a.kind}`)));
    expect(ids.size).toBe(1);
    expect([...ids][0]).toMatch(/^tax_fake_/);
    const files = await filesUnder(dir);
    expect(files.filter((f) => f.startsWith(`${WEST}/tx/`) && f.endsWith('.json'))).toHaveLength(1);
    expect(files.filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('answers unavailable (fake_store_failed) when the store cannot be written', async () => {
    const blocker = join(taxDir, `file-${randomUUID()}`);
    await writeFile(blocker, 'not a folder');
    const driver = fakeTaxProvider({ dir: join(blocker, 'store'), now: fixedNow });
    const failed = {
      ok: false,
      kind: 'unavailable',
      detail: expect.stringMatching(/^fake_store_failed/),
    };
    expect(await driver.calculate(WEST, caRequest())).toEqual(failed);
    expect(
      await driver.recordTransaction(WEST, { calculationId: 'taxcalc_fake_x', reference: 'r' }),
    ).toEqual(failed);
    expect(
      await driver.reverseTransaction(WEST, { transactionId: 'tax_fake_x', reference: 'r' }),
    ).toEqual(failed);
    // A switch file that is no JSON is a store failure too.
    const dir = freshDir();
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'switches.json'), '{ not json');
    expect(await fakeTaxProvider({ dir, now: fixedNow }).calculate(WEST, caRequest())).toEqual(
      failed,
    );
  });

  it('calls no network and logs nothing', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    );
    const driver = fakeTaxProvider({ dir: freshDir(), now: fixedNow });
    const tx = await recorded(driver, 'inv-quiet');
    expect(
      (await driver.reverseTransaction(WEST, { transactionId: tx, reference: 'cn-quiet' })).ok,
    ).toBe(true);
    await driver.calculate(WEST, {
      ...caRequest(),
      customer: { ...caRequest().customer, postalCode: '00000' },
    });
    await driver.calculate('acct_bad', caRequest());
    expect(fetchSpy).not.toHaveBeenCalled();
    for (const spy of logs) expect(spy).not.toHaveBeenCalled();
    expect(await readFakeEgress(egressDir)).toEqual([]);
    const source = readFileSync(join(here, '../../src/adapters/tax-provider-fake.ts'), 'utf8');
    expect(source).not.toMatch(/node:(http|https|net|tls|dgram)|\bfetch\(|console\.|egress/);
  });

  it('refuses a tax date beyond 31 days of now on either side', async () => {
    const driver = fakeTaxProvider({ dir: freshDir(), now: fixedNow });
    const at = (taxDate: string) => driver.calculate(WEST, { ...caRequest(), taxDate });
    for (const taxDate of ['2026-11-19', '2027-01-20']) expect((await at(taxDate)).ok).toBe(true);
    for (const taxDate of ['2026-11-18', '2027-01-21']) {
      expect(await at(taxDate)).toMatchObject({
        ok: false,
        kind: 'rejected',
        detail: expect.stringMatching(/^tax_date_window/),
      });
    }
  });

  it('refuses an unknown, foreign or expired calculation', async () => {
    let now = new Date(TAX_CASES_NOW);
    const dir = freshDir();
    const driver = fakeTaxProvider({ dir, now: () => now });
    const rejected = (word: string) => ({
      ok: false,
      kind: 'rejected',
      detail: expect.stringMatching(new RegExp(`^${word}`)),
    });
    for (const calculationId of ['taxcalc_fake_00000000000000000000000000000000', 'taxcalc_1Abc']) {
      expect(await driver.recordTransaction(WEST, { calculationId, reference: 'r-1' })).toEqual(
        rejected('calculation_unknown'),
      );
    }
    const id = await calcId(driver, OTHER);
    expect(await driver.recordTransaction(WEST, { calculationId: id, reference: 'r-1' })).toEqual(
      rejected('calculation_unknown'),
    );
    now = new Date(Date.parse(TAX_CASES_NOW) + 90 * 86_400_000);
    expect(
      (await driver.recordTransaction(OTHER, { calculationId: id, reference: 'r-2' })).ok,
    ).toBe(true);
    const late = await calcId(fakeTaxProvider({ dir, now: () => new Date(TAX_CASES_NOW) }), OTHER);
    now = new Date(Date.parse(TAX_CASES_NOW) + 90 * 86_400_000 + 1);
    expect(
      await driver.recordTransaction(OTHER, { calculationId: late, reference: 'r-3' }),
    ).toEqual(rejected('calculation_expired'));
  });

  it('refuses reversing a reversal, an unknown transaction, a foreign line and a reused reference', async () => {
    const driver = fakeTaxProvider({ dir: freshDir(), now: fixedNow });
    const tx = await recorded(driver, 'inv-r1');
    const rev = await driver.reverseTransaction(WEST, {
      transactionId: tx,
      reference: 'cn-r1',
      lines: [{ reference: 'l-1', amount: 1 }],
    });
    if (!rev.ok) throw new Error('reverse failed');
    const reject = (word: string) =>
      expect.objectContaining({
        ok: false,
        kind: 'rejected',
        detail: expect.stringMatching(new RegExp(`^${word}`)),
      });
    expect(
      await driver.reverseTransaction(WEST, {
        transactionId: rev.transactionId,
        reference: 'cn-r2',
      }),
    ).toEqual(reject('transaction_is_reversal'));
    expect(
      await driver.reverseTransaction(WEST, {
        transactionId: 'tax_fake_00000000000000000000000000000000',
        reference: 'cn-r3',
      }),
    ).toEqual(reject('transaction_unknown'));
    expect(
      await driver.reverseTransaction(EAST, { transactionId: tx, reference: 'cn-r4' }),
    ).toEqual(reject('transaction_unknown'));
    expect(
      await driver.reverseTransaction(WEST, {
        transactionId: tx,
        reference: 'cn-r5',
        lines: [{ reference: 'l-9', amount: 1 }],
      }),
    ).toEqual(reject('line_unknown'));
    // A reference of a record, and a reversal's reference with other lines.
    expect(
      await driver.reverseTransaction(WEST, { transactionId: tx, reference: 'inv-r1' }),
    ).toEqual(reject('reference_reused'));
    expect(
      await driver.reverseTransaction(WEST, {
        transactionId: tx,
        reference: 'cn-r1',
        lines: [{ reference: 'l-1', amount: 2 }],
      }),
    ).toEqual(reject('reference_reused'));
    expect(
      await driver.reverseTransaction(WEST, {
        transactionId: tx,
        reference: 'cn-r1',
        lines: [{ reference: 'l-1', amount: 1 }],
      }),
    ).toEqual(rev);
  });

  it('reverses the tax of reversedLineTax on a partial reversal and every line on a full one', async () => {
    const dir = freshDir();
    const driver = fakeTaxProvider({ dir, now: fixedNow });
    const partialOf = await recorded(driver, 'inv-p1');
    const partial = await driver.reverseTransaction(WEST, {
      transactionId: partialOf,
      reference: 'cn-p1',
      lines: [{ reference: 'l-2', amount: 1275 }],
    });
    const fullOf = await recorded(driver, 'inv-p2');
    const full = await driver.reverseTransaction(WEST, {
      transactionId: fullOf,
      reference: 'cn-p2',
    });
    if (!partial.ok || !full.ok) throw new Error('reverse failed');
    const stored = async (id: string) =>
      JSON.parse(await readFile(join(dir, WEST, 'tx', `${id}.json`), 'utf8')) as {
        lines: { reference: string; amount: number; tax: number }[];
      };
    // Line l-2: 2550 carrying 211; half of it reverses 105.5 → 106.
    expect((await stored(partial.transactionId)).lines).toEqual([
      { reference: 'l-2', amount: 1275, tax: reversedLineTax(211, 1275, 2550) },
    ]);
    expect(reversedLineTax(211, 1275, 2550)).toBe(106);
    expect((await stored(full.transactionId)).lines).toEqual([
      { reference: 'l-1', amount: 10000, tax: 825 },
      { reference: 'l-2', amount: 2550, tax: 211 },
    ]);
  });

  it('refuses a second full reversal of a transaction whose lines are all of amount 0', async () => {
    const driver = fakeTaxProvider({ dir: freshDir(), now: fixedNow });
    const calc = await driver.calculate(WEST, {
      ...caRequest(),
      lines: [{ reference: 'z-1', amount: 0, quantity: '1', taxCode: 'txcd_99999999' }],
    });
    if (!calc.ok) throw new Error(`calculate failed: ${calc.kind} ${calc.detail}`);
    expect(calc.totalTax).toBe(0);
    const tx = await driver.recordTransaction(WEST, {
      calculationId: calc.calculationId,
      reference: 'inv-z1',
    });
    if (!tx.ok) throw new Error(`record failed: ${tx.kind} ${tx.detail}`);
    const first = await driver.reverseTransaction(WEST, {
      transactionId: tx.transactionId,
      reference: 'cn-z1',
    });
    expect(first.ok).toBe(true);
    expect(
      await driver.reverseTransaction(WEST, {
        transactionId: tx.transactionId,
        reference: 'cn-z2',
      }),
    ).toEqual({
      ok: false,
      kind: 'rejected',
      detail: expect.stringMatching(/^already_reversed/),
    });
  });

  it('changes nothing on a rejected input', async () => {
    const dir = freshDir();
    const driver = fakeTaxProvider({ dir, now: fixedNow });
    await driver.calculate(WEST, { ...caRequest(), lines: [] });
    await driver.recordTransaction(WEST, { calculationId: 'bad id', reference: 'r' });
    await driver.reverseTransaction(WEST, { transactionId: 'tax_x', reference: 'r', lines: [] });
    await driver.reverseTransaction('acct_?', { transactionId: 'tax_x', reference: 'r' });
    expect(await filesUnder(dir)).toEqual([]);
  });

  it('uses an invented fixture with accounts that never lists txcd_00000000 as exempt', () => {
    expect(fixture.invented).toBe(true);
    expect(fixture.note).toMatch(/invented/);
    expect(fixture.note).toMatch(/no tax data/);
    expect(Object.keys(fixture.accounts).length).toBeGreaterThanOrEqual(2);
    const lists = Object.values(fixture.accounts).map((s) => [...s].sort().join(','));
    expect(new Set(lists).size).toBe(lists.length);
    expect(fixture.default.length).toBeGreaterThan(0);
    expect(fixture.exemptTaxCodes.length).toBeGreaterThan(0);
    for (const code of fixture.exemptTaxCodes) expect(code).toMatch(/^txcd_[0-9]{8}$/);
    expect(fixture.exemptTaxCodes).not.toContain('txcd_00000000');
    for (const state of ['CA', 'NY', 'WA']) expect(Object.keys(fixture.states)).toContain(state);
    expect(Object.keys(fixture.states).length).toBeGreaterThan(3);
    expect(Object.values(fixture.states.WA.prefixes).some((p) => 'district' in p)).toBe(true);
  });
});

// ---------- the Stripe Tax driver on the shared cases ----------

// Stripe's recorded answers (fixtures/stripe-tax) served by the file fake of the gate from a folder
// of their own inside this file's FAKE_EGRESS_DIR: `responses.json` is rewritten before each call
// with the answer recorded for its request, or with a recorded 503 after `down()`. A request the
// driver must refuse itself (no recorded answer) may make no call. A transaction call makes one call
// per recorded answer (a partial reversal reads the line items first); a repeat is served the
// recording of the first answer, a reused reference Stripe's recorded `idempotency_error`.
describe('stripe_tax', () => {
  let stripeDir = '';
  let downNext = false;

  beforeAll(async () => {
    stripeDir = join(egressDir, 'stripe_tax');
    await mkdir(stripeDir, { recursive: true });
    process.env.FAKE_EGRESS_DIR = stripeDir;
  });

  afterAll(() => {
    process.env.FAKE_EGRESS_DIR = egressDir;
  });

  /** Serves `served` (Stripe down after `down()`), runs `call` and counts its calls through the gate. */
  async function overGate<T>(served: RecordedCalls | undefined, call: () => Promise<T>) {
    const answers = downNext ? { [STRIPE_TAX_HOST]: DOWN } : served;
    downNext = false;
    await serveStripe(stripeDir, answers ?? {});
    const before = (await readFakeEgress(stripeDir)).length;
    const answer = await call();
    const calls = (await readFakeEgress(stripeDir)).length - before;
    expect(calls, 'calls through the gate').toBe(answers ? Object.keys(answers).length : 0);
    return answer;
  }

  const stripeHarness: TaxCaseHarness = {
    make(): TaxProvider {
      const driver = stripeTaxProvider({ apiKey: 'sk_test_sharedCasesPlanted01' });
      // Calculations of the same request so far in this case: each later one has a recording of its own.
      const calculated = new Map<string, number>();
      return {
        provider: driver.provider,
        async calculate(account, req) {
          const nth = calculated.get(recordedKey(account, req)) ?? 0;
          if (!downNext) calculated.set(recordedKey(account, req), nth + 1);
          const served = downNext ? DOWN : recordedStripeCalculation(account, req, nth);
          if (!downNext) {
            await serveStripe(stripeDir, served ? { [CALCULATIONS_KEY]: served } : {});
          }
          downNext = false;
          const before = (await readFakeEgress(stripeDir)).length;
          const answer = await driver.calculate(account, req);
          const calls = (await readFakeEgress(stripeDir)).length - before;
          expect(calls, 'calls through the gate').toBe(served ? 1 : 0);
          return answer;
        },
        recordTransaction: (account, r) =>
          overGate(recordedStripeRecord(account, r), () => driver.recordTransaction(account, r)),
        reverseTransaction: (account, r) =>
          overGate(recordedStripeReversal(account, r), () => driver.reverseTransaction(account, r)),
      };
    },
    async down() {
      downNext = true;
      await serveStripe(stripeDir, { [CALCULATIONS_KEY]: DOWN });
    },
  };

  for (const c of TAX_PROVIDER_CASES) {
    it(c.id, () => runSharedCase(stripeHarness, c));
  }
});

// ---------- T15PS06: no adapter file names a tenant ----------

describe('adapter files and tenant data (T15PS06)', () => {
  it('no tax-provider*.ts file imports @erp/db or @erp/records or names getTenantDb or tenantId', async () => {
    const adapters = join(here, '../../src/adapters');
    const files = (await readdir(adapters)).filter((name) => /^tax-provider.*\.ts$/.test(name));
    expect(files.sort()).toEqual([
      'tax-provider-choice.ts',
      'tax-provider-fake.ts',
      'tax-provider-stripe.ts',
      'tax-provider.ts',
      'tax-provider.type-cases.ts',
    ]);
    for (const name of files) {
      const text = readFileSync(join(adapters, name), 'utf8');
      expect(text, name).not.toMatch(/@erp\/(db|records)/);
      expect(text, name).not.toMatch(/getTenantDb|tenantId/);
      // Nor the SDK's HTTP client, which would bypass the gate (R4).
      expect(text, name).not.toMatch(/from 'stripe'|require\('stripe'\)|import\('stripe'\)/);
    }
  });
});
