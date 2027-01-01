// `menuOf`: the company's items and the modules' entries as one menu (autobuild/steps/
// TUI01A-DESIGN.md section 4). Each rule alone, then together; then a member's own arrangement.
import { readFileSync } from 'node:fs';
import type { MeShell } from '@erp/api-contract';
import type { ResolvedNavItem } from '@erp/config';
import { initI18n } from '@erp/i18n';
import { NAV_ICONS, type NavGroup, type NavItem } from '@erp/ui';
import { describe, expect, it } from 'vitest';
import { type MenuOptions, menuOf } from '../../src/index.ts';

const i18n = await initI18n({
  fetcher: async (url) => ({
    ok: true,
    json: async () => JSON.parse(readFileSync(`packages/i18n${url}`, 'utf8')) as unknown,
  }),
});
await i18n.loadLanguages('ar-XB');

const item = (
  id: string,
  label: string | Record<string, string>,
  pageId?: string,
  children: ResolvedNavItem[] = [],
  icon?: string,
): ResolvedNavItem => ({
  id,
  key: id,
  label: typeof label === 'string' ? { en: label } : label,
  ...(pageId ? { pageId } : {}),
  ...(icon ? { icon } : {}),
  children,
});

type Entry = MeShell['menu'][number];
const entry = (key: string, over: Partial<Entry> = {}): Entry => ({
  key,
  labelKey: `test:${key}`,
  to: `/${key}`,
  ...over,
});
const locked = (key: string, over: Partial<Entry> = {}): Entry =>
  entry(key, { to: `/module/${key}`, locked: 'plan', ...over });
const settings = entry('settings', {
  labelKey: 'shell:settings.menu',
  group: 'admin',
  icon: 'settings',
});
const shellOf = (menu: Entry[], numbers: MeShell['numbers'] = []): MeShell => ({
  user: [],
  settings: [],
  menu,
  numbers,
  ask: false,
});

/** The menu in a language; a key of the namespace `test` is its own text. */
function menu(
  navigation: ResolvedNavItem[],
  shell: MeShell | undefined,
  over: Partial<MenuOptions> & { lang?: string } = {},
): NavGroup[] {
  const { lang = 'en' } = over;
  return menuOf(navigation, shell, {
    t: (key, options) =>
      key.startsWith('test:') ? key.slice(5) : i18n.t(key, { lng: lang, ...options }),
    activePageId: null,
    pathname: '/',
    ...over,
    lang,
  });
}

/** One line per entry: `label -> address`, a lock as `!`, a number in brackets, indented by level. */
function lines(items: readonly NavItem[], indent = ''): string[] {
  return items.flatMap((i) => [
    `${indent}${i.label}${i.href ? ` -> ${i.href}` : ''}${i.locked ? ` ! ${i.locked.text}` : ''}${
      i.badge ? ` (${i.badge.count}: ${i.badge.text})` : ''
    }`,
    ...lines(i.children ?? [], `${indent}  `),
  ]);
}
const drawn = (groups: NavGroup[]) =>
  groups.flatMap((g) => [`[${g.key}${g.label ? `: ${g.label}` : ''}]`, ...lines(g.items)]);

const company = [
  item('c-home', 'Home', 'home'),
  item('c-sales', 'Sales', undefined, [
    item('c-deals', 'Deals', 'deals'),
    item('c-cal', 'Planning', 'cal'),
  ]),
];
const HOME = 'Home -> /p/home';

describe('the menu', () => {
  it('without an answer of the server is the company’s own', () => {
    expect(drawn(menu(company, undefined))).toEqual([
      '[main]',
      HOME,
      'Sales',
      '  Deals -> /p/deals',
      '  Planning -> /p/cal',
    ]);
  });

  it('rule 1: the company’s items, then the open modules in their order, then the locked ones', () => {
    const shell = shellOf([locked('ads'), entry('inbox'), locked('desk'), entry('tasks')]);
    expect(drawn(menu([company[0] as ResolvedNavItem], shell))).toEqual([
      '[main]',
      HOME,
      'inbox -> /inbox',
      'tasks -> /tasks',
      'ads -> /module/ads ! Not in your plan',
      'desk -> /module/desk ! Not in your plan',
    ]);
  });

  it('rule 2: the entries of administration are a group with a name', () => {
    expect(
      drawn(menu([company[0] as ResolvedNavItem], shellOf([settings, entry('inbox')]))),
    ).toEqual([
      '[main]',
      HOME,
      'inbox -> /inbox',
      '[admin: Administration]',
      'Settings -> /settings',
    ]);
  });

  it('rule 3: a locked module takes the place of the items that open its page, at every level', () => {
    const top = item('c-top', 'Agenda', 'cal');
    const shell = shellOf([locked('calendar', { pageId: 'cal', locked: 'trial' })]);
    expect(drawn(menu([...company, top], shell))).toEqual([
      '[main]',
      HOME,
      'Sales',
      '  Deals -> /p/deals',
      '  Planning -> /module/calendar ! Not in your present offer',
      'Agenda -> /module/calendar ! Not in your present offer',
    ]);
    // An item that has subpages keeps them: only its own page is locked.
    const parent = item('c-top', 'Agenda', 'cal', [item('c-day', 'Day', 'day')]);
    expect(drawn(menu([parent], shell))).toEqual([
      '[main]',
      'Agenda',
      '  Agenda -> /module/calendar ! Not in your present offer',
      '  Day -> /p/day',
    ]);
    // The company's app has no item for the page: the module stands behind the others.
    expect(drawn(menu([company[0] as ResolvedNavItem], shell))).toEqual([
      '[main]',
      HOME,
      'calendar -> /module/calendar ! Not in your present offer',
    ]);
  });

  const COMPANY_SETTINGS = [item('c-types', 'Types', 'types'), item('c-tags', 'Tags', 'tags')];
  for (const lang of ['en', 'ar-XB']) {
    it(`rule 4: one "Settings", not two (${lang})`, () => {
      const t = (key: string) => i18n.t(key, { lng: lang });
      const admin = `[admin: ${t('shell:settings.administration')}]`;
      const all = `  ${t('shell:settings.all')} -> /settings`;
      const menuWith = (own: ResolvedNavItem) =>
        drawn(menu([company[0] as ResolvedNavItem, own], shellOf([settings]), { lang }));
      const joined = ['[main]', HOME, admin, t('shell:settings.menu'), all];
      // The company's label is only there in English: in another language the two differ on screen.
      expect(menuWith(item('c-set', 'Settings', undefined, COMPANY_SETTINGS))).toEqual([
        ...joined,
        '  Types -> /p/types',
        '  Tags -> /p/tags',
      ]);
      // With a page of its own: that one first.
      expect(menuWith(item('c-set', 'Settings', 'own', COMPANY_SETTINGS))).toEqual([
        ...joined,
        '  Settings -> /p/own',
        '  Types -> /p/types',
        '  Tags -> /p/tags',
      ]);
      expect(menuWith(item('c-set', 'Settings', 'own'))).toEqual([
        ...joined,
        '  Settings -> /p/own',
      ]);
      // The same label in the language on screen, and another one in English.
      const here = { en: lang === 'en' ? 'Settings' : 'Set-up', [lang]: t('shell:settings.menu') };
      expect(menuWith(item('c-set', here, undefined, COMPANY_SETTINGS))).toHaveLength(7);
      // A company item without a page and without children is not drawn: the entry stays as it is.
      expect(menuWith(item('c-set', 'Settings'))).toEqual([
        '[main]',
        HOME,
        admin,
        `${t('shell:settings.menu')} -> /settings`,
      ]);
      // Another label: apart.
      expect(menuWith(item('c-set', 'Set-up', undefined, COMPANY_SETTINGS))).toEqual([
        '[main]',
        HOME,
        'Set-up',
        '  Types -> /p/types',
        '  Tags -> /p/tags',
        admin,
        `${t('shell:settings.menu')} -> /settings`,
      ]);
    });
  }

  it('rule 4 joins top-level items only, and nothing without the entry', () => {
    const inside = item('c-x', 'Office', undefined, [item('c-set', 'Settings', 'own')]);
    expect(drawn(menu([inside], shellOf([settings])))).toEqual([
      '[main]',
      'Office',
      '  Settings -> /p/own',
      '[admin: Administration]',
      'Settings -> /settings',
    ]);
    expect(drawn(menu([item('c-set', 'Settings', 'own')], shellOf([entry('inbox')])))).toEqual([
      '[main]',
      'Settings -> /p/own',
      'inbox -> /inbox',
    ]);
  });

  it('the rules together, with the numbers at pages and entries', () => {
    const navigation = [
      ...company,
      item('c-set', 'Settings', undefined, [item('c-types', 'Types', 'types')]),
    ];
    const text = 'common:items';
    const shell = shellOf(
      [settings, locked('calendar', { pageId: 'cal' }), locked('ads'), entry('inbox')],
      [
        { key: 'inbox', count: 1, textKey: text },
        { key: 'deals', pageId: 'deals', count: 100, textKey: text },
      ],
    );
    expect(drawn(menu(navigation, shell))).toEqual([
      '[main]',
      HOME,
      'Sales',
      '  Deals -> /p/deals (100: 100 items)',
      '  Planning -> /module/calendar ! Not in your plan',
      `inbox -> /inbox (1: ${i18n.t(text, { count: 1 })})`,
      'ads -> /module/ads ! Not in your plan',
      '[admin: Administration]',
      'Settings',
      '  All settings -> /settings',
      '  Types -> /p/types',
    ]);
  });

  it('draws the icon of an item before that of the module, and none for an unknown name', () => {
    const [main] = menu(
      [
        item('a', 'A', 'a', [], 'briefcase'),
        item('b', 'B', 'cal', [], 'sun'),
        item('c', 'C', 'c', [], 'no-such-icon'),
        item('d', 'D', undefined, [item('d1', 'D1', 'd1', [], 'tag')], 'folder'),
      ],
      shellOf([
        locked('calendar', { pageId: 'cal', icon: 'calendar' }),
        entry('i', { icon: 'inbox' }),
      ]),
    );
    const icons = main?.items.map((i) => i.icon);
    expect(icons).toEqual([
      NAV_ICONS.briefcase,
      NAV_ICONS.sun,
      undefined,
      NAV_ICONS.folder,
      NAV_ICONS.inbox,
    ]);
    expect(main?.items[3]?.children?.[0]?.icon).toBe(NAV_ICONS.tag);
    // The module's own icon where the company's item has none.
    const [plain] = menu(
      [item('b', 'B', 'cal')],
      shellOf([locked('calendar', { pageId: 'cal', icon: 'calendar' })]),
    );
    expect(plain?.items[0]?.icon).toBe(NAV_ICONS.calendar);
  });

  it('marks the open entry, also under its address, and the way to it', () => {
    const active = (pathname: string, activePageId: string | null = null) => {
      const groups = menu(
        [...company, item('c-set', 'Settings', 'own')],
        shellOf([settings, entry('inbox'), entry('rules', { to: '/inbox/rules' })]),
        { pathname, activePageId },
      );
      const open = (items: readonly NavItem[]): string[] =>
        items.flatMap((i) => (i.active ? [i.key, ...open(i.children ?? [])] : []));
      return groups.flatMap((g) => open(g.items));
    };
    expect(active('/inbox')).toEqual(['inbox']);
    expect(active('/inbox/rules/3')).toEqual(['rules']);
    expect(active('/inboxes')).toEqual([]);
    expect(active('/settings/members')).toEqual(['settings', 'settings:page']);
    expect(active('/p/own', 'own')).toEqual(['settings', 'c-set']);
  });

  it('leaves out an entry, and a number, whose text is not loaded', () => {
    const shell = shellOf(
      [entry('inbox'), entry('late')],
      [{ key: 'inbox', count: 2, textKey: 'late:n' }],
    );
    const ready: MenuOptions['ready'] = (text) =>
      !('labelKey' in text ? text.labelKey : text.textKey).includes('late');
    expect(drawn(menu([], shell, { ready }))).toEqual(['[main]', 'inbox -> /inbox']);
  });
});

describe('a menu a member arranged', () => {
  const navigation = [item('a', 'A', 'a'), item('b', 'B', 'b'), item('c', 'C', 'c')];
  const shell = shellOf([entry('inbox'), locked('ads')]);
  const keys = (order: string[], hidden: string[] = [], items = navigation, answer = shell) =>
    menu(items, answer, { own: { order, hidden } }).flatMap((g) => g.items.map((i) => i.key));

  it('has the member’s order', () => {
    expect(keys(['ads', 'c', 'inbox', 'b', 'a'])).toEqual(['ads', 'c', 'inbox', 'b', 'a']);
  });

  it('leaves out what is hidden', () => {
    expect(keys(['c', 'b', 'a', 'inbox', 'ads'], ['b', 'ads'])).toEqual(['c', 'a', 'inbox']);
    expect(keys([], ['a', 'inbox'])).toEqual(['b', 'c', 'ads']);
  });

  it('adds nothing: an unknown key, one twice, or a page the member lost', () => {
    expect(keys(['x', 'c', 'c', 'a', 'gone', 'b', 'inbox', 'ads'])).toEqual([
      'c',
      'a',
      'b',
      'inbox',
      'ads',
    ]);
  });

  it('puts what the admin added later behind its neighbour, or first', () => {
    const added = [
      item('first', 'First', 'f'),
      ...navigation.slice(0, 2),
      item('new', 'New', 'n'),
      item('newer', 'Newer', 'n2'),
      ...navigation.slice(2),
    ];
    // `new` came behind `b`, `newer` behind `new`; `first` has nothing before it.
    expect(keys(['c', 'b', 'a', 'inbox', 'ads'], [], added)).toEqual([
      'first',
      'c',
      'b',
      'new',
      'newer',
      'a',
      'inbox',
      'ads',
    ]);
    // A hidden neighbour still says where the new item stands.
    expect(keys(['c', 'b', 'a', 'inbox', 'ads'], ['b'], added)).toEqual([
      'first',
      'c',
      'new',
      'newer',
      'a',
      'inbox',
      'ads',
    ]);
  });

  it('keeps administration a group of its own; a hidden company "Settings" is not joined', () => {
    const items = [...navigation, item('set', 'Settings', 'own')];
    const answer = shellOf([entry('inbox'), settings]);
    const own = { order: ['settings', 'set', 'c', 'b', 'a', 'inbox'], hidden: [] as string[] };
    expect(drawn(menu(items, answer, { own }))).toEqual([
      '[main]',
      'C -> /p/c',
      'B -> /p/b',
      'A -> /p/a',
      'inbox -> /inbox',
      '[admin: Administration]',
      'Settings',
      '  All settings -> /settings',
      '  Settings -> /p/own',
    ]);
    expect(drawn(menu(items, answer, { own: { ...own, hidden: ['set'] } })).slice(-2)).toEqual([
      '[admin: Administration]',
      'Settings -> /settings',
    ]);
  });
});

describe('menuOf with the deeper containers as the member arranged them', () => {
  const navigation = [
    item('a', 'A', 'a'),
    item('group', 'Group', undefined, [item('b', 'B', 'b'), item('c', 'C', 'c')]),
  ];
  /** Leaves out everything inside a group. */
  const without = (items: readonly ResolvedNavItem[]) =>
    items.map((i) => ({ ...i, children: [] as ResolvedNavItem[] }));

  it('asks once, with the full navigation, and draws what it is answered', () => {
    const asked: unknown[] = [];
    const laid = (items: readonly ResolvedNavItem[]) => {
      asked.push(items);
      return items.map((i) => ({ ...i, children: [...i.children].reverse() }));
    };
    expect(drawn(menu(navigation, undefined, { laid }))).toEqual([
      '[main]',
      'A -> /p/a',
      'Group',
      '  C -> /p/c',
      '  B -> /p/b',
    ]);
    expect(asked).toEqual([navigation]);
    expect(asked[0]).toBe(navigation);
  });

  it('knows the locked modules of what was left out, and gives their entries no place of their own', () => {
    const answer = shellOf([entry('inbox'), locked('calendar', { pageId: 'c' })]);
    expect(drawn(menu(navigation, answer, { laid: without }))).toEqual([
      '[main]',
      'A -> /p/a',
      'inbox -> /inbox',
    ]);
  });

  it('is the menu without it when it answers what it was given', () => {
    const answer = shellOf([entry('inbox'), locked('calendar', { pageId: 'c' }), settings]);
    expect(menu(navigation, answer, { laid: (items) => items })).toEqual(menu(navigation, answer));
  });
});
