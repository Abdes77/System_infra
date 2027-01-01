// The one rule of this browser for what the catalogue of names offers a person: the views
// (`access.ts`) and the settings (`../module-settings/access.ts`) ask it. It is comfort: the server
// refuses on its own.
import type { CatalogueRights } from '@erp/module-registry/catalogue';
import type { Rights } from '../modules.ts';

/** The feature is on and the grant held: a list means any of them, an empty list nobody. */
export function holds({ features, grants }: Rights, { feature, grant }: CatalogueRights): boolean {
  if (feature === undefined || !features.includes(feature)) return false;
  return grant === undefined || [grant].flat().some((one) => grants?.[one] === true);
}
