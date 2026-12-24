// The places under the advertising platforms' growth limits and the staff settings (TADMS04,
// autobuild/SPEC.md Q41.1202, Q41.1227): `platform.ads_slots` and `platform.ads_managed_settings`
// with the six functions of platform migration 4121, called as erp_client. The file writes settings
// and counts all slots of a platform, so it works in a scratch database of its own; every test
// starts with both tables empty. Time is `p_now`, given and moved; nothing sleeps.
import type postgres from 'postgres';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { managedCase } from '../../server/test/advertising/managed/attacks/cases.ts';
import type { PlatformApi } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  type ScratchRole,
  scratchDatabases,
} from './dated/scratch.ts';

const CHECK = '23514';
const NULL_REFUSED = '22004';
const NOW = '2027-03-01T10:00:00.000Z';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** An instant `ms` after NOW. */
const at = (ms: number): string => new Date(Date.parse(NOW) + ms).toISOString();

type Slot = Record<string, unknown>;
const scratch = scratchDatabases('erp_ads_slots_');
let db: ScratchDb;
let owner: postgres.Sql;
let api: PlatformApi;
const sql = async (text: string, params: unknown[] = []): Promise<Slot[]> => [
  ...(await owner.unsafe(text, params as never[])),
];

beforeAll(async () => {
  db = await scratch.createMigrated();
  owner = db.connect('migrator');
  api = platformApi('client', db.env);
  await sql(
    `insert into platform.databases (id, region) values ('main', 'eu') on conflict do nothing`,
  );
  await sql(
    `insert into platform.plans (key, name) values ('slots', 'Slots') on conflict do nothing`,
  );
}, SCRATCH_TIMEOUT_MS);
beforeEach(async () => {
  await sql('delete from platform.ads_slots');
  await sql('delete from platform.ads_managed_settings');
});

/**
 * A connection for one case, closed as soon as the case ends: the test files that run beside this
 * one share the server's 100 connections.
 */
const connect = (role: ScratchRole): postgres.Sql => {
  const c = db.connect(role);
  ofCase.push(c);
  return c;
};
const ofCase: postgres.Sql[] = [];
afterEach(async () => {
  await Promise.all(ofCase.splice(0).map((c) => c.end({ timeout: 5 })));
});

const tenant = async (status = 'active'): Promise<string> => {
  const id = newId();
  await sql(
    `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
     values ($1, 'Slots', $2, $3, 'eu', 'main', 'slots')`,
    [id, `s${id.replaceAll('-', '').slice(-16)}`, status],
  );
  return id;
};
const setting = (key: string, value: unknown) =>
  sql(
    `insert into platform.ads_managed_settings (key, value) values ($1, $2::text::jsonb)
     on conflict (key) do update set value = excluded.value`,
    [key, JSON.stringify(value)],
  );
const open = (...platforms: string[]) =>
  setting('opening', { all: true, ...Object.fromEntries(platforms.map((p) => [p, true])) });
/** Writes a slot as it stands; what is not given is what a place taken at NOW has. */
const slot = async (over: Slot): Promise<string> => {
  const base: Slot = { id: newId(), platform: 'meta', state: 'held', taken_at: NOW };
  if (over.tenant_id) Object.assign(base, { asked_at: NOW, seen_at: NOW });
  const row: Slot = { ...base, ...over };
  const cols = Object.keys(row).join(', ');
  await sql(
    `insert into platform.ads_slots (${cols})
     select ${cols} from jsonb_populate_record(null::platform.ads_slots, $1::text::jsonb)`,
    [JSON.stringify(row)],
  );
  return String(row.id);
};
/** `n` used slots of deleted tenants, taken `ms` after NOW. */
const taken = async (n: number, platform: string, ms: number, over: Slot = {}) => {
  for (let i = 0; i < n; i++) {
    await slot({
      platform,
      state: 'used',
      external_id: `old-${newId()}`,
      taken_at: at(ms),
      ...over,
    });
  }
};
/** Every slot row (of one tenant), as JSON: what a call may not change is compared whole. */
const slots = async (tenantId?: string): Promise<Slot[]> =>
  (
    await sql(
      `select to_jsonb(x) as r from platform.ads_slots x
        where $1::uuid is null or x.tenant_id = $1::uuid order by x.id`,
      [tenantId ?? null],
    )
  ).map((x) => x.r as Slot);
const only = async (tenantId: string): Promise<Slot> => {
  const rows = await slots(tenantId);
  expect(rows).toHaveLength(1);
  return rows[0] as Slot;
};
/** An instant as `to_jsonb` prints it, as ISO text. */
const iso = (v: unknown): string => new Date(String(v)).toISOString();
const failure = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'resolved',
    (e: { code?: unknown }) => String(e.code ?? e),
  );
/** All that an error tells erp_client, with the code first. */
const said = (p: Promise<unknown>): Promise<unknown[]> =>
  p.then(
    () => ['resolved'],
    (e: Record<string, unknown>) =>
      ['code', 'message', 'detail', 'hint', 'where', 'table_name'].map((k) => e[k]),
  );
/** Values of a wrong form for the last four of an account: id, parent, currency, zone. */
const WRONG: [string, (string | null)[]][] = [
  ['an empty id', ['', null, null, null]],
  ['an id with a space', ['12 34', null, null, null]],
  ['an id with a line end', ['1234\n', null, null, null]],
  ['an id of 101 characters', ['x'.repeat(101), null, null, null]],
  ['an empty parent', ['new', '', null, null]],
  ['a parent of 101 characters', ['new', 'x'.repeat(101), null, null]],
  ['a currency in small letters', ['new', null, 'eur', null]],
  ['a currency of four letters', ['new', null, 'EURO', null]],
  ['an empty zone', ['new', null, null, '']],
  ['a zone of 65 characters', ['new', null, null, 'z'.repeat(65)]],
];
/** The longest values that are right. */
const LONGEST = ['x'.repeat(100), 'y'.repeat(100), 'EUR', 'z'.repeat(64)] as const;
const used = (platform: string, tenantId: string, id: string, now = NOW) =>
  api.ads_slot_used(platform, tenantId, id, null, null, null, now);
const extra = (platform: string, id: string, now = NOW) =>
  api.ads_slot_extra(platform, id, null, null, null, now);
/**
 * Calls `fn(i, connection)` for i of 0 to n-1 on 8 connections that are at work at the same moment:
 * each keeps the transaction of its first call open until all 8 have their answer or wait for a
 * lock. Callers that nothing holds back therefore never see each other's places, on a busy machine
 * too. The other calls follow, one after another on each connection.
 */
const atOnce = async <T>(n: number, fn: (i: number, c: postgres.Sql) => Promise<T>) => {
  const conns = Array.from({ length: 8 }, () => connect('client'));
  const pids = await Promise.all(
    conns.map(async (c) => Number((await c.unsafe('select pg_backend_pid() as pid'))[0]?.pid)),
  );
  const there = new Set<number>();
  const allThere = async () => {
    while (there.size < conns.length) {
      const waiting = await sql(
        'select pid from pg_locks where not granted and pid = any($1::int[])',
        [pids],
      );
      for (const w of waiting) there.add(Number(w.pid));
    }
  };
  const results: T[] = [];
  await Promise.all(
    conns.map(async (c, k) => {
      await c.unsafe('begin');
      results[k] = await fn(k, c).finally(() => there.add(pids[k] as number));
      await allThere();
      await c.unsafe('commit');
      for (let i = k + conns.length; i < n; i += conns.length) results[i] = await fn(i, c);
    }),
  );
  return results;
};
const TAKE = 'select platform_api.ads_slot_take($1::text, $2::uuid, false, $3::timestamptz) as a';
const takeOn = async (c: postgres.Sql, platform: string, tenantId: string, now = NOW) =>
  String((await c.unsafe(TAKE, [platform, tenantId, now]))[0]?.a);

describe('the tables and the rights', () => {
  it('the six functions are definer with pg_temp last, granted by name; both tables are closed to erp_client and open to erp_admin', async () => {
    const functions = await sql(
      `select p.proname::text as name, p.prosecdef as definer,
              array_to_string(p.proconfig, ';') as config,
              has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
              has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin,
              coalesce((select bool_or(a.grantee = 0) from aclexplode(p.proacl) a), true) as public
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api'
          and p.proname in ('ads_slot_take', 'ads_slot_used', 'ads_slot_extra', 'ads_slot_free',
            'ads_slots_waiting', 'ads_managed_setting') order by 1`,
    );
    expect(functions).toHaveLength(6);
    for (const f of functions) {
      expect(f, String(f.name)).toMatchObject({
        definer: true,
        config: 'search_path=pg_catalog, platform, pg_temp',
        client: true,
        admin: true,
        public: false,
      });
    }
    const [client, admin] = [connect('client'), connect('admin')];
    for (const [table, column] of [
      ['platform.ads_slots', 'platform'],
      ['platform.ads_managed_settings', 'key'],
    ]) {
      for (const text of [
        `select 1 from ${table}`,
        `insert into ${table} (${column}) values ('google')`,
        `update ${table} set ${column} = ${column}`,
        `delete from ${table}`,
      ]) {
        expect(await failure(client.unsafe(text)), text).toBe('42501');
      }
      expect(await failure(admin.unsafe(`select 1 from ${table}`))).toBe('resolved');
    }
  });

  const T = '10000000-0000-4000-8000-000000000001';
  const extraRow: Slot = { state: 'used', external_id: 'x' };
  it.each<[string, Slot]>([
    ['ads_slots_platform_check', { ...extraRow, platform: 'other' }],
    ['ads_slots_state_check', { ...extraRow, state: 'open' }],
    ['ads_slots_asked_check', { state: 'held' }],
    ['ads_slots_asked_check', { state: 'held', tenant_id: T, asked_at: null }],
    ['ads_slots_waiting_check', { state: 'waiting', tenant_id: T }],
    [
      'ads_slots_waiting_check',
      { state: 'waiting', tenant_id: T, taken_at: null, external_id: 'x' },
    ],
    ['ads_slots_taken_check', { state: 'held', tenant_id: T, taken_at: null }],
    ['ads_slots_freed_check', { ...extraRow, state: 'freed', closed_at: NOW }],
    ['ads_slots_freed_check', { ...extraRow, state: 'freed', freed_at: NOW }],
    ['ads_slots_freed_check', { ...extraRow, freed_at: NOW }],
    ['ads_slots_doubt_check', { state: 'used', tenant_id: T }],
    ['ads_slots_external_id_check', { state: 'used', external_id: '' }],
    ['ads_slots_external_id_check', { state: 'used', external_id: ' 1' }],
    ['ads_slots_external_id_check', { state: 'used', external_id: 'x'.repeat(101) }],
    ['ads_slots_parent_external_id_check', { ...extraRow, parent_external_id: '1 ' }],
    ['ads_slots_currency_check', { ...extraRow, currency: 'eur' }],
    ['ads_slots_time_zone_length', { ...extraRow, time_zone: '' }],
    ['ads_slots_need_check', { ...extraRow, need_minor: -1, need_at: NOW }],
    ['ads_slots_need_check', { ...extraRow, need_minor: 1 }],
    ['ads_slots_left_check', { ...extraRow, left_minor: 1, left_currency: 'EUR' }],
    ['ads_slots_left_check', { ...extraRow, left_minor: -1, left_currency: 'EUR', left_at: NOW }],
    ['ads_slots_left_currency_check', { ...extraRow, left_currency: 'E' }],
    ...[
      { closed_at: NOW },
      { currency: 'EUR' },
      { watch_due_at: NOW },
      { missing_since: NOW },
      { running: 0 },
      { cap_minor: 0 },
      { new_minor: 1 },
      { new_days: { '2027-03-01': 1 } },
    ].map((look): [string, Slot] => [
      'ads_slots_look_check',
      { state: 'held', tenant_id: T, ...look },
    ]),
    ['ads_slots_ended_check', { state: 'used', ended_at: NOW }],
    ['ads_slots_new_days_check', { ...extraRow, new_days: [] }],
    ['ads_slots_new_days_check', { ...extraRow, new_days: { d: 'x'.repeat(16384) } }],
    ['ads_slots_new_minor_check', { ...extraRow, new_minor: -1 }],
    ['ads_slots_running_check', { ...extraRow, running: -1 }],
    ['ads_slots_cap_minor_check', { ...extraRow, cap_minor: -1 }],
  ])('%s refuses %j', async (constraint, row) => {
    await expect(slot(row)).rejects.toMatchObject({ code: CHECK, constraint_name: constraint });
  });

  it('settings: a key has its form, a value at most 256 KiB, a version from 1; an unset key is null', async () => {
    const put = (key: string, value: unknown, version = 1) =>
      failure(
        sql(
          `insert into platform.ads_managed_settings (key, value, version)
           values ($1, $2::text::jsonb, $3)`,
          [key, JSON.stringify(value), version],
        ),
      );
    for (const key of ['', 'Opening', '1a', 'a b', 'a'.repeat(65)]) {
      expect(await put(key, true), key).toBe(CHECK);
    }
    expect(await put('tooLong', 'x'.repeat(262143))).toBe(CHECK);
    expect(await put('zero', 1, 0)).toBe(CHECK);
    // The quotes count: exactly 262144 bytes.
    const list = 'x'.repeat(262142);
    expect(await put('tiktokTradeList', list)).toBe('resolved');
    expect(await api.ads_managed_setting('tiktokTradeList')).toBe(list);
    await setting('opening', { all: false });
    expect(await api.ads_managed_setting('opening')).toEqual({ all: false });
    await setting('nothing', null);
    expect(await api.ads_managed_setting('nothing')).toBeNull();
    expect(await api.ads_managed_setting('slots')).toBeNull();
  });

  it('two slots in doubt, without an id and a tenant, are legal and count', async () => {
    await open('meta');
    await setting('slots', { meta: { active: 3, perWeek: 9 } });
    await slot({ state: 'used' });
    await slot({ state: 'used' });
    const [a, b] = [await tenant(), await tenant()];
    expect(await api.ads_slot_take('meta', a, false, NOW)).toBe('taken');
    expect(await api.ads_slot_take('meta', b, false, NOW)).toBe('wait');
  });
});

describe('ads_slot_take', () => {
  it('is shut without a setting, and unless `all` and the platform are exactly true; it writes nothing then', async () => {
    const t = await tenant();
    const take = (byHand = false) => api.ads_slot_take('google', t, byHand, NOW);
    expect(await take()).toBe('shut');
    for (const value of [
      { all: true },
      { google: true },
      { all: false, google: true },
      { all: true, google: false },
      { all: true, meta: true },
      { all: 'true', google: true },
      ['all', 'google'],
      true,
      null,
    ]) {
      await setting('opening', value);
      expect(await take(), JSON.stringify(value)).toBe('shut');
      expect(await take(true), JSON.stringify(value)).toBe('shut');
    }
    expect(await slots()).toEqual([]);
    await open('google');
    expect(await take()).toBe('taken');
    // Its own place is its own, also when staff shut the platform.
    await setting('opening', { all: false });
    expect(await take()).toBe('taken');
  });

  it.each([
    ['google', 50, 15],
    ['meta', 5, 5],
    ['microsoft', 20, 20],
    ['tiktok', 1000, 100],
    ['linkedin', 1000, 25],
  ])(
    '%s: %i active and %i in 7 days when staff set nothing, or nothing readable',
    async (platform, active, perWeek) => {
      await open(platform);
      const [t, other] = [await tenant(), await tenant()];
      const fill = (n: number, ms: number) =>
        sql(
          `insert into platform.ads_slots (id, platform, state, taken_at, external_id)
         select gen_random_uuid(), $1, 'used', $2, 'old-' || g from generate_series(1, $3::int) g`,
          [platform, at(ms), n],
        );
      const answers = async () => {
        const [a, b] = [
          await api.ads_slot_take(platform, t, false, NOW),
          await api.ads_slot_take(platform, other, false, NOW),
        ];
        await sql('delete from platform.ads_slots');
        return [a, b];
      };
      // One place left of the active ones, then of the week's.
      await fill(active - 1, -8 * DAY);
      expect(await answers()).toEqual(['taken', 'wait']);
      for (const broken of [{ active: '9999', perWeek: -1 }, { active: 1.5 }, 'x', null]) {
        await setting('slots', { [platform]: broken });
        await fill(perWeek - 1, -DAY);
        expect(await answers(), JSON.stringify(broken)).toEqual(['taken', 'wait']);
      }
    },
  );

  it('counts the last 7 days to the instant, and a limit of 0 gives nothing', async () => {
    await open('meta');
    await setting('slots', { meta: { active: 100, perWeek: 1 } });
    const t = await tenant();
    await taken(1, 'meta', 0);
    expect(await api.ads_slot_take('meta', t, false, at(7 * DAY - 1))).toBe('wait');
    expect(await api.ads_slot_take('meta', t, false, at(7 * DAY))).toBe('taken');
    await setting('slots', { meta: { active: 0 } });
    expect(await api.ads_slot_take('meta', await tenant(), false, at(60 * DAY))).toBe('wait');
  });

  it('50 callers on 8 connections for the last place: exactly one gets it', async () => {
    await open('meta');
    await taken(4, 'meta', -30 * DAY);
    const tenants = await Promise.all(Array.from({ length: 50 }, () => tenant()));
    const answers = await atOnce(50, (i, c) => takeOn(c, 'meta', tenants[i] as string));
    expect(answers.filter((a) => a === 'taken')).toHaveLength(1);
    expect(answers.filter((a) => a === 'wait')).toHaveLength(49);
    const held = (await slots()).filter((s) => s.state === 'held');
    expect(held.map((s) => s.tenant_id)).toEqual([tenants[answers.indexOf('taken')]]);
  });

  it.each([
    ['commit', 'wait'],
    ['rollback', 'taken'],
  ])(
    'a caller that meets an open take of the last place waits for its %s, then is answered %s',
    async (end, expected) => {
      await open('meta');
      await setting('slots', { meta: { active: 1, perWeek: 9 } });
      const [a, b] = [await tenant(), await tenant()];
      const [first, second] = [connect('client'), connect('client')];
      const [me] = await second.unsafe('select pg_backend_pid() as pid');
      await first.unsafe('begin');
      expect(await takeOn(first, 'meta', a)).toBe('taken');
      const answer = takeOn(second, 'meta', b);
      await expect
        .poll(async () =>
          sql(`select locktype from pg_locks where pid = $1 and not granted`, [me?.pid]),
        )
        .toEqual([{ locktype: 'advisory' }]);
      await first.unsafe(end);
      expect(await answer).toBe(expected);
    },
  );

  it('a take that meets the closing of its tenant waits for it and is refused; the closing waits for an open take', async () => {
    await open('meta');
    const [a, b] = [await tenant(), await tenant()];
    const [first, second] = [connect('admin'), connect('client')];
    const pid = async (c: postgres.Sql) =>
      Number((await c.unsafe('select pg_backend_pid() as pid'))[0]?.pid);
    const [closer, taker] = [await pid(first), await pid(second)];
    const waits = (who: number, holder: number) =>
      expect
        .poll(async () => (await sql('select pg_blocking_pids($1) as p', [who]))[0]?.p)
        .toEqual([holder]);
    const close = (t: string) =>
      first.unsafe(`update platform.tenants set status = 'closed' where id = $1`, [t]);
    await first.unsafe('begin');
    await close(a);
    const refused = takeOn(second, 'meta', a).catch((e: Error) => e.message);
    await waits(taker, closer);
    await first.unsafe('commit');
    expect(await refused).toBe('TENANT_NOT_FOUND');
    expect(await slots(a)).toEqual([]);

    await second.unsafe('begin');
    expect(await takeOn(second, 'meta', b)).toBe('taken');
    const closing = close(b).execute();
    await waits(closer, taker);
    await second.unsafe('commit');
    await closing;
    expect(await only(b)).toMatchObject({ state: 'held' });
  });

  it('refuses a transaction whose snapshot could be older than the lock', async () => {
    await open('meta');
    const t = await tenant();
    const c = connect('client');
    for (const level of ['repeatable read', 'serializable']) {
      await c.unsafe(`begin isolation level ${level}`);
      expect(await failure(takeOn(c, 'meta', t)), level).toBe('25000');
      await c.unsafe('rollback');
    }
    expect(await slots()).toEqual([]);
  });

  it.each([
    ['active', { active: 2, perWeek: 9 }, -30 * DAY],
    ['perWeek', { active: 9, perWeek: 2 }, -HOUR],
  ])(
    'the oldest comes first when %s is the lower limit, in whatever order they ask',
    async (_limit, limits, ms) => {
      await open('meta');
      await setting('slots', { meta: limits });
      await taken(2, 'meta', ms);
      const [a, b, c] = [await tenant(), await tenant(), await tenant()];
      const take = (t: string, h: number) => api.ads_slot_take('meta', t, false, at(h * HOUR));
      expect([await take(a, 0), await take(b, 1), await take(c, 2)]).toEqual([
        'wait',
        'wait',
        'wait',
      ]);
      // One more place: only the oldest gets it, though the others ask first.
      await setting('slots', { meta: { active: limits.active + 1, perWeek: limits.perWeek + 1 } });
      expect([await take(c, 3), await take(b, 3)]).toEqual(['wait', 'wait']);
      expect(await take(a, 3)).toBe('taken');
      expect([await take(c, 4), await take(b, 4)]).toEqual(['wait', 'wait']);
      expect(await take(a, 4)).toBe('taken');
      // Room for two: both get one, the younger first.
      await setting('slots', { meta: { active: limits.active + 3, perWeek: limits.perWeek + 3 } });
      expect([await take(c, 5), await take(b, 5)]).toEqual(['taken', 'taken']);
    },
  );

  it('a tenant that stopped asking 37 hours ago holds nobody up, and keeps its place in the queue', async () => {
    await open('meta');
    await setting('slots', { meta: { active: 1, perWeek: 9 } });
    await taken(1, 'meta', -30 * DAY);
    const [old, young] = [await tenant(), await tenant()];
    const take = (t: string, ms: number) => api.ads_slot_take('meta', t, false, at(ms));
    expect(await take(old, 0)).toBe('wait');
    expect(await take(young, HOUR)).toBe('wait');
    await setting('slots', { meta: { active: 2, perWeek: 9 } });
    expect(await take(young, 35 * HOUR)).toBe('wait');
    expect(await take(young, 37 * HOUR)).toBe('taken');
    expect(await take(old, 38 * HOUR)).toBe('wait');
    const row = await only(old);
    expect([iso(row.asked_at), iso(row.seen_at)]).toEqual([NOW, at(38 * HOUR)]);
  });

  it('by_hand passes both limits, the queue and nothing else; the place counts', async () => {
    await open('meta');
    await setting('slots', { meta: { active: 1, perWeek: 1 } });
    await taken(1, 'meta', 0);
    const [first, hand] = [await tenant(), await tenant()];
    expect(await api.ads_slot_take('meta', first, false, NOW)).toBe('wait');
    expect(await api.ads_slot_take('meta', hand, true, NOW)).toBe('taken');
    expect(await only(hand)).toMatchObject({ state: 'held', by_hand: true });
    await setting('slots', { meta: { active: 2, perWeek: 9 } });
    expect(await api.ads_slot_take('meta', first, false, NOW)).toBe('wait');
    // Staff make the account the machine held the place for: the place is theirs now, once.
    await setting('slots', { meta: { active: 3, perWeek: 9 } });
    expect(await api.ads_slot_take('meta', first, false, NOW)).toBe('taken');
    const held = await only(first);
    expect(held.by_hand).toBe(false);
    expect(await api.ads_slot_take('meta', first, true, at(HOUR))).toBe('taken');
    expect(await only(first)).toEqual({ ...held, by_hand: true });
  });

  it('a place given back is taken again by whoever asks; Google’s freed slot counts no more, Meta’s does', async () => {
    await open('google', 'meta');
    const one = { active: 1, perWeek: 9 };
    await setting('slots', { google: one, meta: one });
    const [a, b] = [await tenant(), await tenant()];
    for (const [platform, after] of [
      ['google', 'taken'],
      ['meta', 'wait'],
    ] as const) {
      const take = (t: string, h = 0) => api.ads_slot_take(platform, t, false, at(h * HOUR));
      // Held, never an account: the row goes, and the next one gets the place.
      expect([await take(a), await take(b)]).toEqual(['taken', 'wait']);
      await api.ads_slot_free(platform, a, at(HOUR));
      expect((await slots(a)).filter((s) => s.platform === platform)).toEqual([]);
      expect(await take(b, 1)).toBe('taken');
      // With an account: freed.
      expect(await used(platform, b, `${platform}-1`)).toBe(true);
      await api.ads_slot_free(platform, b, at(2 * HOUR));
      expect(await take(a, 2), platform).toBe(after);
      // The tenant that left asks again: a new place, behind the other.
      expect(await take(b, 3)).toBe('wait');
    }
    expect((await slots(b)).map((s) => s.state).sort()).toEqual([
      'freed',
      'freed',
      'waiting',
      'waiting',
    ]);
  });

  it('an unknown or closed tenant: TENANT_NOT_FOUND; an unknown platform and a null are refused', async () => {
    await open('meta');
    const t = await tenant();
    for (const id of [newId(), await tenant('closed'), null as never]) {
      expect(await failure(api.ads_slot_take('meta', id, false, NOW))).toBe('TENANT_NOT_FOUND');
    }
    expect(await failure(api.ads_slot_take('other', t, false, NOW))).toBe(CHECK);
    expect(await failure(api.ads_slot_take('meta', t, false, null as never))).toBe(NULL_REFUSED);
    expect(await failure(api.ads_slot_take('meta', t, null as never, NOW))).toBe(NULL_REFUSED);
    expect(await failure(api.ads_slot_take(null as never, t, false, NOW))).toBe(NULL_REFUSED);
    expect(await slots()).toEqual([]);
  });

  it('M6-2: a hundred calls of one tenant give it one place', async () => {
    const attack = managedCase('M6-2');
    await open('meta');
    const [t1, t2] = [await tenant(), await tenant()];
    const answers = await atOnce(100, (_i, c) => takeOn(c, 'meta', t1));
    expect(new Set(answers), attack.title).toEqual(new Set(['taken']));
    expect(await only(t1)).toMatchObject({ state: 'held' });
    expect(await api.ads_slot_take('meta', t2, false, at(1000))).toBe('taken');
    expect((await slots()).filter((s) => ['held', 'used'].includes(String(s.state)))).toHaveLength(
      2,
    );
  });

  it('M6-3: asking every minute does not get a tenant ahead of one that asked before', async () => {
    const attack = managedCase('M6-3');
    await open('meta');
    await setting('slots', { meta: { active: 20, perWeek: 1 } });
    await slot({ state: 'used', external_id: 'last', taken_at: '2027-02-23T09:59:30.000Z' });
    const [t1, t2] = [await tenant(), await tenant()];
    const c = connect('client');
    const everyMinute = async (from: string, to: string) => {
      const rows = await c.unsafe(
        `select platform_api.ads_slot_take('meta', $1::uuid, false, m) as a
           from generate_series($2::timestamptz, $3::timestamptz, '1 minute') m`,
        [t1, from, to],
      );
      return [...new Set(rows.map((r) => String(r.a)))];
    };
    const T2_FIRST = '2027-03-01T09:00:00.000Z';
    expect(await api.ads_slot_take('meta', t2, false, T2_FIRST)).toBe('wait');
    expect(await everyMinute('2027-03-01T09:30:00.000Z', '2027-03-01T21:00:00.000Z')).toEqual([
      'wait',
    ]);
    expect(await api.ads_slot_take('meta', t2, false, '2027-03-01T21:00:00.000Z')).toBe('wait');
    expect(await everyMinute('2027-03-01T21:01:00.000Z', '2027-03-02T10:00:00.000Z')).toEqual([
      'wait',
    ]);
    expect(iso((await only(t1)).asked_at), attack.title).toBe('2027-03-01T09:30:00.000Z');
    expect(await api.ads_slot_take('meta', t2, false, '2027-03-02T10:00:00.000Z')).toBe('taken');
  });
});

describe('ads_slot_used', () => {
  it('records the account in a held place; the same id again fills what was null and changes nothing else', async () => {
    const t = await tenant();
    await slot({ platform: 'microsoft', tenant_id: t });
    const held = await only(t);
    expect(await used('microsoft', t, '1234', at(HOUR))).toBe(true);
    const first = { ...held, state: 'used', external_id: '1234' };
    expect(await only(t)).toEqual(first);
    const fill = (parent: string | null, currency: string | null, zone: string | null) =>
      api.ads_slot_used('microsoft', t, '1234', parent, currency, zone, at(2 * HOUR));
    expect(await fill('parent-1', null, null)).toBe(true);
    expect(await only(t)).toEqual({ ...first, parent_external_id: 'parent-1' });
    expect(await fill('parent-2', 'EUR', 'Europe/Berlin')).toBe(true);
    const full = {
      ...first,
      parent_external_id: 'parent-1',
      currency: 'EUR',
      time_zone: 'Europe/Berlin',
    };
    expect(await only(t)).toEqual(full);
    expect(await fill(null, 'USD', 'UTC')).toBe(true);
    expect(await only(t)).toEqual(full);
    expect(full).toMatchObject({ closed_at: null, freed_at: null });
  });

  it('false, and nothing written, without a place: none, waiting, given back, unknown tenant; a closed tenant’s account is still recorded', async () => {
    const [none, waits, left, closed] = [
      await tenant(),
      await tenant(),
      await tenant(),
      await tenant('closed'),
    ];
    await slot({ tenant_id: waits, state: 'waiting', taken_at: null });
    await slot({
      tenant_id: left,
      state: 'freed',
      external_id: 'l',
      freed_at: NOW,
      closed_at: NOW,
    });
    await slot({ tenant_id: closed });
    const before = await slots();
    for (const t of [none, waits, left, newId()]) expect(await used('meta', t, 'new')).toBe(false);
    expect(await used('meta', left, 'l')).toBe(false);
    expect(await used('google', closed, 'new')).toBe(false);
    expect(await slots()).toEqual(before);
    expect(await used('meta', closed, 'new')).toBe(true);
    expect(await failure(used('meta', none, null as never))).toBe(NULL_REFUSED);
    expect(await failure(used('meta', none, 'x', null as never))).toBe(NULL_REFUSED);
  });

  it.each(WRONG)(
    'refuses %s in the same words with an account, with a place and with none, and tells nothing of the row',
    async (_what, values) => {
      const [has, held, none] = [await tenant(), await tenant(), await tenant()];
      const row = {
        state: 'used',
        external_id: 'account-of-has',
        need_minor: 77_123,
        need_at: NOW,
      };
      const id = await slot({ tenant_id: has, ...row });
      await slot({ tenant_id: held });
      const before = await slots();
      const call = (t: string, own?: string) => {
        const [external, parent, currency, zone] = values as [string, ...(string | null)[]];
        return api.ads_slot_used(
          'meta',
          t,
          own && external === 'new' ? own : external,
          parent ?? null,
          currency ?? null,
          zone ?? null,
          NOW,
        );
      };
      const errors = [
        await said(call(has, 'account-of-has')),
        await said(call(held)),
        await said(call(none)),
        await said(call(newId())),
      ];
      const [first] = errors as [unknown[]];
      expect(first[0]).toBe(CHECK);
      for (const error of errors) expect(error).toEqual(first);
      const text = first.join('\n');
      for (const word of ['Failing row', id, has, 'account-of-has', '77123', 'ads_slots']) {
        expect(text).not.toContain(word);
      }
      expect(await slots()).toEqual(before);
    },
  );

  it('takes the longest values that are right', async () => {
    const t = await tenant();
    await slot({ tenant_id: t });
    expect(await api.ads_slot_used('meta', t, ...LONGEST, NOW)).toBe(true);
    const [external_id, parent_external_id, currency, time_zone] = LONGEST;
    expect(await only(t)).toMatchObject({ external_id, parent_external_id, currency, time_zone });
  });

  it('refuses an id that any other slot has: used, held, freed, without a tenant; on another platform it is another id', async () => {
    const [t, other] = [await tenant(), await tenant()];
    await slot({ tenant_id: t });
    await slot({ tenant_id: other, state: 'used', external_id: 'u' });
    await slot({
      tenant_id: other,
      state: 'freed',
      external_id: 'f',
      freed_at: NOW,
      closed_at: NOW,
    });
    await slot({ tenant_id: await tenant(), external_id: 'h' });
    await slot({ state: 'used', external_id: 'gone', asked_at: NOW });
    await slot({ platform: 'google', state: 'used', external_id: 'elsewhere' });
    const before = await slots();
    for (const id of ['u', 'f', 'h', 'gone']) expect(await used('meta', t, id), id).toBe(false);
    expect(await slots()).toEqual(before);
    expect(await used('meta', t, 'elsewhere')).toBe(true);
  });

  it('of two tenants that name one id at the same moment one gets it', async () => {
    const [a, b] = [await tenant(), await tenant()];
    await slot({ tenant_id: a });
    await slot({ tenant_id: b });
    const [first, second] = [connect('client'), connect('client')];
    const call = async (c: postgres.Sql, t: string) =>
      (
        await c.unsafe(
          `select platform_api.ads_slot_used('meta', $1::uuid, 'one', null, null, null,
             $2::timestamptz) as r, pg_backend_pid() as pid`,
          [t, NOW],
        )
      )[0]?.r;
    const [me] = await second.unsafe('select pg_backend_pid() as pid');
    await first.unsafe('begin');
    expect(await call(first, a)).toBe(true);
    const late = call(second, b);
    await expect
      .poll(async () =>
        sql('select 1 as n from pg_locks where pid = $1 and not granted', [me?.pid]),
      )
      .toHaveLength(1);
    await first.unsafe('commit');
    expect(await late).toBe(false);
    expect(await only(b)).toMatchObject({ state: 'held', external_id: null });
  });

  it('M1-9: a tenant without a place neither frees nor uses the place of another', async () => {
    const attack = managedCase('M1-9');
    const [t1, t2] = [await tenant(), await tenant()];
    await slot({ tenant_id: t2, taken_at: '2027-03-01T09:00:00.000Z' });
    const before = await slots();
    await api.ads_slot_free('meta', t1, NOW);
    expect(await used('meta', t1, '100000000000111'), attack.title).toBe(false);
    expect(await slots()).toEqual(before);
    expect(before[0]).toMatchObject({ state: 'held', external_id: null, tenant_id: t2 });
  });

  it('M1-17: a second account id for one place does not set the first one free', async () => {
    const attack = managedCase('M1-17');
    const [t1, t2] = [await tenant(), await tenant()];
    await slot({ platform: 'google', tenant_id: t1, state: 'used', external_id: '1111111111' });
    await slot({ platform: 'google', tenant_id: t2 });
    const before = await slots();
    expect(await used('google', t1, '1111111111', NOW)).toBe(true);
    expect(await used('google', t1, '3333333333', at(60_000))).toBe(false);
    expect(await used('google', t2, '1111111111', at(120_000)), attack.title).toBe(false);
    expect(await slots()).toEqual(before);
  });
});

describe('ads_slot_extra', () => {
  it('blocks a new id for all, closed at once; the same id again: true, one row, unchanged', async () => {
    const t = await tenant();
    await slot({ tenant_id: t });
    const call = (now: string) => api.ads_slot_extra('meta', 'second', 'parent', 'EUR', 'UTC', now);
    expect(await call(NOW)).toBe(true);
    const after = await slots();
    const [row] = after.filter((s) => s.external_id === 'second');
    expect(row).toMatchObject({
      state: 'used',
      tenant_id: null,
      asked_at: null,
      by_hand: false,
      parent_external_id: 'parent',
      currency: 'EUR',
      time_zone: 'UTC',
    });
    expect([iso(row?.closed_at), iso(row?.taken_at)]).toEqual([NOW, NOW]);
    expect(await call(at(DAY))).toBe(true);
    expect(await extra('meta', 'second')).toBe(true);
    expect(await slots()).toEqual(after);
    expect(await used('meta', t, 'second')).toBe(false);
  });

  it.each<[string, Slot]>([
    ['used', { state: 'used' }],
    ['freed', { state: 'freed', freed_at: NOW, closed_at: NOW }],
    ['held', { state: 'held' }],
    ['of a deleted tenant', { state: 'used', tenant_id: null, asked_at: NOW, closed_at: NOW }],
  ])(
    'false for an id whose slot is %s, and every column of it is as before',
    async (_what, row) => {
      await slot({ tenant_id: await tenant(), external_id: 'taken', ...row });
      const before = await slots();
      expect(await api.ads_slot_extra('meta', 'taken', 'p', 'EUR', 'UTC', at(DAY))).toBe(false);
      expect(await slots()).toEqual(before);
    },
  );

  it('refuses a null and an unknown platform', async () => {
    expect(await failure(extra('meta', null as never))).toBe(NULL_REFUSED);
    expect(await failure(extra('meta', 'x', null as never))).toBe(NULL_REFUSED);
    expect(await failure(extra('other', 'x'))).toBe(CHECK);
    for (const platform of ['other', null as never]) {
      expect((await said(extra(platform, 'x'))).join('\n')).not.toContain('Failing row');
    }
    expect(await failure(extra(null as never, 'x'))).toBe(NULL_REFUSED);
    expect(await slots()).toEqual([]);
  });

  it.each(WRONG)('refuses %s and prints no row', async (_what, values) => {
    const [external, ...rest] = values as [string, string | null, string | null, string | null];
    const error = await said(api.ads_slot_extra('meta', external, ...rest, NOW));
    expect(error[0]).toBe(CHECK);
    expect(error.join('\n')).not.toMatch(/Failing row|ads_slots/);
    expect(await slots()).toEqual([]);
  });

  it('takes the longest values that are right', async () => {
    expect(await api.ads_slot_extra('meta', ...LONGEST, NOW)).toBe(true);
    expect(await slots()).toMatchObject([{ external_id: LONGEST[0], time_zone: LONGEST[3] }]);
  });
});

describe('ads_slot_free and ads_slots_waiting', () => {
  it('a used place becomes freed and closed at that instant, which never moves; its id stays blocked', async () => {
    const [t, other] = [await tenant(), await tenant()];
    await slot({ tenant_id: t, state: 'used', external_id: 'a' });
    await slot({ tenant_id: other });
    const [before, ofOther] = [await only(t), await only(other)];
    await api.ads_slot_free('google', t, NOW);
    await api.ads_slot_free('meta', newId(), NOW);
    expect(await only(t)).toEqual(before);
    await api.ads_slot_free('meta', t, at(HOUR));
    const freed = await only(t);
    expect([iso(freed.closed_at), iso(freed.freed_at)]).toEqual([at(HOUR), at(HOUR)]);
    expect(freed).toEqual({
      ...before,
      state: 'freed',
      closed_at: freed.closed_at,
      freed_at: freed.freed_at,
    });
    await api.ads_slot_free('meta', t, at(DAY));
    expect(await only(t)).toEqual(freed);
    expect(await used('meta', other, 'a')).toBe(false);
    expect(await only(other)).toEqual(ofOther);
    expect(await failure(api.ads_slot_free('meta', t, null as never))).toBe(NULL_REFUSED);
  });

  it('keeps a `closed_at` that is there, and the row of a held place that has an id; works for a closed tenant', async () => {
    const [a, b] = [await tenant('closed'), await tenant()];
    await slot({ tenant_id: a, state: 'used', external_id: 'a', closed_at: at(-DAY) });
    await slot({ tenant_id: b, external_id: 'b' });
    await api.ads_slot_free('meta', a, NOW);
    await api.ads_slot_free('meta', b, NOW);
    const [ofA, ofB] = [await only(a), await only(b)];
    expect([ofA.state, iso(ofA.closed_at), iso(ofA.freed_at)]).toEqual(['freed', at(-DAY), NOW]);
    expect([ofB.state, ofB.external_id, iso(ofB.closed_at)]).toEqual(['freed', 'b', NOW]);
  });

  it('a place that is taken while an earlier one is given back stays: the giving back neither fails nor frees it', async () => {
    await open('meta');
    const t = await tenant();
    await slot({ tenant_id: t });
    const [first, second] = [connect('client'), connect('client')];
    const free = (c: postgres.Sql) =>
      c.unsafe(`select platform_api.ads_slot_free('meta', $1::uuid, $2::timestamptz)`, [t, NOW]);
    const [me] = await second.unsafe('select pg_backend_pid() as pid');
    await first.unsafe('begin');
    await free(first);
    expect(await takeOn(first, 'meta', t, at(HOUR))).toBe('taken');
    const late = failure(free(second).execute());
    await expect
      .poll(async () =>
        sql('select 1 as n from pg_locks where pid = $1 and not granted', [me?.pid]),
      )
      .toHaveLength(1);
    await first.unsafe('commit');
    expect(await late).toBe('resolved');
    const row = await only(t);
    expect([row.state, iso(row.taken_at), row.freed_at]).toEqual(['held', at(HOUR), null]);
  });

  it('the number leaves out who stopped asking and other platforms, and counts a held place after a day', async () => {
    await slot({ tenant_id: await tenant(), state: 'waiting', taken_at: null });
    await slot({ tenant_id: await tenant() });
    await slot({ platform: 'google', tenant_id: await tenant(), state: 'waiting', taken_at: null });
    await slot({ state: 'used', external_id: 'x' });
    const waiting = (h: number) => api.ads_slots_waiting('meta', at(h * HOUR));
    // Waiting only; not yet the held one; both; the waiting one stopped asking.
    expect([await waiting(0), await waiting(23), await waiting(25), await waiting(37)]).toEqual([
      1, 1, 2, 1,
    ]);
    expect(await api.ads_slots_waiting('linkedin', NOW)).toBe(0);
    expect(await failure(api.ads_slots_waiting('meta', null as never))).toBe(NULL_REFUSED);
  });
});
