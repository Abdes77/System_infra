// The pages of the CRM template around a logged call, meeting or e-mail (step TUI09S13, QU09.13,
// QU09.14, QU09.19) and around a quote (step TUI09S14, QU09.15 to QU09.17), and the calendar of tasks
// and meetings (step TUI09S15, QU09.18), as `config.resolved` gives them to admin, sales and viewer,
// with the keys of acme's timeline, print templates and calendar and without them: what each page
// holds, that every action finds its page and its parameters, that `interaction_new` shows one form
// for each origin, what a new interaction, quote and line start with, that no `cancelled` action and
// no `create` action of a list reads a payload it never gets, that a page of a quote stays whole for
// a role that does not see its money, and that the calendar opens the entry it was asked for and is
// absent, with its place in the menu, without its key. Last (step TUI09S17, QU09.22) what somebody
// without a right or with an address typed by hand gets: no page names a field that is hidden from
// the role, a hidden source is copied to nowhere, a form takes no value that does not fit, a page
// without its record says so, and the server refuses a sales member what is another person's.
import { join } from 'node:path';
import {
  type Action,
  type BlockNode,
  type ConfigDoc,
  type ConfigObject,
  effectiveConfig,
  nodesOf,
  type PageBody,
  parseConfigDoc,
  type ResolvedConfig,
  type ResolvedPage,
  resolveConfig,
  toSchemaView,
} from '@erp/config';
import { evaluate, type Scope } from '@erp/records/expr';
import type { RecordRow } from '@erp/records/model';
import { beforeAll, describe, expect, it } from 'vitest';
import { readTemplate, templatesDir } from '../../../tools/seed/templates.mjs';
import { sourceQuery, visibleSources } from '../../blocks/src/blocks/calendar/query.ts';
import {
  type CalendarSettings,
  calendarSettings,
} from '../../blocks/src/blocks/calendar/settings.ts';
import { copiedValues, startingValues } from '../../blocks/src/blocks/form/copy.ts';
import { resolveDefaults } from '../../blocks/src/blocks/form/model.ts';
import { type FormSettings, formSettings } from '../../blocks/src/blocks/form/settings.ts';
import { visibleRelated } from '../../blocks/src/blocks/timeline/related.ts';
import {
  type TimelineSettings,
  timelineSettings,
} from '../../blocks/src/blocks/timeline/settings.ts';
import { createRegistry } from '../../blocks/src/registry.ts';
import { registerStandardBlocks } from '../../blocks/src/standard.ts';
import { resolveOperand } from '../../runtime/src/actions.ts';
import { coerceParam } from '../../runtime/src/render/location.ts';
import { openablePages } from '../../runtime/src/render/reach.ts';
import { recordPageOf } from '../../runtime/src/render/record-page.ts';
import { testApp } from '../src/testing.ts';
import { answer, crmWorkspace, type Member, type Workspace } from './procedures/support.ts';

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const doc = parseConfigDoc(crm.doc);
const registry = createRegistry();
registerStandardBlocks(registry);

const ROLES = ['admin', 'sales', 'viewer'] as const;
type Role = (typeof ROLES)[number];
const USER = '018f3c00-0000-7000-8000-00000000e001';
/** Every workspace has `core`; acme has the keys of the timeline, print templates and calendar too. */
const WITHOUT = ['core', 'records.pdf'];
const CALENDAR = 'calendar.view';
const WITH = [...WITHOUT, 'records.comments', 'records.history', 'print.templates', CALENDAR];
const KEYS = [
  { name: 'with the keys', features: WITH },
  { name: 'without the keys', features: WITHOUT },
];
const CASES = ROLES.flatMap((role) => KEYS.map((k) => ({ role, ...k })));

const objectOf = (kind: ConfigObject['kind'], key: string, typeId?: string): ConfigObject => {
  const found = doc.objects.find(
    (o) =>
      o.kind === kind &&
      o.key === key &&
      (typeId === undefined || (o.body as { typeId?: string }).typeId === typeId),
  );
  if (!found) throw new Error(`crm has no ${kind} ${key}`);
  return found;
};
const typeId = (key: string) => objectOf('record_type', key).id;
const INTERACTION = typeId('interaction');
const field = (type: string, key: string) => objectOf('field', key, typeId(type)).id;
const pageId = (key: string) => objectOf('page', key).id;

function configOf(role: Role, features: readonly string[]): ResolvedConfig {
  return resolveConfig(
    {
      layers: [{ templateId: crm.id, version: 1, doc }],
      doc: { schemaVersion: doc.schemaVersion, objects: [] },
      features,
    },
    [objectOf('role', role).id],
    { id: USER },
  );
}
function pageOf(config: ResolvedConfig, key: string): ResolvedPage {
  const page = config.pages.find((p) => p.key === key);
  if (!page) throw new Error(`no page ${key}`);
  return page;
}

const NOW = '2027-01-04T08:00:00.000Z';
const scopeOf = (page: Record<string, string | null> = {}): Scope => ({
  user: { id: USER },
  now: NOW,
  page,
});

/** The nodes the runtime draws: a block's feature, a tab's feature and `visibleWhen` leave some out. */
function drawn(node: BlockNode, features: readonly string[], scope: Scope): BlockNode[] {
  const def = registry.get(node.type);
  if (!def) throw new Error(`no block ${node.type}`);
  if (!features.includes(def.feature)) return [];
  if (node.visibleWhen && !evaluate(node.visibleWhen, null, scope)) return [];
  const { tabs } = node.settings as { tabs?: { id: string; feature?: string }[] };
  const slots = Object.entries(node.slots ?? {}).filter(([id]) => {
    const tab = tabs?.find((t) => t.id === id);
    return !tab?.feature || features.includes(tab.feature);
  });
  const below = [...(node.children ?? []), ...slots.flatMap(([, nodes]) => nodes)];
  return [node, ...below.flatMap((n) => drawn(n, features, scope))];
}
const tabsOf = (page: ResolvedPage, features: readonly string[]) =>
  (page.root.settings as { tabs: { id: string; feature?: string }[] }).tabs
    .filter((t) => !t.feature || features.includes(t.feature))
    .map((t) => t.id);

const DETAILS = [
  { key: 'company', lists: ['contacts', 'deals', 'notes'] },
  { key: 'contact', lists: ['deals', 'tasks', 'notes'] },
  { key: 'deal', lists: ['quotes', 'tasks', 'notes'] },
] as const;

describe('what the pages hold', () => {
  it.each(CASES)('$role $name: company, contact and deal', ({ role, features }) => {
    const config = configOf(role, features);
    const on = features === WITH;
    for (const { key, lists } of DETAILS) {
      const page = pageOf(config, `${key}_detail`);
      expect(tabsOf(page, features), key).toEqual([
        'details',
        ...(on ? ['activity'] : []),
        ...lists,
      ]);
      const types = drawn(page.root, features, scopeOf({ item: USER })).map((n) => n.type);
      expect(types, key).toEqual([
        'tabs',
        'detail',
        'module_panels',
        ...(on ? ['timeline', 'timeline'] : []),
        ...lists.map(() => 'list'),
      ]);
    }
  });

  it.each(CASES)('$role $name: the source and the buttons of each timeline', (c) => {
    const config = configOf(c.role, c.features);
    for (const { key } of DETAILS) {
      const nodes = nodesOf(pageOf(config, `${key}_detail`).root).filter(
        (n) => n.type === 'timeline',
      );
      expect(nodes, key).toHaveLength(2);
      for (const node of nodes) {
        const settings: TimelineSettings = timelineSettings.parse(node.settings);
        // No source is left out for a role: the type is read and its fields are visible.
        const sources = visibleRelated(settings, config.recordTypes);
        expect(sources.map((s) => [s.type.key, s.date.field.key, s.title?.key])).toEqual([
          ['interaction', 'happened_at', 'kind'],
        ]);
        const pointsAt = sources[0]?.type.fields.find((f) => f.id === sources[0]?.source.fieldId);
        expect(pointsAt?.key, key).toBe(key);
        expect(pointsAt?.targetTypeId, key).toBe(settings.typeId);
        // The value of a button is an option of the kind.
        const options = sources[0]?.title?.options?.map((o) => o.id);
        expect(settings.add?.map((a) => a.value)).toEqual(options);
      }
    }
    // The buttons are for those who may create an interaction.
    const type = config.recordTypes.find((t) => t.id === INTERACTION);
    expect(type?.access.create.allow).toBe(c.role !== 'viewer');
  });

  it.each(CASES)('$role $name: the drawers of an interaction', ({ role, features }) => {
    const config = configOf(role, features);
    const typesOf = (key: string, page = {}) =>
      drawn(pageOf(config, key).root, features, scopeOf(page)).map((n) => n.type);
    expect(typesOf('interaction_new', { deal: USER })).toEqual(['text', 'form']);
    expect(typesOf('interaction_detail', { item: USER })).toEqual(['detail']);
    expect(typesOf('interaction_form', { item: USER })).toEqual(['form']);
    expect(pageOf(config, 'interaction_detail').root.settings).toMatchObject({ showDelete: true });
    // Each shows every field of the type, and no other.
    const all = config.recordTypes.find((t) => t.id === INTERACTION)?.fields.map((f) => f.id);
    for (const key of ['interaction_new', 'interaction_detail', 'interaction_form']) {
      for (const node of nodesOf(pageOf(config, key).root).filter((n) => n.type !== 'text')) {
        const { sections } = node.settings as { sections: { fields: string[] }[] };
        expect(new Set(sections.flatMap((s) => s.fields)), node.id).toEqual(new Set(all));
      }
    }
  });
});

describe('the actions', () => {
  it.each(CASES)('$role $name: each finds its page and its parameters', ({ role, features }) => {
    const config = configOf(role, features);
    let seen = 0;
    const absent: string[] = [];
    for (const page of config.pages) {
      for (const node of nodesOf(page.root)) {
        for (const [event, action] of Object.entries(node.on ?? {})) {
          if (action.do !== 'openPage' && action.do !== 'openDrawer' && action.do !== 'openModal') {
            continue;
          }
          seen += 1;
          const at = `${page.key} ${node.type}.${event}`;
          const target = config.pages.find((p) => p.id === action.pageId);
          if (!target) {
            absent.push(`${at} ${doc.objects.find((o) => o.id === action.pageId)?.key}`);
            continue;
          }
          const given = Object.keys(action.params ?? {});
          const names = target?.params.map((p) => p.name) ?? [];
          for (const name of given) expect(names, at).toContain(name);
          for (const p of target?.params ?? []) if (p.required) expect(given, at).toContain(p.name);
          // A parameter that is taken from the page is one of that page.
          for (const operand of Object.values(action.params ?? {})) {
            if (!('var' in operand) || !operand.var.startsWith('page.')) continue;
            expect(
              page.params.map((p) => `page.${p.name}`),
              at,
            ).toContain(operand.var);
          }
        }
      }
    }
    expect(seen).toBeGreaterThan(40);
    // An action to a page the person does not get is taken out of the resolved page (`closePages`).
    expect(absent).toEqual([]);
  });

  it.each(CASES)('$role $name: the way back to the calendar goes with its page', (c) => {
    const calendar = pageId('calendar');
    const ways = (nodes: readonly BlockNode[]) =>
      nodes.flatMap((n) =>
        Object.entries(n.on ?? {})
          .filter(([, action]) => 'pageId' in action && action.pageId === calendar)
          .map(([event]) => `${n.id} ${event}`),
      );
    const stored = nodesOf((objectOf('page', 'interaction_new').body as PageBody).root);
    const [way, ...more] = ways(stored);
    if (!way) throw new Error('no form of interaction_new leads to the calendar');
    expect(more).toEqual([]);
    expect(way).toMatch(/ cancelled$/);

    const config = configOf(c.role, c.features);
    const on = c.features === WITH;
    expect(config.pages.some((p) => p.id === calendar)).toBe(on);
    expect(ways(config.pages.flatMap((p) => nodesOf(p.root)))).toEqual(on ? [way] : []);
    // The form itself stays, with its other action as stored.
    const form = way.split(' ')[0];
    const { cancelled, ...rest } = stored.find((n) => n.id === form)?.on ?? {};
    expect(Object.keys(rest)).toEqual(['saved']);
    const left = nodesOf(pageOf(config, 'interaction_new').root).find((n) => n.id === form);
    expect(left?.type).toBe('form');
    expect(left?.on).toEqual(on ? { ...rest, cancelled } : rest);
  });

  it('no `cancelled` and no `create` of a list reads a member of a payload', () => {
    const readsPayload = (action: Action) => /\{"field":/.test(JSON.stringify(action));
    let seen = 0;
    for (const o of doc.objects.filter((x) => x.kind === 'page')) {
      for (const node of nodesOf((o.body as PageBody).root)) {
        const bare = [node.on?.cancelled, node.type === 'list' ? node.on?.create : undefined];
        for (const action of bare) {
          if (!action) continue;
          seen += 1;
          expect(readsPayload(action), `${o.key} ${node.id}`).toBe(false);
        }
      }
    }
    expect(seen).toBeGreaterThan(20);
    // The check sees such an action when there is one.
    expect(
      readsPayload({ do: 'openDrawer', pageId: USER, params: { item: { field: 'id' } } }),
    ).toBe(true);
  });

  it('Cancel of each edit form opens the record the form was opened with', () => {
    for (const key of ['company', 'contact', 'deal', 'task', 'note', 'interaction']) {
      const { root } = objectOf('page', `${key}_form`).body as PageBody;
      expect(root.on?.cancelled, key).toEqual({
        do: 'openDrawer',
        pageId: pageId(`${key}_detail`),
        params: { item: { var: 'page.item' } },
      });
    }
  });

  it('no form begins with a field that opens a list of records when it gets the focus', () => {
    // A drawer gives its first field the focus: the open list would cover the fields under it.
    const first: Record<string, string> = {};
    for (const o of doc.objects.filter((x) => x.kind === 'page')) {
      for (const node of nodesOf((o.body as PageBody).root)) {
        if (node.type !== 'form') continue;
        const { sections } = node.settings as FormSettings;
        const at = doc.objects.find((x) => x.id === sections[0]?.fields[0]) as ConfigObject;
        first[`${o.key} ${node.id}`] = (at.body as { type: string }).type;
      }
    }
    expect(Object.keys(first).length).toBeGreaterThan(15);
    const opens = ['reference', 'user', 'orgUnit'];
    expect(Object.entries(first).filter(([, t]) => opens.includes(t))).toEqual([]);
  });
});

describe('the form of a new interaction', () => {
  const ID = {
    company: '018f3c00-0000-7000-8000-00000000e101',
    contact: '018f3c00-0000-7000-8000-00000000e102',
    deal: '018f3c00-0000-7000-8000-00000000e103',
  };
  type Origin = keyof typeof ID;
  const f = (key: string) => field('interaction', key);
  /** Every set of parameters: the deal wins over the contact, the contact over the company. */
  const OPENED: { from: Origin | null; page: Partial<Record<Origin, string>> }[] = [
    { from: null, page: {} },
    { from: 'company', page: { company: ID.company } },
    { from: 'contact', page: { contact: ID.contact } },
    { from: 'contact', page: { contact: ID.contact, company: ID.company } },
    { from: 'deal', page: { deal: ID.deal } },
    { from: 'deal', page: { deal: ID.deal, company: ID.company } },
    { from: 'deal', page: { deal: ID.deal, contact: ID.contact } },
    { from: 'deal', page: { ...ID } },
  ];
  const formsFor = (role: Role, page: Record<string, string | null>): BlockNode[] =>
    drawn(pageOf(configOf(role, WITH), 'interaction_new').root, WITH, scopeOf(page)).filter(
      (n) => n.type === 'form',
    );
  /** What the form holds before the person types, over the records its `copyFrom` names. */
  function startOf(node: BlockNode, page: Record<string, string>, rows: (RecordRow | null)[]) {
    const settings: FormSettings = formSettings.parse(node.settings);
    const type = configOf('sales', WITH).recordTypes.find((t) => t.id === INTERACTION);
    if (!type) throw new Error('no type interaction');
    return {
      settings,
      values: {
        ...resolveDefaults(settings.defaults, type, scopeOf(page)),
        ...copiedValues(settings.copyFrom, rows, type),
      },
    };
  }
  const rowOf = (type: Origin, values: Record<string, string>): RecordRow =>
    ({ id: ID[type], typeId: typeId(type), version: 1, values }) as unknown as RecordRow;

  it.each(OPENED)('opened from $from with $page: one form, which goes back there', (o) => {
    for (const role of ROLES) {
      const forms = formsFor(role, o.page);
      expect(forms, role).toHaveLength(1);
      const on = forms[0]?.on;
      if (o.from === null) {
        expect(on).toEqual({
          saved: {
            do: 'openDrawer',
            pageId: pageId('interaction_detail'),
            params: { item: { field: 'id' } },
          },
          cancelled: { do: 'openPage', pageId: pageId('calendar') },
        });
        continue;
      }
      const back = {
        do: 'openDrawer',
        pageId: pageId(`${o.from}_detail`),
        params: { item: { var: `page.${o.from}` } },
      };
      expect(on).toEqual({ saved: back, cancelled: back });
    }
  });

  it('a parameter that is empty counts as not given', () => {
    const forms = formsFor('sales', { deal: null, contact: null, company: ID.company });
    expect(forms.map((n) => n.id)).toEqual(
      formsFor('sales', { company: ID.company }).map((n) => n.id),
    );
  });

  it.each(['call', 'meeting', 'email'])(
    'kind %s: each form starts with it and its record',
    (kind) => {
      const start = (page: Record<string, string>, rows: (RecordRow | null)[] = []) => {
        const [form] = formsFor('sales', page);
        if (!form) throw new Error('no form');
        return startOf(form, { ...page, kind }, rows);
      };
      const now = { [f('kind')]: kind, [f('happened_at')]: NOW };

      const deal = rowOf('deal', {
        [field('deal', 'company')]: ID.company,
        [field('deal', 'contact')]: ID.contact,
      });
      const fromDeal = start({ deal: ID.deal }, [deal]);
      expect(fromDeal.settings.copyFrom?.map((c) => [c.typeId, c.recordId])).toEqual([
        [typeId('deal'), { var: 'page.deal' }],
      ]);
      expect(fromDeal.values).toEqual({
        ...now,
        [f('deal')]: ID.deal,
        [f('company')]: ID.company,
        [f('contact')]: ID.contact,
      });
      // A deal without a contact, or whose company the person may not see, leaves the field empty.
      expect(start({ deal: ID.deal }, [rowOf('deal', {})]).values).toEqual({
        ...now,
        [f('deal')]: ID.deal,
      });

      const contact = rowOf('contact', { [field('contact', 'company')]: ID.company });
      const fromContact = start({ contact: ID.contact }, [contact]);
      expect(fromContact.settings.copyFrom?.map((c) => [c.typeId, c.recordId])).toEqual([
        [typeId('contact'), { var: 'page.contact' }],
      ]);
      expect(fromContact.values).toEqual({
        ...now,
        [f('contact')]: ID.contact,
        [f('company')]: ID.company,
      });

      const fromCompany = start({ company: ID.company });
      expect(fromCompany.settings.copyFrom).toBeUndefined();
      expect(fromCompany.values).toEqual({ ...now, [f('company')]: ID.company });

      // From nowhere: the time is the one the page was given, never the present one.
      expect(start({ date: '2027-02-01T09:00:00.000Z' }).values).toEqual({
        [f('kind')]: kind,
        [f('happened_at')]: '2027-02-01T09:00:00.000Z',
      });
      expect(start({}).values).toEqual({ [f('kind')]: kind });
    },
  );

  it('a kind the type does not have gives none', () => {
    const [form] = formsFor('sales', { company: ID.company });
    if (!form) throw new Error('no form');
    const { values } = startOf(form, { company: ID.company, kind: 'fax' }, []);
    expect(values).not.toHaveProperty(f('kind'));
  });
});

describe('the pages of a quote', () => {
  const KEYS_OF_QUOTES = [
    'quote_list',
    'quote_detail',
    'quote_new',
    'quote_form',
    'quote_line_new',
    'quote_line_detail',
    'quote_line_form',
  ];
  const MONEY = [
    field('quote', 'total'),
    field('quote_line', 'unit_price'),
    field('quote_line', 'amount'),
  ];
  const nodeOf = (config: ResolvedConfig, key: string, type: string): BlockNode => {
    const found = nodesOf(pageOf(config, key).root).filter((n) => n.type === type);
    if (found.length !== 1 || !found[0]) throw new Error(`${key} has ${found.length} ${type}`);
    return found[0];
  };
  interface ListPart {
    columns: { field: string; total?: string }[];
  }
  /** The columns by key, as the role gets them. */
  const columnsOf = (node: BlockNode | undefined) => {
    if (!node) throw new Error('no list');
    const { columns } = node.settings as ListPart;
    return columns.map((c) => doc.objects.find((o) => o.id === c.field)?.key ?? c.field);
  };
  const fieldsOf = (node: BlockNode) =>
    (node.settings as { sections: { fields: string[] }[] }).sections.flatMap((s) => s.fields);
  const seen = (role: Role, keys: string[]) =>
    role === 'viewer' ? keys.filter((k) => !['total', 'unit_price', 'amount'].includes(k)) : keys;

  it.each(CASES)('$role $name: the blocks of each page', ({ role, features }) => {
    const config = configOf(role, features);
    const on = features === WITH;
    const typesOf = (key: string) =>
      drawn(pageOf(config, key).root, features, scopeOf({ item: USER, quote: USER })).map(
        (n) => n.type,
      );
    expect(typesOf('quote_list')).toEqual(['list']);
    expect(tabsOf(pageOf(config, 'quote_detail'), features)).toEqual([
      'details',
      ...(on ? ['activity'] : []),
    ]);
    // Without its key a block is not drawn: no printing, no timeline.
    expect(typesOf('quote_detail')).toEqual([
      'tabs',
      'detail',
      ...(on ? ['print.button'] : []),
      'list',
      ...(on ? ['timeline', 'timeline'] : []),
    ]);
    for (const key of ['quote_new', 'quote_form', 'quote_line_form']) {
      expect(typesOf(key), key).toEqual(['form']);
    }
    // The form of a new line stands beside the notice for a page without its quote.
    expect(typesOf('quote_line_new')).toEqual(['text', 'form']);
    expect(typesOf('quote_line_detail')).toEqual(['detail']);
  });

  it.each(CASES)('$role $name: the menu has quotes, then the calendar, in Sales', (c) => {
    const { navigation } = configOf(c.role, c.features);
    const sales = navigation.find((n) => n.key === 'nav_sales');
    expect(sales?.children.map((n) => n.key)).toEqual([
      'nav_deals',
      'nav_companies',
      'nav_contacts',
      'nav_quotes',
      ...(c.features === WITH ? ['nav_calendar'] : []),
    ]);
    expect(sales?.children.find((n) => n.key === 'nav_quotes')).toMatchObject({
      pageId: pageId('quote_list'),
    });
  });

  it.each(ROLES)('%s: the lists, their columns, order and buttons', (role) => {
    const config = configOf(role, WITH);
    const list = nodeOf(config, 'quote_list', 'list');
    expect(columnsOf(list)).toEqual(
      seen(role, ['number', 'company', 'deal', 'status', 'valid_until', 'total']),
    );
    expect(list.settings).toMatchObject({
      typeId: typeId('quote'),
      sort: [{ field: 'createdAt', dir: 'desc' }],
      pageSize: 25,
      userFilter: true,
      createLabel: { en: 'New quote' },
    });
    expect(list.settings).not.toHaveProperty('filter');

    const lines = nodeOf(config, 'quote_detail', 'list');
    expect(columnsOf(lines)).toEqual(
      seen(role, ['product', 'quantity', 'unit_price', 'discount_pct', 'amount']),
    );
    // The amounts are summed; who does not see them has no sum either.
    expect((lines.settings as ListPart).columns.filter((x) => x.total)).toEqual(
      role === 'viewer' ? [] : [{ field: field('quote_line', 'amount'), total: 'sum' }],
    );
    expect(lines.settings).toMatchObject({
      typeId: typeId('quote_line'),
      filter: {
        v: 1,
        root: {
          op: 'eq',
          left: { field: field('quote_line', 'quote') },
          right: { var: 'page.item' },
        },
      },
      sort: [
        { field: field('quote_line', 'position'), dir: 'asc' },
        { field: 'createdAt', dir: 'asc' },
      ],
      userFilter: false,
      createLabel: { en: 'Add line' },
    });

    const [ofDeal] = pageOf(config, 'deal_detail').root.slots?.quotes ?? [];
    expect(columnsOf(ofDeal)).toEqual(seen(role, ['number', 'status', 'valid_until', 'total']));
    expect(ofDeal?.settings).toMatchObject({
      typeId: typeId('quote'),
      filter: {
        v: 1,
        root: { op: 'eq', left: { field: field('quote', 'deal') }, right: { var: 'page.item' } },
      },
      sort: [{ field: 'createdAt', dir: 'desc' }],
      createLabel: { en: 'New quote' },
    });
    // The buttons that make, change and delete are for those who may.
    for (const key of ['quote', 'quote_line']) {
      const { access } = config.recordTypes.find((t) => t.id === typeId(key)) ?? {};
      for (const op of ['create', 'update', 'delete'] as const) {
        expect(access?.[op].allow, `${key} ${op}`).toBe(role !== 'viewer');
      }
    }
  });

  it.each(ROLES)('%s: the pages stay whole and hold no field the role does not see', (role) => {
    const config = configOf(role, WITH);
    for (const key of [...KEYS_OF_QUOTES, 'deal_detail']) {
      const { root } = objectOf('page', key).body as PageBody;
      const got = pageOf(config, key).root;
      expect(
        nodesOf(got).map((n) => n.id),
        key,
      ).toEqual(nodesOf(root).map((n) => n.id));
      const text = JSON.stringify(got);
      for (const id of MONEY) if (role === 'viewer') expect(text, key).not.toContain(id);
      // What is left is what each block takes: no section or list without a field.
      for (const node of nodesOf(got)) {
        const parsed = registry.get(node.type)?.settings.safeParse(node.settings);
        expect(parsed?.success, `${key} ${node.type} ${node.id}`).toBe(true);
      }
    }
    if (role !== 'viewer') {
      const text = JSON.stringify(KEYS_OF_QUOTES.map((key) => pageOf(config, key).root));
      for (const id of MONEY) expect(text).toContain(id);
    }
  });

  it('a hidden field stands only in arrays, so the page does not go with it', () => {
    /** The paths of the money fields: the member that holds each, `[]` for an array's own item. */
    const outside: string[] = [];
    let found = 0;
    const walk = (value: unknown, at: string, inArray: boolean) => {
      if (typeof value === 'string' && MONEY.includes(value)) {
        found += 1;
        if (!inArray) outside.push(at);
      } else if (Array.isArray(value)) {
        for (const [i, item] of value.entries()) walk(item, `${at}[${i}]`, true);
      } else if (value !== null && typeof value === 'object') {
        for (const [key, item] of Object.entries(value)) walk(item, `${at}.${key}`, inArray);
      }
    };
    for (const key of KEYS_OF_QUOTES) {
      for (const node of nodesOf((objectOf('page', key).body as PageBody).root)) {
        walk({ settings: node.settings, on: node.on }, `${key} ${node.type}`, false);
      }
    }
    expect(found).toBeGreaterThan(6);
    expect(outside).toEqual([]);
  });

  it('the page of a quote prints the quote and can delete it', () => {
    const config = configOf('sales', WITH);
    const recordId = { var: 'page.item' };
    expect(nodeOf(config, 'quote_detail', 'print.button').settings).toEqual({
      typeId: typeId('quote'),
      recordId,
      templatePageId: pageId('quote_print'),
    });
    const { slots } = pageOf(config, 'quote_detail').root;
    const details = slots?.details ?? [];
    const [detail, compact, full] = [details[0], details.at(-1), slots?.activity];
    expect(detail?.settings).toMatchObject({ typeId: typeId('quote'), recordId, showDelete: true });
    // The page shows every field of the quote.
    expect(new Set(fieldsOf(detail as BlockNode))).toEqual(
      new Set(config.recordTypes.find((t) => t.id === typeId('quote'))?.fields.map((f) => f.id)),
    );
    expect(compact).toMatchObject({ type: 'timeline', v: 2 });
    expect(compact?.settings).toEqual({
      typeId: typeId('quote'),
      recordId,
      title: { en: 'Latest activity' },
      compose: false,
      pageSize: 5,
    });
    expect(full).toHaveLength(1);
    expect(full?.[0]).toMatchObject({ type: 'timeline', v: 2 });
    expect(full?.[0]?.settings).not.toHaveProperty('related');
    expect(nodeOf(config, 'quote_line_detail', 'detail').settings).toMatchObject({
      showDelete: true,
    });
  });

  it('every way of a quote and its lines, there and back', () => {
    const go = (doIt: string, key: string, params?: Record<string, unknown>) => ({
      do: doIt,
      pageId: pageId(key),
      ...(params ? { params } : {}),
    });
    const id = { field: 'id' };
    const page = (name: string) => ({ var: `page.${name}` });
    const quoteField = { field: field('quote_line', 'quote') };
    const config = configOf('sales', WITH);
    const on = (key: string, type: string) => nodeOf(config, key, type).on;
    const toQuote = go('openPage', 'quote_detail', { item: page('item') });
    const toQuoteOfLine = go('openPage', 'quote_detail', { item: page('quote') });

    expect(on('quote_list', 'list')).toEqual({
      rowClick: go('openPage', 'quote_detail', { item: id }),
      create: go('openDrawer', 'quote_new'),
    });
    expect(pageOf(config, 'deal_detail').root.slots?.quotes?.[0]?.on).toEqual({
      rowClick: go('openPage', 'quote_detail', { item: id }),
      create: go('openDrawer', 'quote_new', { deal: page('item') }),
    });
    expect(on('quote_detail', 'detail')).toEqual({
      edit: go('openDrawer', 'quote_form', { item: id }),
      deleted: go('openPage', 'quote_list'),
    });
    expect(on('quote_detail', 'list')).toEqual({
      rowClick: go('openDrawer', 'quote_line_detail', { item: id }),
      create: go('openDrawer', 'quote_line_new', { quote: page('item') }),
    });
    expect(on('quote_new', 'form')).toEqual({
      saved: go('openPage', 'quote_detail', { item: id }),
      cancelled: go('openPage', 'quote_list'),
    });
    expect(on('quote_form', 'form')).toEqual({ saved: toQuote, cancelled: toQuote });
    expect(on('quote_line_new', 'form')).toEqual({
      saved: toQuoteOfLine,
      cancelled: toQuoteOfLine,
    });
    expect(on('quote_line_detail', 'detail')).toEqual({
      edit: go('openDrawer', 'quote_line_form', { item: id, quote: quoteField }),
      deleted: go('openPage', 'quote_detail', { item: quoteField }),
    });
    expect(on('quote_line_form', 'form')).toEqual({
      saved: toQuoteOfLine,
      cancelled: toQuoteOfLine,
    });
  });

  // ---------- what a new quote and a new line start with ----------

  const ID = {
    deal: '018f3c00-0000-7000-8000-00000000e203',
    company: '018f3c00-0000-7000-8000-00000000e201',
    contact: '018f3c00-0000-7000-8000-00000000e202',
    other: '018f3c00-0000-7000-8000-00000000e204',
  };
  /** The starting values of a create form, over the records its `copyFrom` names. */
  function startOf(key: string, of: string, page: Record<string, string>, rows: RecordRow[] = []) {
    const config = configOf('sales', WITH);
    const settings = formSettings.parse(nodeOf(config, key, 'form').settings);
    const type = config.recordTypes.find((t) => t.id === typeId(of));
    if (!type) throw new Error(`no type ${of}`);
    const values = startingValues(
      {},
      copiedValues(settings.copyFrom, rows, type),
      resolveDefaults(settings.defaults, type, scopeOf(page)),
    );
    return { settings, values };
  }
  const dealRow = (values: Record<string, string>): RecordRow =>
    ({ id: ID.deal, typeId: typeId('deal'), version: 1, values }) as unknown as RecordRow;
  const q = (key: string) => field('quote', key);

  it('a new quote is a draft, from the deal with its company and contact, or from what is given', () => {
    const draft = { [q('status')]: 'draft' };
    expect(startOf('quote_new', 'quote', {}).values).toEqual(draft);
    const full = dealRow({
      [field('deal', 'company')]: ID.company,
      [field('deal', 'contact')]: ID.contact,
    });
    const fromDeal = startOf('quote_new', 'quote', { deal: ID.deal }, [full]);
    expect(fromDeal.settings.copyFrom?.map((c) => [c.typeId, c.recordId])).toEqual([
      [typeId('deal'), { var: 'page.deal' }],
    ]);
    const all = {
      ...draft,
      [q('deal')]: ID.deal,
      [q('company')]: ID.company,
      [q('contact')]: ID.contact,
    };
    expect(fromDeal.values).toEqual(all);
    // What the deal says goes before a parameter; what it leaves empty the parameter fills.
    expect(
      startOf('quote_new', 'quote', { deal: ID.deal, company: ID.other }, [full]).values,
    ).toEqual(all);
    expect(
      startOf('quote_new', 'quote', { deal: ID.deal, company: ID.other }, [dealRow({})]).values,
    ).toEqual({ ...draft, [q('deal')]: ID.deal, [q('company')]: ID.other });
    expect(
      startOf('quote_new', 'quote', { company: ID.company, contact: ID.contact }).values,
    ).toEqual({ ...draft, [q('company')]: ID.company, [q('contact')]: ID.contact });
  });

  it('number, total and dates of a new quote are the server’s: the form neither shows nor sends them', () => {
    const { settings } = startOf('quote_new', 'quote', {});
    const named = [
      ...settings.sections.flatMap((s) => s.fields),
      ...(settings.defaults ?? []).map((d) => d.field),
      ...(settings.copyFrom ?? []).flatMap((c) => c.fields.map((x) => x.to)),
    ];
    for (const key of ['number', 'total', 'issued_on', 'valid_until']) {
      expect(named, key).not.toContain(q(key));
    }
  });

  it('a new line belongs to the quote of the page, which the form sends and does not show', () => {
    const quote = field('quote_line', 'quote');
    const { settings, values } = startOf('quote_line_new', 'quote_line', { quote: ID.other });
    expect(values).toEqual({ [quote]: ID.other });
    expect(settings.sections.flatMap((s) => s.fields)).not.toContain(quote);
    const params = (key: string) => (objectOf('page', key).body as PageBody).params;
    expect(params('quote_line_new')).toEqual([{ name: 'quote', type: 'id', required: true }]);
    expect(params('quote_line_form')).toEqual([
      { name: 'item', type: 'id', required: true },
      { name: 'quote', type: 'id', required: true },
    ]);
    // Every other field of a line is in both forms and on its page.
    const others = doc.objects
      .filter((o) => (o.body as { typeId?: string }).typeId === typeId('quote_line'))
      .map((o) => o.id)
      .filter((x) => x !== quote);
    const config = configOf('sales', WITH);
    for (const [key, type] of [
      ['quote_line_new', 'form'],
      ['quote_line_form', 'form'],
      ['quote_line_detail', 'detail'],
    ] as const) {
      expect(new Set(fieldsOf(nodeOf(config, key, type))), key).toEqual(new Set(others));
    }
  });
});

describe('the calendar of tasks and meetings', () => {
  const TASK = typeId('task');
  const ID = '018f3c00-0000-7000-8000-00000000e301';
  const calendarOf = (config: ResolvedConfig): BlockNode => pageOf(config, 'calendar').root;
  const typeOf = (config: ResolvedConfig, id: string) => {
    const type = config.recordTypes.find((t) => t.id === id);
    if (!type) throw new Error(`no type ${id}`);
    return type;
  };
  /** The page an action opens and its parameters, as the page reads them from the address. */
  function opened(config: ResolvedConfig, action: Action | undefined, payload = {}) {
    if (action?.do !== 'openDrawer' && action?.do !== 'openPage') throw new Error('opens no page');
    const page = config.pages.find((p) => p.id === action.pageId);
    if (!page) throw new Error('its page is absent');
    const given = Object.entries(action.params ?? {}).map(([name, operand]) => {
      const type = page.params.find((p) => p.name === name)?.type;
      if (!type) throw new Error(`${page.key} has no parameter ${name}`);
      const value = resolveOperand(operand, payload, scopeOf());
      return [name, coerceParam(type, value === null ? null : String(value))] as const;
    });
    return { page, params: Object.fromEntries(given) as Record<string, string | null> };
  }

  it.each(CASES)('$role $name: the page and its place in the menu', ({ role, features }) => {
    const config = configOf(role, features);
    const on = features === WITH;
    const links = JSON.stringify(config.navigation);
    expect(config.pages.some((p) => p.key === 'calendar')).toBe(on);
    expect(links.includes(pageId('calendar'))).toBe(on);
    expect(links.includes('nav_calendar')).toBe(on);
    // Without the page nothing leads to an entry of it, so the drawer does not open either.
    const open = openablePages(config);
    expect(open.has(pageId('calendar'))).toBe(on);
    expect(open.has(pageId('tasks_meetings_entry'))).toBe(on);
    if (!on) return;
    const [item] = config.navigation
      .flatMap((n) => n.children)
      .filter((n) => n.key === 'nav_calendar');
    expect(item).toMatchObject({ label: { en: 'Calendar' }, pageId: pageId('calendar') });
    expect(drawn(calendarOf(config), features, scopeOf()).map((n) => n.type)).toEqual(['calendar']);
  });

  it.each(ROLES)('%s: a month of tasks by due date and of meetings from start to end', (role) => {
    const config = configOf(role, WITH);
    const settings: CalendarSettings = calendarSettings.parse(calendarOf(config).settings);
    expect(settings).toMatchObject({ view: 'month', weekStart: 'locale', allowMove: true });
    const sources = visibleSources(settings, config.recordTypes);
    expect(
      sources.map((s) => [s.type.key, s.kind, s.source.startFieldId, s.end?.key, s.title?.key]),
    ).toEqual([
      ['task', 'date', field('task', 'due'), undefined, 'title'],
      ['interaction', 'dateTime', field('interaction', 'happened_at'), 'ends_at', 'subject'],
    ]);
    // Coloured by none.
    expect(sources.map((s) => s.color)).toEqual([undefined, undefined]);
    // Every task counts; of the interactions only the meetings, also by the query the block sends.
    expect(settings.sources[0]).not.toHaveProperty('filter');
    const meetings = sources[1];
    if (!meetings) throw new Error('no meetings');
    const bounds = { start: '2027-01-01T00:00:00.000Z', end: '2027-02-01T00:00:00.000Z' };
    const { filter } = sourceQuery(meetings, bounds, scopeOf());
    const layers = [{ templateId: crm.id, version: 1, doc }];
    const stack = { layers, doc: { schemaVersion: doc.schemaVersion, objects: [] } };
    const { types } = toSchemaView(effectiveConfig(stack));
    const stored = types.find((t) => t.id === INTERACTION);
    if (!stored) throw new Error('no type interaction');
    const shows = (kind: string | null, at = '2027-01-15T09:00:00.000Z') => {
      const values = { [field('interaction', 'kind')]: kind, [meetings.source.startFieldId]: at };
      const row = { id: ID, typeId: INTERACTION, version: 1, values } as unknown as RecordRow;
      return filter ? evaluate(filter, { type: stored, row }, scopeOf()) : true;
    };
    expect([shows('meeting'), shows('call'), shows('email'), shows(null)]).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect(shows('meeting', '2027-02-15T09:00:00.000Z')).toBe(false);
  });

  it.each(ROLES)('%s: a press on an entry opens the detail of its type, and no other', (role) => {
    const config = configOf(role, WITH);
    const open = calendarOf(config).on?.open;
    expect(open).toEqual({
      do: 'openDrawer',
      pageId: pageId('tasks_meetings_entry'),
      params: { item: { field: 'id' }, type: { field: 'typeId' } },
    });
    for (const [type, key, like, form] of [
      [TASK, 'task', 'task_detail', 'task_form'],
      [INTERACTION, 'interaction', 'interaction_detail', 'interaction_form'],
    ] as const) {
      const { page, params } = opened(config, open, { id: ID, typeId: type });
      expect(page.key).toBe('tasks_meetings_entry');
      expect(params).toEqual({ item: ID, type });
      const nodes = drawn(page.root, WITH, scopeOf(params));
      expect(
        nodes.map((n) => n.type),
        key,
      ).toEqual(['text', 'detail']);
      // The entry reads as the record does elsewhere, and goes to the same form.
      const { root } = pageOf(config, like);
      expect(nodes[1]?.settings, key).toEqual(root.settings);
      expect(nodes[1]?.settings, key).toMatchObject({
        typeId: type,
        recordId: { var: 'page.item' },
      });
      expect(nodes[1]?.on, key).toEqual({
        edit: { do: 'openDrawer', pageId: pageId(form), params: { item: { field: 'id' } } },
      });
      const deletes = JSON.stringify(nodes[1]?.settings).includes('"showDelete":true');
      expect(deletes, key).toBe(key === 'interaction');
    }
    // An address with another type, or none, draws no record, and says so.
    for (const type of [typeId('deal'), '', null]) {
      const page = pageOf(config, 'tasks_meetings_entry');
      const types = drawn(page.root, WITH, scopeOf({ item: ID, type })).map((n) => n.type);
      expect(types, String(type)).toEqual(['text', 'text']);
    }
  });

  it('an empty day opens the form of a meeting on that day, whose Cancel leads back', () => {
    const config = configOf('sales', WITH);
    const { create } = calendarOf(config).on ?? {};
    expect(create).toEqual({
      do: 'openDrawer',
      pageId: pageId('interaction_new'),
      params: { date: { field: 'start' }, kind: { value: 'meeting' } },
    });
    // The payload of the block: the day, and the instant of its midnight in the browser's zone.
    const start = '2027-01-14T23:00:00.000Z';
    const { page, params } = opened(config, create, { date: '2027-01-15', start });
    expect(page.key).toBe('interaction_new');
    const [form, ...others] = drawn(page.root, WITH, scopeOf(params)).filter(
      (n) => n.type === 'form',
    );
    expect(others).toEqual([]);
    const settings = formSettings.parse(form?.settings);
    const type = typeOf(config, INTERACTION);
    expect(resolveDefaults(settings.defaults, type, scopeOf(params))).toEqual({
      [field('interaction', 'kind')]: 'meeting',
      [field('interaction', 'happened_at')]: start,
    });
    expect(opened(config, form?.on?.cancelled).page.key).toBe('calendar');
    expect(opened(config, form?.on?.saved, { id: ID })).toMatchObject({
      page: { key: 'interaction_detail' },
      params: { item: ID },
    });
  });

  it('without the calendar no page leads to a new interaction without a record', () => {
    /** The actions of the pages that open which lead to the form without naming a record. */
    const bareWays = (role: Role, features: readonly string[]) => {
      const config = configOf(role, features);
      const open = openablePages(config);
      const bare: string[] = [];
      let ways = 0;
      for (const page of config.pages.filter((p) => open.has(p.id))) {
        for (const node of nodesOf(page.root)) {
          for (const [event, action] of Object.entries(node.on ?? {})) {
            if (!('pageId' in action) || action.pageId !== pageId('interaction_new')) continue;
            ways += 1;
            const params = ('params' in action ? action.params : undefined) ?? {};
            // The record is the page's own, a parameter every action that opens the page gives.
            const named = ['deal', 'contact', 'company'].some((name) => {
              const operand = params[name];
              if (!operand || !('var' in operand)) return false;
              return page.params.some((p) => p.required && operand.var === `page.${p.name}`);
            });
            if (!named) bare.push(`${page.key} ${node.type}.${event}`);
          }
        }
      }
      return { ways, bare };
    };
    for (const role of ROLES) {
      for (const features of [WITHOUT, WITH.filter((key) => key !== CALENDAR)]) {
        const { ways, bare } = bareWays(role, features);
        expect(bare, role).toEqual([]);
        expect(ways, role).toBeGreaterThan(2);
      }
      expect(bareWays(role, WITH).bare, role).toEqual(['calendar calendar.create']);
    }
  });
});

describe('somebody without the right, or with an address typed by hand', () => {
  /** Every page this track made or put a timeline on. */
  const PAGES = [
    ...['company_detail', 'contact_detail', 'deal_detail'],
    ...['interaction_new', 'interaction_detail', 'interaction_form'],
    ...['quote_list', 'quote_detail', 'quote_new', 'quote_form'],
    ...['quote_line_new', 'quote_line_detail', 'quote_line_form'],
    ...['calendar', 'tasks_meetings_entry'],
  ];
  const MONEY = [
    field('quote', 'total'),
    field('quote_line', 'unit_price'),
    field('quote_line', 'amount'),
  ];
  const ID = '018f3c00-0000-7000-8000-00000000e401';
  const typeOf = (config: ResolvedConfig, key: string) => {
    const type = config.recordTypes.find((t) => t.id === typeId(key));
    if (!type) throw new Error(`no type ${key}`);
    return type;
  };
  /** The settings of the forms a page draws with these parameters. */
  const formsOf = (config: ResolvedConfig, key: string, page: Record<string, string | null>) =>
    drawn(pageOf(config, key).root, WITH, scopeOf(page))
      .filter((n) => n.type === 'form')
      .map((n) => formSettings.parse(n.settings));

  it('the viewer: no new page names the total of a quote or the price or amount of a line', () => {
    const texts = (role: Role) => {
      const config = configOf(role, WITH);
      return PAGES.map((key) => ({ key, text: JSON.stringify(pageOf(config, key)) }));
    };
    const named = (role: Role) =>
      MONEY.map((id) => texts(role).filter(({ text }) => text.includes(id)).length);
    expect(named('viewer')).toEqual([0, 0, 0]);
    // The pages do name them for who may see them.
    for (const n of named('sales')) expect(n).toBeGreaterThan(0);
  });

  it('copyFrom of a field that is hidden from the person gives the new record nothing', () => {
    const hidden = field('deal', 'company');
    const objects = doc.objects.map((o) => {
      if (o.kind !== 'role' || o.key !== 'sales') return o;
      const role = structuredClone(o) as { body: { rules: Record<string, object> } };
      const { rules } = role.body;
      rules[typeId('deal')] = { ...rules[typeId('deal')], fields: { [hidden]: 'hidden' } };
      return role as unknown as ConfigObject;
    });
    const layers = [{ templateId: crm.id, version: 1, doc: { ...doc, objects } }];
    const stack = { layers, doc: { schemaVersion: doc.schemaVersion, objects: [] } };
    const mine = [objectOf('role', 'sales').id];
    const config = resolveConfig({ ...stack, features: WITH }, mine, { id: USER });
    const deal = (values: Record<string, string>) =>
      ({ id: ID, typeId: typeId('deal'), version: 1, values }) as unknown as RecordRow;
    const contact = '018f3c00-0000-7000-8000-00000000e402';
    for (const [key, of] of [
      ['quote_new', 'quote'],
      ['interaction_new', 'interaction'],
    ] as const) {
      expect(JSON.stringify(pageOf(config, key)), key).not.toContain(hidden);
      const [settings, ...others] = formsOf(config, key, { deal: ID });
      expect(others, key).toEqual([]);
      const type = typeOf(config, of);
      // The row as the server gives it, without the hidden field, and one that held it all the same.
      for (const more of [{}, { [hidden]: USER }]) {
        const row = deal({ [field('deal', 'contact')]: contact, ...more });
        const copied = copiedValues(settings?.copyFrom, [row], type);
        const values = startingValues(
          {},
          copied,
          resolveDefaults(settings?.defaults, type, scopeOf({ deal: ID })),
        );
        expect(values[field(of, 'contact')], key).toBe(contact);
        expect(values, key).not.toHaveProperty(field(of, 'company'));
        expect(JSON.stringify(values), key).not.toContain(USER);
      }
    }
  });

  it('a new interaction takes neither a hostile kind nor a hostile date from the address', () => {
    const config = configOf('sales', WITH);
    const type = typeOf(config, 'interaction');
    const names = pageOf(config, 'interaction_new').params;
    const startsWith = (typed: Record<string, string>) => {
      const page = Object.fromEntries(
        names.map((p) => [p.name, coerceParam(p.type, typed[p.name] ?? null)]),
      ) as Record<string, string | null>;
      const [settings] = formsOf(config, 'interaction_new', page);
      return resolveDefaults(settings?.defaults, type, scopeOf(page));
    };
    const kind = field('interaction', 'kind');
    const date = field('interaction', 'happened_at');
    const at = '2027-01-14T23:00:00.000Z';
    expect(startsWith({ kind: 'call', date: at })).toEqual({ [kind]: 'call', [date]: at });
    for (const bad of [
      'fax',
      'Call',
      ' call',
      '__proto__',
      'constructor',
      '<img src=x onerror=alert(1)>',
      "call' or 1=1",
      'call\u202e',
    ]) {
      expect(startsWith({ kind: bad, date: at }), bad).toEqual({ [date]: at });
    }
    for (const bad of [
      'garbage',
      '2027-02-30T10:00:00Z',
      '2027-01-14',
      '2027-01-14T25:00:00Z',
      '+275760-09-14T00:00:00Z',
      '1; drop table records',
      '<script>alert(1)</script>',
      '0',
    ]) {
      expect(startsWith({ kind: 'call', date: bad }), bad).toEqual({ [kind]: 'call' });
    }
  });

  it('a page without its record, or with an id that is none, draws a notice and no form or record', () => {
    for (const role of ROLES) {
      const config = configOf(role, WITH);
      const typesOf = (key: string, typed: Record<string, string>) => {
        const page = pageOf(config, key);
        const params = page.params.map((p) => [p.name, coerceParam(p.type, typed[p.name] ?? null)]);
        const nodes = drawn(page.root, WITH, scopeOf(Object.fromEntries(params)));
        return nodes.map((n) => (n.settings as { text?: { en: string } }).text?.en ?? n.type);
      };
      const notice = ['', 'No record is chosen.'];
      for (const quote of ['', 'not-an-id', `${ID}'`]) {
        expect(typesOf('quote_line_new', { quote }), quote).toEqual(notice);
      }
      expect(typesOf('quote_line_new', {})).toEqual(notice);
      expect(typesOf('quote_line_new', { quote: ID })).toEqual(['', 'form']);
      for (const type of ['', typeId('deal'), 'task', '__proto__']) {
        expect(typesOf('tasks_meetings_entry', { item: ID, type }), type).toEqual(notice);
      }
      expect(typesOf('tasks_meetings_entry', { item: ID, type: typeId('task') })).toEqual([
        '',
        'detail',
      ]);
    }
  });

  it('a task and an interaction open on their own page from a search, not on the calendar’s', () => {
    for (const role of ROLES) {
      const config = configOf(role, WITH);
      const open = openablePages(config);
      const pages = config.pages.filter((p) => open.has(p.id));
      for (const [type, key] of [
        ['task', 'task_detail'],
        ['interaction', 'interaction_detail'],
        ['quote', 'quote_detail'],
        ['quote_line', 'quote_line_detail'],
      ] as const) {
        expect(recordPageOf(pages, typeId(type)), `${role} ${type}`).toEqual({
          pageId: pageId(key),
          param: 'item',
        });
      }
    }
  });

  describe('sales on what is another person’s, asked of the server as the screens ask', () => {
    interface Row {
      id: string;
      version: number;
      values: Record<string, unknown>;
    }
    const app = testApp();
    let ws: Workspace;
    const rows: Record<string, Row> = {};
    const call = <T>(m: Member, name: string, input: unknown) =>
      answer<T>(app.as(m.session, ws.host).call(name, input));
    const made = async (type: string, values: Record<string, unknown>) => {
      const input = { typeId: typeId(type), values };
      const { status, data } = await call<Row>(ws.members.admin, 'records.create', input);
      expect(status, JSON.stringify(data)).toBe(200);
      return data;
    };
    const f = field;
    const lineOf = (quote: string, product: string) => ({
      [f('quote_line', 'quote')]: quote,
      [f('quote_line', 'product')]: product,
      [f('quote_line', 'quantity')]: 1,
      [f('quote_line', 'unit_price')]: { amount: 100, currency: 'EUR' },
    });

    beforeAll(async () => {
      ws = await crmWorkspace();
      const at = '2027-01-14T09:00:00.000Z';
      rows.quote = await made('quote', { [f('quote', 'status')]: 'draft' });
      rows.quote_line = await made('quote_line', lineOf(rows.quote.id, 'Theirs'));
      rows.task = await made('task', {
        [f('task', 'title')]: 'Theirs',
        [f('task', 'due')]: '2027-01-14',
      });
      rows.interaction = await made('interaction', {
        [f('interaction', 'kind')]: 'meeting',
        [f('interaction', 'subject')]: 'Theirs',
        [f('interaction', 'happened_at')]: at,
      });
    }, 120_000);

    /** The record as the server has it now, for its owner. */
    const now = async (type: string) => {
      const input = { typeId: typeId(type), id: rows[type]?.id };
      return (await call<Row>(ws.members.admin, 'records.get', input)).data;
    };
    const change = (type: string, values: Record<string, unknown>) =>
      call<{ code?: string }>(ws.members.sales, 'records.update', {
        typeId: typeId(type),
        id: rows[type]?.id,
        expectedVersion: rows[type]?.version,
        values,
      });

    it.each([
      ['an edited quote', 'quote', { [f('quote', 'notes')]: 'mine now' }],
      ['an edited interaction', 'interaction', { [f('interaction', 'subject')]: 'mine now' }],
      ['a changed line of the quote', 'quote_line', { [f('quote_line', 'product')]: 'mine now' }],
      ['a task moved in the calendar', 'task', { [f('task', 'due')]: '2027-01-20' }],
      [
        'a meeting moved in the calendar',
        'interaction',
        { [f('interaction', 'happened_at')]: '2027-01-20T09:00:00.000Z' },
      ],
    ])('%s: FORBIDDEN, and the record stays as it was', async (_name, type, values) => {
      const before = await now(type);
      const { status, data } = await change(type, values);
      expect([status, data.code]).toEqual([403, 'FORBIDDEN']);
      expect(await now(type)).toEqual(before);
    });

    it.each(['quote', 'quote_line', 'task', 'interaction'])(
      'a deleted %s: FORBIDDEN, and the record is still there',
      async (type) => {
        const { id, version } = rows[type] as Row;
        const input = { typeId: typeId(type), id, expectedVersion: version };
        const { status, data } = await call<{ code?: string }>(
          ws.members.sales,
          'records.remove',
          input,
        );
        expect([status, data.code]).toEqual([403, 'FORBIDDEN']);
        expect((await now(type)).id).toBe(id);
      },
    );

    it('a line added to the quote: FORBIDDEN, and the quote has its one line', async () => {
      const { status, data } = await call<{ code?: string }>(ws.members.sales, 'records.create', {
        typeId: typeId('quote_line'),
        values: lineOf((rows.quote as Row).id, 'Mine'),
      });
      expect([status, data.code]).toEqual([403, 'FORBIDDEN']);
      const list = await call<{ rows: Row[] }>(ws.members.admin, 'records.list', {
        typeId: typeId('quote_line'),
      });
      expect(list.data.rows.map((r) => r.values[f('quote_line', 'product')])).toEqual(['Theirs']);
    });
  });
});
