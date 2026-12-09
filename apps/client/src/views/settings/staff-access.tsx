// `/settings/staff-access`: every time a staff member signed in as one of the workspace's users,
// newest first (design 2.10). Only for a user who holds `manageMembers`; everyone else gets the
// not-found page. Data comes only from `api.staffAccess.list`; the staff's reason is not shown.
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api, meQuery } from '../../api';
import { NotFound } from '../not-found';

export function StaffAccessPage() {
  const { t, i18n } = useTranslation('shell');
  const me = useQuery(meQuery());
  const allowed = me.data?.grants.manageMembers === true;
  const listing = useInfiniteQuery({
    queryKey: ['staff-access'],
    queryFn: ({ pageParam }) => api.staffAccess.list(pageParam ? { cursor: pageParam } : {}),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: allowed,
  });

  if (!me.data) return null;
  if (!allowed) return <NotFound />;

  const format = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const when = (iso: string) => format.format(new Date(iso));
  const items = listing.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <section className="flex max-w-4xl flex-col gap-6" aria-labelledby="staff-access-title">
      <div className="flex flex-col gap-1">
        <h1 id="staff-access-title" className="text-xl font-semibold">
          {t('staffAccess.title')}
        </h1>
        <p className="text-sm text-muted-foreground">{t('staffAccess.intro')}</p>
      </div>

      {listing.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{t('staffAccess.loadFailed')}</AlertDescription>
        </Alert>
      ) : null}
      {listing.isPending && !listing.isError ? (
        <p className="text-sm text-muted-foreground">{t('staffAccess.loading')}</p>
      ) : null}
      {listing.data && items.length === 0 ? (
        <p data-slot="staff-access-empty" className="text-sm text-muted-foreground">
          {t('staffAccess.none')}
        </p>
      ) : null}
      {items.length > 0 ? (
        <Table aria-label={t('staffAccess.title')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('staffAccess.staff')}</TableHead>
              <TableHead>{t('staffAccess.user')}</TableHead>
              <TableHead>{t('staffAccess.started')}</TableHead>
              <TableHead>{t('staffAccess.ended')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => (
              <TableRow key={item.id} data-staff-access={item.id}>
                <TableCell>{item.staffName}</TableCell>
                <TableCell>{item.userName || t('staffAccess.deletedUser')}</TableCell>
                <TableCell>{when(item.startedAt)}</TableCell>
                <TableCell>{when(item.expiresAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
      {listing.hasNextPage ? (
        <div>
          <Button
            type="button"
            variant="outline"
            disabled={listing.isFetchingNextPage}
            onClick={() => void listing.fetchNextPage()}
          >
            {t('staffAccess.loadMore')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
