// Reading a module's resolved settings for one tenant (track TSET, autobuild/SPEC.md Q37.122,
// Q37.125; design part 37, M6). Ported from the owner's repository (THIRD_PARTY.md):
// `loadSettings` and `createSettingsResolver` of packages/settings/src/server/resolver.ts and
// `loadLayers` of rows.ts, adapted from the agency, segment and business scopes of one
// transaction to the layers preset (platform data, through `platformApi()`) and tenant (through
// the request's `TenantDb`), and from "nothing is cached" to rows cached for one reader's
// lifetime: one reader per request or job run, never shared between tenants.
import { type ModuleSettingPresetRow, platformApi, type TenantDb } from '@erp/db';
import {
  type ModuleSettings,
  moduleView,
  type ResolvedModule,
  resolveModule,
  type SettingIssue,
  type SettingLayers,
  type SettingViewEntry,
  type StoredValue,
} from '@erp/settings-registry';
import { SettingNotFoundError } from './errors.ts';
import { moduleSettingsRegistry } from './registry.ts';
import { readTenantValues } from './store.ts';

/** The two platform functions the reader calls; `platformApi()` unless a test passes its own. */
export interface PresetSource {
  module_setting_preset_name(tenantId: string): Promise<string | null>;
  module_setting_presets_of(preset: string): Promise<ModuleSettingPresetRow[]>;
}

/**
 * The preset that applies to a tenant: the named one staff assigned
 * (`tenant_overrides.setting_preset`), else its plan's, `plan:<planKey>`. The plan key comes from
 * the tenant runtime the caller holds (`ctx.runtime.planKey` in a request,
 * `platformApi().tenant_runtime(tenantId)` in a job).
 */
export async function presetNameOf(
  tenantId: string,
  planKey: string,
  platform: PresetSource = platformApi(),
): Promise<string> {
  return (await platform.module_setting_preset_name(tenantId)) ?? `plan:${planKey}`;
}

/** What `settings.module.get` answers of one module: `moduleView` of the package. */
export interface ModuleSettingsView {
  entries: SettingViewEntry[];
  issues: SettingIssue[];
}

export interface ModuleSettingsReader {
  /** Every setting of the module, resolved default → preset → tenant. */
  resolve(module: string): Promise<ResolvedModule>;
  /** The per-setting view a settings form needs. */
  view(module: string): Promise<ModuleSettingsView>;
  /** The value in force of one setting. */
  value<T = unknown>(module: string, key: string): Promise<T>;
}

export interface ModuleSettingsReaderOptions {
  /** The tenant's database of this request or job run; the tenant is `db.tenantId`. */
  db: TenantDb;
  /** The tenant's plan key, from the tenant runtime the caller holds. */
  planKey: string;
  /** The platform functions; `platformApi()` by default. */
  platform?: PresetSource;
}

/** Caches a load; a failed load is forgotten so the next call tries again. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => {
    pending ??= load().catch((error: unknown) => {
      pending = null;
      throw error;
    });
    return pending;
  };
}

/**
 * A reader of one tenant's module settings. It reads the tenant's preset name once, the preset's
 * rows once and each module's tenant rows once, and keeps those rows for its own lifetime; every
 * `resolve` resolves again over them (the rows are cached, the result is not). An unknown module
 * is `SettingNotFoundError`. Each issue of a resolve (a stored row that was skipped) is logged
 * once per reader with `console.warn('settings.module.invalid_value', ...)`, never with the value.
 */
export function createModuleSettingsReader(
  options: ModuleSettingsReaderOptions,
): ModuleSettingsReader {
  const { db, planKey } = options;
  const tenantId = db.tenantId;
  const platform = options.platform ?? platformApi();
  const presetRows = once(async () => {
    const preset = await presetNameOf(tenantId, planKey, platform);
    const byModule = new Map<string, StoredValue[]>();
    for (const row of await platform.module_setting_presets_of(preset)) {
      const rows = byModule.get(row.module) ?? [];
      rows.push({ key: row.key, value: row.value, version: null, updatedAt: null });
      byModule.set(row.module, rows);
    }
    return byModule;
  });
  const tenantRows = new Map<string, () => Promise<StoredValue[]>>();
  const reported = new Set<string>();

  function moduleOf(name: string): ModuleSettings {
    const mod = moduleSettingsRegistry().module(name);
    if (mod === undefined) throw new SettingNotFoundError();
    return mod;
  }

  async function layersOf(mod: ModuleSettings): Promise<SettingLayers> {
    let tenant = tenantRows.get(mod.module);
    if (tenant === undefined) {
      tenant = once(() => readTenantValues(db, mod.module));
      tenantRows.set(mod.module, tenant);
    }
    const [preset, own] = await Promise.all([presetRows(), tenant()]);
    return { preset: preset.get(mod.module) ?? [], tenant: own };
  }

  function report(module: string, issues: readonly SettingIssue[]): void {
    for (const issue of issues) {
      const id = JSON.stringify([module, issue.layer, issue.key, issue.reason]);
      if (reported.has(id)) continue;
      reported.add(id);
      console.warn('settings.module.invalid_value', {
        tenantId,
        module,
        key: issue.key,
        layer: issue.layer,
        reason: issue.reason,
        codes: issue.problems.map((problem) => problem.code),
      });
    }
  }

  async function resolve(module: string): Promise<ResolvedModule> {
    const mod = moduleOf(module);
    const resolved = resolveModule(mod, await layersOf(mod));
    report(mod.module, resolved.issues);
    return resolved;
  }

  return {
    resolve,
    async view(module) {
      const mod = moduleOf(module);
      const view = moduleView(mod, await layersOf(mod));
      report(mod.module, view.issues);
      return view;
    },
    async value<T = unknown>(module: string, key: string): Promise<T> {
      const mod = moduleOf(module);
      if (mod.find(key) === undefined) throw new SettingNotFoundError();
      const resolved = await resolve(module);
      return resolved.settings[key]?.value as T;
    },
  };
}

const readers = new WeakMap<object, ModuleSettingsReader>();

/**
 * The reader of one request context: created on first use and kept as long as the context object
 * lives (the "cached per request" of the spec). Never shared: a context belongs to one request of
 * one tenant.
 */
export function moduleSettingsFor(ctx: {
  db: TenantDb;
  runtime: { planKey: string };
}): ModuleSettingsReader {
  let reader = readers.get(ctx);
  if (reader === undefined) {
    reader = createModuleSettingsReader({ db: ctx.db, planKey: ctx.runtime.planKey });
    readers.set(ctx, reader);
  }
  return reader;
}
