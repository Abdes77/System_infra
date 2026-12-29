// Which modules a workspace does not have, for the locks in the menu (docs/design/part-48.md).
// Names and features only: a lock never names a record or a count.
import type { LocalizedText } from './contract.ts';
import { isFeatureKey } from './feature-keys.ts';

export interface ModuleLock {
  key: string;
  name: LocalizedText;
  /** The keys that make the module work; one that is on is enough. */
  features: readonly string[];
}

/**
 * The modules none of whose features are on, in the order given. For showing only; it gives no
 * right. A module without feature keys is never locked. A key that is not in `FEATURES` counts as
 * not on: a module may be newer than the build. Only the members of `ModuleLock` are answered,
 * whatever else the caller's objects hold.
 */
export function lockedModules(
  modules: readonly ModuleLock[],
  features: readonly string[],
): ModuleLock[] {
  const on = new Set<string>(features.filter(isFeatureKey));
  return modules
    .filter((m) => m.features.length > 0 && !m.features.some((f) => on.has(f)))
    .map(({ key, name, features: needed }) => ({ key, name, features: needed }));
}
