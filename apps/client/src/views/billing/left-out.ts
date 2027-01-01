// What an offer lacks, in words (TOF1S09c): the few single features the signup names, then whole areas of
// the product, then how many more there are. A key is never shown, and an area is named only when
// nothing of it is left, so that no name says more than is so.
import type { useTranslation } from '@erp/i18n';
import { FEATURE_NAMES } from '../signup/offer-terms';

/** The area of a feature, by the first part of its key; what is not here is only counted. */
const AREAS: Readonly<Record<string, string>> = {
  inbox: 'inbox',
  workflows: 'workflows',
  automations: 'workflows',
  portal: 'portal',
  knowledge: 'knowledge',
  schedule: 'schedule',
  ai: 'assistant',
  assistant: 'assistant',
  money: 'money',
  finance: 'money',
  invoicing: 'money',
  payments: 'money',
  reports: 'reports',
  totals: 'reports',
  print: 'print',
  email: 'email',
  advertising: 'advertising',
  sites: 'sites',
  api: 'connections',
  webhooks: 'connections',
  connectors: 'connections',
  datasources: 'connections',
  imports: 'connections',
  intake: 'connections',
  org: 'access',
  access: 'access',
  signin: 'access',
};
const areaOf = (key: string): string | undefined => {
  const first = key.split('.')[0] ?? '';
  return Object.hasOwn(AREAS, first) ? AREAS[first] : undefined;
};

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
  const kept = new Set(has.map(areaOf));
  const names = new Set<string>();
  let more = 0;
  for (const key of keys) {
    const single = Object.hasOwn(FEATURE_NAMES, key) ? FEATURE_NAMES[key] : undefined;
    const area = areaOf(key);
    if (key === 'billing.self_service') names.add(t('next.selfService'));
    else if (single) names.add(t(`signup.feature.${single}`));
    else if (area && !kept.has(area)) names.add(t(`next.area.${area}`));
    else more += 1;
  }
  if (more === 0) return [...names];
  return [...names, t(names.size > 0 ? 'next.more' : 'next.onlyMore', { count: more })];
}
