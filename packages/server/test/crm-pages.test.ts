// The pages of the CRM template around a logged call, meeting or e-mail (step TUI09S13, QU09.13,
// QU09.14, QU09.19), as `config.resolved` gives them to admin, sales and viewer, with the keys of
// acme's timeline and without them: what each page holds, that every action finds its page and its
// parameters, that `interaction_new` shows one form for each origin and what that form starts with,
// and that no `cancelled` action and no `create` action of a list reads a payload it never gets.
import { join } from 'node:path';
import {
  type Action,
  type BlockNode,
  type ConfigDoc,
  type ConfigObject,
  nodesOf,
  type PageBody,
  parseConfigDoc,
  type ResolvedConfig,
  type ResolvedPage,
  resolveConfig,
} from '@erp/config';
import { evaluate, type Scope } from '@erp/records/expr';
import type { RecordRow } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { readTemplate, templatesDir } from '../../../tools/seed/templates.mjs';
import { copiedValues } from '../../blocks/src/blocks/form/copy.ts';
import { resolveDefaults } from '../../blocks/src/blocks/form/model.ts';
import { type FormSettings, formSettings } from '../../blocks/src/blocks/form/settings.ts';
import { visibleRelated } from '../../blocks/src/blocks/timeline/related.ts';
import {
  type TimelineSettings,
  timelineSettings,
} from '../../blocks/src/blocks/timeline/settings.ts';
import { createRegistry } from '../../blocks/src/registry.ts';
import { registerStandardBlocks } from '../../blocks/src/standard.ts';

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const doc = parseConfigDoc(crm.doc);
const registry = createRegistry();
registerStandardBlocks(registry);

const ROLES = ['admin', 'sales', 'viewer'] as const;
type Role = (typeof ROLES)[number];
const USER = '018f3c00-0000-7000-8000-00000000e001';
/** Every workspace has `core`; acme has the keys of the timeline too. */
const WITHOUT = ['core', 'records.pdf'];
const WITH = [...WITHOUT, 'records.comments', 'records.history'];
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
  { key: 'deal', lists: ['tasks', 'notes'] },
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
    for (const page of config.pages) {
      for (const node of nodesOf(page.root)) {
        for (const [event, action] of Object.entries(node.on ?? {})) {
          if (action.do !== 'openPage' && action.do !== 'openDrawer' && action.do !== 'openModal') {
            continue;
          }
          seen += 1;
          const at = `${page.key} ${node.type}.${event}`;
          const target = config.pages.find((p) => p.id === action.pageId);
          expect(target, at).toBeDefined();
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
