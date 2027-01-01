// `/settings/portal/domain` (autobuild/SPEC.md QU23.30): the customer portal on addresses of the
// company's own. The page is `domain-page.tsx` with `api.portalDomains.*`; who may open it stands in
// `portal/access.ts`. While own addresses are not set up on the platform, `request` and `verify`
// answer `NOT_FOUND`, and `verify` answers it for an unknown name too.
import { useTranslation } from '@erp/i18n';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { api, meQuery, queryClient } from '../../api';
import type { PageMe } from '../../page-chunk';
import { loadFresh } from '../../page-data';
import { domainPage } from './domain-page';
import { addressPage, linkOpen, pageAllowed, portalPage } from './portal/access';
import { PageLink } from './portal/PageLink';
import { PORTAL_KEY, settingsQuery } from './portal/queries';

/** Back to the portal's settings, for who may open them. */
function Back() {
  const me = useQuery(meQuery(), queryClient).data;
  return me && linkOpen(portalPage, me) ? <PageLink page={portalPage} /> : null;
}

/** The address the portal has without one of its own, for who may read the portal's settings. */
function StandardAddress() {
  const { t } = useTranslation('portalSettings');
  const me = useQuery(meQuery(), queryClient).data;
  const settings = useQuery(
    {
      ...settingsQuery(),
      enabled: me !== undefined && pageAllowed(portalPage, me),
      refetchOnMount: false,
      retryOnMount: false,
    },
    queryClient,
  );
  if (settings.data?.portalUrl) {
    return (
      <p data-slot="standard-address" className="text-sm">
        {t('domain.standard')}{' '}
        <bdi dir="ltr" className="font-medium break-all">
          {settings.data.portalUrl}
        </bdi>
      </p>
    );
  }
  if (!settings.isError) return null;
  return <p className="text-sm text-muted-foreground">{t('domain.standardFailed')}</p>;
}

const { DomainPage, loadData: loadDomains } = domainPage({
  feature: addressPage.feature,
  grant: 'customize',
  queryKey: ['portal-domains'],
  api: api.portalDomains,
  namespace: 'portalSettings',
  prefix: 'domain',
  titleId: 'portal-domain-title',
  notFound: { request: 'notSetUp', verify: 'goneOrNotSetUp' },
  retry: true,
  Head: Back,
  Beside: StandardAddress,
});

export { DomainPage as PortalDomainPage };

/** The route's data loader: the names, and the standard address for who may read it. */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  await Promise.all([
    loadDomains(me, client),
    pageAllowed(addressPage, me) && pageAllowed(portalPage, me)
      ? loadFresh(PORTAL_KEY, () => client.prefetchQuery(settingsQuery()))
      : undefined,
  ]);
}
