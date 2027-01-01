// What an offer lacks, in words (TOF1S09c): the few single features the signup names, then whole areas of
// the product, then how many more there are. A key is never shown, and an area is named only when
// what it stands on was there and is missing, so that no name says more than is so.
import type { useTranslation } from '@erp/i18n';
import { FEATURE_NAMES } from '../signup/offer-terms';

/**
 * The feature each area of the product stands on: without it nothing of the area is there, and the
 * others of the area go with it. What belongs to none of these is only counted.
 */
const AREAS: Readonly<Record<string, string>> = {
  'inbox.core': 'inbox',
  'workflows.core': 'workflows',
  portal: 'portal',
  'knowledge.core': 'knowledge',
  'schedule.core': 'schedule',
  'calendar.view': 'calendar',
  'invoicing.core': 'invoicing',
  'reports.pages': 'reports',
  'print.templates': 'print',
  'email.domains': 'email',
  'advertising.core': 'advertising',
  'sites.core': 'sites',
  'connectors.core': 'connections',
  'intake.core': 'intake',
  'org.units': 'units',
  'access.rules': 'access',
};
const firstOf = (key: string) => key.split('.')[0];

/**
 * The lines for `missing`; `has` is what the offer gives. That going on itself is over afterwards
 * (`billing.offers`) is no loss to tell.
 */
export function missingLines(
  missing: readonly string[],
  has: readonly string[],
  t: ReturnType<typeof useTranslation<'billing'>>['t'],
): string[] {
  const keys = [...new Set(missing)].filter(
    (key) => key !== 'billing.offers' && !has.includes(key),
  );
  const areas = new Set(keys.filter((key) => Object.hasOwn(AREAS, key)).map(firstOf));
  const names = new Set<string>();
  let more = 0;
  for (const key of keys) {
    const single = Object.hasOwn(FEATURE_NAMES, key) ? FEATURE_NAMES[key] : undefined;
    if (key === 'billing.self_service') names.add(t('next.selfService'));
    else if (single) names.add(t(`signup.feature.${single}`));
    else if (Object.hasOwn(AREAS, key)) names.add(t(`next.area.${AREAS[key]}`));
    else if (!areas.has(firstOf(key))) more += 1;
  }
  if (more === 0) return [...names];
  return [...names, t(names.size > 0 ? 'next.more' : 'next.onlyMore', { count: more })];
}
