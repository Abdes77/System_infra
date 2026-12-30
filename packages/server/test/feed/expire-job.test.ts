// T06AS03: the expiry job of the change feed (docs/design/part-06.md 2.4, 4.1 `expire-job.ts`).
// The cron route calls every job once per tenant per minute, so a run with nothing to do makes no
// call at all; the cursor `feed.expire` lets one expiry in 10 minutes through across processes;
// one failing database is logged on one line and the others still run; the tenant id reaches no
// call and no line. Every case takes a fresh memory, a clock, a cursor store and the database ids
// of its own (no process memory is touched); the last case runs the real `feed.expire()` with the
// job's defaults, on a database of its own (packages/db/test/feed-copy.ts).
// The case about sleep (TS6CS09b) gives the rule of @erp/jobs a list of databases, a switch and a
// note of its own (`platform`); every other case asks the run's real platform.
import type { DatabaseEntry } from '@erp/db';
import { closeConnections, tenantDatabases } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SCRATCH_TIMEOUT_MS } from '../../../db/test/dated/scratch.ts';
import { type FeedCopy, feedCopies } from '../../../db/test/feed-copy.ts';
import type { Budget } from '../../src/cron.ts';
import { jobs } from '../../src/cron.ts';
import {
  FEED_EXPIRE_CURSOR,
  FEED_EXPIRE_EVERY_MS,
  FEED_EXPIRE_JOB,
  type FeedExpireOptions,
  feedExpireJob,
  feedExpireMemory,
} from '../../src/feed/expire-job.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const platform = vi.hoisted(() => ({
  /** When set, what the platform answers; a reader that throws is a platform that fails. */
  list: null as (() => DatabaseEntry[]) | null,
  cursor: null as ((name: string) => string | null) | null,
}));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    async listDatabases(...args: Parameters<typeof real.listDatabases>) {
      return platform.list ? platform.list() : real.listDatabases(...args);
    },
    platformApi(...args: Parameters<typeof real.platformApi>) {
      const api = real.platformApi(...args);
      const { cursor } = platform;
      return cursor ? { ...api, job_cursor_get: async (name: string) => cursor(name) } : api;
    },
  };
});

afterEach(() => {
  Object.assign(platform, { list: null, cursor: null });
});

const TENANT = '0a1b2c3d-0000-4000-8000-00000000abcd';
const MINUTE = 60_000;
const T0 = Date.parse('2026-12-17T10:00:00.000Z');

const copies = feedCopies('erp_feedjob_');

afterEach(() => {
  vi.unstubAllEnvs();
});

const budget = (ms = 50_000): Budget => ({ remainingMs: () => ms, expired: () => ms <= 0 });

/** A cursor store shared by the "processes" of a case, with every call it took. */
function cursorStore(initial: string | null = null) {
  const calls: unknown[][] = [];
  let cursor = initial;
  return {
    calls,
    get cursor() {
      return cursor;
    },
    platform: {
      async job_cursor_get(name: string) {
        calls.push(['get', name]);
        return cursor;
      },
      async job_cursor_set(name: string, value: string) {
        calls.push(['set', name, value]);
        cursor = value;
      },
    },
  };
}

/** One "process": its own memory and clock, on a shared cursor store and expiry. */
function worker(
  store: ReturnType<typeof cursorStore>,
  expired: string[],
  extra: Partial<FeedExpireOptions> = {},
) {
  let now = T0;
  const lines: string[] = [];
  const job = feedExpireJob({
    now: () => new Date(now),
    platform: store.platform,
    memory: feedExpireMemory(),
    expireFeed: async (id) => {
      expired.push(id);
    },
    databaseIds: () => ['main', 'b'],
    log: (line) => lines.push(line),
    ...extra,
  });
  return {
    lines,
    at(ms: number) {
      now = ms;
      return job.run(TENANT, budget());
    },
  };
}

describe('feedExpireJob', () => {
  it('is in the jobs of the every-minute sweep', () => {
    expect(jobs.map((j) => j.name)).toContain(FEED_EXPIRE_JOB);
    expect(FEED_EXPIRE_JOB).toBe('feed-expire');
  });

  it('expires every database once, then calls nothing for 10 minutes', async () => {
    const store = cursorStore();
    const expired: string[] = [];
    const p = worker(store, expired);
    await p.at(T0);
    expect(expired).toEqual(['main', 'b']);
    expect(store.calls).toEqual([
      ['get', FEED_EXPIRE_CURSOR],
      ['set', FEED_EXPIRE_CURSOR, new Date(T0).toISOString()],
    ]);
    for (const m of [1, 5, 9]) await p.at(T0 + m * MINUTE);
    await p.at(T0 + FEED_EXPIRE_EVERY_MS - 1);
    expect(store.calls).toHaveLength(2);
    expect(expired).toEqual(['main', 'b']);
    await p.at(T0 + FEED_EXPIRE_EVERY_MS + 1);
    expect(expired).toEqual(['main', 'b', 'main', 'b']);
    expect(store.cursor).toBe(new Date(T0 + FEED_EXPIRE_EVERY_MS + 1).toISOString());
    expect(p.lines).toEqual([]);
  });

  it('is gated by the cursor across processes: a fresh memory reads it once, then nothing', async () => {
    const store = cursorStore();
    const expired: string[] = [];
    await worker(store, expired).at(T0);
    expect(expired).toEqual(['main', 'b']);
    const other = worker(store, expired);
    await other.at(T0 + MINUTE);
    expect(store.calls.slice(2)).toEqual([['get', FEED_EXPIRE_CURSOR]]);
    await other.at(T0 + 2 * MINUTE);
    await other.at(T0 + 9 * MINUTE);
    expect(store.calls).toHaveLength(3);
    expect(expired).toEqual(['main', 'b']);
    await other.at(T0 + 11 * MINUTE);
    expect(expired).toEqual(['main', 'b', 'main', 'b']);
  });

  it('runs on a cursor older than 10 minutes, unreadable, or far in the future', async () => {
    for (const cursor of [
      new Date(T0 - FEED_EXPIRE_EVERY_MS).toISOString(),
      'not a time',
      new Date(T0 + 24 * 60 * MINUTE).toISOString(),
    ]) {
      const store = cursorStore(cursor);
      const expired: string[] = [];
      await worker(store, expired).at(T0);
      expect(expired).toEqual(['main', 'b']);
      expect(store.cursor).toBe(new Date(T0).toISOString());
    }
  });

  it('logs one failing database on one line without its SQL and still expires the others', async () => {
    const store = cursorStore();
    const expired: string[] = [];
    const failure = Object.assign(
      new Error('canceling statement due to lock timeout\nselect feed.expire() -- the statement'),
      { code: '55P03', query: 'select feed.expire()' },
    );
    const p = worker(store, expired, {
      databaseIds: () => ['main', 'b', 'c'],
      expireFeed: async (id) => {
        if (id === 'b') throw failure;
        expired.push(id);
      },
    });
    await p.at(T0);
    expect(expired).toEqual(['main', 'c']);
    expect(p.lines).toEqual([
      'feed.expire_failed database b: 55P03 canceling statement due to lock timeout',
    ]);
    expect(p.lines.join('\n')).not.toContain('select');
  });

  it('sets the cursor before the work, and a failing cursor stops the run with one line', async () => {
    const order: string[] = [];
    const store = cursorStore();
    const p = worker(store, [], {
      platform: {
        job_cursor_get: store.platform.job_cursor_get,
        async job_cursor_set(name, value) {
          order.push('set');
          await store.platform.job_cursor_set(name, value);
        },
      },
      expireFeed: async (id) => {
        order.push(`expire ${id}`);
      },
    });
    await p.at(T0);
    expect(order).toEqual(['set', 'expire main', 'expire b']);

    const expired: string[] = [];
    const broken = worker(cursorStore(), expired, {
      platform: {
        job_cursor_get: async () => {
          throw Object.assign(new Error('the platform database is not reached'), { code: 'X1' });
        },
        job_cursor_set: async () => {},
      },
    });
    await broken.at(T0);
    expect(expired).toEqual([]);
    expect(broken.lines).toEqual([
      'feed.expire_failed cursor: X1 the platform database is not reached',
    ]);
  });

  it('returns at once while another run of its process is under way, and with little budget', async () => {
    const store = cursorStore();
    const expired: string[] = [];
    let release: () => void = () => {};
    const held = new Promise<void>((r) => {
      release = r;
    });
    const memory = feedExpireMemory();
    const job = feedExpireJob({
      now: () => new Date(T0),
      platform: store.platform,
      memory,
      expireFeed: async (id) => {
        await held;
        expired.push(id);
      },
      databaseIds: () => ['main'],
      log: () => {},
    });
    const first = job.run(TENANT, budget());
    const second = feedExpireJob({
      now: () => new Date(T0),
      platform: store.platform,
      memory,
      expireFeed: async (id) => {
        expired.push(`second ${id}`);
      },
      databaseIds: () => ['main'],
    });
    // Memory says nothing yet (the first run has not set it), but the claim stops the second.
    memory.quietUntil = null;
    await second.run(TENANT, budget());
    release();
    await first;
    expect(expired).toEqual(['main']);

    const poor = cursorStore();
    await feedExpireJob({
      now: () => new Date(T0),
      platform: poor.platform,
      memory: feedExpireMemory(),
      expireFeed: async (id) => {
        expired.push(`poor ${id}`);
      },
      databaseIds: () => ['main'],
    }).run(TENANT, budget(1_000));
    expect(poor.calls).toEqual([]);
    expect(expired).toEqual(['main']);
  });

  it('never passes the tenant id to a call or a line', async () => {
    const store = cursorStore();
    const seen: string[] = [];
    const p = worker(store, seen, {
      expireFeed: async (id) => {
        seen.push(id);
        throw new Error(`failed on ${id}`);
      },
    });
    await p.at(T0);
    expect(JSON.stringify([store.calls, seen, p.lines])).not.toContain(TENANT);
  });

  it("expires the environment's databases when the registry cannot be read, with one line", async () => {
    const store = cursorStore();
    const expired: string[] = [];
    const w = worker(store, expired, {
      databaseIds: async () => {
        throw new Error('no answer from postgres://erp_client:marker-word@db.example.test/p');
      },
    });
    await w.at(T0);
    expect(expired.sort()).toEqual(
      tenantDatabases()
        .map((d) => d.id)
        .sort(),
    );
    expect(w.lines).toHaveLength(1);
    expect(w.lines[0]).toMatch(/^feed\.expire_failed registry: /);
    expect(w.lines[0]).not.toContain('marker-word');
  });

  it('feed-expire-asleep: a sleeping dedicated database is left out until it is awake; in any doubt it is expired as before', async () => {
    const touchedAt = new Date(T0 - 30 * MINUTE);
    const entry = (id: string, kind: DatabaseEntry['kind']) =>
      ({ id, kind, region: 'eu', state: 'active', touchedAt }) as DatabaseEntry;
    const note = {
      worker: 'w',
      since: T0 - 5 * MINUTE,
      until: T0 + 25 * MINUTE,
      touchedAt: touchedAt.getTime(),
      reason: 'check',
      idleSince: T0 - 15 * MINUTE,
      openFailures: 0,
    };
    const refuses = () => {
      throw new Error('the platform database is not reached');
    };
    const good = {
      list: () => [entry('main', 'shared'), entry('ded', 'dedicated'), entry('up', 'dedicated')],
      switch: (): string | null => '{"all":"on","off":[]}',
      note: (): string | null => JSON.stringify(note),
    };
    const say = (over: Partial<typeof good> = {}) => {
      const says = { ...good, ...over };
      platform.list = says.list;
      platform.cursor = (name) => {
        if (name === 'jobs.sleep') return says.switch();
        // The shared one has a note too; the staff worker's says nothing about this.
        if (/^jobs\.sleep:(worker:(ded|main)|staff:up)$/.test(name)) return says.note();
        return null;
      };
    };
    const ids = ['ded', 'main', 'up'];
    const expired: string[] = [];
    const store = cursorStore();
    const p = worker(store, expired, { databaseIds: () => ids });
    const at = async (minutes: number) => {
      expired.length = 0;
      await p.at(T0 + minutes * MINUTE);
      return [...expired];
    };
    say();
    expect(await at(0)).toEqual(['main', 'up']);
    expect(await at(11)).toEqual(['main', 'up']);
    // It wakes at 25; the first run after that does it.
    expect(await at(22)).toEqual(['main', 'up']);
    expect(await at(33)).toEqual(ids);
    // One more look at the cursor of the job for each run, and nothing about the one left out.
    expect(store.calls).toHaveLength(8);
    expect(p.lines).toEqual([]);

    const doubts: Partial<typeof good>[] = [
      // Touched since, so it wakes now.
      { list: () => good.list().map((d) => ({ ...d, touchedAt: new Date(T0) })) },
      { list: () => [entry('ded', 'shared')] },
      { list: () => [] },
      { list: refuses },
      { switch: () => '{"all":"off","off":[]}' },
      { switch: () => '{"all":"on","off":["ded"]}' },
      { switch: () => null },
      { switch: refuses },
      { note: () => '' },
      { note: () => '{"worker":' },
      { note: refuses },
    ];
    for (const [i, doubt] of doubts.entries()) {
      say(doubt);
      const one = worker(cursorStore(), expired, { databaseIds: () => ids });
      expired.length = 0;
      await one.at(T0);
      expect([i, expired, one.lines]).toEqual([i, ids, []]);
    }
    // A seam that fails means awake as well.
    expired.length = 0;
    const asleep = async (id: string) => (id === 'main' ? refuses() : id === 'up');
    await worker(cursorStore(), expired, { databaseIds: () => ids, asleep }).at(T0);
    expect(expired).toEqual(['ded', 'main']);
  });
});

describe('feedExpireJob with the real feed.expire()', () => {
  let copy: FeedCopy;
  beforeAll(async () => {
    copy = await copies.make();
    copy.fill();
  }, SCRATCH_TIMEOUT_MS);

  it("expires the environment's database: four parts are emptied, and no failure is logged", async () => {
    copy.stubOnly();
    expect(copy.filled()).toHaveLength(20);
    const lines: string[] = [];
    const store = cursorStore();
    await feedExpireJob({
      now: () => new Date(T0),
      platform: store.platform,
      memory: feedExpireMemory(),
      log: (line) => lines.push(line),
    }).run(TENANT, budget());
    expect(store.calls).toHaveLength(2);
    expect(lines).toEqual([]);
    // Two days and two hours ahead (which ones: packages/db/test/feed-roles.test.ts).
    const left = copy.filled();
    expect(left.filter((part) => part.startsWith('change_log_'))).toHaveLength(14);
    expect(left.filter((part) => part.startsWith('ticks_'))).toHaveLength(2);
  });
});
