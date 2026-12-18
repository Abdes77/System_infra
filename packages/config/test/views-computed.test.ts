// T07D merge of main (T09B): the views of `config.resolved` (configuration.md §5.11) over computed
// fields and number patterns. The keep rule of a view (`resolveViews`) reads the fields of the
// record types resolved for the user, which `resolveConfig` builds with the policy made effective
// (`effectivePolicy`, permissions.md §3.10; §5.5, §5.8): a computed field whose formula reads a
// field hidden from the user, and a number dated by or counted per such a field, are hidden too.
// So a view that names one of them in any place (sort, columns, filter, grouping, measures) is
// not given to that user, although the role's own `fields` hide neither; a view over a computed
// field whose inputs the user sees is given, and every view is given to the administrator.
import { buildAccessPolicy } from '@erp/permissions';
import { describe, expect, it } from 'vitest';
import {
  type ConfigDoc,
  type ConfigInput,
  type ConfigLayer,
  type ConfigObject,
  type ResolvedConfig,
  resolveConfig,
  rolesOf,
  stackIssues,
  type ViewBody,
} from '../src/index.ts';

const id = (n: string): string => `0190f716-0000-7000-8000-${n.padStart(12, '0')}`;
const TEMPLATE = id('f00');
const USER = { id: id('f99') };

const DEAL = id('100');
const F = {
  price: id('101'),
  qty: id('102'),
  total: id('103'),
  qty2: id('104'),
  issued: id('105'),
  number: id('106'),
  region: id('107'),
  perRegion: id('108'),
};
const ROLE = { clerk: id('500'), admin: id('501') };
const V = {
  sortTotal: id('901'),
  columnTotal: id('902'),
  filterTotal: id('903'),
  measureTotal: id('904'),
  groupNumber: id('905'),
  columnPerRegion: id('906'),
  visible: id('907'),
};

const name = (en: string) => ({ en });
const field = (fieldId: string, key: string, body: Record<string, unknown>): ConfigObject =>
  ({
    id: fieldId,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId: DEAL, name: name(key), order: Number.parseInt(fieldId.slice(-4), 16), ...body },
  }) as ConfigObject;
const view = (viewId: string, key: string, body: Omit<ViewBody, 'name' | 'typeId'>) =>
  ({
    id: viewId,
    kind: 'view',
    key,
    rev: 1,
    body: { name: name(key), typeId: DEAL, ...body },
  }) as ConfigObject;
const ALL = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
};
const gt = (fieldId: string) => ({
  v: 1,
  root: { op: 'gt', left: { field: fieldId }, right: { value: 0 } },
});

/** The clerk may not see the price, the issue date nor the region; its own rule hides no other. */
const HIDDEN_BY_ROLE = [F.price, F.issued, F.region];

const objects = (): ConfigObject[] => [
  {
    id: DEAL,
    kind: 'record_type',
    key: 'deal',
    rev: 1,
    body: { name: name('deal'), pluralName: name('deals'), storage: 'json' },
  } as ConfigObject,
  field(F.price, 'price', { type: 'number' }),
  field(F.qty, 'qty', { type: 'number' }),
  // Over the hidden price: hidden from the clerk only by the effective policy.
  field(F.total, 'total', { type: 'number', computed: { formula: 'price * qty' } }),
  // Over the visible quantity: seen by the clerk.
  field(F.qty2, 'qty2', { type: 'number', computed: { formula: 'qty * 2' } }),
  field(F.issued, 'issued', { type: 'date' }),
  field(F.number, 'number', {
    type: 'text',
    autoNumber: { pattern: 'D-{YYYY}-{MM}-{seq:4}', dateFieldId: F.issued },
  }),
  field(F.region, 'region', {
    type: 'choice',
    options: [
      { id: 'north', label: name('North') },
      { id: 'south', label: name('South') },
    ],
  }),
  field(F.perRegion, 'per_region', {
    type: 'text',
    autoNumber: { pattern: 'R-{seq:4}', perFieldId: F.region },
  }),
  {
    id: ROLE.clerk,
    kind: 'role',
    key: 'clerk',
    rev: 1,
    body: {
      name: name('clerk'),
      grants: {},
      rules: {
        [DEAL]: { ...ALL, fields: Object.fromEntries(HIDDEN_BY_ROLE.map((f) => [f, 'hidden'])) },
      },
    },
  } as ConfigObject,
  {
    id: ROLE.admin,
    kind: 'role',
    key: 'admin',
    rev: 1,
    body: { name: name('admin'), grants: { customize: true }, rules: { [DEAL]: ALL } },
  } as ConfigObject,
  view(V.sortTotal, 'sort_total', { sort: [{ field: F.total, dir: 'desc' }] }),
  view(V.columnTotal, 'column_total', { columns: [F.qty, F.total] }),
  view(V.filterTotal, 'filter_total', { filter: gt(F.total) as ViewBody['filter'] }),
  view(V.measureTotal, 'measure_total', {
    groupBy: { field: 'createdAt', period: 'month' },
    measures: [{ fn: 'sum', field: F.total }],
  }),
  view(V.groupNumber, 'group_number', {
    groupBy: { field: F.number },
    measures: [{ fn: 'count' }],
  }),
  view(V.columnPerRegion, 'column_per_region', {
    columns: [F.perRegion],
    sort: [{ field: F.perRegion, dir: 'asc' }],
  }),
  view(V.visible, 'visible', {
    columns: [F.qty, F.qty2],
    sort: [{ field: F.qty2, dir: 'asc' }],
    filter: gt(F.qty2) as ViewBody['filter'],
    measures: [{ fn: 'sum', field: F.qty2 }],
    groupBy: { field: 'createdAt', period: 'month' },
  }),
];

const layers: ConfigLayer[] = [
  { templateId: TEMPLATE, version: 1, doc: { schemaVersion: 2, objects: objects() } as ConfigDoc },
];
const doc: ConfigDoc = { schemaVersion: 2, objects: [] };
const input: ConfigInput = { layers, doc, features: ['core', 'views.core'] };
const resolve = (roles: string[]): ResolvedConfig => resolveConfig(input, roles, USER);
const viewIds = (r: ResolvedConfig): string[] => (r.views ?? []).map((v) => v.id);

const OVER_HIDDEN: [string, string][] = [
  ['a sort by a computed field over a hidden input', V.sortTotal],
  ['a column of a computed field over a hidden input', V.columnTotal],
  ['a filter on a computed field over a hidden input', V.filterTotal],
  ['a measure of a computed field over a hidden input', V.measureTotal],
  ['a grouping by a number dated by a hidden date', V.groupNumber],
  ['a column and sort of a number counted per a hidden field', V.columnPerRegion],
];

describe('views over computed fields and number patterns (§5.11 with permissions.md §3.10)', () => {
  it('the stack is sound, and the role itself hides only the price, the date and the region', () => {
    expect(stackIssues({ layers, doc })).toEqual([]);
    const built = buildAccessPolicy(rolesOf({ objects: objects() }, [ROLE.clerk]), USER);
    // Without the effective policy, the computed field and both numbers would be seen.
    expect([...(built.types[DEAL]?.hidden ?? [])].sort()).toEqual([...HIDDEN_BY_ROLE].sort());
  });

  it.each(OVER_HIDDEN)('%s is not given to the clerk', (_how, viewId) => {
    const r = resolve([ROLE.clerk]);
    expect(viewIds(r)).not.toContain(viewId);
    expect(JSON.stringify(r.views ?? [])).not.toContain(viewId);
  });

  it('gives the clerk only the view over a computed field whose input it sees', () => {
    const r = resolve([ROLE.clerk]);
    expect(viewIds(r)).toEqual([V.visible]);
    const text = JSON.stringify(r);
    for (const gone of [F.total, F.number, F.perRegion, ...HIDDEN_BY_ROLE]) {
      expect(text, gone).not.toContain(gone);
    }
  });

  it('gives the administrator every view', () => {
    expect(viewIds(resolve([ROLE.admin])).sort()).toEqual(Object.values(V).sort());
  });
});
