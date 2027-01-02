// `/tenants/<id>`: the tenant with tabs: overview, members, configuration and audit (both say that
// they are in the workspace itself, `in-workspace.tsx`), plan and features, billing (the non-payment
// clock), usage (audit and usage are shown to staff holding `audit.read` and `usage.read`), and the
// tabs of `careTenantTabs`. The open tab
// stands in the address (`?tab=<key>`), so it can be linked and survives a reload; a key that the
// reader may not open shows the overview.
import { useTranslation } from '@erp/i18n';
import { Button, cn, Tabs, TabsContent, TabsList, TabsTrigger } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { Suspense, useEffect, useRef, useState } from 'react';
import { errorCode, meQuery, tenantQuery } from '../../api';
import { careTenantTabs } from '../care/tenant-tabs';
import { TOUCH } from '../touch';
import { BillingTab } from './billing';
import { ConfigurationTab } from './configuration';
import { InWorkspace } from './in-workspace';
import { StatusBadge } from './list';
import { MembersTab } from './members';
import { OverviewTab } from './overview';
import { PlanTab } from './plan';
import { UsageTab } from './usage';

const TABS = ['overview', 'members', 'configuration', 'plan', 'billing', 'audit', 'usage'] as const;

/** The links that stand alone in a list of facts (the hostnames) are 44 px high on a phone too. */
const PHONE_LINKS =
  'max-md:[&_dd_li_a]:inline-flex max-md:[&_dd_li_a]:min-h-11 max-md:[&_dd_li_a]:items-center';

/** `tab` is the `?tab=` of the address, as `validateTenantSearch` hands it on. */
export function TenantPage({ tenantId, tab }: { tenantId: string; tab?: string | undefined }) {
  const { t } = useTranslation('admin');
  const me = useQuery(meQuery());
  const tenant = useQuery({ ...tenantQuery(tenantId), refetchOnMount: false, retryOnMount: false });
  const navigate = useNavigate();
  // The clicked tab is drawn at once; the address follows, and a new address wins.
  const [shown, setShown] = useState({ address: tab, tab });
  if (shown.address !== tab) setShown({ address: tab, tab });
  // The button of `InWorkspace` goes with the tab it stands on: the focus goes on to the Members tab.
  const membersTab = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (shown.tab !== 'members') return;
    if (document.activeElement?.closest('[data-slot="in-workspace"]')) membersTab.current?.focus();
  }, [shown.tab]);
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
  const care = careTenantTabs.filter((entry) => permissions.includes(entry.permission));
  const keys: string[] = [...allowed, ...care.map((entry) => entry.key)];
  // An address that names no tab, an unknown one or one the role may not see opens the overview.
  const open = shown.tab && keys.includes(shown.tab) ? shown.tab : 'overview';
  // Another tab: what the address said for the one before goes. No new history entry.
  const choose = (next: string) => {
    setShown({ address: tab, tab: next });
    void navigate({
      to: '/tenants/$tenantId',
      params: { tenantId },
      search: next === 'overview' ? {} : { tab: next },
      replace: true,
      resetScroll: false,
    });
  };

  return (
    <div className={cn('flex min-w-0 flex-col gap-4', TOUCH, PHONE_LINKS)}>
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="link" className="px-0 max-md:min-h-11">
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
      {tenant.isError ? (
        <p role="alert" data-slot="tenant-refresh-failed" className="m-0 text-sm text-destructive">
          {t('pageParts.refreshFailed')}
        </p>
      ) : null}
      <Tabs value={open} onValueChange={choose}>
        {/* The tabs do not fit a phone in one line: they wrap, each high enough to touch (`TOUCH`). */}
        <TabsList className="max-w-full flex-wrap justify-start group-data-[orientation=horizontal]/tabs:h-auto">
          {allowed.map((key) => (
            <TabsTrigger key={key} value={key} ref={key === 'members' ? membersTab : undefined}>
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
            onMembers={() => choose('members')}
          />
        </TabsContent>
        <TabsContent value="plan">
          <PlanTab tenantId={data.id} canWrite={permissions.includes('plans.write')} />
        </TabsContent>
        <TabsContent value="billing">
          <BillingTab tenantId={data.id} canWrite={permissions.includes('billing.override')} />
        </TabsContent>
        <TabsContent value="audit">
          <InWorkspace what="audit" onMembers={() => choose('members')} />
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
