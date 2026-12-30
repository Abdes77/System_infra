// `applyPersonalNav`, `applyPersonalPage` (docs/design/part-47.md section 5; track TUP1S02;
// Q47.102, Q47.103, Q47.111): the user's layout over what the role gives, and `placesOf`, the one
// reading of the containers. Every input is frozen: whatever writes into it throws.
import { describe, expect, it } from 'vitest';
import {
  applyPersonalNav,
  applyPersonalPage,
  type BlockNode,
  type PersonalLayout,
  type PersonalOwn,
  type ResolvedNavItem,
  type ResolvedPage,
} from '../src/index.ts';
import { placesOf } from '../src/personal/places.ts';
import { deepFreeze } from './gen.ts';
import {
  block,
  blockOf,
  blocks,
  board,
  cardsOf,
  childrenOf,
  columnsOf,
  detail,
  form,
  item,
  items,
  list,
  menuText,
  NO_LAYOUT,
  NOTHING_OWN,
  OTHER_TYPE,
  ownFields,
  ownPages,
  page,
  said,
  sectionsOf,
  TYPE,
  tabs,
  tabsOf,
} from './personal-support.ts';

const nav = (menu: ResolvedNavItem[], layout: PersonalLayout, own: PersonalOwn = NOTHING_OWN) =>
  applyPersonalNav(deepFreeze(menu), deepFreeze(layout), deepFreeze(own));
const lay = (on: ResolvedPage, layout: PersonalLayout, own: PersonalOwn = NOTHING_OWN) =>
  applyPersonalPage(deepFreeze(on), deepFreeze(layout), deepFreeze(own));
const numbered = (name: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${name}${i + 1}`);

describe('the menu', () => {
  it('nav 1: an empty layout gives the very same object', () => {
    const menu = items('a', 'b');
    expect(nav(menu, NO_LAYOUT)).toBe(menu);
    // Nor does a layout make a copy that says what is there already, or speaks of what is gone.
    expect(nav(menu, { root: said(['a', 'b']), gone: said(['x'], ['a']) })).toBe(menu);
  });

  it('nav 2: the order of the user, at the top and in a group', () => {
    const menu = [item('a'), item('g', items('c', 'd', 'e')), item('b')];
    const layout = { root: said(['b', 'g', 'a']), g: said(['e', 'c', 'd']) };
    const laid = nav(menu, layout);
    expect(menuText(laid)).toBe('b g(e c d) a');
    expect(laid[0]).toBe(menu[2]);
    expect(laid[1]).toEqual({ ...menu[1], children: laid[1]?.children });
  });

  it('nav 3: what is hidden is left out, with or without a place', () => {
    const menu = [item('a'), item('g', items('c', 'd')), item('b')];
    expect(menuText(nav(menu, { root: said(['b', 'a', 'g'], ['a']), g: said([], ['c']) }))).toBe(
      'b g(d)',
    );
    expect(nav(items('a'), { root: said([], ['a']) })).toEqual([]);
  });

  it('nav 4: a new item stands behind its predecessor, wherever the user put that', () => {
    const layout = { root: said(['c', 'a', 'b']) };
    expect(menuText(nav(items('a', 'new', 'b', 'c'), layout))).toBe('c a new b');
    expect(menuText(nav(items('a', 'b', 'c', 'new'), layout))).toBe('c new a b');
    // Behind a hidden one it is visible all the same.
    expect(menuText(nav(items('a', 'new', 'b'), { root: said(['b', 'a'], ['a']) }))).toBe('b new');
  });

  it('nav 5: a new item without a predecessor stands first', () => {
    expect(menuText(nav(items('new', 'a', 'b'), { root: said(['b', 'a']) }))).toBe('new b a');
  });

  it('nav 6: several new ones keep their order', () => {
    const layout = { root: said(['b', 'a']) };
    expect(menuText(nav(items('a', 'n2', 'n1', 'b'), layout))).toBe('b a n2 n1');
    expect(menuText(nav(items('n2', 'n1', 'a', 'b', 'n3'), layout))).toBe('n2 n1 b n3 a');
  });

  it('nav 7: a group of which everything is left out goes, and one that held only it', () => {
    const menu = [item('a'), item('g', [item('h', items('c', 'd'))])];
    expect(menuText(nav(menu, { h: said([], ['c', 'd']) }))).toBe('a');
    expect(menuText(nav(menu, { h: said([], ['c']) }))).toBe('a g(h(d))');
    // An empty group the admin made is no work of the user.
    const empty = { id: 'empty', key: 'empty', label: { en: 'Empty' }, children: [] };
    const layout = { root: said(['b', 'a']), empty: said([], ['a']) };
    expect(menuText(nav([item('a'), item('b'), empty], layout))).toBe('b empty a');
  });

  it('nav 8: an emptied group with a page of its own stays', () => {
    const laid = nav([item('g', items('c'), 'own-page')], { g: said([], ['c']) });
    expect(laid).toEqual([item('g', [], 'own-page')]);
  });
});

describe('a page', () => {
  it('page 1: an empty layout gives the very same object', () => {
    const one = page(...blocks('a', 'b'), list('l', ['x', 'y']));
    expect(lay(one, NO_LAYOUT)).toBe(one);
    const same = { 'top/children': said(['a', 'b', 'l']), 'l#columns': said(['x', 'y'], ['z']) };
    expect(lay(one, same)).toBe(one);
  });

  it('page 2: the children of a block, new ones at their place', () => {
    const one = page(...blocks('a', 'new', 'b', 'c'));
    const laid = lay(one, { 'top/children': said(['c', 'a', 'b'], ['b']) });
    expect(childrenOf(laid)).toEqual(['c', 'a', 'new']);
    expect(laid).toEqual({ ...one, root: { ...one.root, children: laid.root.children } });
  });

  it('page 3: a named slot, and the others as they were', () => {
    const slots = { main: blocks('a', 'b'), side: blocks('c', 'd') };
    const one = page(block('split', { slots }));
    const laid = blockOf(lay(one, { 'split/side': said(['d', 'c']) }), 'split');
    expect(laid.slots?.side?.map(({ id }) => id)).toEqual(['d', 'c']);
    expect(laid.slots?.main).toBe(slots.main);
    expect(Object.keys(laid.slots ?? {})).toEqual(['main', 'side']);
    const emptied = blockOf(lay(one, { 'split/side': said([], ['c', 'd']) }), 'split');
    expect(emptied.slots?.side).toEqual([]);
  });

  it('page 4: a hidden block goes with all inside; the root is in no container', () => {
    const inside = block('box', { children: [block('deep', { children: blocks('deeper') })] });
    const layout = {
      'top/children': said([], ['box', 'top']),
      top: said([], ['top']),
      'deep/children': said([], ['deeper']),
    };
    const laid = lay(page(inside, block('a')), layout);
    expect(childrenOf(laid)).toEqual(['a']);
    expect(JSON.stringify(laid)).not.toContain('deep');
    expect(lay(page(inside), layout).root).toMatchObject({ id: 'top', children: [] });
  });

  it('page 5: the columns of a list, each with its total', () => {
    const columns = [{ field: 'x', total: 'sum' }, { field: 'y' }, { field: 'z', total: 'avg' }];
    const settings = { typeId: TYPE, columns, pageSize: 50 };
    const one = page(block('l', { type: 'list', settings }));
    const laid = lay(one, { 'l#columns': said(['z', 'x', 'y'], ['y']) });
    expect(blockOf(laid, 'l').settings).toEqual({ ...settings, columns: [columns[2], columns[0]] });
  });

  it('page 6: the fields on the cards of a board, down to none', () => {
    const one = page(board('b', ['x', 'y', 'z']));
    expect(cardsOf(lay(one, { 'b#cardFieldIds': said(['z', 'x', 'y'], ['x']) }), 'b')).toEqual([
      'z',
      'y',
    ]);
    expect(cardsOf(lay(one, { 'b#cardFieldIds': said([], ['x', 'y', 'z']) }), 'b')).toEqual([]);
  });

  it('page 7: tabs, their slots kept, and what stands in a slot in its own order', () => {
    const one = page(tabs('t', ['one', 'two', 'three']));
    const laid = lay(one, { 't#tabs': said(['three', 'one', 'two'], ['one']) });
    expect(tabsOf(laid, 't')).toEqual(['three', 'two']);
    expect(blockOf(laid, 't').slots).toBe(blockOf(one, 't').slots);
    const both = lay(one, { 't#tabs': said(['two']), 't/two': said([], ['in-two']) });
    expect(tabsOf(both, 't')).toEqual(['one', 'two', 'three']);
    expect(blockOf(both, 't').slots?.two).toEqual([]);
  });

  it('page 8: branches in which nothing changed are the same objects', () => {
    const left = block('left', { children: [block('l1', { children: blocks('a', 'b') })] });
    const right = block('right', {
      children: [block('r1', { children: blocks('c') }), block('d')],
    });
    const one = page(left, right, detail('info', { s: ['x'] }));
    const laid = lay(one, { 'l1/children': said(['b', 'a']) });
    expect(blockOf(laid, 'left').children?.[0]?.children?.map(({ id }) => id)).toEqual(['b', 'a']);
    expect(blockOf(laid, 'left').settings).toBe(left.settings);
    expect(blockOf(laid, 'right')).toBe(right);
    expect(blockOf(laid, 'info')).toBe(blockOf(one, 'info'));
  });
});

describe("the user's own", () => {
  it('own 1: a page without a place stands at the end', () => {
    const menu = [item('a'), item('g', items('b'))];
    const laid = nav(menu, NO_LAYOUT, ownPages('mine2', 'mine1'));
    expect(menuText(laid)).toBe('a g(b) mine2 mine1');
    expect(laid[2]).toEqual({ id: 'mine2', key: 'mine2', label: {}, children: [] });
    expect(laid[0]).toBe(menu[0]);
  });

  it('own 2: a page stands where the layout says, and only at the top', () => {
    const menu = [item('a'), item('g', items('b')), item('c')];
    const layout = { root: said(['mine', 'c', 'a']), g: said(['mine2', 'b']) };
    expect(menuText(nav(menu, layout, ownPages('mine2', 'mine')))).toBe('mine c a g(b) mine2');
    // A new item of the admin without a predecessor stands before it all the same.
    const led = { root: said(['mine', 'a']) };
    expect(menuText(nav(items('new', 'a'), led, ownPages('mine')))).toBe('new mine a');
  });

  it('own 3: a page named twice stands once', () => {
    const own = ownPages('mine', 'mine', 'a');
    expect(menuText(nav(items('a', 'b'), NO_LAYOUT, own))).toBe('a b mine');
    const twice = { root: said(['mine', 'b', 'mine', 'a']) };
    const both = items('a', 'b');
    const laid = nav(both, twice, own);
    expect(menuText(laid)).toBe('mine b a');
    // An own page with the id of an item does not take its place.
    expect(laid[2]).toBe(both[0]);
  });

  it('own 4: a column only when it has a place', () => {
    const one = page(list('l', ['x', 'y']));
    const own = ownFields(['mine', 'mine2']);
    expect(lay(one, NO_LAYOUT, own)).toBe(one);
    expect(columnsOf(lay(one, { 'l#columns': said(['y', 'x']) }, own), 'l')).toEqual(['y', 'x']);
    const laid = lay(one, { 'l#columns': said(['x', 'mine', 'y']) }, own);
    expect(columnsOf(laid, 'l')).toEqual(['x', 'mine', 'y']);
    // Placed first, it still stands behind a new column of the admin that has no predecessor.
    const led = lay(page(list('l', ['new', 'x'])), { 'l#columns': said(['mine', 'x']) }, own);
    expect(columnsOf(led, 'l')).toEqual(['new', 'mine', 'x']);
  });

  it('own 5: a field of another record type stands nowhere', () => {
    const one = page(list('l', ['x']), detail('d', { s: ['x'] }));
    const layout = { 'l#columns': said(['theirs', 'x']), 'd#fields': said(['theirs', 'x']) };
    expect(lay(one, layout, ownFields(['theirs'], OTHER_TYPE))).toBe(one);
    expect(lay(one, NO_LAYOUT, ownFields(['theirs'], OTHER_TYPE))).toBe(one);
    // A block that names no type, or something else than one, has no own field either.
    for (const typeId of [undefined, null, 7, [TYPE]]) {
      const settings = {
        ...(typeId === undefined ? {} : { typeId }),
        sections: [{ fields: ['x'] }],
      };
      const untyped = page(block('d', { type: 'detail', settings }));
      expect(lay(untyped, layout, ownFields(['theirs']))).toBe(untyped);
    }
    // Nor one that only inherits its type.
    const settings = Object.setPrototypeOf({ sections: [{ fields: ['x'] }] }, { typeId: TYPE });
    const heir = page(block('d', { type: 'detail', settings }));
    expect(lay(heir, layout, ownFields(['theirs']))).toBe(heir);
  });

  it('own 6: the fields of a detail without a place stand at the end of the last section', () => {
    const one = page(detail('d', { first: ['x'], last: ['y', 'z'] }));
    const own = ownFields(['mine2', 'mine1']);
    expect(sectionsOf(lay(one, NO_LAYOUT, own), 'd')).toEqual([
      ['first', 'x'],
      ['last', 'y', 'z', 'mine2', 'mine1'],
    ]);
    expect(sectionsOf(lay(one, { 'd#fields': said(['x', 'mine1', 'z']) }, own), 'd')).toEqual([
      ['first', 'x', 'mine1'],
      ['last', 'y', 'z', 'mine2'],
    ]);
  });

  it('own 7: nothing in a form, a board or tabs, whatever the layout says', () => {
    const one = page(form('f', { s: ['x', 'y'] }), board('b', ['x']), tabs('t', ['one']));
    const layout = {
      'f#fields': said(['x', 'mine', 'y']),
      'b#cardFieldIds': said(['mine', 'x']),
      't#tabs': said(['mine', 'one']),
    };
    expect(lay(one, layout, ownFields(['mine']))).toBe(one);
  });

  it("own 8: what does not fit is left out, and none of the role's", () => {
    const columns = numbered('c', 29);
    const own = ownFields(['mine1', 'mine2']);
    const layout = { 'l#columns': said(['mine1', 'mine2', ...columns]) };
    const laid = lay(page(list('l', [...columns, 'c30'])), layout, own);
    expect(columnsOf(laid, 'l')).toEqual([...columns, 'c30']);
    const one = lay(page(list('l', columns)), layout, own);
    expect(columnsOf(one, 'l')).toEqual(['mine1', ...columns]);
    // A hidden one makes room.
    const hidden = { 'l#columns': said(['mine1', 'mine2', ...columns], ['c1']) };
    expect(columnsOf(lay(page(list('l', columns)), hidden, own), 'l')).toHaveLength(30);

    // A section takes 60; another one has room, but a field does not move there.
    const full = page(detail('d', { first: ['x'], last: numbered('f', 59) }));
    const [first, last] = sectionsOf(lay(full, NO_LAYOUT, own), 'd');
    expect(first).toEqual(['first', 'x']);
    expect(last).toEqual(['last', ...numbered('f', 59), 'mine1']);

    // A block takes 1,200 in all, however they are spread over its sections.
    const many = Array.from({ length: 24 }, (_, i) => [`s${i}`, numbered(`s${i}-`, 50)] as const);
    const most = page(detail('d', Object.fromEntries(many)));
    expect(lay(most, NO_LAYOUT, own)).toBe(most);
    const less = lay(most, { 'd#fields': said([], ['s0-1']) }, own);
    expect(sectionsOf(less, 'd').at(-1)?.slice(-2)).toEqual(['s23-50', 'mine1']);
  });

  it('own 9: hidden ones are gone', () => {
    const own: PersonalOwn = { ...ownFields(['mine', 'mine2']), pages: [{ id: 'my-page' }] };
    const one = page(list('l', ['x']), detail('d', { s: ['x'] }));
    const layout = {
      'l#columns': said(['mine', 'x'], ['mine']),
      'd#fields': said([], ['mine']),
    };
    const laid = lay(one, layout, own);
    expect(blockOf(laid, 'l')).toBe(blockOf(one, 'l'));
    expect(sectionsOf(laid, 'd')).toEqual([['s', 'x', 'mine2']]);
    const menu = items('a');
    expect(nav(menu, { root: said(['my-page'], ['my-page']) }, own)).toBe(menu);
  });
});

describe('fields in sections', () => {
  const two = { first: ['a', 'b', 'c'], last: ['x', 'y'] };
  const fields = (
    sections: Record<string, string[]>,
    order: string[],
    hidden: string[] = [],
    own = NOTHING_OWN,
  ) => sectionsOf(lay(page(detail('d', sections)), { 'd#fields': said(order, hidden) }, own), 'd');

  it('sections 1: one order sorts each section', () => {
    expect(fields(two, ['y', 'c', 'x', 'a', 'b'])).toEqual([
      ['first', 'c', 'a', 'b'],
      ['last', 'y', 'x'],
    ]);
    const asForm = lay(page(form('f', two)), { 'f#fields': said(['y', 'x', 'c', 'a'], ['b']) });
    expect(sectionsOf(asForm, 'f')).toEqual([
      ['first', 'c', 'a'],
      ['last', 'y', 'x'],
    ]);
  });

  it('sections 2: a field never changes its section; a new one stands behind its predecessor there', () => {
    expect(fields(two, ['x', 'a', 'y', 'b', 'c'])).toEqual([
      ['first', 'a', 'b', 'c'],
      ['last', 'x', 'y'],
    ]);
    // `new` follows c in the role's app, but c is of the other section: in its own it is first.
    const more = { first: ['a', 'b', 'c'], last: ['new', 'x', 'y'] };
    expect(fields(more, ['y', 'x', 'c', 'b', 'a'])).toEqual([
      ['first', 'c', 'b', 'a'],
      ['last', 'new', 'y', 'x'],
    ]);
  });

  it('sections 3: a section left without a visible field goes, with its title', () => {
    expect(fields(two, [], ['a', 'b', 'c'])).toEqual([['last', 'x', 'y']]);
    expect(fields(two, ['y'], ['x', 'y'])).toEqual([['first', 'a', 'b', 'c']]);
  });

  it('sections 4: the last one never goes: the first field by the order of the user stays', () => {
    const all = ['a', 'b', 'c', 'x', 'y'];
    expect(fields(two, [], all)).toEqual([['first', 'a']]);
    expect(fields(two, ['c', 'a', 'b', 'x', 'y'], all)).toEqual([['first', 'c']]);
    // An own field that is not hidden is enough, and holds the section it stands in.
    expect(fields(two, [], all, ownFields(['mine']))).toEqual([['last', 'mine']]);
  });

  it('sections 5: an own field stands in the section of the field of the app before it', () => {
    const own = ownFields(['mine', 'mine2']);
    const three = { first: ['a', 'b'], second: ['m', 'n'], last: ['x'] };
    expect(fields(three, ['a', 'b', 'm', 'mine', 'mine2', 'n', 'x'], [], own)).toEqual([
      ['first', 'a', 'b'],
      ['second', 'm', 'mine', 'mine2', 'n'],
      ['last', 'x'],
    ]);
    // Neither an id that is gone nor a hidden one takes it elsewhere.
    expect(fields(three, ['a', 'gone', 'mine', 'm', 'mine2'], ['m'], own)).toEqual([
      ['first', 'a', 'b', 'mine'],
      ['second', 'n', 'mine2'],
      ['last', 'x'],
    ]);
  });

  it('sections 6: an own field with none before it is first in the last section', () => {
    const own = ownFields(['mine', 'mine2']);
    const laid = [
      ['first', 'a', 'b', 'c'],
      ['last', 'mine', 'mine2', 'x', 'y'],
    ];
    expect(fields(two, ['mine', 'mine2', 'a', 'b', 'c', 'x', 'y'], [], own)).toEqual(laid);
    expect(fields(two, ['mine', 'gone', 'mine2'], [], own)).toEqual(laid);
  });

  it('sections 7: a new section of the admin is there, with its fields in the order of the admin', () => {
    const more = { new: ['n2', 'n1'], first: ['a', 'b', 'c'], last: ['x', 'y'], end: ['e'] };
    expect(fields(more, ['c', 'b', 'a', 'y', 'x'], ['b'])).toEqual([
      ['new', 'n2', 'n1'],
      ['first', 'c', 'a'],
      ['last', 'y', 'x'],
      ['end', 'e'],
    ]);
  });

  it('sections 8: the role hides the first section, and the order still holds', () => {
    const order = ['c', 'b', 'a', 'z', 'mine', 'y', 'x'];
    const before = { first: ['a', 'b', 'c'], second: ['x', 'y', 'z'], last: ['q'] };
    const after = { second: ['x', 'y', 'z'], last: ['q'] };
    const own = ownFields(['mine']);
    expect(fields(before, order, ['y'], own)).toEqual([
      ['first', 'c', 'b', 'a'],
      ['second', 'z', 'mine', 'x'],
      ['last', 'q'],
    ]);
    expect(fields(after, order, ['y'], own)).toEqual([
      ['second', 'z', 'mine', 'x'],
      ['last', 'q'],
    ]);
  });
});

describe('a hostile layout', () => {
  it('hostile 1: an id twice stands once', () => {
    const twice = said(['b', 'b', 'a', 'b', 'a'], ['c', 'c']);
    expect(menuText(nav(items('a', 'b', 'c'), { root: twice }))).toBe('b a');
    const one = page(...blocks('a', 'b', 'c'), detail('d', { s: ['a', 'b', 'c'] }));
    const laid = lay(one, { 'top/children': twice, 'd#fields': twice });
    expect(childrenOf(laid)).toEqual(['b', 'd', 'a']);
    expect(sectionsOf(laid, 'd')).toEqual([['s', 'b', 'a']]);
  });

  it('hostile 2: an id of another container, or of nothing, has no effect', () => {
    const menu = [item('a'), item('g', items('b', 'c'))];
    const crossed = { root: said(['b', 'x', 'a', 'g'], ['c']), g: said(['g', 'a', 'b'], ['a']) };
    expect(nav(menu, crossed)).toBe(menu);
    const one = page(block('box', { children: blocks('p', 'q') }), block('r'), list('l', ['x']));
    const layout = {
      'top/children': said(['p', 'box', 'r', 'l', 'x'], ['q', 'x']),
      'box/children': said(['box', 'r', 'top', 'p'], ['r', 'box']),
      'l#columns': said(['p', 'nobody', 'x'], ['r']),
      'l#fields': said([], ['x']),
      'box/main': said([], ['p']),
      'nobody/children': said(['p']),
    };
    expect(lay(one, layout)).toBe(one);
  });

  it('hostile 3: __proto__ and constructor as container, id, block type and slot', () => {
    const odd = ['__proto__', 'constructor', 'toString', 'a'];
    const menu = [
      item('constructor', items(...odd)),
      item('__proto__', items('x', 'y')),
      item('b'),
    ];
    expect(nav(menu, { b: said([]) })).toBe(menu);
    const layout = JSON.parse(
      '{"__proto__": {"order": ["y", "x"], "hidden": ["constructor"]}, "constructor": {"order": ["a", "__proto__"], "hidden": ["toString"]}}',
    ) as PersonalLayout;
    expect(menuText(nav(menu, layout))).toBe(
      'constructor(a __proto__ constructor) __proto__(y x) b',
    );

    // An entry the layout only inherits, as by an assignment to `__proto__`, is none.
    const inherited = Object.setPrototypeOf({ b: said([]) }, { root: said(['b'], ['__proto__']) });
    expect(applyPersonalNav(menu, inherited, NOTHING_OWN)).toBe(menu);

    const slots = JSON.parse('{"__proto__": [], "constructor": []}') as Record<string, BlockNode[]>;
    slots.constructor = blocks(...odd);
    const typed = odd.map((type) => block(`of-${type}`, { type, settings: { columns: [] } }));
    const one = page(block('s', { slots }), ...typed);
    expect(lay(one, { 'x/children': said([]) }, ownFields(odd, 'constructor'))).toBe(one);
    const laid = lay(one, { 's/constructor': said(['a'], ['__proto__']) });
    const now = blockOf(laid, 's').slots ?? {};
    expect(Object.keys(now)).toEqual(['__proto__', 'constructor']);
    expect(now.constructor.map(({ id }) => id)).toEqual(['constructor', 'toString', 'a']);
  });

  it('hostile 4: all tabs, columns and fields hidden: the first by the order of the user stays', () => {
    const three = ['a', 'b', 'c'];
    const one = page(tabs('t', three), list('l', three), form('f', { s: three }));
    const all = said(['c', 'a'], [...three, ...three, 'x']);
    const laid = lay(one, { 't#tabs': all, 'l#columns': all, 'f#fields': all });
    expect(tabsOf(laid, 't')).toEqual(['c']);
    expect(columnsOf(laid, 'l')).toEqual(['c']);
    expect(sectionsOf(laid, 'f')).toEqual([['s', 'c']]);
  });

  it('hostile 5: a tab with a feature is not the one that stays, unless every tab has one', () => {
    const three = ['a', 'b', 'c'];
    const some = page(tabs('t', three, { a: 'orders', c: 'orders' }));
    expect(tabsOf(lay(some, { 't#tabs': said([], three) }), 't')).toEqual(['b']);
    // A visible one with a feature may not be drawn, so it does not do.
    expect(tabsOf(lay(some, { 't#tabs': said(['c'], ['b', 'a']) }), 't')).toEqual(['b', 'c']);
    const every = page(tabs('t', three, { a: 'orders', b: 'orders', c: 'orders' }));
    expect(tabsOf(lay(every, { 't#tabs': said(['b', 'a'], three) }), 't')).toEqual(['b']);
  });

  it('hostile 6: 5,000 nested blocks and items do not overflow; the visits grow with the tree', () => {
    /** Blocks one in the other, the innermost with two children; counts how often children are read. */
    const visitsOf = (depth: number) => {
      let visits = 0;
      let node = block('in', { children: blocks('a', 'b') });
      for (let i = depth; i > 0; i -= 1) {
        const children = [node];
        node = block(`n${i}`);
        Object.defineProperty(node, 'children', {
          ...{ enumerable: true, configurable: true },
          get: () => {
            visits += 1;
            return children;
          },
        });
      }
      const layout: PersonalLayout = { 'in/children': said(['b'], ['a']) };
      // 500 ids for each of 500 other containers: read, and without effect.
      for (let i = 1; i <= 500; i += 1) layout[`n${i}/children`] = said(numbered('x', 500));
      const laid = applyPersonalPage({ ...page(), root: node }, layout, ownFields(['mine']));
      let at = laid.root;
      const read = visits;
      for (let i = 0; i < depth; i += 1) at = at.children?.[0] as BlockNode;
      expect(at.children?.map(({ id }) => id)).toEqual(['b']);
      return read;
    };
    const visits = visitsOf(5000);
    expect(visits).toBeLessThanOrEqual(5 * 5000);
    expect(visits).toBe(5 * visitsOf(1000));

    let menu = item('in', items('a', 'b'));
    for (let i = 0; i < 5000; i += 1) menu = item(`g${i}`, [menu]);
    expect(applyPersonalNav([menu], { in: said([], ['a', 'b']) }, NOTHING_OWN)).toEqual([]);
  });
});

describe('placesOf', () => {
  it('places 1: every container of a menu, own pages at its top alone', () => {
    const places = placesOf({ nav: [item('a'), item('g', items('b', 'c'))] }, ownPages('mine'));
    expect([...places.keys()].sort()).toEqual(['a', 'b', 'c', 'g', 'root']);
    expect(places.get('root')).toMatchObject({ kind: 'items', groups: [['a', 'g']] });
    expect([...(places.get('root')?.own ?? [])]).toEqual(['mine']);
    expect(places.get('g')).toMatchObject({ kind: 'items', groups: [['b', 'c']] });
    expect(places.get('g')?.own.size).toBe(0);
  });

  it('places 2: every container of a page, own fields by the record type of the block', () => {
    const one = page(
      detail('d', { first: ['a'], last: ['x', 'y'] }),
      form('f', { s: ['a'] }),
      list('l', ['a']),
      list('empty', []),
      tabs('t', ['one', 'two'], { two: 'orders' }),
    );
    const own: PersonalOwn = {
      fields: [
        { id: 'mine', typeId: TYPE },
        { id: 'theirs', typeId: OTHER_TYPE },
      ],
      pages: [{ id: 'my-page' }],
    };
    const places = placesOf({ page: one }, own);
    expect([...places.keys()].sort()).toEqual(
      ['top/children', 'd#fields', 'f#fields', 'l#columns', 't#tabs', 't/one', 't/two'].sort(),
    );
    expect(places.get('top/children')?.groups).toEqual([['d', 'f', 'l', 'empty', 't']]);
    expect(places.get('d#fields')?.groups).toEqual([['a'], ['x', 'y']]);
    expect(places.get('d#fields')?.groupOf.get('y')).toBe(1);
    const ownOf = (key: string) => [...(places.get(key)?.own ?? [])];
    expect(ownOf('d#fields')).toEqual(['mine']);
    expect(ownOf('l#columns')).toEqual(['mine']);
    for (const key of ['f#fields', 't#tabs', 'top/children']) expect(ownOf(key), key).toEqual([]);
    expect([...(places.get('t#tabs')?.unsure ?? [])]).toEqual(['two']);
  });
});
