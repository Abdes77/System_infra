// The English texts of the modules with settings (TUI08S01): the customer's settings pages read a
// module's title and line from `shell:moduleSettings.modules.<module>` and every label from the
// keys its declarations name. A module added to MODULE_SETTINGS without its texts fails here.
import { readFileSync } from 'node:fs';
import { defineModule, defineSetting, f, type ModuleSettings } from '@erp/settings-registry';
import { describe, expect, it } from 'vitest';
import { MODULE_SETTINGS } from '../../src/settings-module/modules.ts';

type Lookup = (catalogKey: string) => string | undefined;

const en: unknown = JSON.parse(
  readFileSync(new URL('../../../i18n/locales/en.json', import.meta.url), 'utf8'),
);
/** The English text at `<namespace>:<dotted.path>`; undefined when there is none, or a blank one. */
const english: Lookup = (catalogKey) => {
  let node: unknown = en;
  for (const part of catalogKey.replace(':', '.').split('.')) {
    if (typeof node !== 'object' || node === null || !Object.hasOwn(node, part)) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' && node.trim() !== '' ? node : undefined;
};

/** Every catalog key in a field description: options, properties, entries, units and "no value". */
function keysIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(keysIn);
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([name, child]) =>
    typeof child === 'string' && /Key$/.test(name) ? [child] : keysIn(child),
  );
}

/** Every catalog key a module's settings pages show. */
const keysOf = (mod: ModuleSettings): string[] => [
  `shell:moduleSettings.modules.${mod.module}.title`,
  `shell:moduleSettings.modules.${mod.module}.about`,
  ...mod.settings.flatMap((setting) => [
    setting.labelKey,
    ...(setting.helpKey === null ? [] : [setting.helpKey]),
    ...keysIn(setting.field.description),
  ]),
];
const missing = (mod: ModuleSettings, lookup: Lookup): string[] =>
  keysOf(mod).filter((key) => lookup(key) === undefined);

describe('the English texts of MODULE_SETTINGS', () => {
  it('has a title and a line for each module, and every label, help, option and entry its settings name', () => {
    expect(MODULE_SETTINGS.length).toBeGreaterThan(0);
    const gaps = MODULE_SETTINGS.flatMap((mod) => missing(mod, english));
    expect(gaps, 'add these keys to packages/i18n/locales/en.json').toEqual([]);
  });

  it('finds a gap of every kind of key', () => {
    const name = 'catalog_probe';
    const probe = defineModule(name, [
      defineSetting({
        module: name,
        key: 'rows',
        field: f.list(
          f.object({
            size: {
              labelKey: 'tset:probe.property',
              helpKey: 'tset:probe.propertyHelp',
              field: f.number({ min: 0, max: 9, unitKey: 'tset:probe.unit' }),
            },
            mode: {
              labelKey: 'common:save',
              field: f.nullable(
                f.choice([{ value: 'one', labelKey: 'tset:probe.option' }]),
                'tset:probe.none',
              ),
            },
          }),
          { itemLabelKey: 'tset:probe.entry' },
        ),
        default: [],
        labelKey: 'tset:probe.label',
        helpKey: 'tset:probe.help',
      }),
    ]);
    expect(missing(probe, english).sort()).toEqual(
      [
        'shell:moduleSettings.modules.catalog_probe.title',
        'shell:moduleSettings.modules.catalog_probe.about',
        'tset:probe.label',
        'tset:probe.help',
        'tset:probe.entry',
        'tset:probe.property',
        'tset:probe.propertyHelp',
        'tset:probe.unit',
        'tset:probe.option',
        'tset:probe.none',
      ].sort(),
    );
  });
});
