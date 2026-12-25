// The standby's status and the watcher without a database (tools/standby/status.mjs, watch.mjs,
// docs/design/part-31.md 2.6): the classification and its order of precedence, the lag floor, the
// heartbeat decision, and the watcher's timing on an injected clock (a beat every 10 s or every
// shorter interval, a check every interval, a sync at the start and every hour).
import { describe, expect, it } from 'vitest';
import { classifyStatus, formatStatus, heartbeatDue, parseStandbyArgs } from '../status.mjs';
import { nextDue, standbyWatch } from '../watch.mjs';

const NOW = new Date('2026-12-18T12:00:00.000Z');
const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1000);

type Facts = Parameters<typeof classifyStatus>[0];

/** The facts of a pair that streams, with `change` applied to a copy. */
function facts(change: (f: Facts) => void = () => {}): Facts {
  const f: Facts = {
    name: 'main',
    primary: {
      slot: { active: true, walStatus: 'reserved', retainedBytes: '4096' },
      migrations: ['platform/0001_a.sql', 'tenant/0002_b.sql'],
      tables: ['platform.tenants', 'standby.heartbeat', 'tenant.records'],
      published: ['platform.tenants', 'standby.heartbeat', 'tenant.records'],
    },
    standby: {
      subscription: { enabled: true, total: 3, ready: 3 },
      beatAt: ago(4),
      now: NOW,
      migrations: ['platform/0001_a.sql', 'tenant/0002_b.sql'],
    },
  };
  change(f);
  return f;
}

describe('classifyStatus', () => {
  it('reads a streaming pair with its slot, its lag and nothing behind', () => {
    expect(classifyStatus(facts())).toEqual({
      name: 'main',
      state: 'streaming',
      lagSeconds: 0,
      dataUpTo: ago(4).toISOString(),
      slot: { active: true, walStatus: 'reserved', retainedBytes: 4096 },
      behind: [],
      unpublished: [],
    });
  });

  it('takes the first state that applies: unreachable, broken, disabled, copying, streaming', () => {
    const everything = (f: Facts) => {
      f.standby.subscription = { enabled: false, total: 3, ready: 1 };
      f.primary.slot = null;
    };
    expect(
      classifyStatus(
        facts((f) => {
          everything(f);
          f.primary = { error: 'connect ECONNREFUSED' };
        }),
      ).state,
    ).toBe('unreachable');
    expect(
      classifyStatus(
        facts((f) => {
          everything(f);
          f.standby = { error: 'timeout' };
        }),
      ).state,
    ).toBe('unreachable');
    expect(classifyStatus(facts(everything)).state).toBe('broken');
    expect(
      classifyStatus(
        facts((f) => {
          f.standby.subscription = null;
        }),
      ).state,
    ).toBe('broken');
    expect(
      classifyStatus(
        facts((f) => {
          f.primary.slot = { active: false, walStatus: 'lost', retainedBytes: null };
        }),
      ).state,
    ).toBe('broken');
    expect(
      classifyStatus(
        facts((f) => {
          f.standby.subscription = { enabled: false, total: 3, ready: 1 };
        }),
      ).state,
    ).toBe('disabled');
    expect(
      classifyStatus(
        facts((f) => {
          f.standby.subscription = { enabled: true, total: 3, ready: 2 };
        }),
      ).state,
    ).toBe('copying');
  });

  it('names the side that could not be read, and reads nothing else of the pair', () => {
    const s = classifyStatus(
      facts((f) => {
        f.standby = { error: 'connect ECONNREFUSED 127.0.0.1:2' };
      }),
    );
    expect(s).toMatchObject({ state: 'unreachable', lagSeconds: null, dataUpTo: null, behind: [] });
    expect(s.error).toBe('the standby could not be read: connect ECONNREFUSED 127.0.0.1:2');
    expect(formatStatus(s)).toBe(
      'main: unreachable, the standby could not be read: connect ECONNREFUSED 127.0.0.1:2',
    );
  });

  it('discounts one beat interval from the lag and floors it at 0', () => {
    expect(classifyStatus(facts()).lagSeconds).toBe(0);
    const late = facts((f) => {
      f.standby.beatAt = ago(25);
    });
    expect(classifyStatus(late).lagSeconds).toBe(15);
    expect(classifyStatus(late, { beatIntervalSeconds: 2 }).lagSeconds).toBe(23);
    expect(
      classifyStatus(
        facts((f) => {
          f.standby.beatAt = ago(10);
        }),
      ).lagSeconds,
    ).toBe(0);
    // A beat stamped ahead of the standby's clock (two machines) is no negative lag.
    expect(
      classifyStatus(
        facts((f) => {
          f.standby.beatAt = new Date(NOW.getTime() + 5000);
        }),
      ).lagSeconds,
    ).toBe(0);
    expect(
      classifyStatus(
        facts((f) => {
          f.standby.beatAt = null;
        }),
      ).lagSeconds,
    ).toBeNull();
  });

  it('lists the migrations the standby lacks and the tables missing from the publication', () => {
    const s = classifyStatus(
      facts((f) => {
        f.primary.migrations.push('tenant/0003_c.sql', 'platform/0004_d.sql');
        f.primary.tables.push('tenant.new_one', 'synth.a');
      }),
    );
    expect(s.behind).toEqual(['platform/0004_d.sql', 'tenant/0003_c.sql']);
    expect(s.unpublished).toEqual(['synth.a', 'tenant.new_one']);
    expect(s.state).toBe('streaming');
    expect(formatStatus(s)).toBe(
      `main: streaming, lag 0 s, data up to ${ago(4).toISOString()}, slot active (reserved, 4096 bytes retained), ` +
        'behind: platform/0004_d.sql, tenant/0003_c.sql, unpublished: synth.a, tenant.new_one',
    );
  });
});

describe('heartbeatDue', () => {
  const s = (state: string, lagSeconds: number | null, name = 'main') =>
    ({ name, state, lagSeconds }) as Parameters<typeof heartbeatDue>[0][number];

  it('is due only while every pair streams within the limit', () => {
    expect(heartbeatDue([s('streaming', 0), s('streaming', 60, 'b')], 60)).toBe(true);
    expect(heartbeatDue([s('streaming', 0), s('streaming', 60.1, 'b')], 60)).toBe(false);
    expect(heartbeatDue([s('streaming', 0), s('copying', 0, 'b')], 60)).toBe(false);
    for (const state of ['disabled', 'broken', 'unreachable']) {
      expect(heartbeatDue([s(state, 0)], 60)).toBe(false);
    }
    expect(heartbeatDue([s('streaming', null)], 60)).toBe(false);
    expect(heartbeatDue([], 60)).toBe(false);
  });
});

describe('parseStandbyArgs', () => {
  it('reads --names, values and flags, and refuses the rest with the usage', () => {
    const lines: string[] = [];
    const log = (l: string) => lines.push(l);
    expect(
      parseStandbyArgs(['--names', 'main,b', '--interval=5', '--once'], {
        flags: ['--once'],
        values: ['--interval'],
        usage: 'u',
        log,
      }),
    ).toEqual({ names: ['main', 'b'], flags: new Set(['--once']), values: { '--interval': '5' } });
    expect(parseStandbyArgs(['--json'], { usage: 'u', log })).toBeUndefined();
    expect(parseStandbyArgs(['--names'], { usage: 'u', log })).toBeUndefined();
    expect(lines).toEqual([
      'unknown option "--json"',
      'usage: u',
      '--names needs a value',
      'usage: u',
    ]);
  });
});

// ---------- the watcher's timing ----------

type Status = ReturnType<typeof classifyStatus>;

const streaming = (name: string, lagSeconds = 0): Status => ({
  name,
  state: 'streaming',
  lagSeconds,
  dataUpTo: NOW.toISOString(),
  slot: { active: true, walStatus: 'reserved', retainedBytes: 0 },
  behind: [],
  unpublished: [],
});

function config(heartbeatUrl = 'https://beats.example.test/ping/x') {
  const pair = (name: string) => ({
    name,
    primaryUrl: `postgres://m@127.0.0.1:1/${name}`,
    standbyUrl: `postgres://m@127.0.0.1:2/${name}`,
    replicatorUrl: `postgres://r@127.0.0.1:2/${name}`,
    sourceUrl: `postgres://r@127.0.0.1:1/${name}`,
  });
  return {
    pairs: [pair('platform'), pair('main')],
    lagLimitSeconds: 60,
    sequenceMargin: 1000,
    heartbeatUrl,
    hostingRegion: undefined,
    clean: (t: string) => t,
  };
}

/** A clock that only moves when the watcher sleeps; it stops the watcher at `endMs`. */
function fakeClock(endMs: number, stop: AbortController) {
  let now = 0;
  return {
    now: () => now,
    sleep: async (ms: number) => {
      now += ms;
      if (now >= endMs) stop.abort();
    },
  };
}

function recorder(statusOf: (name: string, at: number) => Status = (n) => streaming(n)) {
  const beats: number[] = [];
  const checks: number[] = [];
  const syncs: number[] = [];
  const fetches: number[] = [];
  const lines: Record<string, unknown>[] = [];
  let clock: { now(): number } = { now: () => 0 };
  return {
    beats,
    checks,
    syncs,
    fetches,
    lines,
    use(c: { now(): number }) {
      clock = c;
    },
    options: {
      beatFn: async (pairs: { name: string }[]) => {
        beats.push(clock.now());
        return new Map(pairs.map((p) => [p.name, new Date(0)]));
      },
      statusFn: async (pair: { name: string }) => {
        if (!checks.includes(clock.now())) checks.push(clock.now());
        return statusOf(pair.name, clock.now());
      },
      syncFn: async () => {
        syncs.push(clock.now());
        return { partsCreated: [], partsDropped: [], tablesAdded: [], sequencesSet: [] };
      },
      fetch: (async () => {
        fetches.push(clock.now());
        return new Response('ok');
      }) as typeof fetch,
      log: (l: string) => lines.push(JSON.parse(l)),
    },
  };
}

const multiples = (step: number, from: number, below: number) =>
  Array.from({ length: Math.ceil((below - from) / step) }, (_, i) => from + i * step);

describe('standbyWatch timing (injected clock)', () => {
  it('beats every 10 s, checks every 60 s and syncs at the start and once an hour', async () => {
    const stop = new AbortController();
    const end = 2 * 3600_000;
    const clock = fakeClock(end, stop);
    const r = recorder();
    r.use(clock);
    expect(await standbyWatch(config(), { ...r.options, clock, signal: stop.signal })).toBe(0);
    expect(r.beats).toEqual(multiples(10_000, 0, end));
    expect(r.checks).toEqual(multiples(60_000, 60_000, end));
    expect(r.syncs).toEqual([0, 0, 3600_000, 3600_000]); // two pairs, each hour
    expect(r.fetches).toEqual(r.checks);
    const statusLines = r.lines.filter((l) => l.event === 'standby.status');
    expect(statusLines).toHaveLength(r.checks.length);
    expect(statusLines[0]).toMatchObject({ healthy: true, heartbeat: 'sent', lagLimitSeconds: 60 });
    expect(r.lines.filter((l) => l.event === 'standby.sync')).toHaveLength(4);
  });

  it('beats every interval when it is shorter than 10 s', async () => {
    const stop = new AbortController();
    const clock = fakeClock(60_000, stop);
    const r = recorder();
    r.use(clock);
    await standbyWatch(config(), { ...r.options, clock, signal: stop.signal, intervalSeconds: 4 });
    expect(r.beats).toEqual(multiples(4000, 0, 60_000));
    expect(r.checks).toEqual(multiples(4000, 4000, 60_000));
    expect(r.syncs).toEqual([0, 0]);
  });

  it('withholds the heartbeat while one pair lags or does not stream, and logs why', async () => {
    const stop = new AbortController();
    const clock = fakeClock(300_000, stop);
    const r = recorder((name, at) => {
      if (name !== 'main' || at < 120_000) return streaming(name);
      if (at < 240_000) return streaming(name, 61);
      return { ...streaming(name), state: 'disabled', lagSeconds: 3 };
    });
    r.use(clock);
    await standbyWatch(config(), { ...r.options, clock, signal: stop.signal });
    expect(r.fetches).toEqual([60_000]);
    expect(r.lines.filter((l) => l.event === 'standby.lag_high')).toEqual([
      {
        event: 'standby.lag_high',
        pair: 'main',
        lagSeconds: 61,
        limitSeconds: 60,
        dataUpTo: NOW.toISOString(),
      },
      {
        event: 'standby.lag_high',
        pair: 'main',
        lagSeconds: 61,
        limitSeconds: 60,
        dataUpTo: NOW.toISOString(),
      },
    ]);
    expect(r.lines.filter((l) => l.event === 'standby.broken')).toEqual([
      { event: 'standby.broken', pair: 'main', state: 'disabled' },
    ]);
    expect(r.lines.filter((l) => l.event === 'standby.status').map((l) => l.heartbeat)).toEqual([
      'sent',
      'withheld',
      'withheld',
      'withheld',
    ]);
  });

  it('--once: one beat, one check, exit 0 only when healthy and the heartbeat answered', async () => {
    for (const [label, statusOf, fetchStatus, code, fetched] of [
      ['healthy', (n: string) => streaming(n), 200, 0, 1],
      ['lagging', (n: string) => streaming(n, n === 'main' ? 90 : 0), 200, 1, 0],
      ['heartbeat refused', (n: string) => streaming(n), 500, 1, 1],
    ] as const) {
      const clock = fakeClock(Number.POSITIVE_INFINITY, new AbortController());
      const r = recorder(statusOf);
      r.use(clock);
      const fetchOf = (async () => {
        r.fetches.push(clock.now());
        return new Response('x', { status: fetchStatus });
      }) as typeof fetch;
      expect(
        await standbyWatch(config(), { ...r.options, fetch: fetchOf, clock, once: true }),
        label,
      ).toBe(code);
      expect(r.beats, label).toEqual([0]);
      expect(r.syncs, label).toEqual([]);
      expect(r.fetches, label).toHaveLength(fetched);
      expect(
        r.lines.filter((l) => l.event === 'standby.status'),
        label,
      ).toHaveLength(1);
    }
  });

  it('cancels the body of every heartbeat answer, so the long-running loop holds no socket', async () => {
    for (const status of [200, 503]) {
      const clock = fakeClock(Number.POSITIVE_INFINITY, new AbortController());
      const r = recorder();
      r.use(clock);
      let cancelled = 0;
      const fetchOf = (async () =>
        new Response(
          new ReadableStream({
            pull: () => new Promise<void>(() => {}),
            cancel: () => {
              cancelled += 1;
            },
          }),
          { status },
        )) as typeof fetch;
      expect(
        await standbyWatch(config(), { ...r.options, fetch: fetchOf, clock, once: true }),
      ).toBe(status === 200 ? 0 : 1);
      expect(cancelled, String(status)).toBe(1);
    }
  });

  it('--once without a heartbeat URL is healthy without a request', async () => {
    const clock = fakeClock(Number.POSITIVE_INFINITY, new AbortController());
    const r = recorder();
    r.use(clock);
    expect(await standbyWatch(config(''), { ...r.options, clock, once: true })).toBe(0);
    expect(r.fetches).toEqual([]);
    expect(r.lines.at(-1)).toMatchObject({
      event: 'standby.status',
      healthy: true,
      heartbeat: 'unset',
    });
  });

  it('--once waits until the beat has reached the standby, at most the lag limit', async () => {
    const clock = fakeClock(Number.POSITIVE_INFINITY, new AbortController());
    const beatAt = new Date('2026-12-18T12:00:00.000Z');
    const r = recorder((n, at) => ({
      ...streaming(n),
      dataUpTo: new Date(beatAt.getTime() + (at >= 1000 ? 0 : -5000)).toISOString(),
    }));
    r.use(clock);
    const beatFn = async (pairs: { name: string }[]) => new Map(pairs.map((p) => [p.name, beatAt]));
    expect(await standbyWatch(config(), { ...r.options, beatFn, clock, once: true })).toBe(0);
    expect(r.checks).toEqual([0, 250, 500, 750, 1000]);

    const clock2 = fakeClock(Number.POSITIVE_INFINITY, new AbortController());
    const never = recorder((n) => ({ ...streaming(n), dataUpTo: new Date(0).toISOString() }));
    never.use(clock2);
    const limited = { ...config(), lagLimitSeconds: 2 };
    await standbyWatch(limited, { ...never.options, beatFn, clock: clock2, once: true });
    expect(never.checks.at(-1)).toBe(2000);
  });

  it('stops on its signal with the real clock and refuses a pair without a source URL', async () => {
    const stop = new AbortController();
    const r = recorder();
    r.use({ now: () => Date.now() });
    const running = standbyWatch(config(), {
      ...r.options,
      intervalSeconds: 30,
      signal: stop.signal,
    });
    setTimeout(() => stop.abort(), 50);
    const started = Date.now();
    expect(await running).toBe(0);
    expect(Date.now() - started).toBeLessThan(5000);
    expect(r.beats).toHaveLength(1);

    const lines: string[] = [];
    const c = config();
    c.pairs[1] = { ...c.pairs[1], sourceUrl: undefined } as unknown as (typeof c.pairs)[number];
    expect(
      await standbyWatch(c, { ...r.options, log: (l: string) => lines.push(l), once: true }),
    ).toBe(1);
    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({ event: 'standby.config_failed' });
    expect(lines[0]).toMatch(/STANDBY_SOURCE_URLS has no entry for \\"main\\"/);
  });

  it('schedules the next time after the times already past', () => {
    expect(nextDue(0, 10, 5)).toBe(10);
    expect(nextDue(0, 10, 10)).toBe(20);
    expect(nextDue(0, 10, 35)).toBe(40);
  });
});
