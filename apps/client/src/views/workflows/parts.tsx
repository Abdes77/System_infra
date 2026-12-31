// Small parts the screens of the workflows share: a status, a time, how long something took, and
// the record something is about.
import { useTranslation } from '@erp/i18n';
import { Badge, cn, inAppHref } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import type { ComponentProps, ReactNode } from 'react';
import { configQuery, queryClient } from '../../api';
import { detailHref } from '../search';
import { formatWhen } from '../settings/connections';

/** The statuses of a run and of its steps (`workflows:status.*`). */
const RUN_STATUSES = {
  queued: 'outline',
  running: 'secondary',
  waiting: 'secondary',
  paused: 'outline',
  done: 'default',
  failed: 'destructive',
  skipped: 'outline',
  cancelled: 'outline',
} as const;

/** The states of an approval that no run has (`workflows:approvals.state.*`). */
const APPROVAL_STATES = {
  open: 'secondary',
  approved: 'default',
  rejected: 'destructive',
} as const;

export type Status = keyof typeof RUN_STATUSES | keyof typeof APPROVAL_STATES;

export function StatusBadge({ status }: { status: Status }) {
  const { t } = useTranslation('workflows');
  const approval = Object.hasOwn(APPROVAL_STATES, status);
  const variant: ComponentProps<typeof Badge>['variant'] = approval
    ? APPROVAL_STATES[status as keyof typeof APPROVAL_STATES]
    : RUN_STATUSES[status as keyof typeof RUN_STATUSES];
  return (
    <Badge variant={variant} data-status={status}>
      {t(approval ? `approvals.state.${status}` : `status.${status}`)}
    </Badge>
  );
}

/**
 * What a person the server names is called. It gives no name for a member who has none and for one
 * who has left: both are "Someone", but the reader (`me`), who is called as in the user menu.
 */
export function usePersonName(
  me: { id: string; name: string; email: string } | undefined,
): (person: { id: string; name: string }) => string {
  const { t } = useTranslation('workflows');
  return (person) =>
    person.id === me?.id
      ? t('approvals.you', { name: person.name || me.name || me.email })
      : person.name || t('approvals.someone');
}

/** A date and time in the reader's language, the exact time as `title`. */
export function When({ iso }: { iso: string }) {
  const { i18n } = useTranslation('workflows');
  return (
    <time dateTime={iso} title={iso}>
      {formatWhen(iso, i18n.language)}
    </time>
  );
}

const UNITS = [
  ['day', 86_400],
  ['hour', 3600],
  ['minute', 60],
  ['second', 1],
] as const;

/** The time from `from` to `to` in its two largest units; nothing while one of them is missing. */
export function Duration({ from, to }: { from: string | null; to: string | null }) {
  const { i18n } = useTranslation('workflows');
  if (from === null || to === null) return null;
  let rest = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000));
  if (Number.isNaN(rest)) return null;
  const parts: string[] = [];
  for (const [unit, size] of UNITS) {
    const count = Math.floor(rest / size);
    rest %= size;
    if (count === 0 && (parts.length > 0 || unit !== 'second')) {
      // A unit between two shown ones is not skipped over to a third one.
      if (parts.length > 0) break;
      continue;
    }
    const format = new Intl.NumberFormat(i18n.language, {
      style: 'unit',
      unit,
      unitDisplay: 'short',
    });
    parts.push(format.format(count));
    if (parts.length === 2) break;
  }
  return <span>{parts.join(' ')}</span>;
}

/**
 * A link to an address of the app: a plain click opens it without loading the app again. On a phone
 * it is as high as a finger needs.
 */
export function AppLink({
  href,
  className,
  label,
  children,
}: {
  href: string;
  className?: string;
  /** What a screen reader calls it, where the text alone does not say which one it is. */
  label?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  return (
    <a
      href={href}
      aria-label={label}
      className={cn(
        'underline underline-offset-4 max-sm:inline-flex max-sm:min-h-10 max-sm:items-center',
        className,
      )}
      onClick={(event) => {
        const path = inAppHref(event);
        if (path === null) return;
        event.preventDefault();
        router.history.push(path);
      }}
    >
      {children}
    </a>
  );
}

/**
 * The record something is about, as the server gives it: a link to the page that shows it, its
 * name alone when no page does, and nothing when there is none the reader may see.
 */
export function RecordLink({
  record,
}: {
  record: { typeId: string; recordId: string; label: string } | null;
}) {
  const { t } = useTranslation('workflows');
  // The shell has read the configuration before it draws any page.
  const config = useQuery({ ...configQuery(), refetchOnMount: false }, queryClient);
  if (!record) return null;
  const href = detailHref(config.data?.config.pages ?? [], record.typeId, record.recordId);
  const label = record.label || t('approvals.untitledRecord');
  return href ? <AppLink href={href}>{label}</AppLink> : <span>{label}</span>;
}
