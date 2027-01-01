// The settings of modules in this package (design part 60, 4.6): the list of the modules that keep
// theirs themselves, the entries of the generated catalogue, and what of them a browser may call by
// name. The rights in the file are held to the contract by tools/modules/test/settings-entries.test.ts.
import { describe, expect, it } from 'vitest';
import file from '../src/catalogue.json' with { type: 'json' };
import {
  type CatalogueEntry,
  type CatalogueSettings,
  catalogueProcedures,
} from '../src/catalogue.ts';
import { BOUND_SETTINGS } from '../src/settings/index.ts';

const entries = file as unknown as readonly CatalogueEntry[];
const ofSettings = entries.filter((entry): entry is CatalogueSettings => entry.kind === 'settings');

const bound = (name: string, more: Partial<CatalogueSettings> = {}): CatalogueSettings => ({
  name,
  kind: 'settings',
  keeps: 'module',
  labelKey: `shell:moduleSettings.modules.${name}.title`,
  page: `/settings/${name}`,
  settings: [{ key: 'mode', labelKey: 'shell:any.label' }],
  read: { procedure: `${name}.get`, feature: 'core', effect: 'read', scope: 'tenant' },
  write: { procedure: `${name}.set`, feature: 'core', effect: 'change', scope: 'tenant' },
  ...more,
});

describe('BOUND_SETTINGS', () => {
  it('is frozen, and each of its modules is in the catalogue as one that keeps its own', () => {
    expect(Object.isFrozen(BOUND_SETTINGS)).toBe(true);
    expect(ofSettings.filter(({ keeps }) => keeps === 'module').map(({ name }) => name)).toEqual(
      BOUND_SETTINGS.map(({ module }) => module).sort(),
    );
  });
});

describe('the settings in catalogue.json', () => {
  const registry = ofSettings.filter(({ keeps }) => keeps === 'registry');

  it('hold the modules of the registry with the rights of settings.module.get and .set', () => {
    expect(registry.map(({ name }) => name)).toEqual([
      'assistant',
      'intake',
      'knowledge',
      'personal',
      'shell',
    ]);
    const rights = { feature: 'settings.module', scope: 'tenant', grant: 'customize' };
    for (const { read, write } of registry) {
      expect(read).toEqual({ procedure: 'settings.module.get', effect: 'read', ...rights });
      expect(write).toEqual({ procedure: 'settings.module.set', effect: 'change', ...rights });
    }
  });

  it('name the one page of its own and the one better place', () => {
    expect(registry.flatMap(({ name, page }) => (page ? [[name, page]] : []))).toEqual([
      ['personal', '/settings/personal'],
    ]);
    const better = registry.flatMap(({ name, settings }) =>
      settings.flatMap(({ key, elsewhere }) => (elsewhere ? [[name, key, elsewhere]] : [])),
    );
    expect(better).toEqual([
      [
        'shell',
        'navigation.members',
        { href: '/settings/navigation', labelKey: 'shell:moduleSettings.chooseByName' },
      ],
    ]);
  });

  it('say of a setting its key, its label and a better place, and nothing else', () => {
    for (const { settings } of ofSettings) {
      for (const setting of settings) {
        const { key: _key, labelKey: _labelKey, elsewhere: _elsewhere, ...rest } = setting;
        expect(rest).toEqual({});
      }
    }
  });
});

describe('catalogueProcedures', () => {
  it('names nothing for the modules of the registry: they go through the typed client', () => {
    const registry = ofSettings.filter(({ keeps }) => keeps === 'registry');
    expect(registry).not.toEqual([]);
    expect(catalogueProcedures(registry)).toEqual(new Set());
  });

  it('names of the settings in the whole file the two procedures of each bound module alone', () => {
    const own = [
      'device.settingsGet',
      'device.settingsSet',
      'emailSettings.get',
      'emailSettings.set',
      'schedule.settings.get',
      'schedule.settings.set',
    ];
    expect([...catalogueProcedures(ofSettings)]).toEqual(own);
    const others = entries.filter(({ kind }) => kind !== 'settings');
    expect([...catalogueProcedures(entries)].sort()).toEqual(
      [...catalogueProcedures(others), ...own].sort(),
    );
  });

  it('names read and write of a module that keeps its own, unless it is retired', () => {
    const registry = ofSettings.filter(({ keeps }) => keeps === 'registry');
    expect([...catalogueProcedures([bound('desk'), ...registry])]).toEqual([
      'desk.get',
      'desk.set',
    ]);
    expect(catalogueProcedures([bound('desk', { retired: true })]).size).toBe(0);
  });
});
