// TADSS19b: `pnpm ads:switch` (tools/ads/platform-switch.mjs) and `platformSwitch` of
// packages/server-admin (docs/design/part-41.md 4.7, Q41.1117 and Q41.1141). In a scratch database of
// its own: a stop, a seal, a breaker and a ceiling count for every tenant. Attack cases A4-17 and
// A9-8.
import { spawnSync } from 'node:child_process';
import type postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlatformApi, SqlRunner } from '../../packages/db/src/contract.ts';
import { newId } from '../../packages/db/src/id.ts';
import { type AuthDb, authDb, platformApi } from '../../packages/db/src/platform-api.ts';
import { closeConnections, restoreProcessEnv } from '../../packages/db/src/testing.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  scratchDatabases,
} from '../../packages/db/test/dated/scratch.ts';
import { attackCase } from '../../packages/server/test/advertising/attacks/cases.ts';
import {
  type PlatformSwitchDone,
  type PlatformSwitchInput,
  platformSwitch,
  platformSwitchOverview,
} from '../../packages/server-admin/src/advertising/switch.ts';
import { parseSwitchArgs, runPlatformSwitch } from '../ads/platform-switch.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const STAFF = 'Switch@staff.test';
const BANNED = 'gone@staff.test';
const NAME = 'Zyxwv Dental';
const dbs = scratchDatabases('erp_tads_switch_');
let db: ScratchDb;
let owner: postgres.Sql;
let admin: AuthDb;
let api: PlatformApi;
let staffId: string;
/** The command started as a process of its own: a stop, and a command that is not known. */
let started: { stop: ReturnType<typeof spawnSync>; bad: ReturnType<typeof spawnSync> };
let startedStop: boolean;

const spawnSwitch = (...args: string[]) =>
  spawnSync('pnpm', ['--silent', 'ads:switch', '--', ...args], {
    env: { ...process.env, ...db.env },
    encoding: 'utf8',
  });

beforeAll(async () => {
  db = await dbs.createMigrated();
  owner = db.connect('migrator');
  admin = authDb('admin', db.env);
  api = platformApi('client', db.env);
  await owner`insert into platform.plans (key, name) values ('ads', 'Testing')`;
  await owner`insert into platform.databases (id, region) values ('one', 'eu')`;
  staffId = newId();
  // As the local superuser: only the staff instance writes these tables otherwise.
  db.psql(`insert into staff."user" (id, name, email, email_verified, role_key, banned)
           values ('${staffId}', 'Switch', '${STAFF.toLowerCase()}', true, 'support', false),
                  ('${newId()}', 'Gone', '${BANNED}', true, 'owner', true)`);
  started = {
    stop: spawnSwitch('stop', '--platform', 'tiktok', '--staff', STAFF, '--reason', 'a process'),
    bad: spawnSwitch('halt', '--staff', STAFF, '--reason', 'x'),
  };
  startedStop = (await stateOf('tiktok')).stopped_at !== null;
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  await owner`delete from platform.ads_due`;
  await owner`delete from platform.ads_exposure`;
  await owner`delete from platform.ads_routes`;
  await owner`
    update platform.ads_platforms
       set stopped_at = null, stopped_by = null, reason = null, sealed_at = null,
           breaker_until = null, breaker_reason = null, exposure_max_usd_cents = null`;
  db.psql('truncate platform.staff_audit');
});

// ---------- the database ----------

const stateOf = async (platform: string) =>
  (await owner`select * from platform.ads_platforms where platform = ${platform}`)[0] as Record<
    string,
    unknown
  >;

/** `n` tenants, each with a live route of `kind` at `platform`. */
async function tenants(
  n: number,
  { status = 'active', platform = 'google', kind = 'account', name = 'Switch' } = {},
): Promise<string[]> {
  const ids = Array.from({ length: n }, () => newId());
  await owner`
    insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
    select id, ${name}, 's' || replace(id::text, '-', ''), ${status}, 'eu', 'one', 'ads'
      from unnest(${ids}::uuid[]) id`;
  await route(ids, platform, kind);
  return ids;
}

const route = (ids: string[], platform: string, kind = 'account', state = 'live') =>
  owner`
    insert into platform.ads_routes (platform, kind, external_id, tenant_id, account_id, claim_id,
                                     claimed_at, held_since, released_at, kept_closed)
    select ${platform}, ${kind}, 'ext-' || id::text, id, gen_random_uuid(), gen_random_uuid(),
           now(), now(), case when ${state} = 'released' then now() end, ${state} = 'kept'
      from unnest(${ids}::uuid[]) id`;

const hold = (id: string, worst: number, hint = 0) =>
  owner`insert into platform.ads_exposure values (${id}, ${worst}, ${hint})`;

/** The due rows of every tenant, as text. */
const due = async (): Promise<string[]> =>
  (await owner`select d::text as r from platform.ads_due d order by tenant_id, kind`).map((r) =>
    String(r.r),
  );

const audit = () => owner`select * from platform.staff_audit order by at, id`;

/** All that a command may write, as text. */
async function everything(): Promise<string[]> {
  const rows = await owner`
    select p::text as r from platform.ads_platforms p
    union all select d::text from platform.ads_due d
    union all select a::text from platform.staff_audit a order by 1`;
  return rows.map((r) => String(r.r));
}

const claim = (limit: number, now: string) => api.ads_due_tenants('watch', limit, 'one', now);
const instant = (ms = 0): string => new Date(Date.now() + ms).toISOString();

// ---------- the command ----------

interface Run {
  code: number;
  out: string;
  err: string;
}

/** Runs one command line in this process against the scratch database. */
async function raw(argv: string[], deps: Record<string, unknown> = {}): Promise<Run> {
  const out: string[] = [];
  const err: string[] = [];
  const code = (await runPlatformSwitch(argv, {
    env: db.env,
    log: (l: string) => out.push(l),
    error: (l: string) => err.push(l),
    ...deps,
  })) as number;
  return { code, out: out.join('\n'), err: err.join('\n') };
}
const run = (command: string, ...more: string[]) =>
  raw(['--', command, '--staff', STAFF, '--reason', 'a test', ...more]);

/** `platformSwitch` in a transaction of its own; a refusal fails the test. */
type Command = Omit<PlatformSwitchInput, 'staffId' | 'reason' | 'now' | 'requestId'> &
  Partial<PlatformSwitchInput>;
const inputOf = (over: Command): PlatformSwitchInput =>
  ({
    staffId,
    reason: 'a test',
    now: instant(),
    requestId: newId(),
    ...over,
  }) as PlatformSwitchInput;
async function does(over: Command): Promise<PlatformSwitchDone> {
  const done = await admin.transaction((tx) => platformSwitch(tx, inputOf(over)));
  if ('refused' in done) throw new Error(done.refused);
  return done;
}

// ---------- the wake ----------

describe('the wake of a stop', () => {
  it('300 tenants are handed out the largest first, by exposure or hint, one without a row last', async () => {
    const ids = await tenants(300);
    const connected = ids[0] as string;
    const small = ids[1] as string;
    const none = ids[2] as string;
    // Connected accounts only: no exposure, a large hint. The small managed one has the reverse.
    await hold(connected, 0, 50_000_000);
    await hold(small, 40, 0);
    // The others in an order that is not that of the ids: 101 to 397, the hint always lower.
    const rest = ids.slice(3).map((id, i) => ({ id, worst: 101 + ((i * 100) % 297) }));
    await owner`
      insert into platform.ads_exposure
      select * from unnest(${rest.map((r) => r.id)}::uuid[], ${rest.map((r) => r.worst)}::bigint[],
                           ${rest.map(() => 7)}::bigint[])`;
    expect(new Set(rest.map((r) => r.worst)).size).toBe(297);
    const now = instant();
    expect(await does({ command: 'stop', platform: 'google', now })).toMatchObject({
      changed: true,
      woken: 300,
    });
    const sorted = rest.sort((a, b) => b.worst - a.worst).map((r) => r.id);
    const want = [connected, ...sorted, small, none];
    // In pages, as the schedule asks: each page goes on where the one before ended.
    expect(await claim(120, now)).toEqual(want.slice(0, 120));
    expect(await claim(120, now)).toEqual(want.slice(120, 240));
    expect(await claim(120, now)).toEqual(want.slice(240));
    expect(await claim(120, now)).toEqual([]);
  });

  it('its rows are those `ads_due_put` writes for the same times, whatever stood there', async () => {
    const [a, b, c, d] = (await tenants(4)) as [string, string, string, string];
    await hold(a, 400);
    await hold(b, 300);
    await hold(c, 200);
    const now = instant();
    const at = (rank: number) => new Date(Date.parse(now) - rank).toISOString();
    const plant = async () => {
      await owner`delete from platform.ads_due`;
      // An earlier time not woken, a later one not woken, one woken; none for d; another kind.
      await owner`
        insert into platform.ads_due values
          (${a}, 'watch', ${instant(-3_600_000)}, false), (${b}, 'watch', ${now}::timestamptz + interval '3 hours', false),
          (${c}, 'watch', ${now}::timestamptz + interval '1 hour', true), (${a}, 'figures', ${now}, false)`;
    };
    await plant();
    const [before] =
      await owner`select due_at from platform.ads_due where tenant_id = ${a} and kind = 'watch'`;
    await does({ command: 'stop', platform: 'google', now });
    const woken = await due();
    await plant();
    // The same earlier time as in the first round.
    await owner`update platform.ads_due set due_at = ${before?.due_at} where tenant_id = ${a} and kind = 'watch'`;
    for (const [id, rank] of [
      [a, 4],
      [b, 3],
      [c, 2],
      [d, 1],
    ] as const) {
      await api.ads_due_put(id, 'watch', at(rank));
    }
    expect(woken).toEqual(await due());
    expect(woken).toHaveLength(5);
  });

  it('wakes who has a live route of any kind on that platform, for `all` on any, never a closed tenant', async () => {
    const [page] = await tenants(1, { kind: 'page' });
    const [meta] = await tenants(1, { platform: 'meta' });
    const [closed] = await tenants(1, { status: 'closed' });
    const [released] = await tenants(1, { platform: 'meta' });
    await route([released as string], 'google', 'account', 'released');
    await route([meta as string], 'google', 'account', 'kept');
    // Two routes, one tenant.
    await route([page as string], 'google', 'account');
    const names = async () =>
      (
        await owner`select tenant_id::text as t from platform.ads_due where kind = 'watch' and woken order by 1`
      ).map((r) => r.t);
    expect((await does({ command: 'stop', platform: 'google' })).woken).toBe(1);
    expect(await names()).toEqual([page]);
    expect((await does({ command: 'start', platform: 'all' })).woken).toBe(3);
    expect(await names()).toEqual([page, meta, released].sort());
    expect(await names()).not.toContain(closed);
  });

  it('a repeated stop leaves the row of the platform as it was and wakes again', async () => {
    const ids = await tenants(3);
    await does({ command: 'stop', platform: 'google', reason: 'the first' });
    const row = await stateOf('google');
    expect(row).toMatchObject({ stopped_by: staffId, reason: 'the first' });
    // The run each was woken for has come and gone.
    for (const id of ids) {
      await api.ads_due_begin(id, 'watch');
      await api.ads_due_done(id, 'watch', instant(10_800_000));
    }
    const now = instant();
    expect(await claim(10, now)).toEqual([]);
    const again = await does({ command: 'stop', platform: 'google', reason: 'the second', now });
    expect(again).toMatchObject({ changed: false, woken: 3 });
    expect(again.after).toEqual(again.before);
    expect(await stateOf('google')).toEqual(row);
    expect([...(await claim(10, now))].sort()).toEqual([...ids].sort());
    expect(await owner`select 1 from platform.ads_due where not woken`).toHaveLength(0);
  });

  it('comes before the row every claim needs, the audit row last; a fault after it leaves neither', async () => {
    await tenants(3);
    const before = await everything();
    const texts: string[] = [];
    const failing = (tx: SqlRunner, at: RegExp): SqlRunner => ({
      query: (text, params) => {
        texts.push(text);
        if (at.test(text)) throw new Error('a fault');
        return tx.query(text, params);
      },
    });
    for (const at of [/for update/, /update platform\.ads_platforms/, /staff_audit/]) {
      texts.length = 0;
      const call = admin.transaction((tx) =>
        platformSwitch(failing(tx, at), inputOf({ command: 'stop', platform: 'all' })),
      );
      await expect(call).rejects.toThrow('a fault');
      expect(await everything()).toEqual(before);
    }
    const first = (what: RegExp) => texts.findIndex((t) => what.test(t));
    expect(first(/insert into platform\.ads_due/)).toBeGreaterThan(-1);
    expect(first(/for update/)).toBe(first(/insert into platform\.ads_due/) + 1);
    expect(first(/staff_audit/)).toBe(texts.length - 1);
  });

  it('a clock some minutes ahead, which is not refused yet, does not delay the wake', async () => {
    const [id] = await tenants(1);
    await does({ command: 'stop', platform: 'google', now: instant(240_000) });
    expect(await claim(10, instant())).toEqual([id]);
  });

  it('a tenant closed and deleted at the same moment does not fail the stop of the others', async () => {
    const ids = await tenants(3);
    const gone = ids[1] as string;
    let stopping: Promise<PlatformSwitchDone> | undefined;
    await owner.begin(async (tx) => {
      await tx`update platform.tenants set status = 'closed' where id = ${gone}`;
      await tx`delete from platform.ads_routes where tenant_id = ${gone}`;
      await tx`delete from platform.tenants where id = ${gone}`;
      stopping = does({ command: 'stop', platform: 'google' });
      // The stop has read that tenant as active and waits for this transaction.
      await expect
        .poll(async () => (await tx`select 1 from pg_locks where not granted`).length)
        .toBeGreaterThan(0);
    });
    expect(await stopping).toMatchObject({ changed: true, woken: 2 });
    const woken = await owner`select tenant_id from platform.ads_due order by 1`;
    expect(woken.map((r) => r.tenant_id)).toEqual(ids.filter((id) => id !== gone).sort());
  });

  it('two stops at one moment for the same tenants both go through', async () => {
    const ids = await tenants(60);
    await route(ids, 'meta');
    const done = await Promise.all(
      (['google', 'meta', 'all', 'google'] as const).map((platform) =>
        does({ command: 'stop', platform }),
      ),
    );
    expect(done.map((d) => d.woken)).toEqual([60, 60, 60, 60]);
    expect(done.filter((d) => d.changed)).toHaveLength(3);
    expect(await due()).toHaveLength(60);
  });
});

// ---------- the commands ----------

describe('each command', () => {
  /** The row of `platform` before the command, the command, and the columns it changes. */
  const cases = [
    [
      'stop',
      [],
      {},
      { stopped_at: expect.any(Date), stopped_by: expect.any(String), reason: 'a test' },
    ],
    [
      'start',
      [],
      { stopped_at: instant(-9e6), reason: 'old' },
      { stopped_at: null, stopped_by: null, reason: null },
    ],
    ['seal', [], {}, { sealed_at: expect.any(Date) }],
    ['unseal', [], { sealed_at: instant(-9e6) }, { sealed_at: null }],
    [
      'close-breaker',
      [],
      { breaker_until: instant(9e5), breaker_reason: 'failures' },
      { breaker_until: null, breaker_reason: null },
    ],
    [
      'close-breaker',
      [],
      { breaker_until: 'infinity', breaker_reason: 'over_limit' },
      { breaker_until: null, breaker_reason: null },
    ],
    ['exposure', ['--usd', '5000'], {}, { exposure_max_usd_cents: '500000' }],
    [
      'exposure',
      ['--usd', 'none'],
      { exposure_max_usd_cents: 700 },
      { exposure_max_usd_cents: null },
    ],
  ] as const;

  for (const platform of ['google', 'all']) {
    for (const [command, more, plant, want] of cases) {
      if (command === 'exposure' && platform !== 'all') continue;
      it(`${command} ${more.join(' ')} ${JSON.stringify(Object.values(plant).slice(1))} for ${platform}: the row, the audit row, and again`, async () => {
        if (Object.keys(plant).length > 0) {
          await owner`update platform.ads_platforms set ${owner(plant)} where platform = ${platform}`;
        }
        const others = () =>
          owner`select * from platform.ads_platforms where platform <> ${platform} order by 1`;
        const rest = await others();
        const before = await stateOf(platform);
        const line = [
          command,
          ...more,
          ...(command === 'exposure' ? [] : ['--platform', platform]),
        ] as [string, ...string[]];

        const one = await run(...line);
        expect(one).toMatchObject({ code: 0, err: '' });
        expect(one.out).toContain(`${command} ${platform}: done`);
        const after = await stateOf(platform);
        expect(after).toEqual({ ...before, ...want, updated_at: after.updated_at });
        expect(Number(after.updated_at)).toBeGreaterThan(Number(before.updated_at));
        if (command === 'stop') expect(after.stopped_by).toBe(staffId);

        const two = await run(...line);
        expect(two).toMatchObject({ code: 0, err: '' });
        expect(two.out).toContain(`${command} ${platform}: nothing changed`);
        expect(await stateOf(platform)).toEqual(after);
        expect(await others()).toEqual(rest);

        const rows = await audit();
        expect(rows.map((r) => [r.staff_id, r.action, r.target])).toEqual(
          Array(2).fill([staffId, `advertising.platform.${command}`, `platform:${platform}`]),
        );
        const [first, second] = rows.map((r) => r.detail);
        expect(first).toMatchObject({
          changed: true,
          woken: 0,
          input: { platform, reason: 'a test' },
        });
        expect(first.before).not.toEqual(first.after);
        expect(first.before.platform).toBe(platform);
        expect(second).toMatchObject({ changed: false, before: first.after, after: first.after });
        expect(first.requestId).not.toBe(second.requestId);
      });
    }
  }

  it('the audit row holds before and after, a breaker without an end included', async () => {
    await owner`update platform.ads_platforms set breaker_until = 'infinity', breaker_reason = 'over_limit' where platform = 'meta'`;
    const now = instant();
    await raw(
      ['close-breaker', '--platform', 'meta', '--staff', STAFF, '--reason', ' paid back '],
      { now },
    );
    const [row] = await audit();
    expect(row?.detail).toEqual({
      input: { platform: 'meta', reason: 'paid back' },
      requestId: expect.any(String),
      changed: true,
      woken: 0,
      before: {
        platform: 'meta',
        stoppedAt: null,
        stoppedBy: null,
        reason: null,
        sealedAt: null,
        breakerUntil: 'infinity',
        breakerReason: 'over_limit',
        exposureMaxUsdCents: null,
        updatedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
      },
      after: expect.objectContaining({ breakerUntil: null, breakerReason: null }),
    });
  });

  it('`all` and a platform are switches of their own, and the command says what is still set', async () => {
    await run('stop', '--platform', 'google');
    await run('stop', '--platform', 'all');
    const start = await run('start', '--platform', 'all');
    expect(start.out).toContain('still stopped: google');
    expect((await stateOf('google')).stopped_at).not.toBeNull();
    await run('stop', '--platform', 'all');
    expect((await run('start', '--platform', 'google')).out).toContain('still stopped: all');
    await run('seal', '--platform', 'meta');
    expect((await run('stop', '--platform', 'meta')).out).toContain('No pause is sent there');
    expect((await run('stop', '--platform', 'google')).out).not.toContain('WARNING');
  });

  it('due rows of three tenants, and the command says how many', async () => {
    const ids = await tenants(3);
    expect((await run('stop', '--platform', 'google')).out).toContain('3 tenants woken');
    expect((await run('stop', '--platform', 'google')).out).toContain('3 tenants woken again');
    const rows =
      await owner`select tenant_id, kind, woken from platform.ads_due order by tenant_id`;
    expect(rows.map((r) => [r.tenant_id, r.kind, r.woken])).toEqual(
      [...ids].sort().map((id) => [id, 'watch', true]),
    );
    const [row] = await audit();
    expect(row?.detail.woken).toBe(3);
  });

  it('as a process of its own: exit 0 with the row written, 2 for a command it does not know', () => {
    expect(started.stop.stderr).toBe('');
    expect(started.stop.status).toBe(0);
    expect(started.stop.stdout).toContain(`/${db.name}\nstop tiktok: done\n`);
    expect(startedStop).toBe(true);
    expect(started.bad.status).toBe(2);
    expect(started.bad.stderr).toContain('the command is not known; usage: pnpm ads:switch');
  });
});

// ---------- the refusals ----------

describe('a seal', () => {
  it('A4-17: with campaigns that may run it is refused without --while-running', async () => {
    expect(attackCase('A4-17').title).toBe('Sealing a platform so that nothing can be paused');
    await tenants(3);
    const before = await everything();
    const refused = await run('seal', '--platform', 'google');
    expect(refused.code).toBe(1);
    expect(refused.err).toMatch(/^accounts_running: /);
    expect(refused.err).toMatch(
      /pauses\ntoo: campaigns that run there go on spending until their end day/,
    );
    expect(await everything()).toEqual(before);
    // For everything too; a platform nobody uses is sealed without it.
    expect((await run('seal', '--platform', 'all')).code).toBe(1);
    expect(await everything()).toEqual(before);
    expect((await run('seal', '--platform', 'meta')).code).toBe(0);

    expect((await run('seal', '--platform', 'google', '--while-running')).code).toBe(0);
    expect((await stateOf('google')).sealed_at).toEqual(expect.any(Date));
    const rows = await audit();
    expect(rows.map((r) => [r.target, r.detail.input.whileRunning])).toEqual([
      ['platform:meta', false],
      ['platform:google', true],
    ]);
    expect(await due()).toEqual([]);
  });

  it('a closed tenant counts: its campaigns may still run, and a stop says that it pauses none', async () => {
    await tenants(1, { status: 'closed' });
    expect((await run('seal', '--platform', 'google')).code).toBe(1);
    for (const platform of ['google', 'all']) {
      expect((await run('stop', '--platform', platform)).out).toContain(
        'WARNING: 1 advertising account of closed tenants: a stop pauses nothing there',
      );
    }
    expect((await run('stop', '--platform', 'meta')).out).not.toContain('WARNING');
  });

  it('waits for an account that is being connected at the same moment, and is refused then', async () => {
    const [id] = (await tenants(1, { platform: 'meta', kind: 'page' })) as [string];
    let sealing: Promise<unknown> | undefined;
    await owner.begin(async (tx) => {
      await tx`
        insert into platform.ads_routes (platform, kind, external_id, tenant_id, account_id,
                                         claim_id, claimed_at, held_since)
        values ('google', 'account', 'late', ${id}, ${newId()}, ${newId()}, now(), now())`;
      sealing = admin.transaction((t) =>
        platformSwitch(t, inputOf({ command: 'seal', platform: 'google' })),
      );
      // Either it waits for this transaction, or it has gone past it.
      await expect
        .poll(async () => {
          const waits = await tx`
            select 1 from pg_locks where not granted
              and relation = 'platform.ads_routes'::regclass and mode = 'ShareLock'`;
          const sealed = await tx`
            select 1 from platform.ads_platforms where platform = 'google' and sealed_at is not null`;
          return waits.length + sealed.length > 0;
        })
        .toBe(true);
    });
    expect(await sealing).toEqual({ refused: 'accounts_running' });
    expect((await stateOf('google')).sealed_at).toBeNull();
  });

  it('only a released, a kept and another kind of route: no flag needed, and a stop wakes nobody', async () => {
    const [a, b] = (await tenants(2, { platform: 'meta', kind: 'page' })) as [string, string];
    await route([a], 'google', 'account', 'released');
    await route([b], 'google', 'account', 'kept');
    expect((await run('seal', '--platform', 'google')).code).toBe(0);
    const stop = await run('stop', '--platform', 'google');
    expect(stop.out).toContain('0 tenants woken');
    expect(await due()).toEqual([]);
    expect((await run('seal', '--platform', 'meta')).code).toBe(0);
  });
});

describe('who and how', () => {
  it('A9-8: an unknown or disabled address writes nothing, and no output names a tenant', async () => {
    expect(attackCase('A9-8').title).toBe('The command that stops a platform');
    const ids = [...(await tenants(1, { name: NAME })), ...(await tenants(2))];
    await hold(ids[0] as string, 123_456);
    const before = await everything();
    for (const email of ['nobody@staff.test', BANNED]) {
      for (const command of ['show', 'stop', 'seal', 'start']) {
        const r = await raw([command, '--platform', 'google', '--staff', email, '--reason', 'x']);
        expect(r).toMatchObject({
          code: 1,
          err: 'staff_unknown: no active staff user has this address',
        });
      }
    }
    expect(await everything()).toEqual(before);

    const runs = [
      await run('show'),
      await raw(['stop', '--platform', 'google', '--staff', STAFF, '--reason', `${NAME} asked`]),
      await run('seal', '--platform', 'google'),
      await run('seal', '--platform', 'google', '--while-running'),
      await run('start', '--platform', 'google'),
      await run('show', '--platform', 'google'),
    ];
    expect(runs.map((r) => r.code)).toEqual([0, 0, 1, 0, 0, 0]);
    const output = runs.map((r) => r.out + r.err).join('\n');
    expect(output).toContain('3 tenants woken');
    expect(output).not.toContain('Zyxwv');
    // No id of any kind: no tenant, no account, no route, no staff user.
    expect(output).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/i);
    expect(output).not.toContain('ext-');
  });

  it.each([
    [[]],
    [['halt', '--staff', STAFF, '--reason', 'x', '--platform', 'google']],
    [['stop', '--reason', 'x', '--platform', 'google']],
    [['stop', '--staff', STAFF, '--platform', 'google']],
    [['stop', '--staff', STAFF, '--platform', 'google', '--reason', '  ']],
    [['stop', '--staff', STAFF, '--reason', 'x']],
    [['stop', '--staff', STAFF, '--reason', 'x', '--platform', 'facebook']],
    [['stop', '--staff', STAFF, '--reason', 'x', '--platform', 'google', '--platform', 'meta']],
    [['stop', 'start', '--staff', STAFF, '--reason', 'x', '--platform', 'google']],
    [['stop', '--staff', STAFF, '--reason', 'x', '--platform', 'google', '--while-running']],
    [['stop', '--staff', STAFF, '--reason', 'x', '--platform', 'google', '--force']],
    [['stop', '--staff', STAFF, '--reason', 'x', '--platform', 'google', '--target', 'live']],
    [['show']],
    [['exposure', '--staff', STAFF, '--reason', 'x']],
    [['exposure', '--staff', STAFF, '--reason', 'x', '--usd', '5000', '--platform', 'google']],
    [['exposure', '500', '--staff', STAFF, '--reason', 'x']],
    ...['12.50', '-1', '1e3', '', '5,000', '90071992547410'].map((usd) => [
      ['exposure', '--staff', STAFF, '--reason', 'x', `--usd=${usd}`],
    ]),
  ])('wrong arguments end with 2 and write nothing: %j', async (argv) => {
    const before = await everything();
    const r = await raw(argv);
    expect(r.code).toBe(2);
    expect(r.out).toBe('');
    expect(r.err).toContain('usage: pnpm ads:switch');
    expect(await everything()).toEqual(before);
  });

  it('reads the forms of a ceiling, and --target names the local databases', () => {
    const cents = (...a: string[]) =>
      parseSwitchArgs(['exposure', ...a, '--staff', STAFF, '--reason', 'x']).maxUsdCents;
    expect(cents('none')).toBeNull();
    expect(cents('--usd', 'none')).toBeNull();
    expect(cents('--usd', '0')).toBe(0);
    expect(cents('--usd=90071992547409')).toBe(9_007_199_254_740_900);
    expect(parseSwitchArgs(['show', '--staff', STAFF, '--target', 'e2e'])).toMatchObject({
      command: 'show',
      platform: 'all',
      target: 'e2e',
    });
    expect(parseSwitchArgs(['--help'])).toEqual({ help: true });
  });

  it('the function refuses by itself what a caller must not pass', async () => {
    const before = await everything();
    const refused = (over: Command) => admin.transaction((tx) => platformSwitch(tx, inputOf(over)));
    const stop = { command: 'stop', platform: 'google' } as const;
    expect(await refused({ ...stop, staffId: newId() })).toEqual({ refused: 'staff_unknown' });
    expect(await refused({ ...stop, reason: ' ' })).toEqual({ refused: 'invalid_reason' });
    expect(await refused({ ...stop, reason: 'x'.repeat(501) })).toEqual({
      refused: 'invalid_reason',
    });
    expect(await refused({ ...stop, reason: 'a\u0000b' })).toEqual({ refused: 'invalid_reason' });
    expect(await refused({ command: 'stop', platform: 'x' as 'all' })).toEqual({
      refused: 'unknown_platform',
    });
    for (const maxUsdCents of [-1, 1.5, Number.NaN, 2 ** 53]) {
      expect(await refused({ command: 'exposure', maxUsdCents })).toEqual({
        refused: 'invalid_amount',
      });
    }
    expect(await everything()).toEqual(before);
  });

  it('a database URL that cannot be read is refused without showing its password', async () => {
    const url = 'postgres://erp_admin:SECRETPW@db host:5432/x';
    const env = { PLATFORM_DATABASE_URL: url, TENANT_DATABASE_URL: url };
    const r = await raw(['show', '--staff', STAFF], { env });
    expect(r).toEqual({
      code: 1,
      out: '',
      err: 'database_unknown: a database URL cannot be read',
    });
  });

  it('a clock that is wrong is refused, or the tenants would sleep on', async () => {
    await tenants(1);
    const before = await everything();
    const r = await raw(['stop', '--platform', 'google', '--staff', STAFF, '--reason', 'x'], {
      now: instant(600_000),
    });
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/^ADS_CLOCK: /);
    expect(await everything()).toEqual(before);
  });
});

// ---------- show ----------

describe('show', () => {
  it('numbers of each platform and the part of the exposure that closed tenants hold; it writes nothing', async () => {
    const [a, b] = (await tenants(2)) as [string, string];
    const [closed] = (await tenants(1, { status: 'closed', platform: 'meta' })) as [string];
    await route([a], 'meta', 'page');
    await route([b], 'meta', 'account', 'released');
    await hold(a, 123_456, 999_999);
    await hold(b, 0, 5_000);
    await hold(closed, 10_005);
    await run('exposure', '--usd', '1000000');
    await run('stop', '--platform', 'google');
    const before = await everything();

    const overview = await platformSwitchOverview(admin);
    expect(
      overview.platforms.map((p) => [p.platform, p.accounts, p.closedAccounts, p.tenants]),
    ).toEqual([
      ['all', 3, 1, 2],
      ['google', 2, 0, 2],
      ['meta', 1, 1, 1],
      ['microsoft', 0, 0, 0],
      ['tiktok', 0, 0, 0],
      ['linkedin', 0, 0, 0],
      ['amazon', 0, 0, 0],
    ]);
    expect(overview.exposure).toEqual({
      usdCents: 133_461n,
      tenants: 2,
      closedUsdCents: 10_005n,
      closedTenants: 1,
    });

    const r = await raw(['show', '--staff', STAFF]);
    expect(r.code).toBe(0);
    const lines = r.out.split('\n');
    expect(lines).toHaveLength(10);
    expect(lines[2]).toMatch(
      /^google {4}STOPPED since \S+Z; 2 advertising accounts, 2 active tenants$/,
    );
    expect(lines[3]).toBe('meta      nothing set; 1 advertising account, 1 active tenant');
    expect(lines[8]).toBe('ceiling   USD 1,000,000.00');
    expect(lines[9]).toBe(
      'exposure  USD 1,334.61 of 2 tenants, of that USD 100.05 of 1 closed tenant (kept until the tenant is deleted)',
    );
    expect(await everything()).toEqual(before);
  });

  it('a breaker that is open for some minutes, for ever, or over', async () => {
    const breaker = async (until: string) => {
      await owner`update platform.ads_platforms set breaker_until = ${until}, breaker_reason = 'failures' where platform = 'google'`;
      return (await raw(['show', '--platform', 'google', '--staff', STAFF])).out.split('\n')[2];
    };
    const soon = instant(600_000);
    expect(await breaker(soon)).toContain(`BREAKER OPEN until ${soon} (failures)`);
    expect(await breaker('infinity')).toContain('BREAKER OPEN until staff close it (failures)');
    expect(await breaker(instant(-1_000))).toContain('breaker ended at ');
  });
});
