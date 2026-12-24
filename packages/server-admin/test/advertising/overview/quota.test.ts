// TADOS05: the fleet part `adsQuota` and `quotaOf` (Q41.1930), in a platform database of its own.
// There `now()` and `clock_timestamp()` of the part's statements are functions of schema
// `quota_clock` that answer what the test set: the database's search path names it before
// `pg_catalog`. So the limits of a slot are tested to the microsecond, and the statement held up
// between its start and its view of the table without waiting. The functions of migration 4100 name
// `pg_catalog` and keep the real clock.
import type { SqlRunner } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ADS_APP_RATE,
  type PaceDatabase,
  setPaceScopeForTests,
  takeSlot,
} from '../../../../server/src/advertising/transport/pacing.ts';
import {
  adsQuotaPart,
  QUOTA_BUCKET,
  QUOTA_PLATFORMS,
  quotaOf,
} from '../../../src/fleet/ads-quota.ts';
import { FLEET_STOP_MARGIN_MS, runFleetTick } from '../../../src/fleet/tick.ts';
import {
  createScratchPlatform,
  SCRATCH_TIMEOUT_MS,
  type ScratchPlatform,
} from '../../staff-roles/scratch.ts';

/** `authDb` without an environment is the scratch database; opened tenant databases are counted. */
const seam = vi.hoisted(() => ({
  env: undefined as Record<string, string> | undefined,
  roles: [] as unknown[],
  tenants: 0,
}));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    authDb: (...[role, env]: Parameters<typeof real.authDb>) => {
      if (env === undefined) seam.roles.push(role);
      return real.authDb(role, env ?? seam.env);
    },
    getTenantDb: (...args: Parameters<typeof real.getTenantDb>) => {
      seam.tenants += 1;
      return real.getTenantDb(...args);
    },
  };
});

let scratch: ScratchPlatform;
const sql = <T extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params), scratch.env);

/** Noon: the slots due at 12:00:00 began at 11:10, 11:20, 11:30 and 11:40. */
const NOON = '2026-12-17T12:00:00.000Z';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const at = (time: string) => `2026-12-17T${time}Z`;
const plus = (time: string, ms: number) => new Date(Date.parse(time) + ms).toISOString();

const setClock = (now: string, clock = now) =>
  sql('update quota_clock.times set started = $1::timestamptz, clock = $2::timestamptz', [
    now,
    clock,
  ]);

/** Windows of one second as `ads_pace_take` leaves them. */
const sent = async (
  platform: string,
  windows: readonly (readonly [string, number])[],
  bucket = QUOTA_BUCKET,
) => {
  for (const [start, used] of windows) {
    await sql(
      `insert into platform.ads_pace (platform, bucket, window_start, used)
       values ($1, $2, $3::timestamptz, $4::int)
       on conflict (platform, bucket, window_start) do update set used = excluded.used`,
      [platform, bucket, start, used],
    );
  }
};

interface SlotRow extends Record<string, unknown> {
  platform: string;
  slot: string;
  used: number;
  peak: number;
  version: string;
}
/** Every row; `version` changes with any write to it, also one that writes the same values. */
const slotRows = () =>
  sql<SlotRow>(
    `select platform, to_char(slot at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS') as slot,
            used::int as used, peak, xmin::text || ':' || ctid::text as version
       from platform.ads_quota_slots order by platform, slot`,
  );
const of = async (platform: string) =>
  (await slotRows())
    .filter((row) => row.platform === platform)
    .map((row) => [row.slot.slice(11, 16), row.used, row.peak]);

const context = (left: () => number = () => 60_000) => ({
  // Another time than the database's: the part must not use it.
  now: new Date('2031-01-01T00:00:00Z'),
  left,
  cursorPrefix: 'tados05',
});
const run = (db: SqlRunner = scratch.admin, left?: () => number) =>
  adsQuotaPart({ db }).run(context(left));

beforeAll(async () => {
  scratch = createScratchPlatform('tados05');
  await sql('create schema quota_clock');
  await sql(
    'create table quota_clock.times (started timestamptz not null, clock timestamptz not null)',
  );
  await sql('insert into quota_clock.times values (pg_catalog.now(), pg_catalog.now())');
  await sql(
    `create function quota_clock.now() returns timestamptz language sql stable
     as 'select started from quota_clock.times'`,
  );
  await sql(
    `create function quota_clock.clock_timestamp() returns timestamptz language sql volatile
     as 'select clock from quota_clock.times'`,
  );
  await sql('grant usage on schema quota_clock to erp_admin');
  await sql('grant execute on all functions in schema quota_clock to erp_admin');
  await sql('grant select on quota_clock.times to erp_admin');
  await sql(`alter database "${scratch.name}" set search_path = quota_clock, pg_catalog, public`);
  seam.env = scratch.env;
}, SCRATCH_TIMEOUT_MS);

afterAll(() => {
  setPaceScopeForTests(null);
  scratch?.drop();
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  await sql('delete from platform.ads_quota_slots');
  await sql('delete from platform.ads_pace');
  await setClock(NOON);
  seam.roles = [];
  seam.tenants = 0;
});

it('the part reads the clock the test set', async () => {
  const [row] = await scratch.admin.query<{ now: string; clock: string }>(
    `select extract(epoch from now())::int as now, extract(epoch from clock_timestamp())::int as clock`,
  );
  expect(row).toEqual({ now: Date.parse(NOON) / 1000, clock: Date.parse(NOON) / 1000 });
});

describe('what is counted', () => {
  it('the bucket and the platforms are those of pacing.ts, in windows of one second', async () => {
    const asked: Parameters<PaceDatabase['ads_pace_take']>[0][] = [];
    const database: PaceDatabase = {
      ads_hold_get: async () => ({ normalMs: 0, safetyMs: 0, streak: 0, platformStreak: 0 }),
      ads_pace_take: async (take) => {
        asked.push(take);
        return 0;
      },
      ads_hold_put: async () => {
        throw new Error('not used');
      },
      ads_hold_clear: async () => {
        throw new Error('not used');
      },
    };
    const take = () =>
      takeSlot(
        { platform: 'meta', accountId: '1', tenantId: '00000000-0000-7000-8000-000000000001' },
        { database },
      );
    setPaceScopeForTests(null);
    await take();
    setPaceScopeForTests('t5-');
    await take();
    setPaceScopeForTests(null);
    expect(asked.map((a) => [a.bucket, a.windowSeconds])).toEqual([
      [QUOTA_BUCKET, 1],
      [`t5-${QUOTA_BUCKET}`, 1],
    ]);
    expect([...QUOTA_PLATFORMS].sort()).toEqual(Object.keys(ADS_APP_RATE).sort());
  });

  it('sum and peak per slot, an explicit 0 for a quiet platform', async () => {
    await sent('google', [
      [at('11:10:00'), 3],
      [at('11:19:59'), 5],
      [at('11:20:00'), 7],
      [at('11:45:30'), 0],
    ]);
    await sent('meta', [[at('11:31:00'), 20]]);
    const report = await run();
    expect(report).toEqual({ ran: true, units: 20, detail: { deleted: 0 } });
    expect(await of('google')).toEqual([
      ['11:10', 8, 5],
      ['11:20', 7, 7],
      ['11:30', 0, 0],
      ['11:40', 0, 0],
    ]);
    expect(await of('meta')).toEqual([
      ['11:10', 0, 0],
      ['11:20', 0, 0],
      ['11:30', 20, 20],
      ['11:40', 0, 0],
    ]);
    const quiet = ['11:10', '11:20', '11:30', '11:40'].map((slot) => [slot, 0, 0]);
    for (const platform of ['microsoft', 'tiktok', 'linkedin']) {
      expect(await of(platform), platform).toEqual(quiet);
    }
    expect(await of('amazon')).toEqual([]);
  });

  it('neither a test prefix nor the window of one object', async () => {
    await sent('meta', [[at('11:15:00'), 2]]);
    await sent('meta', [[at('11:15:00'), 9]], `t5-${QUOTA_BUCKET}`);
    await sent('meta', [[at('11:15:00'), 1]], 'object:12345');
    await run();
    expect((await of('meta'))[0]).toEqual(['11:10', 2, 2]);
  });
});

describe('which slots', () => {
  const slotsAt = async (now: string, clock = now) => {
    await sql('delete from platform.ads_quota_slots');
    await setClock(now, clock);
    await run();
    return (await of('google')).map(([slot]) => slot);
  };

  it('none that has not ended a minute ago by the clock of the database', async () => {
    expect(await slotsAt(at('12:00:59.999999'))).not.toContain('11:50');
    expect(await slotsAt(at('12:01:00'))).toEqual(['11:20', '11:30', '11:40', '11:50']);
    expect(await slotsAt(at('12:09:59'))).toEqual(['11:20', '11:30', '11:40', '11:50']);
  });

  it('none that began more than 50 minutes ago', async () => {
    expect(await slotsAt(at('12:00:00'))).toEqual(['11:10', '11:20', '11:30', '11:40']);
    expect(await slotsAt(at('12:00:00.000001'))).toEqual(['11:20', '11:30', '11:40']);
  });

  it('a statement held up after its start writes no slot the clean-up may have reached', async () => {
    // It started at 12:00 and saw the table at 12:15, when the windows before 11:15 were gone.
    await sent('google', [
      [at('11:16:00'), 1],
      [at('11:29:00'), 4],
    ]);
    expect(await slotsAt(NOON, at('12:15:00'))).toEqual(['11:30', '11:40']);
  });

  it('the clean-up of ads_pace_take leaves every window of a slot that can be written', async () => {
    const [real] = await sql<{ now: string }>(
      `select to_char(date_trunc('second', pg_catalog.now()) at time zone 'UTC',
                      'YYYY-MM-DD"T"HH24:MI:SS"Z"') as now`,
    );
    const now = real?.now ?? '';
    await sent('google', [
      [plus(now, -61 * MINUTE), 1],
      [plus(now, -55 * MINUTE), 1],
      [plus(now, -50 * MINUTE), 1],
    ]);
    await sql(`select platform_api.ads_pace_take('google', 'other', 1, 5, null, null, 1)`);
    const [kept] = await sql<{ n: number }>(
      `select count(*)::int as n from platform.ads_pace where bucket = $1`,
      [QUOTA_BUCKET],
    );
    expect(kept?.n).toBe(2);
  });
});

describe('repeats, races and kills', () => {
  it('a repeat writes no row again', async () => {
    await sent('google', [[at('11:15:00'), 4]]);
    await run();
    const before = await slotRows();
    expect(await run()).toEqual({ ran: false, units: 0, detail: { deleted: 0 } });
    expect(await slotRows()).toEqual(before);
  });

  it('a repeat after the windows were cleaned up keeps what was counted', async () => {
    await sent('google', [[at('11:15:00'), 4]]);
    await run();
    const before = await slotRows();
    await sql('delete from platform.ads_pace');
    await run();
    expect(await slotRows()).toEqual(before);
  });

  /** Runs `second` while a first run on another connection has written and not committed. */
  const behindAnOpenRun = async (between: () => Promise<void>) => {
    let second: ReturnType<typeof run> | null = null;
    await scratch.admin.transaction(async (tx) => {
      await run(tx);
      const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      await between();
      second = run();
      await vi.waitFor(
        async () => {
          const [row] = await sql<{ blocked: boolean }>(
            `select exists (select from pg_stat_activity a
                             where $1::int = any(pg_blocking_pids(a.pid))) as blocked`,
            [me?.pid],
          );
          expect(row?.blocked).toBe(true);
        },
        { timeout: 20_000, interval: 50 },
      );
    });
    return await (second as unknown as ReturnType<typeof run>);
  };

  it('of two runs at once the second changes nothing', async () => {
    await sent('google', [[at('11:15:00'), 4]]);
    const report = await behindAnOpenRun(async () => {});
    expect(report).toEqual({ ran: false, units: 0, detail: { deleted: 0 } });
    const rows = await slotRows();
    expect(rows).toHaveLength(20);
    expect((await of('google'))[0]).toEqual(['11:10', 4, 4]);
  });

  it('of two runs at once the higher value stays, whichever is written last', async () => {
    await sent('google', [
      [at('11:15:00'), 4],
      [at('11:25:00'), 6],
      [at('11:35:00'), 4],
      [at('11:36:00'), 4],
      [at('11:45:00'), 5],
    ]);
    const report = await behindAnOpenRun(async () => {
      // The second run sees more in the first slot, less in the next one, in the third a lower sum
      // with a higher second, and in the fourth a higher sum with a lower second.
      await sent('google', [
        [at('11:15:00'), 5],
        [at('11:25:00'), 2],
        [at('11:35:00'), 6],
        [at('11:36:00'), 0],
        [at('11:45:00'), 3],
        [at('11:46:00'), 3],
      ]);
    });
    expect(report.units).toBe(3);
    expect(await of('google')).toEqual([
      ['11:10', 5, 5],
      ['11:20', 6, 6],
      ['11:30', 8, 6],
      ['11:40', 6, 5],
    ]);
  });

  it('ten runs at once write every row once', async () => {
    await sent('meta', [[at('11:15:00'), 4]]);
    const reports = await Promise.all(Array.from({ length: 10 }, () => run()));
    expect(reports.reduce((sum, report) => sum + report.units, 0)).toBe(20);
    expect(await slotRows()).toHaveLength(20);
    expect((await of('meta'))[0]).toEqual(['11:10', 4, 4]);
  });

  it('a run killed between two platforms is completed by the next one', async () => {
    await sent('google', [[at('11:15:00'), 4]]);
    await sent('linkedin', [[at('11:15:00'), 3]]);
    let statements = 0;
    const killed: SqlRunner = {
      query: (text, params) => {
        if (++statements > 2) throw new Error('killed');
        return scratch.admin.query(text, params);
      },
    };
    await expect(run(killed)).rejects.toThrow('killed');
    const first = await slotRows();
    expect([...new Set(first.map((row) => row.platform))]).toEqual(['google', 'meta']);
    expect(await run()).toMatchObject({ ran: true, units: 12 });
    const all = await slotRows();
    expect(all).toHaveLength(20);
    expect(all.filter((row) => first.some((f) => f.platform === row.platform))).toEqual(first);
    expect((await of('linkedin'))[0]).toEqual(['11:10', 3, 3]);
  });

  it('stops between two platforms when the budget runs short, and says so', async () => {
    let times = 2;
    const left = () => (times-- > 0 ? FLEET_STOP_MARGIN_MS : FLEET_STOP_MARGIN_MS - 1);
    expect(await run(scratch.admin, left)).toEqual({
      ran: true,
      units: 8,
      detail: { deleted: 0, stopped: 'budget' },
    });
    expect((await run()).units).toBe(12);
  });
});

it('rows older than 35 days go, the others stay', async () => {
  const slot = (ms: number) => plus(NOON, -35 * DAY + ms);
  for (const platform of ['google', 'linkedin']) {
    for (const start of [slot(-400 * DAY), slot(-10 * MINUTE), slot(0), slot(10 * MINUTE)]) {
      await sql(
        `insert into platform.ads_quota_slots (platform, slot, used, peak)
         values ($1, $2::timestamptz, 5, 5)`,
        [platform, start],
      );
    }
  }
  expect(await run()).toEqual({ ran: true, units: 20, detail: { deleted: 4 } });
  const old = (await slotRows()).filter((row) => row.slot.startsWith('2026-11'));
  expect(old.map((row) => [row.platform, row.slot])).toEqual([
    ['google', '2026-11-12 12:00:00'],
    ['google', '2026-11-12 12:10:00'],
    ['linkedin', '2026-11-12 12:00:00'],
    ['linkedin', '2026-11-12 12:10:00'],
  ]);
});

it('in the tick: as erp_admin, on platform tables only, no tenant database opened', async () => {
  const tick = await runFleetTick({ budgetMs: 60_000, parts: [adsQuotaPart()] });
  expect(tick.errors).toEqual([]);
  expect(tick.parts).toEqual({ adsQuota: { ran: true, units: 20, detail: { deleted: 0 } } });
  expect(seam.roles).toEqual(['admin']);
  expect(seam.tenants).toBe(0);
  const texts: string[] = [];
  await run({
    query: (text, params) => {
      texts.push(text);
      return scratch.admin.query(text, params);
    },
  });
  expect(texts).toHaveLength(QUOTA_PLATFORMS.length + 1);
  const tables = texts.flatMap((text) => text.match(/\b(?:platform|tenant)\w*\.\w+/g) ?? []);
  expect([...new Set(tables)].sort()).toEqual(['platform.ads_pace', 'platform.ads_quota_slots']);
});

describe('quotaOf', () => {
  /** Rows of a platform every 10 minutes from `from` to `to`, both included. */
  const fill = (platform: string, from: string, to: string, used: number, peak: number) =>
    sql(
      `insert into platform.ads_quota_slots (platform, slot, used, peak)
       select $1, s, $4::int, $5::int
         from generate_series($2::timestamptz, $3::timestamptz, interval '10 minutes') s`,
      [platform, from, to, used, peak],
    );
  /** The slots of the 24 hours before NOON that ended 5 minutes ago: 12:00 to 11:40. */
  const FROM = '2026-12-16T12:00:00Z';
  const ALL = 143;

  it('adds up 24 hours, with the highest second, for each platform of the five', async () => {
    await fill('google', '2026-12-16T11:50:00Z', at('11:40:00'), 100, 3);
    await sql(
      `update platform.ads_quota_slots set peak = 8 where slot = '2026-12-17T03:00:00Z'::timestamptz`,
    );
    await sql(
      `update platform.ads_quota_slots set used = 9999, peak = 99
        where slot = '2026-12-16T11:50:00Z'::timestamptz`,
    );
    await fill('meta', FROM, at('11:40:00'), 0, 0);
    const none = { used24h: 0, peakPerSecond: 0, gaps: ALL };
    expect(await quotaOf(scratch.admin, new Date(NOON))).toEqual({
      google: { used24h: ALL * 100, peakPerSecond: 8, gaps: 0 },
      meta: { used24h: 0, peakPerSecond: 0, gaps: 0 },
      microsoft: none,
      tiktok: none,
      linkedin: none,
    });
  });

  it('adds up more than an integer holds', async () => {
    await fill('google', FROM, at('11:40:00'), 2_000_000_000, 1);
    expect((await quotaOf(scratch.admin, new Date(NOON))).google.used24h).toBe(ALL * 2e9);
  });

  it('a slot is a gap 5 minutes after its end, not while the next tick may still write it', async () => {
    await fill('google', FROM, at('11:40:00'), 1, 1);
    const gaps = async (now: string) => (await quotaOf(scratch.admin, new Date(now))).google.gaps;
    expect(await gaps(at('12:04:59.999'))).toBe(0);
    expect(await gaps(at('12:05:00'))).toBe(1);
    await fill('google', at('11:50:00'), at('11:50:00'), 1, 1);
    expect(await gaps(at('12:05:00'))).toBe(0);
  });

  it('a row counts as soon as it is there', async () => {
    await fill('google', FROM, at('11:50:00'), 1, 1);
    const quota = await quotaOf(scratch.admin, new Date(at('12:01:30')));
    // 12:00 of the day before began more than 24 hours ago.
    expect(quota.google).toEqual({ used24h: 143, peakPerSecond: 1, gaps: 0 });
  });

  it('an hour without a tick is a gap and never a 0', async () => {
    await fill('google', '2026-12-16T00:00:00Z', at('11:00:00'), 1, 1);
    await run();
    expect((await quotaOf(scratch.admin, new Date(NOON))).google.gaps).toBe(0);
    // The next tick comes at 14:00: 13:10 to 13:40 can still be written, 11:50 to 13:00 cannot,
    // although windows of them are still there.
    await sent('google', [
      [at('13:05:00'), 6],
      [at('13:15:00'), 2],
    ]);
    await setClock(at('14:00:00'));
    await run();
    const slots = (await of('google')).map(([slot]) => slot);
    expect(slots.slice(-5)).toEqual(['11:40', '13:10', '13:20', '13:30', '13:40']);
    const quota = await quotaOf(scratch.admin, new Date(at('14:00:00')));
    // 14:00 to 11:00 are 127 slots with 1 each; the late 2 is counted, the 6 of the gap is not.
    expect(quota.google).toEqual({ used24h: 129, peakPerSecond: 2, gaps: 8 });
  });
});
