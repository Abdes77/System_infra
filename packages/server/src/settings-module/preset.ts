// Which preset applies to a tenant. This file imports nothing but `@erp/db`, so that the tenant
// restore can ask it without loading the server.
import { type ModuleSettingPresetRow, platformApi } from '@erp/db';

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
