// The health tab of a customer (QU19.2): the queries and the address. `health-view.tsx` draws what
// it is handed. It asks only when the tab is open, and for the failed jobs only with `jobs.read`.
import type { TenantDetail } from '@erp/api-contract-admin';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import { api } from '../../../api';
import { useMay } from '../../page-parts';
import { billingRule } from '../billing-alert';
import { validateTenantSearch } from '../tenant-tabs';
import { HealthView } from './health-view';

/** As many open alerts as one read of the tab gives; those about payments are shown. */
const ALERTS_READ = 100;

/** As many open failed jobs as the tab shows; the others are on `/operations`. */
const FAILURES_SHOWN = 5;

export default function HealthTab({
  tenantId,
  tenant,
}: {
  tenantId: string;
  tenant: TenantDetail;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  // The router hands on what the route's `validateSearch` dropped, so it is dropped here once more.
  const days = validateTenantSearch(useSearch({ strict: false })).days ?? 30;
  const mayJobs = useMay('jobs.read');

  const health = useQuery({
    queryKey: ['fleet', 'health', tenantId, days],
    queryFn: () => api.fleet.health({ tenantId, days }),
    // While the other period loads, the one before stays drawn, so the focus stays on its button.
    placeholderData: (before, query) => (query?.queryKey[2] === tenantId ? before : undefined),
  });
  const failures = useQuery({
    queryKey: ['jobs', 'failures', tenantId],
    queryFn: () => api.jobs.failures({ tenantId, state: 'open', limit: FAILURES_SHOWN }),
    enabled: mayJobs,
  });

  // The key of the alerts page, so that an alert acknowledged or closed there is read again here.
  const alerts = useQuery({
    queryKey: ['alerts', 'tenant', tenantId],
    queryFn: () => api.alerts.list({ tenantId, state: 'open', limit: ALERTS_READ }),
    select: (page) => page.items.filter((alert) => billingRule(alert) !== null),
  });

  return (
    <div data-care-page="care-page:health">
      <HealthView
        days={days}
        onDays={(next) =>
          void navigate({
            to: '/tenants/$tenantId',
            params: { tenantId },
            search: { tab: 'health', days: next },
            replace: true,
            resetScroll: false,
          })
        }
        closed={tenant.status === 'closed'}
        health={health}
        changing={health.isPlaceholderData}
        payments={alerts}
        alertHref={(id) => `/alerts?id=${encodeURIComponent(id)}`}
        failures={mayJobs ? failures : null}
        operationsHref={mayJobs ? '/operations' : null}
        onNavigate={(href) => router.history.push(href)}
      />
    </div>
  );
}
