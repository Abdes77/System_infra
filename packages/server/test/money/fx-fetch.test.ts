// The hourly fetch of reference rates (docs/design/part-14.md D15, 4.1 "Fetch"), with the shared
// fakes: the guards that make an idle run free, KR1 with the fixture adapter, the choice of
// `latest()` or `recent()`, mismatches, refused days, failures and the tenant id left unused.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fxAdapter } from '../../src/adapters/fx.ts';
import { jobs } from '../../src/cron.ts';
import {
  FX_FETCH_CURSOR,
  type FxFetchMemory,
  fetchReferenceRates,
  fxFetchJob,
  fxFetchMemory,
} from '../../src/money/fx-fetch.ts';
import {
  type FakeClock,
  type FakePlatform,
  fakeAdapter,
  fakeBudget,
  fakeClock,
  fakePlatform,
  feedDay,
  type LogSpy,
  shiftDay,
  spyLogs,
} from './fakes.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// A Wednesday; the fixture's five weekdays before it are 2026-12-02 to 2026-12-08.
const START = '2026-12-09T10:05:00Z';
const TODAY = '2026-12-09';
const HOUR = '2026-12-09T10';
const TENANT = '0193d1f4-7d3a-7c55-9a1e-5e1a7e9a3b21';
const MINUTE = 60_000;
const enough = fakeBudget(20_000);

let clock: FakeClock;
let platform: FakePlatform;
let memory: FxFetchMemory;
let logs: LogSpy;

beforeEach(() => {
  clock = fakeClock(START);
  platform = fakePlatform();
  memory = fxFetchMemory();
  logs = spyLogs();
});
afterEach(() => {
  logs.restore();
  vi.stubEnv('FX_SOURCE', undefined);
});

const fixture = () => fxAdapter({ FX_SOURCE: 'fixture' }, { now: clock.now });
const twoDays = () => fakeAdapter([feedDay('2026-12-07'), feedDay('2026-12-08')]);

describe('money-rates-fetch: the guards', () => {
  it('fetches nothing when the adapter is null', async () => {
    const job = fxFetchJob({ now: clock.now, adapter: null, platform: platform.api, memory });
    await job.run(TENANT, enough);
    expect(platform.calls).toEqual([]);
    expect(
      await fetchReferenceRates({ now: clock.now, adapter: null, platform: platform.api, memory }),
    ).toBeNull();
    expect(platform.calls).toEqual([]);
  });

  it('fetches nothing within five minutes of the last start', async () => {
    const feed = twoDays();
    const job = fxFetchJob({
      now: clock.now,
      adapter: feed.adapter,
      platform: platform.api,
      memory,
    });
    await job.run(TENANT, enough);
    expect(feed.calls.recent).toBe(1);
    // A new hour, but less than five minutes after the start: nothing.
    clock.set('2026-12-09T10:59:00Z');
    memory.startedAt = clock.now().getTime() - 4 * MINUTE;
    memory.cursorHour = null;
    platform.cursors.clear();
    const callsBefore = platform.calls.length;
    await job.run(TENANT, enough);
    expect(platform.calls.length).toBe(callsBefore);
    expect(feed.calls.latest + feed.calls.recent).toBe(1);
  });

  it('a start at the end of an hour holds the next hour back for five minutes', async () => {
    const feed = twoDays();
    const job = fxFetchJob({
      now: clock.now,
      adapter: feed.adapter,
      platform: platform.api,
      memory,
    });
    clock.set('2026-12-09T10:58:00Z');
    await job.run(TENANT, enough);
    expect(feed.calls.recent).toBe(1);
    expect(platform.cursors.get(FX_FETCH_CURSOR)).toBe(HOUR);
    // 11:01 is a new hour, but only three minutes after the start: no call at all.
    clock.set('2026-12-09T11:01:00Z');
    const callsBefore = platform.calls.length;
    await job.run(TENANT, enough);
    expect(platform.calls.length).toBe(callsBefore);
    expect(feed.calls.latest + feed.calls.recent).toBe(1);
    // Five minutes after the start: the new hour is fetched.
    clock.set('2026-12-09T11:03:00Z');
    await job.run(TENANT, enough);
    expect(feed.calls.latest + feed.calls.recent).toBe(2);
    expect(platform.cursors.get(FX_FETCH_CURSOR)).toBe('2026-12-09T11');
  });

  it('fetches nothing within the hour stored in the cursor', async () => {
    platform.cursors.set(FX_FETCH_CURSOR, HOUR);
    const feed = twoDays();
    const job = fxFetchJob({
      now: clock.now,
      adapter: feed.adapter,
      platform: platform.api,
      memory,
    });
    await job.run(TENANT, enough);
    expect(feed.calls).toEqual({ latest: 0, recent: 0, history: 0 });
    expect(platform.count('fx_rates_put')).toBe(0);
    expect(platform.count('job_cursor_get')).toBe(1);
    expect(
      await fetchReferenceRates({
        now: clock.now,
        adapter: feed.adapter,
        platform: platform.api,
        memory: fxFetchMemory(),
      }),
    ).toBeNull();
    expect(feed.calls).toEqual({ latest: 0, recent: 0, history: 0 });
  });

  it('fetches nothing with less than 12 s of budget', async () => {
    const feed = twoDays();
    const job = fxFetchJob({
      now: clock.now,
      adapter: feed.adapter,
      platform: platform.api,
      memory,
    });
    await job.run(TENANT, fakeBudget(11_999));
    expect(platform.calls).toEqual([]);
    expect(feed.calls).toEqual({ latest: 0, recent: 0, history: 0 });
    await job.run(TENANT, fakeBudget(12_000));
    expect(feed.calls.recent).toBe(1);
  });

  it('100 runs within one hour read the cursor at most once', async () => {
    const feed = twoDays();
    const job = fxFetchJob({
      now: clock.now,
      adapter: feed.adapter,
      platform: platform.api,
      memory,
    });
    for (let i = 0; i < 100; i++) {
      await job.run(TENANT, enough);
      clock.advance(30_000);
    }
    expect(clock.now().toISOString().slice(0, 13)).toBe(HOUR);
    expect(platform.count('job_cursor_get')).toBeLessThanOrEqual(1);
    expect(feed.calls.latest + feed.calls.recent).toBe(1);

    // The same with the cursor already holding the hour (another process fetched it).
    const other = fakePlatform();
    other.cursors.set(FX_FETCH_CURSOR, HOUR);
    const idle = fxFetchJob({
      now: clock.now,
      adapter: feed.adapter,
      platform: other.api,
      memory: fxFetchMemory(),
    });
    clock.set(START);
    for (let i = 0; i < 100; i++) {
      await idle.run(TENANT, enough);
      clock.advance(30_000);
    }
    expect(other.count('job_cursor_get')).toBe(1);
    expect(other.calls.length).toBe(1);
  });

  it('an invalid FX_SOURCE is logged fx.fetch_failed once in the hour and run never rejects', async () => {
    vi.stubEnv('FX_SOURCE', 'nonsense');
    const job = fxFetchJob({ now: clock.now, platform: platform.api, memory });
    for (let i = 0; i < 50; i++) {
      await expect(job.run(TENANT, enough)).resolves.toBeUndefined();
      clock.advance(MINUTE);
    }
    expect(clock.now().toISOString().slice(0, 13)).toBe('2026-12-09T10');
    expect(logs.of('fx.fetch_failed')).toHaveLength(1);
    expect(logs.text()).toContain('FX_SOURCE');
    expect(platform.calls).toEqual([]);
    // The next hour logs it again, once.
    clock.set('2026-12-09T11:01:00Z');
    await job.run(TENANT, enough);
    await job.run(TENANT, enough);
    expect(logs.of('fx.fetch_failed')).toHaveLength(2);
  });

  it('the adapter is resolved at each run, not when the job is made', async () => {
    vi.stubEnv('FX_SOURCE', 'off');
    const job = fxFetchJob({ now: clock.now, platform: platform.api, memory });
    await job.run(TENANT, enough);
    expect(platform.calls).toEqual([]);
    vi.stubEnv('FX_SOURCE', 'fixture');
    await job.run(TENANT, enough);
    expect(platform.count('fx_rates_put')).toBe(5);
  });
});

describe('money-rates-fetch: storing', () => {
  it('KR1: one run on an empty store stores five days of 30 rates; a second inserts 0', async () => {
    const adapter = fixture();
    if (!adapter) throw new Error('the fixture adapter is null');
    let recent = 0;
    let latest = 0;
    const counted = {
      ...adapter,
      recent: () => {
        recent++;
        return adapter.recent();
      },
      latest: () => {
        latest++;
        return adapter.latest();
      },
    };
    const job = fxFetchJob({ now: clock.now, adapter: counted, platform: platform.api, memory });
    await job.run(TENANT, enough);
    expect(recent).toBe(1);
    expect(latest).toBe(0);
    const puts = platform.callsOf('fx_rates_put');
    expect(puts).toHaveLength(5);
    const putDays = puts.map((c) => [
      ...new Set((c.args[1] as { day: string }[]).map((i) => i.day)),
    ]);
    expect(putDays).toEqual([
      ['2026-12-02'],
      ['2026-12-03'],
      ['2026-12-04'],
      ['2026-12-07'],
      ['2026-12-08'],
    ]);
    for (const c of puts) expect(c.args[1]).toHaveLength(30);
    expect(platform.rows()).toHaveLength(150);
    expect(logs.of('fx.fetch').map((l) => l.args[1])).toEqual([{ days: 5, inserted: 150 }]);
    expect(platform.cursors.get(FX_FETCH_CURSOR)).toBe(HOUR);

    // A second run in the same hour does nothing and changes nothing.
    const before = platform.rows();
    clock.advance(10 * MINUTE);
    await job.run(TENANT, enough);
    expect(platform.count('fx_rates_put')).toBe(5);
    expect(platform.rows()).toEqual(before);

    // Forced (a clean memory, the cursor cleared): it reads latest() and inserts 0.
    platform.cursors.clear();
    const again = await fetchReferenceRates({
      now: clock.now,
      adapter: counted,
      platform: platform.api,
      memory: fxFetchMemory(),
    });
    expect(latest).toBe(1);
    expect(again).toEqual({ days: 1, inserted: 0 });
    expect(platform.rows()).toEqual(before);
  });

  it('calls latest() when the latest stored day is two days back', async () => {
    platform.seed(shiftDay(TODAY, -2), feedDay(shiftDay(TODAY, -2)).rates);
    const feed = twoDays();
    await fetchReferenceRates({
      now: clock.now,
      adapter: feed.adapter,
      platform: platform.api,
      memory,
    });
    expect(feed.calls).toEqual({ latest: 1, recent: 0, history: 0 });
    expect(
      platform.callsOf('fx_rates_put').map((c) => (c.args[1] as { day: string }[])[0]?.day),
    ).toEqual(['2026-12-08']);
  });

  it('calls recent() when the latest stored day is five days back', async () => {
    platform.seed(shiftDay(TODAY, -5), feedDay(shiftDay(TODAY, -5)).rates);
    const feed = twoDays();
    await fetchReferenceRates({
      now: clock.now,
      adapter: feed.adapter,
      platform: platform.api,
      memory,
    });
    expect(feed.calls).toEqual({ latest: 0, recent: 1, history: 0 });
  });

  it('a mismatching rate of a stored day is logged fx.mismatch and not put', async () => {
    const day = '2026-12-08';
    // Stored: QAA 1.5000 (equal to the feed's 1.5 after trailing zeros), QAB 1.4 (differs);
    // QAC..QBD are missing from the stored day and are kept.
    platform.seed(day, [
      { currency: 'QAA', rate: '1.5000' },
      { currency: 'QAB', rate: '1.4' },
    ]);
    const feed = fakeAdapter([feedDay(day, '1.50')]);
    const result = await fetchReferenceRates({
      now: clock.now,
      adapter: feed.adapter,
      platform: platform.api,
      memory,
    });
    expect(logs.of('fx.mismatch').map((l) => l.args[1])).toEqual([
      { day, currency: 'QAB', stored: '1.4', feed: '1.50' },
    ]);
    const [put] = platform.callsOf('fx_rates_put');
    const items = put?.args[1] as { currency: string }[];
    expect(items.map((i) => i.currency)).not.toContain('QAB');
    expect(items.map((i) => i.currency)).toContain('QAA');
    expect(items).toHaveLength(29);
    expect(result).toEqual({ days: 1, inserted: 28 });
    expect(platform.rates.get(day)?.get('QAB')).toBe('1.4');
  });

  it('a refused day is logged with its day and the later days are still stored', async () => {
    platform.refuseDays.add('2026-12-03');
    const feed = fakeAdapter(['2026-12-02', '2026-12-03', '2026-12-04'].map((d) => feedDay(d)));
    const result = await fetchReferenceRates({
      now: clock.now,
      adapter: feed.adapter,
      platform: platform.api,
      memory,
    });
    expect(platform.count('fx_rates_put')).toBe(3);
    expect(logs.of('fx.fetch_failed').map((l) => l.args[1])).toEqual([
      { day: '2026-12-03', error: 'INVALID_BATCH' },
    ]);
    expect([...platform.rates.keys()].sort()).toEqual(['2026-12-02', '2026-12-04']);
    expect(result).toEqual({ days: 2, inserted: 60 });
  });

  it('a failing download is logged, resolves, and the next hour tries again', async () => {
    const feed = twoDays();
    feed.fail = new Error('fx: https://example.test/eurofxref-hist-90d.xml answered 503');
    const job = fxFetchJob({
      now: clock.now,
      adapter: feed.adapter,
      platform: platform.api,
      memory,
    });
    await expect(job.run(TENANT, enough)).resolves.toBeUndefined();
    expect(logs.of('fx.fetch_failed')).toHaveLength(1);
    expect(logs.text()).toContain('answered 503');
    expect(platform.cursors.get(FX_FETCH_CURSOR)).toBe(HOUR);
    // The rest of the hour: nothing.
    clock.advance(20 * MINUTE);
    await job.run(TENANT, enough);
    expect(feed.calls.recent).toBe(1);
    // One hour on, five minutes past: it tries again and stores.
    feed.fail = null;
    clock.set('2026-12-09T11:05:00Z');
    await job.run(TENANT, enough);
    expect(feed.calls.recent).toBe(2);
    expect(platform.count('fx_rates_put')).toBe(2);
    expect(platform.cursors.get(FX_FETCH_CURSOR)).toBe('2026-12-09T11');
  });

  it('a failing platform call is logged and resolves', async () => {
    platform.failOn.set('fx_rates_on', new Error('connection refused'));
    const feed = twoDays();
    await expect(
      fetchReferenceRates({
        now: clock.now,
        adapter: feed.adapter,
        platform: platform.api,
        memory,
      }),
    ).resolves.toBeNull();
    expect(logs.of('fx.fetch_failed')).toHaveLength(1);
  });

  it('days older than 120 days are never put', async () => {
    const old = [shiftDay(TODAY, -121), shiftDay(TODAY, -150)];
    const feed = fakeAdapter([...old, shiftDay(TODAY, -120), '2026-12-08'].map((d) => feedDay(d)));
    const result = await fetchReferenceRates({
      now: clock.now,
      adapter: feed.adapter,
      platform: platform.api,
      memory,
    });
    const putDays = platform
      .callsOf('fx_rates_put')
      .map((c) => (c.args[1] as { day: string }[])[0]?.day);
    expect(putDays).toEqual([shiftDay(TODAY, -120), '2026-12-08']);
    for (const day of old) expect(platform.rates.has(day)).toBe(false);
    expect(result?.days).toBe(2);
  });
});

describe('money-rates-fetch: the cron list and the tenant', () => {
  it('jobs of cron.ts contains money-rates-fetch, after the other entries', () => {
    expect(jobs.map((j) => j.name)).toContain('money-rates-fetch');
    expect(jobs.at(-1)?.name).toBe('money-rates-fetch');
  });

  it('the tenant id reaches no platform call and no log line', async () => {
    const feed = twoDays();
    platform.refuseDays.add('2026-12-07');
    const job = fxFetchJob({
      now: clock.now,
      adapter: feed.adapter,
      platform: platform.api,
      memory,
    });
    await job.run(TENANT, enough);
    expect(platform.count('fx_rates_put')).toBe(2);
    expect(logs.of('fx.fetch_failed')).toHaveLength(1);
    expect(logs.of('fx.fetch')).toHaveLength(1);
    expect(JSON.stringify(platform.calls)).not.toContain(TENANT);
    expect(logs.text()).not.toContain(TENANT);
    expect(JSON.stringify([...platform.cursors])).not.toContain(TENANT);
  });
});
