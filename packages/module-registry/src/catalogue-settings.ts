// The entry of a module's settings in the generated catalogue (design part 60, 4.6): its name,
// fields by name and rights. What a value may be, its default and the value itself stay out: the
// server or the declaration says them. Types only, as catalogue.ts, which joins this kind to the others.
import type { SettingElsewhere } from '@erp/settings-registry';
import type { CatalogueField, CatalogueRights } from './catalogue.ts';

/** One of the two procedures with its rights, read from its `meta`. */
export interface CatalogueSettingsProcedure extends CatalogueRights {
  readonly procedure: string;
}

export interface CatalogueSetting {
  readonly key: string;
  readonly labelKey: string;
  /** Another page changes this value more easily. */
  readonly elsewhere?: SettingElsewhere;
}

export interface CatalogueSettings {
  /** The module's name: without a dot, so never that of a view or an operation. */
  readonly name: string;
  readonly kind: 'settings';
  /** `registry`: `tenant.module_settings`, through `settings.module.*`; `module`: its own table. */
  readonly keeps: 'registry' | 'module';
  readonly labelKey: string;
  readonly retired?: true;
  /** The module's own page, which the general form gives way to. */
  readonly page?: string;
  /** What the values belong to where that is not the company; left out when it is. */
  readonly params?: Readonly<Record<string, CatalogueField>>;
  readonly settings: readonly CatalogueSetting[];
  readonly read: CatalogueSettingsProcedure;
  readonly write: CatalogueSettingsProcedure;
}
