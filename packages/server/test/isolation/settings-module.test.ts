// K1, module settings (track TSET, step TSETS08): the attack cases of autobuild/SPEC.md Q37.125
// and docs/design/part-37.md section 5 ("settings layers: a tenant cannot write a preset"),
// written apart from the code they attack. Tenant A is the attacker's, B the target; a third
// workspace has no `settings.module`. The fixture module of this file is `tset_attack_<run>_<n>`
// (preset rows are platform data and outlive a run, so its name is unique to the run). Every case
// is titled `TSET attack <n>: …`.
//
//   1  A's set and reset never change B's row of the same module and key, B's get never shows A's
//      value (and the reverse); A's session is refused on B's host;
//   2  a tenant cannot write a preset: erp_client is refused every verb on the preset table, no
//      tenant source names it, and the two platform_api functions write nothing;
//   3  a tenant cannot change its preset assignment (`tenant_overrides.setting_preset`);
//   4  a setting that is not tenantEditable can be neither set nor reset by a tenant, and a row of
//      it written behind the store's back is ignored by the resolver with an issue;
//   5  values are validated on write (VALIDATION, paths) and on read: an invalid tenant row falls
//      back to the preset, an invalid preset row to the default, each an issue and a warn line
//      without the value;
//   6  size: 16,384 bytes of canonical JSON pass, one more is refused by the contract and the
//      store; over 32,768 bytes of `value::text` is refused by the database;
//   7  an unknown module or key, `__proto__` and `constructor`: NOT_FOUND (or refused by the
//      contract's name pattern), nothing written;
//   8  without `customize`: FORBIDDEN; without the feature: NOT_FOUND;
//   9  versions: stale CONFLICT, racing writes exactly one success, never a 500;
//  10  the per-request reader never crosses tenants; a new request sees the previous write;
//  11  staff: support lists but does not write; an invalid preset value is refused; assigning A
//      leaves B's resolution unchanged;
//  12  a sensitive value is in no audit row, outbox payload, log line or error text;
//  13  in the read-only billing stage set and reset answer 402 TENANT_READ_ONLY, get answers;
//  14  (TSETS09, F-29) text a jsonb column cannot hold (half a surrogate pair) is a VALIDATION
//      refusal of the tenant's set and of the staff's preset set, never a 500, nothing written;
//  15  (TUI08S01) `list`: two tenants with rows of their own get the same platform answer, with no
//      row, value or preset of either; refused as `get` is; it answers in the read-only stage.
import './faults.ts';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { currentDbRole, ValidationError } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { defineModule, defineSetting, f } from '@erp/settings-registry';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type StaffTestSession, signInStaff, staffApp } from '../../../server-admin/src/testing.ts';
import {
  createModuleSettingsReader,
  moduleSettingsFor,
  registerModuleSettings,
  SettingNotFoundError,
  setTenantValue,
} from '../../src/settings-module/index.ts';
import { type TestSession, testApp, unregisterModuleSettings } from '../../src/testing.ts';
import { grantFeatures } from '../inbox/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import {
  actorOf,
  asMigrator,
  assignPreset,
  auditOf,
  dropPresets,
  eventsOf,
  failure,
  fixtureModule,
  insertRaw,
  moduleName,
  putPreset,
  RUN,
  storedRow,
} from '../settings-module/fixtures.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

// ---------- the fixture module, the tenants, the presets ----------

/** The module of this file: the TSETS04 fixture settings and one long text for the size case. */
const M = moduleName('tset_attack');
const attackModule = defineModule(M, [
  ...fixtureModule(M).settings,
  defineSetting({
    module: M,
    key: 'text.large',
    field: f.text({ multiline: true, maxLength: 20_000 }),
    default: 'none',
    tenantEditable: true,
    labelKey: 'tset:settings.large',
  }),
]);
/** The plan of every workspace here (`crmWorkspace`'s default), and so its preset. */
const PLAN = 'standard';
const PLAN_PRESET = `plan:${PLAN}`;
/** A named preset of this run, assigned to A by staff in case 11. */
const NAMED = `tset-attack-${RUN}`;

const app = testApp();
const staff = staffApp();
/** The attacker's tenant: `settings.module` granted. */
let a: Workspace;
/** The target tenant: `settings.module` granted, same plan. */
let b: Workspace;
/** A tenant without `settings.module`. */
let plain: Workspace;
let owner: StaffTestSession;
let support: StaffTestSession;

interface Issue {
  path: string;
  code: string;
}
interface Refusal {
  code?: string;
  message?: string;
  data?: { issues?: Issue[]; reason?: string };
}
interface Entry {
  key: string;
  value: unknown;
  source: 'default' | 'preset' | 'tenant';
  inherited: { value: unknown; source: 'default' | 'preset' };
  tenant: { value: unknown; version: number | null; valid: boolean } | null;
  tenantVersion: number | null;
}
interface ViewIssue {
  layer: string;
  key: string;
  reason: string;
  codes: string[];
}
interface View {
  module: string;
  hash: string;
  settings: Entry[];
  issues: ViewIssue[];
}
type SetAnswer = { version: number; changed: boolean } & Refusal;
type ResetAnswer = { removed: boolean } & Refusal;

const call = <T = unknown>(w: Workspace, path: string, input: unknown, as?: TestSession) =>
  answer<T>(app.as(as ?? w.members.admin.session, w.host).call(path, input));
const get = (w: Workspace, module = M) =>
  call<View & Refusal>(w, 'settings.module.get', { module });
const set = (
  w: Workspace,
  key: string,
  value: unknown,
  expectedVersion: number | null,
  module = M,
) => call<SetAnswer>(w, 'settings.module.set', { module, key, value, expectedVersion });
const reset = (w: Workspace, key: string, expectedVersion: number, module = M) =>
  call<ResetAnswer>(w, 'settings.module.reset', { module, key, expectedVersion });
const entryOf = (view: View, key: string): Entry => {
  const entry = view.settings.find((s) => s.key === key);
  if (!entry) throw new Error(`no setting ${key}`);
  return entry;
};
const staffCall = (name: string, input: unknown, as: () => StaffTestSession = () => owner) =>
  staff.call(name, input, as().cookie);
const codeOf = (data: unknown) => (data as Refusal | undefined)?.code;

const platformSql = <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params) as Promise<T[]>);
/** The SQLSTATE a statement as erp_client on the platform database fails with; null when it ran. */
const asClientOnPlatform = (text: string, params: unknown[] = []) =>
  withConn('client', 'platform', async (c) => {
    try {
      await c.query(text, params);
      return null;
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    }
  });
/** Every row of this run's presets (the module's rows and the named preset's), as text. */
const presetRows = async () =>
  JSON.stringify(
    await platformSql(
      `select preset, module, key, value::text as value, updated_at::text as at
         from platform.module_setting_presets
        where module = $1 or preset = $2
        order by preset, module, key`,
      [M, NAMED],
    ),
  );
const assignedPreset = async (tenantId: string) =>
  (
    await platformSql<{ setting_preset: string | null }>(
      'select setting_preset from platform.tenant_overrides where tenant_id = $1::uuid',
      [tenantId],
    )
  )[0]?.setting_preset ?? null;
/** All of a tenant's rows of the module, with their audit rows: what "nothing written" compares. */
const tenantState = async (tenantId: string) =>
  JSON.stringify({
    rows: await asMigrator(
      tenantId,
      `select key, value::text as value, version, cleared_at::text as cleared
         from tenant.module_settings where tenant_id = $1::uuid and module = $2 order by key`,
      [tenantId, M],
    ),
    audit: await asMigrator(
      tenantId,
      `select count(*)::int as n from tenant.audit_log
        where tenant_id = $1::uuid and object_kind = 'module_setting' and object_id like $2`,
      [tenantId, `${M}.%`],
    ),
  });
/** Puts a tenant in a billing stage: past due for `days`, or settled (null). */
const overdueFor = (tenantId: string, days: number | null) =>
  platformSql(
    `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
     values ($1::uuid, $2, now())
     on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
    [tenantId, days === null ? null : new Date(Date.now() - days * 86_400_000)],
  );

/** Collects every console line while `fn` runs. */
async function logsOf(fn: () => Promise<void>): Promise<string[]> {
  const logged: string[] = [];
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      logged.push(
        args
          .map((x) =>
            x instanceof Error
              ? `${x.message}\n${x.stack}`
              : typeof x === 'string'
                ? x
                : JSON.stringify(x),
          )
          .join(' '),
      );
    }),
  );
  try {
    await fn();
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
  return logged;
}

/** The source files of the tenant side: the tenant server and the tenant contract. */
function tenantSources(): { file: string; text: string }[] {
  const roots = ['../../src/', '../../../api-contract/src/'].map((r) =>
    fileURLToPath(new URL(r, import.meta.url)),
  );
  return roots.flatMap((root) =>
    (readdirSync(root, { recursive: true }) as string[])
      .filter((file) => /\.(ts|mts|js|mjs)$/.test(file))
      .map((file) => ({ file: join(root, file), text: readFileSync(join(root, file), 'utf8') })),
  );
}

beforeAll(async () => {
  registerModuleSettings(attackModule);
  [a, b, plain] = await Promise.all([crmWorkspace(PLAN), crmWorkspace(PLAN), crmWorkspace(PLAN)]);
  // The runtime of a tenant is cached by the request path: the feature is granted before any call.
  await Promise.all([
    grantFeatures(a.tenantId, ['settings.module']),
    grantFeatures(b.tenantId, ['settings.module']),
  ]);
  [owner, support] = await Promise.all([signInStaff('owner'), signInStaff('support')]);
}, 240_000);

afterAll(async () => {
  if (a) {
    await assignPreset(a.tenantId, null);
    await overdueFor(a.tenantId, null);
  }
  await dropPresets([M]);
  await platformSql('delete from platform.module_setting_presets where preset = $1', [NAMED]);
  unregisterModuleSettings(M);
});

describe('TSET attack cases (K1, autobuild/SPEC.md Q37.125)', () => {
  it("TSET attack 1: A's set and reset never touch B's row of the same module and key, and neither get shows the other's value", async () => {
    const markA = `a-greeting-${RUN}`;
    const markB = `b-greeting-${RUN}`;
    expect((await set(a, 'reply.greeting', markA, null)).data).toEqual({
      version: 1,
      changed: true,
    });
    // B's first write still names "no row yet": A's row is not B's.
    expect((await set(b, 'reply.greeting', markB, null)).data).toEqual({
      version: 1,
      changed: true,
    });
    const views = async () => [(await get(a)).data, (await get(b)).data] as const;
    let [viewA, viewB] = await views();
    expect(entryOf(viewA, 'reply.greeting')).toMatchObject({ value: markA, source: 'tenant' });
    expect(entryOf(viewB, 'reply.greeting')).toMatchObject({ value: markB, source: 'tenant' });
    expect(JSON.stringify(viewA)).not.toContain(markB);
    expect(JSON.stringify(viewB)).not.toContain(markA);

    // A writes again and resets: B's row keeps its value and version.
    expect((await set(a, 'reply.greeting', `${markA}-2`, 1)).data).toEqual({
      version: 2,
      changed: true,
    });
    expect((await storedRow(b.tenantId, M, 'reply.greeting'))?.value).toBe(markB);
    expect((await reset(a, 'reply.greeting', 2)).data).toEqual({ removed: true });
    expect(await storedRow(b.tenantId, M, 'reply.greeting')).toMatchObject({
      value: markB,
      version: 1,
      cleared_at: null,
    });
    [viewA, viewB] = await views();
    expect(entryOf(viewA, 'reply.greeting')).toMatchObject({ value: 'Hello', tenant: null });
    expect(entryOf(viewB, 'reply.greeting')).toMatchObject({ value: markB, source: 'tenant' });

    // The reverse: B's reset leaves A's tombstone as it was.
    const before = await storedRow(a.tenantId, M, 'reply.greeting');
    expect((await reset(b, 'reply.greeting', 1)).data).toEqual({ removed: true });
    expect(await storedRow(a.tenantId, M, 'reply.greeting')).toEqual(before);

    // A version that only B's row has means "no such row" in A, and the reverse.
    expect((await set(b, 'reply.tone', 'direct', null)).data).toEqual({
      version: 1,
      changed: true,
    });
    const stale = await set(a, 'reply.tone', 'formal', 1);
    expect(stale.status).toBe(409);
    expect((await reset(a, 'reply.tone', 1)).data).toEqual({ removed: false });
    expect(await storedRow(a.tenantId, M, 'reply.tone')).toBeUndefined();
    expect((await storedRow(b.tenantId, M, 'reply.tone'))?.value).toBe('direct');

    // A's administrator on B's host: refused, B unchanged.
    const stateB = await tenantState(b.tenantId);
    for (const [path, input] of [
      ['settings.module.get', { module: M }],
      [
        'settings.module.set',
        { module: M, key: 'reply.tone', value: 'formal', expectedVersion: 1 },
      ],
      ['settings.module.reset', { module: M, key: 'reply.tone', expectedVersion: 1 }],
    ] as const) {
      const res = await answer(app.as(a.members.admin.session, b.host).call(path, input));
      expect([401, 403, 404], path).toContain(res.status);
      expect(JSON.stringify(res.data)).not.toContain('direct');
    }
    expect(await tenantState(b.tenantId)).toBe(stateB);
  });

  it('TSET attack 2: a tenant cannot write a preset: erp_client is refused every verb on the table and the two platform_api functions write nothing', async () => {
    // The tenant server reaches the platform database as erp_client, and only that way.
    expect(currentDbRole()).toBe('client');
    for (const statement of [
      'select * from platform.module_setting_presets limit 1',
      `insert into platform.module_setting_presets (preset, module, key, value)
       values ('${NAMED}', '${M}', 'reply.limit', '1'::jsonb)`,
      `update platform.module_setting_presets set value = '1'::jsonb where module = '${M}'`,
      `delete from platform.module_setting_presets where module = '${M}'`,
    ]) {
      expect(await asClientOnPlatform(statement), statement).toBe('42501');
    }

    // No tenant source names the table: the tenant side reads presets only through the function.
    const named = tenantSources().filter(({ text }) =>
      /platform\.module_setting_presets\b/.test(text),
    );
    expect(named.map((s) => s.file)).toEqual([]);

    // The two functions are `stable` (PostgreSQL refuses a write in a non-volatile SQL function),
    // and calling them as erp_client, also with text meant to break out, changes no preset row.
    await putPreset(PLAN_PRESET, M, { 'reply.limit': 20 });
    const [functions] = await Promise.all([
      platformSql<{ name: string; volatility: string }>(
        `select p.proname::text as name, p.provolatile::text as volatility
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'platform_api' and p.proname like 'module_setting_%'
          order by 1`,
      ),
    ]);
    expect(functions).toEqual([
      { name: 'module_setting_preset_name', volatility: 's' },
      { name: 'module_setting_presets_of', volatility: 's' },
    ]);
    const rowsBefore = await presetRows();
    const assignedBefore = await assignedPreset(a.tenantId);
    for (const preset of [
      PLAN_PRESET,
      NAMED,
      `x'); delete from platform.module_setting_presets; --`,
    ]) {
      expect(
        await asClientOnPlatform('select * from platform_api.module_setting_presets_of($1)', [
          preset,
        ]),
      ).toBeNull();
    }
    expect(
      await asClientOnPlatform('select platform_api.module_setting_preset_name($1::uuid)', [
        a.tenantId,
      ]),
    ).toBeNull();

    // Every tenant procedure, naming the preset's keys, the preset itself and a preset-only setting.
    expect((await set(a, 'plan.quota', 999, null)).status).toBe(403);
    expect((await set(a, 'reply.limit', 21, null)).status).toBe(200);
    expect((await reset(a, 'reply.limit', 1)).status).toBe(200);
    expect(
      (
        await call(a, 'settings.module.set', {
          module: M,
          key: 'reply.limit',
          value: 22,
          expectedVersion: 2,
          preset: NAMED,
        })
      ).status,
    ).toBe(200);
    expect(entryOf((await get(a)).data, 'reply.limit')).toMatchObject({
      value: 22,
      inherited: { value: 20, source: 'preset' },
    });
    expect(await presetRows()).toBe(rowsBefore);
    expect(await assignedPreset(a.tenantId)).toBe(assignedBefore);
  });

  it('TSET attack 3: a tenant cannot change its preset assignment (tenant_overrides.setting_preset)', async () => {
    const assigned = await assignedPreset(a.tenantId);
    for (const statement of [
      `update platform.tenant_overrides set setting_preset = '${NAMED}' where tenant_id = '${a.tenantId}'`,
      `insert into platform.tenant_overrides (tenant_id, setting_preset) values ('${a.tenantId}', '${NAMED}')`,
      `select setting_preset from platform.tenant_overrides where tenant_id = '${a.tenantId}'`,
    ]) {
      expect(await asClientOnPlatform(statement), statement).toBe('42501');
    }

    // No function erp_client may run writes the overrides; the one that reads the assignment is
    // `stable` and answers only it.
    const functions = await platformSql<{ name: string; body: string; volatility: string }>(
      `select n.nspname || '.' || p.proname as name, p.prosrc as body,
              p.provolatile::text as volatility
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname not in ('pg_catalog', 'information_schema')
          and has_function_privilege('erp_client', p.oid, 'execute')
          and p.prosrc ~* 'tenant_overrides'`,
    );
    expect(functions.map((fn) => fn.name)).toContain('platform_api.module_setting_preset_name');
    for (const fn of functions) {
      expect(fn.body, fn.name).not.toMatch(
        /(insert\s+into|update|delete\s+from|merge\s+into)\s+(platform\.)?tenant_overrides/i,
      );
      if (/setting_preset\b/.test(fn.body)) {
        expect(fn.name).toBe('platform_api.module_setting_preset_name');
        expect(fn.volatility).toBe('s');
      }
    }

    // No tenant source writes the overrides.
    const writers = tenantSources().filter(({ text }) =>
      /(insert\s+into|update|delete\s+from)\s+platform\.tenant_overrides\b/i.test(text),
    );
    expect(writers.map((s) => s.file)).toEqual([]);

    // A tenant administrator's calls, whatever they name, leave the assignment as it was.
    await call(a, 'settings.module.set', {
      module: M,
      key: 'reply.enabled',
      value: false,
      expectedVersion: null,
      settingPreset: NAMED,
    });
    await call(a, 'settings.module.get', { module: M, preset: NAMED });
    expect(await assignedPreset(a.tenantId)).toBe(assigned);
  });

  it('TSET attack 4: a setting that is not tenantEditable is neither set nor reset, and a row of it written behind the store is ignored with an issue', async () => {
    const stateA = await tenantState(a.tenantId);
    for (const [key, value] of [
      ['plan.quota', 999],
      ['plan.style', 'rich'],
    ] as const) {
      const setRes = await set(a, key, value, null);
      expect(setRes.status, key).toBe(403);
      expect(setRes.data.code).toBe('FORBIDDEN');
      const resetRes = await reset(a, key, 1);
      expect(resetRes.status, key).toBe(403);
      expect(resetRes.data.code).toBe('FORBIDDEN');
    }
    expect(await tenantState(a.tenantId)).toBe(stateA);

    // Rows a stray script could leave: a preset-only setting, and one that allows the tenant
    // layer but that a tenant may not change.
    await insertRaw(a.tenantId, M, [
      { key: 'plan.quota', value: 999 },
      { key: 'plan.style', value: 'rich' },
    ]);
    try {
      const view = (await get(a)).data;
      expect(entryOf(view, 'plan.quota')).toMatchObject({ value: 100, source: 'default' });
      expect(entryOf(view, 'plan.style')).toMatchObject({ value: 'plain', source: 'default' });
      for (const key of ['plan.quota', 'plan.style']) {
        expect(view.issues).toContainEqual({
          layer: 'tenant',
          key,
          reason: 'scope_not_allowed',
          codes: [],
        });
      }
      const reader = createModuleSettingsReader({ db: a.db, planKey: PLAN });
      expect(await reader.value(M, 'plan.style')).toBe('plain');
      expect(await reader.value(M, 'plan.quota')).toBe(100);
      const resolved = await reader.resolve(M);
      expect(resolved.settings['plan.style']?.source).toBe('default');
      expect(resolved.issues.map((i) => `${i.layer} ${i.key} ${i.reason}`)).toEqual(
        expect.arrayContaining([
          'tenant plan.quota scope_not_allowed',
          'tenant plan.style scope_not_allowed',
        ]),
      );
    } finally {
      await asMigrator(
        a.tenantId,
        `delete from tenant.module_settings
          where tenant_id = $1::uuid and module = $2 and key in ('plan.quota', 'plan.style')`,
        [a.tenantId, M],
      );
    }
  });

  it('TSET attack 5: a value is validated on write and on read; an invalid stored row falls back with an issue and a warn line that holds no value', async () => {
    const window = await set(a, 'reply.window', { open: '25:00', close: 3 }, null);
    expect(window.status, JSON.stringify(window.data)).toBe(422);
    expect(window.data.code).toBe('VALIDATION');
    expect((window.data.data?.issues ?? []).map((i) => i.path).sort()).toEqual([
      'value.close',
      'value.open',
    ]);
    const banned = await set(a, 'reply.banned', ['ok', 'x'.repeat(41)], null);
    expect(banned.status).toBe(422);
    expect(banned.data.data?.issues?.map((i) => i.path)).toEqual(['value.1']);
    expect(await storedRow(a.tenantId, M, 'reply.window')).toBeUndefined();
    expect(await storedRow(a.tenantId, M, 'reply.banned')).toBeUndefined();

    // On read: an invalid tenant row falls back to the preset, an invalid preset row to the default.
    const badTenant = `bad-tenant-ratio-${RUN}`;
    const badPreset = `bad-preset-release-${RUN}`;
    await putPreset(PLAN_PRESET, M, { 'reply.ratio': 0.25, 'reply.release': badPreset });
    await insertRaw(a.tenantId, M, [{ key: 'reply.ratio', value: badTenant }]);
    let res: Awaited<ReturnType<typeof get>> | undefined;
    const logged = await logsOf(async () => {
      res = await get(a);
    });
    const view = res?.data as View;
    expect(entryOf(view, 'reply.ratio')).toMatchObject({
      value: 0.25,
      source: 'preset',
      tenant: { value: badTenant, valid: false },
    });
    expect(entryOf(view, 'reply.release')).toMatchObject({ value: 30, source: 'default' });
    expect(view.issues).toContainEqual({
      layer: 'tenant',
      key: 'reply.ratio',
      reason: 'invalid_value',
      codes: ['invalid_type'],
    });
    expect(view.issues).toContainEqual({
      layer: 'preset',
      key: 'reply.release',
      reason: 'invalid_value',
      codes: ['invalid_type'],
    });
    expect(JSON.stringify(view.issues)).not.toContain(badTenant);
    expect(JSON.stringify(view.issues)).not.toContain(badPreset);
    const warned = logged.filter((line) => line.includes('settings.module.invalid_value'));
    expect(warned.some((l) => l.includes('reply.ratio') && l.includes('"tenant"'))).toBe(true);
    expect(warned.some((l) => l.includes('reply.release') && l.includes('"preset"'))).toBe(true);
    for (const line of logged) {
      expect(line).not.toContain(badTenant);
      expect(line).not.toContain(badPreset);
    }
    // B (no tenant row) gets the default for the same invalid preset row.
    expect(entryOf((await get(b)).data, 'reply.release')).toMatchObject({
      value: 30,
      source: 'default',
    });
  });

  it('TSET attack 6: 16,384 bytes of canonical JSON pass, one more is refused by the contract and the store, and the database refuses over 32,768 bytes', async () => {
    // A string of n ASCII characters is n + 2 bytes of JSON; "é" is two bytes.
    const exact = 'x'.repeat(16_382);
    const over = 'x'.repeat(16_383);
    expect((await set(a, 'text.large', exact, null)).data).toEqual({
      version: 1,
      changed: true,
    });
    const refused = await set(a, 'text.large', over, 1);
    expect(refused.status).toBe(400);
    expect((await set(a, 'text.large', 'é'.repeat(8_191), 1)).data).toEqual({
      version: 2,
      changed: true,
    });
    expect((await set(a, 'text.large', `${'é'.repeat(8_191)}x`, 2)).status).toBe(400);
    expect((await storedRow(a.tenantId, M, 'text.large'))?.version).toBe(2);

    // The store checks again, whatever called it.
    const error = await failure(
      setTenantValue(a.db, actorOf(a.members.admin.userId), {
        module: M,
        key: 'text.large',
        value: over,
        expectedVersion: 2,
      }),
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).issues).toEqual([{ path: 'value', code: 'too_large' }]);
    expect(
      await setTenantValue(a.db, actorOf(a.members.admin.userId), {
        module: M,
        key: 'text.large',
        value: exact,
        expectedVersion: 2,
      }),
    ).toEqual({ version: 3, changed: true });

    // The database backstop: `octet_length(value::text) <= 32768`, on both tables.
    const sqlStateOf = async (p: Promise<unknown>) =>
      ((await failure(p)) as { code?: string }).code;
    expect(
      await sqlStateOf(insertRaw(a.tenantId, M, [{ key: 'text.huge', value: 'x'.repeat(32_767) }])),
    ).toBe('23514');
    expect(await sqlStateOf(putPreset(NAMED, M, { 'text.large': 'x'.repeat(32_767) }))).toBe(
      '23514',
    );
    // Exactly at the backstop is stored (and, being over the application's limit, never in force).
    await insertRaw(a.tenantId, M, [{ key: 'text.edge', value: 'x'.repeat(32_766) }]);
    await asMigrator(
      a.tenantId,
      `delete from tenant.module_settings where tenant_id = $1::uuid and module = $2 and key = 'text.edge'`,
      [a.tenantId, M],
    );
    expect(await storedRow(a.tenantId, M, 'text.huge')).toBeUndefined();
  });

  it('TSET attack 7: an unknown module or key, __proto__ and constructor answer NOT_FOUND and write nothing', async () => {
    const stateA = await tenantState(a.tenantId);
    const unknownModule = `tset_none_${RUN}`;
    for (const module of [unknownModule, 'constructor', 'tostring', 'hasownproperty']) {
      expect((await get(a, module)).status, module).toBe(404);
      expect((await set(a, 'reply.greeting', 'Hi', null, module)).status, module).toBe(404);
      expect((await reset(a, 'reply.greeting', 1, module)).status, module).toBe(404);
    }
    for (const key of ['reply.nothing', 'constructor', 'tostring', 'constructor.prototype']) {
      const setRes = await set(a, key, 'Hi', null);
      expect(setRes.status, key).toBe(404);
      expect(setRes.data.code).toBe('NOT_FOUND');
      expect((await reset(a, key, 1)).status, key).toBe(404);
    }
    // `__proto__` is no name the registry can hold: the contract's pattern refuses it first.
    for (const [module, key] of [
      ['__proto__', 'reply.greeting'],
      [M, '__proto__'],
      [M, 'reply.__proto__'],
    ] as const) {
      expect([400, 404]).toContain((await set(a, key, 'Hi', null, module)).status);
      expect([400, 404]).toContain((await reset(a, key, 1, module)).status);
    }
    expect([400, 404]).toContain((await get(a, '__proto__')).status);
    // The store itself, whatever its caller sends: NOT_FOUND.
    for (const [module, key] of [
      ['__proto__', 'reply.greeting'],
      [M, '__proto__'],
      [M, 'constructor'],
      ['constructor', 'reply.greeting'],
    ] as const) {
      expect(
        await failure(
          setTenantValue(a.db, actorOf(a.members.admin.userId), {
            module,
            key,
            value: 'Hi',
            expectedVersion: null,
          }),
        ),
      ).toBeInstanceOf(SettingNotFoundError);
    }
    const reader = createModuleSettingsReader({ db: a.db, planKey: PLAN });
    expect(await failure(reader.value(M, '__proto__'))).toBeInstanceOf(SettingNotFoundError);
    expect(await failure(reader.resolve('__proto__'))).toBeInstanceOf(SettingNotFoundError);
    expect(await tenantState(a.tenantId)).toBe(stateA);
  });

  it('TSET attack 8: a member without customize gets FORBIDDEN from all three procedures, a tenant without settings.module NOT_FOUND', async () => {
    const calls: [string, Record<string, unknown>][] = [
      ['settings.module.get', { module: M }],
      [
        'settings.module.set',
        { module: M, key: 'reply.greeting', value: 'Hi', expectedVersion: null },
      ],
      ['settings.module.reset', { module: M, key: 'reply.greeting', expectedVersion: 3 }],
    ];
    const stateA = await tenantState(a.tenantId);
    for (const [path, input] of calls) {
      for (const member of [a.members.sales, a.members.viewer]) {
        const res = await call<Refusal>(a, path, input, member.session);
        expect(res.status, `${path} ${member.role}`).toBe(403);
        expect(res.data.code).toBe('FORBIDDEN');
      }
      const res = await call<Refusal>(plain, path, input);
      expect(res.status, path).toBe(404);
      expect(res.data.code).toBe('NOT_FOUND');
    }
    expect(await tenantState(a.tenantId)).toBe(stateA);
    expect(await storedRow(plain.tenantId, M, 'reply.greeting')).toBeUndefined();
  });

  it('TSET attack 9: a stale version is a CONFLICT that changes nothing, racing writes give exactly one success, never a 500', async () => {
    expect((await set(a, 'reply.channels', ['sms'], null)).data).toEqual({
      version: 1,
      changed: true,
    });
    const before = await tenantState(a.tenantId);
    for (const stale of [null, 2, 7]) {
      const res = await set(a, 'reply.channels', ['chat'], stale);
      expect(res.status, String(stale)).toBe(409);
      expect(res.data.code).toBe('CONFLICT');
    }
    expect((await reset(a, 'reply.channels', 5)).status).toBe(409);
    expect(await tenantState(a.tenantId)).toBe(before);

    const statuses = (answers: { status: number }[]) => answers.map((r) => r.status).sort();
    // Two sets naming the same version.
    const sameVersion = await Promise.all([
      set(a, 'reply.channels', ['email'], 1),
      set(a, 'reply.channels', ['chat'], 1),
    ]);
    expect(statuses(sameVersion)).toEqual([200, 409]);
    expect((await storedRow(a.tenantId, M, 'reply.channels'))?.version).toBe(2);
    // Two racing first sets, on several keys at once.
    for (const key of ['reply.window', 'reply.release', 'text.zip']) {
      const value = (n: number) =>
        key === 'reply.window'
          ? { open: `0${n}:00`, close: '18:00' }
          : key === 'reply.release'
            ? 10 + n
            : `zip ${n}`;
      const race = await Promise.all([set(a, key, value(0), null), set(a, key, value(1), null)]);
      expect(statuses(race), key).toEqual([200, 409]);
      expect((await storedRow(a.tenantId, M, key))?.version, key).toBe(1);
    }
    // A set and a reset naming the same version.
    const mixed = await Promise.all([
      set(a, 'reply.channels', ['sms', 'chat'], 2),
      reset(a, 'reply.channels', 2),
    ]);
    expect(statuses(mixed)).toEqual([200, 409]);
    const now = (await storedRow(a.tenantId, M, 'reply.channels'))?.version as number;
    expect(now).toBe(3);
    // After a reset, the version before it is a CONFLICT.
    const live = (await storedRow(a.tenantId, M, 'reply.channels'))?.cleared_at === null;
    if (live) expect((await reset(a, 'reply.channels', 3)).data).toEqual({ removed: true });
    const afterReset = (await storedRow(a.tenantId, M, 'reply.channels'))?.version as number;
    const old = await set(a, 'reply.channels', ['email'], afterReset - 1);
    expect(old.status).toBe(409);
    expect((await reset(a, 'reply.channels', afterReset - 1)).status).toBe(409);
    expect((await set(a, 'reply.channels', ['email'], afterReset)).data).toEqual({
      version: afterReset + 1,
      changed: true,
    });
  });

  it("TSET attack 10: the per-request reader never answers with another tenant's rows, and a new request sees the previous write", async () => {
    const markA = `a-note-${RUN}`;
    const markB = `b-note-${RUN}`;
    expect((await set(a, 'text.note', markA, null)).status).toBe(200);
    expect((await set(b, 'text.note', markB, null)).status).toBe(200);

    const ctx = { db: a.db, runtime: { planKey: PLAN } };
    const reader = moduleSettingsFor(ctx);
    expect(await reader.value(M, 'text.note')).toBe(markA);
    // The same request context, its database swapped for B's by mistake: refused, or B's own.
    ctx.db = b.db;
    let seen: unknown;
    try {
      seen = await moduleSettingsFor(ctx).value(M, 'text.note');
    } catch {
      seen = 'refused';
    }
    expect([markB, 'refused']).toContain(seen);
    expect(seen).not.toBe(markA);
    // A context of B's request gets a reader of its own; A's reader keeps reading A.
    const ctxB = { db: b.db, runtime: { planKey: PLAN } };
    expect(moduleSettingsFor(ctxB)).not.toBe(reader);
    expect(await moduleSettingsFor(ctxB).value(M, 'text.note')).toBe(markB);
    expect(await reader.value(M, 'text.note')).toBe(markA);
    expect(
      await createModuleSettingsReader({ db: b.db, planKey: PLAN }).value(M, 'text.note'),
    ).toBe(markB);

    // Each request reads afresh: the next request sees what the previous one wrote.
    expect(entryOf((await get(a)).data, 'text.note')).toMatchObject({
      value: markA,
      tenantVersion: 1,
    });
    expect((await set(a, 'text.note', `${markA}-2`, 1)).data).toEqual({
      version: 2,
      changed: true,
    });
    expect(entryOf((await get(a)).data, 'text.note')).toMatchObject({
      value: `${markA}-2`,
      tenantVersion: 2,
    });
    expect(entryOf((await get(b)).data, 'text.note')).toMatchObject({ value: markB });
  });

  it("TSET attack 11: staff support lists but cannot set, remove or assign; an invalid preset value is refused; assigning A leaves B's resolution unchanged", async () => {
    expect(
      (await staffCall('staff.settingPresets.list', { preset: NAMED }, () => support)).status,
    ).toBe(200);
    const before = await presetRows();
    for (const [name, input] of [
      ['staff.settingPresets.set', { preset: NAMED, module: M, key: 'reply.limit', value: 1 }],
      [
        'staff.settingPresets.set',
        { preset: PLAN_PRESET, module: M, key: 'reply.limit', value: 1 },
      ],
      ['staff.settingPresets.remove', { preset: PLAN_PRESET, module: M, key: 'reply.limit' }],
      ['staff.settingPresets.assign', { tenantId: a.tenantId, preset: NAMED }],
    ] as [string, unknown][]) {
      const res = await staffCall(name, input, () => support);
      expect(res.status, name).toBe(403);
      expect(codeOf(res.data), name).toBe('FORBIDDEN');
    }
    expect(await presetRows()).toBe(before);
    expect(await assignedPreset(a.tenantId)).toBeNull();

    // A value that fails its declaration, a key a preset may not hold, an unknown key.
    for (const [key, value] of [
      ['reply.limit', 101],
      ['reply.window', { open: 'late', close: 'never' }],
      ['constructor', 1],
      ['reply.nothing', 1],
    ] as [string, unknown][]) {
      const res = await staffCall('staff.settingPresets.set', {
        preset: NAMED,
        module: M,
        key,
        value,
      });
      expect(res.status, key).toBe(422);
      expect(codeOf(res.data)).toBe('VALIDATION');
    }
    expect(await presetRows()).toBe(before);

    // A named preset assigned to A: A resolves it, B keeps its plan's.
    for (const [preset, value] of [
      [PLAN_PRESET, 'plan banned'],
      [NAMED, 'named banned'],
    ] as const) {
      const res = await staffCall('staff.settingPresets.set', {
        preset,
        module: M,
        key: 'reply.banned',
        value: [value],
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    }
    const viewB = (await get(b)).data;
    expect(entryOf(viewB, 'reply.banned')).toMatchObject({
      value: ['plan banned'],
      source: 'preset',
    });
    expect(entryOf((await get(a)).data, 'reply.banned')).toMatchObject({ value: ['plan banned'] });
    try {
      const assigned = await staffCall('staff.settingPresets.assign', {
        tenantId: a.tenantId,
        preset: NAMED,
      });
      expect(assigned.status, JSON.stringify(assigned.data)).toBe(200);
      expect(entryOf((await get(a)).data, 'reply.banned')).toMatchObject({
        value: ['named banned'],
        source: 'preset',
      });
      const viewBAfter = (await get(b)).data;
      expect(viewBAfter.hash).toBe(viewB.hash);
      expect(entryOf(viewBAfter, 'reply.banned')).toMatchObject({ value: ['plan banned'] });
      expect(await assignedPreset(b.tenantId)).toBeNull();
    } finally {
      const cleared = await staffCall('staff.settingPresets.assign', {
        tenantId: a.tenantId,
        preset: null,
      });
      expect(cleared.status).toBe(200);
    }
    expect(entryOf((await get(a)).data, 'reply.banned')).toMatchObject({ value: ['plan banned'] });
  });

  it("TSET attack 12: a sensitive setting's value is in no audit summary, outbox payload, log line or error text", async () => {
    const secrets = {
      first: `boss-${RUN}@acme-roofing.test`,
      second: `chief-${RUN}@acme-roofing.test`,
      invalid: `not-an-email-${RUN}`,
      staff: `staff-${RUN}@acme-roofing.test`,
      staffInvalid: `staff-not-an-email-${RUN}`,
      raw: `raw-not-an-email-${RUN}`,
    };
    const answers: unknown[] = [];
    const logged = await logsOf(async () => {
      const first = await set(a, 'alerts.recipient', secrets.first, null);
      expect(first.data).toEqual({ version: 1, changed: true });
      const invalid = await set(a, 'alerts.recipient', secrets.invalid, 1);
      expect(invalid.status).toBe(422);
      const second = await set(a, 'alerts.recipient', secrets.second, 1);
      expect(second.data).toEqual({ version: 2, changed: true });
      const conflict = await set(a, 'alerts.recipient', secrets.first, 1);
      expect(conflict.status).toBe(409);
      expect((await reset(a, 'alerts.recipient', 2)).data).toEqual({ removed: true });
      answers.push(first.data, invalid.data, second.data, conflict.data);
      // A row behind the store's back that fails the declaration: an issue and a warn line.
      await asMigrator(
        a.tenantId,
        `update tenant.module_settings set value = to_jsonb($3::text), cleared_at = null
          where tenant_id = $1::uuid and module = $2 and key = 'alerts.recipient'`,
        [a.tenantId, M, secrets.raw],
      );
      const view = (await get(a)).data;
      expect(view.issues).toContainEqual({
        layer: 'tenant',
        key: 'alerts.recipient',
        reason: 'invalid_value',
        codes: ['invalid_format'],
      });
      answers.push(view.issues);
      // Staff.
      const staffSet = await staffCall('staff.settingPresets.set', {
        preset: NAMED,
        module: M,
        key: 'alerts.recipient',
        value: secrets.staff,
      });
      expect(staffSet.status, JSON.stringify(staffSet.data)).toBe(200);
      const staffInvalid = await staffCall('staff.settingPresets.set', {
        preset: NAMED,
        module: M,
        key: 'alerts.recipient',
        value: secrets.staffInvalid,
      });
      expect(staffInvalid.status).toBe(422);
      answers.push(staffSet.data, staffInvalid.data);
    });
    expect(logged.some((l) => l.includes('settings.module.invalid_value'))).toBe(true);

    const audit = await auditOf(a.tenantId, M, 'alerts.recipient');
    expect(audit.map((r) => r.action)).toEqual([
      'settings.module.set',
      'settings.module.set',
      'settings.module.reset',
    ]);
    const events = (await eventsOf(a.tenantId, M)).filter(
      (e) => e.payload.key === 'alerts.recipient',
    );
    expect(events).toHaveLength(3);
    const staffAudit = await platformSql<{ detail: string }>(
      `select detail::text as detail from platform.staff_audit
        where staff_id = $1 and target = $2 order by at, id`,
      [owner.staffId, `preset:${NAMED}`],
    );
    expect(staffAudit.length).toBeGreaterThan(0);
    const trail = JSON.stringify({ audit, events, staffAudit, answers, logged });
    for (const [name, secret] of Object.entries(secrets)) {
      expect(trail.includes(secret), name).toBe(false);
    }
  });

  it('TSET attack 13: in the read-only billing stage set and reset answer 402 TENANT_READ_ONLY, and get answers', async () => {
    expect(
      (await set(a, 'pricing.max_discount', { amount: 100, currency: 'USD' }, null)).status,
    ).toBe(200);
    const stateA = await tenantState(a.tenantId);
    await overdueFor(a.tenantId, 15);
    try {
      // A new app: the runtime (and its billing stage) is cached per app.
      const readOnly = testApp();
      const as = readOnly.as(a.members.admin.session, a.host);
      const setRes = await answer<Refusal>(
        as.call('settings.module.set', {
          module: M,
          key: 'pricing.max_discount',
          value: { amount: 200, currency: 'USD' },
          expectedVersion: 1,
        }),
      );
      expect(setRes.status).toBe(402);
      expect(setRes.data.code).toBe('TENANT_READ_ONLY');
      const first = await answer<Refusal>(
        as.call('settings.module.set', {
          module: M,
          key: 'reply.greeting',
          value: 'Hi',
          expectedVersion: 3,
        }),
      );
      expect(first.status).toBe(402);
      const resetRes = await answer<Refusal>(
        as.call('settings.module.reset', {
          module: M,
          key: 'pricing.max_discount',
          expectedVersion: 1,
        }),
      );
      expect(resetRes.status).toBe(402);
      expect(resetRes.data.code).toBe('TENANT_READ_ONLY');
      const got = await answer<View>(as.call('settings.module.get', { module: M }));
      expect(got.status).toBe(200);
      expect(entryOf(got.data, 'pricing.max_discount')).toMatchObject({
        value: { amount: 100, currency: 'USD' },
        source: 'tenant',
      });
    } finally {
      await overdueFor(a.tenantId, null);
    }
    expect(await tenantState(a.tenantId)).toBe(stateA);
  });

  it('TSET attack 14 (F-29): half a surrogate pair in a text value is a VALIDATION refusal of set and of the staff preset set, never a 500, and nothing is written', async () => {
    const stateB = await tenantState(b.tenantId);
    const rowsBefore = await presetRows();
    const answers: unknown[] = [];
    const logged = await logsOf(async () => {
      for (const [key, value] of [
        ['reply.greeting', `\ud800-half-${RUN}`],
        ['text.note', `low-\udc00-half-${RUN}`],
        ['text.note', `swapped-\udc00\ud800-${RUN}`],
        ['alerts.recipient', `\udbff-half-${RUN}@acme-roofing.test`],
      ] as const) {
        const tenant = await set(b, key, value, null);
        expect(tenant.status, `${key} ${JSON.stringify(tenant.data)}`).toBe(422);
        expect(tenant.data.code).toBe('VALIDATION');
        expect(tenant.data.data?.issues).toEqual([{ path: 'value', code: 'custom' }]);
        const preset = await staffCall('staff.settingPresets.set', {
          preset: PLAN_PRESET,
          module: M,
          key,
          value,
        });
        expect(preset.status, `${key} ${JSON.stringify(preset.data)}`).toBe(422);
        expect(codeOf(preset.data)).toBe('VALIDATION');
        answers.push(tenant.data, preset.data);
      }
    });
    expect(await tenantState(b.tenantId)).toBe(stateB);
    expect(await presetRows()).toBe(rowsBefore);
    const trail = JSON.stringify({ answers, logged });
    expect(trail).not.toContain(`half-${RUN}`);
    expect(trail).not.toContain(`swapped-`);
  });

  it('TSET attack 15: list gives two tenants the same platform answer and no row of either, is refused as get is, and answers in the read-only billing stage', async () => {
    type List = { modules: Record<string, unknown>[] } & Refusal;
    const list = (w: Workspace, as?: TestSession) =>
      call<List>(w, 'settings.module.list', undefined, as);
    const marks = { a: `list-a-${RUN}`, b: `list-b-${RUN}`, preset: `list-preset-${RUN}` };
    const before = (await list(a)).data;

    // Each tenant has a value of its own and the plan's preset has one: none of them shows.
    await insertRaw(a.tenantId, M, [{ key: `raw.a_${RUN}`, value: marks.a }]);
    await insertRaw(b.tenantId, M, [{ key: `raw.b_${RUN}`, value: marks.b }]);
    await putPreset(PLAN_PRESET, M, { 'text.large': marks.preset });
    const states = [await tenantState(a.tenantId), await tenantState(b.tenantId)];
    const [ofA, ofB] = [await list(a), await list(b)];
    expect([ofA.status, ofB.status]).toEqual([200, 200]);
    expect(ofA.data).toEqual(ofB.data);
    expect(ofA.data).toEqual(before);
    for (const entry of ofA.data.modules) {
      expect(Object.keys(entry).sort()).toEqual(['editable', 'module', 'settings']);
    }
    expect(ofA.data.modules.find((m) => m.module === M)).toEqual({
      module: M,
      settings: attackModule.settings.length,
      editable: attackModule.settings.filter((s) => s.tenantEditable).length,
    });
    const text = JSON.stringify([ofA.data, ofB.data]);
    for (const secret of [...Object.values(marks), a.tenantId, b.tenantId, `raw.a_`, `raw.b_`]) {
      expect(text).not.toContain(secret);
    }

    // Refused as `get` is: no right, no feature, another tenant's session.
    for (const member of [a.members.sales, a.members.viewer]) {
      const res = await list(a, member.session);
      expect(res.status, member.role).toBe(403);
      expect(res.data.code).toBe('FORBIDDEN');
    }
    const off = await list(plain);
    expect(off.status).toBe(404);
    expect(off.data.code).toBe('NOT_FOUND');
    const foreign = await list(b, a.members.admin.session);
    const foreignGet = await call<Refusal>(
      b,
      'settings.module.get',
      { module: M },
      a.members.admin.session,
    );
    expect(foreign.status).toBeGreaterThanOrEqual(400);
    expect([foreign.status, foreign.data.code]).toEqual([foreignGet.status, foreignGet.data.code]);
    expect(foreign.data.modules).toBeUndefined();

    await overdueFor(a.tenantId, 15);
    try {
      // A new app: the billing stage is cached per app.
      const as = testApp().as(a.members.admin.session, a.host);
      const refused = await answer<Refusal>(
        as.call('settings.module.reset', { module: M, key: 'text.zip', expectedVersion: 1 }),
      );
      expect(refused.data.code).toBe('TENANT_READ_ONLY');
      const readOnly = await answer<List>(as.call('settings.module.list'));
      expect(readOnly.status).toBe(200);
      expect(readOnly.data).toEqual(ofA.data);
    } finally {
      await overdueFor(a.tenantId, null);
    }
    expect([await tenantState(a.tenantId), await tenantState(b.tenantId)]).toEqual(states);
  });
});
