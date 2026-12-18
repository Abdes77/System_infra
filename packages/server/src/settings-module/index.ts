// Module settings on the server (track TSET, autobuild/SPEC.md Q37.122): the registry, the store
// of tenant values and the per-request reader. The test seam `unregisterModuleSettings` is
// exported only from packages/server/src/testing.ts.
export { SettingConflictError, SettingNotEditableError, SettingNotFoundError } from './errors.ts';
export { MODULE_SETTINGS } from './modules.ts';
export { moduleSettingsRegistry, registerModuleSettings } from './registry.ts';
export {
  createModuleSettingsReader,
  type ModuleSettingsReader,
  type ModuleSettingsReaderOptions,
  type ModuleSettingsView,
  moduleSettingsFor,
  type PresetSource,
  presetNameOf,
} from './resolver.ts';
export {
  type ResetTenantValueInput,
  readTenantValues,
  resetTenantValue,
  type SetTenantValueInput,
  setTenantValue,
} from './store.ts';
