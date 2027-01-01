// What is left of the pages of one user (configuration.md §5.6, at its end; step TUI10S06b; the code
// is `src/page-rest.ts`): an action to a page the person does not get goes, a button that was only
// that way goes with it, and a page that lost a block and keeps only layout goes, with its menu
// entry and as home page. What is stored empty stays, and who sees every block gets every page as
// stored. A print button whose one template the person does not get goes too (step TUI10S06d); one
// whose template only a hidden field took from the screen stays, since printing still offers it.
// The last test holds `resolveConfig` against a slow model of these rules, and of the slot that goes
// with its tab (§5.9), written here.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type Action,
  type BlockNode,
  type ConfigInput,
  type ConfigObject,
  type ResolvedConfig,
  type ResolvedPage,
  resolveConfig,
} from '../src/index.ts';
import { closePages } from '../src/page-rest.ts';
import { pagesAsStored } from '../src/resolve.ts';
import { deepFreeze } from './gen.ts';

const id = (n: number): string => `0190f522-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ITEM = id(1);
const NAME = id(10);
/** Hidden from the clerk. */
const PAY = id(11);
/** The clerk; the boss, who reads everything and holds `OTHER` too; a role only the boss holds. */
const [CLERK, BOSS, OTHER, SECOND] = [id(20), id(21), id(22), id(23)];
const FLOW = id(30);
const user = { id: id(99) };
const allow = { allow: true };
const all = { read: allow, create: allow, update: allow, delete: allow };
const en = (text: string) => ({ en: text });

const object = (n: string, kind: string, key: string, body: object): ConfigObject =>
  ({ id: n, kind, key, rev: 1, body }) as ConfigObject;
const role = (n: string, key: string, more: object = {}, fields: object = {}): ConfigObject =>
  object(n, 'role', key, {
    name: en(key),
    grants: {},
    rules: { [ITEM]: { ...all, fields } },
    ...more,
  });
const field = (n: string, key: string): ConfigObject =>
  object(n, 'field', key, { typeId: ITEM, name: en(key), order: 1, type: 'text' });

/** The pages of these tests: page `n` has the id `P(n)`, the key `x_page_n` and a menu entry. */
const P = (n: number): string => id(100 + n);
const page = (n: number, root: BlockNode, more: object = {}): ConfigObject =>
  object(P(n), 'page', `x_page_${n}`, {
    title: en(`Title ${n}`),
    params: [],
    vars: [],
    root,
    ...more,
  });
const entry = (n: number, more: object = {}): ConfigObject =>
  object(id(200 + n), 'nav_item', `x_entry_${n}`, {
    label: en(`Entry ${n}`),
    order: n,
    pageId: P(n),
    ...more,
  });

// Blocks. Every node gets an id of its own.
let nodes = 1000;
const node = (type: string, settings: object, more: object = {}): BlockNode => {
  nodes += 1;
  return { id: id(nodes), type, v: 1, settings, ...more } as BlockNode;
};
const text = (languages: unknown, ...children: BlockNode[]) =>
  node('text', { text: languages }, { children });
const blank = (...children: BlockNode[]) => text(en(' '), ...children);
const tabs = (slots: Record<string, BlockNode[]>) =>
  node('tabs', { tabs: Object.keys(slots).map((t) => ({ id: t, label: en(t) })) }, { slots });
const list = (more: object = {}) =>
  node('list', { typeId: ITEM, columns: [{ field: NAME }] }, more);
/** Goes for the clerk: by its role, and by its only column. */
const ofOther = () => list({ roles: [OTHER] });
const ofPay = () => node('list', { typeId: ITEM, columns: [{ field: PAY }] });
const to = (n: number, how: 'openPage' | 'openDrawer' | 'openModal' = 'openPage'): Action => ({
  do: how,
  pageId: P(n),
});
const button = (click?: Action, more: object = {}) =>
  node(
    'button',
    { label: en('Press') },
    { ...(click === undefined ? {} : { on: { click } }), ...more },
  );

const BASE = [
  object(ITEM, 'record_type', 'x_item', {
    name: en('Item'),
    pluralName: en('Items'),
    storage: 'json',
  }),
  field(NAME, 'x_name'),
  field(PAY, 'x_salary'),
  role(BOSS, 'x_boss'),
  role(OTHER, 'x_other'),
  role(SECOND, 'x_second'),
];
const clerkRole = (more: object = {}) => role(CLERK, 'x_clerk', more, { [PAY]: 'hidden' });
const inputOf = (objects: ConfigObject[]): ConfigInput => {
  const known = new Set(objects.map((o) => o.id));
  return {
    layers: [],
    doc: {
      schemaVersion: 2,
      objects: [...BASE, clerkRole(), ...objects].filter(
        (o, i) => i >= BASE.length + 1 || !known.has(o.id),
      ),
    },
    features: ['core'],
  };
};

/** A node as given to somebody who sees it: `roles` is never told. */
const told = ({ roles: _roles, children, slots, ...rest }: BlockNode): BlockNode => ({
  ...rest,
  ...(children === undefined ? {} : { children: children.map(told) }),
  ...(slots === undefined
    ? {}
    : { slots: Object.fromEntries(Object.entries(slots).map(([n, l]) => [n, l.map(told)])) }),
});
const pagesOf = (objects: ConfigObject[]) => objects.filter((o) => o.kind === 'page');
const rootsOf = (pages: readonly ResolvedPage[]) => new Map(pages.map((p) => [p.id, p.root]));

/**
 * What the clerk gets of `objects`, with what holds in every case: no argument is changed, a page
 * that went is named nowhere, the print path still has it (as §5.4 and §5.6 keep it), and the boss
 * gets every page as stored.
 */
function forClerk(objects: ConfigObject[], roles = [CLERK]): ResolvedConfig {
  const input = deepFreeze(inputOf(objects));
  const result = resolveConfig(input, roles, user);
  const left = new Set(result.pages.map((p) => p.id));
  const answer = JSON.stringify(result);
  for (const p of pagesOf(objects)) {
    if (left.has(p.id)) continue;
    for (const word of [p.id, `"${p.key}"`]) expect(answer).not.toContain(word);
    expect(answer).not.toContain(`"${(p.body as { title: { en: string } }).title.en}"`);
  }
  const boss = resolveConfig(input, [BOSS, OTHER], user);
  const stored = pagesOf(objects).filter((p) => !('feature' in p.body));
  expect(rootsOf(boss.pages)).toEqual(
    new Map(stored.map((p) => [p.id, told((p.body as { root: BlockNode }).root)])),
  );
  return result;
}
const keysOf = (r: ResolvedConfig) => r.pages.map((p) => p.key);
const rootOf = (r: ResolvedConfig, n: number) => r.pages.find((p) => p.id === P(n))?.root;
const entriesOf = (r: ResolvedConfig) => r.navigation.map((i) => i.key);

/** Page 1 of `root` is not there for the clerk: no page, no menu entry, no home page. */
const goes = (root: BlockNode, ...more: ConfigObject[]) => {
  const r = forClerk([clerkRole({ homePageId: P(1) }), page(1, root), entry(1), ...more]);
  expect(rootOf(r, 1)).toBeUndefined();
  expect(entriesOf(r)).not.toContain('x_entry_1');
  expect(r.homePageId).toBeUndefined();
  return r;
};
/** Page 1 of `root` is there for the clerk as `seen`. */
const stays = (root: BlockNode, seen: BlockNode = told(root), ...more: ConfigObject[]) => {
  const r = forClerk([clerkRole({ homePageId: P(1) }), page(1, root), entry(1), ...more]);
  // `toStrictEqual`: an `on` that goes is gone, not `undefined`.
  expect(rootOf(r, 1)).toStrictEqual(seen);
  expect(entriesOf(r)).toContain('x_entry_1');
  expect(r.homePageId).toBe(P(1));
  return r;
};
/** Page 9, which only the boss gets. */
const closedPage = () => page(9, list(), { roles: [OTHER] });

describe('a page that lost a block and keeps only layout goes', () => {
  const losses: [string, () => BlockNode][] = [
    ['by a role', ofOther],
    ['by a hidden field', ofPay],
    ['by a button to a page of others', () => button(to(9))],
  ];
  const roots: [string, (...lost: BlockNode[]) => BlockNode][] = [
    ['a blank text', (...lost) => blank(...lost)],
    ['tabs', (...lost) => tabs({ one: lost, two: [] })],
    ['nested layout', (...lost) => blank(tabs({ one: [blank(...lost)], two: [blank()] }), blank())],
  ];
  it.each(
    roots.flatMap(([root, of]) => losses.map(([how, lost]) => [root, how, of, lost] as const)),
  )('the root %s, its block lost %s', (_root, _how, of, lost) => {
    goes(of(lost()), closedPage());
    goes(of(lost(), lost()), closedPage());
  });

  it('every block lost in another way', () => {
    goes(blank(ofOther(), tabs({ one: [ofPay()], two: [button(to(9))] })), closedPage());
  });

  it('a page stored empty stays for everyone', () => {
    for (const root of [blank(), text({}), node('text', {}), tabs({ one: [], two: [] })]) {
      stays(root);
      stays(blank(root));
    }
  });

  it('a text with words is content, in one language only too', () => {
    const seen = (words: BlockNode) => told({ ...words, children: [] });
    for (const languages of [en('Welcome'), { en: '', fr: 'Bonjour' }, { en: ' ', ar: 'أهلا' }]) {
      const root = text(languages, ofOther());
      stays(root, seen(root));
    }
    for (const sign of ['1', '{= 1 + 1 }', '---', '\u{1f600}', 'Hello as no language map']) {
      const root = text(sign === '1' ? { en: sign } : sign, ofPay());
      stays(root, seen(root));
    }
    // At any depth of the setting (docs/DECISIONS.md, TUI10S06b): a word below the language map
    // keeps the page, blanks there do not.
    const deep = text({ en: { more: ['Deep'] } }, ofOther());
    stays(deep, seen(deep));
    goes(text({ en: { more: [' ', { still: '\u200b' }] } }, ofOther()));
    const under = text(en('Below'));
    stays(blank(under, ofOther()), told(blankLike(under)));
  });
  /** The blank root with only `child` left; ids are the business of the caller. */
  function blankLike(child: BlockNode): BlockNode {
    return { id: id(nodes), type: 'text', v: 1, settings: { text: en(' ') }, children: [child] };
  }

  it('a text of blanks only holds no word', () => {
    for (const languages of [
      { en: '' },
      { en: ' \n\t ', fr: '\u00a0\u2003' },
      { en: '\u200b\ufeff\u00ad' },
      {},
    ]) {
      goes(text(languages, ofOther()));
    }
    goes(node('text', {}, { children: [ofOther()] }));
  });

  it('one visible block keeps the page, the emptied tabs beside it as they are', () => {
    const shown = list();
    const emptied = tabs({ one: [ofOther()], two: [ofPay()] });
    const root = blank(shown, emptied);
    stays(root, { ...root, children: [shown, { ...emptied, slots: { one: [], two: [] } }] });
  });

  it('a type that is not in the table is content, as root and below', () => {
    for (const type of ['stack', 'container', 'figure', 'x.unknown', 'constructor', 'toString']) {
      const root = node(type, {}, { children: [ofOther(), ofPay()] });
      stays(root, { ...root, children: [] });
      const holder = node(type, {}, { children: [ofOther()] });
      const above = blank(holder);
      stays(above, { ...above, children: [{ ...holder, children: [] }] });
    }
  });

  it('the home page of the next held role counts', () => {
    const r = forClerk(
      [
        clerkRole({ homePageId: P(1), order: 1 }),
        role(SECOND, 'x_second', { homePageId: P(2), order: 2 }, { [PAY]: 'hidden' }),
        page(1, blank(ofOther())),
        page(2, list()),
      ],
      [CLERK, SECOND],
    );
    expect(r.homePageId).toBe(P(2));
  });

  it('a menu group left without a child goes, one with another child stays', () => {
    const group = (n: number) =>
      object(id(300 + n), 'nav_item', `x_group_${n}`, { label: en(`Group ${n}`), order: 10 + n });
    const r = forClerk([
      page(1, blank(ofOther())),
      page(2, list()),
      group(1),
      group(2),
      entry(1, { parentId: id(301) }),
      entry(2, { parentId: id(302) }),
      object(id(250), 'nav_item', 'x_entry_1b', {
        label: en('Again'),
        order: 1,
        pageId: P(1),
        parentId: id(302),
      }),
    ]);
    expect(r.navigation.map((i) => [i.key, i.children.map((c) => c.key)])).toEqual([
      ['x_group_2', ['x_entry_2']],
    ]);
  });
});

describe('an action to a page the person does not get goes', () => {
  const ACTIONS = ['openPage', 'openDrawer', 'openModal'] as const;
  it.each(ACTIONS)('%s: of a button with the button, of a list alone', (how) => {
    const [press, rows] = [button(to(9, how)), list({ on: { rowClick: to(9, how) } })];
    const root = blank(press, rows);
    const { on: _on, ...bare } = rows;
    stays(root, { ...root, children: [bare] }, closedPage());
    // A page the person does get: both stay.
    stays(blank(button(to(2, how)), list({ on: { rowClick: to(2, how) } })), undefined, open(2));
  });
  const open = (n: number) => page(n, list());

  it.each([
    ['list', 'rowClick'],
    ['list', 'create'],
    ['board', 'cardClick'],
    ['detail', 'edit'],
    ['calendar', 'open'],
    ['calendar', 'create'],
    ['form', 'saved'],
  ])('%s, %s: the event goes, the block and its other events stay', (type, event) => {
    const settings = { typeId: ITEM };
    const other = event === 'cancelled' ? 'saved' : 'cancelled';
    const both = node(type, settings, { on: { [event]: to(9), [other]: to(2) } });
    const root = blank(both);
    stays(
      root,
      { ...root, children: [{ ...both, on: { [other]: to(2) } }] },
      closedPage(),
      open(2),
    );
    const one = node(type, settings, { on: { [event]: to(9) } });
    const { on: _on, ...bare } = one;
    stays(one, bare, closedPage());
  });

  it.each<[string, ConfigObject]>([
    ['a feature', page(9, list(), { feature: 'x.off' })],
    ['its roles', page(9, list(), { roles: [OTHER] })],
    ['the roles of its root', page(9, ofOther())],
    ['a hidden field of its root', page(9, ofPay())],
    ['a hidden field of its title', page(9, list(), { title: { en: `Of ${PAY}` } })],
    ['being left empty', page(9, blank(ofOther(), ofPay()))],
  ])('the page is not there by %s', (_why, target) => {
    const [press, shown] = [button(to(9)), list()];
    const root = blank(press, shown);
    if (!('feature' in target.body)) {
      stays(root, { ...root, children: [shown] }, target);
      goes(blank(button(to(9))), target);
      return;
    }
    // Nobody has a page whose feature is off, the boss neither.
    const input = inputOf([page(1, root), target]);
    for (const held of [CLERK, BOSS]) {
      expect(resolveConfig(input, [held], user).pages.map((p) => p.root)).toStrictEqual([
        { ...root, children: [shown] },
      ]);
    }
  });

  it('a button that leads to no page, or has no action, stays', () => {
    const value = { value: 'x' };
    const others: (Action | undefined)[] = [
      { do: 'setVariable', name: 'picked', value },
      { do: 'createRecord', typeId: ITEM, values: { [NAME]: value } },
      { do: 'updateRecord', typeId: ITEM, id: { var: 'page.id' }, values: { [NAME]: value } },
      { do: 'runWorkflow', workflowId: FLOW },
      undefined,
    ];
    for (const action of others) {
      const press = button(action);
      const root = blank(press, ofOther());
      const vars = [{ name: 'picked', type: 'text' }];
      const r = forClerk([page(1, root, { vars })]);
      expect(rootOf(r, 1)).toStrictEqual({ ...root, children: [press] });
    }
    stays(blank(button(undefined, { on: {} })));
  });

  it('a button loses another event alone, and keeps its click', () => {
    const press = button(undefined, { on: { click: to(2), held: to(9) } });
    const root = blank(press);
    stays(root, { ...root, children: [{ ...press, on: { click: to(2) } }] }, closedPage(), open(2));
    // Without a click it never was a way, so it stays, as a button stored without an action does.
    const odd = button(undefined, { on: { held: to(9) } });
    const { on: _on, ...bare } = odd;
    stays(odd, bare, closedPage());
  });

  it('a button goes as the root, in a slot, and with everything under it', () => {
    goes(button(to(9)), closedPage());
    goes(button(to(9), { children: [list(), blank(list())] }), closedPage());
    goes(tabs({ one: [button(to(9), { slots: { more: [list()] } })] }), closedPage());
    const [press, shown] = [button(to(9), { children: [list()] }), list()];
    const root = tabs({ one: [press, shown], two: [button(to(9))] });
    stays(root, { ...root, slots: { one: [shown], two: [] } }, closedPage());
  });

  it('a chain of three goes to its start; a page beside it stays', () => {
    const r = forClerk([
      page(1, blank(button(to(2)))),
      page(2, tabs({ one: [button(to(3))] })),
      page(3, blank(ofOther())),
      page(4, blank(button(to(1)), button(to(5)))),
      page(5, list({ on: { rowClick: to(3), create: to(4) } })),
      ...[1, 2, 3, 4, 5].map((n) => entry(n)),
    ]);
    expect(keysOf(r)).toEqual(['x_page_4', 'x_page_5']);
    expect(entriesOf(r)).toEqual(['x_entry_4', 'x_entry_5']);
    expect(rootOf(r, 4)?.children?.map((n) => n.on)).toEqual([{ click: to(5) }]);
    expect(rootOf(r, 5)?.on).toEqual({ create: to(4) });
  });

  it('two pages that lead to each other stay, and a page that leads to itself', () => {
    const r = forClerk([
      page(1, blank(button(to(2)), ofOther())),
      page(2, blank(button(to(1)), ofPay())),
      page(3, blank(button(to(3)), ofPay())),
    ]);
    expect(keysOf(r)).toEqual(['x_page_1', 'x_page_2', 'x_page_3']);
    for (const n of [1, 2, 3]) expect(rootOf(r, n)?.children).toHaveLength(1);
  });
});

describe('a print button to a template the person does not get goes', () => {
  /** A print button for the template on page `n`, or for every template of the person. */
  const print = (n?: number, more: object = {}) =>
    node(
      'print.button',
      {
        typeId: ITEM,
        recordId: { var: 'page.id' },
        ...(n === undefined ? {} : { templatePageId: P(n) }),
        label: en(`Print sheet ${n ?? 'any'}`),
      },
      more,
    );
  const sheet = (more: object = {}) =>
    node(
      'print.document',
      { typeId: ITEM },
      { slots: { header: [], body: [], footer: [] }, ...more },
    );
  const overPay = {
    visibleWhen: { v: 1, root: { op: 'gt', left: { field: PAY }, right: { value: 0 } } },
  };

  it.each<[string, ConfigObject]>([
    ['its roles', page(9, sheet(), { roles: [OTHER] })],
    ['the roles of its root', page(9, sheet({ roles: [OTHER] }))],
    [
      'its roles, a hidden field in its title beside',
      page(9, sheet(), { roles: [OTHER], title: { en: '{= x_salary }' } }),
    ],
  ])('the template is not theirs by %s', (_why, target) => {
    const [press, shown] = [print(9), list()];
    const root = blank(press, shown);
    const r = stays(root, { ...root, children: [shown] }, target);
    for (const word of [P(9), press.id, 'Print sheet'])
      expect(JSON.stringify(r)).not.toContain(word);
    // As the only content of its page, as the root, in a slot, and with everything under it.
    goes(blank(print(9)), target);
    goes(print(9), target);
    goes(
      tabs({
        one: [print(9, { children: [list()] })],
        two: [print(9, { slots: { more: [list()] } })],
      }),
      target,
    );
  });

  it('nobody has a template whose feature is off, or a page that is not there', () => {
    const shown = list();
    const root = blank(print(9), print(8), shown);
    const input = deepFreeze(inputOf([page(1, root), page(9, sheet(), { feature: 'x.off' })]));
    for (const held of [CLERK, BOSS]) {
      const r = resolveConfig(input, [held], user);
      expect(r.pages.map((p) => p.root)).toStrictEqual([{ ...root, children: [shown] }]);
      expect(pagesAsStored(r).map((p) => p.root)).toStrictEqual([root]);
    }
  });

  it.each<[string, ConfigObject]>([
    ['a hidden field of its title', page(9, sheet(), { title: { en: 'Of {= x_salary }' } })],
    ['a hidden field of its root', page(9, sheet(overPay))],
    ['being left empty', page(9, blank(ofOther(), ofPay()))],
  ])('one that is off the screen by %s alone stays, and is still printed', (_why, target) => {
    const root = blank(print(9));
    const objects = [page(1, root), target, page(2, blank(button(to(9)), list()))];
    // Not `forClerk`: the button names a page that is not there, which is the point here.
    const r = resolveConfig(deepFreeze(inputOf(objects)), [CLERK], user);
    expect(rootOf(r, 1)).toStrictEqual(root);
    // The page itself is not there, and no button leads to it on the screen.
    expect(rootOf(r, 9)).toBeUndefined();
    expect(rootOf(r, 2)?.children).toHaveLength(1);
    expect(pagesAsStored(r).map((p) => p.id)).toContain(P(9));
  });

  it('without the setting it stays, and with one that names nothing', () => {
    stays(blank(print()), undefined, closedPage());
    for (const templatePageId of [null, 9, [P(9)], { pageId: P(9) }]) {
      stays(blank(node('print.button', { typeId: ITEM, templatePageId })), undefined);
    }
    // Another block with a setting of that name is no print button.
    stays(node('constructor', { templatePageId: 'x' }));
  });

  it('is as stored for whoever gets the template, and one that prints it beside it stays', () => {
    const root = blank(print(9), print(8), print());
    const objects = [page(1, root), page(9, sheet(), { roles: [OTHER] }), page(8, sheet())];
    const r = forClerk(objects);
    expect(rootOf(r, 1)).toStrictEqual({ ...root, children: root.children?.slice(1) });
    // `forClerk` holds the boss's page against the stored one.
    expect(pagesAsStored(r).find((p) => p.id === P(1))?.root).toStrictEqual(root);
  });

  it('a page left without its print button closes the ways to it', () => {
    const objects = [
      page(1, blank(button(to(2)))),
      page(2, tabs({ one: [print(9)] })),
      page(3, blank(button(to(2)), print(1))),
      closedPage(),
      ...[1, 2, 3].map((n) => entry(n)),
    ];
    const r = resolveConfig(deepFreeze(inputOf(objects)), [CLERK], user);
    // Page 1 goes last, yet the print button to it stays: printing still knows it.
    expect(keysOf(r)).toEqual(['x_page_3']);
    expect(entriesOf(r)).toEqual(['x_entry_3']);
    expect(rootOf(r, 3)?.children?.map((n) => n.type)).toEqual(['print.button']);
  });

  it('is there exactly when the page is one of the pages as stored', () => {
    const targets = [
      page(2, sheet()),
      page(3, sheet(), { roles: [OTHER] }),
      page(4, sheet({ roles: [CLERK, OTHER] })),
      page(5, sheet(overPay)),
      page(6, sheet(overPay), { roles: [SECOND] }),
      page(7, sheet(), { feature: 'x.off' }),
      page(8, ofOther()),
    ];
    const root = text(en('Prints'), ...[2, 3, 4, 5, 6, 7, 8].map((n) => print(n)));
    const input = deepFreeze(inputOf([page(1, root), ...targets]));
    const seen = new Set<string>();
    for (const held of [[CLERK], [SECOND], [BOSS], [BOSS, OTHER], [CLERK, OTHER], []]) {
      const r = resolveConfig(input, held, user);
      const stored = new Set(pagesAsStored(r).map((p) => p.id));
      const offered = rootOf(r, 1)?.children?.map((n) => n.settings.templatePageId);
      expect(offered).toEqual([2, 3, 4, 5, 6, 7, 8].map(P).filter((n) => stored.has(n)));
      seen.add(String(offered));
    }
    expect(seen.size).toBeGreaterThan(3);
  });
});

describe('the pages as stored, for the print path', () => {
  const root = () => blank(button(to(9)), list({ on: { rowClick: to(9) } }));
  it('hold the button, the action and the emptied page, with a hidden field and without', () => {
    const emptied = blank(ofOther());
    const [first, second] = [root(), blank(button(to(9)))];
    const objects = [page(1, first), page(2, second), page(3, emptied), closedPage()];
    const input = inputOf(objects);
    // The clerk has a hidden field; the second role, by the same roles of blocks, has none.
    for (const held of [CLERK, SECOND]) {
      const r = resolveConfig(input, [held], user);
      expect(keysOf(r)).toEqual(['x_page_1']);
      expect(rootOf(r, 1)?.children).toHaveLength(1);
      expect(pagesAsStored(r).map((p) => p.root)).toEqual([
        first,
        second,
        { ...emptied, children: [] },
      ]);
    }
  });

  it('hold the slot of a tab that went and the print button, the same objects', () => {
    const press = node('print.button', { typeId: ITEM, templatePageId: P(9) });
    const block = node(
      'tabs',
      {
        tabs: [
          { id: 'one', label: en('{= x_salary }') },
          { id: 'two', label: en('Two') },
        ],
      },
      { slots: { one: [list()], two: [press] } },
    );
    for (const held of [CLERK, SECOND]) {
      const r = resolveConfig(inputOf([page(1, blank(block, list())), closedPage()]), [held], user);
      expect(rootOf(r, 1)?.children?.[0]?.slots).toStrictEqual(
        held === CLERK ? { two: [] } : { one: block.slots?.one, two: [] },
      );
      expect(pagesAsStored(r)[0]?.root.children?.[0]).toStrictEqual(block);
    }
  });
});

describe('closePages', () => {
  const given = (n: number, root: BlockNode): ResolvedPage => ({
    id: P(n),
    key: `x_page_${n}`,
    title: en('Page'),
    params: [],
    vars: [],
    root,
  });
  it('gives an untouched page, and every untouched part of a changed one, as the same object', () => {
    const [untouched, shown] = [given(1, blank(button(to(2)))), tabs({ one: [list()] })];
    const changed = given(2, blank(button(to(9)), shown));
    const pages = deepFreeze([
      { page: untouched, lost: true },
      { page: changed, lost: false },
    ]);
    const [first, second] = closePages(pages);
    expect(first).toBe(untouched);
    expect(second).toStrictEqual({ ...changed, root: { ...changed.root, children: [shown] } });
    expect(second?.root.children?.[0]).toBe(shown);
  });
  it('asks for the page of a print button among those it is given, and changes nothing else', () => {
    const print = (n: number) => node('print.button', { templatePageId: P(n) });
    const both = given(1, blank(print(8), print(9)));
    const [kept] = closePages(deepFreeze([{ page: both, lost: false }]), new Set([P(8)]));
    expect(kept?.root.children?.[0]).toBe(both.root.children?.[0]);
    expect(kept?.root.children).toHaveLength(1);
    const all = [{ page: both, lost: false }];
    expect(closePages(all, new Set([P(8), P(9)]))[0]).toBe(both);
    expect(closePages(all, new Set())).toEqual([]);
  });
  it('counts a loss only where there was one', () => {
    const page1 = given(1, blank());
    expect(closePages([{ page: page1, lost: false }])).toEqual([page1]);
    expect(closePages([{ page: page1, lost: true }])).toEqual([]);
    expect(closePages([])).toEqual([]);
  });
  it('takes a long chain, a deep page and slots of any name', () => {
    const length = 20_000;
    const chain = Array.from({ length }, (_, i) => ({
      page: given(1000 + i, i === 0 ? blank() : blank(button(to(1000 + i - 1)))),
      lost: i === 0,
    }));
    expect(closePages(chain)).toEqual([]);
    expect(closePages([...chain].reverse())).toEqual([]);
    let deep = blank(button(to(9)));
    for (let i = 0; i < length; i += 1) deep = blank(deep);
    expect(closePages([{ page: given(1, deep), lost: false }])).toEqual([]);
    const slots = JSON.parse('{"__proto__":[]}') as Record<string, BlockNode[]>;
    slots.x = [button(to(9))];
    const root = { ...tabs({}), slots };
    const [left] = closePages([{ page: given(1, blank(root, list())), lost: false }]);
    expect(Object.keys(left?.root.children?.[0]?.slots ?? {})).toEqual(['__proto__', 'x']);
  });
});

// ---------- the whole, against a slow model ----------

type Kind =
  | ('blank' | 'words' | 'tabs' | 'list' | 'other' | 'pay' | 'button' | 'rows')
  /** Tabs of which a hidden field takes the first, or every one; a print button to `target`. */
  | ('payTab' | 'payTabs' | 'print');
interface Shape {
  kind: Kind;
  /** The page the button, the rows or the print lead to; the last ones are no page of the stack. */
  target: number;
  under: Shape[];
}
const PAGES = 5;
const shape = fc.letrec<{ node: Shape }>((tie) => ({
  node: fc.record({
    kind: fc.constantFrom<Kind>(
      ...(['blank', 'blank', 'tabs', 'tabs', 'words', 'list', 'other', 'pay'] as const),
      ...(['button', 'button', 'button', 'rows'] as const),
      ...(['payTab', 'payTab', 'payTabs', 'print', 'print'] as const),
    ),
    target: fc.nat({ max: PAGES }),
    under: fc.oneof(
      { maxDepth: 3, withCrossShrink: true },
      fc.constant([]),
      fc.array(tie('node'), { maxLength: 3 }),
    ),
  }),
})).node;

const builtOf = (s: Shape): BlockNode => {
  const under = s.under.map(builtOf);
  switch (s.kind) {
    case 'blank':
      return blank(...under);
    case 'words':
      return text(en('Words'), ...under);
    case 'tabs':
      return tabs({ one: under.slice(0, 1), two: under.slice(1) });
    case 'list':
      return list({ children: under });
    case 'other':
      return list({ roles: [OTHER], children: under });
    case 'pay':
      return { ...ofPay(), children: under };
    case 'button':
      return button(to(s.target), { children: under });
    case 'rows':
      return list({ on: { rowClick: to(s.target) }, children: under });
    case 'payTab':
    case 'payTabs': {
      const block = tabs({ one: under.slice(0, 1), two: under.slice(1) });
      const paid = (tab: string) => ({ id: tab, label: en('Pay {= x_salary }') });
      const second = s.kind === 'payTab' ? { id: 'two', label: en('two') } : paid('two');
      return { ...block, settings: { tabs: [paid('one'), second] } };
    }
    case 'print':
      return node('print.button', { templatePageId: P(s.target) }, { children: under });
  }
};
/** What the clerk sees of a node: null, or its kind (`plain`: rows that lead nowhere). */
type Seen = [kind: string, under: Seen[]];
/**
 * The rules as §5.6 and §5.9 say them, each time over all pages from the start. A page is printed
 * when the clerk has it by its roles and those of its root, whatever else goes.
 */
function model(roots: (Shape | undefined)[]): (Seen | null)[] {
  const left = roots.map((r) => r !== undefined);
  const printed = roots.map((r) => r !== undefined && r.kind !== 'other');
  const seen = (s: Shape, lost: { any: boolean }): Seen | null => {
    const leads = left[s.target] === true;
    if (
      ['other', 'pay', 'payTabs'].includes(s.kind) ||
      (s.kind === 'button' && !leads) ||
      (s.kind === 'print' && printed[s.target] !== true)
    ) {
      lost.any = true;
      return null;
    }
    if (s.kind === 'payTab') {
      // The first block stands in the slot of the tab that goes.
      if (s.under.length > 0) lost.any = true;
      return [
        'tab',
        s.under
          .slice(1)
          .map((u) => seen(u, lost))
          .filter((u) => u !== null),
      ];
    }
    const under = s.under.map((u) => seen(u, lost)).filter((u) => u !== null);
    return [s.kind === 'rows' && !leads ? 'plain' : s.kind, under];
  };
  const shows = ([kind, under]: Seen): boolean =>
    !['blank', 'tabs', 'tab'].includes(kind) || under.some(shows);
  for (;;) {
    const now = roots.map((r, i): Seen | null => {
      if (r === undefined || !left[i]) return null;
      const lost = { any: false };
      const root = seen(r, lost);
      return root === null || (lost.any && !shows(root)) ? null : root;
    });
    if (now.every((n, i) => (n !== null) === left[i])) return now;
    now.forEach((n, i) => {
      left[i] = n !== null;
    });
  }
}
/** A given node in the words of the model. */
const seenOf = (n: BlockNode): Seen => {
  const under = [...(n.children ?? []), ...Object.values(n.slots ?? {}).flat()].map(seenOf);
  const settings = n.settings as { text?: { en: string }; tabs?: unknown[] };
  if (n.type === 'text') return [settings.text?.en === ' ' ? 'blank' : 'words', under];
  if (n.type === 'print.button') return ['print', under];
  // A slot stands for each tab that is left, and for no other.
  if (n.type === 'tabs') {
    expect(Object.keys(n.slots ?? {})).toHaveLength(settings.tabs?.length ?? 0);
    return [settings.tabs?.length === 1 ? 'tab' : 'tabs', under];
  }
  if (n.type !== 'list') return [n.type, under];
  return [n.on === undefined ? 'list' : 'rows', under];
};

describe('any stack', () => {
  it('gives what the rules say, in any order of the objects, and changes no argument', async () => {
    let [gone, kept] = [0, 0];
    /** What was left of the tabs that lost one, and of the print buttons, in the pages given. */
    const [cut, printed] = [{ n: 0 }, { n: 0 }];
    await fc.assert(
      fc.property(
        fc.array(fc.record({ root: shape, open: fc.boolean() }), {
          minLength: 1,
          maxLength: PAGES,
        }),
        // A number for each object: sorted by them, the objects stand in another order.
        fc.array(fc.nat(), { minLength: 20, maxLength: 20 }),
        (pages, places) => {
          const objects = pages.flatMap(({ root, open }, n) => [
            page(n, builtOf(root), open || n === 0 ? {} : { roles: [OTHER] }),
            entry(n),
          ]);
          const input = deepFreeze(inputOf(objects));
          const r = resolveConfig(input, [CLERK], user);
          const expected = model(
            pages.map(({ root, open }, n) => (open || n === 0 ? root : undefined)),
          );
          const plain = JSON.stringify(expected).replaceAll('"plain"', '"list"');
          expect(
            pages.map((_, n) => {
              const root = rootOf(r, n);
              return root === undefined ? null : seenOf(root);
            }),
          ).toEqual(JSON.parse(plain));
          expect(entriesOf(r)).toEqual(
            pages.flatMap((_, n) => (expected[n] === null ? [] : [`x_entry_${n}`])),
          );
          gone += expected.filter((e, n) => e === null && (pages[n]?.open || n === 0)).length;
          kept += expected.filter((e) => e !== null).length;
          cut.n += plain.split('["tab",').length - 1;
          printed.n += plain.split('["print",').length - 1;
          const doc = input.doc as { schemaVersion: number; objects: ConfigObject[] };
          const mixed = doc.objects
            .map((o, i) => [places[i] ?? 0, o] as const)
            .sort(([a], [b]) => a - b)
            .map(([, o]) => o);
          expect(
            resolveConfig({ ...input, doc: { ...doc, objects: mixed } }, [CLERK], user),
          ).toStrictEqual(r);
        },
      ),
      { numRuns: 400, seed: 20261224 },
    );
    // The stacks made are no idle ones.
    expect(gone).toBeGreaterThan(100);
    expect(kept).toBeGreaterThan(100);
    expect(cut.n).toBeGreaterThan(50);
    expect(printed.n).toBeGreaterThan(50);
  });
});
