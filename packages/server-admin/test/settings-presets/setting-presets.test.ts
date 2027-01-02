// `staff.settingPresets.*` (TSETS06; autobuild/SPEC.md Q37.121, Q37.123, Q37.125): staff set,
// list, remove and assign presets of module settings; every refusal; one audit row per write whose
// input summary holds no value; and what a tenant's reader (TSETS04) resolves from them: the
// plan's preset, a named preset assigned to the tenant instead, and the plan's again once cleared.
import { getTenantDb } from '@erp/db';
import { createTestTenant, withConn } from '@erp/db/testing';
import {
  createModuleSettingsReader,
  moduleSettingsRegistry,
  registerModuleSettings,
} from '@erp/server';
import { unregisterModuleSettings } from '@erp/server/testing';
import { defineModule, defineSetting, f, walkField } from '@erp/settings-registry';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REDACTED, summarizeInput } from '../../src/audit.ts';
import { adminTestApp, type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

const RUN = crypto.randomUUID().replaceAll('-', '').slice(0, 10);
/** A module of this run (preset rows are platform data and outlive a run). */
const MODULE = `tsets06_${RUN}`;
const PLAN = `tsets06-${RUN}`;
const NAMED = `tsets06-${RUN}`;
/** A second module of this run, with a field of every kind (TUI08S02). */
const KINDS = `tui08s02_${RUN}`;
const SECRET = `secret-greeting-${RUN}`;

const staff = staffApp();
let owner: StaffTestSession;
let support: StaffTestSession;

const call = (name: string, input: unknown, as = () => owner) =>
  staff.call(name, input, as().cookie);
const sql = <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params) as Promise<T[]>);

const issuesOf = (data: unknown) => (data as { data?: { issues?: unknown } }).data?.issues;

beforeAll(async () => {
  registerModuleSettings(
    defineModule(MODULE, [
      defineSetting({
        module: MODULE,
        key: 'reply.greeting',
        field: f.text({ minLength: 1, maxLength: 120 }),
        default: 'Hello',
        tenantEditable: true,
        labelKey: 'tset:settings.greeting',
      }),
      defineSetting({
        module: MODULE,
        key: 'reply.limit',
        field: f.number({ min: 0, max: 100, integer: true }),
        default: 10,
        labelKey: 'tset:settings.limit',
      }),
      defineSetting({
        module: MODULE,
        key: 'reply.window',
        field: f.object({
          open: { labelKey: 'tset:window.open', field: f.time() },
          close: { labelKey: 'tset:window.close', field: f.time() },
        }),
        default: { open: '09:00', close: '17:00' },
        labelKey: 'tset:settings.window',
      }),
      defineSetting({
        module: MODULE,
        key: 'tenant.only',
        field: f.boolean(),
        default: false,
        scopes: ['tenant'],
        tenantEditable: true,
        labelKey: 'tset:settings.only',
      }),
    ]),
  );
  const labels = { labelKey: 'tset:settings.kind' };
  registerModuleSettings(
    defineModule(KINDS, [
      defineSetting({
        ...labels,
        module: KINDS,
        key: 'kind.text',
        field: f.text({ format: 'email' }),
        default: 'nobody@example.test',
        helpKey: 'tset:settings.help',
      }),
      defineSetting({
        ...labels,
        module: KINDS,
        key: 'kind.choice',
        field: f.choice([
          { value: 'a', labelKey: 'tset:kind.a' },
          { value: 'b', labelKey: 'tset:kind.b' },
        ]),
        default: 'b',
      }),
      defineSetting({
        ...labels,
        module: KINDS,
        key: 'kind.list',
        field: f.list(
          f.object({
            days: { labelKey: 'tset:kind.days', field: f.duration({ min: 0, max: 86_400 }) },
            open: { labelKey: 'tset:kind.open', field: f.time() },
          }),
          { maxItems: 3 },
        ),
        default: [{ days: 60, open: '09:00' }],
      }),
      defineSetting({
        ...labels,
        module: KINDS,
        key: 'kind.nullable',
        field: f.nullable(
          f.number({ min: 0, max: 100, integer: true, unitKey: 'tset:kind.unit' }),
          'tset:kind.none',
        ),
        default: null,
      }),
      defineSetting({
        ...labels,
        module: KINDS,
        key: 'kind.money',
        field: f.money({ currencies: ['EUR'], min: 0 }),
        default: { amount: 500, currency: 'EUR' },
        scopes: ['preset'],
      }),
      defineSetting({
        ...labels,
        module: KINDS,
        key: 'kind.boolean',
        field: f.boolean(),
        default: true,
      }),
    ]),
  );
  await sql('insert into platform.plans (key, name) values ($1, $1) on conflict do nothing', [
    PLAN,
  ]);
  owner = await signInStaff('owner');
  support = await signInStaff('support');
});

afterAll(async () => {
  await sql('delete from platform.module_setting_presets where module = $1', [MODULE]);
  unregisterModuleSettings(MODULE);
  unregisterModuleSettings(KINDS);
});

describe('modules (TUI08S02)', () => {
  type Modules = {
    modules: {
      module: string;
      settings: {
        key: string;
        labelKey: string;
        helpKey: string | null;
        field: Record<string, unknown>;
        default: unknown;
        scopes: string[];
      }[];
    }[];
  };
  const modules = async (as = () => owner): Promise<Modules> => {
    const res = await call('staff.settingPresets.modules', undefined, as);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data as Modules;
  };

  it('answers every module of the registry, each setting with its declaration as JSON', async () => {
    const answer = await modules();
    const declared = moduleSettingsRegistry().modules();
    expect(declared.map((m) => m.module)).toEqual(expect.arrayContaining(['shell', MODULE, KINDS]));
    expect(answer.modules).toEqual(
      declared.map((m) => ({
        module: m.module,
        settings: m.settings.map((s) => ({
          key: s.key,
          labelKey: s.labelKey,
          helpKey: s.helpKey,
          field: JSON.parse(JSON.stringify(s.field.description)),
          default: s.default,
          scopes: s.scopes,
        })),
      })),
    );
  });

  it('holds every kind of field, nested ones, options, limits, help text and scopes', async () => {
    const settings = (await modules()).modules.find((m) => m.module === KINDS)?.settings ?? [];
    const of = (key: string) => settings.find((s) => s.key === key);
    const kinds = new Set<string>();
    for (const s of settings) {
      walkField(s.field as unknown as Parameters<typeof walkField>[0], (d) => kinds.add(d.kind));
    }
    expect([...kinds].sort()).toEqual([
      'boolean',
      'choice',
      'duration',
      'list',
      'money',
      'nullable',
      'number',
      'object',
      'text',
      'time',
    ]);
    expect(of('kind.text')).toMatchObject({
      labelKey: 'tset:settings.kind',
      helpKey: 'tset:settings.help',
      field: { kind: 'text', format: 'email' },
      default: 'nobody@example.test',
      scopes: ['preset', 'tenant'],
    });
    expect(of('kind.choice')).toMatchObject({
      helpKey: null,
      field: {
        kind: 'choice',
        multiple: false,
        options: [
          { value: 'a', labelKey: 'tset:kind.a' },
          { value: 'b', labelKey: 'tset:kind.b' },
        ],
      },
      default: 'b',
    });
    expect(of('kind.nullable')).toMatchObject({
      field: {
        kind: 'nullable',
        nullLabelKey: 'tset:kind.none',
        inner: { kind: 'number', min: 0, max: 100, unitKey: 'tset:kind.unit' },
      },
      default: null,
    });
    expect(of('kind.money')).toMatchObject({
      field: { kind: 'money', currencies: ['EUR'], min: 0, max: null },
      default: { amount: 500, currency: 'EUR' },
      scopes: ['preset'],
    });
  });

  it('support reads it, a role without tenants.read is refused, and a read leaves no audit row', async () => {
    expect((await modules(() => support)).modules.length).toBeGreaterThan(0);
    const without = adminTestApp({
      session: { staffId: owner.staffId, roleKey: 'usage-only', secondFactor: true },
      rolePermissions: () => ['usage.read', 'plans.write'],
    });
    const refused = await without.call('staff.settingPresets.modules');
    expect(refused.status).toBe(403);
    expect(refused.data).toMatchObject({ code: 'FORBIDDEN' });
    expect(JSON.stringify(refused.data)).not.toContain(KINDS);
    const rows = await sql(
      `select 1 from platform.staff_audit
        where action = 'staff.settingPresets.modules' and staff_id = any($1::uuid[])`,
      [[owner.staffId, support.staffId]],
    );
    expect(rows).toEqual([]);
  });
});

describe('set, list and remove', () => {
  it('sets a tidied value with the staff id and lists it', async () => {
    const res = await call('staff.settingPresets.set', {
      preset: `plan:${PLAN}`,
      module: MODULE,
      key: 'reply.greeting',
      value: '  Welcome  ',
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ preset: `plan:${PLAN}`, module: MODULE, key: 'reply.greeting' });

    const list = await call('staff.settingPresets.list', { preset: `plan:${PLAN}` });
    expect(list.status, JSON.stringify(list.data)).toBe(200);
    const data = list.data as {
      rows: { module: string; key: string; value: unknown; updatedBy: string | null }[];
      nextCursor: string | null;
      presets: string[];
    };
    const row = data.rows.find((r) => r.module === MODULE && r.key === 'reply.greeting');
    expect(row).toMatchObject({ value: 'Welcome', updatedBy: owner.staffId });
    expect(data.presets).toContain(`plan:${PLAN}`);

    // A second set replaces the value.
    expect(
      (
        await call('staff.settingPresets.set', {
          preset: `plan:${PLAN}`,
          module: MODULE,
          key: 'reply.greeting',
          value: 'Hi',
        })
      ).status,
    ).toBe(200);
    const [stored] = await sql<{ value: unknown }>(
      'select value from platform.module_setting_presets where preset = $1 and module = $2 and key = $3',
      [`plan:${PLAN}`, MODULE, 'reply.greeting'],
    );
    expect(stored?.value).toBe('Hi');
  });

  it('pages a preset by module and key', async () => {
    const preset = `page-${RUN}`;
    const values: [string, unknown][] = [
      ['reply.greeting', 'One'],
      ['reply.limit', 4],
      ['reply.window', { open: '08:00', close: '16:00' }],
    ];
    for (const [key, value] of values) {
      const res = await call('staff.settingPresets.set', { preset, module: MODULE, key, value });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    }
    const seen: { key: string; value: unknown }[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const res = await call('staff.settingPresets.list', {
        preset,
        limit: 2,
        ...(cursor ? { cursor } : {}),
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const page = res.data as {
        rows: { preset: string; key: string; value: unknown }[];
        nextCursor: string | null;
      };
      expect(page.rows.length).toBeLessThanOrEqual(2);
      for (const r of page.rows) {
        expect(r.preset).toBe(preset);
        seen.push({ key: r.key, value: r.value });
      }
      cursor = page.nextCursor ?? undefined;
      pages += 1;
    } while (cursor && pages < 5);
    expect(pages).toBe(2);
    expect(seen).toEqual(values.map(([key, value]) => ({ key, value })));
  });

  it('list needs a preset, a valid name, a valid limit and cursor', async () => {
    expect((await call('staff.settingPresets.list', {})).status).toBe(400);
    expect((await call('staff.settingPresets.list', { preset: '' })).status).toBe(400);
    const bad = await call('staff.settingPresets.list', { preset: 'Bad Name' });
    expect(bad.status).toBe(422);
    expect(issuesOf(bad.data)).toEqual([{ path: 'preset', code: 'invalid_preset' }]);
    expect((await call('staff.settingPresets.list', { preset: NAMED, limit: 0 })).status).toBe(400);
    expect((await call('staff.settingPresets.list', { preset: NAMED, limit: 201 })).status).toBe(
      400,
    );
    const cursor = await call('staff.settingPresets.list', { preset: NAMED, cursor: 'nope' });
    expect(cursor.status).toBe(422);
    expect(issuesOf(cursor.data)).toEqual([{ path: 'cursor', code: 'invalid_cursor' }]);
  });

  it('removes a value and says whether there was one', async () => {
    const preset = `rm-${RUN}`;
    await call('staff.settingPresets.set', {
      preset,
      module: MODULE,
      key: 'reply.limit',
      value: 3,
    });
    const first = await call('staff.settingPresets.remove', {
      preset,
      module: MODULE,
      key: 'reply.limit',
    });
    expect(first.status).toBe(200);
    expect(first.data).toEqual({ removed: true });
    const again = await call('staff.settingPresets.remove', {
      preset,
      module: MODULE,
      key: 'reply.limit',
    });
    expect(again.data).toEqual({ removed: false });
    const list = await call('staff.settingPresets.list', { preset });
    expect((list.data as { rows: unknown[] }).rows).toEqual([]);
  });

  it('F-30: remove and a list cursor refuse a module or key the table cannot hold, never a 500', async () => {
    for (const [input, issue] of [
      [
        { module: 'a\u0000b', key: 'reply.limit' },
        { path: 'module', code: 'invalid_module' },
      ],
      [
        { module: MODULE, key: 'reply.\u0000' },
        { path: 'key', code: 'invalid_key' },
      ],
      [
        { module: 'Not A Module', key: 'reply.limit' },
        { path: 'module', code: 'invalid_module' },
      ],
      [
        { module: MODULE, key: '__proto__' },
        { path: 'key', code: 'invalid_key' },
      ],
    ] as const) {
      const res = await call('staff.settingPresets.remove', { preset: NAMED, ...input });
      expect(res.status, JSON.stringify(input)).toBe(422);
      expect(issuesOf(res.data)).toEqual([issue]);
    }
    for (const last of [
      ['a\u0000b', 'reply.limit'],
      [MODULE, 'reply\u0000'],
    ]) {
      const cursor = Buffer.from(JSON.stringify(last), 'utf8').toString('base64url');
      const res = await call('staff.settingPresets.list', { preset: NAMED, cursor });
      expect(res.status, JSON.stringify(last)).toBe(422);
      expect(issuesOf(res.data)).toEqual([{ path: 'cursor', code: 'invalid_cursor' }]);
    }
  });
});

describe('set refuses before it writes', () => {
  const refused = async (input: Record<string, unknown>, issues: unknown) => {
    const res = await call('staff.settingPresets.set', input);
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    expect(res.data).toMatchObject({ code: 'VALIDATION' });
    expect(issuesOf(res.data)).toEqual(issues);
  };

  it('a bad preset name', async () => {
    await refused({ preset: 'Bad', module: MODULE, key: 'reply.limit', value: 1 }, [
      { path: 'preset', code: 'invalid_preset' },
    ]);
    await refused({ preset: 'plan:', module: MODULE, key: 'reply.limit', value: 1 }, [
      { path: 'preset', code: 'invalid_preset' },
    ]);
  });

  it('an undeclared module or key', async () => {
    await refused({ preset: NAMED, module: `nomod_${RUN}`, key: 'reply.limit', value: 1 }, [
      { path: 'key', code: 'unknown_setting' },
    ]);
    await refused({ preset: NAMED, module: MODULE, key: 'reply.nothing', value: 1 }, [
      { path: 'key', code: 'unknown_setting' },
    ]);
  });

  it('a setting without the preset scope', async () => {
    await refused({ preset: NAMED, module: MODULE, key: 'tenant.only', value: true }, [
      { path: 'key', code: 'scope_not_allowed' },
    ]);
  });

  it('a value that fails the declaration, one issue per problem', async () => {
    await refused({ preset: NAMED, module: MODULE, key: 'reply.limit', value: 101 }, [
      { path: 'value', code: 'too_big' },
    ]);
    const res = await call('staff.settingPresets.set', {
      preset: NAMED,
      module: MODULE,
      key: 'reply.window',
      value: { open: 'late', close: 'never' },
    });
    expect(res.status).toBe(422);
    const issues = issuesOf(res.data) as { path: string; code: string }[];
    expect(issues.map((i) => i.path).sort()).toEqual(['value.close', 'value.open']);
  });

  it('a plan preset of a plan that does not exist', async () => {
    await refused({ preset: `plan:missing-${RUN}`, module: MODULE, key: 'reply.limit', value: 1 }, [
      { path: 'preset', code: 'unknown_plan' },
    ]);
  });

  it('nothing refused was stored', async () => {
    const rows = await sql(
      'select preset, key from platform.module_setting_presets where module = $1 and (preset = $2 or preset like $3)',
      [MODULE, NAMED, 'plan:missing-%'],
    );
    expect(rows).toEqual([]);
  });
});

describe("the websites' choice for a company that does not pay (TWS1S08d)", () => {
  const setting = { module: 'sites', key: 'unpaid.website' };
  const preset = `sites-${RUN}`;
  afterAll(() =>
    sql('delete from platform.module_setting_presets where preset = any($1::text[])', [
      [preset, `plan:${PLAN}`],
    ]),
  );

  it('staff set each of the three for a plan and for one company, and no other value', async () => {
    const stored = async (name: string) =>
      (
        await sql<{ value: unknown }>(
          'select value from platform.module_setting_presets where preset = $1 and module = $2 and key = $3',
          [name, setting.module, setting.key],
        )
      )[0]?.value;
    for (const name of [`plan:${PLAN}`, preset]) {
      for (const value of ['until_restricted', 'keep', 'until_shut', 'keep']) {
        const res = await call('staff.settingPresets.set', { preset: name, ...setting, value });
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        expect(await stored(name)).toBe(value);
      }
      for (const value of ['never', 'KEEP', '', null, true, ['keep'], { keep: true }]) {
        const res = await call('staff.settingPresets.set', { preset: name, ...setting, value });
        expect(res.status, JSON.stringify(value)).toBe(422);
        expect(JSON.stringify(issuesOf(res.data))).toContain('"path":"value"');
      }
      expect(await stored(name)).toBe('keep');
    }
    const tenant = await createTestTenant({ planKey: PLAN });
    const given = await call('staff.settingPresets.assign', { tenantId: tenant.tenantId, preset });
    expect(given.status, JSON.stringify(given.data)).toBe(200);
    // `plans.write`: support has none, and nothing is written.
    const refused = await call(
      'staff.settingPresets.set',
      { preset, ...setting, value: 'until_shut' },
      () => support,
    );
    expect(refused.status).toBe(403);
    expect(await stored(preset)).toBe('keep');
  });

  it('the staff audit names the preset and the setting, and not the value', async () => {
    const rows = await sql<{ detail: string }>(
      `select detail::text as detail from platform.staff_audit
        where staff_id = $1 and target = $2 and action = 'staff.settingPresets.set'`,
      [owner.staffId, `preset:${preset}`],
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const { detail } of rows) {
      expect((JSON.parse(detail) as { input: unknown }).input).toEqual({
        preset,
        ...setting,
        value: REDACTED,
      });
    }
  });
});

describe("whether a company's own domains reach us directly (TWS3S04)", () => {
  const setting = { module: 'sites', key: 'visits.own_domains_direct' };
  const preset = `direct-${RUN}`;
  afterAll(() => sql('delete from platform.module_setting_presets where preset = $1', [preset]));

  it('staff say yes or no, and nothing else; who may not write plans says nothing', async () => {
    const stored = async () =>
      (
        await sql<{ value: unknown }>(
          'select value from platform.module_setting_presets where preset = $1 and module = $2 and key = $3',
          [preset, setting.module, setting.key],
        )
      )[0]?.value;
    for (const value of [true, false, true]) {
      const res = await call('staff.settingPresets.set', { preset, ...setting, value });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(await stored()).toBe(value);
    }
    for (const value of ['true', 1, null, [true]]) {
      const res = await call('staff.settingPresets.set', { preset, ...setting, value });
      expect(res.status, JSON.stringify(value)).toBe(422);
    }
    const input = { preset, ...setting, value: false };
    const refused = await call('staff.settingPresets.set', input, () => support);
    expect(refused.status).toBe(403);
    expect(await stored()).toBe(true);
  });
});

describe('permissions and audit', () => {
  it('support may list but not write', async () => {
    expect((await call('staff.settingPresets.list', { preset: NAMED }, () => support)).status).toBe(
      200,
    );
    for (const [name, input] of [
      ['staff.settingPresets.set', { preset: NAMED, module: MODULE, key: 'reply.limit', value: 1 }],
      ['staff.settingPresets.remove', { preset: NAMED, module: MODULE, key: 'reply.limit' }],
      ['staff.settingPresets.assign', { tenantId: crypto.randomUUID(), preset: NAMED }],
    ] as [string, unknown][]) {
      expect((await call(name, input, () => support)).status, name).toBe(403);
    }
  });

  it('one audit row per write, whose input summary holds no value', async () => {
    const preset = `audit-${RUN}`;
    const tenant = await createTestTenant({ planKey: PLAN });
    expect(
      (
        await call('staff.settingPresets.set', {
          preset,
          module: MODULE,
          key: 'reply.greeting',
          value: SECRET,
        })
      ).status,
    ).toBe(200);
    expect(
      (await call('staff.settingPresets.remove', { preset, module: MODULE, key: 'reply.greeting' }))
        .status,
    ).toBe(200);
    expect(
      (await call('staff.settingPresets.assign', { tenantId: tenant.tenantId, preset })).status,
    ).toBe(200);
    await call('staff.settingPresets.list', { preset });

    const rows = await sql<{ action: string; target: string; detail: string }>(
      `select action, target, detail::text as detail from platform.staff_audit
        where staff_id = $1 and (target = $2 or target = $3) order by at, id`,
      [owner.staffId, `preset:${preset}`, `tenant:${tenant.tenantId}`],
    );
    expect(rows.map((r) => r.action)).toEqual([
      'staff.settingPresets.set',
      'staff.settingPresets.remove',
      'staff.settingPresets.assign',
    ]);
    for (const row of rows) expect(row.detail).not.toContain(SECRET);
    const set = JSON.parse(rows[0]?.detail ?? '{}') as { input: Record<string, unknown> };
    expect(set.input).toEqual({
      preset,
      module: MODULE,
      key: 'reply.greeting',
      value: REDACTED,
    });
    const assign = JSON.parse(rows[2]?.detail ?? '{}') as { input: Record<string, unknown> };
    expect(assign.input).toEqual({ tenantId: tenant.tenantId, preset });
  });

  it('summarizeInput redacts the value of a preset write only', () => {
    expect(
      summarizeInput(
        { preset: 'p', module: 'm', key: 'k', value: SECRET },
        'staff.settingPresets.set',
      ),
    ).toEqual({ preset: 'p', module: 'm', key: 'k', value: '[redacted]' });
    expect(summarizeInput({ value: 'kept' }, 'overrides.setLimit')).toEqual({ value: 'kept' });
    expect(summarizeInput({ value: 'kept' }, 'constructor')).toEqual({ value: 'kept' });
    expect(summarizeInput({ value: 'kept' })).toEqual({ value: 'kept' });
  });
});

describe('assign, and what a tenant resolves', () => {
  it('refuses an unknown tenant, a bad name and a plan preset', async () => {
    const missing = await call('staff.settingPresets.assign', {
      tenantId: crypto.randomUUID(),
      preset: NAMED,
    });
    expect(missing.status).toBe(404);
    const tenant = await createTestTenant({ planKey: PLAN });
    const bad = await call('staff.settingPresets.assign', {
      tenantId: tenant.tenantId,
      preset: 'Not A Name',
    });
    expect(bad.status).toBe(422);
    expect(issuesOf(bad.data)).toEqual([{ path: 'preset', code: 'invalid_preset' }]);
    const plan = await call('staff.settingPresets.assign', {
      tenantId: tenant.tenantId,
      preset: `plan:${PLAN}`,
    });
    expect(plan.status).toBe(422);
    expect(issuesOf(plan.data)).toEqual([{ path: 'preset', code: 'plan_preset_not_assignable' }]);
    const id = await call('staff.settingPresets.assign', { tenantId: 'x', preset: NAMED });
    expect(id.status).toBe(422);
    const [row] = await sql<{ setting_preset: string | null }>(
      'select setting_preset from platform.tenant_overrides where tenant_id = $1::uuid',
      [tenant.tenantId],
    );
    expect(row?.setting_preset ?? null).toBeNull();
  });

  it('the plan preset applies, an assigned preset wins, clearing returns to the plan', async () => {
    const tenant = await createTestTenant({ planKey: PLAN });
    const other = await createTestTenant({ planKey: PLAN });
    const db = getTenantDb(tenant.tenantId);
    const valueNow = () =>
      createModuleSettingsReader({ db, planKey: PLAN }).value<number>(MODULE, 'reply.limit');

    expect(await valueNow()).toBe(10);
    const plan = await call('staff.settingPresets.set', {
      preset: `plan:${PLAN}`,
      module: MODULE,
      key: 'reply.limit',
      value: 42,
    });
    expect(plan.status, JSON.stringify(plan.data)).toBe(200);
    expect(await valueNow()).toBe(42);

    const named = await call('staff.settingPresets.set', {
      preset: NAMED,
      module: MODULE,
      key: 'reply.limit',
      value: 77,
    });
    expect(named.status, JSON.stringify(named.data)).toBe(200);
    const assigned = await call('staff.settingPresets.assign', {
      tenantId: tenant.tenantId,
      preset: NAMED,
    });
    expect(assigned.status, JSON.stringify(assigned.data)).toBe(200);
    expect(assigned.data).toEqual({ tenantId: tenant.tenantId, preset: NAMED });
    expect(await valueNow()).toBe(77);
    // Only the named tenant's row changed.
    expect(
      await createModuleSettingsReader({
        db: getTenantDb(other.tenantId),
        planKey: PLAN,
      }).value(MODULE, 'reply.limit'),
    ).toBe(42);

    const cleared = await call('staff.settingPresets.assign', {
      tenantId: tenant.tenantId,
      preset: null,
    });
    expect(cleared.status).toBe(200);
    expect(cleared.data).toEqual({ tenantId: tenant.tenantId, preset: null });
    expect(await valueNow()).toBe(42);
  });
});
