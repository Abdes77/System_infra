// What the pages of websites draw alike: a link inside the console, a state in words, and an address
// of a company's website. Everything comes by props (QU19.20).
import type { StaffSite } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Badge, inAppHref } from '@erp/ui';
import type { ReactNode } from 'react';
import { hrefOf } from './words';

/** A link to a page of the console; a click with a key held stays the browser's. */
export function PageLink({
  href,
  onNavigate,
  children,
}: {
  href: string;
  onNavigate: (href: string) => void;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      className="inline-flex items-center underline underline-offset-4 wrap-anywhere max-md:min-h-11"
      onClick={(event) => {
        const path = inAppHref(event);
        if (path === null) return;
        event.preventDefault();
        onNavigate(path);
      }}
    >
      {children}
    </a>
  );
}

const LOOKS = {
  new: 'outline',
  live: 'default',
  paused: 'secondary',
  stopped: 'destructive',
} as const;

export function SiteStatus({ status }: Pick<StaffSite, 'status'>) {
  const { t } = useTranslation('admin');
  return (
    <Badge data-status={status} variant={LOOKS[status]}>
      {t(`sites.status.${status}`)}
    </Badge>
  );
}

/** An address; it opens in a new tab, and is text alone while the website waits or is stopped. */
export function SiteAddress({
  hostname,
  site,
}: {
  hostname: string;
  site: Pick<StaffSite, 'status' | 'flagged'>;
}) {
  const { t } = useTranslation('admin');
  const href = hrefOf(hostname, site);
  const text = (
    <bdi dir="ltr" className="wrap-anywhere">
      {hostname}
    </bdi>
  );
  if (href === null) return text;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="inline-flex flex-wrap items-center underline underline-offset-4 max-md:min-h-11"
    >
      {text}
      <span className="sr-only"> {t('sites.newTab')}</span>
    </a>
  );
}
