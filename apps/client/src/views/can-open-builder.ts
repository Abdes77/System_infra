// Who may open the builder: a user holding one of the five `config.*` grants (design part 4,
// 4.6), in the published configuration `me.get` reports. The caller also checks the feature
// `builder`. Kept apart from `@erp/builder`, which is loaded lazily, so the shell can import it;
// from the sub-path `contract`, so the shell does not load the rest of `@erp/permissions`.
import { CONFIG_GRANT_KEYS } from '@erp/permissions/contract';

export function canOpenBuilder(grants: Readonly<Record<string, boolean>>): boolean {
  return CONFIG_GRANT_KEYS.some((key) => grants[key] === true);
}
