// `/sites?status=&flagged=1&address=&tenant=`: the websites of every company and the switch for all
// of them (autobuild/SPEC.md Q45.1201, Q45.1203). Seen with `sites.read`; without it nothing is
// asked. The filters are the page's address, so a link or Back shows the same list. The part
// "Reports" comes as a second part beside the list (TWS12S10).
import { useTranslation } from '@erp/i18n';
import { useRouter, useSearch } from '@tanstack/react-router';
import { validateSitesSearch } from '../../views/care/routes';
import { StaffPage } from '../../views/page-parts';
import { SitesList } from './list';
import { SitesSwitch } from './switch';
import { sitesHref } from './words';

export function SitesPage() {
  const { t } = useTranslation('admin');
  const router = useRouter();
  const go = (href: string) => router.history.push(href);
  // The router hands on what the route's `validateSearch` dropped, so it is dropped here once more.
  const filters = validateSitesSearch(useSearch({ strict: false }));
  return (
    <div data-care-page="care-page:sites" className="min-w-0">
      <StaffPage title={t('sites.title')} intro={t('sites.intro')} permission="sites.read">
        <SitesSwitch />
        <SitesList filters={filters} onFilter={(next) => go(sitesHref(next))} onNavigate={go} />
      </StaffPage>
    </div>
  );
}
