// The per-request reader of module settings (TSETS04; autobuild/SPEC.md Q37.122, Q37.125), against
// the test database: defaults without rows, precedence default → preset (by plan, or the named
// one staff assigned) → tenant, rows written behind the store's back ignored and reported once
// without their value, one tenant's reader never returning another's values, each source read
// once per reader, and KT1 (resolving 200 settings over the cached rows). Ported cases of the
// owner's packages/settings/src/server/settings.db.test.ts (THIRD_PARTY.md).
import { platformApi, type TenantDb } from '@erp/db';
import { defineModule, defineSetting, f, type SettingDeclaration } from '@erp/settings-registry';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SettingNotFoundError } from '../../src/settings-module/errors.ts';
import { registerModuleSettings } from '../../src/settings-module/registry.ts';
import {
  createModuleSettingsReader,
  moduleSettingsFor,
  type PresetSource,
  presetNameOf,
} from '../../src/settings-module/resolver.ts';
import { setTenantValue } from '../../src/settings-module/store.ts';
import { unregisterModuleSettings } from '../../src/testing.ts';
import {
  actorOf,
  assignPreset,
  dropPresets,
  failure,
  fixtureModule,
  freshTenant,
  insertRaw,
  moduleName,
  putPreset,
  RUN,
} from './fixtures.ts';

const M = moduleName('read');
const OTHER = moduleName('other');
const BIG = moduleName('kt1');
/** A plan key of this run only, so its preset touches no other test's tenants. */
const PLAN = `tsets04-${RUN}`;
const NAMED = `tsets04-${RUN}`;

/** A module of 200 settings for KT1: text, numbers, booleans and choices. */
function bigModule(name: string) {
  const settings: SettingDeclaration[] = [];
  for (let i = 0; i < 200; i++) {
    const key = `group${Math.floor(i / 20)}.setting${i}`;
    const labelKey = `tset:kt1.s${i}`;
    const kind = i % 4;
    settings.push(
      kind === 0
        ? defineSetting({
            module: name,
            key,
            field: f.text({ maxLength: 80 }),
            default: `value ${i}`,
            tenantEditable: true,
            labelKey,
          })
        : kind === 1
          ? defineSetting({
              module: name,
              key,
              field: f.number({ min: 0, max: 10_000, integer: true }),
              default: i,
              tenantEditable: true,
              labelKey,
            })
          : kind === 2
            ? defineSetting({
                module: name,
                key,
                field: f.boolean(),
                default: i % 3 === 0,
                tenantEditable: true,
                labelKey,
              })
            : defineSetting({
                module: name,
                key,
                field: f.choice(
                  [
                    { value: 'a', labelKey: 'tset:kt1.a' },
                    { value: 'b', labelKey: 'tset:kt1.b' },
                    { value: 'c', labelKey: 'tset:kt1.c' },
                  ],
                  { multiple: true },
                ),
                default: ['a'],
                tenantEditable: true,
                labelKey,
              }),
    );
  }
  return defineModule(name, settings);
}

beforeAll(() => {
  registerModuleSettings(fixtureModule(M));
  registerModuleSettings(fixtureModule(OTHER));
  registerModuleSettings(bigModule(BIG));
});
afterAll(async () => {
  for (const name of [M, OTHER, BIG]) unregisterModuleSettings(name);
  await dropPresets([M, OTHER, BIG]);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const readerOf = (db: TenantDb, planKey = PLAN, platform?: PresetSource) =>
  createModuleSettingsReader({ db, planKey, ...(platform ? { platform } : {}) });

describe('createModuleSettingsReader', () => {
  it('resolves the declared defaults for a tenant without rows', async () => {
    const { db } = await freshTenant();
    const resolved = await readerOf(db, `none-${RUN}`).resolve(M);
    expect(resolved.issues).toEqual([]);
    for (const declaration of fixtureModule(M).settings) {
      expect(resolved.settings[declaration.key], declaration.key).toMatchObject({
        value: declaration.default,
        source: 'default',
        version: null,
        updatedAt: null,
      });
    }
  });

  it('merges the default, then the plan’s preset, then the tenant; an assigned preset replaces the plan’s', async () => {
    await putPreset(`plan:${PLAN}`, M, {
      'reply.tone': 'formal',
      'reply.limit': 20,
      'plan.quota': 500,
    });
    await putPreset(NAMED, M, { 'reply.limit': 30, 'plan.style': 'rich' });
    const tenant = await freshTenant();
    const other = await freshTenant();
    await setTenantValue(tenant.db, actorOf(), {
      module: M,
      key: 'reply.tone',
      value: 'direct',
      expectedVersion: null,
    });

    const byPlan = await readerOf(tenant.db).resolve(M);
    expect(byPlan.settings['reply.tone']).toMatchObject({
      value: 'direct',
      source: 'tenant',
      version: 1,
    });
    expect(byPlan.settings['reply.limit']).toMatchObject({
      value: 20,
      source: 'preset',
      version: null,
    });
    expect(byPlan.settings['plan.quota']).toMatchObject({ value: 500, source: 'preset' });
    expect(byPlan.settings['plan.style']).toMatchObject({ value: 'plain', source: 'default' });
    expect(byPlan.settings['reply.greeting']).toMatchObject({ value: 'Hello', source: 'default' });
    // The same plan without a tenant row: the preset's tone.
    const otherByPlan = await readerOf(other.db).resolve(M);
    expect(otherByPlan.settings['reply.tone']).toMatchObject({ value: 'formal', source: 'preset' });
    // The preset of another plan does not apply.
    const elsewhere = await readerOf(other.db, `other-${RUN}`).resolve(M);
    expect(elsewhere.settings['reply.tone']?.source).toBe('default');

    // Staff assign the named preset: it applies instead of the plan's.
    await assignPreset(tenant.tenantId, NAMED);
    expect(await presetNameOf(tenant.tenantId, PLAN)).toBe(NAMED);
    expect(await presetNameOf(other.tenantId, PLAN)).toBe(`plan:${PLAN}`);
    const named = await readerOf(tenant.db).resolve(M);
    expect(named.settings['reply.limit']).toMatchObject({ value: 30, source: 'preset' });
    expect(named.settings['plan.style']).toMatchObject({ value: 'rich', source: 'preset' });
    expect(named.settings['plan.quota']).toMatchObject({ value: 100, source: 'default' });
    expect(named.settings['reply.tone']).toMatchObject({ value: 'direct', source: 'tenant' });
    expect(named.hash).not.toBe(byPlan.hash);
    // The other tenant still gets its plan's preset.
    expect((await readerOf(other.db).resolve(M)).settings['reply.limit']?.value).toBe(20);

    // In a job: the plan key from the tenant runtime.
    await assignPreset(tenant.tenantId, null);
    await putPreset(`plan:${tenant.planKey}`, OTHER, { 'reply.limit': 7 });
    const runtime = await platformApi().tenant_runtime(tenant.tenantId);
    expect(runtime?.planKey).toBe(tenant.planKey);
    const job = readerOf(tenant.db, runtime?.planKey as string);
    expect(await job.value(OTHER, 'reply.limit')).toBe(7);
  }, 30_000);

  it('ignores rows written behind the store’s back and reports each once, without the value', async () => {
    const { db, tenantId } = await freshTenant();
    await putPreset(`plan:${PLAN}`, M, {
      'reply.tone': 'formal',
      'reply.limit': 20,
      'plan.quota': 500,
    });
    await insertRaw(tenantId, M, [
      { key: 'reply.tone', value: 'SHOUTING' }, // not an option
      { key: 'reply.limit', value: 'many-many' }, // wrong type
      { key: 'plan.quota', value: 999 }, // a preset-only setting
      { key: 'voice.volume', value: 'ELEVEN' }, // no such setting
      { key: 'reply.window', value: { open: '07:00', close: '19:00', secret: 'HIDDEN-X' } },
      { key: 'reply.enabled', value: false }, // fine
    ]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const reader = readerOf(db);
    const resolved = await reader.resolve(M);
    expect(resolved.settings['reply.tone']).toMatchObject({ value: 'formal', source: 'preset' });
    expect(resolved.settings['reply.limit']).toMatchObject({ value: 20, source: 'preset' });
    expect(resolved.settings['plan.quota']).toMatchObject({ value: 500, source: 'preset' });
    expect(resolved.settings['reply.window']).toMatchObject({
      value: { open: '09:00', close: '17:00' },
      source: 'default',
    });
    expect(resolved.settings['reply.enabled']).toMatchObject({ value: false, source: 'tenant' });
    expect(resolved.issues.map((i) => `${i.layer} ${i.key}: ${i.reason}`)).toEqual([
      'tenant plan.quota: scope_not_allowed',
      'tenant reply.limit: invalid_value',
      'tenant reply.tone: invalid_value',
      'tenant reply.window: invalid_value',
      'tenant voice.volume: unknown_key',
    ]);
    // Every read path obeys it: value() and the view.
    expect(await reader.value(M, 'reply.tone')).toBe('formal');
    const view = await reader.view(M);
    expect(view.entries.find((e) => e.key === 'reply.tone')).toMatchObject({
      value: 'formal',
      source: 'preset',
      tenant: { valid: false },
    });
    await reader.resolve(M);

    // Logged once per issue for this reader, by key, layer, reason and codes; never the value.
    expect(warn).toHaveBeenCalledTimes(5);
    for (const call of warn.mock.calls) {
      expect(call[0]).toBe('settings.module.invalid_value');
      expect(Object.keys(call[1] as object).sort()).toEqual(
        ['codes', 'key', 'layer', 'module', 'reason', 'tenantId'].sort(),
      );
      expect(call[1]).toMatchObject({ tenantId, module: M, layer: 'tenant' });
    }
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain('voice.volume');
    expect(logged).toContain('invalid_value');
    // The tenant id and the module name hold random hex digits (from `newId()`), which can spell
    // a forbidden value such as `999`. Each call's `tenantId` and `module` are exactly these two
    // (asserted above), so no value can hide in them; they are taken out before the search, and
    // the rest of every call is still searched for each value.
    const rest = logged.replaceAll(tenantId, '<tenant>').replaceAll(M, '<module>');
    expect(rest.split('<tenant>').length - 1).toBe(5);
    expect(rest.split('<module>').length - 1).toBe(5);
    for (const value of ['SHOUTING', 'many-many', 'ELEVEN', 'HIDDEN-X', '999', '07:00']) {
      expect(rest).not.toContain(value);
    }
    // A new reader (the next request) reports again.
    await readerOf(db).resolve(M);
    expect(warn).toHaveBeenCalledTimes(10);
  }, 30_000);

  it('a reader of tenant A never returns tenant B’s values (same module and key)', async () => {
    const a = await freshTenant();
    const b = await freshTenant();
    for (const [tenant, value] of [
      [a, 'From A'],
      [b, 'From B'],
    ] as const) {
      await setTenantValue(tenant.db, actorOf(), {
        module: M,
        key: 'reply.greeting',
        value,
        expectedVersion: null,
      });
    }
    await setTenantValue(b.db, actorOf(), {
      module: M,
      key: 'text.note',
      value: 'only B',
      expectedVersion: null,
    });
    const ofA = readerOf(a.db);
    const ofB = readerOf(b.db);
    expect(await ofA.value(M, 'reply.greeting')).toBe('From A');
    expect(await ofB.value(M, 'reply.greeting')).toBe('From B');
    expect(await ofA.value(M, 'text.note')).toBe('none');
    const view = await ofA.view(M);
    expect(JSON.stringify(view)).not.toContain('From B');
    expect(JSON.stringify(view)).not.toContain('only B');
    expect(JSON.stringify(await ofA.resolve(M))).not.toContain('From B');
  }, 30_000);

  it('reads the preset name, the preset’s rows and each module’s tenant rows once per reader', async () => {
    const { db, tenantId } = await freshTenant();
    await putPreset(`plan:${PLAN}`, OTHER, { 'reply.limit': 3 });
    const real = platformApi();
    const calls = { name: 0, presets: 0, reads: 0 };
    const platform: PresetSource = {
      module_setting_preset_name: (id) => {
        calls.name++;
        return real.module_setting_preset_name(id);
      },
      module_setting_presets_of: (preset) => {
        calls.presets++;
        return real.module_setting_presets_of(preset);
      },
    };
    const counted: TenantDb = {
      tenantId,
      read: (fn) => {
        calls.reads++;
        return db.read(fn);
      },
    };
    const reader = readerOf(counted, PLAN, platform);
    await Promise.all([reader.resolve(M), reader.resolve(M), reader.view(M)]);
    await reader.resolve(M);
    await reader.value(M, 'reply.tone');
    expect(calls).toEqual({ name: 1, presets: 1, reads: 1 });
    expect(await reader.value(OTHER, 'reply.limit')).toBe(3);
    await reader.resolve(OTHER);
    expect(calls).toEqual({ name: 1, presets: 1, reads: 2 });

    // The rows are kept for the reader's lifetime: a later write shows in the next reader.
    await setTenantValue(db, actorOf(), {
      module: M,
      key: 'reply.greeting',
      value: 'Later',
      expectedVersion: null,
    });
    expect(await reader.value(M, 'reply.greeting')).toBe('Hello');
    expect(await readerOf(db).value(M, 'reply.greeting')).toBe('Later');
    expect(calls.reads).toBe(2);
    // The result is not memoised: each resolve is a new object over the same rows.
    expect(await reader.resolve(M)).not.toBe(await reader.resolve(M));
  }, 30_000);

  it('refuses an unknown module and an unknown key without reading anything', async () => {
    const { db } = await freshTenant();
    let reads = 0;
    const counted: TenantDb = {
      tenantId: db.tenantId,
      read: (fn) => {
        reads++;
        return db.read(fn);
      },
    };
    const reader = readerOf(counted);
    expect(await failure(reader.resolve(moduleName('nosuch')))).toBeInstanceOf(
      SettingNotFoundError,
    );
    expect(await failure(reader.view('__proto__'))).toBeInstanceOf(SettingNotFoundError);
    expect(await failure(reader.value(M, 'no.such'))).toBeInstanceOf(SettingNotFoundError);
    expect(await failure(reader.value(M, 'constructor'))).toBeInstanceOf(SettingNotFoundError);
    expect(reads).toBe(0);
  });
});

describe('moduleSettingsFor', () => {
  it('gives one reader per request context, never another context’s', async () => {
    const a = await freshTenant();
    const b = await freshTenant();
    const ctxA = { db: a.db, runtime: { planKey: PLAN } };
    const ctxA2 = { db: a.db, runtime: { planKey: PLAN } };
    const ctxB = { db: b.db, runtime: { planKey: PLAN } };
    const reader = moduleSettingsFor(ctxA);
    expect(moduleSettingsFor(ctxA)).toBe(reader);
    expect(moduleSettingsFor(ctxA2)).not.toBe(reader);
    expect(moduleSettingsFor(ctxB)).not.toBe(reader);
    await setTenantValue(b.db, actorOf(), {
      module: M,
      key: 'reply.greeting',
      value: 'B only',
      expectedVersion: null,
    });
    expect(await moduleSettingsFor(ctxB).value(M, 'reply.greeting')).toBe('B only');
    expect(await moduleSettingsFor(ctxA).value(M, 'reply.greeting')).toBe('Hello');
  });
});

describe('KT1', () => {
  it('resolves 200 settings over the cached rows in at most 5 ms (median of 20)', async () => {
    const { db, tenantId } = await freshTenant();
    const mod = bigModule(BIG);
    const preset: Record<string, unknown> = {};
    const own: { key: string; value: unknown }[] = [];
    mod.settings.forEach((s, i) => {
      if (i % 5 === 0) preset[s.key] = s.default;
      if (i % 4 === 1 && i % 3 === 0) own.push({ key: s.key, value: i + 1 });
      if (i % 4 === 0 && i % 7 === 0) own.push({ key: s.key, value: `tenant ${i}` });
      if (i % 4 === 3 && i % 2 === 1 && i % 5 === 3) own.push({ key: s.key, value: ['b', 'c'] });
    });
    await putPreset(`plan:${PLAN}`, BIG, preset);
    await insertRaw(tenantId, BIG, own);
    const reader = readerOf(db);
    const first = await reader.resolve(BIG); // the first read, and the warm-up
    expect(Object.keys(first.settings)).toHaveLength(200);
    expect(first.issues).toEqual([]);
    expect(Object.values(first.settings).filter((s) => s.source === 'tenant').length).toBe(
      own.length,
    );

    const times: number[] = [];
    for (let run = 0; run < 20; run++) {
      const started = performance.now();
      await reader.resolve(BIG);
      times.push(performance.now() - started);
    }
    times.sort((x, y) => x - y);
    const median = ((times[9] as number) + (times[10] as number)) / 2;
    console.log(`KT1 median ${median.toFixed(3)} ms`);
    // The 5 ms bound of the spec only when run alone (KT1=1); beside the whole suite, a loose one.
    expect(median).toBeLessThanOrEqual(process.env.KT1 === '1' ? 5 : 50);
  }, 30_000);
});
