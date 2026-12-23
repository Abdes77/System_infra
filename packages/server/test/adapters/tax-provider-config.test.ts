// The choice of the tax provider, the start-up check and the test seam (design part 15, T15PS05).
// The matrix is APP_ENV x VERCEL_ENV x TAX_PROVIDER x key; the entries that must refuse to start
// without the key are started in a child process (APP_ENV=staging, no STRIPE_TAX_API_KEY).
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  assertTaxProviderConfig,
  fakeTaxProvider,
  setTaxProviderForTests,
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
      it(name, () => {
        const env = {
          APP_ENV: r.app,
          VERCEL_ENV: r.vercel,
          TAX_PROVIDER: r.tax,
          STRIPE_TAX_API_KEY: withKey ? KEY : '',
        };
        const want = expected(r);
        if (want === 'invalid' || want === 'fake_in_production') {
          expect(() => taxProviderAdapter(env)).toThrow();
          let message = '';
          try {
            assertTaxProviderConfig(env);
          } catch (error) {
            message = (error as Error).message;
          }
          expect(message).toContain('TAX_PROVIDER');
          expect(message).not.toContain(KEY);
          expect(message).not.toContain('bogus');
          return;
        }
        expect(taxProviderAdapter(env).provider).toBe(want === 'fake' ? 'fake' : 'stripe_tax');
        if (want === 'stripe' && !withKey) {
          let message = '';
          try {
            assertTaxProviderConfig(env);
          } catch (error) {
            message = (error as Error).message;
          }
          expect(message).toContain('STRIPE_TAX_API_KEY');
        } else {
          expect(() => assertTaxProviderConfig(env)).not.toThrow();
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

  it('the message of the key refusal holds no value of the environment', () => {
    const env = { APP_ENV: 'staging', TAX_PROVIDER: 'stripe', STRIPE_TAX_API_KEY: '  ' };
    expect(() => assertTaxProviderConfig(env)).toThrow('STRIPE_TAX_API_KEY');
  });

  it('a stripe provider without a key answers unavailable and never calls out', async () => {
    const p = taxProviderAdapter({ APP_ENV: 'staging', TAX_PROVIDER: 'stripe' });
    const answer = await p.recordTransaction('acct_1234567890abcdef', {
      calculationId: 'taxcalc_x',
      reference: 'inv-1',
    });
    expect(answer).toMatchObject({ ok: false, kind: 'unavailable' });
  });
});

describe('the fake of the process', () => {
  it('is one provider per process, over FAKE_TAX_DIR', async () => {
    const env = { APP_ENV: 'development', TAX_PROVIDER: 'fake' };
    const a = taxProviderAdapter(env);
    expect(taxProviderAdapter(env)).toBe(a);
    expect(taxProviderAdapter({ APP_ENV: 'test' })).toBe(a);
    // Another provider over the same folder sees what this one stored (processes share it).
    const request = {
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
    const calc = await a.calculate('acct_1234567890abcdef', request);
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
    expect(() => assertTaxProviderConfig({ APP_ENV: 'staging' })).toThrow('STRIPE_TAX_API_KEY');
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

describe('the entries refuse to start without the key (APP_ENV=staging)', () => {
  const root = resolve(__dirname, '../../../..');
  const child = (entry: string, extra: Record<string, string> = {}) =>
    spawnSync(process.execPath, ['--import', 'tsx', resolve(root, entry)], {
      cwd: root,
      env: {
        ...process.env,
        APP_ENV: 'staging',
        TAX_PROVIDER: '',
        STRIPE_TAX_API_KEY: '',
        VERCEL_ENV: '',
        AUTH_SECRET: 'a-secret-for-this-test-only-0123456789',
        PORTAL_DOMAIN: 'portal.example.test',
        PORT: '0',
        ...extra,
      },
      encoding: 'utf8',
      timeout: 60_000,
    });
  const refuses = (run: ReturnType<typeof child>, prefix: string) => {
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain(prefix);
    expect(run.stderr).toContain('STRIPE_TAX_API_KEY');
    expect(run.stdout).not.toContain('listening');
  };

  it(
    'the client API entry',
    () => refuses(child('apps/client/server/index.ts'), 'client API refuses to start'),
    SPAWN_TIMEOUT,
  );
  it(
    'the portal API entry',
    () => refuses(child('apps/portal/server/index.ts'), 'portal API refuses to start'),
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
  it(
    'the worker',
    () => refuses(child('apps/worker/src/main.ts'), 'worker refuses to start'),
    SPAWN_TIMEOUT,
  );

  for (const app of ['client', 'portal']) {
    it(
      `importing the ${app} hosted function fails naming the variable`,
      () => {
        const run = spawnSync(
          process.execPath,
          ['--import', 'tsx', resolve(root, `apps/${app}/server/hosted.ts`)],
          {
            cwd: root,
            env: {
              ...process.env,
              APP_ENV: 'staging',
              TAX_PROVIDER: '',
              STRIPE_TAX_API_KEY: '',
              VERCEL_ENV: '',
              AUTH_SECRET: 'a-secret-for-this-test-only-0123456789',
              PORTAL_DOMAIN: 'portal.example.test',
            },
            encoding: 'utf8',
            timeout: 60_000,
          },
        );
        expect(run.status).not.toBe(0);
        expect(run.stderr).toContain('STRIPE_TAX_API_KEY');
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
