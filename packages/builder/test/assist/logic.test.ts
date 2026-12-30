// What the AI help works out without a screen: the focuses, the list of changes, what a proposal
// uncovers, the group of a problem and the text of a refusal.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { ERRORS } from '@erp/api-contract';
import {
  applyOps,
  type ConfigDoc,
  type ConfigObject,
  type DraftOp,
  type Grants,
  type ResolvedConfig,
} from '@erp/config';
import { describe, expect, it } from 'vitest';
import { type DraftState, noGrants } from '../../src';
import { changedParts, changesOf } from '../../src/assist/changes.ts';
import { focusesOf } from '../../src/assist/focus.ts';
import { atObjects, issueGroup, uncovers } from '../../src/assist/issues.ts';
import { withUnread } from '../../src/assist/proposed-api.ts';
import { refusalKey } from '../../src/assist/refusal.ts';

const id = (n: number) => `0190f200-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [PAGE, NAV, THEME, TYPE, FIELD, FLOW, VIEW, SOURCE, PAGE2, GROUP] = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
].map(id) as [string, string, string, string, string, string, string, string, string, string];
const [R1, R2, R3] = [id(91), id(92), id(93)];
const [ROOT, A, B, C, D] = [id(20), id(21), id(22), id(23), id(24)];

const node = (nodeId: string, type = 'text', more: object = {}) => ({
  id: nodeId,
  type,
  v: 1,
  settings: {},
  ...more,
});
const pageBody = (children: object[] = [], more: object = {}) => ({
  title: { en: 'Deals' },
  params: [],
  vars: [],
  root: node(ROOT, 'text', children.length ? { children } : {}),
  ...more,
});
const obj = (objectId: string, kind: string, key: string, body: object) =>
  ({ id: objectId, kind, key, rev: 1, body }) as unknown as ConfigObject;
const doc = (...objects: ConfigObject[]): ConfigDoc => ({ schemaVersion: 2, objects });
const page = (body: object = pageBody(), pageId = PAGE) => obj(pageId, 'page', 'x_deals', body);
const nav = (more: object = {}, navId = NAV) =>
  obj(navId, 'nav_item', 'x_menu', { label: { en: 'Menu' }, order: 1, ...more });
const view = (more: object = {}) =>
  obj(VIEW, 'view', 'x_open', { name: { en: 'Open' }, typeId: TYPE, ...more });
const field = (more: object = {}) =>
  obj(FIELD, 'field', 'x_sum', {
    typeId: TYPE,
    type: 'number',
    name: { en: 'Sum' },
    order: 1,
    ...more,
  });

const state = (base: ConfigDoc, layers: DraftState['layers'] = []): DraftState => ({
  open: true,
  baseVersion: 1,
  rev: 1,
  doc: base,
  layers,
  issues: [],
  grants: noGrants(),
});
const update = (o: ConfigObject): DraftOp => ({ op: 'update', id: o.id, body: o.body as never });
const add = (o: ConfigObject) => ({ op: 'add', object: o }) as unknown as DraftOp;

describe('QU05.96 the focuses a person is offered', () => {
  const grants = (...keys: (keyof Grants)[]): Grants => ({
    ...noGrants(),
    ...Object.fromEntries(keys.map((k) => [k, true])),
  });
  const on = ['workflows.core'];
  it.each([
    [[], on, []],
    [['config.edit.pages'], on, ['page']],
    [['config.edit.data'], on, ['data']],
    [['config.edit.workflows'], on, ['workflow']],
    [['config.edit.workflows'], [], []],
    [['config.edit.pages', 'config.edit.data'], on, ['page', 'data', 'any']],
    [['config.edit.pages', 'config.edit.workflows'], [], ['page']],
    [
      ['config.edit.pages', 'config.edit.data', 'config.edit.workflows'],
      on,
      ['page', 'data', 'workflow', 'any'],
    ],
    [['config.edit.roles', 'config.publish'], on, []],
  ] as const)('with %j and %j: %j', (keys, features, expected) => {
    expect(focusesOf(grants(...keys), features)).toEqual(expected);
  });
});

describe('QU05.78 the list of changes comes from the operations', () => {
  const objects = [
    page(),
    nav(),
    obj(THEME, 'theme', 'x_theme', { appName: 'Acme' }),
    obj(TYPE, 'record_type', 'x_deal', {
      name: { en: 'Deal' },
      pluralName: { en: 'Deals' },
      storage: 'generic',
    }),
    field(),
    obj(FLOW, 'workflow', 'x_flow', { name: { en: 'Flow' } }),
    view(),
    obj(SOURCE, 'data_source', 'x_src', { name: { en: 'Source' } }),
  ];
  const kinds = [
    'page',
    'nav_item',
    'theme',
    'record_type',
    'field',
    'workflow',
    'view',
    'data_source',
  ];
  const names = ['Deals', 'Menu', 'Acme', 'Deal', 'Sum', 'Flow', 'Open', 'Source'];

  it.each(['add', 'update', 'remove', 'restore'] as const)('%s, every kind', (op) => {
    const ops = objects.map(
      (o): DraftOp => (op === 'add' ? add(o) : op === 'update' ? update(o) : { op, id: o.id }),
    );
    const before = op === 'add' || op === 'restore' ? doc() : doc(...objects);
    const after = op === 'remove' ? doc() : doc(...objects);
    const changes = changesOf(ops, state(before), after);
    expect(changes.map((c) => c.op)).toEqual(objects.map(() => op));
    expect(changes.map((c) => c.id)).toEqual(objects.map((o) => o.id));
    expect(changes.map((c) => c.kind)).toEqual(kinds);
    expect(changes.map((c) => c.name?.en)).toEqual(names);
  });

  it('names by the key what has no name, and keeps markup as it is written', () => {
    const bare = obj(FLOW, 'workflow', 'x_flow', {});
    const markup = '<img src=x onerror=alert(1)> [x](javascript:alert(1))';
    const changes = changesOf(
      [add(bare), add(page(pageBody([], { title: { en: markup } })))],
      state(doc()),
      doc(),
    );
    expect(changes[0]).toMatchObject({ name: null, key: 'x_flow' });
    expect(changes[1]?.name).toEqual({ en: markup });
  });

  it('lists an unknown operation, kind and shape in general words, one line each', () => {
    const odd = obj(FLOW, 'report', 'x_report', { name: { en: 'Report' }, odd: true });
    const ops = [
      { op: 'rename', id: FLOW },
      add(obj(SOURCE, 'report', 'x_two', { name: 7 })),
      { op: 'update', id: id(70), body: {} },
      { op: 'add' },
      null,
    ] as unknown as DraftOp[];
    // A kind this build does not know makes the document unreadable for `effectiveConfig`.
    const changes = changesOf(ops, state(doc(odd, page())), doc(odd, page()));
    expect(changes).toEqual([
      {
        op: 'update',
        id: FLOW,
        kind: 'other',
        name: { en: 'Report' },
        key: 'x_report',
        parts: null,
      },
      { op: 'add', id: SOURCE, kind: 'other', name: null, key: 'x_two', parts: null },
      { op: 'update', id: id(70), kind: 'other', name: null, key: '', parts: null },
      { op: 'add', id: '', kind: 'other', name: null, key: '', parts: null },
      { op: 'update', id: '', kind: 'other', name: null, key: '', parts: null },
    ]);
  });

  it('says which members changed, each part once', () => {
    const before = field({ required: true, tags: ['personal'], column: 'a' });
    const after = field({
      name: { en: 'Total' },
      computed: { formula: '1' },
      column: 'b',
      indexed: true,
      unique: true,
    });
    expect(changedParts(before, after)).toEqual({
      added: [{ part: 'computed' }, { part: 'other' }],
      changed: [{ part: 'name' }, { part: 'other' }],
      removed: [{ part: 'required' }, { part: 'tags' }],
    });
    expect(changesOf([update(after)], state(doc(before)), doc(after))[0]?.parts).toEqual(
      changedParts(before, after),
    );
  });

  it('says which blocks of a page were added, changed, removed and moved, slots too', () => {
    const before = page(
      pageBody([
        node(A, 'list'),
        node(B, 'tabs', { slots: { one: [node(C, 'chart')] } }),
        node(D, 'text'),
      ]),
    );
    const after = page(
      pageBody([
        node(B, 'tabs', { slots: { one: [node(id(30), 'figure')] } }),
        node(A, 'list', { settings: { columns: [] } }),
        node(D, 'text', { visibleWhen: { op: 'eq' } }),
      ]),
    );
    expect(changedParts(before, after)).toEqual({
      added: [{ block: 'figure' }],
      changed: [{ block: 'list' }, { block: 'text' }, { part: 'order' }],
      removed: [{ block: 'chart' }],
    });
  });

  it.each([
    ['roles', { roles: [R1] }],
    ['on', { on: { rowClick: { do: 'openPage', pageId: PAGE2 } } }],
    ['a member this build does not know', { later: 1 }],
    ['the version', { v: 2 }],
  ])('a block with other %s is changed', (_what, more) => {
    const parts = changedParts(page(pageBody([node(A)])), page(pageBody([node(A, 'text', more)])));
    expect(parts).toEqual({ added: [], changed: [{ block: 'text' }], removed: [] });
  });

  it('a block that only went into another one is a change of the order', () => {
    const parts = changedParts(
      page(pageBody([node(A), node(B)])),
      page(pageBody([node(B, 'text', { children: [node(A)] })])),
    );
    expect(parts).toEqual({ added: [], changed: [{ part: 'order' }], removed: [] });
  });

  it('a new block beside the others moves none', () => {
    const parts = changedParts(
      page(pageBody([node(A), node(B)])),
      page(pageBody([node(C), node(A), node(B)])),
    );
    expect(parts).toEqual({ added: [{ block: 'text' }], changed: [], removed: [] });
  });

  it('puts parts under a change alone, not under what is brought back or added', () => {
    const ops: DraftOp[] = [{ op: 'restore', id: VIEW }, add(nav())];
    const changes = changesOf(ops, state(doc()), doc(view(), nav()));
    expect(changes.map((c) => c.parts)).toEqual([null, null]);
  });

  const layer = (object: ConfigObject) => [{ templateId: 't', version: 1, doc: doc(object) }];
  const theirs = (body: object) => obj(PAGE, 'page', 'deals', body);
  const mine = (body: object) =>
    ({ ...theirs(body), base: { layer: 't', rev: 1 } }) as unknown as ConfigObject;

  it('a restore that takes away the own changes of an object is a change, with its parts', () => {
    const own = pageBody([node(A, 'list')], { title: { en: 'Our deals' }, roles: [R1] });
    const [change] = changesOf(
      [{ op: 'restore', id: PAGE }],
      state(doc(mine(own)), layer(theirs(pageBody()))),
      doc(),
    );
    expect(change).toMatchObject({
      op: 'update',
      name: { en: 'Deals' },
      oldName: { en: 'Our deals' },
      parts: {
        added: [],
        changed: [{ part: 'name' }],
        removed: [{ part: 'roles' }, { block: 'list' }],
      },
    });
  });

  it('says what changed after a restore in the same proposal', () => {
    const gone = { id: PAGE, kind: 'page', key: 'deals', rev: 1, removed: true } as never;
    const body = pageBody([node(A, 'chart')]);
    const changes = changesOf(
      [{ op: 'restore', id: PAGE }, update(theirs(body))],
      state(doc(gone), layer(theirs(pageBody()))),
      doc(mine(body)),
    );
    expect(changes.map((c) => c.op)).toEqual(['restore', 'update']);
    expect(changes[1]?.parts?.added).toEqual([{ block: 'chart' }]);
  });

  it('gives the old name beside the new one, only when it changed', () => {
    const renamed = view({ name: { en: 'Lunch' } });
    const [change] = changesOf([update(renamed)], state(doc(view())), doc(renamed));
    expect(change).toMatchObject({ name: { en: 'Lunch' }, oldName: { en: 'Open' } });
    const [other] = changesOf([update(view({ roles: [R1] }))], state(doc(view())), doc(view()));
    expect(other).not.toHaveProperty('oldName');
  });

  it('the old name is the one in the draft, whatever the operations before it say', () => {
    const named = (en: string) => view({ name: { en } });
    const [first, second] = changesOf(
      [update(named('Lunch')), update(named('Dinner'))],
      state(doc(view())),
      doc(named('Dinner')),
    );
    expect(first).toMatchObject({ name: { en: 'Lunch' }, oldName: { en: 'Open' } });
    expect(second).toMatchObject({ name: { en: 'Dinner' }, oldName: { en: 'Open' } });
    // One the proposal itself adds has no name now.
    const [, renamed] = changesOf(
      [{ op: 'add', object: view() } as unknown as DraftOp, update(named('Lunch'))],
      state(doc()),
      doc(named('Lunch')),
    );
    expect(renamed).toMatchObject({ op: 'update', name: { en: 'Lunch' } });
    expect(renamed).not.toHaveProperty('oldName');
  });

  it('an operation this build does not know is what it does', () => {
    const op = { op: 'replace', id: VIEW } as unknown as DraftOp;
    const kinds = (before: ConfigDoc, after: ConfigDoc) => changesOf([op], state(before), after)[0];
    expect(kinds(doc(view()), doc())?.op).toBe('remove');
    expect(kinds(doc(), doc(view()))?.op).toBe('add');
    expect(kinds(doc(view({ roles: [R1] })), doc(view()))).toMatchObject({
      op: 'update',
      parts: { removed: [{ part: 'roles' }] },
    });
  });

  it('a block of another type under the same id is one added and one removed', () => {
    const parts = changedParts(
      page(pageBody([node(A, 'list')])),
      page(pageBody([node(A, 'text')])),
    );
    expect(parts).toEqual({
      added: [{ block: 'text' }],
      changed: [],
      removed: [{ block: 'list' }],
    });
  });

  it('loses no block for an id that stands twice or is no text', () => {
    const odd = JSON.parse('{"toString":1,"__proto__":{"x":1}}');
    const after = page(pageBody([node(A, 'list'), node(A, 'chart'), node(odd, 'figure')]));
    expect(changedParts(page(), after).added).toEqual([
      { block: 'list' },
      { block: 'chart' },
      { block: 'figure' },
    ]);
  });

  it('a name cannot turn the words around it, and one that nobody sees is no name', () => {
    const named = (name: unknown) =>
      changesOf([add(view({ name }))], state(doc()), doc())[0]?.name ?? null;
    expect(named({ en: '\u202Eslaed\u202C \u2067x' })).toEqual({ en: 'slaed x' });
    for (const blank of [' \n', '\u200B\u2060', '\u202E', '\u3164', '']) {
      expect(named({ en: blank }), JSON.stringify(blank)).toBeNull();
    }
    expect(named({ en: ' ', de: 'Offen' })).toEqual({ de: 'Offen' });
    // Joiners and marks of a script are part of the name; its line breaks are kept, as is its length.
    for (const kept of [
      'می\u200Cخواهم',
      '\u200Fשלום',
      'one\ntwo',
      'constructor',
      'x'.repeat(5000),
    ]) {
      expect(named({ en: kept })).toEqual({ en: kept });
    }
    const own = named(JSON.parse('{"__proto__":"P","constructor":"C"}'));
    expect(Object.entries(own ?? {})).toEqual([
      ['__proto__', 'P'],
      ['constructor', 'C'],
    ]);
  });

  it('nothing in a proposal makes it throw, and every operation has its line', () => {
    const values = [null, 7, 'constructor', [], [null], JSON.parse('{"__proto__":{"roles":[1]}}')];
    const bodies = values.flatMap((v) => [
      v,
      { title: v, root: v, roles: v, parentId: v, feature: v, computed: v, showWhen: v, tags: v },
      { root: { id: v, type: v, settings: v, roles: v, visibleWhen: v, children: v, slots: v } },
      { typeId: TYPE, filter: v, rules: v, name: v },
    ]);
    const ids = [PAGE, '__proto__', 'constructor', 7, null];
    const objects = bodies.flatMap((body, i) =>
      ['page', 'view', 'field', 'nav_item', 'role', '__proto__', null].map((kind, k) => ({
        id: `${ids[(i + k) % ids.length]}`,
        kind,
        key: 'constructor',
        body,
      })),
    );
    for (const object of objects) {
      const ops = [
        { op: 'add', object },
        ...['update', 'remove', 'restore', 'constructor', null].map((op) => ({ ...object, op })),
      ] as unknown as DraftOp[];
      const [one, other] = [object, objects[0]].map((o) => doc(o as unknown as ConfigObject)) as [
        ConfigDoc,
        ConfigDoc,
      ];
      expect(changesOf(ops, state(one), other)).toHaveLength(ops.length);
      expect(changesOf(ops, state(other), one)).toHaveLength(ops.length);
      expect(() => [
        uncovers(ops, state(one), other),
        uncovers(ops, state(other), one),
      ]).not.toThrow();
    }
  });

  it('reads what an earlier operation of the same proposal left', () => {
    const changes = changesOf(
      [
        add(view()),
        update(view({ roles: [R1] })),
        { op: 'remove', id: VIEW },
        { op: 'restore', id: VIEW },
      ],
      state(doc()),
      doc(),
    );
    expect(changes.map((c) => c.name?.en)).toEqual(['Open', 'Open', 'Open', 'Open']);
    expect(changes[1]?.parts).toEqual({ added: [{ part: 'roles' }], changed: [], removed: [] });
  });
});

describe('QU05.89 what a proposal uncovers', () => {
  const found = (before: ConfigDoc, after: ConfigDoc, layers: DraftState['layers'] = []) =>
    uncovers([], state(before, layers), after);

  const holders = [
    ['a page', (r?: string[]) => page(pageBody([], r ? { roles: r } : {})), `objects.${PAGE}`],
    ['a menu item', (r?: string[]) => nav(r ? { roles: r } : {}), `objects.${NAV}`],
    ['a view', (r?: string[]) => view(r ? { roles: r } : {}), `objects.${VIEW}`],
    [
      'a block in a slot',
      (r?: string[]) =>
        page(
          pageBody([node(B, 'tabs', { slots: { one: [node(A, 'text', r ? { roles: r } : {})] } })]),
        ),
      `objects.${PAGE}.nodes.${A}`,
    ],
  ] as const;

  it.each(holders)('on %s: removed and widened, not narrower, not new', (_what, make, path) => {
    const kept = doc(make([R1, R2]));
    expect(found(kept, doc(make()))).toEqual([{ path, code: 'roles_removed' }]);
    expect(found(kept, doc(make([R1, R3])))).toEqual([
      { path, code: 'roles_widened', roles: [R3] },
    ]);
    expect(found(kept, doc(make([R2])))).toEqual([]);
    expect(found(doc(make()), doc(make([R1])))).toEqual([]);
    expect(found(doc(), doc(make()))).toEqual([]);
  });

  const template = (body: object) => [
    { templateId: 't', version: 1, doc: doc(obj(PAGE, 'page', 'deals', body)) },
  ];

  it('on a template object under an overlay', () => {
    const layers = template(pageBody([node(A, 'text', { roles: [R1] })], { roles: [R1] }));
    const over = obj(PAGE, 'page', 'deals', pageBody([node(A)]));
    const override = { ...over, base: { layer: 't', rev: 1 } } as ConfigObject;
    expect(found(doc(), doc(override), layers)).toEqual([
      { path: `objects.${PAGE}`, code: 'roles_removed' },
      { path: `objects.${PAGE}.nodes.${A}`, code: 'roles_removed' },
    ]);
  });

  it('on a restore that goes back to a template with more roles', () => {
    const layers = template(pageBody([], { roles: [R1, R2] }));
    const mine = obj(PAGE, 'page', 'deals', pageBody([], { roles: [R1] }));
    const override = { ...mine, base: { layer: 't', rev: 1 } } as ConfigObject;
    expect(uncovers([{ op: 'restore', id: PAGE }], state(doc(override), layers), doc())).toEqual([
      { path: `objects.${PAGE}`, code: 'roles_widened', roles: [R2] },
    ]);
  });

  it('beside an object of a kind this build does not know', () => {
    const odd = obj(FLOW, 'report', 'x_report', {});
    expect(found(doc(odd, view({ roles: [R1] })), doc(odd, view()))).toEqual([
      { path: `objects.${VIEW}`, code: 'roles_removed' },
    ]);
  });

  it('not on a block that was only moved', () => {
    const blocks = (order: string[]) =>
      doc(page(pageBody(order.map((n) => node(n, 'text', { roles: [R1] })))));
    expect(found(blocks([A, B]), blocks([B, A]))).toEqual([]);
    const tabs = (inOne: boolean) =>
      doc(
        page(
          pageBody([
            node(B, 'tabs', {
              slots: { one: inOne ? [node(A)] : [], two: inOne ? [] : [node(A)] },
            }),
          ]),
        ),
      );
    expect(found(tabs(true), tabs(false))).toEqual([]);
  });

  it('on a block taken out of a container that was kept to roles', () => {
    const inside = doc(page(pageBody([node(B, 'text', { roles: [R1], children: [node(A)] })])));
    const outside = doc(page(pageBody([node(B, 'text', { roles: [R1] }), node(A)])));
    expect(found(inside, outside)).toEqual([
      { path: `objects.${PAGE}.nodes.${A}`, code: 'roles_removed' },
    ]);
    expect(found(outside, inside)).toEqual([]);
  });

  it('not on a block taken out of a container when it keeps the same roles itself', () => {
    const inside = doc(
      page(
        pageBody([node(B, 'text', { roles: [R1], children: [node(A, 'text', { roles: [R1] })] })]),
      ),
    );
    const outside = doc(
      page(pageBody([node(B, 'text', { roles: [R1] }), node(A, 'text', { roles: [R1] })])),
    );
    expect(found(inside, outside)).toEqual([]);
  });

  it('on a block moved from a page that was kept to roles to one that is not', () => {
    const two = (on: string) =>
      doc(
        page(pageBody(on === PAGE ? [node(A)] : [], { roles: [R1] })),
        page(
          {
            ...pageBody(on === PAGE2 ? [node(A)] : []),
            root: node(C, 'text', on === PAGE2 ? { children: [node(A)] } : {}),
          },
          PAGE2,
        ),
      );
    expect(found(two(PAGE), two(PAGE2))).toEqual([
      { path: `objects.${PAGE2}.nodes.${A}`, code: 'roles_removed' },
    ]);
  });

  it('on a menu item taken from under a group that was kept to roles', () => {
    const group = nav({ roles: [R1] }, GROUP);
    expect(found(doc(group, nav({ parentId: GROUP })), doc(group, nav()))).toEqual([
      { path: `objects.${NAV}`, code: 'roles_removed' },
    ]);
  });

  it('on a menu item whose group’s group was kept to roles', () => {
    const [top, middle] = [nav({ roles: [R1] }, GROUP), nav({ parentId: GROUP }, PAGE2)];
    expect(found(doc(top, middle, nav({ parentId: PAGE2 })), doc(top, middle, nav()))).toEqual([
      { path: `objects.${NAV}`, code: 'roles_removed' },
    ]);
  });

  it('a result newly stored, on a new and on a changed field', () => {
    const stored = field({ computed: { formula: '1', stored: true } });
    const issue = [{ path: `objects.${FIELD}`, code: 'stored_result' }];
    expect(found(doc(), doc(stored))).toEqual(issue);
    expect(found(doc(field({ computed: { formula: '1' } })), doc(stored))).toEqual(issue);
    expect(found(doc(stored), doc(stored))).toEqual([]);
    expect(found(doc(), doc(field({ computed: { formula: '1' } })))).toEqual([]);
    const later = field({ type: 'legalEntity', computed: { formula: '1', stored: true } });
    expect(found(doc(), doc(later))).toEqual(issue);
  });

  it('a stored result of another formula, and one left behind as an ordinary value', () => {
    const stored = (formula: string) => doc(field({ computed: { formula, stored: true } }));
    const issue = [{ path: `objects.${FIELD}`, code: 'stored_result' }];
    expect(found(stored('1'), stored('2'))).toEqual(issue);
    expect(found(stored('1'), doc(field()))).toEqual(issue);
    // Calculated when it is read, it is hidden with what it reads.
    expect(found(stored('1'), doc(field({ computed: { formula: '1' } })))).toEqual([]);
  });

  const roles = (more: object = {}) => ({ roles: [R1], ...more });
  const list = (nodeId: string, more: object = {}, settings: object = {}) =>
    node(nodeId, 'list', { settings: { typeId: TYPE, ...settings }, ...more });
  const removed = (objectId: string, nodeId?: string) => ({
    path: `objects.${objectId}${nodeId ? `.nodes.${nodeId}` : ''}`,
    code: 'roles_removed',
  });
  const NEW = id(40);

  describe('made again under another id', () => {
    it.each([
      ['a page', page(pageBody([], roles())), page(pageBody([], { root: node(id(41)) }), NEW)],
      ['a menu item', nav(roles()), nav({}, NEW)],
      [
        'a menu item of the same page, by another name',
        nav(roles({ pageId: PAGE2 })),
        obj(NEW, 'nav_item', 'x_b', { label: { en: 'B' }, order: 1, pageId: PAGE2 }),
      ],
      [
        'a view of the same record type',
        view(roles()),
        obj(NEW, 'view', 'x_other', { name: { en: 'Other' }, typeId: TYPE }),
      ],
      [
        'a data source',
        obj(SOURCE, 'data_source', 'x_a', roles({ connectionKey: 'c', operation: 'o' })),
        obj(NEW, 'data_source', 'x_b', { connectionKey: 'c', operation: 'o' }),
      ],
    ])('%s', (_what, was, now) => {
      expect(found(doc(was), doc(now))).toEqual([removed(NEW)]);
      const kept = { ...now, body: { ...now.body, roles: [R1] } } as ConfigObject;
      expect(found(doc(was), doc(kept))).toEqual([]);
      // Beside the old one it is only new.
      expect(found(doc(was), doc(was, now))).toEqual([]);
    });

    it('a block, also as another type that shows the same records', () => {
      const was = doc(page(pageBody([list(A, roles())])));
      expect(found(was, doc(page(pageBody([list(NEW)]))))).toEqual([removed(PAGE, NEW)]);
      const chart = node(NEW, 'chart', { settings: { typeId: TYPE } });
      expect(found(was, doc(page(pageBody([chart]))))).toEqual([removed(PAGE, NEW)]);
      expect(found(was, doc(page(pageBody([list(NEW, roles())]))))).toEqual([]);
      const other = node(NEW, 'list', { settings: { typeId: PAGE2 } });
      expect(found(was, doc(page(pageBody([other]))))).toEqual([]);
    });

    it('a text, on the same page; the page made again is the same page', () => {
      const was = doc(page(pageBody([node(A, 'text', roles())])));
      const again = pageBody([node(NEW)]);
      expect(found(was, doc(page(again)))).toEqual([removed(PAGE, NEW)]);
      expect(
        found(
          was,
          doc(page({ ...again, root: node(id(41), 'text', { children: [node(NEW)] }) }, PAGE2)),
        ),
      ).toEqual([removed(PAGE2, NEW)]);
      const elsewhere = page({ ...again, title: { en: 'Other' } }, PAGE2);
      expect(found(was, doc({ ...elsewhere, key: 'x_other' } as ConfigObject))).toEqual([]);
    });

    it('pairs each new block with the one it stands for, whatever the order', () => {
      const [open, kept] = [list(A), list(B, roles(), { pageSize: 5 })];
      const was = doc(page(pageBody([open, kept])));
      const [open2, kept2] = [list(C), list(D, roles(), { pageSize: 5 })];
      expect(found(was, doc(page(pageBody([kept2, open2]))))).toEqual([]);
      expect(found(was, doc(page(pageBody([open2, kept2]))))).toEqual([]);
      const bare = list(D, {}, { pageSize: 5 });
      expect(found(was, doc(page(pageBody([open2, bare]))))).toEqual([removed(PAGE, D)]);
      expect(found(was, doc(page(pageBody([bare, open2]))))).toEqual([removed(PAGE, D)]);
      // With other settings too, as long as one of them can stand for the one that was open.
      const [open3, kept3] = [list(C, {}, { pageSize: 9 }), list(D, roles(), { pageSize: 9 })];
      expect(found(was, doc(page(pageBody([kept3, open3]))))).toEqual([]);
      const [first, second] = [list(A, roles()), list(B)];
      const narrower = doc(page(pageBody([list(C, { roles: [R2] }, { pageSize: 9 })])));
      expect(found(doc(page(pageBody([first, second]))), narrower)).toEqual([]);
      expect(found(was, doc(page(pageBody([open3, list(D, {}, { pageSize: 8 })]))))).toHaveLength(
        1,
      );
    });

    it('pairs views by their key first, then as they fit', () => {
      const named = (objectId: string, key: string, more: object = {}) =>
        obj(objectId, 'view', key, { name: { en: `${key} ${objectId}` }, typeId: TYPE, ...more });
      const was = doc(named(id(50), 'x_open'), named(id(51), 'x_kept', roles()));
      expect(found(was, doc(named(id(60), 'x_kept'), named(id(61), 'x_open', roles())))).toEqual([
        removed(id(60)),
      ]);
      expect(found(was, doc(named(id(60), 'x_c', roles()), named(id(61), 'x_d')))).toEqual([]);
      expect(found(was, doc(named(id(60), 'x_c'), named(id(61), 'x_d')))).toHaveLength(1);
    });

    it('a field that a role may not see or change, by a tag or by its id', () => {
      const issue = [{ path: `objects.${NEW}`, code: 'field_remade' }];
      const again = (more: object = {}) =>
        obj(NEW, 'field', 'x_sum', { typeId: TYPE, type: 'number', name: { en: 'S' }, ...more });
      expect(found(doc(field({ tags: ['pay'] })), doc(again()))).toEqual(issue);
      expect(found(doc(field({ tags: ['pay'] })), doc(again({ tags: ['pay'] })))).toEqual([]);
      const role = obj(R1, 'role', 'x_r', {
        name: { en: 'R' },
        grants: {},
        rules: { [TYPE]: { fields: { [FIELD]: 'hidden' } } },
      });
      expect(found(doc(role, field()), doc(role, again()))).toEqual(issue);
      expect(found(doc(field()), doc(again()))).toEqual([]);
    });
  });

  describe('the customer portal, where a thing without roles is shown to nobody', () => {
    const portal = obj(R3, 'role', 'x_p', {
      name: { en: 'P' },
      grants: {},
      rules: {},
      audience: 'portal',
    });
    const staff = obj(R1, 'role', 'x_r', { name: { en: 'R' }, grants: {}, rules: {} });

    it.each(holders.slice(0, 3))('%s that is given a portal role', (_what, make, path) => {
      expect(found(doc(portal, staff, make()), doc(portal, staff, make([R1, R3])))).toEqual([
        { path, code: 'roles_widened', roles: [R3] },
      ]);
    });

    it('not a block, which was shown to whoever sees the page', () => {
      const on = (more: object) =>
        doc(portal, page(pageBody([node(A, 'text', more)], { roles: [R3] })));
      expect(found(on({}), on({ roles: [R3] }))).toEqual([]);
    });

    it('a block moved from a page of the members to a page of the portal', () => {
      const other = (...children: object[]) =>
        page({ ...pageBody([], { roles: [R3] }), root: node(C, 'text', { children }) }, PAGE2);
      expect(
        found(doc(portal, page(pageBody([node(A)])), other()), doc(portal, page(), other(node(A)))),
      ).toEqual([{ path: `objects.${PAGE2}.nodes.${A}`, code: 'roles_widened', roles: [R3] }]);
    });
  });

  describe('a condition or a filter that goes', () => {
    const eq = (n: number) => ({ op: 'eq', left: { var: 'vars.a' }, right: { value: n } });
    const all = (...args: object[]) => ({ v: 1, op: 'and', args });
    const gone = (path: string) => [{ path: `objects.${path}`, code: 'condition_removed' }];
    const shown = (visibleWhen?: object) =>
      doc(page(pageBody([node(A, 'text', visibleWhen ? { visibleWhen } : {})])));

    it('“show when” of a block: gone or another one, not a narrower one', () => {
      const path = `${PAGE}.nodes.${A}`;
      expect(found(shown({ v: 1, ...eq(1) }), shown())).toEqual(gone(path));
      expect(found(shown(eq(1)), shown(eq(2)))).toEqual(gone(path));
      expect(found(shown(eq(1)), shown(all()))).toEqual(gone(path));
      expect(found(shown(all(eq(1), eq(2))), shown(eq(1)))).toEqual(gone(path));
      expect(found(shown({ v: 1, ...eq(1) }), shown(all(eq(2), eq(1))))).toEqual([]);
      expect(found(shown(), shown(eq(1)))).toEqual([]);
    });

    it('that of a container a block is moved out of', () => {
      const box = (inside: boolean) =>
        doc(
          page(
            pageBody([
              node(B, 'text', { visibleWhen: eq(1), children: inside ? [node(A)] : [] }),
              ...(inside ? [] : [node(A)]),
            ]),
          ),
        );
      expect(found(box(true), box(false))).toEqual(gone(`${PAGE}.nodes.${A}`));
      expect(found(box(false), box(true))).toEqual([]);
    });

    it('the feature of a page and “show when” of a field', () => {
      const pages = (feature?: string) => doc(page(pageBody([], feature ? { feature } : {})));
      expect(found(pages('views.core'), pages())).toEqual(gone(PAGE));
      expect(found(pages(), pages('views.core'))).toEqual([]);
      const fields = (formula?: string) => doc(field(formula ? { showWhen: { formula } } : {}));
      expect(found(fields('a'), fields())).toEqual(gone(FIELD));
      expect(found(fields('a'), fields('b'))).toEqual(gone(FIELD));
      expect(found(fields(), fields('b'))).toEqual([]);
    });

    it('the filter of a view and of a block, not another filter', () => {
      expect(found(doc(view({ filter: eq(1) })), doc(view()))).toEqual(gone(VIEW));
      expect(found(doc(view({ filter: eq(1) })), doc(view({ filter: all() })))).toEqual(gone(VIEW));
      expect(found(doc(view({ filter: eq(1) })), doc(view({ filter: eq(2) })))).toEqual([]);
      const on = (settings: object, more: object = view({ filter: eq(3) })) =>
        doc(more as ConfigObject, page(pageBody([list(A, {}, settings)])));
      const path = `${PAGE}.nodes.${A}`;
      expect(found(on({ filter: eq(1) }), on({}))).toEqual(gone(path));
      expect(found(on({ viewId: VIEW }), on({}))).toEqual(gone(path));
      expect(found(on({ filter: eq(1) }), on({ viewId: VIEW }))).toEqual([]);
      // The view loses it: said once, of the view.
      expect(found(on({ viewId: VIEW }), on({ viewId: VIEW }, view()))).toEqual(gone(VIEW));
      const sources = (filter?: object) =>
        doc(
          page(
            pageBody([node(A, 'calendar', { settings: { sources: [{ typeId: TYPE, filter }] } })]),
          ),
        );
      expect(found(sources(eq(1)), sources())).toEqual(gone(path));
    });
  });

  it('on a block that no longer shows a view that was kept to roles', () => {
    const on = (settings: object) => doc(view(roles()), page(pageBody([list(A, {}, settings)])));
    expect(found(on({ viewId: VIEW }), on({}))).toEqual([removed(PAGE, A)]);
    expect(found(on({}), on({ viewId: VIEW }))).toEqual([]);
  });

  it('says of the page alone what the page alone lost, also when a block moved in it', () => {
    const on = (order: string[], more: object) =>
      doc(page(pageBody([node(B, 'text', { children: order.map((n) => node(n)) })], more)));
    const flat = doc(page(pageBody([node(B), node(A)])));
    expect(found(on([A], roles()), flat)).toEqual([removed(PAGE)]);
  });

  it('of a block that stands on two pages each with its own page', () => {
    const two = doc(
      page(pageBody([node(A)])),
      page(
        { ...pageBody(), root: node(C, 'text', { children: [node(A, 'text', roles())] }) },
        PAGE2,
      ),
    );
    expect(found(two, two)).toEqual([]);
  });

  it('a block that leaves a page of a feature', () => {
    const on = (first: object[], second: object[]) =>
      doc(
        page(pageBody(first, { feature: 'views.core' })),
        page({ ...pageBody(), root: node(C, 'text', { children: second }) }, PAGE2),
      );
    expect(found(on([node(A)], []), on([], [node(A)]))).toEqual([
      { path: `objects.${PAGE2}.nodes.${A}`, code: 'condition_removed' },
    ]);
    expect(found(on([], [node(A)]), on([node(A)], []))).toEqual([]);
  });

  it('ends with menu items that stand under each other in a circle', () => {
    const [one, other] = [nav({ parentId: PAGE2 }, GROUP), nav({ parentId: GROUP }, PAGE2)];
    const item = nav({ parentId: GROUP });
    expect(found(doc(one, other, item), doc(one, other, item))).toEqual([]);
  });

  it('a role that opens something else, not one with another name', () => {
    const role = (more: object) =>
      doc(obj(R1, 'role', 'x_r', { name: { en: 'R' }, grants: {}, rules: {}, ...more }));
    const issue = [{ path: `objects.${R1}`, code: 'role_changed' }];
    expect(found(role({}), role({ grants: { 'config.publish': true } }))).toEqual(issue);
    expect(found(role({ tagRules: { pay: 'hidden' } }), role({}))).toEqual(issue);
    expect(found(role({}), role({ name: { en: 'Q' }, order: 2 }))).toEqual([]);
  });

  it('whatever the order of the operations, and when a later one undoes an earlier one', () => {
    const kept = view(roles());
    const bare = view();
    const base = state(doc(kept));
    const target = { owner: 'tenant', layers: [], base: base.doc, doc: base.doc } as const;
    const after = (ops: DraftOp[]) => uncovers(ops, base, applyOps(target, ops));
    expect(after([update(bare), update(kept)])).toEqual([]);
    expect(after([update(kept), update(bare)])).toEqual([removed(VIEW)]);
    const again = { ...bare, id: NEW, key: 'x_again' } as ConfigObject;
    const { rev: _rev, ...fresh } = again;
    const making = { op: 'add', object: fresh } as unknown as DraftOp;
    expect(after([making, { op: 'remove', id: VIEW }])).toEqual([removed(NEW)]);
    expect(after([{ op: 'remove', id: VIEW }, making])).toEqual([removed(NEW)]);
    // Each step is in the list, also those that cancel each other out.
    const ops = [update(bare), update(kept)];
    expect(changesOf(ops, base, applyOps(target, ops)).map((c) => c.parts)).toEqual([
      { added: [], changed: [], removed: [{ part: 'roles' }] },
      { added: [{ part: 'roles' }], changed: [], removed: [] },
    ]);
  });
});

describe('QU05.81 the group of a problem', () => {
  it('every problem that needs a tick has its own text', () => {
    const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
    const codes = Object.keys(en.builder.assist.issue).filter((c) => issueGroup(c) === 'confirm');
    expect(codes.sort()).toEqual([
      'condition_removed',
      'field_remade',
      'role_changed',
      'roles_removed',
      'roles_widened',
      'stored_result',
      'tags_removed',
    ]);
  });

  it.each([
    ['stops', ['block_settings', 'feature_off']],
    ['confirm', ['tags_removed', 'roles_removed', 'roles_widened', 'stored_result']],
    ['confirm', ['condition_removed', 'field_remade', 'role_changed']],
    ['left', ['kind_not_allowed', 'invalid_id', 'too_many_ops']],
    ['draft', ['reserved_key', 'missing_reference', 'a_later_code', 'constructor', '__proto__']],
  ])('%s', (group, codes) => {
    expect(codes.map(issueGroup)).toEqual(codes.map(() => group));
  });
});

describe('QU05.75 what each refusal says', () => {
  const issue = (path: string, code: string) => ({
    code: 'VALIDATION',
    data: { issues: [{ path, code }] },
  });
  it.each([
    [{ code: 'NOT_FOUND' }, 'off'],
    [issue('feature', 'feature_off'), 'off'],
    [{ code: 'FORBIDDEN' }, 'forbidden'],
    [issue('focus', 'not_allowed'), 'forbidden'],
    [issue('pageId', 'not_found'), 'pageGone'],
    [issue('aiRequests', 'daily_limit'), 'dailyLimit'],
    [{ code: 'QUOTA_EXCEEDED' }, 'quota'],
    [{ code: 'AI_UNAVAILABLE', data: { reason: 'route' } }, 'notSetUp'],
    [{ code: 'AI_UNAVAILABLE', data: { reason: 'provider' } }, 'unavailable'],
    [{ code: 'AI_DECLINED' }, 'declined'],
    [{ code: 'RATE_LIMITED' }, 'busy'],
    [{ code: 'TENANT_BUSY' }, 'busy'],
    [{ code: 'SERVICE_UNAVAILABLE', status: 503 }, 'busy'],
    [{ code: 'TENANT_MOVING' }, 'busy'],
    [{ code: 'RECORD_TYPE_MOVING', status: 503 }, 'busy'],
    [{ code: 'TENANT_READ_ONLY' }, 'readOnly'],
    [{ code: 'TENANT_LOCKED' }, 'readOnly'],
    [{ code: 'CONFLICT' }, 'changed'],
    [{ status: 502 }, 'tooLong'],
    [{ status: 504 }, 'tooLong'],
    [new TypeError('Failed to fetch'), 'tooLong'],
    [{ name: 'AbortError' }, 'tooLong'],
    [{ name: 'TimeoutError' }, 'tooLong'],
    [{ code: 'UNAUTHENTICATED', status: 401 }, 'failed'],
    [{ code: 'REFRESH_REQUIRED' }, 'failed'],
    [issue('description', 'too_big'), 'failed'],
    [{ code: 'VALIDATION' }, 'failed'],
    [
      { code: 'VALIDATION', data: { issues: [null, { path: { toString: 1 }, code: 1 }] } },
      'failed',
    ],
    [{ code: 'constructor' }, 'failed'],
    [{ code: 'INTERNAL_SERVER_ERROR', status: 500 }, 'failed'],
    [new Error('x'), 'failed'],
    [{ name: 'AbortError', status: 500 }, 'failed'],
    [null, 'failed'],
    ['text', 'failed'],
  ])('%j is %s', (error, key) => {
    expect(refusalKey(error)).toBe(key);
  });

  it('every error the procedures declare has a text, and each has its own case or the general one', () => {
    const answers = Object.entries(ERRORS).map(([code, { status }]) => [
      code,
      refusalKey({ code, status, data: { issues: [] } }),
    ]);
    expect(Object.fromEntries(answers)).toEqual({
      UNAUTHENTICATED: 'failed',
      FORBIDDEN: 'forbidden',
      NOT_FOUND: 'off',
      VALIDATION: 'failed',
      CONFLICT: 'changed',
      TENANT_LOCKED: 'readOnly',
      TENANT_READ_ONLY: 'readOnly',
      REFRESH_REQUIRED: 'failed',
      SEAT_LIMIT: 'failed',
      QUERY_LIMIT: 'failed',
      SIGNIN_REQUIRED: 'failed',
      AI_DECLINED: 'declined',
      AI_UNAVAILABLE: 'failed',
      RATE_LIMITED: 'busy',
      TENANT_BUSY: 'busy',
      QUOTA_EXCEEDED: 'quota',
      NETWORK_NOT_ALLOWED: 'failed',
      TENANT_MOVING: 'busy',
      RECORD_TYPE_MOVING: 'busy',
      SERVICE_UNAVAILABLE: 'busy',
    });
  });

  it('every key has its text in the catalog', () => {
    const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
    expect(Object.keys(en.builder.assist.error).sort()).toEqual(
      [
        'off',
        'forbidden',
        'pageGone',
        'dailyLimit',
        'quota',
        'notSetUp',
        'unavailable',
        'declined',
        'busy',
        'readOnly',
        'changed',
        'tooLong',
        'failed',
      ].sort(),
    );
  });

  it('reads what the app’s own client throws, with only its transport faked', async () => {
    const app = createRequire(join(import.meta.dirname, '../../../../apps/client/package.json'));
    const { createORPCClient } = app('@orpc/client') as {
      createORPCClient(link: unknown): { aiBuilder: { propose(input: unknown): Promise<unknown> } };
    };
    const { RPCLink } = app('@orpc/client/fetch') as {
      RPCLink: new (options: unknown) => unknown;
    };
    const answer = async (fetch: () => Promise<Response>) => {
      const api = createORPCClient(new RPCLink({ url: 'http://app.test/api/rpc', fetch }));
      return refusalKey(await api.aiBuilder.propose({}).catch((e: unknown) => e));
    };
    const refused = (status: number, code: string, data?: unknown) => async () =>
      new Response(JSON.stringify({ json: { defined: true, code, status, message: code, data } }), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    const gateway = (status: number) => async () => new Response('<html>no</html>', { status });
    expect(
      await answer(refused(400, 'VALIDATION', { issues: [{ path: 'pageId', code: 'not_found' }] })),
    ).toBe('pageGone');
    expect(await answer(refused(503, 'AI_UNAVAILABLE', { reason: 'provider' }))).toBe(
      'unavailable',
    );
    expect(await answer(gateway(502))).toBe('tooLong');
    expect(await answer(gateway(504))).toBe('tooLong');
    expect(await answer(gateway(500))).toBe('failed');
    expect(await answer(() => Promise.reject(new TypeError('Failed to fetch')))).toBe('tooLong');
  });
});

it('nothing these files are made of imports React', () => {
  const files = readdirSync('packages/builder/src/assist').filter((name) => name.endsWith('.ts'));
  expect(files.length).toBeGreaterThanOrEqual(7);
  for (const name of files) {
    const source = readFileSync(`packages/builder/src/assist/${name}`, 'utf8');
    expect(source, name).not.toMatch(/from 'react|import\('react|dangerouslySetInnerHTML/);
  }
});

describe('atObjects', () => {
  const ops = [
    { op: 'update', id: PAGE, body: {} },
    { op: 'add', object: { id: VIEW } },
    { op: 'remove', id: NAV },
  ] as unknown as DraftOp[];
  const paths = (...issues: [path: string, code: string][]) =>
    atObjects(
      issues.map(([path, code]) => ({ path, code })),
      ops,
    ).map((i) => i.path);

  it('names the object of the operation, the ones left out counted and left as they are', () => {
    expect(
      paths(
        ['ops.0', 'kind_not_allowed'],
        ['ops.2', 'invalid_id'],
        ['ops.1', 'tags_removed'],
        ['ops.3', 'feature_off'],
        ['ops.4.body', 'feature_off'],
      ),
    ).toEqual(['ops.0', 'ops.2', `objects.${PAGE}`, `objects.${VIEW}`, `objects.${NAV}`]);
  });

  it('leaves every other path as it is', () => {
    const other = ['ops', 'ops.9', 'ops.x', '', `objects.${PAGE}.nodes.${A}`];
    expect(paths(...other.map((path) => [path, 'x'] as [string, string]))).toEqual(other);
  });
});

describe('withUnread', () => {
  const [OPEN_TYPE, CLOSED_TYPE] = ['open', 'closed'];
  const list = (id: string, typeId: string, columns: object[]) => ({
    id,
    type: 'list',
    v: 1,
    settings: { typeId, columns },
  });
  const resolved = (root: object) =>
    ({ recordTypes: [{ id: OPEN_TYPE }], pages: [{ id: 'p', root }] }) as unknown as ResolvedConfig;

  it('stands in for emptied fields of a type the person may not read, and for nothing else', () => {
    const kept = [
      // Drawn with a stand-in, the list of a type the person reads would show the ids of its rows.
      list('b', OPEN_TYPE, []),
      list('c', CLOSED_TYPE, [{ field: 'shown' }]),
      { id: 'd', type: 'text', v: 1, settings: { columns: [] } },
    ];
    const root = (closed: object) => ({
      ...list('a', CLOSED_TYPE, []),
      settings: closed,
      children: kept,
      slots: { a: kept },
    });
    const given = resolved(root({ typeId: CLOSED_TYPE, columns: [], sections: [] }));
    const before = structuredClone(given);
    expect(withUnread(given)).toEqual(
      resolved(
        root({
          typeId: CLOSED_TYPE,
          columns: [{ field: 'id' }],
          sections: [{ fields: ['id'] }],
        }),
      ),
    );
    expect(given).toEqual(before);
  });
});
