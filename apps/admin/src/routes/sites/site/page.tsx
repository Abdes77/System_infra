// `/sites/$tenantId/$siteId`: one website for staff (autobuild/SPEC.md Q45.1201, Q45.1202,
// Q45.1204, Q45.1209). Seen with `sites.read`; without it nothing is asked. Two companies may have a
// website of one id: both ids of the address are sent, and a pair that does not belong together is
// no website. `site-view.tsx` draws; what can be done stands in `actions.tsx`.
import { useTranslation } from '@erp/i18n';
import { useQuery } from '@tanstack/react-query';
import { useParams, useRouter } from '@tanstack/react-router';
import { PageState, StaffPage, useMay } from '../../../views/page-parts';
import { Stale } from '../../catalogue/parts';
import { PageLink } from '../parts';
import { refusalOf } from '../queries';
import { sitesHref } from '../words';
import { SiteActions } from './actions';
import { type SiteName, siteQuery } from './queries';
import { SiteView } from './site-view';

export function SitePage() {
  const { t } = useTranslation('admin');
  const router = useRouter();
  const go = (href: string) => router.history.push(href);
  const params = useParams({ strict: false });
  // As the server answers them: what a change answers is kept under the ids of the answer.
  const tenantId = (params.tenantId ?? '').toLowerCase();
  const siteId = (params.siteId ?? '').toLowerCase();
  return (
    <div data-care-page="care-page:site" className="min-w-0">
      <StaffPage title={t('sites.one.title')} intro={t('sites.one.intro')} permission="sites.read">
        <div className="text-sm">
          <PageLink href={sitesHref({})} onNavigate={go}>
            {t('sites.one.back')}
          </PageLink>
        </div>
        <OneSite key={`${tenantId} ${siteId}`} name={{ tenantId, siteId }} onNavigate={go} />
      </StaffPage>
    </div>
  );
}

function OneSite({ name, onNavigate }: { name: SiteName; onNavigate: (href: string) => void }) {
  const { t } = useTranslation('admin');
  const site = useQuery(siteQuery(name));
  const mayManage = useMay('sites.manage');
  const mayTenants = useMay('tenants.read');
  const refused = refusalOf(site.error);
  // Both are the same to staff: an address that names no website.
  if (refused?.code === 'not_found' || refused?.code === 'invalid_id') {
    return (
      <p role="alert" data-slot="no-site" className="m-0 text-sm">
        {t('sites.one.notFound')}
      </p>
    );
  }
  return (
    <PageState
      query={site}
      ownNotice
      loading={t('sites.one.loading')}
      failed={
        refused?.code.startsWith('deletion_')
          ? t(`sites.conflict.${refused.code}`)
          : t('sites.one.failed')
      }
    >
      {(data) => (
        <>
          <Stale
            read={{
              data,
              error: site.error,
              isError: site.isError,
              refetch: site.refetch,
              staleSince: site.isRefetchError ? site.dataUpdatedAt : null,
            }}
          />
          <SiteActions site={data}>
            {(slots) => (
              <SiteView
                site={data}
                mayManage={mayManage}
                mayTenants={mayTenants}
                onNavigate={onNavigate}
                {...slots}
              />
            )}
          </SiteActions>
        </>
      )}
    </PageState>
  );
}
