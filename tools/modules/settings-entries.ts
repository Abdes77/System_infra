// The entries of modules with settings in the catalogue of names, and what is wrong with them (design
// part 60, 4.6): the modules of the settings registry (packages/server/src/settings-module) and those
// that keep their settings themselves (packages/module-registry/src/settings). catalogue.ts calls it.
import type {
  CatalogueRights,
  CatalogueSettings,
} from '../../packages/module-registry/src/catalogue.ts';
import type {
  BoundModule,
  ModuleSettings,
  SettingDeclaration,
} from '../../packages/settings-registry/src/index.ts';
import { settingsForTenants } from '../../packages/settings-registry/src/shown.ts';
import { fieldsOf, labelKeys, present } from './catalogue.ts';

export interface DeclaredSettings {
  readonly registry: readonly ModuleSettings[];
  readonly bound: readonly BoundModule[];
}

type Named = { readonly procedure: string };

const settingOf = ({ key, labelKey, elsewhere }: SettingDeclaration) =>
  present({ key, labelKey, elsewhere });

/**
 * One entry per module a tenant may know of. Every customer's browser can load the file, so a
 * setting only staff know of (`staffOnly`) is left out as `settings.module.*` leaves it out, and so is
 * a module of nothing else: that name is an unknown one, of which the server says NOT_FOUND.
 * `rights` reads those of a procedure from its `meta`.
 */
export function settingsEntries(
  declared: DeclaredSettings | undefined,
  rights: (part: Named) => CatalogueRights,
): CatalogueSettings[] {
  const entry = (
    { module, settings }: Pick<ModuleSettings, 'module' | 'settings'>,
    keeps: CatalogueSettings['keeps'],
    more: Pick<CatalogueSettings, 'retired' | 'page' | 'params'>,
    [read, write]: readonly [Named, Named],
  ): CatalogueSettings[] => {
    const shown = settingsForTenants({ settings });
    if (shown === null) return [];
    const one: CatalogueSettings = present({
      name: module,
      kind: 'settings' as const,
      keeps,
      labelKey: `shell:moduleSettings.modules.${module}.title`,
      retired: more.retired,
      page: more.page,
      params: more.params,
      settings: shown.map(settingOf),
      read: present({ procedure: read.procedure, ...rights(read) }),
      write: present({ procedure: write.procedure, ...rights(write) }),
    });
    return [one];
  };
  const { registry, bound } = declared ?? { registry: [], bound: [] };
  return [
    ...registry.flatMap((mod) =>
      entry(mod, 'registry', { page: mod.page }, [
        { procedure: 'settings.module.get' },
        { procedure: 'settings.module.set' },
      ]),
    ),
    ...bound.flatMap((mod) => {
      const { retired, page, params, read, write } = mod.spec;
      const has = params !== undefined && Object.keys(params).length > 0;
      const more = { retired, page, params: has ? fieldsOf(params) : undefined };
      return entry(mod, 'module', more, [read, write]);
    }),
  ];
}

/** What is wrong with the two procedures of an entry. Those of a retired one may be gone. */
export function* settingsFaults(
  { name, retired, ...entry }: CatalogueSettings,
  paths: ReadonlySet<string>,
): Generator<string> {
  for (const member of ['read', 'write'] as const) {
    const { procedure, scope, effect } = entry[member];
    if (!paths.has(procedure)) {
      if (!retired) yield `${name}: there is no procedure "${procedure}" (${member})`;
      continue;
    }
    if (scope !== 'tenant') {
      yield `${name}: the scope of "${procedure}" (${member}) is "${scope}" and not "tenant"`;
    }
    if (member === 'read' && effect !== 'read') {
      yield `${name}: read only reads, but the effect of "${procedure}" is "${effect}"`;
    }
    if (member === 'write' && effect === 'read') {
      yield `${name}: write changes something, but the effect of "${procedure}" is "read"`;
    }
  }
}

/**
 * What the entries cannot show: a module declared both ways, and the words of a setting that stay
 * out of them (its help, those of its field, and the label of one only staff know of) without
 * English text.
 */
export function* settingsProblems(
  declared: DeclaredSettings | undefined,
  labels: (key: string) => string | undefined,
): Generator<string> {
  const { registry, bound } = declared ?? { registry: [], bound: [] };
  const registered = new Set(registry.map(({ module }) => module));
  for (const { module } of bound) {
    if (registered.has(module)) {
      yield `${module}: it keeps its settings itself and is in the settings registry too; it can be only one`;
    }
  }
  for (const { module, settings } of [...registry, ...bound]) {
    for (const { key, labelKey, helpKey, field, staffOnly } of settings) {
      const words = present({
        labelKey: staffOnly ? labelKey : undefined,
        helpKey: helpKey ?? undefined,
        field: field?.description,
      });
      for (const [place, text] of labelKeys(words, [key])) {
        if (!labels(text)?.trim()) yield `${module}: "${text}" (${place}) has no English text`;
      }
    }
  }
}
