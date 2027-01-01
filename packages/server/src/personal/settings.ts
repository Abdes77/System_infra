// The personal layer's settings (docs/design/part-47.md section 8): what a workspace's admin lets
// members make for themselves, which menu items and blocks nobody may hide, and the members the
// layer is off for. Off means not answered, not changeable, and kept: switched on again, everything
// is there. Declared on the module settings registry (design part 37, M6): the values are stored
// and audited by `settings.module.set`. This file imports nothing but `@erp/settings-registry` and
// the limits of `@erp/config` (no database, no environment): `pnpm settings:docs` loads it alone.
import { PERSONAL_LIMITS } from '@erp/config';
import { defineModule, defineSetting, f } from '@erp/settings-registry';

/** Whom a member may show an own page to. */
export const PERSONAL_SHARE_MODES = ['off', 'users', 'users_and_teams'] as const;
export type PersonalShareMode = (typeof PERSONAL_SHARE_MODES)[number];

/** The module and the keys of its settings. */
export const PERSONAL_MODULE = 'personal';
export const PERSONAL_LAYOUT = 'layout';
export const PERSONAL_FIELDS = 'fields';
export const PERSONAL_PAGES = 'pages';
export const PERSONAL_SHARE = 'share';
/** `keepVisible` of the design: the registry takes keys in lower case only. */
export const PERSONAL_KEEP_VISIBLE = 'keep_visible';
/** `offFor` of the design: the registry takes keys in lower case only. */
export const PERSONAL_OFF_FOR = 'off_for';

/** A list of ids (UUIDs of 36 characters), each named once. */
const ids = (itemLabelKey: string, maxItems: number) =>
  f.list(f.text({ minLength: 36, maxLength: 36 }), { itemLabelKey, maxItems, unique: true });

/** A part members may use unless the workspace switches it off. */
const part = (key: string) =>
  defineSetting({
    module: PERSONAL_MODULE,
    key,
    field: f.boolean(),
    default: true,
    tenantEditable: true,
    labelKey: `shell:personal.${key}`,
    helpKey: `shell:personal.${key}Help`,
  });

const declared = [
  part(PERSONAL_LAYOUT),
  part(PERSONAL_FIELDS),
  part(PERSONAL_PAGES),
  defineSetting({
    module: PERSONAL_MODULE,
    key: PERSONAL_SHARE,
    field: f.choice([
      { value: 'off', labelKey: 'shell:personal.shareModes.off' },
      { value: 'users', labelKey: 'shell:personal.shareModes.users' },
      { value: 'users_and_teams', labelKey: 'shell:personal.shareModes.usersAndTeams' },
    ]),
    default: 'off',
    // No preset holds it: whether sharing may be offered at all is open (C47-6).
    scopes: ['tenant'],
    tenantEditable: true,
    labelKey: 'shell:personal.share',
    helpKey: 'shell:personal.shareHelp',
  }),
  defineSetting({
    module: PERSONAL_MODULE,
    key: PERSONAL_KEEP_VISIBLE,
    field: ids('shell:personal.keepVisibleItem', PERSONAL_LIMITS.keepVisible),
    default: [],
    // The ids belong to one workspace: no preset holds them.
    scopes: ['tenant'],
    tenantEditable: true,
    labelKey: 'shell:personal.keepVisible',
    helpKey: 'shell:personal.keepVisibleHelp',
  }),
  defineSetting({
    module: PERSONAL_MODULE,
    key: PERSONAL_OFF_FOR,
    field: ids('shell:personal.offForMember', PERSONAL_LIMITS.offFor),
    default: [],
    // The members belong to one workspace: no preset holds them.
    scopes: ['tenant'],
    tenantEditable: true,
    labelKey: 'shell:personal.offFor',
    helpKey: 'shell:personal.offForHelp',
  }),
];

export const personalSettings = defineModule(PERSONAL_MODULE, declared, {
  // It shows members by name, the right for them, and no control for `share` (C47-6).
  page: '/settings/personal',
});
