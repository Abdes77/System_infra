// `landingPageOf` (autobuild/steps/TUI01A-DESIGN.md section 5): each rung in its order, only among
// the pages that open and are not locked, and none when there is no page.
import type { MeShell } from '@erp/api-contract';
import type { ResolvedConfig, ResolvedNavItem, ResolvedPage } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { landingPageOf, lockedPagesOf } from '../../src/index.ts';

const page = (id: string, key = id): ResolvedPage => ({
  id,
  key,
  title: { en: id },
  params: [],
  vars: [],
  root: { id: `${id}-root`, type: 'text', v: 1, settings: { text: {} } },
});
const item = (id: string, pageId?: string, children: ResolvedNavItem[] = []): ResolvedNavItem => ({
  id,
  key: id,
  label: { en: id },
  children,
  ...(pageId ? { pageId } : {}),
});
const configOf = (
  pages: ResolvedPage[],
  navigation: ResolvedNavItem[],
  homePageId?: string,
): ResolvedConfig => ({
  recordTypes: [],
  navigation,
  pages,
  roles: [],
  heldRoleIds: [],
  grants: {} as ResolvedConfig['grants'],
  ...(homePageId ? { homePageId } : {}),
});

const pages = [page('first'), page('now', 'today'), page('home'), page('mine')];
const menu = [item('i1', 'first'), item('i2', 'now'), item('i3', 'mine')];
const full = configOf(pages, menu, 'home');

describe('landingPageOf', () => {
  it("takes the member's own page, then the home page of the role, then Today, then the first page of the menu", () => {
    expect(landingPageOf(full, { own: 'mine' })).toBe('mine');
    // No menu item leads to the home page of a role; it opens all the same.
    expect(landingPageOf(full)).toBe('home');
    expect(landingPageOf(configOf(pages, menu))).toBe('now');
    expect(landingPageOf(configOf([page('first'), page('mine')], menu))).toBe('first');
  });

  it('finds Today by its key, not by its place in the menu, its title or its id', () => {
    const named = { ...page('today', 'x_today'), title: { en: 'Today' } };
    const cfg = configOf([page('first'), named], [item('i1', 'first'), item('i2', 'today')]);
    expect(landingPageOf(cfg)).toBe('first');
  });

  it('takes the first page of the menu in the order the menu shows it, also inside a group', () => {
    const grouped = [item('g', undefined, [item('i', 'mine')]), item('j', 'first')];
    expect(landingPageOf(configOf([page('first'), page('mine')], grouped))).toBe('mine');
    const branch = [item('b', 'first', [item('i', 'mine')])];
    expect(landingPageOf(configOf([page('first'), page('mine')], branch))).toBe('first');
  });

  it('passes over a page that does not open', () => {
    // Not in the configuration, and in it without a menu item or an action that leads to it.
    expect(landingPageOf(full, { own: 'gone' })).toBe('home');
    expect(landingPageOf(configOf(pages, menu, 'gone'))).toBe('now');
    expect(landingPageOf(configOf(pages, [item('i1', 'first')]))).toBe('first');
    expect(landingPageOf(configOf([page('mine')], menu))).toBe('mine');
  });

  it('passes over a locked page on every rung', () => {
    expect(landingPageOf(full, { own: 'mine', locked: ['mine'] })).toBe('home');
    expect(landingPageOf(full, { locked: ['home'] })).toBe('now');
    expect(landingPageOf(full, { locked: ['home', 'now'] })).toBe('first');
    expect(landingPageOf(full, { locked: ['home', 'now', 'first'] })).toBe('mine');
  });

  it('is none without a page', () => {
    expect(landingPageOf(configOf([], []))).toBeUndefined();
    expect(landingPageOf(configOf(pages, []))).toBeUndefined();
    expect(landingPageOf(configOf([page('first')], menu), { locked: ['first'] })).toBeUndefined();
  });
});

describe('lockedPagesOf', () => {
  it('names the pages of the locked entries only', () => {
    const entry = { labelKey: 'x', to: '/x' };
    const shell = {
      menu: [
        { ...entry, key: 'a', locked: 'plan', pageId: 'p1' },
        { ...entry, key: 'b', pageId: 'p2' },
        { ...entry, key: 'c', locked: 'trial' },
      ],
    } as unknown as MeShell;
    expect(lockedPagesOf(shell)).toEqual(['p1']);
    expect(lockedPagesOf(undefined)).toEqual([]);
  });
});
