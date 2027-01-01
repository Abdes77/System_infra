// The words of `/sites`, and what may be made of a company's own text. No React and no API here.
import type { StaffSite } from '@erp/api-contract-admin';
import type { useTranslation } from '@erp/i18n';
import { currencyDigits } from '@erp/money';
import type { SitesSearch } from '../../views/care/routes';

export type Translate = ReturnType<typeof useTranslation<'admin'>>['t'];

/** The filters of the list, as the page's address holds them. */
export type SiteFilters = Pick<SitesSearch, 'status' | 'flagged' | 'address' | 'tenant'>;

/** Which reports the part "Reports" shows; without `show` those that are open. */
export type ReportsShow = NonNullable<SitesSearch['show']> | 'open';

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
export function sitesHref({ status, flagged, address, tenant, part, show }: SitesSearch): string {
  const query = new URLSearchParams();
  if (part) query.set('part', part);
  if (show) query.set('show', show);
  if (status) query.set('status', status);
  if (flagged) query.set('flagged', '1');
  if (address) query.set('address', address);
  if (tenant) query.set('tenant', tenant);
  const text = query.toString();
  return text === '' ? '/sites' : `/sites?${text}`;
}

/** The page of one website. Two companies may have a website of one id: both are named. */
export const siteHref = (tenantId: string, siteId: string): string =>
  `/sites/${encodeURIComponent(tenantId)}/${encodeURIComponent(siteId)}`;

/** The kinds of finding of the look (packages/server/src/sites/risk.ts); `many` stands for over 50. */
const KINDS = ['asks_for_secrets', 'brand', 'lookalike', 'bad_link', 'many'] as const;
export type FindingKind = (typeof KINDS)[number] | 'other';

/** The kind of a code, which is the kind and a hash; the hash is nothing to read. */
export const kindOf = (code: string): FindingKind =>
  KINDS.find((kind) => code.startsWith(`${kind}_`)) ?? 'other';

/** Each kind of these codes once, with how many different codes of it there are. */
export function kindsOf(codes: readonly string[]): { kind: FindingKind; count: number }[] {
  const counts = new Map<FindingKind, number>();
  for (const code of codes) counts.set(kindOf(code), (counts.get(kindOf(code)) ?? 0) + 1);
  return [...counts].map(([kind, count]) => ({ kind, count }));
}

/**
 * The platform's main domain as the console can know it: the console is served at `admin.` before
 * it (`APP_DOMAIN`). Null at any other host (test hosting, a preview): the server gives the names by
 * its own setting, so a name guessed there would be another one than the question says.
 */
export const mainDomainOf = (consoleHost: string): string | null =>
  /^admin\.(.+)$/.exec(consoleHost)?.[1] ?? null;

/**
 * An amount in the smallest unit of its currency, in the words of the language. The digits are the
 * platform's: those of a browser can be others, and the amount is then wrong by a factor.
 */
export function money(amountMinor: number, currency: string, language: string): string {
  const digits = currencyDigits(currency);
  return new Intl.NumberFormat(language, {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amountMinor / 10 ** digits);
}
