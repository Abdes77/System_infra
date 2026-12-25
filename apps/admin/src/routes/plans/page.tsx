// `/plans` and `/plans/$planKey`: the plans as data (owner, 19 December 2026). The list shows every
// plan; a plan's page shows every feature of the platform with a switch that gives it to the plan
// or takes it away (`plans.setFeature`), so the workspaces on the plan, new ones included, get the
// module. Reads need `tenants.read`; a switch needs `plans.write`. The staff feature `admin.core`
// is never shown, and `staff` is given by an override only (the server refuses it on a plan).
import { FEATURES } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import {
  Badge,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { api, errorCode, meQuery } from '../../api';
import { sameSession } from '../../staff-session';
import { planQuery, plansListQuery, storePlan } from './queries';

/** Features a plan can never hold: the staff API, and the owner's entitlement (override only). */
const NOT_FOR_PLANS = new Set(['admin.core', 'staff']);
/** The features a plan's page lists, in the order of `FEATURES`. */
export const PLAN_FEATURES = FEATURES.filter((f) => !NOT_FOR_PLANS.has(f.key));

export function PlansPage() {
  const { t } = useTranslation('admin');
  const plans = useQuery(plansListQuery());
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-bold">{t('plansPage.title')}</h1>
        <p className="m-0 text-sm text-muted-foreground">{t('plansPage.intro')}</p>
      </div>
      {plans.isError ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('plansPage.failed')}
        </p>
      ) : (
        <Table data-slot="plans">
          <TableHeader>
            <TableRow>
              <TableHead>{t('plansPage.name')}</TableHead>
              <TableHead>{t('plansPage.key')}</TableHead>
              <TableHead>{t('plansPage.status')}</TableHead>
              <TableHead className="text-end">{t('plansPage.features')}</TableHead>
              <TableHead className="text-end">{t('plansPage.tenants')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(plans.data?.plans ?? []).map((plan) => (
              <TableRow key={plan.key} data-plan={plan.key}>
                <TableCell>
                  <Link
                    to="/plans/$planKey"
                    params={{ planKey: plan.key }}
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    {plan.name || plan.key}
                  </Link>
                </TableCell>
                <TableCell className="text-muted-foreground">{plan.key}</TableCell>
                <TableCell>
                  <Badge variant={plan.status === 'active' ? 'secondary' : 'outline'}>
                    {t(`plansPage.statusValue.${plan.status}`)}
                  </Badge>
                </TableCell>
                <TableCell className="text-end">{plan.features.length}</TableCell>
                <TableCell className="text-end">{plan.tenantCount}</TableCell>
              </TableRow>
            ))}
            {plans.isPending ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground">
                  <span role="status">{t('common:loading')}</span>
                </TableCell>
              </TableRow>
            ) : null}
            {plans.data && plans.data.plans.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground">
                  {t('plansPage.empty')}
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

export function PlanPage({ planKey }: { planKey: string }) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const me = useQuery(meQuery());
  const plan = useQuery(planQuery(planKey));
  const [failed, setFailed] = useState(false);
  const canWrite = me.data?.permissions.includes('plans.write') ?? false;
  const setFeature = useMutation({
    mutationFn: (v: { feature: string; on: boolean }) =>
      api.plans.setFeature({ key: planKey, ...v }),
    onMutate: sameSession,
    onSuccess: (answer, _change, isMine) => {
      setFailed(false);
      if (isMine()) storePlan(queryClient, answer);
    },
    onError: () => setFailed(true),
  });

  if (plan.isError) {
    return (
      <p role="alert" className="m-0 text-sm text-destructive">
        {errorCode(plan.error) === 'NOT_FOUND' ? t('plansPage.notFound') : t('plansPage.failed')}
      </p>
    );
  }
  if (!plan.data) return <span role="status">{t('common:loading')}</span>;
  const held = new Set(plan.data.features);
  const pending = setFeature.isPending ? setFeature.variables?.feature : undefined;

  return (
    <div className="flex flex-col gap-6" data-slot="plan-page" data-plan={plan.data.key}>
      <div className="flex flex-col gap-1">
        <Link to="/plans" className="text-sm text-muted-foreground hover:text-foreground">
          {t('plansPage.back')}
        </Link>
        <h1 className="m-0 text-2xl font-bold">{plan.data.name || plan.data.key}</h1>
        <p className="m-0 text-sm text-muted-foreground">
          {t('plansPage.planIntro', { count: plan.data.tenantCount })}
        </p>
      </div>
      {failed ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('plansPage.saveFailed')}
        </p>
      ) : null}
      {canWrite ? null : (
        <p id="plan-read-only" className="m-0 text-sm text-muted-foreground">
          {t('plansPage.readOnly')}
        </p>
      )}
      <Table data-slot="plan-features">
        <TableHeader>
          <TableRow>
            <TableHead>{t('plansPage.feature')}</TableHead>
            <TableHead className="w-24 text-end">{t('plansPage.onPlan')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {PLAN_FEATURES.map((f) => {
            const on = held.has(f.key);
            const id = `feature-${f.key}`;
            return (
              <TableRow key={f.key} data-feature={f.key} data-on={on}>
                <TableCell className="whitespace-normal">
                  <label htmlFor={id} className="font-medium">
                    {f.key}
                  </label>
                  <span id={`${id}-help`} className="block text-sm text-muted-foreground">
                    {f.description}
                  </span>
                </TableCell>
                <TableCell className="text-end">
                  <Switch
                    id={id}
                    checked={on}
                    // Without `plans.write` the switch is off limits; while a save runs it stays
                    // enabled (a disabled control loses the keyboard focus) and a click is ignored.
                    disabled={!canWrite}
                    aria-disabled={pending !== undefined || undefined}
                    aria-busy={pending === f.key}
                    aria-describedby={canWrite ? `${id}-help` : `${id}-help plan-read-only`}
                    onCheckedChange={(next) => {
                      if (pending === undefined) setFeature.mutate({ feature: f.key, on: next });
                    }}
                  />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
