// Who sees the company's page of the personal layer (`/settings/personal`), and which parts of it
// (docs/design/part-47.md section 8). The page and its `loadData` both ask it. The gate (`gate.ts`)
// only chooses what is drawn, from the entry the server answered: a `me` without `shell` (an older
// answer kept on the device) must not open the page.
import type { PageMe } from '../../page-chunk';

/** What an admin switches on or off for the company; each is a setting of the module `personal`. */
export const PERSONAL_PARTS = ['layout', 'fields', 'pages'] as const;
export type PersonalPart = (typeof PERSONAL_PARTS)[number];

/**
 * The parts the page shows to `me`: those whose feature the company has (`me.get` leaves out what
 * staff stopped for everyone), for whoever may change the module settings. None: the not-found page
 * and no call. `personal.share` alone shows no page: nothing may invite an admin to sharing before
 * C47-6 is answered.
 */
export function personalSettingsParts(
  me: Pick<PageMe, 'features' | 'grants'> | undefined,
): PersonalPart[] {
  if (!me?.features.includes('settings.module') || me.grants.customize !== true) return [];
  return PERSONAL_PARTS.filter((part) => me.features.includes(`personal.${part}`));
}
