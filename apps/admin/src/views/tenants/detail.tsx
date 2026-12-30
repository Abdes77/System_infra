// `/tenants/<id>`: the tenant with tabs: overview, members, configuration (the builder on this
// tenant's draft), plan and features, billing (the non-payment clock), audit and usage (shown to
// staff holding `audit.read` and `usage.read`).
import { useTranslation } from '@erp/i18n';
import { Button, Tabs, TabsContent, TabsList, TabsTrigger } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { errorCode, meQuery, tenantQuery } from '../../api';
import { AuditTab } from './audit';
import { BillingTab } from './billing';
import { ConfigurationTab } from './configuration';
import { StatusBadge } from './list';
import { MembersTab } from './members';
import { OverviewTab } from './overview';
import { PlanTab } from './plan';
import { UsageTab } from './usage';

const TABS = ['overview', 'members', 'configuration', 'plan', 'billing', 'audit', 'usage'] as const;
type Tab = (typeof TABS)[number];

/** `?tab=` of `/tenants/<id>`; anything else is dropped. */
export function validateTenantSearch(raw: Record<string, unknown>): { tab?: Tab } {
  const tab = TABS.find((key) => key === raw.tab);
  return tab ? { tab } : {};
}

export function TenantPage({ tenantId, tab }: { tenantId: string; tab?: Tab | undefined }) {
  const { t } = useTranslation('admin');
  const me = useQuery(meQuery());
  const tenant = useQuery({ ...tenantQuery(tenantId), refetchOnMount: false, retryOnMount: false });
  const navigate = useNavigate();
  // The clicked tab is drawn at once; the address follows, and a new address wins.
  const [shown, setShown] = useState({ address: tab, tab });
  if (shown.address !== tab) setShown({ address: tab, tab });
  const data = tenant.data;
  const code = tenant.isError ? errorCode(tenant.error) : undefined;
  // Every change on a tab reads the tenant again: a read that merely failed takes nothing away.
  if (tenant.isError && (!data || code === 'NOT_FOUND' || code === 'FORBIDDEN')) {
    return (
      <section role="alert" className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold">{t('tenant.notFound')}</h1>
        <Link
          to="/tenants"
          className="inline-flex items-center self-start underline max-md:min-h-11"
        >
          {t('tenant.back')}
        </Link>
      </section>
    );
  }
  if (!data) return null;
  const permissions = me.data?.permissions ?? [];
  const allowed = TABS.filter(
    (key) =>
      (key !== 'audit' || permissions.includes('audit.read')) &&
      (key !== 'usage' || permissions.includes('usage.read')),
  );
  // An address that names no tab, an unknown one or one the role may not see opens the overview.
  const open: Tab = shown.tab && allowed.includes(shown.tab) ? shown.tab : 'overview';
  const choose = (next: string) => {
    setShown({ address: tab, tab: next as Tab });
    void navigate({
      to: '/tenants/$tenantId',
      params: { tenantId },
      search: () => ({ tab: next as Tab }),
      replace: true,
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="link" className="px-0 max-md:min-h-11">
          <Link to="/tenants">{t('tenant.back')}</Link>
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">{data.name}</h1>
        <StatusBadge status={data.status} />
      </div>
      {tenant.isError ? (
        <p role="alert" data-slot="tenant-refresh-failed" className="m-0 text-sm text-destructive">
          {t('pageParts.refreshFailed')}
        </p>
      ) : null}
      <Tabs value={open} onValueChange={choose}>
        {/* Seven tabs do not fit a phone in one line: they wrap, each high enough to touch. */}
        <TabsList className="max-w-full flex-wrap justify-start group-data-[orientation=horizontal]/tabs:h-auto max-md:[&_button]:min-h-11">
          {allowed.map((key) => (
            <TabsTrigger key={key} value={key}>
              {t(`tenant.tabs.${key}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="overview">
          <OverviewTab
            tenant={data}
            canClose={permissions.includes('tenants.write')}
            canSetTrialEnd={permissions.includes('billing.override')}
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
      </Tabs>
    </div>
  );
}
