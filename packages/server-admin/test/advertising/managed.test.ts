// `advertising.tasks.*` and `advertising.managedSettings.*` (TADMS26b, Q41.1266): the list of tasks
// with all that staff need, who may do what, and the settings that open platforms and let money move.
// The file writes settings, places and tasks of whole platforms, so it works in a scratch database:
// every connection of the process is pointed at it before the first use.
import {
  STAFF_PERMISSIONS,
  type StaffPermission,
  settingConflictSchema,
  settingsViewSchema,
  type TaskList,
  type TaskRow,
  taskListSchema,
  taskRowSchema,
} from '@erp/api-contract-admin';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, restoreProcessEnv } from '@erp/db/testing';
import {
  type ManagedPlatform,
  managedText,
  platformLink,
  putAdsTask,
  registerInvoiceComparison,
  type SettingKey,
  settingSchemas,
  TASKS,
  taskRule,
} from '@erp/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { insertSql, inTenant } from '../../../db/test/contract/support.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  scratchDatabases,
} from '../../../db/test/dated/scratch.ts';
import { resetInvoiceComparisonForTests } from '../../../server/src/advertising/managed/spending-gate.ts';
import { REDACTED } from '../../src/audit.ts';
import { setStaffTenantAccessForTests } from '../../src/tenant-access.ts';
import { adminTestApp, createStaffUser } from '../../src/testing.ts';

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

/** Every statement of the staff's connection to the platform, outside a transaction. */
const asked = vi.hoisted(() => [] as string[]);
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    authDb(...args: Parameters<typeof real.authDb>) {
      const db = real.authDb(...args);
      const query: typeof db.query = (text, params) => {
        asked.push(text);
        return db.query(text, params);
      };
      return { ...db, query };
    },
  };
});

const LIST = 'advertising.tasks.list';
const ADD = 'advertising.tasks.add';
const GET = 'advertising.managedSettings.get';
const SET = 'advertising.managedSettings.set';
const READ = 'advertising.read';
const MANAGE = 'advertising.manage';
const MONEY = 'advertising.money';
const NOW = '2027-03-01T10:00:00.000Z';
const EXTERNAL = '7111111111111111111';

const scratch = scratchDatabases('erp_ads_staff_');
let owner: ReturnType<ScratchDb['connect']>;
const sql = async (text: string, params: unknown[] = []): Promise<Record<string, unknown>[]> => [
  ...(await owner.unsafe(text, params as never[])),
];
const count = async (from: string, params: unknown[] = []): Promise<number> =>
  Number((await sql(`select count(*)::int as n from ${from}`, params))[0]?.n);

let staffId: string;
const appOf = (permissions: readonly StaffPermission[]) =>
  adminTestApp({
    session: { staffId, roleKey: 'custom', secondFactor: true },
    rolePermissions: () => [...permissions],
  });
const call = (
  name: string,
  input: unknown,
  permissions: readonly StaffPermission[] = [READ, MANAGE, MONEY],
) => appOf(permissions).call(name, input);

const list = async (input: Record<string, unknown> = {}, permissions?: StaffPermission[]) => {
  const res = await call(LIST, input, permissions);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  expect(taskListSchema.parse(res.data)).toEqual(res.data);
  return res.data as TaskList;
};

interface Customer {
  id: string;
  name: string;
  accountId: string;
  externalId: string;
}
/** A customer with a TikTok account under its request, a trade and a Page; `over` per table. */
async function customer(
  name: string,
  externalId: string,
  over: Record<string, Record<string, unknown>> = {},
): Promise<Customer> {
  const t = await createTestTenant();
  const id = t.tenantId;
  const accountId = newId();
  await sql('update platform.tenants set name = $2 where id = $1::uuid', [id, name]);
  const rows: Record<string, Record<string, unknown>> = {
    ads_advertisers: { tenant_id: id, legal_name: `${name} [x] GmbH`, trade: 'locksmith' },
    ads_account_requests: {
      tenant_id: id,
      platform: 'tiktok',
      account_id: accountId,
      marker: 'abcdefgh2345',
      state: 'made',
      wanted_by: 'choice',
      external_id: externalId,
      made_how: 'api',
      identity_id: 'page-1',
      identity_wanted: { id: 'page-1', name: `${name} Page` },
    },
  };
  for (const table of new Set([...Object.keys(rows), ...Object.keys(over)])) {
    const row = { tenant_id: id, ...rows[table], ...over[table] };
    const { text, params } = insertSql(table, row as never);
    await inTenant('client', t.target, id, (c) => c.query(text, params), true);
  }
  return { id, name, accountId, externalId };
}

let a: Customer;
let b: Customer;

beforeAll(async () => {
  const db = await scratch.createMigrated();
  for (const [name, url] of Object.entries(db.env)) vi.stubEnv(name, url);
  owner = db.connect('migrator');
  await sql(
    `insert into platform.databases (id, region) values ('main', 'eu') on conflict do nothing`,
  );
  ({ staffId } = await createStaffUser('owner'));
  a = await customer('Bakery', EXTERNAL);
  b = await customer('Locks', '7222222222222222222');
}, SCRATCH_TIMEOUT_MS);
afterEach(async () => {
  setStaffTenantAccessForTests(null);
  vi.restoreAllMocks();
  await sql('delete from platform.ads_tasks');
  await sql('delete from platform.ads_slots');
  await sql('delete from platform.ads_managed_settings');
  await sql('delete from platform.tenant_operations');
});

type Put = { platform?: ManagedPlatform | null; tenant?: Customer | null; at?: string };
const subjectOf = (code: string, of: Customer | null): string =>
  ({ external_id: of?.externalId ?? EXTERNAL, account_id: of?.accountId ?? newId(), none: '' })[
    taskRule(code)?.subject ?? 'none'
  ];
/** Asks for a task as the server does. */
const put = (
  code: string,
  params: Record<string, unknown> | null = null,
  { platform = 'tiktok', tenant = a, at = NOW }: Put = {},
) =>
  putAdsTask({
    tenantId: tenant?.id ?? null,
    platform,
    code: code as never,
    subject: subjectOf(code, tenant),
    params: params as never,
    now: at,
  });
/** The customers' databases that were opened, by id. */
const watchOpened = (): string[] => {
  const opened: string[] = [];
  setStaffTenantAccessForTests({ opened: ({ tenantId }) => void opened.push(tenantId) });
  return opened;
};
const accessRows = (tenantId: string, action: string) =>
  getTenantDb(tenantId, 'admin').read((tx) =>
    tx.query<{ action: string; detail: Record<string, unknown>; staff: string }>(
      `select action, detail, actor_staff_id::text as staff from tenant.audit_log
        where tenant_id = $1::uuid and action = $2 order by at, id`,
      [tenantId, action],
    ),
  );

describe('the list of tasks', () => {
  /** What a task of this kind is given beside its customer. */
  const paramsOf = (code: string): Record<string, unknown> | null => {
    if (code === 'close_by_hand') return { why: 'unread' };
    if (code === 'open_by_hand') return { waiting: 4 };
    if (code === 'center_empty') return { needUnits: 1200 };
    if (code === 'advertiser_data') return { missing: ['city', 'trade'] };
    if (code === 'compare_invoices') return null;
    const ids = {
      accountId: a.accountId,
      depositId: newId(),
      chargeId: newId(),
      changeId: newId(),
    };
    return taskRule(code)?.subject === null ? ids : null;
  };
  /** Of our own center and of a platform, never of a customer. */
  const OF_NOBODY = ['center_empty', 'open_by_hand', 'compare_invoices', 'our_address'];

  it('the list of tasks needs no second call', async () => {
    const codes = [...Object.keys(TASKS), 'alarm_wrong_account'];
    for (const [i, code] of codes.entries()) {
      const at = new Date(Date.parse(NOW) + i * 1000).toISOString();
      await put(code, paramsOf(code), { tenant: OF_NOBODY.includes(code) ? null : a, at });
    }
    // The month comes with the comparison of the invoices (TADMS25a).
    await sql(
      `update platform.ads_tasks set params = params || '{"month":"2027-02"}'
        where code = 'invoice_mismatch'`,
    );
    await sql(
      `insert into platform.ads_managed_settings (key, value) values ('centerCurrency', '"EUR"')`,
    );
    const { tasks, kinds, nextCursor } = await list();
    expect(tasks.map((task) => task.code)).toEqual(codes);
    expect(nextCursor).toBeNull();

    for (const task of tasks) {
      const { code } = task;
      const rule = taskRule(code);
      expect(task, code).toMatchObject({
        platformName: 'TikTok',
        for: rule?.for,
        state: 'open',
        count: 1,
        link: platformLink(code, 'tiktok')?.url ?? null,
      });
      expect(task.codeText.length, code).toBeGreaterThan(40);
      expect(task.answers.map((one) => one.answer)).toEqual(rule?.answers);
      const ofCustomer = !OF_NOBODY.includes(code);
      expect(task.tenantName, code).toBe(ofCustomer ? 'Bakery' : null);
      // All of a task that staff do at the platform: which account, and its exact name.
      const account = { externalId: EXTERNAL, nameToType: 'Bakery x GmbH [abcdefgh2345]' };
      if (ofCustomer && rule?.for === 'staff') {
        expect(task, code).toMatchObject({ ...account, accountId: a.accountId });
      }
      expect(task.about, code).toEqual(
        code === 'trade_check' || code === 'trade_value'
          ? { kind: 'trade', id: 'locksmith', label: expect.stringMatching(/lock/i) }
          : code === 'page_check'
            ? { kind: 'page', id: 'page-1', label: 'Bakery Page' }
            : null,
      );
    }
    const of = (code: string) => tasks.find((task) => task.code === code);
    expect(of('invoice_mismatch')?.month).toBe('2027-02');
    expect(of('center_empty')).toMatchObject({ needMinor: 120_000, currency: 'EUR' });

    // Beside the list: each kind once, by a short name.
    expect(kinds.map((kind) => kind.code)).toEqual([...Object.keys(TASKS), 'alarm']);
    expect(new Set(kinds.map((kind) => kind.name)).size).toBe(kinds.length);
    for (const { name } of kinds) expect(name.length).toBeLessThan(45);

    // No member of the shape is empty in every row: what is over shows how it ended.
    await sql(
      `update platform.ads_tasks set state = 'done', done_at = $1::timestamptz, answer = 'again',
              done_by = $2::uuid, note = 'Looked at it' where code = 'our_mistake'`,
      [NOW, staffId],
    );
    const { tasks: done } = await list({ state: 'done' });
    expect(done).toHaveLength(1);
    expect(done[0]).toMatchObject({
      doneBy: { id: staffId, name: 'owner' },
      answer: 'again',
      note: 'Looked at it',
      whyNot: 'done',
    });
    const all = [...tasks, ...done] as TaskRow[];
    const empty = Object.keys(taskRowSchema.shape).filter((member) =>
      all.every((task) => {
        const value = task[member as keyof TaskRow];
        return value === null || (Array.isArray(value) && value.length === 0);
      }),
    );
    expect(empty).toEqual([]);
  });

  it('two queries for 100 rows, and each customer that needs it is read once', async () => {
    const many = (tenant: string | null, code: string, whom = 'staff', state = 'open') =>
      sql(
        `insert into platform.ads_tasks (id, tenant_id, platform, "for", code, subject, state,
                                         opened_at, last_at, done_at, done_by)
         select gen_random_uuid(), $1::uuid, 'tiktok', $3, $2, n::text, $4, $5::timestamptz,
                $5::timestamptz, case when $4 = 'done' then $5::timestamptz end,
                case when $4 = 'done' then $6::uuid end
           from generate_series(1, 50) n`,
        [tenant, code, whom, state, NOW, staffId],
      );
    // Nobody is opened for what the customer does itself, for a platform or for what is over.
    const opened = watchOpened();
    await many(null, 'account_unknown');
    await many(a.id, 'verification', 'tenant');
    asked.length = 0;
    expect((await list()).tasks).toHaveLength(100);
    expect(asked).toHaveLength(1);
    await many(a.id, 'money_left', 'staff', 'done');
    await many(b.id, 'money_left', 'staff', 'done');
    asked.length = 0;
    expect((await list({ state: 'done' })).tasks).toHaveLength(100);
    expect(asked).toHaveLength(2);
    expect(opened).toEqual([]);
    expect(asked[0]).toContain('ads_tasks');

    await sql('delete from platform.ads_tasks');
    await many(a.id, 'account_twice');
    await many(b.id, 'account_twice');
    const before = (await accessRows(a.id, 'staff_access.advertising_read')).length;
    asked.length = 0;
    expect((await list()).tasks).toHaveLength(100);
    expect(opened.sort()).toEqual([a.id, b.id].sort());
    expect(asked.filter((text) => /ads_tasks|platform\.tenants/.test(text))).toHaveLength(1);
    const rows = await accessRows(a.id, 'staff_access.advertising_read');
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)).toMatchObject({ staff: staffId, detail: { procedure: LIST } });
  });

  it('a customer that cannot be read does not cost the others the list', async () => {
    const logged: unknown[] = [];
    vi.spyOn(console, 'warn').mockImplementation((...args) => void logged.push(args));
    await put('trade_check', null, { tenant: a });
    await put('page_check', null, { tenant: a });
    await put('trade_check', null, { tenant: b });
    setStaffTenantAccessForTests({
      write: ({ tenantId }) => {
        if (tenantId === a.id) throw new Error('ZZMESSAGE of the database');
      },
    });
    const { tasks } = await list();
    const why = (of: Customer) =>
      tasks.filter((task) => task.tenantId === of.id).map((task) => task.whyNot);
    expect(why(a)).toEqual(['not_read', 'not_read']);
    expect(why(b)).toEqual([null]);
    expect(tasks.find((task) => task.tenantId === a.id)).toMatchObject({
      tenantName: 'Bakery',
      whyNotText: managedText('refusal.not_read'),
      about: null,
      nameToType: null,
    });
    expect(JSON.stringify([tasks, logged])).not.toContain('ZZMESSAGE');
    expect(logged).toEqual([['ads.staff_tasks_tenant_unread', { tenantId: a.id, error: 'Error' }]]);

    // While its deletion runs it is not opened at all.
    setStaffTenantAccessForTests(null);
    await sql(
      `insert into platform.tenant_operations (id, tenant_id, kind, state, not_before, lease_until)
       values ($1::uuid, $2::uuid, 'delete', 'running', now(), now() + interval '1 day')`,
      [newId(), a.id],
    );
    const opened = watchOpened();
    expect((await list()).tasks.map((task) => task.whyNot).sort()).toEqual([
      'not_read',
      'not_read',
      null,
    ]);
    expect(opened).toEqual([b.id]);
  });

  it('the name that was sent, else the one we would send; the Page by its own name only', async () => {
    const saved = { legal_name: 'Saved GmbH' };
    const entity = {
      id: newId(),
      code: 'MAIN',
      legal_name: 'Entity GmbH',
      base_currency: 'EUR',
      is_default: true,
    };
    const sent = await customer('Sent', '7333333333333333333', {
      ads_advertisers: saved,
      legal_entities: entity,
      ads_account_requests: {
        advertiser: { legalName: 'Sent GmbH' },
        // Another Page, which was named while its route was refused.
        identity_wanted: { id: 'page-2', name: 'Another Page' },
      },
    });
    const later = await customer('Later', '7444444444444444444', {
      ads_advertisers: saved,
      legal_entities: { ...entity, id: newId() },
    });
    const byEntity = await customer('ByEntity', '7555555555555555555', {
      ads_advertisers: { legal_name: null },
      legal_entities: { ...entity, id: newId() },
    });
    for (const tenant of [sent, later, byEntity]) await put('page_check', null, { tenant });
    const { tasks } = await list();
    const of = (one: Customer) => tasks.find((task) => task.tenantId === one.id);
    expect(of(sent)?.nameToType).toBe('Sent GmbH [abcdefgh2345]');
    expect(of(later)?.nameToType).toBe('Saved GmbH [abcdefgh2345]');
    expect(of(byEntity)?.nameToType).toBe('Entity GmbH [abcdefgh2345]');
    // Staff would say yes to the wrong Page.
    expect(of(sent)?.about).toEqual({ kind: 'page', id: 'page-1', label: 'page-1' });
    expect(JSON.stringify(tasks)).not.toContain('Another Page');
  });

  it('who may only read sees the answers and may give none', async () => {
    await put('trade_check');
    await put('our_mistake');
    for (const task of (await list({}, [READ])).tasks) {
      expect(task, task.code).toMatchObject({ mayAct: false, whyNot: 'no_right' });
      expect(task.answers.length).toBeGreaterThan(0);
    }
    expect((await list()).tasks.map((task) => task.mayAct)).toEqual([true, true]);
  });

  it('a customer that was read and named nothing: nothing to check', async () => {
    const { tenantId } = await createTestTenant();
    const empty = { ...a, id: tenantId };
    await put('trade_check', null, { tenant: empty });
    await put('page_check', null, { tenant: empty });
    // Without a platform the trade is still the customer's.
    await put('trade_check', null, { platform: null });
    const { tasks } = await list();
    const of = (id: string) => tasks.filter((task) => task.tenantId === id);
    expect(of(tenantId).map((task) => task.whyNot)).toEqual([
      'nothing_to_check',
      'nothing_to_check',
    ]);
    expect(of(a.id)[0]).toMatchObject({ mayAct: true, about: { id: 'locksmith' } });
  });

  it('the oldest first, page by page, none twice and none left out', async () => {
    // Three share each instant, and instants differ by a microsecond, which a Date does not hold.
    await sql(
      `insert into platform.ads_tasks (id, platform, "for", code, subject, opened_at, last_at)
       select gen_random_uuid(), 'meta', case when n % 2 = 0 then 'staff' else 'tenant' end,
              'account_unknown', n::text,
              $1::timestamptz + (n / 3) * interval '1 microsecond', $1::timestamptz
         from generate_series(1, 230) n`,
      [NOW],
    );
    const right = (
      await sql('select id::text as id from platform.ads_tasks order by opened_at, id')
    ).map((row) => row.id);
    const got: string[] = [];
    const sizes: number[] = [];
    let cursor: string | null = null;
    do {
      const page: TaskList = await list({ cursor });
      got.push(...page.tasks.map((task) => task.id));
      sizes.push(page.tasks.length);
      cursor = page.nextCursor;
    } while (cursor !== null);
    expect(sizes).toEqual([100, 100, 30]);
    expect(got).toEqual(right);

    const encoded = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    for (const bad of [
      'x',
      encoded(null),
      encoded(['2027-02-30T00:00:00.000000Z', newId()]),
      encoded(['2027-03-01T10:00:00.000000Z', "' or true"]),
      encoded(['2027-03-01T10:00:00.000000Z', newId(), 1]),
    ]) {
      const res = await call(LIST, { cursor: bad });
      expect(res, bad).toMatchObject({
        status: 422,
        data: { data: { issues: [{ path: 'cursor', code: 'invalid_cursor' }] } },
      });
    }
  });

  it('each filter, alone and with another', async () => {
    await put('our_mistake', null, { platform: 'google' });
    await put('our_mistake', null, { tenant: b, platform: 'meta' });
    await put('verification', null, { platform: 'google' });
    await put('alarm_wrong_account');
    await put('alarm_created_twice');
    await put('our_address', null, { tenant: null, platform: 'microsoft' });
    await sql(
      `update platform.ads_tasks set state = 'done', done_at = $1::timestamptz where code = 'verification'`,
      [NOW],
    );
    const found = async (input: Record<string, unknown>) =>
      (await list(input)).tasks.map((task) => `${task.code} ${task.platform}`).sort();
    expect(await found({ for: 'tenant' })).toEqual([]);
    expect(await found({ for: 'tenant', state: 'done' })).toEqual(['verification google']);
    expect(await found({ for: 'staff', platform: 'google' })).toEqual(['our_mistake google']);
    expect(await found({ code: 'our_mistake' })).toEqual([
      'our_mistake google',
      'our_mistake meta',
    ]);
    expect(await found({ code: 'our_mistake', tenantId: b.id })).toEqual(['our_mistake meta']);
    expect(await found({ code: 'alarm' })).toEqual([
      'alarm_created_twice tiktok',
      'alarm_wrong_account tiktok',
    ]);
    expect(await found({ code: 'alarm_wrong_account' })).toEqual(['alarm_wrong_account tiktok']);
    expect(await found({ code: 'a_later_code' })).toEqual([]);
    expect(await found({ tenantId: a.id.toUpperCase() })).toHaveLength(3);
    for (const bad of [{ code: "x' or 1=1" }, { platform: 'amazon' }, { state: 'all' }, { x: 1 }]) {
      expect((await call(LIST, bad)).status, JSON.stringify(bad)).toBe(400);
    }
  });

  it('a task without a customer', async () => {
    const opened = watchOpened();
    await put('account_unknown', null, { tenant: null });
    const { tasks } = await list();
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      tenantId: null,
      tenantName: null,
      externalId: EXTERNAL,
      nameToType: null,
      mayAct: true,
    });
    expect(opened).toEqual([]);
  });

  it('nothing of customer B comes under customer A', async () => {
    // Attack: a task of A that names the account of B, and a place in the list of B.
    await put('deposit_unclear', { accountId: b.accountId, depositId: newId() });
    await put('account_twice', null, { tenant: { ...a, externalId: b.externalId } });
    await put('trade_check', null, { tenant: b, at: '2027-02-01T10:00:00.000Z' });
    const ofA = await list({ tenantId: a.id });
    expect(ofA.tasks.map((task) => task.tenantId)).toEqual([a.id, a.id]);
    for (const task of ofA.tasks) expect(task.nameToType).toBeNull();
    expect(ofA.tasks.find((task) => task.code === 'deposit_unclear')?.externalId).toBeNull();
    expect(JSON.stringify(ofA)).not.toMatch(new RegExp(`${b.id}|Locks`));
    const [first] = (await list({ tenantId: b.id })).tasks;
    const cursor = Buffer.from(
      JSON.stringify([first?.openedAt.replace('Z', '000Z'), first?.id]),
    ).toString('base64url');
    const after = await list({ tenantId: a.id, cursor });
    expect(after.tasks.map((task) => task.tenantId)).toEqual([a.id, a.id]);
    // A customer nobody has: no row, and no word on it.
    expect((await list({ tenantId: newId() })).tasks).toEqual([]);
  });
});

const auditOf = (action: string) =>
  sql(
    `select staff_id::text as staff, target, detail from platform.staff_audit
      where action = $1 order by at, id`,
    [action],
  );

describe('a task for a customer', () => {
  it('is asked for, with a row in both logs, and counted when it is asked for again', async () => {
    const input = { tenantId: a.id, platform: 'meta', code: 'page_access' };
    const before = Date.now();
    expect(await call(ADD, input)).toEqual({ status: 200, data: { ok: true } });
    expect((await call(ADD, { ...input, tenantId: a.id.toUpperCase() })).status).toBe(200);
    const [row, ...more] = await sql('select * from platform.ads_tasks');
    expect(more).toEqual([]);
    expect(row).toMatchObject({
      tenant_id: a.id,
      platform: 'meta',
      for: 'tenant',
      code: 'page_access',
      state: 'open',
      count: 2,
      params: {},
    });
    expect(Number(row?.opened_at)).toBeGreaterThanOrEqual(before);

    const [entry] = await auditOf(ADD);
    expect(entry).toMatchObject({
      staff: staffId,
      target: `tenant:${a.id}`,
      detail: { input: { platform: 'meta', code: 'page_access' } },
    });
    const [opened] = await accessRows(a.id, 'staff_access.advertising_write');
    expect(opened).toMatchObject({ staff: staffId, detail: { procedure: ADD } });
    const [change] = await accessRows(a.id, 'advertising.task.asked');
    expect(change).toMatchObject({
      staff: staffId,
      detail: { platform: 'meta', code: 'page_access' },
    });
  });

  it('refuses what no customer could do, and writes nothing', async () => {
    const audited = (await auditOf(ADD)).length;
    const input = { tenantId: a.id, platform: 'google', code: 'verification' };
    // Neither has a page to give access to; TikTok's account is linked by an invitation.
    for (const platform of ['google', 'microsoft', 'tiktok']) {
      expect(await call(ADD, { ...input, platform, code: 'page_access' }), platform).toMatchObject({
        status: 422,
        data: { data: { issues: [{ path: 'platform', code: 'not_at_platform' }] } },
      });
    }
    for (const over of [
      { code: 'trade_check' },
      { code: 'deposit_unclear' },
      { platform: 'amazon' },
      { tenantId: 'x' },
      { note: 'Call me' },
    ]) {
      expect((await call(ADD, { ...input, ...over })).status, JSON.stringify(over)).toBe(400);
    }
    const unknown = await call(ADD, { ...input, tenantId: newId() });
    expect(unknown).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
    expect(await count('platform.ads_tasks')).toBe(0);
    expect(await auditOf(ADD)).toHaveLength(audited);
  });

  it('is not written when the row in the log of the customer cannot be', async () => {
    setStaffTenantAccessForTests({
      write: () => {
        throw new Error('no log today');
      },
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const input = { tenantId: a.id, platform: 'google', code: 'verification' };
    expect((await call(ADD, input)).status).toBe(500);
    expect(await count('platform.ads_tasks')).toBe(0);
  });
});

const ADDRESS = {
  street: 'ZZStreet 1',
  city: 'Berlin',
  region: '',
  postalCode: '10115',
  country: 'DE',
};
/** A right value for each key, and what is stored of it. */
const VALUES: Record<SettingKey, [value: unknown, type: string, stored?: unknown]> = {
  opening: [
    { all: true, google: true },
    'object',
    { all: true, google: true, meta: false, microsoft: false, tiktok: false, linkedin: false },
  ],
  slots: [{ google: { active: 60 } }, 'object'],
  deposits: [{ on: true }, 'object'],
  heldTrades: [['locksmith', 'other'], 'array'],
  tiktokTrades: [{ bakery: '290000000000000001' }, 'object'],
  ourAddress: [ADDRESS, 'object'],
  centerCurrency: ['EUR', 'string'],
  leaveAfterDays: [30, 'number'],
  ourLegalName: ['  ZZName GmbH ', 'string', 'ZZName GmbH'],
};
const KEYS = Object.keys(settingSchemas) as SettingKey[];

const settings = async (permissions?: StaffPermission[]) => {
  const res = await call(GET, undefined, permissions);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return settingsViewSchema.parse(res.data);
};

describe('who may do what', () => {
  const set = (key: string, value: unknown) => ({ key, value, version: 0 });
  const MATRIX: [name: string, input: () => unknown, needs: StaffPermission[]][] = [
    [LIST, () => ({}), [READ]],
    [GET, () => undefined, [READ]],
    [ADD, () => ({ tenantId: a.id, platform: 'google', code: 'verification' }), [MANAGE]],
    ...KEYS.map((key): [string, () => unknown, StaffPermission[]] => [
      SET,
      () => set(key, VALUES[key][0]),
      key === 'deposits' || key === 'slots' ? [MANAGE, MONEY] : [MANAGE],
    ]),
  ];

  it.each(MATRIX)('%s (%#)', async (name, input, needs) => {
    for (const missing of needs) {
      const others = STAFF_PERMISSIONS.filter((permission) => permission !== missing);
      const res = await call(name, input(), others);
      expect(res, `without ${missing}`).toMatchObject({ status: 403, data: { code: 'FORBIDDEN' } });
    }
    expect(await count('platform.ads_managed_settings')).toBe(0);
    expect(await count('platform.ads_tasks')).toBe(0);
    expect((await adminTestApp({ session: null }).call(name, input())).status).toBe(401);
    expect((await call(name, input(), needs)).status).toBe(200);
  });

  it('manage alone reaches neither deposits nor slots', async () => {
    const tries: unknown[] = [
      set('deposits', { on: true }),
      set('slots', { meta: { active: 500 } }),
      set('Deposits', { on: true }),
      set('DEPOSITS', { on: true }),
      set(' deposits', { on: true }),
      set('deposits\u0000', { on: true }),
      { ...set('opening', { all: false }), key: ['opening', 'deposits'] },
      { ...set('opening', { all: false }), deposits: { on: true } },
      { ...set('opening', { all: false }), Key: 'deposits' },
      set('opening', { all: false, deposits: { on: true } }),
      set('opening', { all: false, slots: { meta: { active: 500 } } }),
      set('tiktokTrades', { deposits: '1' }),
      set('tiktokTradeList', [{ id: '1', name: 'Food', parentId: null }]),
      set('__proto__', { on: true }),
    ];
    for (const input of tries) {
      const { status } = await call(SET, input, [READ, MANAGE]);
      expect([400, 403, 422], JSON.stringify(input)).toContain(status);
    }
    // A body that names the key twice: the last one counts, for the gate as for the row.
    const twice = '{"json":{"key":"opening","version":0,"value":{"on":true},"key":"deposits"}}';
    const res = await appOf([READ, MANAGE]).fetch(
      new Request('https://admin.erp.test/api/rpc/advertising/managedSettings/set', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: twice,
      }),
    );
    expect(res.status).toBe(403);
    expect(await sql('select key from platform.ads_managed_settings')).toEqual([]);
    expect((await settings([READ, MANAGE])).settings).toMatchObject({
      deposits: { mayAct: false, whyNot: 'no_right', needs: MONEY },
      slots: { mayAct: false },
      opening: { mayAct: true, needs: MANAGE },
    });
    // Money without manage does not pass the gate, and the view says so.
    expect((await settings([READ, MONEY])).settings.deposits.mayAct).toBe(false);
    expect((await settings([READ])).settings.opening.mayAct).toBe(false);
  });
});

describe('the settings', () => {
  it('nothing is set: the closed defaults, and why no money may go in', async () => {
    const got = await settings();
    for (const key of KEYS) {
      expect(got.settings[key], key).toMatchObject({ state: 'unset', version: 0, setBy: null });
    }
    expect(got.settings.opening.value.all).toBe(false);
    expect(got.settings.deposits.value.on).toBe(false);
    expect(got.places).toHaveLength(5);
    expect(got.places[0]).toMatchObject({ platformName: 'Google Ads', used: 0, left: 15 });
    expect(got.tiktokTradeList).toBeNull();
    expect(got.spendingRefused?.code).toBe('no_invoice_comparison');
    // Both switches on, and the gate is shut all the same.
    for (const key of ['opening', 'deposits'] as const) {
      expect((await call(SET, { key, value: VALUES[key][0], version: 0 })).status).toBe(200);
    }
    const on = await settings();
    expect([on.settings.opening.value.google, on.settings.deposits.value.on]).toEqual([true, true]);
    expect(on.spendingRefused?.code).toBe('no_invoice_comparison');
  });

  it('why no money may go in is asked at each call: gone with a comparison, back without one', async () => {
    registerInvoiceComparison('stand-in');
    try {
      expect((await settings()).spendingRefused).toBeNull();
    } finally {
      resetInvoiceComparisonForTests();
    }
    expect((await settings()).spendingRefused?.code).toBe('no_invoice_comparison');
  });

  it('why no money may go in is told to whoever may read the settings, without the right to money too', async () => {
    expect((await settings([READ])).spendingRefused?.code).toBe('no_invoice_comparison');
  });

  it.each(KEYS)('%s is set, read again and refused on an old version', async (key) => {
    const [value, type, stored = value] = VALUES[key];
    const audited = (await auditOf(SET)).length;
    const first = await call(SET, { key, value, version: 0 });
    expect(first, JSON.stringify(first.data)).toMatchObject({ status: 200, data: { version: 1 } });
    const read = () =>
      sql(
        `select value, jsonb_typeof(value) as type, version, set_by::text as set_by
           from platform.ads_managed_settings where key = $1`,
        [key],
      );
    expect(await read()).toEqual([{ value: stored, type, version: 1, set_by: staffId }]);

    const one = (await settings()).settings[key];
    expect(one).toMatchObject({
      state: 'set',
      version: 1,
      setBy: { id: staffId, name: 'owner' },
      setAt: expect.any(String),
      mayAct: true,
    });
    if (key !== 'slots') expect(one.value).toEqual(stored);

    // An old version, and one nobody has had: the present value comes back and nothing is written.
    for (const version of [0, 2]) {
      const late = await call(SET, { key, value, version });
      expect(late).toMatchObject({ status: 409, data: { code: 'CONFLICT' } });
      const { data } = late.data as { data: unknown };
      expect(settingConflictSchema.parse(data)).toEqual({
        reason: 'changed_since',
        value: one.value,
        version: 1,
      });
    }
    expect((await read())[0]?.version).toBe(1);
    expect(await call(SET, { key, value, version: 1 })).toMatchObject({ data: { version: 2 } });

    // One audit row for each change, and never our own name or address in it.
    const rows = (await auditOf(SET)).slice(audited);
    expect(rows).toHaveLength(2);
    const own = key === 'ourAddress' || key === 'ourLegalName';
    expect(rows[0]).toEqual({
      staff: staffId,
      target: `advertising:setting:${key}`,
      detail: {
        input: { key, value: REDACTED, version: 0 },
        requestId: expect.any(String),
        version: 1,
        ...(own ? {} : { set: stored }),
      },
    });
    expect(JSON.stringify(rows)).not.toMatch(/ZZ/);
  });

  it('of two first settings at once one is stored', async () => {
    const put = (on: boolean) => call(SET, { key: 'deposits', value: { on }, version: 0 });
    const both = await Promise.all([put(true), put(false)]);
    expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
    const won = both.findIndex((res) => res.status === 200) === 0;
    const lost = both.find((res) => res.status === 409)?.data as { data: unknown };
    expect(lost.data).toEqual({ reason: 'changed_since', value: { on: won }, version: 1 });
    expect((await settings()).settings.deposits.value.on).toBe(won);
  });

  it('of four changes of one version at once one is stored', async () => {
    const put = (days: number, version: number) =>
      call(SET, { key: 'leaveAfterDays', value: days, version });
    expect((await put(10, 0)).status).toBe(200);
    const all = await Promise.all([11, 12, 13, 14].map((days) => put(days, 1)));
    expect(all.map((res) => res.status).sort()).toEqual([200, 409, 409, 409]);
    const won = 11 + all.findIndex((res) => res.status === 200);
    expect((await settings()).settings.leaveAfterDays).toMatchObject({ value: won, version: 2 });
  });

  it.each<[string, SettingKey, unknown, string]>([
    ['an unknown member', 'opening', { all: true, amazon: true }, 'value'],
    ['a member in capitals', 'opening', { all: true, Google: true }, 'value'],
    ['a word for yes', 'opening', { all: 'yes' }, 'all'],
    ['a switch as a number', 'deposits', { on: 1 }, 'on'],
    ['null', 'deposits', null, 'value'],
    ['a JSON text', 'deposits', '{"on":true}', 'value'],
    ['10^15 places', 'slots', { meta: { active: 1e15 } }, 'meta.active'],
    ['places below 0', 'slots', { meta: { perWeek: -1 } }, 'meta.perWeek'],
    ['an empty list of held trades', 'heldTrades', [], 'value'],
    ['a trade nobody knows', 'heldTrades', ['locksmiths'], '0'],
    ['a number with a letter', 'tiktokTrades', { bakery: '29O' }, 'bakery'],
    ['an address without a state', 'ourAddress', { ...ADDRESS, country: 'US' }, 'region'],
    ['a street too long', 'ourAddress', { ...ADDRESS, street: 'x'.repeat(36) }, 'street'],
    ['days of nobody', 'leaveAfterDays', 0, 'value'],
  ])('refuses %s', async (_what, key, value, path) => {
    const res = await call(SET, { key, value, version: 0 });
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    const { issues } = (res.data as { data: { issues: { path: string }[] } }).data;
    expect(issues.map((issue) => issue.path)).toEqual([path]);
    expect(await count('platform.ads_managed_settings')).toBe(0);
  });

  it('refuses a call without a value, a version or a key it knows', async () => {
    for (const input of [
      { key: 'deposits', version: 0 },
      { key: 'deposits', value: { on: true } },
      { key: 'deposits', value: { on: true }, version: -1 },
      { key: 'deposits', value: { on: true }, version: '0' },
      { key: 'tiktokTradeList', value: [], version: 0 },
    ]) {
      expect((await call(SET, input)).status, JSON.stringify(input)).toBe(400);
    }
    expect(await count('platform.ads_managed_settings')).toBe(0);
  });

  it('says which held trades a new list frees', async () => {
    const set = async (value: string[], version: number) =>
      (await call(SET, { key: 'heldTrades', value, version })).data as {
        freedTrades: { key: string; label: string }[];
      };
    const keys = (answer: { freedTrades: { key: string }[] }) =>
      answer.freedTrades.map((trade) => trade.key);
    // Nothing was stored: the list by default is what it replaces.
    const { value: held } = (await settings()).settings.heldTrades;
    const first = await set(['locksmith', 'bakery'], 0);
    expect(keys(first)).toEqual(held.filter((trade) => trade !== 'locksmith'));
    expect(keys(first)).toContain('other');
    expect(first.freedTrades[0]?.label).toMatch(/[A-Z]/);
    expect(keys(await set(['locksmith', 'other'], 1))).toEqual(['bakery']);
    expect(keys(await set(['locksmith', 'other', 'finance'], 2))).toEqual([]);
  });

  it('what came another way than by staff has no instant', async () => {
    await call(SET, { key: 'centerCurrency', value: 'EUR', version: 0 });
    await sql(
      `update platform.ads_managed_settings set value = '"USD"', version = 2, set_by = null`,
    );
    expect((await settings()).settings.centerCurrency).toMatchObject({
      value: 'USD',
      version: 2,
      setBy: null,
      setAt: null,
    });
  });

  it("TikTok's list stands beside our numbers", async () => {
    const trades = [{ id: '29', name: 'Food', parentId: null }];
    await sql(
      `insert into platform.ads_managed_settings (key, value)
       values ('tiktokTradeList', $1::text::jsonb), ('a_later_key', '1')`,
      [JSON.stringify(trades)],
    );
    expect((await settings()).tiktokTradeList).toEqual(trades);
  });

  it('the places are those that the taking of a place counts', async () => {
    const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
    const slot = (
      platform: string,
      state: string,
      at: string,
      tenant: string | null,
      ext: string,
    ) =>
      sql(
        `insert into platform.ads_slots (id, platform, tenant_id, state, asked_at, seen_at, taken_at,
                                         freed_at, closed_at, external_id)
         values (gen_random_uuid(), $1, $2::uuid, $3, $4::timestamptz, $4::timestamptz,
                 case when $3 <> 'waiting' then $4::timestamptz end,
                 case when $3 = 'freed' then $4::timestamptz end,
                 case when $3 = 'freed' then $4::timestamptz end,
                 case when $3 in ('used', 'freed') then $5 end)`,
        [platform, tenant, state, at, ext],
      );
    for (const platform of ['google', 'meta']) {
      await slot(platform, 'used', ago(24 * 30), a.id, `${platform}1`);
      await slot(platform, 'held', ago(1), b.id, '');
      await slot(platform, 'freed', ago(24), null, `${platform}2`);
    }
    await slot('tiktok', 'waiting', ago(1), a.id, '');
    await slot('tiktok', 'waiting', ago(37), b.id, '');
    const { places } = await settings();
    const of = (platform: string) => places.find((place) => place.platform === platform);
    // A place given back counts no more at Google, and for good at Meta (5 at most).
    expect(of('google')).toMatchObject({ used: 2, thisWeek: 2, waiting: 0, left: 13 });
    expect(of('meta')).toMatchObject({ used: 3, thisWeek: 2, active: 5, left: 2 });
    // Who has not asked again for 36 hours holds nobody up.
    expect(of('tiktok')).toMatchObject({ used: 0, waiting: 1, left: 100 });
  });
});
