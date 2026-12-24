// The tasks of managed advertising accounts (TADMS05a, autobuild/SPEC.md Q41.1202, Q41.1260):
// `platform.ads_tasks` with the three functions of platform migration 4122, called as erp_client in
// a scratch database of its own; every test starts with an empty table. Time is `p_now`, given and
// moved; nothing sleeps.
import type postgres from 'postgres';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { managedCase } from '../../server/test/advertising/managed/attacks/cases.ts';
import type { AdsTaskFor, Json, PlatformApi } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from './dated/scratch.ts';

const CHECK = '23514';
const NULL_REFUSED = '22004';
const ZERO = '00000000-0000-0000-0000-000000000000';
const NOW = '2027-03-01T10:00:00.000Z';
const MINUTE = 60_000;
/** An instant `ms` after NOW. */
const at = (ms: number): string => new Date(Date.parse(NOW) + ms).toISOString();

type Task = Record<string, unknown>;
type Params = Record<string, Json> | null;
const scratch = scratchDatabases('erp_ads_tasks_');
let db: ScratchDb;
let owner: postgres.Sql;
let client: postgres.Sql;
let api: PlatformApi;
const sql = async (text: string, params: unknown[] = []): Promise<Task[]> => [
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
    `insert into platform.plans (key, name) values ('tasks', 'Tasks') on conflict do nothing`,
  );
}, SCRATCH_TIMEOUT_MS);
beforeEach(async () => {
  await sql('delete from platform.ads_tasks');
});

const tenant = async (status = 'active'): Promise<string> => {
  const id = newId();
  await sql(
    `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
     values ($1, 'Tasks', $2, $3, 'eu', 'main', 'tasks')`,
    [id, `s${id.replaceAll('-', '').slice(-16)}`, status],
  );
  return id;
};
/** Writes a task as it stands, as staff may; what is not given is an open staff task of nobody. */
const insert = (over: Task) => {
  const row: Task = {
    id: newId(),
    for: 'staff',
    code: 'refused',
    params: {},
    subject: '',
    state: 'open',
    count: 1,
    opened_at: NOW,
    last_at: NOW,
    ...over,
  };
  const cols = Object.keys(row)
    .map((c) => `"${c}"`)
    .join(', ');
  return sql(
    `insert into platform.ads_tasks (${cols})
     select ${cols} from jsonb_populate_record(null::platform.ads_tasks, $1::text::jsonb)`,
    [JSON.stringify(row)],
  );
};
interface Put {
  platform?: string | null;
  tenantId: string | null;
  forWhom?: AdsTaskFor;
  code?: string;
  params?: Params;
  subject?: string;
  now?: string;
}
const put = (p: Put) =>
  api.ads_task_put(
    p.platform === undefined ? 'meta' : p.platform,
    p.tenantId,
    p.forWhom ?? 'staff',
    p.code ?? 'refused',
    p.params ?? null,
    p.subject ?? '',
    p.now ?? NOW,
  );
/** Every task (of one tenant), as JSON, the oldest first: what a call may not change is compared whole. */
const tasks = async (tenantId?: string): Promise<Task[]> =>
  (
    await sql(
      `select to_jsonb(x) as r from platform.ads_tasks x
        where $1::uuid is null or x.tenant_id = $1::uuid order by x.opened_at, x.id`,
      [tenantId ?? null],
    )
  ).map((x) => x.r as Task);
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
const PUT = `select platform_api.ads_task_put('meta', $1::uuid, 'staff', 'refused', $2::text::jsonb,
  '', $3::text::timestamptz)`;

describe('the table and the rights', () => {
  it('the three functions are definer with pg_temp last, granted by name; the table is closed to erp_client and open to erp_admin', async () => {
    const functions = await sql(
      `select p.proname::text as name, p.prosecdef as definer,
              array_to_string(p.proconfig, ';') as config,
              has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
              has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin,
              coalesce((select bool_or(a.grantee = 0) from aclexplode(p.proacl) a), true) as public
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api'
          and p.proname in ('ads_task_put', 'ads_task_end', 'ads_tasks_of') order by 1`,
    );
    expect(functions).toHaveLength(3);
    for (const f of functions) {
      expect(f, String(f.name)).toMatchObject({
        definer: true,
        config: 'search_path=pg_catalog, platform, pg_temp',
        client: true,
        admin: true,
        public: false,
      });
    }
    const admin = db.connect('admin');
    for (const text of [
      'select 1 from platform.ads_tasks',
      `insert into platform.ads_tasks (code) values ('refused')`,
      `update platform.ads_tasks set code = code`,
      'delete from platform.ads_tasks',
    ]) {
      expect(await failure(client.unsafe(text)), text).toBe('42501');
    }
    expect(await failure(admin.unsafe('select 1 from platform.ads_tasks'))).toBe('resolved');
  });

  const done: Task = { state: 'done', done_at: NOW };
  it.each<[string, Task]>([
    ['ads_tasks_tenant_check', { tenant_id: ZERO }],
    ['ads_tasks_platform_check', { platform: 'other' }],
    ['ads_tasks_platform_check', { platform: '' }],
    ['ads_tasks_for_check', { for: 'client' }],
    ['ads_tasks_code_check', { code: '' }],
    ['ads_tasks_code_check', { code: 'Refused' }],
    ['ads_tasks_code_check', { code: 'a'.repeat(65) }],
    ['ads_tasks_params_check', { params: [] }],
    ['ads_tasks_params_check', { params: { a: 'x'.repeat(4088) } }],
    ['ads_tasks_subject_length', { subject: 'x'.repeat(201) }],
    ['ads_tasks_state_check', { state: 'gone' }],
    ['ads_tasks_count_check', { count: 0 }],
    ['ads_tasks_done_check', { state: 'done' }],
    ['ads_tasks_done_check', { done_at: NOW }],
    ['ads_tasks_done_check', { answer: 'again' }],
    ['ads_tasks_done_check', { note: 'early' }],
    ['ads_tasks_done_check', { done_by: newId() }],
    ['ads_tasks_answer_check', { ...done, answer: 'yes' }],
    ['ads_tasks_note_length', { ...done, note: 'x'.repeat(501) }],
  ])('%s refuses %j', async (constraint, row) => {
    await expect(insert(row)).rejects.toMatchObject({ code: CHECK, constraint_name: constraint });
  });

  it('takes what lies exactly at the limits', async () => {
    // `{"a": "…"}` is 9 bytes and the text: 4096 bytes together.
    await insert({ params: { a: 'x'.repeat(4087) }, subject: 'x'.repeat(200) });
    await insert({ code: `a${'9'.repeat(63)}` });
    await insert({ ...done, done_by: newId(), answer: 'give_up', note: 'ä'.repeat(500) });
    const sizes = await sql(
      'select max(octet_length(params::text))::int as n from platform.ads_tasks',
    );
    expect(sizes).toEqual([{ n: 4096 }]);
  });
});

describe('ads_task_put', () => {
  it('20 puts at once of one task leave one row with count 20 and the params of one of them', async () => {
    const t = await tenant();
    // Over 8 connections, all sent before the first answer, and closed at once: the whole suite
    // shares the server's 100, and `ads-slots.test.ts` beside this file takes 50 of them.
    const conns = Array.from({ length: 8 }, () => db.connect('client'));
    const numbers = Array.from({ length: 20 }, (_, n) => n);
    try {
      await Promise.all(conns.map((c) => c.unsafe('select 1')));
      await Promise.all(
        numbers.map((n) =>
          (conns[n % 8] as postgres.Sql).unsafe(PUT, [t, JSON.stringify({ n }), at(n * MINUTE)]),
        ),
      );
    } finally {
      await Promise.all(conns.map((c) => c.end({ timeout: 5 })));
    }
    const rows = await tasks();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tenant_id: t, state: 'open', count: 20 });
    // `last_at` is the latest instant given, whatever the order in which they came through.
    expect(iso(rows[0]?.last_at)).toBe(at(19 * MINUTE));
    expect(numbers.map((n) => ({ n }))).toContainEqual(rows[0]?.params);
  });

  it('a new task has an empty object for null params; later params replace those that stand, null keeps them', async () => {
    const t = await tenant();
    await put({ tenantId: t });
    const [first] = await tasks();
    expect(first).toEqual({
      id: expect.any(String),
      tenant_id: t,
      platform: 'meta',
      for: 'staff',
      code: 'refused',
      params: {},
      subject: '',
      state: 'open',
      count: 1,
      opened_at: first?.opened_at,
      last_at: first?.opened_at,
      done_at: null,
      done_by: null,
      answer: null,
      note: null,
    });
    expect(iso(first?.opened_at)).toBe(NOW);
    await put({ tenantId: t, params: { missing: ['street'], n: 1 }, now: at(MINUTE) });
    await put({ tenantId: t, params: { n: 2 }, now: at(2 * MINUTE) });
    await put({ tenantId: t, now: at(3 * MINUTE) });
    const [last, ...others] = await tasks();
    expect(others).toEqual([]);
    expect(last).toEqual({ ...first, params: { n: 2 }, count: 4, last_at: last?.last_at });
    expect(iso(last?.last_at)).toBe(at(3 * MINUTE));
    // An older instant never moves it back.
    await put({ tenantId: t, now: at(-MINUTE) });
    expect(await tasks()).toEqual([{ ...last, count: 5 }]);
  });

  it('another subject, platform, code or tenant is another task, null ones too; each of them is one row', async () => {
    const [a, b] = [await tenant(), await tenant()];
    const different: Put[] = [
      { tenantId: a },
      { tenantId: a, subject: '7111111111111111111' },
      { tenantId: a, subject: '7222222222222222222' },
      { tenantId: a, code: 'our_mistake' },
      { tenantId: a, platform: 'tiktok' },
      { tenantId: a, platform: null },
      { tenantId: b },
      { tenantId: null },
      { tenantId: null, platform: null },
    ];
    for (const p of different) await put(p);
    expect((await tasks()).map((x) => x.count)).toEqual(different.map(() => 1));
    for (const p of different) await put(p);
    expect((await tasks()).map((x) => x.count)).toEqual(different.map(() => 2));
  });

  it('the open task is unique with a null tenant and a null platform, also for who writes the table', async () => {
    for (const row of [{}, { platform: 'meta' }, { tenant_id: await tenant() }]) {
      await insert(row);
      await expect(insert(row)).rejects.toMatchObject({
        code: '23505',
        constraint_name: 'ads_tasks_open_key',
      });
      // Done ones may be many.
      await insert({ ...row, state: 'done', done_at: NOW });
      await insert({ ...row, state: 'done', done_at: NOW });
    }
  });

  it('a put that meets the ending of the task waits, and then opens a new one', async () => {
    const t = await tenant();
    await put({ tenantId: t, params: { n: 1 } });
    const [first, second] = [client, db.connect('client')];
    const [me] = await second.unsafe('select pg_backend_pid() as pid');
    await first.unsafe('begin');
    await first.unsafe(
      `select platform_api.ads_task_end('meta', $1::uuid, 'refused', null, '', $2::timestamptz)`,
      [t, at(MINUTE)],
    );
    const waiting = second.unsafe(PUT, [t, null, at(2 * MINUTE)]).then(() => 'put');
    await expect
      .poll(() => sql('select 1 as n from pg_locks where pid = $1 and not granted', [me?.pid]))
      .toEqual([{ n: 1 }]);
    await first.unsafe('commit');
    expect(await waiting).toBe('put');
    expect(await tasks()).toMatchObject([
      { state: 'done', count: 1, params: { n: 1 } },
      { state: 'open', count: 1, params: {} },
    ]);
  });

  it('refuses an open task that is for somebody else, so staff params never reach the tenant', async () => {
    const t = await tenant();
    await put({ tenantId: t, forWhom: 'tenant', code: 'page_choose', params: { n: 1 } });
    const before = await tasks();
    expect(await failure(put({ tenantId: t, code: 'page_choose', params: { secret: 1 } }))).toBe(
      CHECK,
    );
    expect(await tasks()).toEqual(before);
    expect(await api.ads_tasks_of(t)).toEqual([
      { code: 'page_choose', platform: 'meta', params: { n: 1 } },
    ]);
  });

  it('refuses an unknown tenant, the id that stands for none, null and what the table refuses; a closed tenant can have tasks', async () => {
    const t = await tenant('closed');
    await put({ tenantId: t });
    await put({ tenantId: null });
    const before = await tasks();
    expect(before).toHaveLength(2);
    expect(await failure(put({ tenantId: newId() }))).toBe('TENANT_NOT_FOUND');
    // In the unique index it stands for the open task without a tenant.
    expect(await failure(put({ tenantId: ZERO }))).toBe('TENANT_NOT_FOUND');
    expect(await failure(put({ tenantId: null, platform: '' }))).toBe(CHECK);
    expect(await failure(put({ tenantId: t, forWhom: 'client' as never }))).toBe(CHECK);
    expect(await failure(put({ tenantId: t, code: 'no code' }))).toBe(CHECK);
    expect(await failure(put({ tenantId: t, subject: 'x'.repeat(201) }))).toBe(CHECK);
    // Also when the task is open already.
    expect(await failure(put({ tenantId: t, params: { a: 'x'.repeat(4096) } }))).toBe(CHECK);
    expect(await failure(put({ tenantId: t, params: [] as never }))).toBe(CHECK);
    const values = ['meta', t, 'staff', 'refused', null, '', NOW];
    for (const i of [2, 3, 5, 6]) {
      const args = values.map((v, n) => (n === i ? null : v));
      expect(
        await failure(api.ads_task_put(...(args as Parameters<PlatformApi['ads_task_put']>))),
      ).toBe(NULL_REFUSED);
    }
    expect(await tasks()).toEqual(before);
  });

  it.each<[string, Partial<Put>]>([
    ['a platform', { platform: 'other' }],
    ['a "for"', { forWhom: 'client' as never }],
    ['a code', { code: 'Refused' }],
    ['a code of 65 characters', { code: 'c'.repeat(65) }],
    ['params that are no object', { params: ['secret-param'] as never }],
    ['params of more than 4096 bytes', { params: { a: `secret-param${'x'.repeat(4096)}` } }],
    ['a subject of 201 characters', { subject: 's'.repeat(201) }],
  ])(
    'refuses %s in the same words with an open task and without, and prints no row',
    async (_what, wrong) => {
      const [has, none] = [await tenant(), await tenant()];
      await put({ tenantId: has, params: { stored: 'secret-stored' } });
      const before = await tasks();
      const errors: unknown[][] = [];
      for (const tenantId of [has, none, null]) {
        errors.push(await said(put({ tenantId, ...wrong })));
      }
      const [first] = errors as [unknown[]];
      expect(first[0]).toBe(CHECK);
      for (const error of errors) expect(error).toEqual(first);
      const text = first.join('\n');
      for (const word of ['Failing row', 'secret', has, String(before[0]?.id), 'ads_tasks']) {
        expect(text).not.toContain(word);
      }
      expect(await tasks()).toEqual(before);
    },
  );

  it('takes the longest values that are right', async () => {
    const t = await tenant();
    // `{"a": "` and `"}` are 9 bytes of the text of the params.
    const longest = {
      code: 'c'.repeat(64),
      params: { a: 'x'.repeat(4087) },
      subject: 's'.repeat(200),
    };
    await put({ tenantId: t, ...longest });
    expect(await tasks()).toMatchObject([longest]);
  });
});

describe('ads_task_end', () => {
  it('ends the task with the answer or none, once; a new put makes a new row', async () => {
    const t = await tenant();
    const end = (how: 'again' | null, now: string) =>
      api.ads_task_end('meta', t, 'refused', how, '', now);
    expect(await end(null, NOW)).toBe(false);
    await put({ tenantId: t, params: { n: 1 } });
    const [open] = await tasks();
    expect(await end('again', at(MINUTE))).toBe(true);
    const [ended] = await tasks();
    expect(ended).toEqual({ ...open, state: 'done', answer: 'again', done_at: ended?.done_at });
    expect(iso(ended?.done_at)).toBe(at(MINUTE));
    expect(await end(null, at(2 * MINUTE))).toBe(false);
    expect(await tasks()).toEqual([ended]);
    await put({ tenantId: t, now: at(3 * MINUTE) });
    expect(await tasks()).toMatchObject([
      { id: ended?.id, state: 'done', count: 1 },
      { state: 'open', count: 1, params: {}, answer: null },
    ]);
    expect(await end(null, at(4 * MINUTE))).toBe(true);
    expect((await tasks()).map((x) => x.answer)).toEqual(['again', null]);
  });

  it('ends exactly the task it names: a null tenant and a null platform are values of their own', async () => {
    const t = await tenant();
    const keys: [string | null, string | null][] = [
      ['meta', t],
      [null, t],
      ['meta', null],
      [null, null],
    ];
    const open = async () => (await tasks()).filter((x) => x.state === 'open').length;
    for (const [platform, tenantId] of keys) await put({ platform, tenantId, subject: '7' });
    const end = (platform: string | null, tenantId: string | null, code: string, subject: string) =>
      api.ads_task_end(platform, tenantId, code, null, subject, NOW);
    expect(await end('meta', ZERO, 'refused', '7')).toBe(false);
    expect(await end('', null, 'refused', '7')).toBe(false);
    expect(await end('google', t, 'refused', '7')).toBe(false);
    expect(await end('meta', t, 'refused', '')).toBe(false);
    expect(await end('meta', t, 'our_mistake', '7')).toBe(false);
    expect(await end('meta', newId(), 'refused', '7')).toBe(false);
    expect(await open()).toBe(4);
    for (const [i, [platform, tenantId]] of keys.entries()) {
      expect(await end(platform, tenantId, 'refused', '7')).toBe(true);
      expect(await end(platform, tenantId, 'refused', '7')).toBe(false);
      expect(await open()).toBe(3 - i);
    }
  });

  it('refuses null for code, subject and now, and an answer that is none', async () => {
    const t = await tenant();
    await put({ tenantId: t });
    const before = await tasks();
    const values = ['meta', t, 'refused', null, '', NOW];
    for (const i of [2, 4, 5]) {
      const args = values.map((v, n) => (n === i ? null : v));
      expect(
        await failure(api.ads_task_end(...(args as Parameters<PlatformApi['ads_task_end']>))),
      ).toBe(NULL_REFUSED);
    }
    expect(await failure(api.ads_task_end('meta', t, 'refused', 'yes' as never, '', NOW))).toBe(
      CHECK,
    );
    expect(await tasks()).toEqual(before);
  });

  it('refuses an answer that is none in the same words with a task and without, and tells nothing of the task', async () => {
    const [has, none] = [await tenant(), await tenant()];
    await put({ tenantId: has, params: { stored: 'secret-stored' } });
    const before = await tasks();
    const end = (t: string) =>
      said(api.ads_task_end('meta', t, 'refused', 'yes' as never, '', NOW));
    const error = await end(has);
    expect(error[0]).toBe(CHECK);
    expect(await end(none)).toEqual(error);
    const text = error.join('\n');
    for (const word of ['Failing row', 'secret', has, String(before[0]?.id), 'ads_tasks']) {
      expect(text).not.toContain(word);
    }
    expect(await tasks()).toEqual(before);
  });
});

describe('tenants', () => {
  it('M1-8: a task of T1 is counted up and ended while T2 has the same one open', async () => {
    const attack = managedCase('M1-8');
    expect(attack.step).toBe('TADMS05a');
    const [t1, t2] = [await tenant(), await tenant()];
    const subject = '7111111111111111111';
    const same = { platform: 'tiktok', code: 'close_by_hand', subject };
    await put({ ...same, tenantId: t1, now: at(-MINUTE) });
    await put({ ...same, tenantId: t2, now: at(-MINUTE) });
    const ofT2 = await tasks(t2);
    expect(ofT2).toMatchObject([{ state: 'open', count: 1 }]);

    await put({ ...same, tenantId: t1 });
    expect(await tasks(t1)).toMatchObject([{ state: 'open', count: 2 }]);
    const end = () =>
      api.ads_task_end('tiktok', t1, 'close_by_hand', null, subject, '2027-03-01T10:01:00.000Z');
    expect(await end()).toBe(true);
    const ended = await tasks(t1);
    expect(ended).toMatchObject([{ state: 'done', count: 2 }]);
    expect(iso(ended[0]?.done_at)).toBe('2027-03-01T10:01:00.000Z');
    expect(await end()).toBe(false);
    expect(await tasks(t1)).toEqual(ended);
    expect(await tasks(t2)).toEqual(ofT2);
  });

  it('M7-2: a tenant reads its own open tasks, never one for staff, of somebody else or of nobody', async () => {
    const attack = managedCase('M7-2');
    expect(attack.step).toBe('TADMS05a');
    const [t1, t2] = [await tenant(), await tenant()];
    await put({
      tenantId: t1,
      forWhom: 'tenant',
      code: 'page_choose',
      params: { pages: ['610000000000001'] },
      subject: 'hidden',
    });
    await put({ tenantId: t1, code: 'trade_check', params: { trade: 'locksmith' } });
    await put({ tenantId: t1, code: 'alarm_wrong_account' });
    await put({ tenantId: t2, forWhom: 'tenant', code: 'advertiser_data', platform: null });
    await put({ tenantId: null, code: 'open_by_hand' });
    // One of nobody that is for a tenant (no code of ours writes it) is nobody's either.
    await put({ tenantId: null, forWhom: 'tenant', code: 'verification' });

    // Code, platform and params only.
    const ofT1 = [
      { code: 'page_choose', platform: 'meta', params: { pages: ['610000000000001'] } },
    ];
    const raw = 'select * from platform_api.ads_tasks_of($1::uuid)';
    expect([...(await client.unsafe(raw, [t1]))]).toEqual(ofT1);
    expect(await api.ads_tasks_of(t1)).toEqual(ofT1);
    expect(await api.ads_tasks_of(t2)).toEqual([
      { code: 'advertiser_data', platform: null, params: {} },
    ]);
    expect([...(await client.unsafe(raw, [null]))]).toEqual([]);
    expect(await api.ads_tasks_of(newId())).toEqual([]);
    expect(await failure(client.unsafe('select * from platform.ads_tasks'))).toBe('42501');

    // The oldest first; an ended one is gone from the list.
    await put({ tenantId: t1, forWhom: 'tenant', code: 'verification', now: at(-MINUTE) });
    expect((await api.ads_tasks_of(t1)).map((x) => x.code)).toEqual([
      'verification',
      'page_choose',
    ]);
    await api.ads_task_end('meta', t1, 'page_choose', null, 'hidden', NOW);
    expect((await api.ads_tasks_of(t1)).map((x) => x.code)).toEqual(['verification']);
  });
});
