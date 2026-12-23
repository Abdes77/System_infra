// Hand-written cases of the merge functions (T04S14, design part 4, 3.2 and 3.4), on the bodies
// of the apps template fixtures: the exact patch `diffBody` gives for each row of the unit table
// and the exact body `applyPatch` makes of it, what cannot be applied, the shape check, each
// status of an upgrade with its rewritten patch and the choices staff may make, and `materialize`
// on both template versions.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  type Action,
  applyPatch,
  type BlockNode,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigLayer,
  diffBody,
  isObjectPatch,
  materialize,
  type ObjectBodies,
  type ObjectKind,
  type ObjectPatch,
  type PageBody,
  rebasePatch,
} from '../src/index.ts';
import { deepFreeze } from './gen.ts';

/** Ids of the fixtures: `id('3612')` is the list node of the page ticket_list. */
const id = (n: string): string => `0190f100-0000-7000-8000-${n.padStart(12, '0')}`;
/** Ids the tenant makes. */
const ours = (n: number): string => `0190f914-0000-7000-8000-${String(n).padStart(12, '0')}`;

interface Template {
  templateId: string;
  version: number;
  doc: ConfigDoc;
}
const read = (v: 1 | 2): Template =>
  JSON.parse(
    readFileSync(new URL(`../fixtures/v2/apps-template-v${v}.json`, import.meta.url), 'utf8'),
  ) as Template;
const V1 = read(1);
const V2 = read(2);
const layer = ({ templateId, version, doc }: Template): ConfigLayer => ({
  templateId,
  version,
  doc,
});

/** A copy of the body of an object of a template version. */
function bodyOf<K extends ObjectKind>(t: Template, n: string, kind: K): ObjectBodies[K] {
  const found = t.doc.objects.find((o) => o.id === id(n));
  if (!found || found.removed === true || found.kind !== kind) throw new Error(`no ${kind} ${n}`);
  return structuredClone(found.body) as ObjectBodies[K];
}
/** A copy of a body with a change made to it. */
function changed<T>(body: T, change: (b: T) => void): T {
  const b = structuredClone(body);
  change(b);
  return b;
}
/** The node of a page with this id. */
function nodeIn(page: PageBody, nodeId: string): BlockNode {
  const stack = [page.root];
  while (stack.length > 0) {
    const n = stack.pop() as BlockNode;
    if (n.id === nodeId) return n;
    stack.push(...(n.children ?? []), ...Object.values(n.slots ?? {}).flat());
  }
  throw new Error(`no node ${nodeId}`);
}
/** The list of a node: `children`, or a slot. */
function listOf(page: PageBody, nodeId: string, slot?: string): BlockNode[] {
  const n = nodeIn(page, nodeId);
  const list = slot === undefined ? n.children : n.slots?.[slot];
  if (!list) throw new Error(`no list ${slot ?? 'children'} at ${nodeId}`);
  return list;
}
function take(list: BlockNode[], nodeId: string): BlockNode {
  const i = list.findIndex((n) => n.id === nodeId);
  return list.splice(i, 1)[0] as BlockNode;
}

/** `diffBody` gives exactly `patch`; the patch passes the shape check and gives back `edited`. */
function roundTrip<K extends ObjectKind>(
  kind: K,
  base: ObjectBodies[K],
  edited: ObjectBodies[K],
  patch: ObjectPatch,
): void {
  deepFreeze(base);
  deepFreeze(edited);
  expect(diffBody(kind, base, edited)).toEqual(patch);
  expect(isObjectPatch(kind, patch)).toBe(true);
  expect(applyPatch(kind, base, deepFreeze(structuredClone(patch)))).toEqual({
    body: edited,
    skipped: [],
  });
}

const TICKET = '3101';
const STATUS = '3202';
const LIST_PAGE = '3402';
const TABS = '3611';
const LIST = '3612';
const NEW_BUTTON = '3613';
const ADMIN_BUTTON = '3614';
const HOME = '3401';
const HOME_ROOT = '3601';
const AGENT = '3502';
const THEME = '3701';
const text = (en: string): BlockNode => ({
  id: ours(1),
  type: 'text',
  v: 1,
  settings: { text: { en } },
});
const condition = {
  v: 1,
  root: { op: 'eq', left: { field: id(STATUS) }, right: { value: 'open' } },
} as BlockNode['visibleWhen'];

describe('diffBody and applyPatch: each row of the unit table', () => {
  it('every kind: each language of a localized text is a unit', () => {
    const base = bodyOf(V1, TICKET, 'record_type');
    const edited = changed(base, (b) => {
      b.name = { en: 'Case', fr: 'Dossier' };
      b.pluralName = { en: 'Tickets', de: 'Tickets' };
    });
    roundTrip('record_type', base, edited, {
      set: { '/name/en': 'Case', '/name/fr': 'Dossier', '/pluralName/de': 'Tickets' },
    });
    roundTrip('record_type', edited, base, {
      set: { '/name/en': 'Ticket' },
      unset: ['/name/fr', '/pluralName/de'],
    });
  });

  it('record_type: /labelFieldId', () => {
    const base = bodyOf(V1, TICKET, 'record_type');
    roundTrip(
      'record_type',
      base,
      changed(base, (b) => delete b.labelFieldId),
      {
        unset: ['/labelFieldId'],
      },
    );
    roundTrip(
      'record_type',
      base,
      changed(base, (b) => (b.labelFieldId = id(STATUS))),
      {
        set: { '/labelFieldId': id(STATUS) },
      },
    );
  });

  it('field: /order, /required, /indexed, /targetTypeId', () => {
    const base = bodyOf(V1, '3201', 'field');
    const edited = changed(base, (b) => {
      b.order = 15;
      b.required = false;
      b.indexed = true;
      b.targetTypeId = id(TICKET);
    });
    roundTrip('field', base, edited, {
      set: { '/order': 15, '/required': false, '/indexed': true, '/targetTypeId': id(TICKET) },
    });
  });

  it('field: options by id: added after a sibling, removed, relabelled per language', () => {
    const base = bodyOf(V1, STATUS, 'field');
    const edited = changed(base, (b) => {
      b.options = [
        { id: 'open', label: { en: 'Opened', fr: 'Ouvert' } },
        { id: 'waiting', label: { en: 'Waiting' } },
      ];
    });
    roundTrip('field', base, edited, {
      options: {
        open: { label: { en: 'Opened', fr: 'Ouvert' } },
        waiting: { add: true, label: { en: 'Waiting' }, place: { after: 'open' } },
        closed: null,
      },
    });
    roundTrip(
      'field',
      edited,
      changed(edited, (b) => (b.options = [{ id: 'open', label: { en: 'Opened' } }])),
      {
        options: { open: { label: { fr: null } }, waiting: null },
      },
    );
  });

  it('field: an option id with dots is one key of the patch and one name of a unit', () => {
    const options = (...list: [string, string][]) =>
      changed(bodyOf(V1, STATUS, 'field'), (b) => {
        b.options = list.map(([key, en]) => ({ id: key, label: { en } }));
      });
    const base = options(['a', 'A'], ['a.b', 'AB'], ['a.c', 'AC']);
    const edited = options(['a', 'A'], ['a.b', 'Mine'], ['a.b.d', 'ABD']);
    const patch: ObjectPatch = {
      options: {
        'a.b': { label: { en: 'Mine' } },
        'a.b.d': { add: true, label: { en: 'ABD' }, place: { after: 'a.b' } },
        'a.c': null,
      },
    };
    roundTrip('field', base, edited, patch);
    // The template relabels the same option: that unit alone is changed on both sides.
    const to = options(['a', 'A2'], ['a.b', 'Theirs'], ['a.c', 'AC']);
    const { patch: kept, units } = rebasePatch('field', base, to, patch);
    expect(units.filter((u) => u.status === 'both').map((u) => u.unit)).toEqual([
      'option:a.b/label/en',
    ]);
    expect(applyPatch('field', to, kept).body).toEqual(
      options(['a', 'A2'], ['a.b', 'Mine'], ['a.b.d', 'ABD']),
    );
  });

  it('field: only a moved option carries a place', () => {
    const base = bodyOf(V1, STATUS, 'field');
    const edited = changed(base, (b) => b.options?.reverse());
    roundTrip('field', base, edited, { options: { open: { place: { after: 'closed' } } } });
  });

  it('field: a list there and empty, or none at all, is `/options` whole', () => {
    const base = bodyOf(V1, STATUS, 'field');
    roundTrip(
      'field',
      base,
      changed(base, (b) => (b.options = [])),
      {
        options: { open: null, closed: null },
      },
    );
    roundTrip(
      'field',
      base,
      changed(base, (b) => delete b.options),
      { unset: ['/options'] },
    );
    const subject = bodyOf(V1, '3201', 'field');
    roundTrip(
      'field',
      subject,
      changed(subject, (b) => (b.options = [])),
      {
        set: { '/options': [] },
      },
    );
  });

  it('nav_item: /order, /icon, /parentId, /pageId, /roles', () => {
    const base = bodyOf(V1, '3303', 'nav_item');
    const edited = changed(base, (b) => {
      b.label.fr = 'Administration';
      b.order = 5;
      delete b.icon;
      b.parentId = id('3301');
      b.pageId = id(HOME);
      b.roles = [id('3501'), id(AGENT)];
    });
    roundTrip('nav_item', base, edited, {
      set: {
        '/label/fr': 'Administration',
        '/order': 5,
        '/parentId': id('3301'),
        '/pageId': id(HOME),
        '/roles': [id('3501'), id(AGENT)],
      },
      unset: ['/icon'],
    });
  });

  it('page: /params, /vars, /roles and /feature each whole, the title per language', () => {
    const base = bodyOf(V1, '3403', 'page');
    const edited = changed(base, (b) => {
      b.title = { en: 'Case', fr: 'Dossier' };
      b.params = [{ name: 'id', type: 'id' }];
      b.vars = [{ name: 'tab', type: 'text', initial: 'all' }];
      b.roles = [id(AGENT)];
      b.feature = 'apps.tickets';
    });
    roundTrip('page', base, edited, {
      set: {
        '/title/en': 'Case',
        '/title/fr': 'Dossier',
        '/params': [{ name: 'id', type: 'id' }],
        '/vars': [{ name: 'tab', type: 'text', initial: 'all' }],
        '/roles': [id(AGENT)],
        '/feature': 'apps.tickets',
      },
    });
  });

  it('page: type, each settings key, each event, visibleWhen and roles of a node', () => {
    const base = bodyOf(V1, LIST_PAGE, 'page');
    const submit: Action = { do: 'openPage', pageId: id(HOME) };
    const edited = changed(base, (b) => {
      const list = nodeIn(b, id(LIST));
      list.settings.columns = [id('3201')];
      list.settings.pageSize = 25;
      list.visibleWhen = condition;
      const button = nodeIn(b, id(NEW_BUTTON));
      button.type = 'link';
      button.on = { submit };
      delete nodeIn(b, id(ADMIN_BUTTON)).roles;
    });
    roundTrip('page', base, edited, {
      nodes: {
        [id(LIST)]: {
          settings: { v: 1, set: { columns: [id('3201')], pageSize: 25 } },
          visibleWhen: condition,
        },
        [id(NEW_BUTTON)]: { type: 'link', on: { set: { submit }, unset: ['click'] } },
        [id(ADMIN_BUTTON)]: { roles: null },
      },
    });
  });

  it('page: the whole settings when v differs', () => {
    const base = bodyOf(V1, LIST_PAGE, 'page');
    const edited = changed(base, (b) => {
      const list = nodeIn(b, id(LIST));
      list.v = 2;
      list.settings = { typeId: id(TICKET), columns: [id('3201')], density: 'compact' };
    });
    roundTrip('page', base, edited, {
      nodes: {
        [id(LIST)]: {
          settings: {
            v: 2,
            all: { typeId: id(TICKET), columns: [id('3201')], density: 'compact' },
          },
        },
      },
    });
  });

  it('page: an added node in a slot, after its sibling', () => {
    const base = bodyOf(V1, LIST_PAGE, 'page');
    const edited = changed(base, (b) => listOf(b, id(TABS), 'all').splice(1, 0, text('Hi')));
    roundTrip('page', base, edited, {
      nodes: {
        [ours(1)]: {
          add: { type: 'text', v: 1, settings: { text: { en: 'Hi' } } },
          place: { parent: id(TABS), slot: 'all', after: id(LIST) },
        },
      },
    });
  });

  it('page: a node moved in its list (out of the common order), to another slot, removed', () => {
    const base = bodyOf(V1, LIST_PAGE, 'page');
    roundTrip(
      'page',
      base,
      changed(base, (b) => listOf(b, id(TABS), 'all').reverse()),
      {
        nodes: { [id(LIST)]: { place: { parent: id(TABS), slot: 'all', after: id(NEW_BUTTON) } } },
      },
    );
    const moved = changed(base, (b) => {
      const button = take(listOf(b, id(TABS), 'admin'), id(ADMIN_BUTTON));
      listOf(b, id(TABS), 'all').unshift(button);
    });
    // The slot it left stays, empty, as the page editor leaves it.
    expect(listOf(moved, id(TABS), 'admin')).toEqual([]);
    roundTrip('page', base, moved, {
      nodes: { [id(ADMIN_BUTTON)]: { place: { parent: id(TABS), slot: 'all', after: null } } },
    });
    roundTrip(
      'page',
      base,
      changed(base, (b) => take(listOf(b, id(TABS), 'all'), id(NEW_BUTTON))),
      {
        nodes: { [id(NEW_BUTTON)]: null },
      },
    );
  });

  it('page: children; a node put into a new node, and a removed node recorded at that node only', () => {
    const base = bodyOf(V1, HOME, 'page');
    roundTrip(
      'page',
      base,
      changed(base, (b) => {
        const list = listOf(b, id(HOME_ROOT));
        list.unshift(take(list, id('3604')));
      }),
      { nodes: { [id('3604')]: { place: { parent: id(HOME_ROOT), after: null } } } },
    );
    const wrapped = changed(base, (b) => {
      const list = listOf(b, id(HOME_ROOT));
      const first = take(list, id('3602'));
      list.unshift({ id: ours(2), type: 'container', v: 1, settings: {}, children: [first] });
    });
    roundTrip('page', base, wrapped, {
      nodes: {
        [ours(2)]: {
          add: { type: 'container', v: 1, settings: {} },
          place: { parent: id(HOME_ROOT), after: null },
        },
        [id('3602')]: { place: { parent: ours(2), after: null } },
      },
    });
    // Unwrapped again: the removed node is recorded, the node that leaves it carries its place.
    roundTrip('page', wrapped, base, {
      nodes: {
        [ours(2)]: null,
        [id('3602')]: { place: { parent: id(HOME_ROOT), after: null } },
      },
    });
    // Removed with what it holds: only the node itself.
    roundTrip(
      'page',
      wrapped,
      changed(base, (b) => take(listOf(b, id(HOME_ROOT)), id('3602'))),
      {
        nodes: { [ours(2)]: null },
      },
    );
  });

  it('page: a root with another id replaces the tree whole; so does a shape no unit can say', () => {
    const base = bodyOf(V1, '3403', 'page');
    const root: BlockNode = {
      id: ours(3),
      type: 'container',
      v: 1,
      settings: {},
      children: [base.root],
    };
    roundTrip(
      'page',
      base,
      changed(base, (b) => (b.root = root)),
      { set: { '/root': root } },
    );
    const list = bodyOf(V1, LIST_PAGE, 'page');
    const emptied = changed(list, (b) => (nodeIn(b, id(LIST)).on = {}));
    roundTrip('page', list, emptied, { set: { '/root': emptied.root } });
  });

  it('role: /grants/<key>, /homePageId, /order, the name per language', () => {
    const base = bodyOf(V1, AGENT, 'role');
    const edited = changed(base, (b) => {
      b.name.fr = 'Agent';
      b.grants.customize = true;
      b.homePageId = id(HOME);
      b.order = 30;
    });
    roundTrip('role', base, edited, {
      set: {
        '/name/fr': 'Agent',
        '/grants/customize': true,
        '/homePageId': id(HOME),
        '/order': 30,
      },
    });
  });

  it('role: a rule added or removed whole; single actions; field marks', () => {
    const base = bodyOf(V1, AGENT, 'role');
    const other = id('3102');
    const swapped = changed(base, (b) => {
      delete b.rules[id(TICKET)];
      b.rules[other] = { read: { allow: true } };
    });
    roundTrip('role', base, swapped, {
      set: { [`/rules/${other}`]: { read: { allow: true } } },
      unset: [`/rules/${id(TICKET)}`],
    });
    const edited = changed(base, (b) => {
      const rule = b.rules[id(TICKET)] as NonNullable<(typeof b.rules)[string]>;
      delete rule.update;
      rule.delete = { allow: false };
      rule.fields = { [id(STATUS)]: 'readonly' };
    });
    roundTrip('role', base, edited, {
      set: {
        [`/rules/${id(TICKET)}/delete`]: { allow: false },
        [`/rules/${id(TICKET)}/fields/${id(STATUS)}`]: 'readonly',
      },
      unset: [`/rules/${id(TICKET)}/update`],
    });
    // The last field mark removed takes `fields` with it.
    roundTrip(
      'role',
      edited,
      changed(edited, (b) => delete b.rules[id(TICKET)]?.fields),
      {
        unset: [`/rules/${id(TICKET)}/fields/${id(STATUS)}`],
      },
    );
  });

  it('theme: /appName, /shortName, /colors/primary, /colors/accent, /logoFileId, /icons', () => {
    const base = bodyOf(V1, THEME, 'theme');
    const icons = { s192: ours(10), s512: ours(11) };
    const edited = changed(base, (b) => {
      b.appName = 'Service desk';
      delete b.shortName;
      b.colors = { primary: '#111111' };
      delete b.logoFileId;
      b.icons = icons;
    });
    roundTrip('theme', base, edited, {
      set: { '/appName': 'Service desk', '/colors/primary': '#111111', '/icons': icons },
      unset: ['/colors/accent', '/logoFileId', '/shortName'],
    });
    // The last colour removed takes `colors` with it; an empty `colors` is `/colors` whole.
    roundTrip(
      'theme',
      edited,
      changed(edited, (b) => delete b.colors),
      {
        unset: ['/colors/primary'],
      },
    );
    roundTrip(
      'theme',
      edited,
      changed(edited, (b) => (b.colors = {})),
      { set: { '/colors': {} } },
    );
  });

  it('no difference is no patch', () => {
    for (const o of V1.doc.objects) {
      if (o.removed === true) continue;
      expect(diffBody(o.kind, deepFreeze(o.body), structuredClone(o.body))).toBeNull();
    }
  });
});

describe('applyPatch: what cannot be applied is skipped, and nothing throws', () => {
  const page = bodyOf(V1, LIST_PAGE, 'page');
  const patch = diffBody(
    'page',
    page,
    changed(page, (b) => {
      nodeIn(b, id(LIST)).settings.columns = [];
      const all = listOf(b, id(TABS), 'all');
      all.push(text('Hi'));
      all.push(take(listOf(b, id(TABS), 'admin'), id(ADMIN_BUTTON)));
    }),
  ) as ObjectPatch;

  it('a patch on a base that lost its nodes', () => {
    const lost = changed(page, (b) => listOf(b, id(TABS), 'all').splice(0));
    // The settings of a node that is gone, and an added node whose sibling is gone (it goes to
    // the end of its parent); the node after it follows it.
    expect(applyPatch('page', deepFreeze(lost), deepFreeze(patch))).toEqual({
      body: changed(lost, (b) => {
        listOf(b, id(TABS), 'all').push(
          text('Hi'),
          take(listOf(b, id(TABS), 'admin'), id(ADMIN_BUTTON)),
        );
      }),
      skipped: [`node:${id(LIST)}/settings/columns`, `node:${ours(1)}`],
    });
  });

  it('settings written for another v; a parent that is not there; a rule or option that is not there; the root', () => {
    expect(
      applyPatch('page', page, {
        nodes: { [id(LIST)]: { settings: { v: 2, set: { columns: [] } } } },
      }),
    ).toEqual({ body: page, skipped: [`node:${id(LIST)}/settings/columns`] });
    const orphan: ObjectPatch = {
      nodes: {
        [ours(1)]: {
          add: { type: 'text', v: 1, settings: {} },
          place: { parent: ours(9), after: null },
        },
      },
    };
    expect(applyPatch('page', page, orphan)).toEqual({ body: page, skipped: [`node:${ours(1)}`] });
    expect(applyPatch('page', page, { nodes: { [id(TABS)]: null } })).toEqual({
      body: page,
      skipped: [`node:${id(TABS)}`],
    });
    const role = bodyOf(V1, AGENT, 'role');
    const path = `/rules/${id('3102')}/read`;
    expect(applyPatch('role', role, { set: { [path]: { allow: true } } })).toEqual({
      body: role,
      skipped: [path],
    });
    const field = bodyOf(V1, STATUS, 'field');
    expect(applyPatch('field', field, { options: { waiting: { label: { en: 'x' } } } })).toEqual({
      body: field,
      skipped: ['option:waiting/label/en'],
    });
  });

  it('no patch, or no body', () => {
    expect(applyPatch('page', page, null)).toEqual({ body: page, skipped: [] });
    const nothing = applyPatch('page', null as unknown as PageBody, patch);
    expect(nothing.body).toBeNull();
    expect(nothing.skipped.length).toBeGreaterThan(0);
  });
});

describe('isObjectPatch', () => {
  const node = {
    add: { type: 'text', v: 1, settings: {} },
    place: { parent: id(TABS), after: null },
  };
  it('takes exactly the members of a patch, unit paths of the kind and ids as lower-case UUIDs', () => {
    expect(isObjectPatch('page', { nodes: { [ours(1)]: node } })).toBe(true);
    expect(isObjectPatch('field', { options: { open: { label: { en: 'x', fr: null } } } })).toBe(
      true,
    );
    expect(isObjectPatch('theme', { set: { '/colors': {} }, unset: ['/icons'] })).toBe(true);
    expect(
      isObjectPatch('role', { set: { [`/rules/${id(TICKET)}/fields/${id(STATUS)}`]: 'hidden' } }),
    ).toBe(true);
    const refused: [ObjectKind, unknown][] = [
      ['page', null],
      ['page', { nodes: {}, extra: 1 }],
      ['page', { nodes: { [ours(1).toUpperCase()]: node } }],
      ['page', { nodes: { [ours(1)]: { ...node, children: [] } } }],
      ['page', { nodes: { [ours(1)]: { place: { parent: id(TABS) } } } }],
      ['page', { nodes: { [ours(1)]: { add: { type: 'text', v: 1 } } } }],
      ['page', { nodes: { [ours(1)]: { settings: { v: 1, all: {}, set: {} } } } }],
      ['page', { nodes: { [ours(1)]: { roles: ['admin'] } } }],
      ['page', { set: { '/name/en': 'x' } }],
      ['page', { set: { '/title': { en: 'x' } } }],
      ['page', { set: { '/title/en': Number.NaN } }],
      ['theme', { nodes: {} }],
      ['page', { options: {} }],
      ['role', { set: { '/grants/everything': true } }],
      ['role', { set: { [`/rules/${id(TICKET)}/approve`]: true } }],
      ['role', { unset: ['/rules/ticket'] }],
      ['field', { options: { open: { add: 1 } } }],
      ['field', { options: { open: { place: {} } } }],
      ['record_type', { unset: ['/name'] }],
    ];
    for (const [kind, value] of refused)
      expect(isObjectPatch(kind, value), JSON.stringify(value)).toBe(false);
  });
});

describe('rebasePatch: each status of an upgrade', () => {
  it('tenant and both; the choice template; a patch that becomes null', () => {
    const from = deepFreeze(bodyOf(V1, THEME, 'theme'));
    const to = deepFreeze(bodyOf(V2, THEME, 'theme'));
    const patch = deepFreeze(
      diffBody(
        'theme',
        from,
        changed(from, (b) => (b.colors = { primary: '#111111', accent: '#222222' })),
      ),
    ) as ObjectPatch;
    expect(rebasePatch('theme', from, to, patch)).toEqual({
      patch: { set: { '/colors/accent': '#222222', '/colors/primary': '#111111' } },
      units: [
        {
          unit: '/colors/accent',
          status: 'tenant',
          take: 'tenant',
          base: '#f59e0b',
          template: '#f59e0b',
          tenant: '#222222',
        },
        {
          unit: '/colors/primary',
          status: 'both',
          take: 'tenant',
          base: '#1d4ed8',
          template: '#0f766e',
          tenant: '#111111',
        },
      ],
    });
    expect(rebasePatch('theme', from, to, patch, { '/colors/primary': 'template' })).toEqual({
      patch: { set: { '/colors/accent': '#222222' } },
      units: [
        {
          unit: '/colors/accent',
          status: 'tenant',
          take: 'tenant',
          base: '#f59e0b',
          template: '#f59e0b',
          tenant: '#222222',
        },
        {
          unit: '/colors/primary',
          status: 'both',
          take: 'template',
          base: '#1d4ed8',
          template: '#0f766e',
          tenant: '#111111',
        },
      ],
    });
    const choices = { '/colors/primary': 'template', '/colors/accent': 'template' } as const;
    expect(rebasePatch('theme', from, to, patch, choices).patch).toBeNull();
    // The template made the tenant's change itself: nothing is left to patch.
    const same = diffBody(
      'theme',
      from,
      changed(from, (b) => (b.colors = { ...b.colors, primary: '#0f766e' })),
    );
    expect(rebasePatch('theme', from, to, same)).toEqual({
      patch: null,
      units: [
        {
          unit: '/colors/primary',
          status: 'both',
          take: 'tenant',
          base: '#1d4ed8',
          template: '#0f766e',
          tenant: '#0f766e',
        },
      ],
    });
  });

  it('a settings key both changed, beside one only the tenant changed, on version 2 of the template', () => {
    const from = deepFreeze(bodyOf(V1, LIST_PAGE, 'page'));
    const to = deepFreeze(bodyOf(V2, LIST_PAGE, 'page'));
    const patch = deepFreeze(
      diffBody(
        'page',
        from,
        changed(from, (b) => {
          nodeIn(b, id(LIST)).settings.columns = [id(STATUS)];
          nodeIn(b, id(LIST)).settings.pageSize = 25;
        }),
      ),
    ) as ObjectPatch;
    const columns = `node:${id(LIST)}/settings/columns`;
    const result = rebasePatch('page', from, to, patch);
    expect(result).toEqual({
      patch: {
        nodes: { [id(LIST)]: { settings: { v: 1, set: { columns: [id(STATUS)], pageSize: 25 } } } },
      },
      units: [
        {
          unit: columns,
          status: 'both',
          take: 'tenant',
          base: [id('3201'), id(STATUS)],
          template: [id('3201'), id(STATUS), id('3203')],
          tenant: [id(STATUS)],
        },
        {
          unit: `node:${id(LIST)}/settings/pageSize`,
          status: 'tenant',
          take: 'tenant',
          tenant: 25,
        },
      ],
    });
    const given = rebasePatch('page', from, to, patch, { [columns]: 'template' });
    expect(given.patch).toEqual({
      nodes: { [id(LIST)]: { settings: { v: 1, set: { pageSize: 25 } } } },
    });
    expect(nodeIn(applyPatch('page', to, given.patch).body, id(LIST)).settings).toEqual({
      ...nodeIn(to, id(LIST)).settings,
      pageSize: 25,
    });
  });

  it('a node whose v the template changed keeps the tenant settings whole, at the old v', () => {
    const from = deepFreeze(bodyOf(V1, LIST_PAGE, 'page'));
    const theirs = { typeId: id(TICKET), columns: [id('3201')], density: 'compact' };
    const to = deepFreeze(
      changed(from, (b) => {
        nodeIn(b, id(LIST)).v = 2;
        nodeIn(b, id(LIST)).settings = theirs;
      }),
    );
    const mine = changed(from, (b) => (nodeIn(b, id(LIST)).settings.columns = [id(STATUS)]));
    const patch = deepFreeze(diffBody('page', from, mine)) as ObjectPatch;
    const settings = nodeIn(mine, id(LIST)).settings;
    expect(rebasePatch('page', from, to, patch)).toEqual({
      patch: { nodes: { [id(LIST)]: { settings: { v: 1, all: settings } } } },
      units: [
        {
          unit: `node:${id(LIST)}/settings`,
          status: 'both',
          take: 'tenant',
          base: { v: 1, settings: nodeIn(from, id(LIST)).settings },
          template: { v: 2, settings: theirs },
          tenant: { v: 1, settings },
        },
      ],
    });
  });

  it('gone: a node the template removed is kept as the tenant own, or dropped', () => {
    const from = deepFreeze(bodyOf(V1, LIST_PAGE, 'page'));
    const to = deepFreeze(
      changed(from, (b) => take(listOf(b, id(TABS), 'admin'), id(ADMIN_BUTTON))),
    );
    const patch = deepFreeze(
      diffBody(
        'page',
        from,
        changed(from, (b) => (nodeIn(b, id(ADMIN_BUTTON)).settings.label = { en: 'Admin area' })),
      ),
    ) as ObjectPatch;
    const unit = `node:${id(ADMIN_BUTTON)}/settings/label`;
    const button = nodeIn(from, id(ADMIN_BUTTON));
    expect(rebasePatch('page', from, to, patch)).toEqual({
      patch: {
        nodes: {
          [id(ADMIN_BUTTON)]: {
            add: {
              type: 'button',
              v: 1,
              settings: { label: { en: 'Admin area' } },
              on: button.on,
              roles: button.roles,
            },
            place: { parent: id(TABS), slot: 'admin', after: null },
          },
        },
      },
      units: [
        {
          unit,
          status: 'gone',
          take: 'tenant',
          base: { en: 'Open administration' },
          tenant: { en: 'Admin area' },
        },
      ],
    });
    expect(rebasePatch('page', from, to, patch, { [unit]: 'drop' })).toEqual({
      patch: null,
      units: [
        {
          unit,
          status: 'gone',
          take: 'drop',
          base: { en: 'Open administration' },
          tenant: { en: 'Admin area' },
        },
      ],
    });
  });

  it('gone: a node added under a node the template removed goes to the end of the nearest ancestor left', () => {
    const plain = bodyOf(V1, HOME, 'page');
    const from = deepFreeze(
      changed(plain, (b) => {
        const list = listOf(b, id(HOME_ROOT));
        list.unshift({
          id: ours(2),
          type: 'container',
          v: 1,
          settings: {},
          children: [take(list, id('3602'))],
        });
      }),
    );
    const to = deepFreeze(changed(from, (b) => take(listOf(b, id(HOME_ROOT)), ours(2))));
    const patch = deepFreeze(
      diffBody(
        'page',
        from,
        changed(from, (b) => listOf(b, ours(2)).push(text('Hi'))),
      ),
    ) as ObjectPatch;
    const add = { type: 'text', v: 1, settings: { text: { en: 'Hi' } } };
    expect(rebasePatch('page', from, to, patch)).toEqual({
      patch: { nodes: { [ours(1)]: { add, place: { parent: id(HOME_ROOT), after: id('3604') } } } },
      units: [{ unit: `node:${ours(1)}`, status: 'gone', take: 'tenant', tenant: add }],
    });
  });

  it('a node the tenant changed stays when the template moved it under a node the tenant removed', () => {
    const from = deepFreeze(bodyOf(V1, HOME, 'page'));
    const to = deepFreeze(
      changed(from, (b) => {
        const moved = take(listOf(b, id(HOME_ROOT)), id('3604'));
        nodeIn(b, id('3603')).children = [moved];
      }),
    );
    const patch = deepFreeze(
      diffBody(
        'page',
        from,
        changed(from, (b) => {
          take(listOf(b, id(HOME_ROOT)), id('3603'));
          nodeIn(b, id('3604')).settings.text = { en: 'Hello' };
        }),
      ),
    ) as ObjectPatch;
    const result = rebasePatch('page', from, to, patch);
    expect(result.patch).toEqual({
      nodes: {
        [id('3603')]: null,
        [id('3604')]: {
          settings: { v: 1, set: { text: { en: 'Hello' } } },
          place: { parent: id(HOME_ROOT), after: id('3602') },
        },
      },
    });
    expect(result.units.map(({ unit, status }) => [unit, status])).toEqual([
      [`node:${id('3603')}`, 'tenant'],
      [`node:${id('3604')}/settings/text`, 'tenant'],
    ]);
  });

  it('crossing moves: the tenant place wins, and the node in its way goes where the tenant has it', () => {
    const from = deepFreeze(bodyOf(V1, HOME, 'page'));
    const under = (parent: string, child: string) => (b: PageBody) => {
      nodeIn(b, id(parent)).children = [take(listOf(b, id(HOME_ROOT)), id(child))];
    };
    const to = deepFreeze(changed(from, under('3602', '3603')));
    const patch = deepFreeze(
      diffBody('page', from, changed(from, under('3603', '3602'))),
    ) as ObjectPatch;
    expect(patch).toEqual({
      nodes: { [id('3602')]: { place: { parent: id('3603'), after: null } } },
    });
    expect(rebasePatch('page', from, to, patch)).toEqual({
      patch: {
        nodes: {
          [id('3602')]: { place: { parent: id('3603'), after: null } },
          [id('3603')]: { place: { parent: id(HOME_ROOT), after: null } },
        },
      },
      units: [
        {
          unit: `node:${id('3602')}/place`,
          status: 'tenant',
          take: 'tenant',
          base: { parent: id(HOME_ROOT), after: null },
          template: { parent: id(HOME_ROOT), after: null },
          tenant: { parent: id('3603'), after: null },
        },
      ],
    });
  });

  it('an anchor that is gone moves to the nearest earlier sibling that is left', () => {
    const from = deepFreeze(bodyOf(V1, LIST_PAGE, 'page'));
    const to = deepFreeze(changed(from, (b) => take(listOf(b, id(TABS), 'all'), id(NEW_BUTTON))));
    const patch = deepFreeze(
      diffBody(
        'page',
        from,
        changed(from, (b) => listOf(b, id(TABS), 'all').push(text('Hi'))),
      ),
    ) as ObjectPatch;
    expect(patch.nodes?.[ours(1)]?.place).toEqual({
      parent: id(TABS),
      slot: 'all',
      after: id(NEW_BUTTON),
    });
    const add = { type: 'text', v: 1, settings: { text: { en: 'Hi' } } };
    expect(rebasePatch('page', from, to, patch)).toEqual({
      patch: {
        nodes: { [ours(1)]: { add, place: { parent: id(TABS), slot: 'all', after: id(LIST) } } },
      },
      units: [{ unit: `node:${ours(1)}`, status: 'tenant', take: 'tenant', tenant: add }],
    });
  });

  it('gone: a rule or an option the template removed is added again whole', () => {
    const from = deepFreeze(bodyOf(V1, AGENT, 'role'));
    const to = deepFreeze(changed(from, (b) => (b.rules = {})));
    const mine = changed(from, (b) => {
      const rule = b.rules[id(TICKET)];
      if (rule) rule.read = { allow: false };
    });
    const path = `/rules/${id(TICKET)}/read`;
    const patch = deepFreeze(diffBody('role', from, mine)) as ObjectPatch;
    expect(rebasePatch('role', from, to, patch)).toEqual({
      patch: { set: { [`/rules/${id(TICKET)}`]: mine.rules[id(TICKET)] } },
      units: [
        {
          unit: path,
          status: 'gone',
          take: 'tenant',
          base: { allow: true },
          tenant: { allow: false },
        },
      ],
    });
    expect(rebasePatch('role', from, to, patch, { [path]: 'drop' }).patch).toBeNull();
    // A dropped unit of a rule that comes back for another unit is gone from it: it never
    // returns with its old value, wider than the tenant's (a condition) and the template's (none).
    const narrowed = changed(from, (b) => {
      const rule = b.rules[id(TICKET)];
      if (rule) {
        rule.read = { allow: true, when: condition };
        rule.update = { allow: false };
      }
    });
    const two = deepFreeze(diffBody('role', from, narrowed)) as ObjectPatch;
    const dropped = rebasePatch('role', from, to, two, { [path]: 'drop' });
    expect(dropped.units.map((u) => [u.unit, u.status, u.take])).toEqual([
      [path, 'gone', 'drop'],
      [`/rules/${id(TICKET)}/update`, 'gone', 'tenant'],
    ]);
    const back = applyPatch('role', to, dropped.patch).body.rules[id(TICKET)];
    expect(back).toEqual({ ...from.rules[id(TICKET)], read: undefined, update: { allow: false } });
    expect(back).not.toHaveProperty('read');
    // On version 2 the rule is still there and gained `create`: the tenant's `read` joins it.
    const v2 = bodyOf(V2, AGENT, 'role');
    const merged = applyPatch('role', v2, rebasePatch('role', from, v2, patch).patch).body;
    expect(merged.rules[id(TICKET)]).toEqual({ ...v2.rules[id(TICKET)], read: { allow: false } });

    const field = deepFreeze(bodyOf(V1, STATUS, 'field'));
    const fewer = deepFreeze(changed(field, (b) => (b.options = b.options?.slice(0, 1))));
    const relabelled = deepFreeze(
      diffBody(
        'field',
        field,
        changed(
          field,
          (b) => (b.options = [b.options?.[0] as never, { id: 'closed', label: { en: 'Done' } }]),
        ),
      ),
    ) as ObjectPatch;
    expect(rebasePatch('field', field, fewer, relabelled)).toEqual({
      patch: {
        options: { closed: { add: true, label: { en: 'Done' }, place: { after: 'open' } } },
      },
      units: [
        {
          unit: 'option:closed/label/en',
          status: 'gone',
          take: 'tenant',
          base: 'Closed',
          tenant: 'Done',
        },
      ],
    });
  });

  it('refuses a choice that names no unit, or one the status does not allow', () => {
    const from = bodyOf(V1, THEME, 'theme');
    const to = bodyOf(V2, THEME, 'theme');
    const patch = diffBody(
      'theme',
      from,
      changed(from, (b) => (b.appName = 'Desk')),
    ) as ObjectPatch;
    const page = bodyOf(V1, LIST_PAGE, 'page');
    const gone = diffBody(
      'page',
      page,
      changed(page, (b) => (nodeIn(b, id(ADMIN_BUTTON)).type = 'link')),
    ) as ObjectPatch;
    const without = changed(page, (b) => take(listOf(b, id(TABS), 'admin'), id(ADMIN_BUTTON)));
    const attempts: (() => unknown)[] = [
      () => rebasePatch('theme', from, to, patch, { '/shortName': 'template' }),
      () => rebasePatch('theme', from, to, patch, { '/appName': 'drop' }),
      () => rebasePatch('theme', from, to, patch, { '/appName': 'tenant' as 'template' }),
      () =>
        rebasePatch('page', page, without, gone, { [`node:${id(ADMIN_BUTTON)}/type`]: 'template' }),
    ];
    for (const attempt of attempts) {
      let error: unknown;
      try {
        attempt();
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(ConfigFormatError);
      expect((error as ConfigFormatError).issues).toEqual([
        { path: 'choices', code: 'invalid_shape' },
      ]);
    }
    expect(rebasePatch('page', page, without, gone).units).toEqual([
      {
        unit: `node:${id(ADMIN_BUTTON)}/type`,
        status: 'gone',
        take: 'tenant',
        base: 'button',
        tenant: 'link',
      },
    ]);
  });
});

describe('materialize', () => {
  const base = { layer: V1.templateId, rev: 1 };
  const added = { type: 'text', v: 1, settings: { text: { en: 'Hi' } } };
  const doc = deepFreeze({
    schemaVersion: 2,
    objects: [
      {
        id: id('3303'),
        kind: 'nav_item',
        key: 'admin',
        rev: 2,
        base,
        patch: { set: { '/order': 5 } },
      },
      {
        id: id(LIST_PAGE),
        kind: 'page',
        key: 'ticket_list',
        rev: 3,
        base,
        patch: {
          nodes: {
            [id(LIST)]: { settings: { v: 1, set: { pageSize: 25 } } },
            [ours(1)]: {
              add: added,
              place: { parent: id(TABS), slot: 'all', after: id(NEW_BUTTON) },
            },
            [id(ADMIN_BUTTON)]: { place: { parent: id(TABS), slot: 'all', after: null } },
          },
        },
      },
      {
        id: id(AGENT),
        kind: 'role',
        key: 'agent',
        rev: 2,
        base,
        patch: { set: { '/homePageId': id(HOME) } },
      },
      { id: id(THEME), kind: 'theme', key: 'theme', rev: 2, base, body: { appName: 'Desk' } },
      {
        id: ours(5),
        kind: 'nav_item',
        key: 'x_help',
        rev: 1,
        body: { label: { en: 'Help' }, order: 99 },
      },
    ],
  });
  /** The page of a template version with the tenant's patch, made by hand. */
  const patchedPage = (t: Template) =>
    changed(bodyOf(t, LIST_PAGE, 'page'), (b) => {
      nodeIn(b, id(LIST)).settings.pageSize = 25;
      const all = listOf(b, id(TABS), 'all');
      all.push({ id: ours(1), ...added });
      all.unshift(take(listOf(b, id(TABS), 'admin'), id(ADMIN_BUTTON)));
    });
  const kept = (n: number) => structuredClone(doc.objects[n]);

  it('on version 1: every patch entry becomes a body entry; every other entry is kept', () => {
    const layers = deepFreeze([layer(V1)]);
    expect(materialize(layers, doc)).toEqual({
      schemaVersion: 2,
      objects: [
        {
          id: id('3303'),
          kind: 'nav_item',
          key: 'admin',
          rev: 2,
          base,
          body: { ...bodyOf(V1, '3303', 'nav_item'), order: 5 },
        },
        {
          id: id(LIST_PAGE),
          kind: 'page',
          key: 'ticket_list',
          rev: 3,
          base,
          body: patchedPage(V1),
        },
        {
          id: id(AGENT),
          kind: 'role',
          key: 'agent',
          rev: 2,
          base,
          body: { ...bodyOf(V1, AGENT, 'role'), homePageId: id(HOME) },
        },
        kept(3),
        kept(4),
      ],
    });
  });

  it('on version 2: the template change and the tenant change meet; a patch with nothing below stays', () => {
    const page = materialize([layer(V2)], doc).objects[1];
    expect(materialize([layer(V2)], doc)).toEqual({
      schemaVersion: 2,
      objects: [
        kept(0),
        {
          id: id(LIST_PAGE),
          kind: 'page',
          key: 'ticket_list',
          rev: 3,
          base,
          body: patchedPage(V2),
        },
        {
          id: id(AGENT),
          kind: 'role',
          key: 'agent',
          rev: 2,
          base,
          body: { ...bodyOf(V2, AGENT, 'role'), homePageId: id(HOME) },
        },
        kept(3),
        kept(4),
      ],
    });
    // Version 2's new column is there beside the tenant's page size.
    expect(
      page?.removed !== true && page?.kind === 'page' && nodeIn(page.body, id(LIST)).settings,
    ).toEqual({
      typeId: id(TICKET),
      columns: [id('3201'), id(STATUS), id('3203')],
      pageSize: 25,
    });
  });

  it('no document is the empty document', () => {
    expect(materialize([layer(V1)], null)).toEqual({ schemaVersion: 2, objects: [] });
  });
});
