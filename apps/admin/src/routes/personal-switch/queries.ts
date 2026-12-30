// The stop of the personal layer as `/personal-switch` reads and names it (`personalSwitch.*` of the
// staff API, docs/design/part-47.md section 8).
import type { PersonalSwitch } from '@erp/api-contract-admin';
import { queryOptions } from '@tanstack/react-query';
import { api } from '../../api';

/** The four parts, in the order they are shown; `true` is allowed, `false` stopped for everyone. */
export const SWITCH_PARTS = ['layout', 'fields', 'pages', 'share'] as const;
export type SwitchPart = (typeof SWITCH_PARTS)[number];
export type SwitchValues = Pick<PersonalSwitch, SwitchPart>;

/** The length of a reason, without the spaces around it, as `personalSwitch.set` takes it. */
export const REASON_MIN = 3;
export const REASON_MAX = 500;

/** Not kept once the page is left: the next visit shows no older state while it reads the new one. */
export const personalSwitchQuery = () =>
  queryOptions({
    queryKey: ['personal-switch'],
    queryFn: () => api.personalSwitch.get(),
    gcTime: 0,
    // Without a connection it fails at once, and the page says so instead of waiting.
    networkMode: 'always',
  });

export const valuesOf = ({ layout, fields, pages, share }: SwitchValues): SwitchValues => ({
  layout,
  fields,
  pages,
  share,
});

export const sameValues = (a: SwitchValues, b: SwitchValues): boolean =>
  SWITCH_PARTS.every((part) => a[part] === b[part]);

/** What a member of the staff is asked about: one part to stop or to allow again, or a stop of all. */
export type SwitchChange = { part: SwitchPart; allow: boolean } | { part: 'all'; allow: false };

/** The four values after `change`: the parts it does not name stay as they were `seen`. */
export const changedValues = (seen: SwitchValues, change: SwitchChange): SwitchValues =>
  change.part === 'all'
    ? { layout: false, fields: false, pages: false, share: false }
    : { ...valuesOf(seen), [change.part]: change.allow };
