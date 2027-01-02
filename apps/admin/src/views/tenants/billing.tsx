// The billing tab of a customer: the state of the payment or the trial, the policy that applies, the
// dates and the last change with who made it and why. Seen with `tenants.read`; changes need
// `billing.override` and a reason: the rules in the drawer of `stage-form.tsx`, a trial without a
// card in the dialog of `extend-trial.tsx`. Without the permission the drawer shows the rules, with
// every field disabled.
import type { Overrides } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button, cn } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { errorCode, staffUsersQuery, tenantQuery } from '../../api';
import { policiesQuery } from '../../routes/billing-policies/queries';
import { TOUCH, useMay } from '../page-parts';
import { BillingFacts, canExtendTrial, isCardTrial, useMoment } from './billing-facts';
import { ExtendTrial } from './extend-trial';
import { overridesQuery } from './overrides-query';
import { PriceSection } from './price';
import { StageForm } from './stage-form';

export function BillingTab({ tenantId, canWrite }: { tenantId: string; canWrite: boolean }) {
  const { t } = useTranslation('admin');
  const overrides = useQuery(overridesQuery(tenantId));
  const box = useRef<HTMLDivElement>(null);
  const code = overrides.isError ? errorCode(overrides.error) : undefined;
  const retry = (
    <Button
      type="button"
      variant="outline"
      onClick={() => {
        // The button goes away while the page asks again; the focus stays at its place.
        box.current?.focus();
        void overrides.refetch();
      }}
    >
      {t('pageParts.retry')}
    </Button>
  );
  return (
    <div ref={box} tabIndex={-1} className={cn('flex min-w-0 flex-col gap-4 outline-none', TOUCH)}>
      {code === 'FORBIDDEN' ? (
        // Also when there is old data: whoever may no longer read it does not see it.
        <p role="alert" data-slot="billing-refused" className="m-0 text-sm text-destructive">
          {t('pageParts.notAllowed')}
        </p>
      ) : overrides.data && code !== 'NOT_FOUND' ? (
        // A customer that is gone takes the old data away; any other failed read keeps it.
        <>
          {overrides.isError ? (
            <div data-slot="refresh-failed" className="flex flex-wrap items-center gap-3">
              <p role="alert" className="m-0 text-sm text-destructive">
                {t('billingTab.failed')}
              </p>
              <p className="m-0 text-sm">{t('pageParts.refreshFailed')}</p>
              {retry}
            </div>
          ) : null}
          <BillingView key={tenantId} data={overrides.data} canWrite={canWrite} />
        </>
      ) : overrides.isError ? (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="m-0 text-sm text-destructive">
            {t('billingTab.failed')}
          </p>
          {retry}
        </div>
      ) : (
        <span role="status" className="text-sm text-muted-foreground">
          {t('common:loading')}
        </span>
      )}
    </div>
  );
}

/** A drawer or dialog stays drawn after it closed, so the focus goes back; `id` makes it anew. */
type Opened = { id: number; open: boolean; data: Overrides };

function BillingView({ data, canWrite }: { data: Overrides; canWrite: boolean }) {
  const { t } = useTranslation('admin');
  const when = useMoment();
  const tenantId = data.tenantId;
  const billing = data.billing;
  const policies = useQuery(policiesQuery());
  const tenant = useQuery(tenantQuery(tenantId));
  const manages = useMay('staff.manage');
  const by = billing.override?.by ?? null;
  const staff = useQuery({ ...staffUsersQuery(), enabled: manages && by !== null });
  const [form, setForm] = useState<Opened | null>(null);
  const [trial, setTrial] = useState<Opened | null>(null);
  const [said, setSaid] = useState('');

  const name = tenant.data?.name ?? t('billingTab.thisCustomer');
  const policyName =
    policies.data?.policies.find((p) => p.key === billing.effectivePolicy)?.name ??
    billing.effectivePolicy;
  const who =
    (manages ? staff.data?.users.find((u) => u.staffId === by)?.name : undefined) ??
    t('billingTab.staffMember');

  const openAnew = (set: typeof setForm) => {
    setSaid('');
    set((last) => ({ id: (last?.id ?? 0) + 1, open: true, data }));
  };
  const close = (set: typeof setForm) => set((last) => (last ? { ...last, open: false } : last));
  const done = (set: typeof setForm) => {
    close(set);
    setSaid(t('billingTab.saved'));
  };

  return (
    <div className="flex min-w-0 flex-col gap-5" data-slot="billing-tab">
      {canWrite ? null : (
        <p data-slot="billing-read-only" className="m-0 text-sm text-muted-foreground">
          {t('billingTab.readOnly')}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={() => openAnew(setForm)}>
          {t(canWrite ? 'billingTab.change' : 'billingTab.view')}
        </Button>
        {canWrite && canExtendTrial(billing) ? (
          <Button type="button" variant="outline" onClick={() => openAnew(setTrial)}>
            {t('billingTab.extendTrial')}
          </Button>
        ) : null}
        {/* Beside the buttons, so the answer stays in sight of what was clicked. */}
        <p role="status" aria-live="polite" data-slot="billing-said" className="m-0 text-sm">
          {said}
        </p>
      </div>
      {isCardTrial(billing) ? (
        <p className="m-0 text-sm" data-slot="billing-card-charge">
          {billing.subscription
            ? t(
                billing.subscription.closing
                  ? 'billingTab.cardClosing'
                  : 'billingTab.cardNotCharged',
                {
                  date: when(billing.subscription.at),
                },
              )
            : t('billingTab.cardCharged', { date: when(billing.trialEndsAt) })}
        </p>
      ) : null}
      <BillingFacts billing={billing} policyName={policyName} who={who} />
      <p className="m-0 text-sm text-muted-foreground">{t('billingTab.delay')}</p>
      <PriceSection
        tenantId={tenantId}
        name={name}
        users={tenant.data?.members?.length}
        closed={billing.billingState === 'closed'}
        setToEnd={!!billing.subscription && !billing.subscription.ended}
        canWrite={canWrite}
      />
      {form ? (
        <StageForm
          key={form.id}
          open={form.open}
          tenantId={tenantId}
          data={form.data}
          name={name}
          canWrite={canWrite}
          onClose={() => close(setForm)}
          onSaved={() => done(setForm)}
        />
      ) : null}
      {trial?.data.billing.trialEndsAt ? (
        <ExtendTrial
          key={trial.id}
          open={trial.open}
          tenantId={tenantId}
          trialEndsAt={trial.data.billing.trialEndsAt}
          name={name}
          onClose={() => close(setTrial)}
          onSaved={() => done(setTrial)}
        />
      ) : null}
    </div>
  );
}
