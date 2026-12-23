// The choice of the tax provider, the start-up check and the test seam (design part 15, T15PS05).
// The matrix is APP_ENV x VERCEL_ENV x TAX_PROVIDER x key; the five entries are started in a child
// process without STRIPE_TAX_API_KEY (they start, say once that the provider is off, and it is) and
// with a malformed one (they refuse). autobuild/COORDINATION.md, section 7.
import { spawn, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Egress } from '@erp/egress';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  assertTaxProviderConfig,
  fakeTaxProvider,
  setTaxProviderForTests,
  TAX_PROVIDER_OFF_WARNING,
  type TaxProvider,
  taxProviderAdapter,
} from '../../src/adapters/index.ts';

// A test that starts an entry with `spawnSync` gives the child 60 s and waits a little longer
// (docs/DECISIONS.md, "Tests that start an entry with `spawnSync` wait as long as their child").
const SPAWN_TIMEOUT = 70_000;
const KEY = 'sk_test_never_printed_0123456789';

let dir: string;
const savedDir = process.env.FAKE_TAX_DIR;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'tax-config-'));
  process.env.FAKE_TAX_DIR = dir;
});
afterAll(async () => {
  if (savedDir === undefined) delete process.env.FAKE_TAX_DIR;
  else process.env.FAKE_TAX_DIR = savedDir;
  await rm(dir, { recursive: true, force: true });
});
afterEach(() => setTaxProviderForTests(null));

const ACCOUNT = 'acct_1234567890abcdef';
const REQUEST = {
  currency: 'USD',
  taxDate: '2026-12-20',
  customer: {
    line1: '1 Main St',
    city: 'Los Angeles',
    region: 'CA',
    postalCode: '90001',
    country: 'US',
    exempt: false,
  },
  lines: [{ reference: 'l-1', amount: 10000, quantity: '1', taxCode: 'txcd_99999999' }],
};

/** What the start-up check throws ('' when it returns) and every line it writes to the console. */
function startUp(env: Record<string, string | undefined>): { message: string; lines: unknown[][] } {
  const lines: unknown[][] = [];
  const spies = (['log', 'info', 'warn', 'error'] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      lines.push(args);
    }),
  );
  try {
    assertTaxProviderConfig(env);
    return { message: '', lines };
  } catch (error) {
    return { message: (error as Error).message, lines };
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
}

/** Every call of the provider answers `key_missing`, and the outgoing-call gate is never asked. */
async function expectOff(p: TaxProvider): Promise<void> {
  const request = vi.fn(async () => {
    throw new Error('a call without a key reached the gate');
  });
  setEgressForTests({ request } as unknown as Egress);
  try {
    const off = { ok: false, kind: 'unavailable', detail: 'key_missing' };
    const reference = 'inv-1';
    expect(await p.calculate(ACCOUNT, REQUEST)).toEqual(off);
    expect(await p.recordTransaction(ACCOUNT, { calculationId: 'taxcalc_x', reference })).toEqual(
      off,
    );
    expect(await p.reverseTransaction(ACCOUNT, { transactionId: 'tax_x', reference })).toEqual(off);
    const lines = [{ reference: 'l-1', amount: 100 }];
    expect(
      await p.reverseTransaction(ACCOUNT, { transactionId: 'tax_x', reference, lines }),
    ).toEqual(off);
    expect(request).not.toHaveBeenCalled();
  } finally {
    setEgressForTests(null);
  }
}

type Row = { app: string; vercel: string; tax: string };
const APP_ENVS = ['development', 'test', 'staging', 'production', ''];
const VERCEL_ENVS = ['preview', 'production', ''];
const TAX = ['', 'stripe', 'fake', 'bogus'];

/** What the rules say for one row: the driver, or the refusal. */
function expected(r: Row): 'stripe' | 'fake' | 'invalid' | 'fake_in_production' {
  if (r.tax !== '' && r.tax !== 'stripe' && r.tax !== 'fake') return 'invalid';
  let choice: 'stripe' | 'fake';
  if (r.tax === 'stripe' || r.tax === 'fake') choice = r.tax;
  else if (r.vercel === 'preview' || r.vercel === 'production') choice = 'stripe';
  else choice = r.app === 'development' || r.app === 'test' ? 'fake' : 'stripe';
  if (choice === 'fake' && (r.app === 'production' || r.vercel === 'production')) {
    return 'fake_in_production';
  }
  return choice;
}

const rows: Row[] = APP_ENVS.flatMap((app) =>
  VERCEL_ENVS.flatMap((vercel) => TAX.map((tax) => ({ app, vercel, tax }))),
);

describe('the choice matrix', () => {
  for (const r of rows) {
    for (const withKey of [true, false]) {
      const name = `APP_ENV=${r.app || '(empty)'} VERCEL_ENV=${r.vercel || '(empty)'} TAX_PROVIDER=${r.tax || '(empty)'} key=${withKey}`;
      it(name, async () => {
        const env = {
          APP_ENV: r.app,
          VERCEL_ENV: r.vercel,
          TAX_PROVIDER: r.tax,
          STRIPE_TAX_API_KEY: withKey ? KEY : '',
        };
        const want = expected(r);
        if (want === 'invalid' || want === 'fake_in_production') {
          expect(() => taxProviderAdapter(env)).toThrow();
          const { message, lines } = startUp(env);
          expect(lines).toEqual([]);
          expect(message).toContain('TAX_PROVIDER');
          expect(message).not.toContain(KEY);
          expect(message).not.toContain('bogus');
          return;
        }
        expect(taxProviderAdapter(env).provider).toBe(want === 'fake' ? 'fake' : 'stripe_tax');
        if (want === 'stripe' && !withKey) {
          // The process starts, says once that the provider is off, and it is off.
          expect(startUp(env)).toEqual({ message: '', lines: [[TAX_PROVIDER_OFF_WARNING]] });
          await expectOff(taxProviderAdapter(env));
        } else {
          expect(startUp(env)).toEqual({ message: '', lines: [] });
        }
      });
    }
  }

  it('trims the values and ignores their case in APP_ENV and VERCEL_ENV', () => {
    const env = { APP_ENV: ' Production ', TAX_PROVIDER: ' fake ', STRIPE_TAX_API_KEY: KEY };
    expect(() => assertTaxProviderConfig(env)).toThrow(/TAX_PROVIDER/);
    expect(
      taxProviderAdapter({
        APP_ENV: 'test',
        TAX_PROVIDER: ' stripe ',
        STRIPE_TAX_API_KEY: ` ${KEY} `,
      }).provider,
    ).toBe('stripe_tax');
  });

  it('a blank key is no key: one line that names the variable and holds no value', async () => {
    const env = { APP_ENV: 'staging', TAX_PROVIDER: 'stripe', STRIPE_TAX_API_KEY: '  ' };
    expect(startUp(env)).toEqual({
      message: '',
      lines: [['tax provider off: STRIPE_TAX_API_KEY is not set']],
    });
    await expectOff(taxProviderAdapter(env));
  });

  it('a stripe provider without a key answers unavailable and never calls out', async () => {
    const p = taxProviderAdapter({ APP_ENV: 'staging', TAX_PROVIDER: 'stripe' });
    expect(p.provider).toBe('stripe_tax');
    await expectOff(p);
  });
});

describe('the fake of the process', () => {
  it('is one provider per process, over FAKE_TAX_DIR', async () => {
    const env = { APP_ENV: 'development', TAX_PROVIDER: 'fake' };
    const a = taxProviderAdapter(env);
    expect(taxProviderAdapter(env)).toBe(a);
    expect(taxProviderAdapter({ APP_ENV: 'test' })).toBe(a);
    // Another provider over the same folder sees what this one stored (processes share it).
    const calc = await a.calculate('acct_1234567890abcdef', REQUEST);
    expect(calc.ok).toBe(true);
    if (!calc.ok) return;
    const other = fakeTaxProvider({ dir });
    const recorded = await other.recordTransaction('acct_1234567890abcdef', {
      calculationId: calc.calculationId,
      reference: 'inv-1',
    });
    expect(recorded.ok).toBe(true);
  });
});

describe('the test seam', () => {
  const stub: TaxProvider = {
    provider: 'fake',
    calculate: async () => ({ ok: false, kind: 'unavailable', detail: 'stub' }),
    recordTransaction: async () => ({ ok: false, kind: 'unavailable', detail: 'stub' }),
    reverseTransaction: async () => ({ ok: false, kind: 'unavailable', detail: 'stub' }),
  };

  it('puts a provider in place, whatever the environment says, and removes it with null', () => {
    setTaxProviderForTests(stub);
    expect(taxProviderAdapter({ APP_ENV: 'production', TAX_PROVIDER: 'fake' })).toBe(stub);
    setTaxProviderForTests(null);
    expect(taxProviderAdapter({ APP_ENV: 'test' })).not.toBe(stub);
  });

  it('does not change the start-up check', () => {
    setTaxProviderForTests(stub);
    expect(startUp({ APP_ENV: 'staging' })).toEqual({
      message: '',
      lines: [[TAX_PROVIDER_OFF_WARNING]],
    });
    expect(startUp({ APP_ENV: 'staging', STRIPE_TAX_API_KEY: 'sk_test_a b' }).message).toContain(
      'STRIPE_TAX_API_KEY',
    );
  });

  it('is refused unless APP_ENV is test', () => {
    const saved = process.env.APP_ENV;
    try {
      for (const value of ['development', 'production', '']) {
        process.env.APP_ENV = value;
        expect(() => setTaxProviderForTests(stub)).toThrow('APP_ENV=test');
      }
      process.env.APP_ENV = ' TEST ';
      expect(() => setTaxProviderForTests(stub)).not.toThrow();
    } finally {
      process.env.APP_ENV = saved;
    }
  });
});

describe('the entries without the key, and with a malformed one', () => {
  const root = resolve(__dirname, '../../../..');
  const MALFORMED = 'sk_test_planted bad';
  const envOf = (extra: Record<string, string>) => ({
    ...process.env,
    APP_ENV: 'staging',
    TAX_PROVIDER: '',
    STRIPE_TAX_API_KEY: '',
    VERCEL_ENV: '',
    AUTH_SECRET: 'a-secret-for-this-test-only-0123456789',
    PORTAL_DOMAIN: 'portal.example.test',
    PORT: '0',
    ...extra,
  });
  const child = (entry: string, extra: Record<string, string> = {}) =>
    spawnSync(process.execPath, ['--import', 'tsx', resolve(root, entry)], {
      cwd: root,
      env: envOf(extra),
      encoding: 'utf8',
      timeout: 60_000,
    });

  /** Starts an entry and waits until it says it runs; fails when it ends first. */
  const starts = async (entry: string, marker: string, extra: Record<string, string> = {}) => {
    const run = spawn(process.execPath, ['--import', 'tsx', resolve(root, entry)], {
      cwd: root,
      env: envOf(extra),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const closed = new Promise<void>((done) => run.once('close', () => done()));
    let stdout = '';
    let stderr = '';
    try {
      await new Promise<void>((done, fail) => {
        const timer = setTimeout(() => fail(new Error(`no start: ${stdout}${stderr}`)), 60_000);
        run.stderr.on('data', (d) => {
          stderr += String(d);
        });
        run.stdout.on('data', (d) => {
          stdout += String(d);
          if (stdout.includes(marker)) {
            clearTimeout(timer);
            done();
          }
        });
        run.once('close', (code) => {
          clearTimeout(timer);
          fail(new Error(`exited ${code}: ${stdout}${stderr}`));
        });
      });
    } finally {
      run.kill('SIGKILL');
      await closed;
    }
    saysOffOnce(stdout, stderr);
  };
  const saysOffOnce = (stdout: string, stderr: string) => {
    expect(`${stdout}\n${stderr}`.split(TAX_PROVIDER_OFF_WARNING)).toHaveLength(2);
    expect(stderr).not.toContain('refuses to start');
  };

  it(
    'the client API entry starts and says once that the provider is off',
    () => starts('apps/client/server/index.ts', 'client API listening'),
    SPAWN_TIMEOUT,
  );
  it(
    'the portal API entry starts and says once that the provider is off',
    () => starts('apps/portal/server/index.ts', 'portal API listening'),
    SPAWN_TIMEOUT,
  );
  it(
    'the worker starts and says once that the provider is off',
    // A closed port in place of the queue: this worker takes no job of the shared test database.
    () =>
      starts('apps/worker/src/main.ts', 'worker.started', {
        DISPATCH_TENANT_DATABASE_URL: 'postgres://nobody:none@127.0.0.1:1/none',
      }),
    SPAWN_TIMEOUT,
  );
  it(
    'the portal API entry with an invalid PORTAL_DOMAIN names the domain, not the key',
    () => {
      const run = child('apps/portal/server/index.ts', {
        PORTAL_DOMAIN: 'not a domain',
        VERCEL_ENV: 'production',
        APP_DOMAIN: 'app.example.test',
        TENANT_DOMAIN: 'ws.example.test',
      });
      expect(run.status).not.toBe(0);
      expect(run.stderr).toContain('portal API refuses to start');
      expect(run.stderr).toContain('PORTAL_DOMAIN');
      expect(run.stderr).not.toContain('STRIPE_TAX_API_KEY');
      expect(run.stdout).not.toContain('listening');
    },
    SPAWN_TIMEOUT,
  );

  for (const app of ['client', 'portal']) {
    it(
      `the ${app} hosted function loads in Vercel production and says once that the provider is off`,
      () => {
        const url = pathToFileURL(resolve(root, `apps/${app}/server/hosted.ts`)).href;
        const load = `const m = await import(${JSON.stringify(url)}); console.log('loaded', typeof m.default); process.exit(0);`;
        const run = spawnSync(
          process.execPath,
          ['--import', 'tsx', '--input-type=module', '-e', load],
          {
            cwd: root,
            env: envOf({ APP_ENV: 'production', VERCEL_ENV: 'production' }),
            encoding: 'utf8',
            timeout: 60_000,
          },
        );
        expect(run.stderr).not.toContain('Error');
        expect(run.status).toBe(0);
        expect(run.stdout).toContain('loaded function');
        saysOffOnce(run.stdout, run.stderr);
      },
      SPAWN_TIMEOUT,
    );
  }

  for (const [entry, prefix] of [
    ['apps/client/server/index.ts', 'client API refuses to start'],
    ['apps/portal/server/index.ts', 'portal API refuses to start'],
    ['apps/worker/src/main.ts', 'worker refuses to start'],
    ['apps/client/server/hosted.ts', ''],
    ['apps/portal/server/hosted.ts', ''],
  ] as const) {
    it(
      `${entry} refuses to start with a malformed key, naming only the variable`,
      () => {
        const run = child(entry, { STRIPE_TAX_API_KEY: MALFORMED });
        expect(run.status).not.toBe(0);
        expect(run.status).not.toBeNull();
        expect(run.stderr).toContain(prefix);
        expect(run.stderr).toContain('STRIPE_TAX_API_KEY');
        for (const text of [run.stderr, run.stdout]) {
          expect(text).not.toContain('sk_test');
          expect(text).not.toContain(TAX_PROVIDER_OFF_WARNING);
          expect(text).not.toContain('listening');
          expect(text).not.toContain('worker.started');
        }
      },
      SPAWN_TIMEOUT,
    );
  }
});

// ---------- T15PS06: the security pass ----------

describe('production never gets the fake or the seam (T15PS06)', () => {
  const stub: TaxProvider = {
    provider: 'fake',
    calculate: async () => ({ ok: false, kind: 'unavailable', detail: 'stub' }),
    recordTransaction: async () => ({ ok: false, kind: 'unavailable', detail: 'stub' }),
    reverseTransaction: async () => ({ ok: false, kind: 'unavailable', detail: 'stub' }),
  };

  it('refuses the seam in a Vercel production deployment, even with APP_ENV=test', () => {
    const saved = { APP_ENV: process.env.APP_ENV, VERCEL_ENV: process.env.VERCEL_ENV };
    try {
      process.env.APP_ENV = 'test';
      for (const value of ['production', ' Production ']) {
        process.env.VERCEL_ENV = value;
        expect(() => setTaxProviderForTests(stub)).toThrow('APP_ENV=test');
      }
      process.env.VERCEL_ENV = 'preview';
      expect(() => setTaxProviderForTests(stub)).not.toThrow();
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('a production answer is the Stripe driver whatever FAKE_TAX_DIR and its switches say', async () => {
    // Every switch of the fake is on, in the folder every process shares.
    writeFileSync(join(dir, 'switches.json'), JSON.stringify({ unavailable: true }), 'utf8');
    try {
      const fake = taxProviderAdapter({ APP_ENV: 'test', TAX_PROVIDER: 'fake' });
      expect(fake.provider).toBe('fake');
      for (const app of ['production', 'staging']) {
        const env = { APP_ENV: app, FAKE_TAX_DIR: dir, STRIPE_TAX_API_KEY: KEY };
        const p = taxProviderAdapter(env);
        expect(p.provider).toBe('stripe_tax');
        expect(p).not.toBe(fake);
        expect(() =>
          taxProviderAdapter({ ...env, TAX_PROVIDER: 'fake', APP_ENV: 'production' }),
        ).toThrow();
      }
    } finally {
      await rm(join(dir, 'switches.json'), { force: true });
    }
  });

  it('refuses a key with a space, a line break or a control character, naming only the variable', async () => {
    for (const bad of [`${KEY}\r\nx-evil: 1`, 'sk_test_a b', 'sk_test_\u0007']) {
      const env = { APP_ENV: 'staging', TAX_PROVIDER: 'stripe', STRIPE_TAX_API_KEY: bad };
      let message = '';
      try {
        assertTaxProviderConfig(env);
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toContain('STRIPE_TAX_API_KEY');
      expect(message).not.toContain('sk_test');
      expect(message).not.toContain('evil');
      const answer = await taxProviderAdapter(env).recordTransaction('acct_1234567890abcdef', {
        calculationId: 'taxcalc_x',
        reference: 'inv-1',
      });
      expect(answer).toEqual({ ok: false, kind: 'unavailable', detail: 'key_invalid' });
    }
  });

  it(
    'an entry that refuses to start prints neither the key nor the bad value',
    () => {
      const root = resolve(__dirname, '../../../..');
      const run = spawnSync(
        process.execPath,
        ['--import', 'tsx', resolve(root, 'apps/client/server/index.ts')],
        {
          cwd: root,
          env: {
            ...process.env,
            APP_ENV: 'staging',
            TAX_PROVIDER: 'bogus-value-planted',
            STRIPE_TAX_API_KEY: KEY,
            VERCEL_ENV: '',
            AUTH_SECRET: 'a-secret-for-this-test-only-0123456789',
            PORTAL_DOMAIN: 'portal.example.test',
            PORT: '0',
          },
          encoding: 'utf8',
          timeout: 60_000,
        },
      );
      expect(run.status).not.toBe(0);
      expect(run.stderr).toContain('client API refuses to start');
      expect(run.stderr).toContain('TAX_PROVIDER');
      for (const text of [run.stderr, run.stdout]) {
        expect(text).not.toContain(KEY);
        expect(text).not.toContain('bogus-value-planted');
      }
      expect(run.stdout).not.toContain('listening');
    },
    SPAWN_TIMEOUT,
  );
});
