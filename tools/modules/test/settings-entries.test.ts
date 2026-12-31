// The settings of modules in the catalogue of names (pnpm modules:catalogue; design part 60, 4.6):
// the entries made from declared modules and the `meta` of made-up procedures, every fault the check
// names, and the rights of the repository's own modules beside the contract.
import { describe, expect, it } from 'vitest';
import { contractToJson } from '../../../packages/api-contract/src/json.ts';
import { procedure } from '../../../packages/api-contract/src/meta.ts';
import type { CatalogueSettings } from '../../../packages/module-registry/src/catalogue.ts';
import {
  type BoundSpec,
  defineBoundModule,
  defineModule,
  defineSetting,
  f,
} from '../../../packages/settings-registry/src/index.ts';
import { buildCatalogue, catalogueProblems, repositoryInput } from '../catalogue.ts';
import type { DeclaredSettings } from '../settings-entries.ts';

const tenant = { feature: 'core', scope: 'tenant' } as const;
const procedures = contractToJson({
  settings: {
    module: {
      get: procedure({ ...tenant, effect: 'read', grant: 'customize' }),
      set: procedure({ ...tenant, effect: 'change', grant: 'customize' }),
    },
  },
  desk: {
    get: procedure({ ...tenant, effect: 'read' }),
    set: procedure({ ...tenant, effect: 'change', grant: ['manageMembers', 'customize'] }),
    buy: procedure({ ...tenant, effect: 'spend' }),
    // No effect: it counts as `change`.
    silent: procedure(tenant),
    open: procedure({ feature: 'core', scope: 'public', effect: 'read' }),
    app: procedure({ feature: 'core', scope: 'app', effect: 'change' }),
  },
}).procedures;

const setting = (module: string, more: object = {}) =>
  defineSetting({
    module,
    key: 'mode',
    field: f.choice([{ value: 'a', labelKey: 'x:option' }]),
    default: 'a',
    scopes: ['tenant'],
    tenantEditable: true,
    labelKey: 'x:label',
    helpKey: 'x:help',
    ...more,
  });
const desk = (read = 'desk.get', write = 'desk.set', more: Partial<BoundSpec> = {}) =>
  defineBoundModule(
    'desk',
    {
      page: '/settings/desk',
      read: { procedure: read, pick: () => ({ values: {}, version: null }) },
      write: { procedure: write, input: () => null, paths: { mode: 'mode' } },
      ...more,
    },
    [setting('desk')],
  );
const menu = defineModule('menu', [
  setting('menu', { elsewhere: { href: '/settings/names', labelKey: 'x:by_name' } }),
]);

const only = (settings: Partial<DeclaredSettings>) =>
  buildCatalogue({ parts: [], procedures, settings: { registry: [], bound: [], ...settings } });
const judge = (
  settings: Partial<DeclaredSettings>,
  more: Partial<Parameters<typeof catalogueProblems>[0]> = {},
) =>
  catalogueProblems({
    parts: [],
    procedures,
    settings: { registry: [], bound: [], ...settings },
    labels: () => 'Text',
    main: null,
    ...more,
  });

describe('the entries', () => {
  it('a module of the registry: the rights of settings.module.*, a better place, no values', () => {
    expect(only({ registry: [menu] })).toEqual([
      {
        name: 'menu',
        kind: 'settings',
        keeps: 'registry',
        labelKey: 'shell:moduleSettings.modules.menu.title',
        settings: [
          {
            key: 'mode',
            labelKey: 'x:label',
            elsewhere: { href: '/settings/names', labelKey: 'x:by_name' },
          },
        ],
        read: {
          procedure: 'settings.module.get',
          feature: 'core',
          effect: 'read',
          scope: 'tenant',
          grant: 'customize',
        },
        write: {
          procedure: 'settings.module.set',
          feature: 'core',
          effect: 'change',
          scope: 'tenant',
          grant: 'customize',
        },
      },
    ]);
    const own = defineModule('menu', [setting('menu')], { page: '/settings/menu' });
    expect(only({ registry: [own] })).toMatchObject([{ page: '/settings/menu' }]);
  });

  it('a bound module: its page, its params, and the rights of its own two procedures', () => {
    const field = f.text({ minLength: 1 });
    const params = { place: { field, labelKey: 'x:place', helpKey: 'x:place_help' } };
    const [entry] = only({ bound: [desk('desk.get', 'desk.set', { params })] });
    expect(entry).toEqual({
      name: 'desk',
      kind: 'settings',
      keeps: 'module',
      labelKey: 'shell:moduleSettings.modules.desk.title',
      page: '/settings/desk',
      params: {
        place: { field: field.description, labelKey: 'x:place', helpKey: 'x:place_help' },
      },
      settings: [{ key: 'mode', labelKey: 'x:label' }],
      read: { procedure: 'desk.get', feature: 'core', effect: 'read', scope: 'tenant' },
      write: {
        procedure: 'desk.set',
        feature: 'core',
        effect: 'change',
        scope: 'tenant',
        grant: ['manageMembers', 'customize'],
      },
    });
    expect(only({ bound: [desk('desk.get', 'desk.set', { params: {} })] })[0]).not.toHaveProperty(
      'params',
    );
    expect(only({ bound: [desk('desk.get', 'desk.set', { retired: true })] })).toMatchObject([
      { retired: true },
    ]);
  });

  it('stand among the others by name, and are none where nothing is declared', () => {
    const list = only({ registry: [menu], bound: [desk()] });
    expect(list.map(({ name }) => name)).toEqual(['desk', 'menu']);
    expect(buildCatalogue({ parts: [], procedures })).toEqual([]);
  });
});

describe('the faults', () => {
  it('finds nothing wrong with good modules of either sort', () => {
    expect(judge({ registry: [menu], bound: [desk()] })).toEqual([]);
    expect(judge({ bound: [desk('desk.get', 'desk.buy')] })).toEqual([]);
    expect(judge({ bound: [desk('desk.get', 'desk.silent')] })).toEqual([]);
  });

  it('a procedure that does not exist, unless the module is retired', () => {
    expect(judge({ bound: [desk('desk.gone', 'desk.lost')] })).toEqual([
      'desk: there is no procedure "desk.gone" (read)',
      'desk: there is no procedure "desk.lost" (write)',
    ]);
    expect(judge({ bound: [desk('desk.gone', 'desk.lost', { retired: true })] })).toEqual([]);
    expect(judge({ registry: [menu] }, { procedures: [] })).toEqual([
      'menu: there is no procedure "settings.module.get" (read)',
      'menu: there is no procedure "settings.module.set" (write)',
    ]);
  });

  it('a scope that is not "tenant"', () => {
    expect(judge({ bound: [desk('desk.open', 'desk.app')] })).toEqual([
      'desk: the scope of "desk.open" (read) is "public" and not "tenant"',
      'desk: the scope of "desk.app" (write) is "app" and not "tenant"',
    ]);
  });

  it('a read that changes, also by saying nothing, and a write that only reads', () => {
    expect(judge({ bound: [desk('desk.set', 'desk.get')] })).toEqual([
      'desk: read only reads, but the effect of "desk.set" is "change"',
      'desk: write changes something, but the effect of "desk.get" is "read"',
    ]);
    expect(judge({ bound: [desk('desk.silent')] })).toEqual([
      'desk: read only reads, but the effect of "desk.silent" is "change"',
    ]);
  });

  it('a module that is bound and in the registry at once', () => {
    const twice = defineModule('desk', [setting('desk')]);
    expect(judge({ registry: [menu, twice], bound: [desk()] })).toEqual([
      'desk: it keeps its settings itself and is in the settings registry too; it can be only one',
    ]);
  });

  it('every text without English: of the entry, and of the fields that stay out of it', () => {
    const params = { place: { field: f.text(), labelKey: 'x:place' } };
    const missing = judge(
      { registry: [menu], bound: [desk('desk.get', 'desk.set', { params })] },
      { labels: () => ' ' },
    );
    expect(missing.map((one) => one.replace(' has no English text', '')).sort()).toEqual([
      'desk: "shell:moduleSettings.modules.desk.title" (labelKey)',
      'desk: "x:help" (mode.helpKey)',
      'desk: "x:label" (settings.0.labelKey)',
      'desk: "x:option" (mode.field.options.0.labelKey)',
      'desk: "x:place" (params.place.labelKey)',
      'menu: "shell:moduleSettings.modules.menu.title" (labelKey)',
      'menu: "x:by_name" (settings.0.elsewhere.labelKey)',
      'menu: "x:help" (mode.helpKey)',
      'menu: "x:label" (settings.0.labelKey)',
      'menu: "x:option" (mode.field.options.0.labelKey)',
    ]);
  });

  it('a name main has and that is gone; changing sides keeps it', () => {
    const main = [{ name: 'desk' }];
    expect(judge({ bound: [desk()] }, { main })).toEqual([]);
    expect(judge({ registry: [defineModule('desk', [setting('desk')])] }, { main })).toEqual([]);
    expect(judge({}, { main })).toEqual([
      expect.stringMatching(/^desk: main has this name and it is gone here/),
    ]);
  });
});

it('the rights of every module of this repository are those of the contract, member by member', async () => {
  const { client, staff } = await repositoryInput();
  expect(staff.settings).toBeUndefined();
  const metas = new Map(client.procedures.map(({ path, meta }) => [path, meta]));
  const entries = buildCatalogue(client).filter(
    (entry): entry is CatalogueSettings => entry.kind === 'settings',
  );
  expect(entries.length).toBeGreaterThanOrEqual(5);
  for (const { read, write } of entries) {
    for (const { procedure: path, ...rights } of [read, write]) {
      expect(metas.get(path), path).toEqual(rights);
    }
  }
});
