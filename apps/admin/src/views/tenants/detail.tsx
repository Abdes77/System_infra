// `/tenants/<id>`: the tenant with tabs: overview, members, configuration (the builder on this
// tenant's draft), plan and features, billing (the non-payment clock), audit and usage (shown to
// staff holding `audit.read` and `usage.read`).
import { useTranslation } from '@erp/i18n';
import { Button, Tabs, TabsContent, TabsList, TabsTrigger } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { meQuery, tenantQuery } from '../../api';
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

export function TenantPage({ tenantId }: { tenantId: string }) {
  const { t } = useTranslation('admin');
  const me = useQuery(meQuery());
  const tenant = useQuery({ ...tenantQuery(tenantId), refetchOnMount: false, retryOnMount: false });
  const [tab, setTab] = useState<Tab>('overview');
  const data = tenant.data;
  if (tenant.isError) {
    return (
      <section role="alert" className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold">{t('tenant.notFound')}</h1>
        <Link to="/tenants" className="underline">
          {t('tenant.back')}
        </Link>
      </section>
    );
  }
  if (!data) return null;
  const permissions = me.data?.permissions ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="link" className="px-0">
          <Link to="/tenants">{t('tenant.back')}</Link>
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">{data.name}</h1>
        <StatusBadge status={data.status} />
      </div>
      <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
        <TabsList>
          {TABS.filter(
            (key) =>
              (key !== 'audit' || permissions.includes('audit.read')) &&
              (key !== 'usage' || permissions.includes('usage.read')),
          ).map((key) => (
            <TabsTrigger key={key} value={key}>
              {t(`tenant.tabs.${key}`)}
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
      </Tabs>
    </div>
  );
}
