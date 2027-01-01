// The roles of a workspace by name, for every member. What a role allows is in no view.
import { defineModuleParts } from '../parts.ts';
import { defineView } from '../view.ts';

/** Stands for `roles` of `config.resolved`. The id of a row is the role id. */
export const rolesAll = defineView({
  module: 'roles',
  name: 'all',
  kind: 'rows',
  labelKey: 'roles:all.label',
  columns: {
    /** In the caller's language. */
    name: { type: 'text', labelKey: 'roles:all.columns.name' },
    key: { type: 'text', labelKey: 'roles:all.columns.key' },
    /** A role of the customer portal, which no member is given. */
    portal: { type: 'boolean', labelKey: 'roles:all.columns.portal' },
  },
  title: 'name',
});

export const roles = defineModuleParts('roles', { views: [rolesAll], operations: [] });
