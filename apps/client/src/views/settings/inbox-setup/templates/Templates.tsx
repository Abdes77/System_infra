// The message templates of a WhatsApp channel, as Meta last answered them, in a drawer. "Sync
// now" only queues the reading at Meta, so the list is read again after 5, 15 and 30 seconds
// while the page is visible, until a template is newer than every one read before the press.
import { useTranslation } from '@erp/i18n';
import {
  Badge,
  cn,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useIsMobile,
} from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { type RefObject, useEffect, useId, useRef, useState } from 'react';
import { api, queryClient } from '../../../../api';
import type { PageMe } from '../../../../page-chunk';
import type { Channel } from '../kinds';
import { ActionButton } from '../parts/action-button';
import { FailedCall } from '../parts/failed-call';
import { INBOX_KEY } from '../parts/queries';
import { QueryState } from '../parts/query-state';
import { isReadOnly, ReadOnlyNote } from '../parts/read-only';
import { useSend } from '../parts/use-send';
import { templateText } from './template-text';

type Template = Awaited<ReturnType<typeof api.inbox.whatsapp.templates.list>>['items'][number];

/** The waits before each reading after a sync: 5, 15 and 30 seconds after it was asked for. */
const WAITS = [5_000, 10_000, 15_000];
const STATUSES = ['draft', 'pending', 'approved', 'rejected', 'paused', 'disabled'];
const CATEGORIES = ['MARKETING', 'UTILITY', 'AUTHENTICATION'];

/** Server times only: the visitor's clock takes no part. */
const newest = (items: readonly Template[]): number =>
  items.reduce((latest, item) => Math.max(latest, Date.parse(item.syncedAt) || 0), 0);

function Text({ template }: { template: Template }) {
  const { t } = useTranslation('channels');
  const id = useId();
  const [open, setOpen] = useState(false);
  const { header, body, footer, buttons } = templateText(template.components);
  const all = [header, body, footer, ...buttons].filter((part) => part !== undefined).join('\n');
  if (all === '') return null;
  const long = all.length > 160 || all.split('\n').length > 4;
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      <div
        id={id}
        data-slot="template-text"
        dir="auto"
        className={cn(
          'w-full text-sm break-words whitespace-pre-wrap',
          long && !open && 'line-clamp-3',
        )}
      >
        {header === undefined ? null : <p className="m-0 font-semibold">{header}</p>}
        {body === undefined ? null : <p className="m-0">{body}</p>}
        {footer === undefined ? null : <p className="m-0 text-muted-foreground">{footer}</p>}
        {buttons.length === 0 ? null : (
          <p className="m-0 text-muted-foreground">
            {t('templates.buttons', { labels: buttons.join(' · ') })}
          </p>
        )}
      </div>
      {long ? (
        <ActionButton
          variant="outline"
          size="sm"
          aria-expanded={open}
          aria-controls={id}
          aria-label={t(open ? 'templates.lessNamed' : 'templates.moreNamed', {
            name: template.name,
          })}
          onClick={() => setOpen((now) => !now)}
        >
          {t(open ? 'templates.less' : 'templates.more')}
        </ActionButton>
      ) : null}
    </div>
  );
}

function useRow(template: Template) {
  const { t } = useTranslation('channels');
  const { status, category, rejectionReason } = template;
  return {
    state: (
      <Badge
        variant={
          status === 'approved' ? 'secondary' : status === 'rejected' ? 'destructive' : 'outline'
        }
        data-slot="template-status"
        className="font-semibold"
      >
        {STATUSES.includes(status) ? t(`templates.status.${status}`) : status}
      </Badge>
    ),
    category:
      category === null
        ? ''
        : CATEGORIES.includes(category)
          ? t(`templates.category.${category}`)
          : category,
    reason:
      status === 'rejected' && rejectionReason ? (
        <p data-slot="template-reason" className="m-0 text-[13px] text-destructive">
          {t('templates.reason', { reason: rejectionReason })}
        </p>
      ) : null,
  };
}

function Card({ template }: { template: Template }) {
  const row = useRow(template);
  return (
    <li
      data-template={`${template.name}/${template.language}`}
      className="flex min-w-0 flex-col gap-1.5 rounded-[14px] border bg-card px-4 py-3.5"
    >
      <div className="flex items-start justify-between gap-2.5">
        <h3 dir="auto" className="m-0 min-w-0 text-base font-bold break-words">
          {template.name}
        </h3>
        {row.state}
      </div>
      <p className="m-0 text-[13px] text-muted-foreground">
        <span dir="ltr">{template.language}</span>
        {row.category === '' ? '' : ` · ${row.category}`}
      </p>
      {row.reason}
      <Text template={template} />
    </li>
  );
}

const HEAD =
  'bg-background px-3 text-xs font-bold tracking-[0.06em] text-muted-foreground uppercase';

function Row({ template }: { template: Template }) {
  const row = useRow(template);
  return (
    <TableRow data-template={`${template.name}/${template.language}`}>
      <th
        scope="row"
        className="min-w-36 px-3 py-2 text-start align-top text-sm font-bold break-words whitespace-normal"
      >
        {template.name}
      </th>
      <TableCell className="px-3 align-top text-muted-foreground" dir="ltr">
        {template.language}
      </TableCell>
      <TableCell className="px-3 align-top text-muted-foreground">{row.category}</TableCell>
      <TableCell className="px-3 align-top whitespace-normal">
        {row.state}
        {row.reason}
      </TableCell>
      <TableCell className="min-w-56 px-3 align-top whitespace-normal">
        <Text template={template} />
      </TableCell>
    </TableRow>
  );
}

function List({ items, labelledBy }: { items: Template[]; labelledBy: string }) {
  const { t } = useTranslation('channels');
  const phone = useIsMobile();
  const key = (item: Template) => `${item.name}/${item.language}`;
  if (items.length === 0) {
    return (
      <p data-slot="no-templates" className="m-0 text-sm text-muted-foreground">
        {t('templates.empty')}
      </p>
    );
  }
  if (phone) {
    return (
      <ul aria-labelledby={labelledBy} className="m-0 flex list-none flex-col gap-2.5 p-0">
        {items.map((item) => (
          <Card key={key(item)} template={item} />
        ))}
      </ul>
    );
  }
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <Table aria-labelledby={labelledBy} className="min-w-180">
        <TableHeader>
          <TableRow>
            <TableHead className={HEAD}>{t('templates.name')}</TableHead>
            <TableHead className={HEAD}>{t('templates.language')}</TableHead>
            <TableHead className={HEAD}>{t('templates.categoryHead')}</TableHead>
            <TableHead className={HEAD}>{t('templates.statusHead')}</TableHead>
            <TableHead className={HEAD}>{t('templates.textHead')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => (
            <Row key={key(item)} template={item} />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Body({ channel, me, titleId }: { channel: Channel; me: PageMe; titleId: string }) {
  const { t } = useTranslation('channels');
  const base = useId();
  const readOnly = isReadOnly(me);
  const query = useQuery(
    {
      queryKey: [...INBOX_KEY, 'templates', channel.id],
      queryFn: () => api.inbox.whatsapp.templates.list({ channelId: channel.id }),
      retry: false,
      gcTime: 0,
      staleTime: Number.POSITIVE_INFINITY,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
    queryClient,
  );
  // What was newest before the press, while the reading asked for is waited for.
  const [since, setSince] = useState<number | null>(null);
  const [said, setSaid] = useState<'asked' | 'updated' | 'unchanged' | null>(null);
  const sending = useSend({
    mutationFn: (_before: number) => api.inbox.whatsapp.templates.sync({ channelId: channel.id }),
  });

  const read = useRef(query.refetch);
  read.current = query.refetch;
  useEffect(() => {
    if (since === null) return;
    let live = true;
    let asleep = false;
    let step = 0;
    let timer: ReturnType<typeof setTimeout>;
    const wait = () => {
      timer = setTimeout(run, WAITS[step]);
    };
    const run = async () => {
      if (document.visibilityState === 'hidden') {
        asleep = true;
        return;
      }
      step += 1;
      const result = await read.current();
      if (!live) return;
      const newer = newest(result.data?.items ?? []) > since;
      if (!newer && step < WAITS.length) return wait();
      // A reading that failed says so by itself: it cannot say that nothing changed.
      setSaid(newer ? 'updated' : result.isError ? null : 'unchanged');
      setSince(null);
    };
    const shown = () => {
      if (!asleep || document.visibilityState === 'hidden') return;
      asleep = false;
      void run();
    };
    document.addEventListener('visibilitychange', shown);
    wait();
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', shown);
    };
  }, [since]);

  const readOnlyId = readOnly ? `${base}-read-only` : undefined;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6">
      <QueryState query={query}>
        {({ items }) => (
          <>
            <div className="flex flex-col items-start gap-1">
              <ActionButton
                data-slot="sync"
                working={sending.working || since !== null}
                workingLabel={t('templates.syncing')}
                offBecause={readOnlyId}
                onClick={() => {
                  setSaid(null);
                  const before = newest(items);
                  sending.send(before, () => {
                    setSaid('asked');
                    setSince(before);
                  });
                }}
              >
                {t('templates.sync')}
              </ActionButton>
              {readOnlyId ? <ReadOnlyNote id={readOnlyId} /> : null}
            </div>
            <p role="status" data-slot="sync-said" className="m-0 text-sm empty:-mt-4">
              {said === null ? '' : t(`templates.said.${said}`)}
            </p>
            <FailedCall error={sending.error} />
            <List items={items} labelledBy={titleId} />
          </>
        )}
      </QueryState>
    </div>
  );
}

export function Templates({
  channel,
  me,
  returnFocus,
  onClose,
}: {
  channel: Channel;
  me: PageMe;
  returnFocus: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const { t } = useTranslation('channels');
  const titleId = useId();
  return (
    <Sheet open onOpenChange={(open) => (open ? null : onClose())}>
      <SheetContent
        closeLabel={t('common:close')}
        className="w-full gap-0 bg-card text-card-foreground sm:max-w-4xl"
        onCloseAutoFocus={(event) => {
          // No trigger of its own, so the way back is ours; else the page's title.
          event.preventDefault();
          const back = returnFocus.current;
          (back?.isConnected
            ? back
            : document.querySelector<HTMLElement>('[data-slot="setup-title"]')
          )?.focus();
        }}
      >
        <SheetHeader className="gap-0.5 border-b px-6 py-5 pe-12">
          <SheetTitle id={titleId} className="text-lg font-bold">
            {t('templates.title', { name: channel.name })}
          </SheetTitle>
          <SheetDescription className="text-[13px]">{t('templates.description')}</SheetDescription>
        </SheetHeader>
        <Body channel={channel} me={me} titleId={titleId} />
      </SheetContent>
    </Sheet>
  );
}
