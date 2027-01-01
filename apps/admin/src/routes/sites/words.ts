// The words of `/sites`, and what may be made of a company's own text. No React and no API here.
import type { StaffSite } from '@erp/api-contract-admin';
import type { useTranslation } from '@erp/i18n';
import type { SitesSearch } from '../../views/care/routes';

export type Translate = ReturnType<typeof useTranslation<'admin'>>['t'];

/** The filters of the list, as the page's address holds them. */
export type SiteFilters = Pick<SitesSearch, 'status' | 'flagged' | 'address' | 'tenant'>;

/** Two companies may have a website of one id. */
export const siteKey = ({ tenantId, siteId }: Pick<StaffSite, 'tenantId' | 'siteId'>): string =>
  `${tenantId} ${siteId}`;

/** The rows of all pages; one that changed meanwhile can stand on two of them. */
export const rowsOf = (rows: readonly StaffSite[]): StaffSite[] => [
  ...new Map(rows.map((row) => [siteKey(row), row])).values(),
];

/** The bounds of every reason of these pages, as the server counts them: characters, not halves. */
export const REASON = { min: 3, max: 500 } as const;

/** The reason that every question of these pages asks for. */
export const reasonRule = (t: Translate, problem?: string) => ({
  label: t('sites.reason.label'),
  hint: t('sites.reason.hint'),
  problem,
  ...REASON,
  refuse: (why: string) =>
    why !== '' && [...why].length < REASON.min
      ? t('care.tooShort', { count: REASON.min })
      : undefined,
});

/** Why staff stopped a website; a code of a later version is shown as it came. */
export const stopWords = (code: string, t: Translate): string =>
  t(`sites.stopCode.${code}`, { defaultValue: code });

/** A hostname as the platform stores it: nothing else becomes a link. */
const HOSTNAME =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

/**
 * Where an address of a website leads, or null when staff are not led there: it waits for them or
 * was stopped, so a click could open a false bank; or it is no hostname.
 */
export function hrefOf(
  hostname: string,
  { status, flagged }: Pick<StaffSite, 'status' | 'flagged'>,
): string | null {
  return flagged || status === 'stopped' || !HOSTNAME.test(hostname)
    ? null
    : `https://${hostname}/`;
}

/** What somebody pasted, as a hostname: without the scheme, the path and the blanks. */
export const typedAddress = (typed: string): string =>
  typed
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/[/?#].*$/s, '')
    .toLowerCase();

/** The address of this page with these filters, each left out when it is not set. */
export function sitesHref({ status, flagged, address, tenant }: SitesSearch): string {
  const query = new URLSearchParams();
  if (status) query.set('status', status);
  if (flagged) query.set('flagged', '1');
  if (address) query.set('address', address);
  if (tenant) query.set('tenant', tenant);
  const text = query.toString();
  return text === '' ? '/sites' : `/sites?${text}`;
}
