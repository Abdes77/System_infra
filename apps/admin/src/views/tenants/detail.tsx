// `/tenants/<id>`: the tenant with tabs: overview, members, configuration (the builder on this
// tenant's draft), plan and features, billing (the non-payment clock), audit and usage (shown to
// staff holding `audit.read` and `usage.read`), and the tabs of `careTenantTabs`. The open tab
// stands in the address (`?tab=<key>`), so it can be linked and survives a reload; a key that the
// reader may not open shows the overview.
import { useTranslation } from '@erp/i18n';
import { Button, cn, Tabs, TabsContent, TabsList, TabsTrigger } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Suspense } from 'react';
import { meQuery, tenantQuery } from '../../api';
import { careTenantTabs, validateTenantSearch } from '../care/tenant-tabs';
import { TOUCH } from '../touch';
import { AuditTab } from './audit';
import { BillingTab } from './billing';
import { ConfigurationTab } from './configuration';
import { StatusBadge } from './list';
import { MembersTab } from './members';
import { OverviewTab } from './overview';
import { PlanTab } from './plan';
import { UsageTab } from './usage';

const TABS = ['overview', 'members', 'configuration', 'plan', 'billing', 'audit', 'usage'] as const;

/** The links that stand alone in a list of facts (the hostnames) are 44 px high on a phone too. */
const PHONE_LINKS =
  'max-md:[&_dd_li_a]:inline-flex max-md:[&_dd_li_a]:min-h-11 max-md:[&_dd_li_a]:items-center';

export function TenantPage({ tenantId }: { tenantId: string }) {
  const { t } = useTranslation('admin');
  const me = useQuery(meQuery());
  const tenant = useQuery({ ...tenantQuery(tenantId), refetchOnMount: false, retryOnMount: false });
  const navigate = useNavigate();
  // The router hands on what the route's `validateSearch` dropped, so it is dropped here once more.
  const search = validateTenantSearch(useSearch({ strict: false }));
  const data = tenant.data;
  if (tenant.isError) {
    return (
      <section role="alert" className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold">{t('tenant.notFound')}</h1>
        <Link to="/tenants" className="underline max-md:flex max-md:min-h-11 max-md:items-center">
          {t('tenant.back')}
        </Link>
      </section>
    );
  }
  if (!data) return null;
  const permissions = me.data?.permissions ?? [];
  const shown = TABS.filter(
    (key) =>
      (key !== 'audit' || permissions.includes('audit.read')) &&
      (key !== 'usage' || permissions.includes('usage.read')),
  );
  const care = careTenantTabs.filter((entry) => permissions.includes(entry.permission));
  const keys: string[] = [...shown, ...care.map((entry) => entry.key)];
  const tab = search.tab && keys.includes(search.tab) ? search.tab : 'overview';
  // Another tab: what the address said for the one before goes. No new history entry.
  const open = (key: string) =>
    void navigate({
      to: '/tenants/$tenantId',
      params: { tenantId },
      search: key === 'overview' ? {} : { tab: key },
      replace: true,
      resetScroll: false,
    });

  return (
    <div className={cn('flex min-w-0 flex-col gap-4', TOUCH, PHONE_LINKS)}>
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="link" className="px-0">
          <Link to="/tenants">{t('tenant.back')}</Link>
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {/* Takes the focus when the button that opened a dialog is gone after it. */}
        <h1 data-slot="page-title" tabIndex={-1} className="text-xl font-semibold outline-none">
          {data.name}
        </h1>
        <StatusBadge status={data.status} />
      </div>
      <Tabs value={tab} onValueChange={open}>
        {/* At phone width the list wraps and grows with its 44 px controls. */}
        <TabsList className="max-md:h-auto! max-md:w-full max-md:flex-wrap">
          {shown.map((key) => (
            <TabsTrigger key={key} value={key}>
              {t(`tenant.tabs.${key}`)}
            </TabsTrigger>
          ))}
          {care.map((entry) => (
            <TabsTrigger key={entry.key} value={entry.key}>
              {t(entry.labelKey)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="overview">
          <OverviewTab
            tenant={data}
            canClose={permissions.includes('tenants.write')}
            canSeeRefunds={permissions.includes('payments.refunds')}
          />
        </TabsContent>
        <TabsContent value="members">
          <MembersTab
            tenant={data}
            canSignInAs={permissions.includes('support.signin') && data.status === 'active'}
            staffId={me.data?.staffId ?? null}
          />
        </TabsContent>
        <TabsContent value="configuration">
          <ConfigurationTab
            tenantId={data.id}
            canEdit={permissions.includes('config.edit')}
            canUpgrade={permissions.includes('upgrades.run') && data.status === 'active'}
          />
        </TabsContent>
        <TabsContent value="plan">
          <PlanTab tenantId={data.id} canWrite={permissions.includes('plans.write')} />
        </TabsContent>
        <TabsContent value="billing">
          <BillingTab tenantId={data.id} canWrite={permissions.includes('billing.override')} />
        </TabsContent>
        <TabsContent value="audit">
          <AuditTab tenantId={data.id} />
        </TabsContent>
        <TabsContent value="usage">
          <UsageTab tenantId={data.id} />
        </TabsContent>
        {care.map(({ key, Tab }) => (
          <TabsContent key={key} value={key}>
            <Suspense
              fallback={
                <span role="status" className="text-sm text-muted-foreground">
                  {t('common:loading')}
                </span>
              }
            >
              <Tab tenantId={data.id} tenant={data} />
            </Suspense>
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
