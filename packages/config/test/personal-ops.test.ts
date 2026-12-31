// `applyPersonalOps`, `reconcileLayout`, `placesBehindLater` and `mustStay` (docs/design/part-47.md
// section 5; track TUP1S03; Q47.104 to Q47.106): what a request may write into a layout, what the
// cut takes away, and what can never be hidden. Every input is frozen: whatever writes into it throws.
import { describe, expect, it } from 'vitest';
import {
  applyPersonalNav,
  applyPersonalOps,
  applyPersonalPage,
  type BlockNode,
  mustStay,
  PERSONAL_LIMITS,
  PERSONAL_ORDER_IDS,
  type PersonalBase,
  type PersonalLayout,
  type PersonalOp,
  type PersonalOwn,
  placesBehindLater,
  type ResolvedField,
  type ResolvedNavItem,
  type ResolvedPage,
  type ResolvedRecordType,
  reconcileLayout,
} from '../src/index.ts';
import { deepFreeze } from './gen.ts';
import {
  block,
  blocks,
  board,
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

const hide = (container: string, id: string): PersonalOp => ({ op: 'hide', container, id });
const show = (container: string, id: string): PersonalOp => ({ op: 'show', container, id });
const place = (container: string, id: string, after: string | null): PersonalOp => ({
  ...{ op: 'place', container, id, after },
});

interface More {
  layout?: PersonalLayout;
  own?: PersonalOwn;
  keep?: Iterable<string>;
}
const change = (
  base: PersonalBase,
  ops: PersonalOp[],
  { layout = NO_LAYOUT, own = NOTHING_OWN, keep = [] }: More = {},
) =>
  applyPersonalOps(
    ...[deepFreeze(base), deepFreeze(layout), deepFreeze(ops), deepFreeze(own)],
    new Set(keep),
  );
/** The layout after operations that go through. */
const after = (base: PersonalBase, ops: PersonalOp[], more: More = {}): PersonalLayout => {
  const result = change(base, ops, more);
  if ('issue' in result) throw new Error(`refused: ${result.issue}`);
  return result.layout;
};
const cut = (
  base: PersonalBase,
  layout: PersonalLayout,
  { own = NOTHING_OWN, keep = [] }: Omit<More, 'layout'> = {},
) => reconcileLayout(deepFreeze(base), deepFreeze(layout), deepFreeze(own), new Set(keep));

const nav = (...menu: ResolvedNavItem[]) => ({ nav: menu });
const on = (...children: BlockNode[]) => ({ page: page(...children) });
const numbered = (name: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${name}${i + 1}`);

describe('operations', () => {
  it('ops 1: hide', () => {
    const base = nav(item('a'), item('g', items('b', 'c')));
    expect(after(base, [hide('g', 'b'), hide('root', 'a')])).toEqual({
      root: said([], ['a']),
      g: said([], ['b']),
    });
    // What the layout says of other containers stays.
    const layout = { gone: said(['x']), root: said(['g', 'a']) };
    expect(after(base, [hide('root', 'a')], { layout })).toEqual({
      gone: said(['x']),
      root: said(['g', 'a'], ['a']),
    });
  });

  it('ops 2: show, and an entry that says nothing more goes', () => {
    const base = on(...blocks('a', 'b'));
    const layout = { 'top/children': said([], ['b', 'a', 'b']), 'x/children': said(['y']) };
    expect(after(base, [show('top/children', 'b')], { layout })).toEqual({
      ...layout,
      'top/children': said([], ['a']),
    });
    const both = [show('top/children', 'b'), show('top/children', 'a')];
    expect(after(base, both, { layout })).toEqual({ 'x/children': said(['y']) });
  });

  it('ops 3: place behind another', () => {
    const base = on(...blocks('a', 'b', 'c'));
    const order = (id: string, behind: string) =>
      after(base, [place('top/children', id, behind)])['top/children']?.order;
    expect(order('a', 'b')).toEqual(['b', 'a', 'c']);
    expect(order('a', 'c')).toEqual(['b', 'c', 'a']);
    expect(order('c', 'a')).toEqual(['a', 'c', 'b']);
    expect(order('b', 'a')).toEqual(['a', 'b', 'c']);
  });

  it('ops 4: place first', () => {
    const base = on(tabs('t', ['a', 'b', 'c']));
    expect(after(base, [place('t#tabs', 'c', null)])).toEqual({ 't#tabs': said(['c', 'a', 'b']) });
  });

  it('ops 5: the first place writes the whole order, a later one takes in what is new', () => {
    const base = nav(...items('a', 'b', 'c', 'd'));
    expect(after(base, [place('root', 'c', 'a')])).toEqual({ root: said(['a', 'c', 'b', 'd']) });
    const layout = { root: said(['d', 'b', 'a']) };
    expect(after(base, [place('root', 'a', 'd')], { layout }).root?.order).toEqual(
      // c is new, and stands behind b.
      ['d', 'a', 'b', 'c'],
    );
  });

  it('ops 6: hidden ones have their places in the order too', () => {
    const base = nav(...items('a', 'b', 'c', 'd'));
    const layout = { root: said([], ['b']) };
    const laid = after(base, [place('root', 'd', 'b')], { layout });
    expect(laid).toEqual({ root: said(['a', 'b', 'd', 'c'], ['b']) });
    expect(after(base, [show('root', 'b')], { layout: laid })).toEqual({
      root: said(['a', 'b', 'd', 'c']),
    });
  });

  it('ops 7: a field of the app goes first in its own section', () => {
    const base = on(detail('d', { one: ['a', 'b'], two: ['m', 'n'], last: ['x', 'y'] }));
    expect(after(base, [place('d#fields', 'n', null)])).toEqual({
      'd#fields': said(['a', 'b', 'n', 'm', 'x', 'y']),
    });
    // In the last one before own fields that stood first there.
    const own = ownFields(['mine']);
    const layout = { 'd#fields': said(['mine', 'a', 'b', 'm', 'n', 'x', 'y']) };
    const laid = after(base, [place('d#fields', 'y', null)], { layout, own });
    expect(sectionsOf(applyPersonalPage(base.page, laid, own), 'd')[2]).toEqual([
      'last',
      'y',
      'mine',
      'x',
    ]);
  });

  it('ops 8: an own field stands in the section of the field it is put behind, and stays there', () => {
    const base = on(detail('d', { one: ['a', 'b', 'c'], last: ['x', 'y'] }));
    const own = ownFields(['mine', 'mine2']);
    const drawn = (...ops: PersonalOp[]) =>
      sectionsOf(applyPersonalPage(base.page, after(base, ops, { own }), own), 'd');
    const put = place('d#fields', 'mine', 'a');
    expect(drawn(put)).toEqual([
      ['one', 'a', 'mine', 'b', 'c'],
      ['last', 'x', 'y', 'mine2'],
    ]);
    expect(drawn(put, place('d#fields', 'mine', 'x'))[1]).toEqual([
      'last',
      'x',
      'mine',
      'y',
      'mine2',
    ]);
    // The field before it goes elsewhere: it does not fall into another section.
    expect(drawn(put, place('d#fields', 'a', 'b'))[0]).toEqual(['one', 'b', 'a', 'mine', 'c']);
    expect(drawn(put, place('d#fields', 'a', 'mine'))[0]).toEqual(['one', 'b', 'mine', 'a', 'c']);
    // Where every field of the section was put behind the own one, none is left to hold it there.
    const all = ['a', 'b', 'c'].map((id) => place('d#fields', id, 'mine'));
    expect(change(base, [put, ...all], { own })).toEqual({ issue: 'not_here' });
  });

  it('ops 9: an own field goes first in the last section', () => {
    const base = on(detail('d', { one: ['a', 'b'], last: ['x', 'y'] }));
    const own = ownFields(['mine', 'mine2']);
    const laid = after(base, [place('d#fields', 'mine2', null)], { own });
    expect(sectionsOf(applyPersonalPage(base.page, laid, own), 'd')).toEqual([
      ['one', 'a', 'b'],
      ['last', 'mine2', 'x', 'y', 'mine'],
    ]);
    // Another place later leaves it where it is.
    const more = after(base, [place('d#fields', 'b', null)], { layout: laid, own });
    expect(sectionsOf(applyPersonalPage(base.page, more, own), 'd')).toEqual([
      ['one', 'b', 'a'],
      ['last', 'mine2', 'x', 'y', 'mine'],
    ]);
  });

  it('ops 10: an own page', () => {
    const base = nav(...items('a', 'b'));
    const own = ownPages('mine', 'mine2');
    const laid = after(base, [place('root', 'mine', 'a'), hide('root', 'mine2')], { own });
    expect(laid).toEqual({ root: said(['a', 'mine', 'b', 'mine2'], ['mine2']) });
    expect(menuText(applyPersonalNav(base.nav, laid, own))).toBe('a mine b');
  });

  it('ops 11: an own column, there only once it has a place', () => {
    const base = on(list('l', ['x', 'y']));
    const own = ownFields(['mine', 'mine2']);
    const laid = after(base, [place('l#columns', 'mine', 'x')], { own });
    expect(laid).toEqual({ 'l#columns': said(['x', 'mine', 'y']) });
    expect(columnsOf(applyPersonalPage(base.page, laid, own), 'l')).toEqual(['x', 'mine', 'y']);
    // Behind an own one that has no place there is none.
    expect(change(base, [place('l#columns', 'x', 'mine2')], { own })).toEqual({
      issue: 'not_here',
    });
  });

  it('ops 12: one needs the one before; hide twice and show of what is visible change nothing', () => {
    const base = on(list('l', ['x', 'y']));
    const own = ownFields(['mine', 'mine2']);
    const both = [place('l#columns', 'mine2', 'y'), place('l#columns', 'mine', 'mine2')];
    expect(after(base, both, { own })).toEqual({ 'l#columns': said(['x', 'y', 'mine2', 'mine']) });
    const once = after(base, [hide('l#columns', 'x')]);
    expect(after(base, [hide('l#columns', 'x'), hide('l#columns', 'x')])).toEqual(once);
    expect(after(base, [hide('l#columns', 'x')], { layout: once })).toEqual(once);
    expect(after(base, [show('l#columns', 'y')], { layout: once })).toEqual(once);
    expect(after(base, [show('l#columns', 'y')])).toEqual({});
    expect(after(base, [])).toEqual({});
  });

  it('ops 13: containers and ids called __proto__ and constructor', () => {
    const base = nav(item('__proto__', items('constructor', '__proto__x')), item('constructor'));
    const laid = after(base, [
      place('__proto__', '__proto__x', null),
      hide('root', 'constructor'),
      hide('__proto__', 'constructor'),
    ]);
    expect(Object.keys(laid).sort()).toEqual(['__proto__', 'root']);
    expect(Object.getPrototypeOf(laid)).toBe(Object.prototype);
    expect(menuText(applyPersonalNav(base.nav, laid, NOTHING_OWN))).toBe('__proto__(__proto__x)');
    expect(cut(base, laid)).toEqual(laid);
    const none = change(nav(...items('a')), [hide('constructor', 'a')]);
    expect(none).toEqual({ issue: 'unknown_id' });
  });
});

describe('the same request twice', () => {
  const base = on(...blocks('A', 'B', 'C'));
  const at = 'top/children';
  const twice = (ops: PersonalOp[], from: PersonalBase = base, more: More = {}) => {
    const once = after(from, ops, more);
    return [once, after(from, ops, { ...more, layout: once })];
  };

  it('repeat 1: a place behind an id that a later one places is named, and gives two layouts', () => {
    const ops = [place(at, 'A', 'B'), place(at, 'B', 'C')];
    expect(placesBehindLater(deepFreeze(ops))).toBe(true);
    expect(twice(ops)).toEqual([{ [at]: said(['A', 'C', 'B']) }, { [at]: said(['C', 'B', 'A']) }]);
    // Also when it was placed before as well, and with others between.
    const between = [place(at, 'B', null), place(at, 'A', 'B'), hide(at, 'C'), place(at, 'B', 'C')];
    expect(placesBehindLater(between)).toBe(true);
  });

  it('repeat 2: the same two ids in two containers are allowed', () => {
    const ops = [place('l#columns', 'x', 'y'), place('d#fields', 'y', 'x')];
    expect(placesBehindLater(ops)).toBe(false);
    const [once, again] = twice(ops, on(list('l', ['x', 'y']), detail('d', { s: ['x', 'y'] })));
    expect(once).toEqual({ 'l#columns': said(['y', 'x']), 'd#fields': said(['x', 'y']) });
    expect(again).toEqual(once);
  });

  it('repeat 3: an id placed before it is named is allowed, and other operations do not count', () => {
    expect(placesBehindLater([])).toBe(false);
    const ops = [place(at, 'B', 'C'), place(at, 'A', 'B')];
    expect(placesBehindLater(ops)).toBe(false);
    const [once, again] = twice(ops);
    expect(once).toEqual({ [at]: said(['C', 'B', 'A']) });
    expect(again).toEqual(once);
    expect(placesBehindLater([place(at, 'A', 'B'), hide(at, 'B'), show(at, 'B')])).toBe(false);
    expect(placesBehindLater([place(at, 'A', null), place(at, 'B', null)])).toBe(false);
  });

  it('repeat 4: allowed lists with several places, sent twice, are equal', () => {
    const f = 'd#fields';
    const own = ownFields(['mine', 'mine2']);
    const sections = on(detail('d', { one: ['a', 'b', 'c'], two: ['m', 'n'], last: ['x', 'y'] }));
    const lists: [PersonalOp[], PersonalLayout][] = [
      [[place(at, 'A', null), place(at, 'B', null), place(at, 'C', 'B')], {}],
      // The own field loses the field before it, and what was put behind another stays there.
      [[place(f, 'a', 'b'), place(f, 'c', 'b')], { [f]: said(['c', 'mine', 'b', 'a']) }],
      [[place(f, 'a', 'mine'), place(f, 'b', 'mine')], { [f]: said(['a', 'b', 'mine', 'c']) }],
      // Ids that are gone among them.
      [
        [place(f, 'y', null), place(f, 'mine', null), place(f, 'mine2', 'm')],
        { [f]: said(['mine', 'g1', 'c', 'g2', 'x', 'y'], ['x']) },
      ],
    ];
    for (const [ops, layout] of lists) {
      expect(placesBehindLater(ops)).toBe(false);
      const from = ops[0]?.container === at ? base : sections;
      const [once, again] = twice(ops, from, { layout, own });
      expect(again, JSON.stringify(ops)).toEqual(once);
    }
  });

  it('repeat 5: hide and show of one id change nothing more', () => {
    const [once, again] = twice([hide(at, 'A'), show(at, 'A')]);
    expect(once).toEqual({});
    expect(again).toEqual(once);
    // Shown and hidden among others that are hidden: the marks stand in an order of their own.
    const [marked, still] = twice([show(at, 'B'), hide(at, 'B'), hide(at, 'A')]);
    expect(marked).toEqual({ [at]: said([], ['A', 'B']) });
    expect(still).toEqual(marked);
    // An issue the second time changes nothing either.
    const two = on(list('l', ['x', 'y']));
    const ops = [hide('l#columns', 'x'), show('l#columns', 'x'), hide('l#columns', 'y')];
    const layout = after(two, ops);
    expect(change(two, ops, { layout })).toEqual({ issue: 'must_stay' });
  });
});

describe('issues', () => {
  const base = on(
    block('box', { children: blocks('in') }),
    list('l', ['x', 'y']),
    list('empty', []),
    detail('d', { one: ['x', 'y'], last: ['z'] }),
    form('f', { s: ['x', 'y'] }),
    board('b', ['x']),
    tabs('t', ['one', 'two']),
  );
  const issue = (...ops: PersonalOp[]) => change(base, ops, { own: ownFields(['mine']) });

  it('issues 1: what nobody has and what only another role has answer the same', () => {
    // `secret` stands in the page of another role; this one is not told that it exists.
    const other = on(block('box', { children: blocks('in', 'secret') }));
    expect(change(other, [hide('box/children', 'secret')])).toHaveProperty('layout');
    for (const id of ['secret', 'nobody']) {
      expect(issue(hide('box/children', id)), id).toEqual({ issue: 'unknown_id' });
      expect(issue(show('l#columns', id)), id).toEqual({ issue: 'unknown_id' });
      expect(issue(place('top/children', id, null)), id).toEqual({ issue: 'unknown_id' });
      expect(issue(place('top/children', 'l', id)), id).toEqual({ issue: 'unknown_id' });
      expect(issue(hide(`${id}/children`, 'in')), id).toEqual({ issue: 'unknown_id' });
      expect(issue(hide(`${id}#columns`, 'x')), id).toEqual({ issue: 'unknown_id' });
      expect(issue(hide(`t/${id}`, 'in-one')), id).toEqual({ issue: 'unknown_id' });
      expect(issue(hide('empty#columns', id)), id).toEqual({ issue: 'unknown_id' });
      // It is told before that the other id is in the wrong place.
      expect(issue(place('box/children', 'l', id)), id).toEqual({ issue: 'unknown_id' });
    }
    // An id the layout names, of a role the user had, is no more known.
    const layout = { 'box/children': said(['secret', 'in'], ['secret']) };
    const former = change(base, [show('box/children', 'secret')], { layout });
    expect(former).toEqual({ issue: 'unknown_id' });
  });

  it('issues 2: an id of another container', () => {
    expect(issue(hide('box/children', 'l'))).toEqual({ issue: 'not_here' });
    expect(issue(place('top/children', 'l', 'in'))).toEqual({ issue: 'not_here' });
    expect(issue(hide('top/children', 'top'))).toEqual({ issue: 'not_here' });
    expect(issue(show('l#columns', 'z'))).toEqual({ issue: 'not_here' });
    expect(change(nav(item('g', items('c')), item('a')), [place('g', 'g', null)])).toEqual({
      issue: 'not_here',
    });
  });

  it('issues 3: an own field where none may stand', () => {
    for (const key of ['f#fields', 'b#cardFieldIds', 't#tabs', 'top/children', 'empty#columns']) {
      expect(issue(place(key, 'mine', null)), key).toEqual({ issue: 'not_here' });
      expect(issue(hide(key, 'mine')), key).toEqual({ issue: 'not_here' });
    }
    const theirs = { own: ownFields(['mine'], OTHER_TYPE) };
    for (const key of ['l#columns', 'd#fields']) {
      expect(change(base, [place(key, 'mine', null)], theirs)).toEqual({ issue: 'not_here' });
    }
  });

  it('issues 4: a field behind one of another section', () => {
    expect(issue(place('d#fields', 'x', 'z'))).toEqual({ issue: 'not_here' });
    expect(issue(place('d#fields', 'z', 'x'))).toEqual({ issue: 'not_here' });
    // An own field is of the section it stands in: here of the last.
    expect(issue(place('d#fields', 'x', 'mine'))).toEqual({ issue: 'not_here' });
    expect(issue(place('d#fields', 'z', 'mine'))).toHaveProperty('layout');
  });

  it('issues 5: a thing behind itself', () => {
    expect(issue(place('l#columns', 'x', 'x'))).toEqual({ issue: 'not_here' });
    expect(issue(place('l#columns', 'mine', 'mine'))).toEqual({ issue: 'not_here' });
  });

  it('issues 6: an own page in a group', () => {
    const menu = nav(item('g', items('c')), item('a'));
    const own = ownPages('mine');
    expect(change(menu, [place('g', 'mine', null)], { own })).toEqual({ issue: 'not_here' });
    expect(change(menu, [place('g', 'c', 'mine')], { own })).toEqual({ issue: 'not_here' });
    expect(change(menu, [place('a', 'mine', null)], { own })).toEqual({ issue: 'not_here' });
    expect(change(menu, [place('root', 'mine', 'g')], { own })).toHaveProperty('layout');
  });

  it('issues 7: too large: the 31st column, the 61st field of a section, 501 ids, 64 kB', () => {
    const large = { issue: 'too_large' };
    const own = ownFields(['mine', 'mine2']);
    const columns = on(list('l', numbered('c', 29)));
    const first = place('l#columns', 'mine', null);
    const layout = after(columns, [first], { own });
    const second = place('l#columns', 'mine2', null);
    expect(change(columns, [second], { layout, own })).toEqual(large);
    expect(change(columns, [first, second], { own })).toEqual(large);
    // A hidden one makes room, and one that has its place may move.
    const room = change(columns, [hide('l#columns', 'c1'), second], { layout, own });
    expect(room).toHaveProperty('layout');
    const move = place('l#columns', 'mine', 'c3');
    expect(change(columns, [move], { layout, own })).toHaveProperty('layout');
    // Placed while it is hidden, it would not fit when it is shown.
    expect(change(columns, [hide('l#columns', 'mine2'), second], { layout, own })).toEqual(large);

    const full = on(detail('d', { one: numbered('f', 60), last: ['x'] }));
    expect(change(full, [place('d#fields', 'mine', 'f1')], { own })).toEqual(large);
    expect(change(full, [place('d#fields', 'mine', 'x')], { own })).toHaveProperty('layout');

    // 1,200 fields in all, though the section has room.
    const spread = Object.fromEntries(numbered('s', 24).map((s) => [s, numbered(`${s}-`, 50)]));
    const most1200 = on(detail('d', spread));
    const into = place('d#fields', 'mine', 's1-1');
    expect(change(most1200, [into], { own: ownFields(['mine']) })).toEqual(large);

    const many = (count: number) => nav(...items(...numbered('i', count)));
    const most = PERSONAL_ORDER_IDS;
    expect(change(many(most), [place('root', 'i2', null)])).toHaveProperty('layout');
    expect(change(many(most + 1), [place('root', 'i2', null)])).toEqual(large);
    const marks = { layout: { root: said([], numbered('i', most)) } };
    expect(change(many(most + 1), [hide('root', 'i1')], marks)).toHaveProperty('layout');
    expect(change(many(most + 1), [hide('root', `i${most + 1}`)], marks)).toEqual(large);

    // Bytes, not characters: 400 ids of 100 characters, two bytes each.
    const long = (sign: string) => nav(...items(...numbered(sign.repeat(100), 400)));
    const move1 = (sign: string) => [place('root', `${sign.repeat(100)}2`, null)];
    expect(change(long('e'), move1('e'))).toHaveProperty('layout');
    expect(change(long('é'), move1('é'))).toEqual(large);
    // To the byte.
    const bare = JSON.stringify({ root: said([], ['a', '']) }).length;
    const filled = (bytes: number) => {
      const id = 'x'.repeat(bytes - bare);
      const marked = { layout: { root: said([], [id]) } };
      return change(nav(...items('a', 'b', id)), [hide('root', 'a')], marked);
    };
    expect(filled(PERSONAL_LIMITS.layoutBytes)).toHaveProperty('layout');
    expect(filled(PERSONAL_LIMITS.layoutBytes + 1)).toEqual(large);
  });

  it('issues 8: the first one ends it, in the order of the operations, and nothing is changed', () => {
    const layout = deepFreeze({ 'l#columns': said(['y', 'x']) });
    const before = structuredClone(layout);
    const good = hide('l#columns', 'x');
    const bad = [hide('l#columns', 'y'), hide('l#columns', 'z'), hide('l#columns', 'nobody')];
    const all = [good, ...bad];
    expect(change(base, all, { layout })).toEqual({ issue: 'must_stay' });
    expect(change(base, [good, bad[1], bad[0]] as PersonalOp[], { layout })).toEqual({
      issue: 'not_here',
    });
    expect(change(base, [bad[2], ...all] as PersonalOp[], { layout })).toEqual({
      issue: 'unknown_id',
    });
    expect(layout).toEqual(before);
    expect(after(base, [good], { layout })).toEqual({ 'l#columns': said(['y', 'x'], ['x']) });
  });
});

describe('what must stay', () => {
  const stay = { issue: 'must_stay' };
  const configOf = (
    { nav: navigation = [], pages = [] }: { nav?: ResolvedNavItem[]; pages?: ResolvedPage[] },
    recordTypes: ResolvedRecordType[] = [],
  ) => ({ navigation, pages, recordTypes });
  const kept = (base: PersonalBase, ...ids: string[]) =>
    mustStay(configOf('nav' in base ? { nav: [...base.nav] } : { pages: [base.page] }), ids);

  /** A record type with the field `f` as `body` makes it, and an optional one. */
  const typeWith = (body: Partial<ResolvedField>): ResolvedRecordType => {
    const field = (id: string, more: Partial<ResolvedField>): ResolvedField => ({
      ...{ id, key: id, typeId: TYPE, type: 'text', name: { en: id }, order: 0, readonly: false },
      ...more,
    });
    return {
      ...({ id: TYPE, key: 'type', access: {} } as ResolvedRecordType),
      fields: [field('f', { required: true, ...body }), field('free', {})],
    };
  };
  /** What must stay of a form with `f` and `free`; `from`: the starting value of `f`. */
  const needed = (body: Partial<ResolvedField>, from?: unknown, mode: string | null = 'create') => {
    const node = form('form', { one: ['f'], last: ['free'] });
    const settings = {
      ...node.settings,
      ...(mode === null ? {} : { mode }),
      ...(from === undefined ? {} : { defaults: [{ field: 'f', from }] }),
    } as BlockNode['settings'];
    const base = on({ ...node, settings });
    const keep = mustStay(configOf({ pages: [base.page] }, [typeWith(body)]), []);
    // The set and what `hide` answers say the same.
    const answer = change(base, [hide('form#fields', 'f')], { keep });
    expect('issue' in answer).toBe(keep.has('form#fields/f'));
    if ('issue' in answer) expect(answer).toEqual(stay);
    return [...keep];
  };
  const STAYS = ['form#fields/f'];

  it('stay 1: an item the company keeps; ids that are not in the app are not among them', () => {
    const base = nav(...items('a', 'b'));
    const keep = kept(base, 'a', 'gone');
    expect([...keep]).toEqual(['a']);
    expect(change(base, [hide('root', 'a')], { keep })).toEqual(stay);
    expect(change(base, [hide('root', 'b')], { keep })).toHaveProperty('layout');
    expect(change(base, [place('root', 'a', 'b')], { keep })).toHaveProperty('layout');
    // Row 7: hidden before the company kept it. Hiding it anew is refused all the same.
    const layout = { root: said([], ['a']) };
    expect(change(base, [hide('root', 'a')], { keep, layout })).toEqual(stay);
  });

  it('stay 2: the groups above it, however deep', () => {
    const base = nav(item('g', [item('h', items('a', 'b')), item('c')]), item('d'));
    const keep = kept(base, 'a');
    expect([...keep].sort()).toEqual(['a', 'g', 'h']);
    expect(change(base, [hide('root', 'g')], { keep })).toEqual(stay);
    expect(change(base, [hide('g', 'h')], { keep })).toEqual(stay);
    expect(change(base, [hide('g', 'c'), hide('h', 'b')], { keep })).toHaveProperty('layout');
  });

  it('stay 3: a block the company keeps', () => {
    const base = on(...blocks('a', 'b'));
    const keep = kept(base, 'a');
    expect([...keep].sort()).toEqual(['a', 'top']);
    expect(change(base, [hide('top/children', 'a')], { keep })).toEqual(stay);
    expect(change(base, [hide('top/children', 'b')], { keep })).toHaveProperty('layout');
  });

  it('stay 4: the blocks and the tab that hold it', () => {
    const inner = tabs('t', ['one', 'two', 'three']);
    const deep = block('box', { children: blocks('notice') });
    const slots = { ...inner.slots, two: [deep], 'no-tab': blocks('lost') };
    const base = on(block('split', { slots: { main: [{ ...inner, slots }] } }), block('a'));
    const keep = kept(base, 'notice');
    expect([...keep].sort()).toEqual(['box', 'notice', 'split', 't', 't#tabs/two', 'top']);
    const steps = [
      ...[hide('box/children', 'notice'), hide('t/two', 'box'), hide('t#tabs', 'two')],
      ...[hide('split/main', 't'), hide('top/children', 'split')],
    ];
    for (const op of steps) expect(change(base, [op], { keep }), op.id).toEqual(stay);
    const others = [hide('t#tabs', 'one'), hide('t#tabs', 'three'), hide('t/one', 'in-one')];
    expect(change(base, others, { keep })).toHaveProperty('layout');
    // A slot without a tab has none to keep.
    expect(kept(base, 'lost').has('t#tabs/no-tab')).toBe(false);
  });

  it('stay 5: a required field without a default, in the form alone', () => {
    expect(needed({})).toEqual(STAYS);
    expect(needed({ required: false })).toEqual([]);
    // Nor what the field itself may fill in later: a formula can give nothing.
    expect(needed({ defaultValue: { formula: '1' } })).toEqual(STAYS);
    const base = on(list('l', ['f', 'free']), detail('d', { s: ['f', 'free'] }));
    const elsewhere = configOf({ pages: [base.page] }, [typeWith({})]);
    expect([...mustStay(elsewhere, [])]).toEqual([]);
    // A field the form does not show, and a type the user does not have, name nothing.
    const other = configOf({ pages: [page(form('f', { s: ['free'] }))] }, [typeWith({})]);
    expect([...mustStay(other, [])]).toEqual([]);
    expect([...mustStay({ ...other, recordTypes: [] }, [])]).toEqual([]);
  });

  it('stay 6: with a literal that fits, in a form that creates, it can go', () => {
    const uuid = '0190a000-0000-7000-8000-000000000001';
    const fitting: [ResolvedField['type'], unknown][] = [
      ['text', 'new'],
      ['longText', 'two\nlines'],
      ['email', 'a@example.com'],
      ['phone', '+31 20 123 4567'],
      ['url', 'https://example.com'],
      ['number', 0],
      ['date', '2026-02-28'],
      ['dateTime', '2026-02-28T10:00:00+02:00'],
      ['choice', 'red'],
      ['reference', uuid],
      ['user', uuid],
      ['orgUnit', uuid],
    ];
    const options = [{ id: 'red', label: { en: 'Red' } }];
    for (const [type, value] of fitting) {
      expect(needed({ type, options }, { value }), type).toEqual([]);
    }
    // A company stays always.
    expect(needed({ type: 'legalEntity' }, { value: uuid })).toEqual(STAYS);
  });

  it('stay 7: the same in a form that edits: an edit fills in no default', () => {
    expect(needed({}, { value: 'new' }, 'edit')).toEqual(STAYS);
    expect(needed({}, { value: 'new' }, null)).toEqual(STAYS);
  });

  it('stay 8: an amount takes no default', () => {
    expect(needed({ type: 'money' }, { value: 5 })).toEqual(STAYS);
    expect(needed({ type: 'money' }, { value: { amount: 5, currency: 'EUR' } })).toEqual(STAYS);
  });

  it('stay 9: nor does a list of choices', () => {
    const options = [{ id: 'red', label: { en: 'Red' } }];
    expect(needed({ type: 'multiChoice', options }, { value: 'red' })).toEqual(STAYS);
    expect(needed({ type: 'multiChoice', options }, { value: ['red'] })).toEqual(STAYS);
  });

  it('stay 10: a literal that does not fit the type', () => {
    const refused: [ResolvedField['type'], unknown][] = [
      ['text', ''],
      ['text', '  '],
      ['text', 'two\nlines'],
      ['text', 7],
      ['text', null],
      ['text', 'x'.repeat(501)],
      ['number', '7'],
      ['number', 2 ** 60],
      ['email', 'nobody'],
      ['phone', 'call me'],
      ['url', 'javascript:alert(1)'],
      ['date', '2026-02-30'],
      ['date', ' 2026-02-28'],
      ['date', '0050-01-01'],
      ['dateTime', '2026-02-28'],
      ['dateTime', ' 2026-02-28T10:00:00Z'],
      ['dateTime', '0050-01-01T10:00:00Z'],
      ['choice', 'blue'],
      ['choice', ' red'],
      ['reference', 'nobody'],
      ['reference', '0190A000-0000-7000-8000-000000000001'],
    ];
    const options = [{ id: 'red', label: { en: 'Red' } }];
    for (const [type, value] of refused) {
      expect(needed({ type, options }, { value }), `${type} ${value}`).toEqual(STAYS);
    }
  });

  it('stay 11: a default that can be empty: a variable, a payload, another record', () => {
    expect(needed({}, { var: 'page.name' })).toEqual(STAYS);
    expect(needed({ type: 'user' }, { var: 'user.id' })).toEqual(STAYS);
    expect(needed({}, { field: 'name' })).toEqual(STAYS);
    const node = form('form', { s: ['f', 'free'] });
    const copyFrom = [{ typeId: TYPE, recordId: { value: 'r' }, fields: [{ from: 'g', to: 'f' }] }];
    const settings = { ...node.settings, mode: 'create', copyFrom } as BlockNode['settings'];
    const config = configOf({ pages: [page({ ...node, settings })] }, [typeWith({})]);
    expect([...mustStay(config, [])]).toEqual(STAYS);
    // Settings of any shape: nothing throws, and in doubt the field stays.
    for (const defaults of [
      null,
      'x',
      [null],
      [7],
      [{ field: 'f' }],
      [{ field: 'f', from: 'x' }],
    ]) {
      const odd = { ...node.settings, mode: 'create', defaults } as BlockNode['settings'];
      const from = configOf({ pages: [page({ ...node, settings: odd })] }, [typeWith({})]);
      expect([...mustStay(from, [])], JSON.stringify(defaults)).toEqual(STAYS);
    }
  });

  it('stay 12: what the form never asks for can go: a boolean, a number of the store, read-only', () => {
    expect(needed({ type: 'boolean' })).toEqual([]);
    expect(needed({ autoNumber: { prefix: 'A' } })).toEqual([]);
    expect(needed({ readonly: true })).toEqual([]);
  });

  it('stay 13: the last column, and the last field', () => {
    const base = on(
      list('l', ['x', 'y']),
      form('f', { one: ['x'], last: ['y'] }),
      board('b', ['x']),
    );
    for (const key of ['l#columns', 'f#fields']) {
      expect(change(base, [hide(key, 'x'), hide(key, 'y')]), key).toEqual(stay);
      const swap = [hide(key, 'x'), show(key, 'x'), hide(key, 'y')];
      expect(after(base, swap), key).toEqual({ [key]: said([], ['y']) });
    }
    // Marked as hidden, and drawn all the same since the other is gone: it cannot be hidden.
    const layout = { 'l#columns': said([], ['y']) };
    expect(change(on(list('l', ['y'])), [hide('l#columns', 'y')], { layout })).toEqual(stay);
    // One that is marked but kept counts as visible.
    const marked = { layout: { 'l#columns': said([], ['x']) }, keep: ['l#columns/x'] };
    expect(change(base, [hide('l#columns', 'y')], marked)).toHaveProperty('layout');
    // A card may have no field.
    expect(change(base, [hide('b#cardFieldIds', 'x')])).toHaveProperty('layout');
  });

  it('stay 14: the last tab without a feature', () => {
    const base = on(tabs('t', ['a', 'b', 'c'], { a: 'orders' }));
    const three = ['a', 'b', 'c'].map((id) => hide('t#tabs', id));
    // `a` may not be drawn, so it does not do as the last.
    expect(change(base, [hide('t#tabs', 'b'), hide('t#tabs', 'c')])).toEqual(stay);
    expect(change(base, [hide('t#tabs', 'a'), hide('t#tabs', 'b')])).toHaveProperty('layout');
    const every = on(tabs('t', ['a', 'b', 'c'], { a: 'orders', b: 'orders', c: 'orders' }));
    expect(change(every, three.slice(0, 2))).toHaveProperty('layout');
    expect(change(every, three)).toEqual(stay);
  });

  it('stay 15: a group that is kept does not go with the last thing in it', () => {
    const base = nav(item('g', [item('h', items('a', 'b')), item('c')]), item('d'));
    const keep = kept(base, 'g');
    expect([...keep]).toEqual(['g']);
    const emptied = [hide('g', 'c'), hide('h', 'a'), hide('h', 'b')];
    expect(change(base, emptied, { keep })).toEqual(stay);
    expect(change(base, [hide('g', 'c'), hide('g', 'h')], { keep })).toEqual(stay);
    expect(change(base, [hide('g', 'h'), hide('g', 'c')], { keep })).toEqual(stay);
    expect(change(base, emptied.slice(1), { keep })).toHaveProperty('layout');
    expect(change(base, emptied)).toHaveProperty('layout');
    const back = [...emptied.slice(0, 2), show('g', 'c'), hide('h', 'b')];
    expect(change(base, back, { keep })).toHaveProperty('layout');

    // Emptied before the company kept it: the first thing by the user's order is there again.
    const layout = { g: said([], ['c']), h: said(['b', 'a'], ['a', 'b']) };
    const now = cut(base, layout, { keep });
    expect(menuText(applyPersonalNav(base.nav, now, NOTHING_OWN))).toBe('g(h(b)) d');
    expect(cut(base, now, { keep })).toEqual(now);
    expect(change(base, [hide('h', 'b')], { layout, keep })).toEqual(stay);
    const other = after(base, [show('h', 'a'), hide('h', 'b')], { layout, keep });
    expect(menuText(applyPersonalNav(base.nav, other, NOTHING_OWN))).toBe('g(h(a)) d');
    // Hidden once it need not stay any more, it is hidden: once more changes nothing.
    const again = [show('h', 'a'), hide('h', 'b'), hide('h', 'b')];
    expect(after(base, again, { layout, keep })).toEqual(other);
    // One with a page of its own stands without anything in it.
    const paged = nav(item('g', items('a'), 'own-page'));
    expect(change(paged, [hide('g', 'a')], { keep: ['g'] })).toHaveProperty('layout');
  });

  it('stay 16: what is drawn although it is marked, as the last one, does not go with a change', () => {
    // The third column is gone, and the two that are left are both marked: x is drawn.
    const base = on(list('l', ['x', 'y']), tabs('t', ['a', 'b'], { b: 'orders' }));
    const layout = { 'l#columns': said([], ['gone', 'x', 'y']), 't#tabs': said([], ['a']) };
    const drawn = (by: PersonalLayout) =>
      columnsOf(applyPersonalPage(base.page, cut(base, by), NOTHING_OWN), 'l');
    expect(drawn(layout)).toEqual(['x']);
    const shown = after(base, [show('l#columns', 'y')], { layout });
    expect(shown).toEqual({ ...layout, 'l#columns': said([], ['gone']) });
    expect(drawn(shown)).toEqual(['x', 'y']);
    const placed = after(base, [place('l#columns', 'x', 'y')], { layout });
    expect(drawn(placed)).toEqual(['x']);
    expect(placed['l#columns']).toEqual(said(['y', 'x'], ['gone', 'y']));
    // Sent twice, with a first operation that changes nothing the first time.
    const ops = [show('t#tabs', 'b'), hide('t#tabs', 'b')];
    const once = after(base, ops, { layout });
    expect(once['t#tabs']).toEqual(said([], ['b']));
    expect(after(base, ops, { layout: once })).toEqual(once);

    // The same in a group that is kept: a stands for it, two groups down.
    const menu = nav(item('g', [item('h', items('a', 'b')), item('c')]), item('d'));
    const keep = kept(menu, 'g');
    const emptied = { g: said([], ['c', 'h']), h: said([], ['a', 'b']) };
    const text = (by: PersonalLayout) =>
      menuText(applyPersonalNav(menu.nav, cut(menu, by, { keep }), NOTHING_OWN));
    const more = (op: PersonalOp) => text(after(menu, [op], { layout: emptied, keep }));
    expect(text(emptied)).toBe('g(h(a)) d');
    expect(more(show('g', 'c'))).toBe('g(h(a) c) d');
    expect(more(show('h', 'b'))).toBe('g(h(a b)) d');
    expect(more(place('g', 'c', null))).toBe('g(h(a)) d');
    expect(more(place('h', 'a', 'b'))).toBe('g(h(a)) d');
    // The mark of what the company keeps stays, for the day it need not stay any more.
    const marked = { layout: { root: said([], ['g']) }, keep };
    expect(after(menu, [place('root', 'd', null)], marked)).toEqual({
      root: said(['d', 'g'], ['g']),
    });
  });
});

describe('cutting', () => {
  it('cut 1: a change keeps the ids that are gone, at their places, and containers too', () => {
    const full = nav(...items('a', 'gone', 'b', 'c'));
    const layout = after(full, [place('root', 'gone', 'b'), hide('root', 'gone')]);
    const role = nav(...items('a', 'b', 'c'));
    const more = { ...layout, 'gone-too': said(['x'], ['y']) };
    const laid = after(role, [place('root', 'c', null)], { layout: more });
    expect(laid).toEqual({
      root: said(['c', 'a', 'b', 'gone'], ['gone']),
      'gone-too': said(['x'], ['y']),
    });
    // It goes along with the one it stands behind, not to the end.
    const first = after(role, [place('root', 'b', null)], { layout });
    expect(first).toEqual({ root: said(['b', 'gone', 'a', 'c'], ['gone']) });
    // The role comes back, and with it what the user arranged.
    const back = applyPersonalNav(full.nav, after(full, [show('root', 'gone')], { layout: laid }), {
      ...NOTHING_OWN,
    });
    expect(menuText(back)).toBe('c a b gone');
  });

  it('cut 2: past half of the limit the ids that are gone go', () => {
    const base = nav(...items('a', 'b'));
    const half = PERSONAL_LIMITS.layoutBytes / 2;
    /** A layout that is `bytes` long once `a` is hidden. */
    const filled = (bytes: number) => {
      const bare = JSON.stringify({ gone: said(['']), root: said([], ['a']) }).length;
      return { gone: said(['x'.repeat(bytes - bare)]) };
    };
    const at = after(base, [hide('root', 'a')], { layout: filled(half) });
    expect(JSON.stringify(at)).toHaveLength(half);
    expect(at).toHaveProperty('gone');
    const past = after(base, [hide('root', 'a')], { layout: filled(half + 1) });
    expect(past).toEqual({ root: said([], ['a']) });
    // Above the whole limit too: it is cut before it is judged.
    const above = { layout: filled(3 * half) };
    expect(after(base, [hide('root', 'a')], above)).toEqual({ root: said([], ['a']) });
  });

  it('cut 3: containers and ids of nobody, of another place or twice go', () => {
    const base = on(block('box', { children: blocks('p', 'q') }), list('l', ['x']), list('no', []));
    const own: PersonalOwn = { fields: ownFields(['mine']).fields, pages: [{ id: 'my-page' }] };
    const layout = {
      'top/children': said(['p', 'l', 'box', 'l'], ['nobody', 'x', 'my-page']),
      'box/children': said(['mine', 'q'], ['q', 'q', 'box']),
      'l#columns': said(['mine', 'gone', 'x']),
      'l#fields': said(['x']),
      'no#columns': said(['mine']),
      'nobody/children': said(['p'], ['q']),
      root: said(['my-page']),
      constructor: said(['p']),
    };
    expect(cut(base, layout, { own })).toEqual({
      'top/children': said(['l', 'box']),
      'box/children': said(['q'], ['q']),
      'l#columns': said(['mine', 'x']),
    });
    const theirs = { own: ownFields(['mine'], OTHER_TYPE) };
    expect(cut(base, layout, theirs)['l#columns']).toEqual(said(['x']));
    // Own pages at the top of the menu alone.
    const menu = nav(item('g', items('c')));
    const pages = { root: said(['my-page', 'g']), g: said(['my-page', 'c'], ['my-page']) };
    expect(cut(menu, pages, { own })).toEqual({ root: said(['my-page', 'g']), g: said(['c']) });
  });

  it('cut 4: the hidden mark of what must stay goes, and that of the last one', () => {
    const base = on(
      ...[
        tabs('t', ['a', 'b'], { a: 'orders' }),
        list('l', ['x', 'y']),
        form('f', { s: ['x', 'y'] }),
      ],
      block('n'),
    );
    const layout = {
      'top/children': said([], ['n', 'l']),
      't#tabs': said(['b', 'a'], ['a', 'b']),
      'l#columns': said(['y', 'x'], ['x', 'y']),
      'f#fields': said([], ['x']),
    };
    const config = { navigation: [], pages: [base.page], recordTypes: [] };
    const keep = [...mustStay(config, ['n']), 'f#fields/x'];
    const now = cut(base, layout, { keep });
    expect(now).toEqual({
      'top/children': said([], ['l']),
      't#tabs': said(['b', 'a'], ['a']),
      'l#columns': said(['y', 'x'], ['x']),
    });
    const drawn = applyPersonalPage(base.page, now, NOTHING_OWN);
    expect(tabsOf(drawn, 't')).toEqual(['b']);
    // A field that is kept in a form is not kept in a list.
    expect(cut(base, layout, { keep: ['f#fields/x', 'x'] })['l#columns']?.hidden).toEqual(['x']);
  });

  it('cut 5: twice is once', () => {
    const base = on(tabs('t', ['a', 'b']), detail('d', { one: ['x', 'y'], last: ['z'] }));
    const own = ownFields(['mine', 'mine2']);
    const layout = {
      't#tabs': said(['gone', 'b', 'b'], ['b', 'a', 'gone']),
      'd#fields': said(['mine', 'gone', 'y', 'mine2'], ['x', 'y', 'z', 'mine', 'mine2']),
      gone: said(['a']),
    };
    const once = cut(base, layout, { own });
    // x has no place, so it is the first of the first section: it stays.
    expect(once['d#fields']).toEqual(said(['mine', 'y', 'mine2'], ['y', 'z', 'mine', 'mine2']));
    expect(cut(base, once, { own })).toEqual(once);
    expect(cut(base, NO_LAYOUT, { own })).toEqual({});
  });

  it('cut 6: a layout and its cut draw the same', () => {
    const own: PersonalOwn = { ...ownFields(['mine', 'mine2']), pages: [{ id: 'my-page' }] };
    const base = on(
      tabs('t', ['a', 'b', 'c'], { c: 'orders' }),
      detail('d', { one: ['x', 'y'], two: ['m'], last: ['z'] }),
      list('l', ['x', 'y']),
    );
    const layout = {
      'top/children': said(['l', 'nobody', 't'], ['x']),
      't#tabs': said(['c', 'gone', 'b'], ['a', 'b']),
      'd#fields': said(['gone', 'y', 'gone2', 'mine', 'm', 'mine2'], ['m', 'gone']),
      'l#columns': said(['mine', 'y', 'mine'], ['x', 'y', 'gone']),
    };
    const drawn = (by: PersonalLayout) => applyPersonalPage(base.page, by, own);
    expect(drawn(cut(base, layout, { own }))).toEqual(drawn(layout));
    expect(drawn(layout)).not.toEqual(base.page);

    const menu = nav(item('a'), item('g', items('b', 'c')), item('d'));
    const nested = { root: said(['d', 'x', 'my-page'], ['a']), g: said(['c', 'a'], ['b', 'x']) };
    const laid = menuText(applyPersonalNav(menu.nav, nested, own));
    expect(laid).toBe('g(c) d my-page');
    expect(menuText(applyPersonalNav(menu.nav, cut(menu, nested, { own }), own))).toBe(laid);
  });

  it('cut 7: 5,000 nested items and blocks do not overflow, and each is read a fixed number of times', () => {
    const visitsOf = (depth: number) => {
      let visits = 0;
      let deep = block('in', { children: blocks('a', 'b') });
      for (let i = depth; i > 0; i -= 1) {
        const children = [deep];
        deep = block(`n${i}`);
        Object.defineProperty(deep, 'children', {
          ...{ enumerable: true, configurable: true },
          get: () => {
            visits += 1;
            return children;
          },
        });
      }
      const base = { page: { ...page(), root: deep } };
      const ops = Array.from({ length: 50 }, (_, i) =>
        i % 2 === 0 ? hide('in/children', 'a') : place('in/children', 'b', null),
      );
      const result = applyPersonalOps(base, {}, ops, NOTHING_OWN, new Set(['in']));
      expect(result).toEqual({ layout: { 'in/children': said(['b', 'a'], ['a']) } });
      return visits;
    };
    // A pass and not one for each operation.
    expect(visitsOf(5000)).toBeLessThanOrEqual(5 * 5000);

    let menu = item('in', items('a', 'b'));
    for (let i = 0; i < 5000; i += 1) menu = item(`g${i}`, [menu]);
    const keep = mustStay({ navigation: [menu], pages: [], recordTypes: [] }, ['g4999']);
    expect([...keep]).toEqual(['g4999']);
    const both = [hide('in', 'a'), hide('in', 'b')];
    const refused = applyPersonalOps(nav(menu), {}, both, NOTHING_OWN, keep);
    expect(refused).toEqual({ issue: 'must_stay' });
    const marked = { in: said([], ['a', 'b']) };
    expect(reconcileLayout(nav(menu), marked, NOTHING_OWN, keep)).toEqual({ in: said([], ['b']) });
  });
});
