// What the pages of websites draw alike: a link inside the console, a state in words, and an address
// of a company's website. Everything comes by props (QU19.20).
import type { StaffSite } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Badge, Button, inAppHref } from '@erp/ui';
import type { ReactNode } from 'react';
import { ConfirmCare } from '../../views/care/confirm';
import { hrefOf, sitesHref } from './words';

/** A link to a page of the console; a click with a key held stays the browser's. */
export function PageLink({
  href,
  onNavigate,
  label,
  children,
}: {
  href: string;
  onNavigate: (href: string) => void;
  /** Its name for a screen reader, when what it shows does not say enough. */
  label?: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      aria-label={label}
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

/** "Websites | Reports" at the top of `/sites`. */
export function SiteParts({
  current,
  onNavigate,
}: {
  current: 'websites' | 'reports';
  onNavigate: (href: string) => void;
}) {
  const { t } = useTranslation('admin');
  const parts = [
    ['websites', sitesHref({})],
    ['reports', sitesHref({ part: 'reports' })],
  ] as const;
  return (
    <nav aria-label={t('sites.parts.label')} className="flex flex-wrap gap-2">
      {parts.map(([part, href]) => (
        <Button key={part} asChild variant={part === current ? 'default' : 'outline'}>
          <a
            href={href}
            aria-current={part === current ? 'page' : undefined}
            onClick={(event) => {
              const path = inAppHref(event);
              if (path === null) return;
              event.preventDefault();
              onNavigate(path);
            }}
          >
            {t(`sites.parts.${part}`)}
          </a>
        </Button>
      ))}
    </nav>
  );
}

/** What a question of these pages asks and how it stands; `useQuestion` of `queries.ts` keeps it. */
export interface AskState {
  open: boolean;
  busy: boolean;
  problem: string | undefined;
  reasonProblem: string | undefined;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}

/** A question before a change of these pages, with its reason. */
export function Ask({
  state,
  title,
  subject,
  confirm,
  reason,
  destructive = false,
  confirmDisabled = false,
  children,
}: {
  state: AskState;
  title: string;
  subject: ReactNode;
  confirm: string;
  reason: NonNullable<Parameters<typeof ConfirmCare>[0]['reason']>;
  destructive?: boolean;
  confirmDisabled?: boolean;
  children?: ReactNode;
}) {
  return (
    <ConfirmCare
      open={state.open}
      onClose={state.onClose}
      title={title}
      subject={subject}
      reason={{ ...reason, problem: state.reasonProblem }}
      confirm={confirm}
      destructive={destructive}
      confirmDisabled={confirmDisabled}
      busy={state.busy}
      problem={state.problem}
      onConfirm={state.onConfirm}
    >
      {children}
    </ConfirmCare>
  );
}
