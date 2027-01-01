// The part "Reports" of `/sites`: reads what visitors reported (`sites.reports.list`) and works one
// off (`sites.reports.close`, with `sites.manage`). `reports-view.tsx` draws.
import type { StaffSiteReport } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { type InfiniteData, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api';
import { useMay } from '../../views/page-parts';
import type { ToldMessage } from '../catalogue/parts';
import { reportsKey, reportsQuery, useQuestion } from './queries';
import { SiteReportsView } from './reports-view';
import type { ReportsShow } from './words';

type Pages = InfiniteData<{ reports: StaffSiteReport[]; nextCursor: string | null }>;

export function SitesReports({
  show,
  onShow,
  onNavigate,
}: {
  show: ReportsShow;
  onShow: (show: ReportsShow) => void;
  onNavigate: (href: string) => void;
}) {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const mayClose = useMay('sites.manage');
  const list = useInfiniteQuery(reportsQuery(show));
  const [told, setTold] = useState<ToldMessage | null>(null);

  const close = useQuestion<string, StaffSiteReport>({
    field: 'note',
    send: (id, note) => api.staff.sites.reports.close({ id, note }),
    done: (report) => {
      // The report stays where it is, as the server now tells it; the other choices are read anew.
      client.setQueryData<Pages>(reportsKey(show), (data) =>
        data
          ? {
              ...data,
              pages: data.pages.map((page) => ({
                ...page,
                reports: page.reports.map((one) => (one.id === report.id ? report : one)),
              })),
            }
          : data,
      );
      for (const other of ['open', 'done', 'all'] as const) {
        if (other !== show) client.removeQueries({ queryKey: reportsKey(other) });
      }
      return t('sites.reports.closed');
    },
    refused: (code) =>
      t([`sites.reports.refused.${code}`, `sites.conflict.${code}`, 'sites.refused'], { code }),
    noAnswer: t('sites.noAnswer'),
    tell: setTold,
    reread: [reportsKey(show)],
  });

  const rows = list.data?.pages.flatMap((page) => page.reports);
  return (
    <SiteReportsView
      show={show}
      onShow={(next) => {
        setTold(null);
        onShow(next);
      }}
      onNavigate={onNavigate}
      told={told}
      list={{
        // A report that came in meanwhile moves the others: none stands twice.
        data: rows ? [...new Map(rows.map((row) => [row.id, row])).values()] : undefined,
        error: list.error,
        isError: list.isError,
        refetch: list.refetch,
        staleSince: list.isRefetchError ? list.dataUpdatedAt : null,
      }}
      more={
        list.hasNextPage
          ? {
              busy: list.isFetchingNextPage,
              failed: list.isFetchNextPageError,
              onLoad: () => void list.fetchNextPage(),
            }
          : null
      }
      onClose={mayClose ? (id) => close.ask(id) : null}
      question={close.state}
    />
  );
}
