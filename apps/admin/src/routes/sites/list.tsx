// The part "Websites" of `/sites`: reads the list (`sites.list`) with the filters of the address.
// `list-view.tsx` draws.
import { useTranslation } from '@erp/i18n';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useMay } from '../../views/page-parts';
import { SitesListView } from './list-view';
import { refusalOf, sitesQuery } from './queries';
import { rowsOf, type SiteFilters } from './words';

export function SitesList({
  filters,
  onFilter,
  onNavigate,
}: {
  filters: SiteFilters;
  onFilter: (filters: SiteFilters) => void;
  onNavigate: (href: string) => void;
}) {
  const { t } = useTranslation('admin');
  const mayTenants = useMay('tenants.read');
  const list = useInfiniteQuery(sitesQuery(filters));
  const refused = refusalOf(list.error);
  return (
    <SitesListView
      filters={filters}
      onFilter={onFilter}
      onNavigate={onNavigate}
      mayTenants={mayTenants}
      addressRefused={
        filters.address && refused?.code === 'invalid_hostname'
          ? t('sites.filter.addressRefused')
          : undefined
      }
      list={{
        data: list.data ? rowsOf(list.data.pages.flatMap((page) => page.sites)) : undefined,
        error: list.error,
        isError: list.isError,
        refetch: list.refetch,
        // A page that could not be added is said at its button.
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
    />
  );
}
