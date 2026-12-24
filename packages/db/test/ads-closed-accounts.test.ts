// Accounts that no tenant's job looks after any more (TADMS05c, autobuild/SPEC.md Q41.1202,
// Q41.1253; points 23 to 25 and 28 of autobuild/steps/TADM-contract.md section 6): platform migration
// 4126, its functions called as erp_client in a scratch database of its own; every test starts with
// empty tables. Time is `p_now`, given and moved; only `billing_advance` reads the database's clock.
import type postgres from 'postgres';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { managedCase } from '../../server/test/advertising/managed/attacks/cases.ts';
import type { AdsWatchSeen, PlatformApi } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from './dated/scratch.ts';

const CHECK = '23514';
const NULL_REFUSED = '22004';
const NOW = '2027-03-01T10:00:00.000Z';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** An instant `ms` after `from`. */
const after = (from: string, ms: number): string => new Date(Date.parse(from) + ms).toISOString();
const at = (ms: number): string => after(NOW, ms);

type Row = Record<string, unknown>;
const scratch = scratchDatabases('erp_ads_closed_');
let db: ScratchDb;
let owner: postgres.Sql;
let client: postgres.Sql;
let api: PlatformApi;
const sql = async (text: string, params: unknown[] = []): Promise<Row[]> => [
  ...(await owner.unsafe(text, params as never[])),
];

beforeAll(async () => {
  db = await scratch.createMigrated();
  owner = db.connect('migrator');
  client = db.connect('client');
  api = platformApi('client', db.env);
  await sql(
    `insert into platform.databases (id, region) values ('main', 'eu') on conflict do nothing`,
  );
  await sql(
    `insert into platform.plans (key, name) values ('look', 'Look') on conflict do nothing`,
  );
}, SCRATCH_TIMEOUT_MS);
beforeEach(async () => {
  for (const table of ['ads_slots', 'ads_tasks', 'tenant_billing']) {
    await sql(`delete from platform.${table}`);
  }
});

/** A tenant; closed ones since `closedAt`. */
const tenant = async (closedAt: string | null = null): Promise<string> => {
  const id = newId();
  await sql(
    `insert into platform.tenants
       (id, name, subdomain, status, region, database_id, plan_key, closed_at)
     values ($1, 'Look', $2, $3, 'eu', 'main', 'look', $4::text::timestamptz)`,
    [id, `s${id.replaceAll('-', '').slice(-16)}`, closedAt ? 'closed' : 'active', closedAt],
  );
  return id;
};
/** Writes a slot at google as staff may; what is not given is an account in use for 90 days. */
const slot = async (over: Row): Promise<string> => {
  const id = newId();
  const row: Row = { id, platform: 'google', state: 'used', taken_at: at(-90 * DAY), new_days: {} };
  row.new_minor = 0;
  if (over.tenant_id) Object.assign(row, { asked_at: row.taken_at, seen_at: row.taken_at });
  Object.assign(row, over);
  const cols = Object.keys(row).join(', ');
  await sql(
    `insert into platform.ads_slots (${cols})
     select ${cols} from jsonb_populate_record(null::platform.ads_slots, $1::text::jsonb)`,
    [JSON.stringify(row)],
  );
  return id;
};
/** The slot of an account as it stands, its instants as ISO text. */
const row = async (externalId: string): Promise<Row> => {
  const [found] = await sql(
    'select to_jsonb(x) as r from platform.ads_slots x where x.external_id = $1',
    [externalId],
  );
  return Object.fromEntries(
    Object.entries((found?.r ?? {}) as Row).map(([k, v]) => [
      k,
      /_(at|since)$/.test(k) && v !== null ? new Date(String(v)).toISOString() : v,
    ]),
  );
};
const slots = () => sql('select to_jsonb(x) as r from platform.ads_slots x order by x.id');
const tasks = () =>
  sql(
    `select t.subject, t.state, t.count, t.tenant_id, t.platform, t."for", t.params
       from platform.ads_tasks t where t.code = 'close_by_hand' order by t.subject, t.opened_at`,
  );
const NOTHING: AdsWatchSeen = {
  ok: false,
  newDays: null,
  running: null,
  usable: null,
  capMinor: null,
  closeOk: false,
  gone: false,
  parentExternalId: null,
  currency: null,
  timeZone: null,
};
/** A whole reading in which nothing runs and nothing was spent. */
const QUIET: AdsWatchSeen = { ...NOTHING, ok: true, newDays: {}, running: 0, usable: true };
const note = (id: string, now: string, seen: Partial<AdsWatchSeen>, base = QUIET) =>
  api.ads_watch_note(id, now, { ...base, ...seen });
/** Every account the platform's job is given at this moment, in the order it gets them. */
const drain = async (now: string, platform = 'google'): Promise<string[]> => {
  const out: string[] = [];
  for (let w = await api.ads_watch_next(platform, now); w; ) {
    out.push(w.externalId);
    w = await api.ads_watch_next(platform, now);
  }
  return out;
};
const failure = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'resolved',
    (e: { code?: unknown }) => String(e.code ?? e),
  );
/** Closes a tenant whose trial is over by the real `billing_advance`; when it closed it. */
const closeByBilling = async (id: string): Promise<string> => {
  await sql(
    `insert into platform.tenant_billing (tenant_id, trial_ends_at)
     values ($1, now() - interval '40 days')`,
    [id],
  );
  const closed = [...(await client.unsafe('select * from platform_api.billing_advance(1000)'))];
  expect(closed).toEqual([{ tenant_id: id, from_state: 'active', to_state: 'closed' }]);
  const [t] = await sql('select status, closed_at from platform.tenants where id = $1', [id]);
  expect(t).toEqual({ status: 'closed', closed_at: expect.any(Date) });
  return new Date(t?.closed_at as Date).toISOString();
};

describe('the rights', () => {
  it('the functions are definer with pg_temp last and granted by name; ads_closed_accounts and the view are closed to erp_client', async () => {
    const functions = await sql(
      `select p.proname::text as name, p.prosecdef as definer,
              array_to_string(p.proconfig, ';') as config,
              has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
              has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin,
              coalesce((select bool_or(a.grantee = 0) from aclexplode(p.proacl) a), true) as public
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname in ('ads_watch_next', 'ads_watch_note',
          'ads_slot_closed', 'ads_closed_accounts') order by 1`,
    );
    const config = 'search_path=pg_catalog, platform, pg_temp';
    const want = (name: string, byClient: boolean) => ({
      name,
      definer: true,
      config,
      client: byClient,
      admin: true,
      public: false,
    });
    expect(functions).toEqual([
      want('ads_closed_accounts', false),
      want('ads_slot_closed', true),
      want('ads_watch_next', true),
      want('ads_watch_note', true),
    ]);
    expect(await failure(api.ads_closed_accounts())).toBe('42501');
    const admin = db.connect('admin');
    for (const c of [client, admin]) {
      expect(await failure(c.unsafe('select 1 from platform.ads_slots_watched'))).toBe('42501');
    }
  });

  it('refuses null, an unknown platform and a reading that calls itself whole without its days or its list', async () => {
    const id = await slot({ external_id: 'a', closed_at: at(-DAY) });
    const before = await slots();
    const noted = (args: string) =>
      `ads_watch_note('${id}', now(), ${args}, null, null, false, false, null, null, null)`;
    for (const [text, code] of [
      ['ads_watch_next(null, now())', NULL_REFUSED],
      [`ads_watch_next('google', null)`, NULL_REFUSED],
      [`ads_watch_next('other', now())`, CHECK],
      [`ads_slot_closed('google', gen_random_uuid(), 'a', null)`, NULL_REFUSED],
      [
        `ads_watch_note(null, now(), false, null, null, null, null, null, null, null, null, null)`,
        NULL_REFUSED,
      ],
      [
        `ads_watch_note('${id}', null, false, null, null, null, null, null, null, null, null, null)`,
        NULL_REFUSED,
      ],
      [noted(`null, '{}', 0`), NULL_REFUSED],
      [noted('true, null, 0'), NULL_REFUSED],
      [noted(`true, '{}', null`), NULL_REFUSED],
      ...[
        '[]',
        '7',
        'null',
        '{"2027-3-1": 1}',
        '{"2027-13-01": 1}',
        '{"2027-03-01x": 1}',
        '{"2027-03-01": -1}',
        '{"2027-03-01": 1.5}',
        '{"2027-03-01": "1"}',
        '{"2027-03-01": null}',
        '{"2027-03-01": 1234567890123456}',
      ].map((days) => [noted(`true, '${days}', 0`), CHECK]),
      [noted(`true, '{}', -1`), CHECK],
    ] as [string, string][]) {
      expect(await failure(client.unsafe(`select platform_api.${text}`)), text).toBe(code);
    }
    expect(await slots()).toEqual(before);
    expect(await tasks()).toEqual([]);
  });
});

describe('which accounts are watched', () => {
  it('the closed account of an open tenant (given back, forced, a second one) and that of a deleted tenant; never an open one, also not beside a closed one on another platform', async () => {
    const [a, b, c, gone] = [await tenant(), await tenant(), await tenant(), await tenant()];
    const used = async (platform: string, tenantId: string, externalId: string) => {
      await slot({ platform, tenant_id: tenantId, state: 'held' });
      expect(await api.ads_slot_used(platform, tenantId, externalId, null, null, null, NOW)).toBe(
        true,
      );
    };
    await used('google', a, 'back');
    await used('meta', a, 'a-open');
    await used('google', b, 'forced');
    await used('google', c, 'c-open');
    await used('meta', c, 'c-back');
    await used('google', gone, 'deleted');
    expect([await drain(at(DAY)), await drain(at(DAY), 'meta')]).toEqual([[], []]);

    await api.ads_slot_free('google', a, NOW);
    expect(await api.ads_slot_closed('google', b, 'forced', at(1000))).toBe(true);
    expect(await api.ads_slot_extra('google', 'second', null, null, null, at(2000))).toBe(true);
    // What `deleteTenant` writes.
    await sql(
      `update platform.ads_slots set tenant_id = null, closed_at = coalesce(closed_at, $2)
        where tenant_id = $1`,
      [gone, at(3000)],
    );
    await api.ads_slot_free('meta', c, NOW);
    expect(await drain(at(DAY))).toEqual(['back', 'forced', 'second', 'deleted']);
    expect(await drain(at(DAY), 'meta')).toEqual(['c-back']);
    // Leased now, for an hour.
    expect(await drain(at(DAY + HOUR - 1))).toEqual([]);
    expect(await drain(at(DAY + HOUR))).toHaveLength(4);
    for (const id of ['a-open', 'c-open']) {
      expect(await row(id), id).toMatchObject({ read_at: null, watch_since: null });
    }
  });

  it('never a place that waits or is held, one without an account id, or one whose look has ended, though the tenant is closed', async () => {
    const closed = () => tenant(at(-DAY));
    const asked = { asked_at: at(-DAY), seen_at: at(-DAY) };
    await slot({ tenant_id: await closed(), state: 'waiting', taken_at: null, ...asked });
    await slot({ tenant_id: await closed(), state: 'held' });
    await slot({ tenant_id: await closed(), state: 'held', external_id: 'held' });
    await slot({ external_id: null, closed_at: at(-DAY) });
    const over = { closed_at: at(-9 * DAY), ended_at: at(-DAY) };
    await slot({ tenant_id: await closed(), external_id: 'ended', ...over });
    expect(await drain(NOW)).toEqual([]);
    expect(await platformApi('admin', db.env).ads_closed_accounts()).toEqual([]);
  });

  it('the account of a tenant that billing closed, without closed_at for 30 days and with the tenant’s from then on', async () => {
    const t = await tenant();
    await slot({ tenant_id: t, external_id: 'trial' });
    expect(await drain(new Date().toISOString())).toEqual([]);
    const closedAt = await closeByBilling(t);
    const day29 = after(closedAt, 30 * DAY - 1);
    expect(await api.ads_watch_next('google', day29)).toMatchObject({
      externalId: 'trial',
      closed: false,
      closedAt: null,
      watchFrom: after(closedAt, DAY).slice(0, 10),
    });
    expect((await row('trial')).closed_at).toBeNull();
    // Noted in the meantime, it is due again; now its time of grace is over.
    await note(String((await row('trial')).id), day29, { running: 1 });
    expect(await api.ads_watch_next('google', after(closedAt, 30 * DAY + HOUR))).toMatchObject({
      closed: true,
      closedAt,
      watchFrom: after(closedAt, DAY).slice(0, 10),
    });
    expect(await row('trial')).toMatchObject({ closed_at: closedAt, tenant_id: t });
  });

  it('by the billing state alone, and by the status alone, since what is known of the closing', async () => {
    const [state, status, none] = [await tenant(), await tenant(at(-DAY)), await tenant(at(-DAY))];
    await sql(
      `insert into platform.tenant_billing (tenant_id, state, state_since, trial_ends_at)
       values ($1, 'closed', $2, now() - interval '40 days')`,
      [state, at(-5 * DAY)],
    );
    await sql('update platform.tenants set closed_at = null where id = $1', [none]);
    await slot({ tenant_id: state, external_id: 'state' });
    await slot({ tenant_id: status, external_id: 'status' });
    await slot({ tenant_id: none, external_id: 'none' });
    const admin = platformApi('admin', db.env);
    const since = async () =>
      Object.fromEntries((await admin.ads_closed_accounts()).map((x) => [x.externalId, x.since]));
    // Nothing says when the last one was closed: since it was taken, until somebody looked.
    expect(await since()).toEqual({ state: at(-5 * DAY), status: at(-DAY), none: at(-90 * DAY) });
    expect(await drain(NOW)).toEqual(['none', 'state', 'status']);
    expect(await since()).toEqual({ state: at(-5 * DAY), status: at(-DAY), none: NOW });
  });

  it('never the account of a tenant that staff just brought back, though the stored billing state and an old closed_at still say closed', async () => {
    const t = await tenant();
    const id = await slot({ tenant_id: t, external_id: 'back' });
    const closedAt = await closeByBilling(t);
    const later = after(closedAt, 31 * DAY);
    // Staff open the tenant and its trial is over no more; `billing_advance` has not run since.
    await sql(`update platform.tenants set status = 'active' where id = $1`, [t]);
    await sql(
      `update platform.tenant_billing set trial_ends_at = now() + interval '9 days'
        where tenant_id = $1`,
      [t],
    );
    const [b] = await sql('select state from platform.tenant_billing where tenant_id = $1', [t]);
    expect(b).toEqual({ state: 'closed' });
    const before = await row('back');
    expect(await drain(later)).toEqual([]);
    await note(id, later, { newDays: { '2027-03-02': 500 } });
    expect(await platformApi('admin', db.env).ads_closed_accounts()).toEqual([]);
    expect(await row('back')).toEqual(before);
    expect(await tasks()).toEqual([]);
    // With the trial still over billing closes it again: watched, but not closed since the old day.
    await sql(
      `update platform.tenant_billing set trial_ends_at = now() - interval '40 days'
        where tenant_id = $1`,
      [t],
    );
    expect(await api.ads_watch_next('google', later)).toMatchObject({
      externalId: 'back',
      closed: false,
    });
  });

  it('M1-18: the look at closed accounts is asked for an account that is open', async () => {
    const attack = managedCase('M1-18');
    expect(attack.step).toBe('TADMS05c');
    const [t1, t3] = [await tenant(), await tenant()];
    const t2 = await tenant('2020-01-01T00:00:00.000Z');
    const early = { freed_at: '2026-01-01T00:00:00Z', closed_at: '2026-01-01T00:00:00Z' };
    const open = await slot({ tenant_id: t1, external_id: '1111111111' });
    await slot({ tenant_id: t1, external_id: '1111111119', state: 'freed', ...early });
    await slot({ tenant_id: t2, external_id: '2222222222' });
    await slot({ tenant_id: t3, external_id: '3333333333' });
    // Within T3's time of grace: the clock of `billing_advance` is the database's.
    const now = after(await closeByBilling(t3), HOUR);
    const before = await row('1111111111');

    const raw: Row[] = [];
    const next = async () => [
      ...(await client.unsafe(
        `select * from platform_api.ads_watch_next('google', $1::timestamptz)`,
        [now],
      )),
    ];
    for (let got = await next(); got.length > 0; got = await next()) raw.push(...got);
    expect(raw.map((r) => r.external_id).sort()).toEqual([
      '1111111119',
      '2222222222',
      '3333333333',
    ]);
    for (const id of [t1, t2, t3]) expect(JSON.stringify(raw)).not.toContain(id);

    await note(open, now, { newDays: { '2027-03-02': 500 } });
    expect(await row('1111111111')).toEqual(before);
    expect(await tasks()).toEqual([]);

    await sql(`update platform.tenants set status = 'active', closed_at = null where id = $1`, [
      t3,
    ]);
    await sql(`update platform.tenant_billing set state = 'active' where tenant_id = $1`, [t3]);
    expect((await drain(after(now, HOUR))).sort()).toEqual(['1111111119', '2222222222']);
    expect(await failure(client.unsafe('select * from platform_api.ads_closed_accounts()'))).toBe(
      '42501',
    );
  });
});

describe('ads_watch_next', () => {
  it.each([
    // 23:30 UTC on 1 March is the 2nd in Berlin and still the 1st in Los Angeles.
    ['Europe/Berlin', '2027-03-01T23:30:00.000Z', '2027-03-03'],
    ['America/Los_Angeles', '2027-03-02T07:30:00.000Z', '2027-03-02'],
    [null, '2027-03-01T23:30:00.000Z', '2027-03-02'],
    ['Mars/Olympus', '2027-03-01T23:30:00.000Z', '2027-03-02'],
    ['UTC+9', '2027-03-01T03:00:00.000Z', '2027-03-02'],
  ])(
    'watch_from is the day after closing in the zone %s, though the first look comes 5 days later',
    async (zone, closedAt, day) => {
      await slot({ external_id: 'a', closed_at: closedAt, time_zone: zone });
      const now = after(closedAt, 5 * DAY);
      expect(await api.ads_watch_next('google', now)).toMatchObject({
        watchFrom: day,
        timeZone: zone,
      });
      expect(await row('a')).toMatchObject({ watch_since: now, read_at: now });
    },
  );

  it('gives what the look needs, the one due longest first, and leases it for an hour', async () => {
    const closed = { closed_at: at(-9 * DAY), watch_since: at(-8 * DAY) };
    await slot({ external_id: 'later', ...closed, watch_due_at: at(-HOUR) });
    await slot({ external_id: 'first', ...closed, watch_due_at: at(-2 * HOUR) });
    await slot({ external_id: 'not-yet', ...closed, watch_due_at: at(1) });
    const id = await slot({
      external_id: 'new',
      parent_external_id: 'manager',
      closed_at: at(-DAY),
      currency: 'EUR',
      time_zone: 'UTC',
      close_ok_at: at(-HOUR),
      missing_since: at(-2 * HOUR),
      cap_minor: 3_000_000_000,
    });
    expect(await api.ads_watch_next('google', NOW)).toEqual({
      slotId: id,
      externalId: 'new',
      parentExternalId: 'manager',
      currency: 'EUR',
      timeZone: 'UTC',
      watchFrom: '2027-03-01',
      closed: true,
      closedAt: at(-DAY),
      closeOkAt: at(-HOUR),
      missingSince: at(-2 * HOUR),
      capMinor: 3_000_000_000,
    });
    expect(await drain(NOW)).toEqual(['first', 'later']);
    expect(await row('first')).toMatchObject({
      read_at: NOW,
      watch_since: at(-8 * DAY),
      watch_due_at: at(HOUR),
      read_ok_at: null,
      failed_since: null,
    });
  });

  it('a call with a time far ahead does not put an account off for good', async () => {
    await slot({ external_id: 'a', closed_at: at(-DAY) });
    const far = '2099-01-01T00:00:00.000Z';
    expect(await drain(far)).toEqual(['a']);
    await note(String((await row('a')).id), far, {}, NOTHING);
    expect(await drain(NOW)).toEqual(['a']);
    await note(String((await row('a')).id), NOW, {}, NOTHING);
    expect(await row('a')).toMatchObject({ failed_since: NOW, watch_due_at: at(HOUR) });
  });

  it('two workers at once get two slots, a third none; the slot of a worker that died is handed out an hour later', async () => {
    await slot({ external_id: 'a', closed_at: at(-2 * DAY) });
    await slot({ external_id: 'b', closed_at: at(-DAY) });
    const workers = [db.connect('client'), db.connect('client'), db.connect('client')];
    const next = `select external_id from platform_api.ads_watch_next('google', $1::timestamptz)`;
    const got: Row[][] = [];
    for (const w of workers) {
      await w.unsafe('begin');
      got.push([...(await w.unsafe(next, [NOW]))]);
    }
    expect(got).toEqual([[{ external_id: 'a' }], [{ external_id: 'b' }], []]);
    await workers[0]?.unsafe('commit');
    await workers[1]?.unsafe('rollback');
    await workers[2]?.unsafe('commit');
    expect(await drain(NOW)).toEqual(['b']);
    expect(await drain(at(HOUR))).toEqual(['a', 'b']);
    // Without a transaction held open: every account goes to one of them.
    for (let i = 0; i < 6; i++) await slot({ external_id: `m${i}`, closed_at: at(-DAY) });
    const later = at(2 * HOUR);
    const all = await Promise.all(
      workers.map(async (w) => {
        const mine: string[] = [];
        for (let r = await w.unsafe(next, [later]); r[0]; r = await w.unsafe(next, [later])) {
          mine.push(String(r[0].external_id));
        }
        return mine;
      }),
    );
    expect(all.flat().sort()).toEqual(['a', 'b', 'm0', 'm1', 'm2', 'm3', 'm4', 'm5']);
    await Promise.all(workers.map((w) => w.end({ timeout: 5 })));
  });
});

describe('ads_watch_note', () => {
  it('a whole reading is due again in 20 hours when nothing runs, else in 1; any other in 1, and keeps what the last whole one said', async () => {
    const id = await slot({ external_id: 'a', closed_at: at(-DAY) });
    await note(id, NOW, { running: 0, newDays: { '2027-03-01': 70 }, capMinor: 5 });
    const quiet = { read_ok_at: NOW, failed_since: null, running: 0, cap_minor: 5, new_minor: 70 };
    expect(await row('a')).toMatchObject({ ...quiet, watch_due_at: at(20 * HOUR) });
    for (const h of [1, 2]) {
      await note(id, at(h * HOUR), {}, NOTHING);
      expect(await row('a')).toMatchObject({
        ...quiet,
        failed_since: at(HOUR),
        watch_due_at: at((h + 1) * HOUR),
        new_at: NOW,
      });
    }
    await note(id, at(3 * HOUR), { running: 2 });
    expect(await row('a')).toMatchObject({
      read_ok_at: at(3 * HOUR),
      failed_since: null,
      running: 2,
      watch_due_at: at(4 * HOUR),
      cap_minor: 5,
      ended_at: null,
    });
  });

  it('100 on one day, then 80, then 50 on another day: 100, 100, 150 and one task with count 2', async () => {
    const t = await tenant();
    const closed = { state: 'freed', freed_at: at(-DAY), closed_at: at(-DAY) };
    const id = await slot({ tenant_id: t, external_id: 'a', ...closed });
    const task = { subject: 'a', state: 'open', tenant_id: t, platform: 'google', for: 'staff' };
    const spending = { ...task, params: { why: 'spending' } };
    const steps: [Record<string, number>, number, string, number][] = [
      [{ '2027-03-01': 100 }, 100, NOW, 1],
      [{ '2027-03-01': 80, '2027-03-02': 0 }, 100, NOW, 1],
      [{ '2027-03-02': 50 }, 150, at(2 * HOUR), 2],
    ];
    for (const [i, [newDays, sum, newAt, count]] of steps.entries()) {
      await note(id, at(i * HOUR), { newDays });
      expect(await row('a')).toMatchObject({ new_minor: sum, new_at: newAt });
      expect(await tasks()).toEqual([{ ...spending, count }]);
    }
    expect((await row('a')).new_days).toEqual({ '2027-03-01': 100, '2027-03-02': 50 });

    // Spending seen by a reading that is not whole counts too; an ended task is put again.
    expect(await api.ads_task_end('google', t, 'close_by_hand', null, 'a', at(3 * HOUR))).toBe(
      true,
    );
    await note(id, at(4 * HOUR), { newDays: { '2027-03-02': 51 } }, NOTHING);
    expect(await row('a')).toMatchObject({ new_minor: 151, read_ok_at: at(2 * HOUR) });
    expect((await tasks()).map((x) => [x.state, x.count])).toEqual([
      ['done', 2],
      ['open', 1],
    ]);
  });

  it('two notes for one account at once lose no day', async () => {
    const id = await slot({ external_id: 'a', closed_at: at(-DAY) });
    const others = [db.connect('client'), db.connect('client')];
    await Promise.all(
      others.map((c, i) =>
        c.unsafe(
          `select platform_api.ads_watch_note($1::uuid, $2::timestamptz, true, $3::text::jsonb, 0,
             true, null, false, false, null, null, null)`,
          [id, NOW, JSON.stringify({ [`2027-03-0${i + 1}`]: 10 })],
        ),
      ),
    );
    expect((await row('a')).new_minor).toBe(20);
    expect(await tasks()).toMatchObject([{ count: 2, tenant_id: null }]);
    await Promise.all(others.map((c) => c.end({ timeout: 5 })));
  });

  it('unread for 47 hours: no task; for 49: one, `unread`, and again only a day later', async () => {
    const id = await slot({ external_id: 'a', closed_at: at(-DAY) });
    const hours: [number, number[]][] = [
      [0, []],
      [47, []],
      [48, []],
      [49, [1]],
      [50, [1]],
      [72, [1]],
      [73, [2]],
      [74, [2]],
    ];
    for (const [h, counts] of hours) {
      await note(id, at(h * HOUR), {}, NOTHING);
      expect(
        (await tasks()).map((x) => x.count),
        `after ${h} hours`,
      ).toEqual(counts);
    }
    expect(await tasks()).toMatchObject([{ params: { why: 'unread' }, state: 'open' }]);
    // Staff ended it: not again on the same day.
    await api.ads_task_end('google', null, 'close_by_hand', null, 'a', at(75 * HOUR));
    await note(id, at(76 * HOUR), {}, NOTHING);
    expect((await tasks()).map((x) => x.state)).toEqual(['done']);
    await note(id, at(97 * HOUR), {}, NOTHING);
    expect((await tasks()).map((x) => x.state)).toEqual(['done', 'open']);
    // A whole reading starts the 48 hours anew.
    await note(id, at(98 * HOUR), {});
    await note(id, at(140 * HOUR), {}, NOTHING);
    expect((await tasks()).map((x) => x.count)).toEqual([2, 1]);
  });

  it('a time far ahead in a task does not silence `unread`', async () => {
    const id = await slot({ external_id: 'a', closed_at: at(-DAY), failed_since: at(-3 * DAY) });
    const far = '2099-01-01T00:00:00.000Z';
    await api.ads_task_put('google', null, 'staff', 'close_by_hand', null, 'a', far);
    await api.ads_task_end('google', null, 'close_by_hand', null, 'a', far);
    await note(id, NOW, {}, NOTHING);
    expect((await tasks()).map((x) => x.state).sort()).toEqual(['done', 'open']);
  });

  it('an account that spends for more days than are kept is noted on, and no day counts twice', async () => {
    const day = (i: number) => after('2027-03-01T00:00:00.000Z', i * DAY).slice(0, 10);
    const id = await slot({ external_id: 'a', closed_at: at(-DAY) });
    const big = 999_999_999_999;
    const all = (from: number, to: number, minor: number) =>
      Object.fromEntries(Array.from({ length: to - from }, (_, i) => [day(from + i), minor]));
    await note(id, at(DAY), { newDays: all(0, 399, big) });
    await note(id, at(2 * DAY), { newDays: all(395, 430, big) });
    expect(await row('a')).toMatchObject({ new_minor: 430 * big, read_ok_at: at(2 * DAY) });
    // The days that are kept no longer, again; the oldest one kept, now greater; a new one.
    await note(id, at(3 * DAY), { newDays: { ...all(0, 30, big), [day(30)]: big + 1 } });
    await note(id, at(4 * DAY), { newDays: { [day(430)]: 5 } });
    const now = await row('a');
    expect(now).toMatchObject({ new_minor: 430 * big + 6, new_at: at(4 * DAY) });
    expect(Object.keys(now.new_days as Row).sort()).toEqual(Object.keys(all(31, 431, 0)));
  });

  it('a value that breaks any rule of the tables is refused without a word of the row in any part of the error, and nothing is written', async () => {
    const t = await tenant();
    const open = await tenant();
    const closed = { state: 'freed', freed_at: at(-DAY), closed_at: at(-DAY) };
    const id = await slot({ tenant_id: t, external_id: 'account-of-t', ...closed });
    await slot({ tenant_id: open, external_id: 'open-account' });
    // The sum of this one is at the end of what a number can hold.
    const full = await slot({
      tenant_id: t,
      platform: 'meta',
      external_id: 'full-of-t',
      ...closed,
    });
    await sql('update platform.ads_slots set new_minor = $2::text::bigint where id = $1', [
      full,
      '9223372036854775807',
    ]);
    const before = await slots();
    const noted = (
      days: string,
      rest = `0, true, null, false, false, null, null, null`,
      who = id,
    ) => `ads_watch_note('${who}', '${NOW}', true, ${days}, ${rest})`;
    const values = (running: string, cap: string, parent: string, currency: string, zone: string) =>
      noted(`'{}'`, `${running}, true, ${cap}, false, false, ${parent}, ${currency}, ${zone}`);
    const wrong: [string, string][] = [
      [values('-1', 'null', 'null', 'null', 'null'), CHECK],
      [values('0', '-1', 'null', 'null', 'null'), CHECK],
      [values('0', 'null', `''`, 'null', 'null'), CHECK],
      [values('0', 'null', `'a b'`, 'null', 'null'), CHECK],
      [values('0', 'null', `repeat('x', 101)`, 'null', 'null'), CHECK],
      [values('0', 'null', 'null', `'eur'`, 'null'), CHECK],
      [values('0', 'null', 'null', 'null', `''`), CHECK],
      [values('0', 'null', 'null', 'null', `repeat('z', 65)`), CHECK],
      [noted(`'[]'`), CHECK],
      [noted(`'{"2027-03-01": -5}'`), CHECK],
      [noted(`'{"2027-02-31x": 5}'`), CHECK],
      [noted(`jsonb_build_object(repeat('2', 20000), 5)`), CHECK],
      [noted(`'{"2027-03-01": 1}'`, undefined, full), '22003'],
      [`ads_slot_closed('google', '${open}', 'open-account', null)`, NULL_REFUSED],
      [`ads_watch_next('google', null)`, NULL_REFUSED],
    ];
    for (const [text, code] of wrong) {
      const e = (await client.unsafe(`select platform_api.${text}`).then(
        () => ({}),
        (error: unknown) => error,
      )) as Row;
      expect(e.code, text).toBe(code);
      const said = [e.message, e.detail, e.hint, e.where].join('\n');
      for (const word of [t, open, 'account-of-t', 'open-account', 'full-of-t', 'Failing row']) {
        expect(said, text).not.toContain(word);
      }
    }
    expect(await slots()).toEqual(before);
    expect(await tasks()).toEqual([]);

    // What is large or strange but no error: 700 days of the largest amount, and endless instants.
    await client.unsafe(
      `select platform_api.${noted(
        `(select jsonb_object_agg(to_char(date '2027-03-01' + g, 'YYYY-MM-DD'), 999999999999999)
            from generate_series(1, 700) g)`,
      )}`,
    );
    const [kept] = await sql(
      `select octet_length(new_days::text) as size, new_minor::text as sum
         from platform.ads_slots where id = $1`,
      [id],
    );
    expect(kept).toEqual({ size: expect.any(Number), sum: String(700n * 999_999_999_999_999n) });
    expect(Number(kept?.size)).toBeLessThanOrEqual(16_384);
    for (const text of [
      `ads_watch_note('${id}', 'infinity', false, null, null, null, null, true, true, null, null, null)`,
      `ads_watch_next('google', 'infinity')`,
      `ads_watch_next('google', '-infinity')`,
      `ads_slot_closed('google', '${open}', 'open-account', 'infinity')`,
    ]) {
      expect(await failure(client.unsafe(`select platform_api.${text}`)), text).toBe('resolved');
    }
  });

  it('parent, currency and zone are filled where they are null and kept where they stand', async () => {
    const id = await slot({ external_id: 'a', closed_at: at(-DAY), currency: 'EUR' });
    const named = { parentExternalId: 'p1', currency: 'USD', timeZone: 'Europe/Berlin' };
    await note(id, NOW, named, NOTHING);
    const kept = { parent_external_id: 'p1', currency: 'EUR', time_zone: 'Europe/Berlin' };
    expect(await row('a')).toMatchObject(kept);
    await note(id, at(HOUR), { parentExternalId: 'p2', currency: 'GBP', timeZone: 'UTC' });
    expect(await row('a')).toMatchObject(kept);
  });

  it('ends when the account is missing for 2 days and the platform says it is gone, and not on one of the two', async () => {
    const t = await tenant();
    const base = { state: 'freed', freed_at: at(-9 * DAY), closed_at: at(-9 * DAY), tenant_id: t };
    const missing = at(-2 * DAY);
    const young = await slot({ ...base, external_id: 'young', missing_since: at(1 - 2 * DAY) });
    const listed = await slot({ ...base, external_id: 'listed' });
    const there = await slot({ ...base, external_id: 'there', missing_since: missing });
    const gone = await slot({ ...base, external_id: 'gone', missing_since: missing });
    // The task was asked for in the tenant's name and in no one's: both are about this account.
    for (const who of [t, null]) {
      for (const subject of ['gone', 'young']) {
        await api.ads_task_put('google', who, 'staff', 'close_by_hand', null, subject, NOW);
      }
    }
    await api.ads_task_put('meta', t, 'staff', 'close_by_hand', null, 'gone', NOW);
    for (const id of [young, listed, gone]) await note(id, NOW, { gone: true }, NOTHING);
    await note(there, NOW, {});
    for (const id of ['young', 'listed', 'there']) {
      expect((await row(id)).ended_at, id).toBeNull();
    }
    expect((await row('gone')).ended_at).toBe(NOW);
    expect((await tasks()).map((x) => [x.subject, x.platform, x.state]).sort()).toEqual([
      ['gone', 'google', 'done'],
      ['gone', 'google', 'done'],
      ['gone', 'meta', 'open'],
      ['young', 'google', 'open'],
      ['young', 'google', 'open'],
    ]);
    // Ended: nothing is changed any more, and it is not handed out.
    const before = await row('gone');
    await note(gone, at(HOUR), { newDays: { '2027-03-01': 5 } });
    expect(await row('gone')).toEqual(before);
    expect((await drain(at(30 * DAY))).sort()).toEqual(['listed', 'there', 'young']);
  });

  it.each<[string, Row, Partial<AdsWatchSeen>, AdsWatchSeen, boolean]>([
    ['closed by us 3 days ago, not usable, nothing runs', {}, {}, QUIET, true],
    ['accepted less than 3 days ago', { close_ok_at: at(1 - 3 * DAY) }, {}, QUIET, false],
    ['never accepted: not usable alone ends nothing', { close_ok_at: null }, {}, QUIET, false],
    ['still usable', {}, { usable: true }, QUIET, false],
    ['the platform does not say whether it is usable', {}, { usable: null }, QUIET, false],
    ['a campaign still to stop', {}, { running: 1 }, QUIET, false],
    ['not a whole reading', {}, { running: 0, newDays: {} }, NOTHING, false],
    ['spending seen after it', { new_at: at(-2 * DAY), new_minor: 5 }, {}, QUIET, false],
    ['spending seen before it', { new_at: at(-4 * DAY), new_minor: 5 }, {}, QUIET, true],
    ['spending seen now', {}, { newDays: { '2027-02-27': 5 } }, QUIET, false],
  ])('ends after our closing: %s', async (_name, over, seen, base, ends) => {
    const row0 = { closed_at: at(-40 * DAY), close_ok_at: at(-3 * DAY), ...over };
    if (over.new_minor) Object.assign(row0, { new_days: { '2027-02-01': over.new_minor } });
    const id = await slot({ external_id: 'a', ...row0 });
    await note(id, NOW, { usable: false, ...seen }, base);
    expect((await row('a')).ended_at).toBe(ends ? NOW : null);
  });

  it('the first accepted closing counts, however often it is said, unless spending was seen after it', async () => {
    const id = await slot({ external_id: 'a', closed_at: at(-40 * DAY) });
    const closed = { closeOk: true, usable: false };
    await note(id, NOW, closed);
    await note(id, at(DAY), closed);
    expect(await row('a')).toMatchObject({ close_ok_at: NOW, ended_at: null });
    const spent = { newDays: { '2027-03-02': 5 }, usable: false };
    await note(id, at(2 * DAY), spent);
    await note(id, at(5 * DAY), spent);
    expect(await row('a')).toMatchObject({ close_ok_at: NOW, ended_at: null });
    await note(id, at(6 * DAY), { ...spent, closeOk: true });
    expect(await row('a')).toMatchObject({ close_ok_at: at(6 * DAY), ended_at: null });
    await note(id, at(9 * DAY), spent);
    expect((await row('a')).ended_at).toBe(at(9 * DAY));
  });

  it('an account we closed that the platform goes on listing is looked at once a day, asks staff for nothing, and is seen when it spends', async () => {
    const over = { closed_at: at(-40 * DAY), close_ok_at: at(-3 * DAY) };
    const id = await slot({ external_id: 'a', ...over });
    const quiet = { usable: false };
    for (const day of [0, 1, 2]) {
      await api.ads_look_note('google', at(day * DAY), ['a']);
      expect(await drain(at(day * DAY + HOUR)), `day ${day}`).toEqual(['a']);
      await note(id, at(day * DAY + HOUR), quiet);
      expect((await row('a')).ended_at).toBe(at(day * DAY + HOUR));
      expect(await drain(at(day * DAY + 23 * HOUR))).toEqual([]);
    }
    expect(await tasks()).toEqual([]);
    await api.ads_look_note('google', at(3 * DAY), ['a']);
    await note(id, at(3 * DAY), { ...quiet, newDays: { '2027-03-03': 9 } });
    expect(await row('a')).toMatchObject({ new_minor: 9, ended_at: null });
    expect(await tasks()).toMatchObject([{ params: { why: 'spending' }, count: 1 }]);
    expect(await drain(at(4 * DAY))).toEqual(['a']);
  });

  it('notes beside the end of a daily look: no deadlock, every task once', async () => {
    const owners = [await tenant(), await tenant(), await tenant()];
    const ids: string[] = [];
    for (const [i, t] of owners.entries()) {
      ids.push(await slot({ tenant_id: t, external_id: `c${i}`, closed_at: at(-DAY) }));
      await slot({ platform: 'google', external_id: `o${i}` });
    }
    for (let round = 0; round < 5; round++) {
      const now = at(round * HOUR);
      const newDays = { '2027-03-01': round + 1 };
      await Promise.all([
        ...ids.map((id) => note(id, now, { newDays })),
        api.ads_look_end('google', now),
        api.ads_look_note('google', now, ['c2', 'c1', 'c0']),
      ]);
    }
    expect((await tasks()).map((x) => [x.subject, x.tenant_id, x.count])).toEqual(
      owners.map((t, i) => [`c${i}`, t, 5]),
    );
  });
});

describe('beside the deletion of the tenant', () => {
  it.each(['ads_watch_note', 'ads_watch_next', 'ads_slot_closed'])(
    '%s beside a deletion that locks the tenant’s row, then its places by id: no deadlock, and no tenant is left',
    async (name) => {
      const t = await tenant(at(-DAY));
      const a = await slot({ tenant_id: t, external_id: 'a' });
      await slot({ tenant_id: t, external_id: 'b', platform: 'meta' });
      await api.ads_task_put('google', t, 'staff', 'close_by_hand', null, 'a', NOW);
      const [deletion, other] = [db.connect('admin'), db.connect('client')];
      const pid = Number((await other.unsafe('select pg_backend_pid() as pid'))[0]?.pid);
      const calls: Record<string, string> = {
        ads_watch_note: `ads_watch_note('${a}', '${NOW}', true, '{"2027-03-01": 5}', 0, true, null, false, false,
        null, null, null)`,
        ads_watch_next: `ads_watch_next('google', '${NOW}')`,
        ads_slot_closed: `ads_slot_closed('google', '${t}', 'a', '${NOW}')`,
      };
      // The statements of `deleteTenant` (packages/server-admin), in its order.
      await deletion.unsafe('begin');
      await deletion.unsafe('select 1 from platform.tenants where id = $1 for update', [t]);
      let done = false;
      const call = other.unsafe(`select platform_api.${calls[name]}`).execute();
      const settled = call.then(
        () => 'resolved',
        (e: { code?: unknown }) => String(e.code),
      );
      void settled.then(() => {
        done = true;
      });
      // The call either waits for the deletion or is over, as those that lock no tenant are.
      await expect
        .poll(async () => {
          const [w] = await sql('select cardinality(pg_blocking_pids($1)) as n', [pid]);
          return done || Number(w?.n) > 0;
        })
        .toBe(true);
      for (const text of [
        'select 1 from platform.ads_slots where tenant_id = $1 order by id for update',
        `update platform.ads_slots set tenant_id = null, closed_at = coalesce(closed_at, now())
        where tenant_id = $1`,
        'delete from platform.ads_tasks where tenant_id = $1',
        'delete from platform.tenants where id = $1',
      ]) {
        await deletion.unsafe(text, [t]);
      }
      await deletion.unsafe('commit');
      expect(await settled).toBe('resolved');
      expect(await row('a')).toMatchObject({ tenant_id: null, closed_at: expect.any(String) });
      expect((await tasks()).map((x) => [x.tenant_id, x.count])).toEqual(
        name === 'ads_watch_note' ? [[null, 1]] : [],
      );
      await Promise.all([deletion, other].map((c) => c.end({ timeout: 5 })));
    },
  );
});

describe('beside the other functions that lock places', () => {
  const calls = (t: string, a: string): Record<string, string> => ({
    ads_watch_note: `select platform_api.ads_watch_note('${a}', '${NOW}', true, '{"2027-03-01": 5}', 0, true,
      null, false, false, null, null, null)`,
    ads_watch_next: `select platform_api.ads_watch_next('google', '${NOW}')`,
    ads_slot_closed: `select platform_api.ads_slot_closed('google', '${t}', 'a', '${NOW}')`,
    ads_look_end: `select platform_api.ads_look_end('google', '${NOW}')`,
    ads_slot_take: `select platform_api.ads_slot_take('google', '${t}', true, '${NOW}')`,
  });
  const ours = ['ads_watch_note', 'ads_watch_next', 'ads_slot_closed'];
  const pairs = ours.flatMap((f) =>
    ['ads_look_end', 'ads_slot_take'].flatMap((g) => [[f, g] as const, [g, f] as const]),
  );

  it.each(pairs)('%s first, then %s: both end', async (first, second) => {
    const t = await tenant();
    const a = '00000000-0000-7000-8000-000000000001';
    await slot({
      id: a,
      tenant_id: t,
      external_id: 'a',
      // An open account is what `ads_slot_closed` is called for.
      closed_at: [first, second].includes('ads_slot_closed') ? null : at(-DAY),
    });
    const b = await slot({ tenant_id: await tenant(), external_id: 'b' });
    const call = calls(t, a);
    const [blocker, one, two] = [
      db.connect('migrator'),
      db.connect('client'),
      db.connect('client'),
    ];
    const state = new Map<postgres.Sql, string>();
    const run = async (c: postgres.Sql, name: string) => {
      const [p] = await c.unsafe('select pg_backend_pid() as pid');
      void c
        .unsafe(call[name] as string)
        .execute()
        .then(
          () => state.set(c, 'ended'),
          (e: { code?: unknown }) => state.set(c, String(e.code)),
        );
      const waits = async () =>
        Number((await sql('select cardinality(pg_blocking_pids($1)) as n', [p?.pid]))[0]?.n) > 0;
      await expect.poll(async () => state.has(c) || (await waits())).toBe(true);
    };
    // The daily look comes to a stop between the two places, the first one in its hands.
    await blocker.unsafe('begin');
    await blocker.unsafe('select 1 from platform.ads_slots where id = $1 for update', [b]);
    await one.unsafe('begin');
    await run(one, first);
    await run(two, second);
    await blocker.unsafe('commit');
    await expect.poll(() => state.get(one)).toBe('ended');
    await one.unsafe('commit');
    await expect.poll(() => state.get(two)).toBe('ended');
    const found = await row('a');
    const names = [first, second];
    if (names.includes('ads_watch_note')) expect(found.new_minor).toBe(5);
    if (names.includes('ads_look_end')) expect(found.missing_since).toBe(NOW);
    if (names.includes('ads_slot_closed')) {
      expect(found).toMatchObject({ tenant_id: null, closed_at: NOW });
    }
    await Promise.all([blocker, one, two].map((c) => c.end({ timeout: 5 })));
  });
});

describe('ads_slot_closed', () => {
  it('closes the account of this tenant with this id, once; the place stays used without a tenant, and the tenant can come back', async () => {
    const [t, other] = [await tenant(), await tenant()];
    await slot({ tenant_id: t, external_id: 'mine' });
    await slot({ tenant_id: t, external_id: 'mine-meta', platform: 'meta' });
    await slot({ tenant_id: other, external_id: 'theirs' });
    const early = { state: 'freed', freed_at: at(-DAY), closed_at: at(-DAY) };
    await slot({ tenant_id: t, external_id: 'back', ...early });
    await slot({ tenant_id: other, external_id: 'closed', platform: 'meta', closed_at: at(-DAY) });
    await slot({ external_id: null });
    const before = await slots();
    const nobody: [string, string, string][] = [
      ['google', t, 'theirs'],
      ['google', other, 'mine'],
      ['google', t, 'further'],
      ['meta', t, 'mine'],
      ['google', t, 'back'],
      ['meta', other, 'closed'],
      ['google', newId(), 'mine'],
    ];
    for (const [platform, who, id] of nobody) {
      expect(await api.ads_slot_closed(platform, who, id, NOW), id).toBe(false);
    }
    expect(await slots()).toEqual(before);

    const was = await row('mine');
    expect(await api.ads_slot_closed('google', t, 'mine', NOW)).toBe(true);
    expect(await row('mine')).toEqual({ ...was, tenant_id: null, closed_at: NOW });
    expect(await api.ads_slot_closed('google', t, 'mine', at(HOUR))).toBe(false);
    expect(await drain(NOW)).toEqual(['back', 'mine']);
    // The new round of the same tenant is another account.
    await slot({ tenant_id: t, external_id: 'round-2' });
    expect(await api.ads_slot_closed('google', t, 'mine', at(HOUR))).toBe(false);
    expect(await row('round-2')).toMatchObject({ tenant_id: t, closed_at: null });
  });

  it('where the tenant was closed before, the account is closed since then', async () => {
    const t = await tenant(at(-5 * DAY));
    await slot({ tenant_id: t, external_id: 'a' });
    expect(await api.ads_slot_closed('google', t, 'a', NOW)).toBe(true);
    expect(await api.ads_watch_next('google', NOW)).toMatchObject({
      closedAt: at(-5 * DAY),
      watchFrom: '2027-02-25',
    });
  });
});

describe('ads_closed_accounts', () => {
  it('answers every watched account in the columns of the contract, with a null where nothing is known', async () => {
    const t = await tenant();
    await slot({ external_id: 'fresh', closed_at: at(-3 * DAY) });
    const seen = await slot({
      tenant_id: t,
      platform: 'meta',
      external_id: 'seen',
      currency: 'EUR',
      closed_at: at(-2 * DAY),
    });
    await slot({ external_id: 'failed', closed_at: at(-DAY) });
    await slot({ tenant_id: await tenant(), external_id: 'open' });
    await api.ads_watch_next('meta', NOW);
    await note(seen, at(1000), {
      newDays: { '2027-02-28': 3_000_000_000 },
      running: 2,
      capMinor: 0,
    });
    await note(String((await row('failed')).id), NOW, {}, NOTHING);
    const none = { tenantId: null, currency: null, readAt: null, readOkAt: null, newAt: null };
    const zero = { failedSince: null, newMinor: 0, running: null, capped: false };
    expect(await platformApi('admin', db.env).ads_closed_accounts()).toEqual([
      {
        slotId: expect.any(String),
        platform: 'google',
        externalId: 'fresh',
        since: at(-3 * DAY),
        ...none,
        ...zero,
      },
      {
        slotId: seen,
        platform: 'meta',
        externalId: 'seen',
        tenantId: t,
        currency: 'EUR',
        since: at(-2 * DAY),
        readAt: NOW,
        readOkAt: at(1000),
        failedSince: null,
        newMinor: 3_000_000_000,
        newAt: at(1000),
        running: 2,
        capped: true,
      },
      {
        slotId: expect.any(String),
        platform: 'google',
        externalId: 'failed',
        since: at(-DAY),
        ...none,
        ...zero,
        failedSince: NOW,
      },
    ]);
    const admin = db.connect('admin');
    const [first] = [...(await admin.unsafe('select * from platform_api.ads_closed_accounts()'))];
    expect(Object.keys(first ?? {})).toEqual(
      `slot_id platform external_id tenant_id currency since read_at read_ok_at failed_since
       new_minor new_at running capped`.split(/\s+/),
    );
  });
});
