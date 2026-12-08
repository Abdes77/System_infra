// The fetch job (T14RS05 hardening), with the shared fakes: two overlapping runs of one process
// fetch once, a claim left by a hung run expires, and no failure of a platform call throws into
// the cron route.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  FX_FETCH_CURSOR,
  FX_FETCH_PAUSE_MS,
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
  spyLogs,
} from './fakes.ts';

const START = '2026-12-09T10:05:00Z';
const HOUR = '2026-12-09T10';
const TENANT = '0193d1f4-7d3a-7c55-9a1e-5e1a7e9a3b21';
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
afterEach(() => logs.restore());

const twoDays = () => fakeAdapter([feedDay('2026-12-07'), feedDay('2026-12-08')]);

describe('money-rates-fetch: overlapping runs of one process', () => {
  it('a fresh memory holds no claim', () => {
    expect(fxFetchMemory().claimedAt).toBeNull();
  });

  it('two overlapping runs read the cursor once and fetch once', async () => {
    const feed = twoDays();
    const job = fxFetchJob({
      now: clock.now,
      adapter: feed.adapter,
      platform: platform.api,
      memory,
    });
    await Promise.all([job.run(TENANT, enough), job.run(TENANT, enough), job.run(TENANT, enough)]);
    expect(platform.count('job_cursor_get')).toBe(1);
    expect(platform.count('job_cursor_set')).toBe(1);
    expect(feed.calls.recent + feed.calls.latest).toBe(1);
    expect(platform.count('fx_rates_put')).toBe(2);
    expect(memory.claimedAt).toBeNull();
  });

  it('a run overlapping fetchReferenceRates does not fetch a second time', async () => {
    const feed = twoDays();
    const opts = { now: clock.now, adapter: feed.adapter, platform: platform.api, memory };
    const [result] = await Promise.all([
      fetchReferenceRates(opts),
      fxFetchJob(opts).run(TENANT, enough),
      fetchReferenceRates(opts),
    ]);
    expect(result).toEqual({ days: 2, inserted: 60 });
    expect(feed.calls.recent + feed.calls.latest).toBe(1);
    expect(platform.count('job_cursor_get')).toBe(1);
  });

  it('a claim older than five minutes is ignored (a hung run does not block the fetch)', async () => {
    const feed = twoDays();
    memory.claimedAt = clock.now().getTime() - FX_FETCH_PAUSE_MS;
    await fxFetchJob({ now: clock.now, adapter: feed.adapter, platform: platform.api, memory }).run(
      TENANT,
      enough,
    );
    expect(platform.cursors.get(FX_FETCH_CURSOR)).toBe(HOUR);
    expect(platform.count('fx_rates_put')).toBe(2);
  });

  it('a younger claim holds the run back without a database call', async () => {
    memory.claimedAt = clock.now().getTime() - FX_FETCH_PAUSE_MS + 1;
    await fxFetchJob({
      now: clock.now,
      adapter: twoDays().adapter,
      platform: platform.api,
      memory,
    }).run(TENANT, enough);
    expect(platform.calls).toEqual([]);
  });

  it('the claim is released after a run that failed', async () => {
    platform.failOn.set('job_cursor_get', new Error('connection lost'));
    const job = fxFetchJob({
      now: clock.now,
      adapter: twoDays().adapter,
      platform: platform.api,
      memory,
    });
    await job.run(TENANT, enough);
    expect(memory.claimedAt).toBeNull();
  });
});

describe('money-rates-fetch: no failure throws into the cron route', () => {
  it.each(['job_cursor_get', 'job_cursor_set', 'fx_rates_on', 'fx_rates_put'])(
    'a failing %s is logged, the run resolves, and the claim is released',
    async (method) => {
      platform.failOn.set(method, new Error(`${method} failed at postgres://u:secret@db/x`));
      const job = fxFetchJob({
        now: clock.now,
        adapter: twoDays().adapter,
        platform: platform.api,
        memory,
      });
      await expect(job.run(TENANT, enough)).resolves.toBeUndefined();
      expect(logs.of('fx.fetch_failed')).toHaveLength(1);
      expect(logs.text()).not.toContain('secret');
      expect(memory.claimedAt).toBeNull();
    },
  );

  it('a cursor that could not be set leaves the next run, five minutes on, to try again', async () => {
    platform.failOn.set('job_cursor_set', new Error('read only'));
    const feed = twoDays();
    const job = fxFetchJob({
      now: clock.now,
      adapter: feed.adapter,
      platform: platform.api,
      memory,
    });
    await job.run(TENANT, enough);
    expect(feed.calls.recent + feed.calls.latest).toBe(0);
    platform.failOn.delete('job_cursor_set');
    clock.advance(FX_FETCH_PAUSE_MS);
    await job.run(TENANT, enough);
    expect(platform.cursors.get(FX_FETCH_CURSOR)).toBe(HOUR);
    expect(platform.count('fx_rates_put')).toBe(2);
  });
});
