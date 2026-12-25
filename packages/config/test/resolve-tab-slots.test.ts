// The slot of a tab goes with the tab (configuration.md §5.9, second exception, step TUI10S06d; the
// data is `slots` in `src/setting-ties.ts`): when a hidden field takes an element of the list
// `tabs`, the blocks of the slot its `id` names are not sent, unless a tab that stays has the same
// id. When every tab goes the block goes. The page has then lost those blocks, so §5.6 decides
// about it. Who may read the field gets the page as stored, and so does the print path.
import { describe, expect, it } from 'vitest';
import {
  type BlockNode,
  ConfigFormatError,
  type ConfigInput,
  type ConfigObject,
  type ResolvedConfig,
  resolveConfig,
} from '../src/index.ts';
import { pagesAsStored } from '../src/resolve.ts';
import { deepFreeze } from './gen.ts';

const id = (n: number): string => `0190f524-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ITEM = id(1);
const [NAME, PAY] = [id(10), id(11)];
/** The clerk, from whom the pay is hidden; the boss, who holds `OTHER` too. */
const [CLERK, BOSS, OTHER] = [id(20), id(21), id(22)];
const [PAGE, ENTRY] = [id(30), id(31)];
const user = { id: id(99) };
const allow = { allow: true };
const all = { read: allow, create: allow, update: allow, delete: allow };
const en = (text: string) => ({ en: text });

const object = (n: string, kind: string, key: string, body: object): ConfigObject =>
  ({ id: n, kind, key, rev: 1, body }) as ConfigObject;
const role = (n: string, key: string, fields: object): ConfigObject =>
  object(n, 'role', key, {
    name: en(key),
    grants: {},
    rules: { [ITEM]: { ...all, fields } },
    homePageId: PAGE,
  });
const field = (n: string, key: string): ConfigObject =>
  object(n, 'field', key, { typeId: ITEM, name: en(key), order: 1, type: 'number' });
const inputOf = (root: BlockNode): ConfigInput => ({
  layers: [],
  doc: {
    schemaVersion: 2,
    objects: [
      object(ITEM, 'record_type', 'x_item', {
        name: en('Item'),
        pluralName: en('Items'),
        storage: 'json',
      }),
      field(NAME, 'x_name'),
      field(PAY, 'x_salary'),
      role(CLERK, 'x_clerk', { [PAY]: 'hidden' }),
      role(BOSS, 'x_boss', {}),
      role(OTHER, 'x_other', {}),
      object(PAGE, 'page', 'x_page', {
        title: en('The page'),
        params: [],
        vars: [{ name: 'tab', type: 'text' }],
        root,
      }),
      object(ENTRY, 'nav_item', 'x_entry', { label: en('Go'), order: 1, pageId: PAGE }),
    ],
  },
  features: ['core'],
});

let nodes = 1000;
const node = (type: string, settings: object, more: object = {}): BlockNode => {
  nodes += 1;
  return { id: id(nodes), type, v: 1, settings, ...more } as BlockNode;
};
const text = (words: string, ...children: BlockNode[]) =>
  node('text', { text: en(words) }, children.length === 0 ? {} : { children });
const list = (more: object = {}) =>
  node('list', { typeId: ITEM, columns: [{ field: NAME }] }, more);
type Tab = Record<string, unknown>;
/** A tab the clerk gets, with a formula over a field they see, and one that goes. */
const open = (tab: string): Tab => ({ id: tab, label: en(`Open ${tab} {= x_name }`) });
const pay = (tab: string): Tab => ({ id: tab, label: en(`Pay ${tab} {= x_salary }`) });
const tabs = (list: unknown[], slots?: Record<string, BlockNode[]>) =>
  node('tabs', { tabs: list, variable: 'tab' }, slots === undefined ? {} : { slots });
/** `block` with these tabs and only the slots of these names left. */
const left = (block: BlockNode, list: unknown[], ...names: string[]): BlockNode => ({
  ...block,
  settings: { ...block.settings, tabs: list },
  slots: Object.fromEntries(
    Object.entries(block.slots ?? {}).filter(([name]) => names.includes(name)),
  ),
});

/** Every node id under `root`. */
const idsOf = (root: BlockNode): string[] =>
  [...JSON.stringify(root).matchAll(/"id":"([0-9a-f-]{36})","type"/g)].map((m) => m[1] as string);
/** The roots given are `roots`, to the letter as JSON: `toStrictEqual` trips over a slot `constructor`. */
const same = (given: readonly { root: BlockNode }[], roots: BlockNode[]) => {
  expect(given.map((p) => p.root)).toEqual(roots);
  expect(JSON.stringify(given.map((p) => p.root))).toBe(JSON.stringify(roots));
};
/** What the clerk gets for `root`, with what holds in every case. */
function forClerk(root: BlockNode): ResolvedConfig {
  const input = deepFreeze(inputOf(root));
  const boss = resolveConfig(input, [BOSS, OTHER], user);
  same(boss.pages, [root]);
  expect(boss.homePageId).toBe(PAGE);
  const clerk = resolveConfig(input, [CLERK], user);
  same(pagesAsStored(clerk), [root]);
  expect(JSON.stringify(clerk)).not.toContain('x_salary');
  return clerk;
}
/** The clerk gets `seen`, and of no node that is not in it the id or a word anywhere. */
function gives(root: BlockNode, seen: BlockNode, ...words: string[]): void {
  const clerk = forClerk(root);
  same(clerk.pages, [seen]);
  expect(clerk.homePageId).toBe(PAGE);
  expect(clerk.navigation).toHaveLength(1);
  const [answer, kept] = [JSON.stringify(clerk), new Set(idsOf(seen))];
  for (const gone of idsOf(root).filter((n) => !kept.has(n))) expect(answer).not.toContain(gone);
  for (const word of words) expect(answer).not.toContain(word);
}
/** The page is not there for the clerk: no page, no menu entry, no home page. */
function goes(root: BlockNode): void {
  const clerk = forClerk(root);
  expect(clerk.pages).toEqual([]);
  expect(clerk.navigation).toEqual([]);
  expect(clerk.homePageId).toBeUndefined();
  for (const gone of idsOf(root)) expect(JSON.stringify(clerk)).not.toContain(gone);
}

describe('the slot of a tab that a hidden field took goes with it', () => {
  it('one of two: its blocks at any depth, and nothing of the other', () => {
    const [stays, went] = [
      list(),
      text('Words of pay', list(), tabs([open('a')], { a: [list()] })),
    ];
    const block = tabs([open('one'), pay('two')], { one: [stays], two: [went, list()] });
    const seen = left(block, [open('one')], 'one');
    gives(block, seen, 'Words of pay', '"two"');
    // The same as a child, in a slot of tabs that stay, and beside the first of them.
    const [beside, root] = [list(), text('Top', block)];
    const page = { ...root, children: [block, beside] };
    gives(page, { ...page, children: [seen, beside] }, 'Words of pay');
    const around = tabs([open('x')], { x: [block] });
    gives(around, { ...around, slots: { x: [seen] } }, 'Words of pay');
  });

  it('by the id of the field in the label, and by any other member of the tab', () => {
    const byId = { id: 'two', label: en(`Of ${PAY}`) };
    const byMember = { id: 'three', label: en('Three'), field: PAY };
    const block = tabs([open('one'), byId, byMember], { one: [list()], two: [list()], three: [] });
    gives(block, left(block, [open('one')], 'one'));
  });

  it('every tab: the block goes, as the root with its page, as a child alone', () => {
    const block = () => tabs([pay('one'), pay('two')], { one: [list()], two: [list()], other: [] });
    goes(block());
    goes(text(' ', block()));
    const [beside, went] = [list(), block()];
    const root = text('Top', went, beside);
    gives(root, { ...root, children: [beside] });
    // Also when no slot is stored, or an empty one.
    for (const bare of [tabs([pay('one')]), tabs([pay('one')], {}), tabs([pay('a')], { a: [] })]) {
      const page = text('Top', bare);
      gives(page, { ...page, children: [] });
      goes(text(' ', bare));
    }
  });

  it('a list of tabs stored empty stays, with the slots it has', () => {
    const block = tabs([], { one: [list()] });
    gives(block, block);
    const bare = text('Top', tabs([]));
    gives(bare, bare);
  });

  it('a page that kept nothing else to see goes: the slot held layout only, or tabs of its own', () => {
    for (const held of [
      text(' '),
      list(),
      tabs([open('a')], { a: [] }),
      tabs([open('a')], { a: [list()] }),
    ]) {
      goes(tabs([open('one'), pay('two')], { one: [], two: [held] }));
      goes(text('', tabs([open('one'), pay('two')], { one: [text('')], two: [held] })));
    }
  });

  it('a slot that held nothing is no loss: the page stays, though it has nothing to see', () => {
    const block = tabs([open('one'), pay('two')], { one: [], two: [] });
    gives(block, left(block, [open('one')], 'one'));
    const bare = tabs([open('one'), pay('two')], { one: [] });
    gives(bare, left(bare, [open('one')], 'one'));
  });

  it('the page stays by what another tab, or a place beside the tabs, shows', () => {
    const block = tabs([pay('one'), open('two')], { one: [list()], two: [list()] });
    const root = text('', block);
    gives(root, { ...root, children: [left(block, [open('two')], 'two')] });
    const emptied = tabs([pay('one'), open('two')], { one: [list()], two: [] });
    const beside = list();
    const page = text('', emptied, beside);
    gives(page, { ...page, children: [left(emptied, [open('two')], 'two'), beside] });
  });

  it('a block of the same kind elsewhere on the page is another node and stays', () => {
    const settings = { typeId: ITEM, columns: [{ field: NAME }], title: en('Same') };
    const [inSlot, beside] = [node('list', settings), node('list', settings)];
    const block = tabs([open('one'), pay('two')], { one: [], two: [inSlot] });
    const root = text('', block, beside);
    gives(root, { ...root, children: [left(block, [open('one')], 'one'), beside] });
  });
});

describe('a slot stays', () => {
  it('when a tab that stays has the same id, before or after the one that went', () => {
    for (const list_ of [
      [pay('one'), open('one')],
      [open('one'), pay('one')],
      [pay('one'), open('one'), pay('one')],
    ]) {
      const block = tabs([...list_, pay('two')], { one: [list()], two: [list()] });
      gives(block, left(block, [open('one')], 'one'));
    }
    // Two of one id that both go take it.
    const both = tabs([pay('one'), pay('one'), open('two')], { one: [list()], two: [list()] });
    gives(both, left(both, [open('two')], 'two'));
  });

  it('when no stored tab names it, with a tab that goes beside it', () => {
    const block = tabs([open('one'), pay('two')], {
      one: [list()],
      two: [list()],
      loose: [list()],
      twoB: [list()],
    });
    gives(block, left(block, [open('one')], 'one', 'loose', 'twoB'));
  });

  it('when a tab that goes has no slot, no id, or an id that is no text', () => {
    const block = tabs(
      [open('one'), pay('none'), { label: en('{= x_salary }') }, { ...pay('x'), id: 7 }, PAY],
      { one: [list()], undefined: [list()] },
    );
    gives(block, left(block, [open('one')], 'one', 'undefined'));
  });

  it('when its tab stays: a plain text, a formula over a field the clerk sees, a part of it cut', () => {
    const plain = { id: 'one', label: en('My x_salary, plain words') };
    const block = tabs([plain, open('two'), { id: 'three', label: en('Three') }], {
      one: [list()],
      two: [list()],
      three: [],
    });
    const input = inputOf(block);
    const page = resolveConfig(input, [CLERK], user).pages.find((p) => p.id === PAGE);
    expect(page?.root).toStrictEqual(block);
    const cut = tabs([{ ...open('one'), more: [PAY, 'kept'] }], { one: [list()] });
    gives(cut, left(cut, [{ ...open('one'), more: ['kept'] }], 'one'));
  });

  it('in a block of any other type with a member `tabs` and slots', () => {
    for (const type of ['stack', 'constructor', 'toString', 'x.tabs']) {
      const block = { ...tabs([open('one'), pay('two')], { one: [list()], two: [list()] }), type };
      gives(block, left(block, [open('one')], 'one', 'two'));
    }
  });

  it('when it is named as a member of `Object`, unless its own tab goes', () => {
    for (const name of ['constructor', 'toString', 'valueOf']) {
      const block = tabs([open('one'), pay('two'), open(name)], {
        one: [list()],
        two: [list()],
        [name]: [list()],
      });
      gives(block, left(block, [open('one'), open(name)], 'one', name));
      const gone = tabs([open('one'), pay(name)], { one: [list()], [name]: [list()] });
      gives(gone, left(gone, [open('one')], 'one'));
      // A tab of that name without a slot takes nothing.
      const none = tabs([open('one'), pay(name)], { one: [list()] });
      gives(none, left(none, [open('one')], 'one'));
    }
    // No document holds a slot named so; a tab may, as the settings of a block are not read.
    const slots = JSON.parse('{"__proto__":[]}') as Record<string, BlockNode[]>;
    expect(() => resolveConfig(inputOf(tabs([], slots)), [CLERK], user)).toThrow(ConfigFormatError);
    const odd = tabs([open('one'), pay('__proto__')], { one: [list()] });
    gives(odd, left(odd, [open('one')], 'one'));
  });
});

describe('what stands around the tabs', () => {
  it('the variable stays, and an action that sets it to the tab that went', () => {
    const click = { do: 'setVariable', name: 'tab', value: { value: 'two' } };
    const press = node('button', { label: en('Second') }, { on: { click } });
    const block = tabs([open('one'), pay('two')], { one: [list()], two: [list()] });
    const root = text('Top', press, block);
    gives(root, { ...root, children: [press, left(block, [open('one')], 'one')] });
  });

  it('a block of another role, in the slot that goes and in the one that stays', () => {
    const ofOther = () => list({ roles: [OTHER] });
    const root = tabs([open('one'), pay('two')], { one: [ofOther()], two: [ofOther()] });
    const clerk = resolveConfig(deepFreeze(inputOf(root)), [CLERK], user);
    expect(clerk.pages).toEqual([]);
    expect(JSON.stringify(clerk)).not.toContain(PAGE);
  });
});
