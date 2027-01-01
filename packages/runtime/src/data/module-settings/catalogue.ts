// What the settings ask the catalogue of names (design part 60, 4.1): is the module bound to its own
// two procedures, has it a page of its own, has a setting a better place. Every other name is a
// module of the settings registry, and the server alone says whether it exists: an app that is
// still open after a deployment shows a module its own catalogue lacks.
import type {
  CatalogueEntry,
  CatalogueRights,
  CatalogueSettings,
} from '@erp/module-registry/catalogue';
import file from '@erp/module-registry/catalogue.json';
import type { ModuleSettingsInput } from '../module-settings.ts';

/** `MODULE_PATTERN` of `@erp/settings-registry`, which brings its validation along; a test ties them. */
export const MODULE_NAME = /^[a-z][a-z0-9_]{0,39}$/;

/** The rights of `settings.module.*`, as the contract has them; a test ties them too. */
export const REGISTRY_RIGHTS = { feature: 'settings.module', grant: 'customize' } as const;

/** The page that draws any module without one of its own, at `<page>/<module>`. */
const GENERAL_PAGE = '/settings/modules';

// The generator wrote the file from these types; TypeScript reads `kind` in it as `string`.
const entries = (file as unknown as readonly CatalogueEntry[]).filter(
  (entry): entry is CatalogueSettings => entry.kind === 'settings',
);

/** What is known of a name; null for one no module can have and for one that is no longer served. */
export function knownOf(module: string): { entry: CatalogueSettings | undefined } | null {
  if (!MODULE_NAME.test(module)) return null;
  const entry = entries.find(({ name }) => name === module);
  return entry?.keeps === 'module' && entry.retired ? null : { entry };
}

/** The feature is on and the grant held: a list means any of them, an empty list nobody. */
export function holds(
  me: Pick<ModuleSettingsInput, 'features' | 'grants'>,
  { feature, grant }: CatalogueRights,
): boolean {
  if (feature === undefined || !me.features.includes(feature)) return false;
  if (grant === undefined) return true;
  return (typeof grant === 'string' ? [grant] : grant).some((one) => me.grants[one] === true);
}

/** In these stages a workspace reads and changes nothing. */
export const isReadOnly = (stage: string | undefined): boolean =>
  stage === 'restricted' || stage === 'shut';

/** The address of a module's settings, when the server's own menu says this person may open it. */
export function settingsHref(menu: ModuleSettingsInput['menu'], module: string): string | null {
  const known = knownOf(module);
  if (!known) return null;
  const own = known.entry?.page;
  const opens = own ?? GENERAL_PAGE;
  if (!menu?.some(({ to, locked }) => to === opens && !locked)) return null;
  return own ?? `${GENERAL_PAGE}/${module}`;
}
