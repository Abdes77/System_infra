// `withOwnPages`: a user's own pages behind the menu their role gives them (Q47.306).
import type { NavGroup, NavItem } from '@erp/ui';
import { describe, expect, it } from 'vitest';
import { type OwnPageEntry, ownPageHref, ownPageIdOf, withOwnPages } from '../../src/index.ts';

const link = (key: string, over: Partial<NavItem> = {}): NavItem => ({
  key,
  label: key,
  href: `/p/${key}`,
  active: false,
  ...over,
});
const menu = (): NavGroup[] => [
  {
    key: 'main',
    items: [
      link('home', { active: true }),
      { key: 'sales', label: 'Sales', children: [link('deals')] },
      link('inbox', { badge: { count: 2, text: '2 items' } }),
    ],
  },
  { key: 'admin', label: 'Administration', items: [link('settings')] },
];
const own = (id: string, position = 0, title = id): OwnPageEntry => ({ id, title, position });
const keys = (groups: NavGroup[]) => groups.map((g) => [g.key, ...g.items.map((i) => i.key)]);
const added = (groups: NavGroup[]) => groups[0]?.items.slice(3) ?? [];

function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) frozen(inner);
    Object.freeze(value);
  }
  return value;
}

describe('the address of an own page', () => {
  it('own pages: the address is /my/<id> and is read back', () => {
    expect(ownPageHref('p1')).toBe('/my/p1');
    expect(ownPageIdOf('/my/p1')).toBe('p1');
    expect(ownPageIdOf('/my/p1/')).toBe('p1');
    expect(ownPageIdOf(ownPageHref('a b/c'))).toBe('a b/c');
  });

  it('own pages: any other path is no own page', () => {
    for (const path of ['/', '/my', '/my/', '/my/p1/x', '/my/p1//', '/p/p1', '/x/my/p1', '/my/%']) {
      expect(ownPageIdOf(path)).toBeNull();
    }
  });
});

describe('own pages in the menu', () => {
  it('own pages: none gives the very same object', () => {
    const groups = menu();
    expect(withOwnPages(groups, [], '/')).toBe(groups);
  });

  it('own pages: absent gives the very same object', () => {
    const groups = menu();
    expect(withOwnPages(groups, undefined, '/')).toBe(groups);
  });

  it('own pages: stand by position, not by title or the order given', () => {
    const pages = [own('a', 3, 'Alpha'), own('b', 1, 'Zulu'), own('c', 2, 'Mike')];
    expect(added(withOwnPages(menu(), pages, '/')).map((i) => i.key)).toEqual(['b', 'c', 'a']);
  });

  it('own pages: equal positions stand by id', () => {
    const pages = [own('c', 1, 'A'), own('a', 1, 'C'), own('b', 1, 'B'), own('d', 0)];
    expect(added(withOwnPages(menu(), pages, '/')).map((i) => i.key)).toEqual(['d', 'a', 'b', 'c']);
  });

  it('own pages: stand behind the modules and before the group admin', () => {
    const groups = menu();
    const result = withOwnPages(groups, [own('mine')], '/');
    expect(keys(result)).toEqual([
      ['main', 'home', 'sales', 'inbox', 'mine'],
      ['admin', 'settings'],
    ]);
    expect(result[0]?.items.slice(0, 3)).toEqual(groups[0]?.items);
    expect(result[1]).toBe(groups[1]);
    expect(added(result)).toStrictEqual([
      { key: 'mine', label: 'mine', href: '/my/mine', active: false },
    ]);
  });

  it('own pages: without a group main one is made in front', () => {
    const admin = menu().slice(1);
    expect(keys(withOwnPages(admin, [own('mine')], '/'))).toEqual([
      ['main', 'mine'],
      ['admin', 'settings'],
    ]);
    expect(keys(withOwnPages([], [own('mine')], '/'))).toEqual([['main', 'mine']]);
  });

  it('own pages: the one of the address is active and no other entry changes', () => {
    const result = withOwnPages(menu(), [own('a'), own('ab')], '/my/a');
    expect(added(result).map((i) => i.active)).toEqual([true, false]);
    expect(result[0]?.items[0]?.active).toBe(true);
    expect(
      added(withOwnPages(menu(), [own('a'), own('ab')], '/my/ab')).map((i) => i.active),
    ).toEqual([false, true]);
  });

  it('own pages: active with a slash behind the address', () => {
    expect(added(withOwnPages(menu(), [own('a')], '/my/a/'))[0]?.active).toBe(true);
  });

  it('own pages: an address below a page marks none', () => {
    expect(added(withOwnPages(menu(), [own('a')], '/my/a/x'))[0]?.active).toBe(false);
  });

  it('own pages: a title in Arabic letters stays that text', () => {
    const title = 'صفحتي';
    expect(added(withOwnPages(menu(), [own('a', 0, title)], '/'))[0]?.label).toBe(title);
  });

  it('own pages: a title like markup or a translation key stays that text', () => {
    const titles = ['<img src=x onerror=alert(1)>', 'shell:settings.menu', '{{count}}'];
    const pages = titles.map((title, i) => own(`p${i}`, i, title));
    expect(added(withOwnPages(menu(), pages, '/')).map((i) => i.label)).toEqual(titles);
  });

  it('own pages: thirty all stand, in order', () => {
    const pages = Array.from({ length: 30 }, (_, i) => own(`p${i}`, 30 - i));
    expect(added(withOwnPages(menu(), pages, '/')).map((i) => i.key)).toEqual(
      pages.map((p) => p.id).reverse(),
    );
  });

  it('own pages: the input frozen deep is not changed', () => {
    const groups = frozen(menu());
    const pages = frozen([own('b', 2), own('a', 1)]);
    const result = withOwnPages(groups, pages, '/my/a');
    expect(groups).toEqual(menu());
    expect(pages.map((p) => p.id)).toEqual(['b', 'a']);
    expect(added(result).map((i) => i.key)).toEqual(['a', 'b']);
  });

  it('own pages: an id already the key of an entry is left out, the entry stays', () => {
    const groups = menu();
    const result = withOwnPages(
      groups,
      [own('inbox'), own('deals'), own('settings'), own('n')],
      '/',
    );
    expect(keys(result)).toEqual([
      ['main', 'home', 'sales', 'inbox', 'n'],
      ['admin', 'settings'],
    ]);
    expect(result[0]?.items.slice(0, 3)).toEqual(groups[0]?.items);
    // Nothing left to add: no empty group `main` is made.
    const admin = menu().slice(1);
    expect(withOwnPages(admin, [own('settings')], '/')).toBe(admin);
  });

  it('own pages: applied twice gives the same', () => {
    const pages = [own('b', 2), own('a', 1)];
    const once = withOwnPages(menu(), pages, '/my/a');
    expect(withOwnPages(once, pages, '/my/a')).toEqual(once);
  });
});
