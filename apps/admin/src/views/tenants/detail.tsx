// `/tenants/<id>`: the tenant with tabs. Overview and Members hold what the API gives today; the
// Configuration, Plan and Billing tabs are filled by later steps and show an empty state.
import { useTranslation } from '@erp/i18n';
import { Button, Tabs, TabsContent, TabsList, TabsTrigger } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { meQuery, tenantQuery } from '../../api';
import { RollbackUpgrade } from '../../routes/upgrades/rollback';
import { EmptyState } from '../shell';
import { StatusBadge } from './list';
import { MembersTab } from './members';
import { OverviewTab } from './overview';

const TABS = ['overview', 'members', 'configuration', 'plan', 'billing'] as const;
type Tab = (typeof TABS)[number];

export function TenantPage({ tenantId }: { tenantId: string }) {
  const { t } = useTranslation('admin');
  const me = useQuery(meQuery());
  const tenant = useQuery(tenantQuery(tenantId));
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
          {TABS.map((key) => (
            <TabsTrigger key={key} value={key}>
              {t(`tenant.tabs.${key}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="overview">
          <OverviewTab tenant={data} canClose={permissions.includes('tenants.write')} />
        </TabsContent>
        <TabsContent value="members">
          <MembersTab
            tenant={data}
            canSignInAs={permissions.includes('support.signin') && data.status === 'active'}
          />
        </TabsContent>
        <TabsContent value="configuration">
          <div className="flex flex-col gap-6">
            {permissions.includes('upgrades.run') && data.status === 'active' ? (
              <RollbackUpgrade tenantId={data.id} />
            ) : null}
            <EmptyState title={t('empty.configuration')} text={t('empty.later')} />
          </div>
        </TabsContent>
        <TabsContent value="plan">
          <EmptyState title={t('empty.plan')} text={t('empty.later')} />
        </TabsContent>
        <TabsContent value="billing">
          <EmptyState title={t('empty.billing')} text={t('empty.later')} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
