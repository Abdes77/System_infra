// The loader (tools/fx/load.ts) against the real platform database as the migrator, with a fake
// feed. This file owns the codes QCA, QCB and QCC on any day and every row of a day in 2001.
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FxAdapter, FxDay } from '../../../packages/server/src/adapters/fx.ts';
import { loadRates, USAGE } from '../load.ts';

const url = process.env.MIGRATOR_PLATFORM_DATABASE_URL as string;
let sql: postgres.Sql;

const D1 = '2001-03-01';
const D2 = '2001-03-02';
const D3 = '2001-03-05';
const D4 = '2001-03-06';

const day = (d: string, rates: Record<string, string>): FxDay => ({
  day: d,
  rates: Object.entries(rates).map(([currency, rate]) => ({ currency, rate })),
});

function feed(days: FxDay[]): FxAdapter {
  return {
    provider: 'ecb',
    latest: async () => days.slice(0, 1),
    recent: async () => days,
    history: async () => days,
  };
}

const FEED = feed([
  day(D4, { QCA: '4.4', QCB: '4.5' }),
  day(D3, { QCA: '3.3', QCB: '3.5', QCC: '3.7' }),
  day(D2, { QCA: '2.2', QCB: '2.5' }),
  day(D1, { QCA: '1.1', QCB: '1.5' }),
]);

async function clean(): Promise<void> {
  await sql`delete from platform.fx_rates where currency like 'QC_' or day between '2001-01-01' and '2001-12-31'`;
}

async function rows(): Promise<string[]> {
  const found = await sql<{ line: string }[]>`
    select day::text || ' ' || currency || ' ' || rate::float8::text as line
    from platform.fx_rates
    where currency like 'QC_' or day between '2001-01-01' and '2001-12-31'
    order by day, currency`;
  return found.map((r) => r.line);
}

async function run(argv: string[], adapter: FxAdapter | null = FEED) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await loadRates({
    argv,
    adapter,
    sql,
    log: (l) => out.push(l),
    error: (l) => err.push(l),
  });
  return { code, out, err };
}

beforeAll(() => {
  sql = postgres(url, { max: 1, onnotice: () => {} });
});
beforeEach(clean);
afterAll(async () => {
  await clean();
  await sql.end({ timeout: 5 });
});

const ALL = [
  `${D1} QCA 1.1`,
  `${D1} QCB 1.5`,
  `${D2} QCA 2.2`,
  `${D2} QCB 2.5`,
  `${D3} QCA 3.3`,
  `${D3} QCB 3.5`,
  `${D3} QCC 3.7`,
  `${D4} QCA 4.4`,
  `${D4} QCB 4.5`,
];

describe('fx:load --history', () => {
  it('inserts only missing days and currencies, and a second run inserts nothing', async () => {
    // A stored row with another rate, and a stored day missing a currency.
    await sql`insert into platform.fx_rates (provider, day, base, currency, rate) values
      ('ecb', ${D2}, 'EUR', 'QCA', 9.9), ('ecb', ${D3}, 'EUR', 'QCA', 8.8)`;
    const first = await run(['--history']);
    expect(first.code).toBe(0);
    expect(first.out.join('\n')).toContain('the feed has 4 day(s); inserted 7 row(s)');
    expect(await rows()).toEqual(
      ALL.map((l) => (l === `${D2} QCA 2.2` ? `${D2} QCA 9.9` : l)).map((l) =>
        l === `${D3} QCA 3.3` ? `${D3} QCA 8.8` : l,
      ),
    );
    const second = await run(['--history']);
    expect(second.code).toBe(0);
    expect(second.out.join('\n')).toContain('inserted 0 row(s)');
    expect(await rows()).toHaveLength(ALL.length);
  });
});

describe('fx:load --replace', () => {
  async function seed(): Promise<void> {
    await sql`insert into platform.fx_rates (provider, day, base, currency, rate) values
      ('ecb', ${D2}, 'EUR', 'QCA', 7.7), ('ecb', ${D2}, 'EUR', 'QCC', 7.8),
      ('ecb', ${D3}, 'EUR', 'QCA', 6.6), ('ecb', ${D1}, 'EUR', 'QCA', 5.5)`;
  }

  it('replaces exactly that day and leaves its neighbours', async () => {
    await seed();
    const r = await run(['--replace', D2]);
    expect(r.code).toBe(0);
    expect(r.out.join('\n')).toContain(`${D2}: deleted 2 row(s), inserted 2 row(s)`);
    expect(await rows()).toEqual([
      `${D1} QCA 5.5`,
      `${D2} QCA 2.2`,
      `${D2} QCB 2.5`,
      `${D3} QCA 6.6`,
    ]);
  });

  it('refuses a day the feed lacks and a malformed day, and changes nothing', async () => {
    await seed();
    const before = await rows();
    const lacking = await run(['--replace', '2001-03-03']);
    expect(lacking.code).toBe(1);
    expect(lacking.err.join('\n')).toContain('holds no rates for 2001-03-03');
    for (const bad of ['2001-02-30', 'yesterday', '2001-3-3']) {
      const r = await run(['--replace', bad]);
      expect(r.code).toBe(1);
      expect(r.err.join('\n')).toContain('is not a day');
    }
    expect(await rows()).toEqual(before);
  });

  it('with --allow-empty deletes a day the feed lacks and nothing else', async () => {
    await sql`insert into platform.fx_rates (provider, day, base, currency, rate) values
      ('ecb', '2001-03-03', 'EUR', 'QCA', 1.3), ('ecb', '2001-03-03', 'EUR', 'QCB', 1.4),
      ('ecb', ${D1}, 'EUR', 'QCA', 5.5)`;
    const r = await run(['--replace', '2001-03-03', '--allow-empty']);
    expect(r.code).toBe(0);
    expect(r.out.join('\n')).toContain('deleted 2 row(s), inserted 0 row(s)');
    expect(await rows()).toEqual([`${D1} QCA 5.5`]);
  });

  it('is one transaction: a failing insert keeps the old rows', async () => {
    await seed();
    const before = await rows();
    // A rate of 0 breaks the table's check after the delete ran.
    const broken = feed([day(D2, { QCA: '0', QCB: '2.5' })]);
    const r = await run(['--replace', D2], broken);
    expect(r.code).toBe(1);
    expect(await rows()).toEqual(before);
  });
});

describe('fx:load arguments', () => {
  it('prints the usage and gives 2 for an unknown flag, both modes, none, help or a stray --allow-empty', async () => {
    const lists = [
      ['--no-such-flag'],
      ['--history', '--replace', D1],
      [],
      ['--help'],
      ['--allow-empty'],
      ['--history', '--allow-empty'],
      ['--replace'],
      ['--history', 'extra'],
    ];
    for (const argv of lists) {
      const r = await run(argv);
      expect(r.code, argv.join(' ')).toBe(2);
      expect(r.err.join('\n')).toBe(USAGE);
    }
    expect(await rows()).toEqual([]);
  });

  it('gives 1 for FX_SOURCE=off', async () => {
    const r = await run(['--history'], null);
    expect(r.code).toBe(1);
    expect(r.err.join('\n')).toContain('FX_SOURCE is off');
  });

  it('refuses the fixture source without --target and connects to nothing', async () => {
    const open = vi.fn();
    const err: string[] = [];
    for (const env of [{ FX_SOURCE: 'fixture' }, { APP_ENV: 'test' }]) {
      const code = await loadRates({
        argv: ['--history'],
        env,
        open,
        log: () => {},
        error: (l) => err.push(l),
      });
      expect(code).toBe(1);
    }
    expect(err.join('\n')).toContain('--target');
    expect(open).not.toHaveBeenCalled();
  });

  it('opens and closes its own connection from the target', async () => {
    const end = vi.fn(async () => {});
    // The real connection stays open for the test; only its `end` is counted.
    const wrapped = new Proxy(sql, {
      get: (t, p, r) => (p === 'end' ? end : Reflect.get(t, p, r)),
    });
    const open = vi.fn((u: string) => {
      expect(u).toContain('/erp_test');
      return wrapped;
    });
    const out: string[] = [];
    const code = await loadRates({
      argv: ['--history', '--target', 'test'],
      env: { FX_SOURCE: 'fixture' },
      adapter: FEED,
      open,
      log: (l) => out.push(l),
      error: () => {},
    });
    expect(code).toBe(0);
    expect(open).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledTimes(1);
  });
});
