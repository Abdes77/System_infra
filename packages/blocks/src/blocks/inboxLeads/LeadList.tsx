// The rows of the block `inboxLeads`: a table, and cards on a phone. A row has one control, the
// lead's name; a press anywhere on the row opens the lead.
import { useTranslation } from '@erp/i18n';
import {
  Avatar,
  AvatarFallback,
  Badge,
  cn,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { usePeopleNames } from '../../hooks.ts';
import { ChannelIcon, channelName } from '../../inbox/channels.tsx';
import { RelativeTime } from '../../inbox/times.tsx';
import type { InboxLeadItem } from '../../inbox.ts';

/** The ids of the lead's fields; an optional one is undefined when the member may not see it. */
export interface LeadFields {
  name: string;
  assignee: string | undefined;
  channels: string | undefined;
  preview: string | undefined;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

const HEAD = 'h-10 px-3 font-bold text-muted-foreground text-xs uppercase tracking-[0.06em]';
const CELL = 'px-3 py-2';

function Unread({ count }: { count: number }) {
  const { t, i18n } = useTranslation('inbox');
  if (count <= 0) return null;
  const hint = t('list.unreadHint');
  return (
    <Badge className="ms-auto" title={hint}>
      <span aria-hidden="true">{new Intl.NumberFormat(i18n.language).format(count)}</span>
      <span className="sr-only">{`${t('list.unread', { count })}. ${hint}`}</span>
    </Badge>
  );
}

function Channels({ kinds }: { kinds: readonly string[] }) {
  const { t } = useTranslation('inbox');
  return (
    <span className="flex gap-1.5 text-muted-foreground">
      {kinds.map((kind) => (
        <span key={kind} title={channelName(t, kind)}>
          <ChannelIcon kind={kind} />
          <span className="sr-only">{channelName(t, kind)}</span>
        </span>
      ))}
    </span>
  );
}

/** The person the lead is assigned to; `names` holds the members the lookup knows. */
function Person({ id, names }: { id: string; names: Readonly<Record<string, string>> }) {
  const { t } = useTranslation('records');
  if (!id) return null;
  const name = id in names ? names[id] || id : t('user.unknown');
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0] ?? '')
    .join('')
    .toUpperCase();
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Avatar size="sm" aria-hidden="true">
        <AvatarFallback className="bg-secondary font-bold text-[10px] text-secondary-foreground">
          {initials}
        </AvatarFallback>
      </Avatar>
      <span className="max-w-40 truncate">{name}</span>
    </span>
  );
}

export function LeadList({
  items,
  fields,
  phone,
  onOpen,
}: {
  items: readonly InboxLeadItem[];
  fields: LeadFields;
  phone: boolean;
  onOpen(leadId: string): void;
}) {
  const { t } = useTranslation('inbox');
  const assigneeOf = (item: InboxLeadItem) =>
    fields.assignee ? text(item.row.values[fields.assignee]) : '';
  const names = usePeopleNames(items.map(assigneeOf).filter((id) => id !== ''));
  const previewOf = (item: InboxLeadItem) => (fields.preview ? item.lastMessagePreview : null);
  // The button has no handler of its own: its press, also by keyboard, reaches the row's.
  const name = (item: InboxLeadItem, size: string) => (
    <button
      type="button"
      className={cn(
        'min-w-0 break-words rounded-sm text-start outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
        size,
        item.unreadCount > 0 ? 'font-bold' : 'font-normal',
      )}
    >
      {text(item.row.values[fields.name]) || t('list.unknownLead')}
    </button>
  );
  const time = (item: InboxLeadItem) =>
    item.lastMessageAt && <RelativeTime iso={item.lastMessageAt} />;

  if (phone) {
    return (
      <ul className="flex flex-col gap-2.5">
        {items.map((item) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the name in it is the keyboard's control.
          <li
            key={item.row.id}
            className="flex cursor-pointer flex-col gap-1.5 rounded-[14px] border border-border bg-card px-4 py-3.5 hover:bg-muted/50"
            onClick={() => onOpen(item.row.id)}
          >
            <div className="flex items-start gap-2">
              {name(item, 'text-base')}
              <Unread count={item.unreadCount} />
            </div>
            {previewOf(item) && (
              <p className="truncate text-[13px] text-muted-foreground">{previewOf(item)}</p>
            )}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-muted-foreground">
              {fields.channels && <Channels kinds={item.channels} />}
              <Person id={assigneeOf(item)} names={names} />
              <span className="ms-auto">{time(item)}</span>
            </div>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div className="overflow-hidden rounded-[12px] border border-border bg-card">
      <Table>
        <TableHeader className="bg-background">
          <TableRow>
            <TableHead className={HEAD}>{t('list.name')}</TableHead>
            {fields.channels && <TableHead className={HEAD}>{t('list.channels')}</TableHead>}
            {fields.assignee && <TableHead className={HEAD}>{t('list.assignedTo')}</TableHead>}
            <TableHead className={HEAD}>{t('list.time')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => (
            <TableRow
              key={item.row.id}
              className="cursor-pointer"
              onClick={() => onOpen(item.row.id)}
            >
              {/* The one column that shrinks: its free text is cut, not the table widened. */}
              <TableCell className={cn(CELL, 'w-full max-w-0')}>
                <div className="flex items-start gap-2">
                  {name(item, 'text-sm')}
                  <Unread count={item.unreadCount} />
                </div>
                {previewOf(item) && (
                  <p className="truncate text-[13px] text-muted-foreground">{previewOf(item)}</p>
                )}
              </TableCell>
              {fields.channels && (
                <TableCell className={CELL}>
                  <Channels kinds={item.channels} />
                </TableCell>
              )}
              {fields.assignee && (
                <TableCell className={CELL}>
                  <Person id={assigneeOf(item)} names={names} />
                </TableCell>
              )}
              <TableCell className={cn(CELL, 'text-muted-foreground')}>{time(item)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
