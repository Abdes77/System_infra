// The whole reference-rate path (docs/design/part-14.md 3.1 and 4.1; T14RS05): the cron job
// `money-rates-fetch` with its real platform functions on erp_test as the client role (only the
// cursor pair is kept in memory, since other files run the job in the same hour on the real
// cursor), a clean process memory per run, and a spy on `fx_rates_put`.
//
// erp_test is shared and lasts across runs. This file owns the codes QD? on any day and every row
// on a weekday 105 to 118 days back (UTC): before and after its cases the migrator deletes both.
// The fixture path writes only the fixture's own rates on the fixture's five days, as the cron
// route of other tests does; every other case uses QD? codes on days of its band (the 120-day
// boundary case also on the oldest weekday at most 120 days back, which only QD? codes use).
import {
  type FxRateItem,
  type FxRateRow,
  type PlatformApi,
  PlatformApiError,
  platformApi,
} from '@erp/db';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FxAdapter, type FxDay, fxAdapter } from '../../src/adapters/fx.ts';
import { FX_FETCH_MAX_ITEMS, fxFetchJob, fxFetchMemory } from '../../src/money/fx-fetch.ts';
import { fakeBudget, type LogSpy, shiftDay, spyLogs, trimRate } from './fakes.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

const TENANT = '0193d1f4-7d3a-7c55-9a1e-5e1a7e9a3b21';
const BAND = { from: 118, to: 105 } as const;

const migrator = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const asClient = platformApi('client');

/** 1 (Monday) to 7 (Sunday). */
const isoDow = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
const isWeekday = (day: string): boolean => isoDow(day) < 6;

let today = '';
let t0: Date;
/** The weekdays of the band, oldest first (ten of them). */
const band: string[] = [];
/** A Saturday of the band. */
let saturday = '';
/** A weekday at least 3 days ahead. */
let future = '';
/** The oldest weekday at most 120 days back, and the newest weekday at least 121 back. */
let oldestOk = '';
let newestOld = '';
/** The fixture adapter, built once from t0. */
let fixture: FxAdapter;

const cleanUp = () =>
  migrator(
    `delete from platform.fx_rates x where x.currency like 'QD_' or x.day between $1 and $2`,
    [shiftDay(today, -BAND.from), shiftDay(today, -BAND.to)],
  );

beforeAll(async () => {
  const [row] = await migrator(
    `select (now() at time zone 'utc')::date::text as today,
            to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as now`,
  );
  today = String(row?.today);
  t0 = new Date(String(row?.now));
  for (let back = BAND.from; back >= BAND.to; back--) {
    const day = shiftDay(today, -back);
    if (isWeekday(day)) band.push(day);
    else if (isoDow(day) === 6 && !saturday) saturday = day;
  }
  future = shiftDay(today, 3);
  while (!isWeekday(future)) future = shiftDay(future, 1);
  oldestOk = shiftDay(today, -120);
  while (!isWeekday(oldestOk)) oldestOk = shiftDay(oldestOk, 1);
  newestOld = shiftDay(today, -121);
  while (!isWeekday(newestOld)) newestOld = shiftDay(newestOld, -1);
  const built = fxAdapter({ FX_SOURCE: 'fixture' }, { now: () => t0 });
  if (!built) throw new Error('the fixture adapter is null');
  fixture = built;
  await cleanUp();
});
afterAll(cleanUp);

let logs: LogSpy;
beforeEach(async () => {
  await cleanUp();
  logs = spyLogs();
});
afterEach(() => logs.restore());

/** `latest()` answers what `recent()` answers: the shared store may already hold the newest day. */
const both = (a: FxAdapter): FxAdapter => ({
  provider: 'ecb',
  latest: () => a.recent(),
  recent: () => a.recent(),
  history: () => a.history(),
});

/** An adapter answering `days` (newest first) from each of its three methods. */
function feed(days: FxDay[]): FxAdapter {
  const sorted = () =>
    structuredClone(days).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  return {
    provider: 'ecb',
    latest: async () => sorted(),
    recent: async () => sorted(),
    history: async () => sorted(),
  };
}

const day = (d: string, rates: Record<string, string>): FxDay => ({
  day: d,
  rates: Object.entries(rates).map(([currency, rate]) => ({ currency, rate })),
});

interface Put {
  provider: string;
  batch: FxRateItem[];
}

/**
 * The job's real platform functions as the process role (the client role), with the cursor pair
 * in memory and every `fx_rates_put` call recorded. A fresh one has an empty cursor.
 */
function jobPlatform() {
  const real = platformApi();
  const cursors = new Map<string, string>();
  const puts: Put[] = [];
  const platform: PlatformApi = {
    ...real,
    fx_rates_put: (provider, batch) => {
      puts.push(structuredClone({ provider, batch }));
      return real.fx_rates_put(provider, batch);
    },
    job_cursor_get: async (name) => cursors.get(name) ?? null,
    job_cursor_set: async (name, cursor) => {
      cursors.set(name, cursor);
    },
  };
  return { platform, puts, cursors };
}

/** One run of the job with a clean process memory and an empty cursor; it must resolve. */
async function runJob(adapter: FxAdapter, now: () => Date = () => t0) {
  const p = jobPlatform();
  const job = fxFetchJob({ now, adapter, platform: p.platform, memory: fxFetchMemory() });
  await expect(job.run(TENANT, fakeBudget(60_000))).resolves.toBeUndefined();
  return p;
}

/** Every stored row of `days`, as the migrator, `fetched_at` included. */
const rowsOn = async (days: string[]) =>
  (
    await migrator(
      `select x.provider || ' ' || x.day::text || ' ' || x.base || ' ' || x.currency || ' ' ||
              x.rate::text || ' ' || x.fetched_at::text as line
         from platform.fx_rates x where x.day = any($1::date[]) order by x.day, x.currency`,
      [days],
    )
  ).map((r) => String(r.line));

const asRows = (d: string, rates: Record<string, string>): FxRateRow[] =>
  Object.entries(rates)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([currency, rate]) => ({ day: d, base: 'EUR', currency, rate }));

const failed = () => logs.of('fx.fetch_failed').map((l) => l.args[1]);
const fetched = () => logs.of('fx.fetch').map((l) => l.args[1]);

describe('the fixture path, end to end', () => {
  it('stores the fixture five days exactly; a second run inserts 0 and changes no row', async () => {
    const adapter = both(fixture);
    const days = await fixture.recent();
    expect(days).toHaveLength(5);

    await runJob(adapter);
    expect(failed()).toEqual([]);
    for (const d of days) {
      const expected = [...d.rates]
        .sort((a, b) => (a.currency < b.currency ? -1 : 1))
        .map((r) => ({ day: d.day, base: 'EUR', currency: r.currency, rate: trimRate(r.rate) }));
      expect(expected).toHaveLength(30);
      expect(await asClient.fx_rates_on('ecb', d.day), d.day).toEqual(expected);
    }
    const before = await rowsOn(days.map((d) => d.day));
    expect(before).toHaveLength(150);

    // A fresh process memory and an empty in-memory cursor; the adapter's clock never moves.
    const second = await runJob(adapter);
    expect(second.puts.length).toBe(5);
    expect(fetched()).toHaveLength(2);
    expect(fetched()[0]).toMatchObject({ days: 5 });
    expect(fetched().at(-1)).toEqual({ days: 5, inserted: 0 });
    expect(logs.of('fx.mismatch')).toEqual([]);
    expect(await rowsOn(days.map((d) => d.day))).toEqual(before);

    // Only the job's clock moved (an hour on): still nothing inserted, no row changed.
    const third = await runJob(adapter, () => new Date(t0.getTime() + 3_600_000));
    expect(third.puts.length).toBeGreaterThan(0);
    expect(fetched().at(-1)).toMatchObject({ inserted: 0 });
    expect(await rowsOn(days.map((d) => d.day))).toEqual(before);
    expect(failed()).toEqual([]);
  });
});

describe('every refusal of 3.1 a feed can cause, through the job', () => {
  // Each feed holds two good days of QDA (one before, one after the bad day in the band) and the
  // bad day. The bad day is sent and refused whole by fx_rates_put; the good days are stored.
  const GOOD = { QDA: '1.5' };
  const cases: { name: string; bad: () => FxDay; seed?: () => FxRateItem[] }[] = [
    { name: 'a weekday at least 3 days ahead', bad: () => day(future, { QDA: '1.5' }) },
    { name: 'a Saturday', bad: () => day(saturday, { QDA: '1.5' }) },
    {
      name: 'a currency not of three capital letters',
      bad: () => day(band[4] as string, { QDA: '1.5', qdc: '1.5' }),
    },
    {
      name: 'the base currency EUR itself',
      bad: () => day(band[4] as string, { QDA: '1.5', EUR: '1' }),
    },
    { name: 'a rate of 0', bad: () => day(band[4] as string, { QDA: '1.5', QDC: '0' }) },
    {
      name: 'a malformed rate (+1.5)',
      bad: () => day(band[4] as string, { QDA: '1.5', QDC: '+1.5' }),
    },
    {
      name: 'a malformed rate (1,5)',
      bad: () => day(band[4] as string, { QDA: '1.5', QDC: '1,5' }),
    },
    {
      name: 'a rate 60 % off the stored rate of a day before',
      seed: () => [{ day: band[3] as string, currency: 'QDE', rate: '1' }],
      bad: () => day(band[4] as string, { QDA: '1.5', QDE: '1.6' }),
    },
  ];

  for (const c of cases) {
    it(`${c.name}: logged with its day, nothing of that day stored, the other days stored`, async () => {
      const seed = c.seed?.() ?? [];
      if (seed.length > 0) expect(await asClient.fx_rates_put('ecb', seed)).toBe(seed.length);
      const bad = c.bad();
      const first = band[1] as string;
      const last = band[8] as string;
      const seeded = await rowsOn(seed.map((s) => s.day));

      const { puts } = await runJob(feed([day(first, GOOD), bad, day(last, GOOD)]));

      // The job sent the bad day and the function refused it.
      expect(puts.map((p) => p.batch[0]?.day)).toEqual([first, bad.day, last].sort());
      expect(failed()).toEqual([{ day: bad.day, error: 'INVALID_BATCH' }]);
      expect(await rowsOn([bad.day])).toEqual([]);
      expect(fetched()).toEqual([{ days: 2, inserted: 2 }]);
      expect(await asClient.fx_rates_on('ecb', first)).toEqual(asRows(first, GOOD));
      expect(await asClient.fx_rates_on('ecb', last)).toEqual(asRows(last, GOOD));
      expect(await rowsOn(seed.map((s) => s.day))).toEqual(seeded);
    });
  }
});

describe('the refusals the job prevents by construction (a spy on fx_rates_put)', () => {
  const expectWellFormed = (puts: Put[]) => {
    const days: string[] = [];
    for (const { provider, batch } of puts) {
      expect(provider).toBe('ecb');
      expect(batch.length).toBeGreaterThan(0);
      expect(batch.length).toBeLessThanOrEqual(5000);
      expect(new Set(batch.map((i) => i.day)).size, 'one day per call').toBe(1);
      for (const item of batch) {
        expect(Object.keys(item).sort()).toEqual(['currency', 'day', 'rate']);
        for (const value of Object.values(item)) expect(typeof value).toBe('string');
      }
      days.push(batch[0]?.day as string);
    }
    expect(days, 'oldest day first').toEqual([...days].sort());
    expect(new Set(days).size).toBe(days.length);
  };

  it('never sends a day over 120 days back; one day per call, oldest first, provider ecb, three string keys', async () => {
    // Rate entries carrying an extra key: the items sent still have exactly the three keys.
    const extra = (d: FxDay): FxDay => ({
      day: d.day,
      rates: d.rates.map((r) => ({ ...r, source: 'feed', note: 1 }) as FxDay['rates'][number]),
    });
    const adapter = feed([
      day(band[2] as string, { QDG: '2.5', QDH: '3' }),
      day(newestOld, { QDG: '2.5' }),
      extra(day(band[7] as string, { QDG: '2.5', QDH: '3.0' })),
      day(oldestOk, { QDG: '2.5' }),
      day(band[5] as string, { QDH: '3' }),
    ]);
    const { puts } = await runJob(adapter);

    expectWellFormed(puts);
    expect(puts.map((p) => p.batch[0]?.day)).toEqual([oldestOk, band[2], band[5], band[7]]);
    expect(JSON.stringify(puts)).not.toContain(newestOld);
    expect(failed()).toEqual([]);
    expect(fetched()).toEqual([{ days: 4, inserted: 6 }]);

    // The 120-day boundary on weekends, read as the migrator: the oldest weekday at most 120
    // days back is stored, the newest weekday at least 121 back is not, and the function itself
    // refuses it from the client role.
    expect(await rowsOn([oldestOk])).toEqual([
      expect.stringMatching(new RegExp(`^ecb ${oldestOk} EUR QDG 2\\.500000000000 `)),
    ]);
    expect(await rowsOn([newestOld])).toEqual([]);
    await expect(
      asClient.fx_rates_put('ecb', [{ day: newestOld, currency: 'QDG', rate: '2.5' }]),
    ).rejects.toMatchObject({ code: 'INVALID_BATCH' });
    expect(await asClient.fx_rates_on('ecb', band[7] as string)).toEqual(
      asRows(band[7] as string, { QDG: '2.5', QDH: '3' }),
    );
  });

  it('sends a day of 5,000 rates in one call and never a day of more (nor splits it)', async () => {
    const codes = Array.from({ length: 26 }, (_, i) => `QD${String.fromCharCode(65 + i)}`);
    const many = (d: string, n: number): FxDay => ({
      day: d,
      rates: Array.from({ length: n }, (_, i) => ({
        currency: codes[i % 26] as string,
        rate: '4',
      })),
    });
    expect(FX_FETCH_MAX_ITEMS).toBe(5000);
    const { puts } = await runJob(
      feed([many(band[3] as string, 5000), many(band[6] as string, 5001)]),
    );

    expectWellFormed(puts);
    expect(puts.map((p) => [p.batch[0]?.day, p.batch.length])).toEqual([[band[3], 5000]]);
    expect(failed()).toEqual([{ day: band[6], error: 'INVALID_BATCH', rates: 5001 }]);
    expect(await rowsOn([band[3] as string])).toHaveLength(26);
    expect(await rowsOn([band[6] as string])).toEqual([]);
  });

  it('never sends a day whose currency or rate is not a string', async () => {
    const numeric = {
      day: band[6] as string,
      rates: [
        { currency: 'QDA', rate: '1.5' },
        { currency: 'QDB', rate: 1.5 },
      ],
    } as unknown as FxDay;
    const { puts } = await runJob(feed([day(band[2] as string, { QDA: '1.5' }), numeric]));

    expectWellFormed(puts);
    expect(puts.map((p) => p.batch[0]?.day)).toEqual([band[2]]);
    expect(failed()).toEqual([{ day: band[6], error: 'INVALID_BATCH', rates: 2 }]);
    expect(await rowsOn([band[6] as string])).toEqual([]);
  });
});

describe('a stored day', () => {
  it('a mismatching feed rate leaves the stored row unchanged, fetched_at included', async () => {
    const d = band[6] as string;
    expect(await asClient.fx_rates_put('ecb', [{ day: d, currency: 'QDI', rate: '1.5' }])).toBe(1);
    const [before] = await rowsOn([d]);

    const { puts } = await runJob(feed([day(d, { QDI: '1.6', QDJ: '1.5' })]));

    expect(logs.of('fx.mismatch').map((l) => l.args[1])).toEqual([
      { day: d, currency: 'QDI', stored: '1.5', feed: '1.6' },
    ]);
    expect(puts.map((p) => p.batch)).toEqual([[{ day: d, currency: 'QDJ', rate: '1.5' }]]);
    const after = await rowsOn([d]);
    expect(after[0]).toBe(before);
    expect(after).toHaveLength(2);
    expect(await asClient.fx_rates_on('ecb', d)).toEqual(asRows(d, { QDI: '1.5', QDJ: '1.5' }));
    // And put straight, as the client role: still the stored rate.
    expect(await asClient.fx_rates_put('ecb', [{ day: d, currency: 'QDI', rate: '1.6' }])).toBe(0);
    expect((await rowsOn([d]))[0]).toBe(before);
  });
});

describe('the residual risk: a planted rate at the edge of the 50 % rule', () => {
  it('makes the function refuse the following feed day whole, until the planted day is repaired', async () => {
    const d1 = band[3] as string;
    const d2 = band[4] as string;
    const d3 = band[5] as string;
    const REAL = { QDK: '1', QDL: '2' };
    // The real rates of d1 are stored. Before the feed has d2, code running as the client role
    // plants a rate for it that passes the 50 % rule (40 % below the day before).
    expect(
      await asClient.fx_rates_put('ecb', [
        { day: d1, currency: 'QDK', rate: '1' },
        { day: d1, currency: 'QDL', rate: '2' },
      ]),
    ).toBe(2);
    expect(await asClient.fx_rates_put('ecb', [{ day: d2, currency: 'QDK', rate: '0.6' }])).toBe(1);

    // The feed then brings the real d2 and d3.
    const adapter = feed([day(d2, REAL), day(d3, REAL)]);
    await runJob(adapter);

    // d2: the planted rate stays (logged), the other currency is stored. d3: the real QDK rate is
    // 67 % above the planted one, so the function refuses the whole day, QDL included.
    expect(logs.of('fx.mismatch').map((l) => l.args[1])).toEqual([
      { day: d2, currency: 'QDK', stored: '0.6', feed: '1' },
    ]);
    expect(failed()).toEqual([{ day: d3, error: 'INVALID_BATCH' }]);
    expect(await rowsOn([d3])).toEqual([]);
    expect(await asClient.fx_rates_on('ecb', d3)).toEqual(asRows(d2, { QDK: '0.6', QDL: '2' }));

    // The repair of `pnpm fx:load --replace <d2>`, as the migrator: the day's rows are deleted
    // and the feed's inserted (here the next run inserts them). d3 is then accepted.
    await migrator(`delete from platform.fx_rates x where x.provider = 'ecb' and x.day = $1`, [d2]);
    await runJob(adapter);
    expect(failed()).toHaveLength(1);
    expect(await asClient.fx_rates_on('ecb', d2)).toEqual(asRows(d2, REAL));
    expect(await asClient.fx_rates_on('ecb', d3)).toEqual(asRows(d3, REAL));
  });
});

describe('the client role', () => {
  it('a refused put is a PlatformApiError INVALID_BATCH', async () => {
    const error = await asClient
      .fx_rates_put('ecb', [{ day: saturday, currency: 'QDA', rate: '1.5' }])
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PlatformApiError);
    expect(error).toMatchObject({ code: 'INVALID_BATCH' });
  });
});
