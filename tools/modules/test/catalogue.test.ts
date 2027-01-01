// The generated catalogues of names (pnpm modules:catalogue): the entries made from declared parts
// and the `meta` of made-up procedures of both contracts, every fault `catalogueProblems` names, and
// that the committed files are the fresh run. The check itself: `pnpm check:selftest`.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contractToJson } from '../../../packages/api-contract/src/json.ts';
import { procedure } from '../../../packages/api-contract/src/meta.ts';
import { type AdminMeta, adminProcedure } from '../../../packages/api-contract-admin/src/meta.ts';
import type { CatalogueEntry } from '../../../packages/module-registry/src/catalogue.ts';
import {
  defineModuleParts,
  defineOperation,
  defineView,
  type ModuleParts,
} from '../../../packages/module-registry/src/index.ts';
import {
  allMembers,
  readAgain,
  removeMember,
  seats,
} from '../../../packages/module-registry/test/fixtures.ts';
import { f } from '../../../packages/settings-registry/src/index.ts';
import {
  buildCatalogue,
  CATALOGUE_FILES,
  type CatalogueInput,
  catalogueProblems,
  catalogueText,
  repositoryInput,
} from '../catalogue.ts';

const tenantProcedures = contractToJson({
  members: {
    remove: procedure({
      feature: 'core',
      scope: 'tenant',
      effect: 'change',
      grant: ['manageMembers', 'config.edit.roles'],
    }),
    // No effect: it counts as `change`.
    refresh: procedure({ feature: 'core', scope: 'tenant' }),
    list: procedure({ feature: 'core', scope: 'tenant', effect: 'read' }),
  },
  views: {
    members: {
      all: procedure({ feature: 'core', scope: 'tenant', effect: 'read', grant: 'manageMembers' }),
      seats: procedure({ feature: 'core', scope: 'tenant', effect: 'read', grant: [] }),
    },
  },
}).procedures;

/** A staff procedure with the effect TBLK2 brings to `AdminMeta`. */
const staffProcedure = (effect: string) =>
  adminProcedure('tenants.read').meta({ effect } as unknown as AdminMeta);
const staffProcedures = contractToJson({
  views: { tenants: { all: staffProcedure('read') } },
  tenants: { suspend: staffProcedure('change'), get: adminProcedure('tenants.read') },
}).procedures;

const members = defineModuleParts('members', {
  views: [seats, allMembers],
  operations: [removeMember, readAgain],
});

const text = 'tenants:some.text';
const allTenants = defineView({
  module: 'tenants',
  name: 'all',
  kind: 'rows',
  labelKey: text,
  columns: { name: { type: 'text', labelKey: text } },
  title: 'name',
});
type OperationSpec = Parameters<typeof defineOperation>[0];
const suspendWith = (more: Partial<OperationSpec> = {}) =>
  defineOperation({
    module: 'tenants',
    name: 'suspend',
    procedure: 'tenants.suspend',
    labelKey: text,
    args: {},
    refresh: ['tenants.all'],
    doneKey: text,
    ...more,
  });

const only = (entries: readonly CatalogueEntry[], name: string) =>
  entries.find((entry) => entry.name === name);

describe('buildCatalogue', () => {
  const list = buildCatalogue({ parts: [members], procedures: tenantProcedures });

  it('holds one entry per view and operation, sorted by name over all modules', () => {
    const beside = defineModuleParts('a', {
      views: [],
      operations: [suspendWith({ module: 'a', name: 'z' })],
    });
    const both = buildCatalogue({ parts: [members, beside], procedures: tenantProcedures });
    expect(both.map((entry) => entry.name)).toEqual([
      'a.z',
      'members.all',
      'members.readAgain',
      'members.remove',
      'members.seats',
    ]);
    expect(buildCatalogue({ parts: [beside, members], procedures: tenantProcedures })).toEqual(
      both,
    );
  });

  it('a view: its columns, its params as descriptions, and the rights of its procedure', () => {
    expect(only(list, 'members.all')).toEqual({
      name: 'members.all',
      kind: 'rows',
      procedure: 'views.members.all',
      labelKey: 'members:views.all',
      retired: true,
      feature: 'core',
      effect: 'read',
      scope: 'tenant',
      grant: 'manageMembers',
      columns: allMembers.columns,
      title: 'name',
      params: {
        unit: {
          field: allMembers.params.unit.field.description,
          labelKey: 'members:params.unit',
          helpKey: 'members:params.unit_help',
        },
        since: {
          field: {
            kind: 'nullable',
            inner: { kind: 'time', format: 'HH:MM' },
            nullLabelKey: 'members:params.any',
          },
          labelKey: 'members:params.since',
        },
      },
      defaultSort: { column: 'name', dir: 'asc' },
    });
  });

  it('an operation: every member it has, its args, and the rights of its procedure', () => {
    const {
      module: _module,
      name: _name,
      fullName,
      toInput: _toInput,
      args,
      ...same
    } = removeMember;
    expect(only(list, fullName)).toEqual({
      ...same,
      name: 'members.remove',
      kind: 'operation',
      feature: 'core',
      effect: 'change',
      scope: 'tenant',
      grant: ['manageMembers', 'config.edit.roles'],
      args: {
        userId: { field: args.userId.field.description, labelKey: 'members:args.user' },
        ids: {
          field: args.ids.field.description,
          labelKey: 'members:args.users',
          helpKey: 'members:args.users_help',
        },
        reason: { field: args.reason.field.description, labelKey: 'members:args.reason' },
      },
    });
  });

  it('an arg that says what its id names keeps it, and one that does not has no such member', () => {
    const args = {
      userId: { field: f.text(), labelKey: text, names: 'person' },
      note: { field: f.text(), labelKey: text },
    } as const;
    const beside = defineModuleParts('tenants', {
      views: [],
      operations: [suspendWith({ args })],
    });
    const [entry] = buildCatalogue({ parts: [beside], procedures: staffProcedures });
    expect(JSON.parse(JSON.stringify(entry)).args).toEqual({
      userId: { field: args.userId.field.description, labelKey: text, names: 'person' },
      note: { field: args.note.field.description, labelKey: text },
    });
  });

  it('keeps params, args and columns in the order declared, as JSON too', () => {
    const read = JSON.parse(catalogueText(list)) as CatalogueEntry[];
    expect(read).toEqual(list);
    expect(Object.keys((only(read, 'members.all') as { params: object }).params)).toEqual([
      'unit',
      'since',
    ]);
    expect(Object.keys((only(read, 'members.remove') as { args: object }).args)).toEqual([
      'userId',
      'ids',
      'reason',
    ]);
    expect(Object.keys((only(read, 'members.all') as { columns: object }).columns)).toEqual([
      'name',
      'state',
      'teams',
    ]);
  });

  it('leaves out what a part does not have, and keeps a grant that nobody holds', () => {
    expect(Object.keys(only(list, 'members.seats') as object)).toEqual([
      'name',
      'kind',
      'procedure',
      'labelKey',
      'feature',
      'effect',
      'scope',
      'grant',
      'columns',
      'title',
    ]);
    expect(only(list, 'members.seats')).toMatchObject({ grant: [] });
  });

  it('a part with its own toInput says so; no effect in the meta counts as change', () => {
    expect(only(list, 'members.readAgain')).toEqual({
      name: 'members.readAgain',
      kind: 'operation',
      procedure: 'members.refresh',
      labelKey: 'members:operations.read_again',
      feature: 'core',
      effect: 'change',
      scope: 'tenant',
      args: {
        page: { field: readAgain.args.page.field.description, labelKey: 'members:args.page' },
      },
      toInput: true,
      quiet: true,
      refresh: [],
      doneKey: 'members:done.read_again',
      result: 'row',
    });
    expect(only(list, 'members.remove')).not.toHaveProperty('toInput');
  });

  it('a staff part has the permission, and no scope or grant', () => {
    const parts = [
      defineModuleParts('tenants', { views: [allTenants], operations: [suspendWith()] }),
    ];
    const staff = buildCatalogue({ parts, procedures: staffProcedures });
    const rights = { feature: 'admin.core', permission: 'tenants.read' };
    expect(staff).toMatchObject([
      { name: 'tenants.all', effect: 'read', ...rights },
      { name: 'tenants.suspend', effect: 'change', args: {}, ...rights },
    ]);
    for (const entry of staff) {
      expect(entry).not.toHaveProperty('scope');
      expect(entry).not.toHaveProperty('grant');
    }
  });

  it('a retired part without a procedure keeps its name and has no rights', () => {
    const parts = [
      defineModuleParts('tenants', {
        views: [],
        operations: [suspendWith({ procedure: 'tenants.gone', retired: true })],
      }),
    ];
    expect(buildCatalogue({ parts, procedures: staffProcedures })).toEqual([
      {
        name: 'tenants.suspend',
        kind: 'operation',
        procedure: 'tenants.gone',
        labelKey: text,
        retired: true,
        args: {},
        refresh: ['tenants.all'],
        doneKey: text,
      },
    ]);
  });
});

describe('catalogueProblems', () => {
  const judge = (
    parts: readonly ModuleParts[],
    more: Partial<Parameters<typeof catalogueProblems>[0]> = {},
  ) =>
    catalogueProblems({
      parts,
      procedures: staffProcedures,
      labels: () => 'Text',
      main: null,
      ...more,
    });
  const tenants = (
    operation: Partial<OperationSpec> | null,
    views: ModuleParts['views'] = [allTenants],
  ) => [
    defineModuleParts('tenants', {
      views,
      operations: operation === null ? [] : [suspendWith(operation)],
    }),
  ];
  const withView = (more: Partial<Parameters<typeof defineView>[0]>) => [
    allTenants,
    defineView({
      module: 'tenants',
      name: 'state',
      kind: 'one',
      labelKey: text,
      columns: { name: { type: 'text', labelKey: text } },
      title: 'name',
      retired: true,
      ...more,
    }),
  ];
  const confirm = (preview: string) => ({
    confirm: { titleKey: text, textKey: text, preview },
  });

  it('finds nothing wrong with good parts of either list', () => {
    expect(judge(tenants({}))).toEqual([]);
    expect(judge([members], { procedures: tenantProcedures })).toEqual([]);
  });

  it('a procedure that does not exist, unless the part is retired', () => {
    expect(judge(tenants({ procedure: 'tenants.gone' }))).toEqual([
      'tenants.suspend: there is no procedure "tenants.gone"',
    ]);
    expect(judge(tenants({ procedure: 'tenants.gone', retired: true }))).toEqual([]);
  });

  it('a view that changes, an operation that reads, a tenant view without an effect', () => {
    const changing = contractToJson({
      views: { tenants: { all: staffProcedure('change') } },
    }).procedures;
    expect(judge(tenants(null), { procedures: changing })).toEqual([
      'tenants.all: a view only reads, but the effect of "views.tenants.all" is "change"',
    ]);
    expect(judge(tenants({ procedure: 'views.tenants.all' }))).toEqual([
      'tenants.suspend: an operation changes something, but the effect of "views.tenants.all" is "read"',
    ]);
    const silent = contractToJson({
      views: { tenants: { all: procedure({ feature: 'core', scope: 'tenant' }) } },
    }).procedures;
    expect(judge(tenants(null), { procedures: silent })).toEqual([
      'tenants.all: a view only reads, but the effect of "views.tenants.all" is "change"',
    ]);
  });

  it('a staff procedure whose meta names no effect', () => {
    expect(judge(tenants({ procedure: 'tenants.get' }))).toEqual([
      'tenants.suspend: the meta of the staff procedure "tenants.get" names no effect, which a part needs',
    ]);
  });

  it('refresh: only a view of the same list or records:<type key>', () => {
    expect(judge(tenants({ refresh: ['tenants.all', 'records:contact'] }))).toEqual([]);
    expect(judge(tenants({ refresh: ['members.all'] }))).toEqual([
      'tenants.suspend: refresh names "members.all", which is no view of this list',
    ]);
    expect(judge(tenants({ refresh: ['tenants.suspend'] }))).toEqual([
      'tenants.suspend: refresh names "tenants.suspend", which is no view of this list',
    ]);
  });

  it('confirm.preview: only a view of kind one that is still served', () => {
    const served = contractToJson({
      views: { tenants: { all: staffProcedure('read'), state: staffProcedure('read') } },
      tenants: { suspend: staffProcedure('change') },
    }).procedures;
    const preview = (name: string, views?: ModuleParts['views']) =>
      judge(tenants(confirm(name), views), { procedures: served });
    const says = 'tenants.suspend: the preview of confirm names';
    expect(preview('tenants.state', withView({ retired: undefined }))).toEqual([]);
    expect(preview('tenants.nothing')).toEqual([
      `${says} "tenants.nothing", which is no view of this list`,
    ]);
    expect(preview('tenants.suspend')).toEqual([
      `${says} "tenants.suspend", which is no view of this list`,
    ]);
    expect(preview('tenants.state', withView({}))).toEqual([
      `${says} "tenants.state", which is retired`,
    ]);
    expect(preview('tenants.all')).toEqual([
      `${says} "tenants.all", which is of kind "rows" and not "one"`,
    ]);
  });

  it('every catalog key without English text, with its place', () => {
    const asked: string[] = [];
    const problems = judge([members], {
      procedures: tenantProcedures,
      labels: (key) => {
        asked.push(key);
        return key === 'members:params.any' ? ' ' : undefined;
      },
    });
    const place = (name: string) =>
      problems
        .filter((problem) => problem.startsWith(`${name}: "`))
        .map((problem) => /\((.+)\) has no English text$/.exec(problem)?.[1]);
    expect(place('members.all')).toEqual([
      'labelKey',
      'columns.name.labelKey',
      'columns.state.labelKey',
      'columns.state.options.0.labelKey',
      'columns.state.options.1.labelKey',
      'columns.teams.labelKey',
      'columns.teams.options.0.labelKey',
      'params.unit.labelKey',
      'params.unit.helpKey',
      'params.since.field.nullLabelKey',
      'params.since.labelKey',
    ]);
    expect(place('members.remove')).toEqual([
      'labelKey',
      'helpKey',
      'args.userId.labelKey',
      'args.ids.labelKey',
      'args.ids.helpKey',
      'args.reason.field.nullLabelKey',
      'args.reason.labelKey',
      'confirm.titleKey',
      'confirm.textKey',
      'doneKey',
      'errors.last_admin',
    ]);
    expect(problems).toContain(
      'members.remove: "members:errors.last_admin" (errors.last_admin) has no English text',
    );
    expect(problems).toHaveLength(asked.length);
  });

  it('the words inside a field: units, options, entries and properties', () => {
    const args = {
      apiKey: {
        labelKey: 'x:arg',
        field: f.list(
          f.object({
            size: {
              labelKey: 'x:property',
              helpKey: 'x:help',
              field: f.number({ min: 0, max: 9, unitKey: 'x:unit' }),
            },
            pick: { labelKey: 'x:pick', field: f.choice([{ value: 'a:b', labelKey: 'x:option' }]) },
          }),
          { itemLabelKey: 'x:item' },
        ),
      },
    };
    const missing = judge(tenants({ args }), {
      labels: (key) => (key.startsWith('x:') ? undefined : 'Text'),
    });
    expect(missing.map((problem) => /"(x:\w+)"/.exec(problem)?.[1]).sort()).toEqual(
      ['x:arg', 'x:help', 'x:item', 'x:option', 'x:pick', 'x:property', 'x:unit'].sort(),
    );
    expect(missing).toHaveLength(7);
  });

  it('a name that main has and that is gone; a retired one is still there', () => {
    const main = [{ name: 'tenants.all' }, { name: 'tenants.suspend' }];
    expect(judge(tenants({ retired: true }), { main })).toEqual([]);
    expect(judge(tenants(null), { main })).toEqual([
      'tenants.suspend: main has this name and it is gone here; a name is permanent, so keep the part and mark it retired: true',
    ]);
  });
});

describe('the committed files', () => {
  it('are the fresh run, byte for byte, without a fault', async () => {
    const input = await repositoryInput();
    for (const list of ['client', 'staff'] as const) {
      const { parts, procedures }: CatalogueInput = input[list];
      expect(procedures.length).toBeGreaterThan(50);
      expect(readFileSync(CATALOGUE_FILES[list], 'utf8')).toBe(
        catalogueText(buildCatalogue({ parts, procedures })),
      );
    }
    // Each list is judged by its own contract.
    expect(input.client.procedures.map(({ path }) => path)).toContain('records.list');
    expect(input.staff.procedures.map(({ path }) => path)).toContain('tenants.list');
  });
});
