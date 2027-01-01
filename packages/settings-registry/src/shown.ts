// What a tenant may know of in a module (autobuild/SPEC.md Q37.123; design part 60, 4.6): the one rule
// for the answers of `settings.module.*` (packages/server/src/procedures/settings.ts) and for the
// catalogue of names every browser can load (tools/modules/settings-entries.ts). Types only, so the
// generator loads nothing with it; it also takes declarations read from JSON.
import type { ModuleSettings, SettingDeclaration } from './define.ts';

/**
 * The settings of a module a tenant may know of: what only staff know of (`staffOnly`) is left out.
 * Null for a module of nothing else, which is an unknown one to every tenant.
 */
export function settingsForTenants({
  settings,
}: Pick<ModuleSettings, 'settings'>): readonly SettingDeclaration[] | null {
  const shown = settings.filter((declaration) => !declaration.staffOnly);
  return shown.length === 0 && settings.length > 0 ? null : shown;
}
