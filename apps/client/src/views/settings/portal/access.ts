// Who may open the three settings pages of the customer portal: for each its address, the key of
// its menu label and the feature and grant that open it. The page and its `loadData` check with
// `pageAllowed`, so the rule stands here once. Only the pages' own chunks import this file (see
// `../data-in-access.ts`). Their entries in Settings, with the same label, feature and grant, are
// registered in `packages/server/src/procedures/portal-{settings,links,domains}.ts`.
import { gateOf } from '../../../gate';
import type { PageMe } from '../../../page-chunk';

export type PortalAccess = {
  path: string;
  labelKey: string;
  feature: string;
  /** Left out: every member of a company with the feature. */
  grant?: keyof PageMe['grants'];
};

export const portalPage: PortalAccess = {
  path: '/settings/portal',
  labelKey: 'portalSettings:menu',
  feature: 'portal',
  grant: 'manageMembers',
};

export const linksPage: PortalAccess = {
  path: '/settings/portal/links',
  labelKey: 'portalSettings:links.menu',
  feature: 'portal.links',
};

export const addressPage: PortalAccess = {
  path: '/settings/portal/domain',
  labelKey: 'portalSettings:domain.menu',
  feature: 'portal.domains',
  grant: 'customize',
};

/** Whether `me` may open the page: the company has the feature and the member holds the grant. */
export const pageAllowed = (page: PortalAccess, me: PageMe): boolean =>
  me.features.includes(page.feature) &&
  (page.grant === undefined || me.grants[page.grant] === true);

/** Whether a link to the page leads somewhere: also the server says that it is open. */
export const linkOpen = (page: PortalAccess, me: PageMe): boolean =>
  pageAllowed(page, me) && gateOf(me, { path: page.path }) === 'open';
