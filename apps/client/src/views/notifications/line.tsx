// One notification. Title and body are text from the server and are drawn as text.
import { useTranslation } from '@erp/i18n';
import { Badge, Button, cn, inAppHref } from '@erp/ui';
import type { NotificationItem } from './model';

export interface LineProps {
  item: NotificationItem;
  /** Where the line leads, or null: then opening it only marks it read. */
  href: string | null;
  /** The one the address named, for a moment. */
  marked: boolean;
  when: string;
  onOpen: () => void;
  /** The browser opened it in a tab or window of its own. */
  onOpenApart: () => void;
  onToggle: () => void;
  onArchive: () => void;
}

export function Line({
  item,
  href,
  marked,
  when,
  onOpen,
  onOpenApart,
  onToggle,
  onArchive,
}: LineProps) {
  const { t } = useTranslation('notifications');
  const unread = item.readAt === null;
  const titleId = `notification-${item.id}`;
  const open =
    'block w-full text-start break-words rounded-sm hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-md:py-2';
  const who = item.actor ? item.actor.name || t('page.formerMember') : '';
  return (
    <li
      data-notification={item.id}
      data-unread={unread || undefined}
      data-marked={marked || undefined}
      tabIndex={-1}
      className={cn(
        'flex flex-col gap-2 p-4 md:flex-row md:items-start md:justify-between',
        marked && 'bg-accent text-accent-foreground',
      )}
    >
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex items-start gap-2">
          {unread ? <Badge className="shrink-0">{t('page.new')}</Badge> : null}
          <div id={titleId} className={cn('min-w-0 flex-1 text-sm', unread && 'font-semibold')}>
            {href ? (
              <a
                href={href}
                className={open}
                onClick={(event) => {
                  // A ctrl-, middle- or shift-click is the browser's (a new tab or window).
                  if (inAppHref(event) === null) {
                    if (event.ctrlKey || event.metaKey || event.shiftKey) onOpenApart();
                    return;
                  }
                  event.preventDefault();
                  onOpen();
                }}
                onAuxClick={(event) => {
                  if (event.button === 1) onOpenApart();
                }}
              >
                {item.title}
              </a>
            ) : (
              <button type="button" className={open} onClick={onOpen}>
                {item.title}
              </button>
            )}
          </div>
        </div>
        {item.body ? <p className="text-sm break-words">{item.body}</p> : null}
        <p className={cn('text-xs', !marked && 'text-muted-foreground')}>
          {who ? <span>{who} · </span> : null}
          <time dateTime={item.createdAt}>{when}</time>
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="text-foreground max-md:h-11"
          aria-describedby={titleId}
          onClick={onToggle}
        >
          {unread ? t('page.markRead') : t('page.markUnread')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="max-md:h-11"
          aria-describedby={titleId}
          onClick={onArchive}
        >
          {t('page.archive')}
        </Button>
      </div>
    </li>
  );
}
