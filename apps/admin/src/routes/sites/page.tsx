// `/sites?status=&flagged=1&address=&tenant=`: the websites of every company and the switch for all
// of them (autobuild/SPEC.md Q45.1201, Q45.1203); `/sites?part=reports&show=`: what visitors
// reported (Q45.1205). Seen with `sites.read`; without it nothing is asked. The filters are the
// page's address, so a link or Back shows the same list.
import { useTranslation } from '@erp/i18n';
import { useRouter, useSearch } from '@tanstack/react-router';
import { validateSitesSearch } from '../../views/care/routes';
import { StaffPage } from '../../views/page-parts';
import { SitesList } from './list';
import { SiteParts } from './parts';
import { SitesReports } from './reports';
import { SitesSwitch } from './switch';
import { sitesHref } from './words';

export function SitesPage() {
  const { t } = useTranslation('admin');
  const router = useRouter();
  const go = (href: string) => router.history.push(href);
  // The router hands on what the route's `validateSearch` dropped, so it is dropped here once more.
  const filters = validateSitesSearch(useSearch({ strict: false }));
  const reports = filters.part === 'reports';
  return (
    <div data-care-page="care-page:sites" className="min-w-0">
      <StaffPage
        title={t('sites.title')}
        intro={t(reports ? 'sites.reports.intro' : 'sites.intro')}
        permission="sites.read"
      >
        <SiteParts current={reports ? 'reports' : 'websites'} onNavigate={go} />
        {reports ? (
          <SitesReports
            show={filters.show ?? 'open'}
            onShow={(show) =>
              go(sitesHref({ part: 'reports', show: show === 'open' ? undefined : show }))
            }
            onNavigate={go}
          />
        ) : (
          <>
            <SitesSwitch />
            <SitesList filters={filters} onFilter={(next) => go(sitesHref(next))} onNavigate={go} />
          </>
        )}
      </StaffPage>
    </div>
  );
}
