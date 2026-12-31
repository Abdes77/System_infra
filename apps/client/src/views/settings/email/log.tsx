// The Log tab: the messages of the last 90 days with filters (status, kind, exact recipient),
// next page by cursor. The log holds no subject and no body.
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { api } from '../../../api';
import { ErrorNotice, emailProblem, formatTime, LoadFailed } from './common';

type Filters = Omit<NonNullable<Parameters<typeof api.emailLog.list>[0]>, 'cursor' | 'limit'>;

export const LOG_STATUSES = [
  'sent',
  'delayed',
  'delivered',
  'bounced',
  'complained',
  'failed',
  'held',
  'suppressed',
  'limited',
  'paused',
  'invalid',
] as const;

export function LogTab() {
  const { t, i18n } = useTranslation('email');
  const [status, setStatus] = useState<string>('all');
  const [kind, setKind] = useState('');
  const [recipient, setRecipient] = useState('');
  const [applied, setApplied] = useState<Filters>({});

  const log = useInfiniteQuery({
    queryKey: ['email', 'log', applied],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.emailLog.list({ ...applied, cursor: pageParam }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const items = log.data?.pages.flatMap((p) => p.items);

  function submit(event: FormEvent) {
    event.preventDefault();
    const next: Filters = {};
    const known = LOG_STATUSES.find((s) => s === status);
    if (known) next.status = known;
    if (kind.trim() !== '') next.kind = kind.trim();
    if (recipient.trim() !== '') next.recipient = recipient.trim();
    setApplied(next);
  }

  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted-foreground">{t('log.intro')}</p>
      <form
        onSubmit={submit}
        className="flex flex-wrap items-end gap-3"
        aria-label={t('log.filters')}
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="email-log-status">{t('log.status')}</Label>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger id="email-log-status" aria-label={t('log.status')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('log.anyStatus')}</SelectItem>
              {LOG_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {t(`log.statuses.${s}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="email-log-kind">{t('log.kind')}</Label>
          <Input
            id="email-log-kind"
            dir="ltr"
            maxLength={40}
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="email-log-recipient">{t('log.recipient')}</Label>
          <Input
            id="email-log-recipient"
            type="email"
            dir="ltr"
            maxLength={254}
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
          />
        </div>
        <Button type="submit">{t('log.apply')}</Button>
      </form>

      {log.isError ? (
        // A refusal the page has a text for (`invalid_cursor`, ...); any other failure to read.
        emailProblem(log.error) === 'generic' ? (
          <LoadFailed />
        ) : (
          <ErrorNotice error={log.error} />
        )
      ) : null}
      {!items && !log.isError ? (
        <p className="text-sm text-muted-foreground">{t('loading')}</p>
      ) : null}
      {items && items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('log.none')}</p>
      ) : null}
      {items && items.length > 0 ? (
        <Table aria-label={t('log.heading')} data-slot="email-log">
          <TableHeader>
            <TableRow>
              <TableHead>{t('log.time')}</TableHead>
              <TableHead>{t('log.kind')}</TableHead>
              <TableHead>{t('log.recipient')}</TableHead>
              <TableHead>{t('log.sender')}</TableHead>
              <TableHead>{t('log.via')}</TableHead>
              <TableHead>{t('log.status')}</TableHead>
              <TableHead>{t('log.error')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((m) => (
              <TableRow key={m.id} data-message={m.id}>
                <TableCell>{formatTime(m.createdAt, i18n.language)}</TableCell>
                <TableCell dir="ltr">{m.kind}</TableCell>
                <TableCell dir="ltr" className="break-all">
                  {m.recipient}
                </TableCell>
                <TableCell dir="ltr" className="break-all">
                  {m.sender ?? ''}
                </TableCell>
                <TableCell>{m.via ? t(`log.vias.${m.via}`) : ''}</TableCell>
                <TableCell data-status={m.status}>{t(`log.statuses.${m.status}`)}</TableCell>
                <TableCell dir="ltr">{m.errorCode ?? ''}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
      {log.hasNextPage ? (
        <div>
          <Button
            type="button"
            variant="outline"
            disabled={log.isFetchingNextPage}
            onClick={() => log.fetchNextPage()}
          >
            {t('log.more')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
