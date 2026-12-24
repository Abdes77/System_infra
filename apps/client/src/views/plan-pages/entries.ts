// The three customer pages of the plan (TUI08): billing, usage and module settings, in the shape
// of the shell's entry registry (TUI01), so moving each to `registerShellEntries` is one line.
// Pure data, small enough for the shell.

export interface PlanEntry {
  key: 'billing' | 'usage' | 'modules';
  place: 'user' | 'settings';
  labelKey: string;
  route: '/billing' | '/settings/usage' | '/settings/modules';
  feature: 'core' | 'settings.module';
  /** Who may open the page; `/billing` itself opens for every member. */
  right: 'billingUser' | 'manageMembers' | 'customize';
  order: number;
}

export const PLAN_ENTRIES: readonly [PlanEntry, PlanEntry, PlanEntry] = [
  {
    key: 'billing',
    place: 'user',
    labelKey: 'billing:links.billing',
    route: '/billing',
    feature: 'core',
    right: 'billingUser',
    order: 10,
  },
  {
    key: 'usage',
    place: 'settings',
    labelKey: 'billing:links.usage',
    route: '/settings/usage',
    feature: 'core',
    right: 'manageMembers',
    order: 20,
  },
  {
    key: 'modules',
    place: 'settings',
    labelKey: 'billing:links.modules',
    route: '/settings/modules',
    feature: 'settings.module',
    right: 'customize',
    order: 30,
  },
];
