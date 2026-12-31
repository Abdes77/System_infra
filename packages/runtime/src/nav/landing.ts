// Where a user lands at `/` of a workspace (autobuild/steps/TUI01A-DESIGN.md section 5): the one
// place that decides it, for the client's redirect and for the warm-up (`warm.ts`). It computes no
// right: it chooses among the pages the server gave this user and that open.
import type { MeShell } from '@erp/api-contract';
import type { ResolvedConfig, ResolvedNavItem } from '@erp/config';
import { openablePages } from '../render/reach.ts';

/** The key of the page everybody lands on whose roles name no home page; a template brings it. */
export const TODAY_PAGE_KEY = 'today';

export interface LandingOptions {
  /** The member's own start page. */
  own?: string | undefined;
  /** The pages of locked modules (`lockedPagesOf`): nobody lands on one. */
  locked?: readonly string[] | undefined;
}

/** The pages of the company's app that belong to a locked module of the menu. */
export const lockedPagesOf = (shell: MeShell | undefined): string[] =>
  (shell?.menu ?? []).flatMap((entry) => (entry.locked && entry.pageId ? [entry.pageId] : []));

/** The pages the menu links to, in the order in which it shows them. */
const menuPages = (items: readonly ResolvedNavItem[]): string[] =>
  items.flatMap((item) => [...(item.pageId ? [item.pageId] : []), ...menuPages(item.children)]);

/**
 * The page a user lands on: their own one, the home page of their roles, the page "Today", the
 * first page of the menu; undefined when there is none. A page that does not open for the user or
 * that is locked is passed over.
 */
export function landingPageOf(
  config: ResolvedConfig,
  { own, locked = [] }: LandingOptions = {},
): string | undefined {
  const open = openablePages(config);
  return [
    own,
    config.homePageId,
    config.pages.find((page) => page.key === TODAY_PAGE_KEY)?.id,
    ...menuPages(config.navigation),
  ].find((id) => id !== undefined && open.has(id) && !locked.includes(id));
}
