// The shell's settings (owner, 17 and 18 December 2026; autobuild/designs/vanyre/BRIEF.md section
// 6): which navigation a workspace shows on a desktop and on a phone, the side menu, the bottom
// bar or both, and the members who have a choice of their own; and, for staff only, whether modules
// that are not in the plan are shown with a lock. Declared on the module settings
// registry (design part 37, M6): the workspace's values are stored and audited by
// `settings.module.set`, and `me.get` answers the navigation in force for the member
// (`navigation.ts`). This file imports nothing but `@erp/settings-registry`.
import { defineModule, defineSetting, f } from '@erp/settings-registry';

/** The navigation of a device class: the side menu, the bottom bar, or both. */
export const NAVIGATION_MODES = ['side', 'bottom', 'both'] as const;
export type NavigationMode = (typeof NAVIGATION_MODES)[number];

/** The module and the keys of its settings. */
export const SHELL_MODULE = 'shell';
export const NAVIGATION_DESKTOP = 'navigation.desktop';
export const NAVIGATION_MOBILE = 'navigation.mobile';
export const NAVIGATION_MEMBERS = 'navigation.members';
/** Whether a module that is not in the plan is shown with a lock (`locks.ts`), or not at all. */
export const MODULES_LOCKED = 'modules.locked';
export type LockedModules = 'show' | 'hide';
/** The most members that can have a choice of their own (a setting's value has a size limit). */
export const NAVIGATION_MEMBERS_MAX = 100;

const mode = () =>
  f.choice([
    { value: 'side', labelKey: 'shell:navigation.modes.side' },
    { value: 'bottom', labelKey: 'shell:navigation.modes.bottom' },
    { value: 'both', labelKey: 'shell:navigation.modes.both' },
  ]);
/** A member's choice for a device class; null is the workspace's choice. */
const own = () => f.nullable(mode(), 'shell:navigation.workspaceDefault');

/** One member's own choice, as stored in `navigation.members`. */
export interface MemberNavigation {
  user: string;
  desktop: NavigationMode | null;
  mobile: NavigationMode | null;
}

export const shellSettings = defineModule(SHELL_MODULE, [
  defineSetting({
    module: SHELL_MODULE,
    key: NAVIGATION_DESKTOP,
    field: mode(),
    default: 'side',
    tenantEditable: true,
    labelKey: 'shell:navigation.desktop',
    helpKey: 'shell:navigation.desktopHelp',
  }),
  defineSetting({
    module: SHELL_MODULE,
    key: NAVIGATION_MOBILE,
    field: mode(),
    default: 'side',
    tenantEditable: true,
    labelKey: 'shell:navigation.mobile',
    helpKey: 'shell:navigation.mobileHelp',
  }),
  defineSetting({
    module: SHELL_MODULE,
    key: NAVIGATION_MEMBERS,
    // The user id is a UUID (36 characters); a member appears once.
    field: f.list(
      f.object({
        user: {
          labelKey: 'shell:navigation.member',
          helpKey: 'shell:moduleSettings.memberIdHelp',
          field: f.text({ minLength: 36, maxLength: 36 }),
        },
        desktop: { labelKey: 'shell:navigation.desktop', field: own() },
        mobile: { labelKey: 'shell:navigation.mobile', field: own() },
      }),
      {
        itemLabelKey: 'shell:navigation.member',
        maxItems: NAVIGATION_MEMBERS_MAX,
        unique: 'user',
      },
    ),
    default: [],
    // A member's choice belongs to one workspace: no preset holds it.
    scopes: ['tenant'],
    tenantEditable: true,
    labelKey: 'shell:navigation.members',
    helpKey: 'shell:navigation.membersHelp',
    // There members are chosen by name, not by id.
    elsewhere: { href: '/settings/navigation', labelKey: 'shell:moduleSettings.chooseByName' },
  }),
  defineSetting({
    module: SHELL_MODULE,
    key: MODULES_LOCKED,
    field: f.choice([
      { value: 'show', labelKey: 'shell:modules.show' },
      { value: 'hide', labelKey: 'shell:modules.hide' },
    ]),
    default: 'show',
    // Staff decide it for a plan or a preset; no workspace has a value of its own.
    scopes: ['preset'],
    labelKey: 'shell:modules.locked',
    helpKey: 'shell:modules.lockedHelp',
  }),
]);
