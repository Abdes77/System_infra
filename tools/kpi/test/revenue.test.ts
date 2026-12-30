// Tests of `node tools/kpi/revenue.mjs` (KTB 10): its arguments and its own database, the verdict on what the
// children answer, the delivery that is cut off, the comparison, and small runs of the whole command: it
// finds nothing wrong, it finds two planted faults, and its database is gone after each way it can end.
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PlatformApi } from '@erp/db';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import { psql } from '../../db/lib.mjs';
import { repoRoot } from '../lib.mjs';
import {
  argsOf,
  assertOwnDatabase,
  DATABASE,
  isReading,
  logLine,
  measureKtb10,
  revenueEnv,
  revenueReading,
  TARGET,
} from '../revenue.mjs';
import { type Expected, FAULTS } from '../revenue-histories.ts';
import {
  type Compared,
  cutting,
  differencesOf,
  faultsOf,
  type Played,
  type StoredRow,
} from '../revenue-run.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const isThere = (): boolean =>
  psql(`select count(*) from pg_database where datname = '${DATABASE}'`) === '1';
/** What the command records. */
const recorded = (): string =>
  ['docs/KPI_LOG.md', 'autobuild/kpi.json']
    .map((file) => readFileSync(join(repoRoot, file), 'utf8'))
    .join('\n');

describe('arguments', () => {
  it('plays 1,000 histories from seed 1 when nothing is said', () => {
    expect(argsOf([])).toEqual({ gate: false, histories: 1000, seed: 1 });
    expect(argsOf(['--gate', '--histories', '40', '--seed=7', '--fault', 'all'])).toEqual({
      gate: true,
      histories: 40,
      seed: 7,
      fault: 'all',
    });
  });

  it('refuses what is no number, too big or unknown', () => {
    for (const bad of [
      ['--histories', '0'],
      ['--histories', '1.5'],
      ['--histories', 'many'],
      ['--seed', '-1'],
      ['--seed', '99999999'],
      ['--database', 'erp_dev'],
      ['more'],
    ]) {
      expect(() => argsOf(bad), bad.join(' ')).toThrow();
    }
  });

  it('takes the name of a fault, or all of them', () => {
    expect(faultsOf(undefined)).toEqual([]);
    expect(faultsOf('all')).toEqual(FAULTS);
    expect(faultsOf('tax not taken off')).toEqual(['tax not taken off']);
    expect(() => faultsOf('no such fault')).toThrow(/no fault "no such fault"/);
  });

  it('records only 1,000 histories or more, without a fault', () => {
    expect(isReading({ histories: 1000, seed: 1 })).toBe(true);
    expect(isReading({ histories: 999, seed: 1 })).toBe(false);
    expect(isReading({ histories: 1000, seed: 1, fault: 'all' })).toBe(false);
  });
});

describe('its own database', () => {
  it('points every address at it, and keeps no key of Stripe', () => {
    const env = revenueEnv({
      PATH: '/bin',
      STRIPE_SECRET_KEY: 'sk_live_no',
      CLIENT_PLATFORM_DATABASE_URL: 'postgres://a:b@db.example/production',
      CLIENT_TENANT_DATABASE_URL_X: 'postgres://a:b@db.example/production',
    });
    expect(env.PATH).toBe('/bin');
    expect(env).not.toHaveProperty('STRIPE_SECRET_KEY');
    expect(JSON.stringify(env)).not.toContain('db.example');
    expect(() => assertOwnDatabase(env)).not.toThrow();
  });

  it('refuses any other name, and no address at all', () => {
    const env = revenueEnv();
    for (const name of ['erp_test', 'erp_dev', `${DATABASE}_2`]) {
      const other = { ...env, ADMIN_TENANT_DATABASE_URL: `postgres://a:b@localhost/${name}` };
      expect(() => assertOwnDatabase(other), name).toThrow(/ADMIN_TENANT_DATABASE_URL does not/);
    }
    expect(() => assertOwnDatabase({ PATH: '/bin' })).toThrow(/no database address/);
  });
});

describe('the verdict', () => {
  const COUNT = 1000;
  const seeds = Array.from({ length: COUNT }, (_, i) => i + 1);
  const played = (change: Partial<Played> = {}): Played[] =>
    seeds.map((seed) => ({
      seed,
      ms: 100,
      problems: [],
      cut: seed % 5 === 1,
      webhook: 50,
      daily: 10,
      ...change,
    }));
  const compared = (change: Partial<Compared> = {}): Compared => ({
    rows: 61 * COUNT,
    units: 3000,
    differences: [],
    stray: [],
    faults: {},
    faulty: 0,
    ...change,
  });
  const read = (p: Played[], c: Compared, fault?: string) =>
    revenueReading({ seeds, played: p, compared: c, seconds: 60, ...(fault ? { fault } : {}) });

  it('is 0 when nothing differs', () => {
    const reading = read(played(), compared());
    expect(reading).toMatchObject({ value: 0, pass: true });
    expect(reading.detail).toContain('webhook 50000, daily reading 10000, before a deletion 1000');
    expect(reading.detail).toContain('200 deliveries cut off; one history p50 100 ms');
  });

  it('counts a history once, whether a row, a value or a delivery was wrong', () => {
    const list = played();
    list[1] = { ...(list[1] as Played), problems: ['invoice.paid evt: Stripe took too long'] };
    const differences = [
      { seed: 2, found: ['a row'] },
      { seed: 9, found: ['a value'] },
    ];
    const reading = read(list, compared({ differences }));
    expect(reading).toMatchObject({ value: 2, pass: false });
    expect(reading.detail).toContain('seed 2: a row; invoice.paid evt: Stripe took too long (2)');
    expect(read(list, compared())).toMatchObject({ value: 1, pass: false });
    expect(read(played(), compared({ stray: ['invoice in_x il_x'] }))).toMatchObject({
      value: 1,
      pass: false,
    });
  });

  it('is no reading when a history, the cuts or one of the three ways is missing', () => {
    expect(() => read(played().slice(1), compared())).toThrow(/999 histories were played/);
    expect(() => read([...played().slice(1), ...played().slice(1, 2)], compared())).toThrow();
    expect(() => read(played({ cut: false }), compared())).toThrow(/only 0 histories/);
    expect(() => read(played({ webhook: 0 }), compared())).toThrow(/webhook 0/);
    expect(() => read(played({ daily: 0 }), compared())).toThrow(/daily reading 0/);
    expect(() => read(played(), compared({ rows: 60 * COUNT }))).toThrow(/before a deletion 0/);
  });

  it('a run with faults passes only when each was found and nothing else is wrong', () => {
    const faults = { one: 3, two: 1 };
    expect(read(played(), compared({ faults, faulty: 4 }), 'all')).toMatchObject({
      value: 4,
      pass: true,
    });
    const missed = read(played(), compared({ faults: { ...faults, two: 0 }, faulty: 3 }), 'all');
    expect(missed.pass).toBe(false);
    expect(missed.detail).toContain('NOT found: two');
    const differences = [{ seed: 1, found: ['a row'] }];
    expect(read(played(), compared({ faults, faulty: 4, differences }), 'all').pass).toBe(false);
    expect(read(played(), compared(), 'all').pass).toBe(false);
  });

  it('writes one row of the log', () => {
    const of = (value: number | null, pass: boolean) =>
      logLine('2026-12-23', 'TAB2S10b', { value, pass, detail: 'a | b\nc', target: TARGET });
    expect(of(0, true)).toBe(
      '| 2026-12-23 | TAB2S10b | KTB10 | 0: a / b c | target met; node tools/kpi/revenue.mjs |',
    );
    expect(of(3, false)).toContain('| 3: a / b c | target missed;');
    expect(of(null, false)).toContain('| no reading: a / b c | measurement broke;');
  });
});

describe('a delivery that is cut off', () => {
  function platform() {
    const made: string[] = [];
    const api = {
      revenue_put: async () => {
        made.push('put');
        return { added: 1, unknown: 0 };
      },
      billing_event_begin: async () => {
        made.push('begin');
        return 'run';
      },
      billing_event_finish: async () => {
        made.push('finish');
        return true;
      },
      billing_clock_save: async () => {
        made.push('past due');
        return true;
      },
    };
    return { made, api: api as unknown as PlatformApi };
  }

  it.each([
    { isAfter: false, made: ['put', 'begin', 'finish'] },
    { isAfter: true, made: ['put', 'begin', 'past due', 'finish'] },
  ])('throws once, at the write that was chosen (after it: $isAfter)', async (story) => {
    const { made, api } = platform();
    const cut = cutting(api, 2, story.isAfter);
    await cut.platform.revenue_put([]);
    cut.arm();
    await cut.platform.billing_event_begin('evt', 'run');
    expect(cut.made()).toBe(false);
    await expect(cut.platform.billing_clock_save('t', null, null, new Date())).rejects.toThrow(
      /cut off/,
    );
    expect(cut.made()).toBe(true);
    cut.arm();
    await cut.platform.billing_event_finish('evt', 'run');
    expect(made).toEqual(story.made);
  });
});

describe('the comparison', () => {
  const at = '2026-01-02T03:04:05.000Z';
  const company = {
    key: 'c1',
    person: 'p1',
    subscription: 'sub_1',
    signedUpAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null as string | null,
  };
  const times = { paidAt: at, periodFrom: at, periodTo: '2026-02-02T03:04:05.000Z' };
  const same = { source: 'invoice' as const, sourceId: 'in_1', line: 'il_1', currency: 'EUR' };
  const expected: Expected = {
    rows: [
      { ...same, ...times, company: 'c1', invoice: 'in_1', subscription: 'sub_1', amountMinor: 5 },
    ],
    values: { 'user:p1': null, c1: 5 },
  };
  const row: StoredRow = {
    ...same,
    ...times,
    tenantId: 'c1',
    userId: 'p1',
    signedUpAt: company.signedUpAt,
    amount: '5',
  };
  const differences = (rows: StoredRow[], values: Record<string, number | null>, of = company) =>
    differencesOf({ rows, values }, expected, [of]);
  const right = { 'user:p1': null, c1: 5 };

  it('finds nothing where all is equal', () => {
    expect(differences([row], right)).toEqual([]);
    const gone = { ...company, deletedAt: at };
    expect(differences([{ ...row, tenantId: null }], right, gone)).toEqual([]);
    expect(differences([row], right, gone)).toEqual([
      'invoice in_1 il_1: tenantId is c1, not null',
    ]);
  });

  it('finds every field that differs', () => {
    const wrong: Partial<StoredRow>[] = [
      { tenantId: null },
      { userId: 'p2' },
      { signedUpAt: null },
      { amount: '6' },
      { currency: 'SEK' },
      { paidAt: times.periodTo },
      { periodFrom: times.periodTo },
      { periodTo: at },
    ];
    for (const change of wrong) {
      const [field] = Object.keys(change);
      const found = differences([{ ...row, ...change }], right);
      expect(found).toHaveLength(1);
      expect(found[0]).toContain(`: ${field} is `);
    }
  });

  it('finds a row too few, a row too many and a value that is not the one', () => {
    expect(differences([], right)).toEqual(['invoice in_1 il_1: missing (5 EUR)']);
    expect(differences([row, { ...row, source: 'refund' }], right)).toEqual([
      'refund in_1 il_1: not expected (5 EUR)',
    ]);
    expect(differences([row], { ...right, 'user:p1': 0 })).toEqual([
      'the value of user:p1 is 0, not null',
    ]);
    expect(differences([row], { c1: 5 })).toEqual(['the value of user:p1 is undefined, not null']);
  });
});

describe('the command', () => {
  const COMMAND = join(repoRoot, 'tools/kpi/revenue.mjs');
  afterAll(() => {
    psql(`drop database if exists ${DATABASE} with (force)`);
  });

  it.each(['a failed refund forgotten', 'every row rounded by itself'])(
    'finds the fault "%s" in 40 histories, and nothing else',
    { timeout: 240_000 },
    async (fault) => {
      const before = recorded();
      const reading = await measureKtb10({ histories: 40, seed: 1, fault });
      expect(reading.detail).toContain('1 of 1 faults found');
      expect(reading.detail).toContain('without a fault 0 of 40 histories');
      expect(reading.pass).toBe(true);
      expect(reading.value).toBeGreaterThan(0);
      expect(isThere()).toBe(false);
      expect(recorded()).toBe(before);
    },
  );

  it('leaves no database after a failure, and says so with its exit code', {
    timeout: 240_000,
  }, () => {
    const run = spawnSync(process.execPath, [COMMAND, '--fault', 'no such fault'], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    expect(run.stdout).toContain('KTB10: no reading; measurement broke: prepare');
    expect(run.stderr).toContain('no fault "no such fault"');
    expect(run.status).toBe(1);
    expect(isThere()).toBe(false);
  });

  it.each([
    { signal: 'SIGINT', code: 130 },
    { signal: 'SIGTERM', code: 143 },
  ] as const)(
    'leaves no database after $signal',
    { timeout: 240_000 },
    async ({ signal, code }) => {
      const child = spawn(process.execPath, [COMMAND, '--histories', '400'], {
        cwd: repoRoot,
        stdio: 'ignore',
      });
      const exited = new Promise<number | null>((resolve) => child.once('exit', resolve));
      // Histories are being played: rows are stored.
      const hasRows = (): boolean => {
        try {
          return (
            psql('select count(*) > 50 from platform.revenue_entries', { db: DATABASE }) === 't'
          );
        } catch {
          return false;
        }
      };
      while (child.exitCode === null && !hasRows()) await new Promise((r) => setTimeout(r, 200));
      child.kill(signal);
      expect(await exited).toBe(code);
      expect(isThere()).toBe(false);
    },
  );
});
