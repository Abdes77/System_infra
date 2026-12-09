// The billing tab of a tenant: the state of its payments, the lock date and the days left (both
// computed on the admin server by `overrides.get`), and the grace period. "Extend" moves the lock
// date by a number of days (a negative number shortens it) by setting `graceUntil`; "grace days"
// sets the length of the period itself. Changes need `billing.override`.
import { useTranslation } from '@erp/i18n';
import { Button, Input, Label } from '@erp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { api } from '../../api';
import { overridesQuery } from './overrides-query';

const DAY_MS = 24 * 60 * 60 * 1000;

function Fact({
  label,
  slot,
  children,
}: {
  label: string;
  slot: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd data-slot={slot}>{children}</dd>
    </div>
  );
}

export function BillingTab({ tenantId, canWrite }: { tenantId: string; canWrite: boolean }) {
  const { t, i18n } = useTranslation('admin');
  const queryClient = useQueryClient();
  const overrides = useQuery(overridesQuery(tenantId));
  const [extendBy, setExtendBy] = useState('7');
  const [graceDays, setGraceDays] = useState<string | null>(null);
  const [shutDays, setShutDays] = useState<string | null>(null);
  const [shutUntil, setShutUntil] = useState('');
  const [failed, setFailed] = useState(false);

  const setGrace = useMutation({
    mutationFn: (v: {
      graceDays?: number;
      graceUntil?: string | null;
      shutDays?: number;
      shutUntil?: string | null;
    }) => api.overrides.setGrace({ tenantId, ...v }),
    onSuccess: async () => {
      setFailed(false);
      setGraceDays(null);
      setShutDays(null);
      setShutUntil('');
      await queryClient.invalidateQueries({ queryKey: ['tenants'] });
    },
    onError: () => setFailed(true),
  });

  const data = overrides.data;
  if (overrides.isError) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {t('billingTab.failed')}
      </p>
    );
  }
  if (!data) return null;
  const b = data.billing;
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(i18n.language) : '–');

  function extend(event: FormEvent) {
    event.preventDefault();
    const days = Number(extendBy);
    if (!b.lockAt || extendBy.trim() === '' || !Number.isInteger(days)) return;
    setGrace.mutate({
      graceUntil: new Date(new Date(b.lockAt).getTime() + days * DAY_MS).toISOString(),
    });
  }
  function saveDays(event: FormEvent) {
    event.preventDefault();
    const days = Number(graceDays ?? b.graceDays);
    if (!Number.isInteger(days) || days < 0) return;
    setGrace.mutate({ graceDays: days });
  }

  function saveShutDays(event: FormEvent) {
    event.preventDefault();
    const days = Number(shutDays ?? b.shutDays);
    if (!Number.isInteger(days) || days < 0) return;
    setGrace.mutate({ shutDays: days });
  }
  function saveShutUntil(event: FormEvent) {
    event.preventDefault();
    const at = new Date(shutUntil);
    if (shutUntil === '' || Number.isNaN(at.getTime())) return;
    setGrace.mutate({ shutUntil: at.toISOString() });
  }

  return (
    <div className="flex flex-col gap-6" data-slot="billing-tab">
      <dl className="grid gap-4 sm:grid-cols-2">
        <Fact label={t('billingTab.state')} slot="billing-state">
          {t(`billingTab.states.${b.state}`)}
        </Fact>
        <Fact label={t('billingTab.pastDueSince')} slot="billing-past-due">
          {when(b.pastDueSince)}
        </Fact>
        <Fact label={t('billingTab.stage')} slot="billing-stage">
          {t(`billingTab.stages.${b.stage}`)}
        </Fact>
        <Fact label={t('billingTab.restrictedAt')} slot="billing-restricted-at">
          {when(b.restrictedAt)}
        </Fact>
        <Fact label={t('billingTab.shutAt')} slot="billing-shut-at">
          {when(b.shutAt)}
        </Fact>
        <Fact label={t('billingTab.shutDays')} slot="billing-shut-days">
          {b.shutDays}
        </Fact>
        <Fact label={t('billingTab.shutUntil')} slot="billing-shut-until">
          {when(b.shutUntil)}
        </Fact>
        <Fact label={t('billingTab.lockAt')} slot="billing-lock-at">
          {when(b.lockAt)}
        </Fact>
        <Fact label={t('billingTab.daysLeft')} slot="billing-days-left">
          {b.daysLeft ?? '–'}
        </Fact>
        <Fact label={t('billingTab.graceDays')} slot="billing-grace-days">
          {b.graceDays}
        </Fact>
        <Fact label={t('billingTab.graceUntil')} slot="billing-grace-until">
          {when(b.graceUntil)}
        </Fact>
      </dl>
      {canWrite ? (
        <div className="flex flex-col gap-6">
          <form className="flex flex-wrap items-end gap-3" onSubmit={extend}>
            <div className="flex flex-col gap-2">
              <Label htmlFor="extend-days">{t('billingTab.extendBy')}</Label>
              <Input
                id="extend-days"
                type="number"
                value={extendBy}
                disabled={!b.lockAt}
                onChange={(e) => setExtendBy(e.target.value)}
              />
            </div>
            <Button type="submit" variant="outline" disabled={setGrace.isPending || !b.lockAt}>
              {t('billingTab.extend')}
            </Button>
            {b.graceUntil ? (
              <Button
                type="button"
                variant="ghost"
                disabled={setGrace.isPending}
                onClick={() => setGrace.mutate({ graceUntil: null })}
              >
                {t('billingTab.clearUntil')}
              </Button>
            ) : null}
          </form>
          {!b.lockAt ? (
            <p className="m-0 text-sm text-muted-foreground">{t('billingTab.nothingOverdue')}</p>
          ) : null}
          <form className="flex flex-wrap items-end gap-3" onSubmit={saveDays}>
            <div className="flex flex-col gap-2">
              <Label htmlFor="grace-days">{t('billingTab.graceDaysInput')}</Label>
              <Input
                id="grace-days"
                type="number"
                min={0}
                value={graceDays ?? String(b.graceDays)}
                onChange={(e) => setGraceDays(e.target.value)}
              />
            </div>
            <Button type="submit" variant="outline" disabled={setGrace.isPending}>
              {t('billingTab.saveDays')}
            </Button>
          </form>
          <form className="flex flex-wrap items-end gap-3" onSubmit={saveShutDays}>
            <div className="flex flex-col gap-2">
              <Label htmlFor="shut-days">{t('billingTab.shutDaysInput')}</Label>
              <Input
                id="shut-days"
                type="number"
                min={0}
                value={shutDays ?? String(b.shutDays)}
                onChange={(e) => setShutDays(e.target.value)}
              />
            </div>
            <Button type="submit" variant="outline" disabled={setGrace.isPending}>
              {t('billingTab.saveShutDays')}
            </Button>
          </form>
          <form className="flex flex-wrap items-end gap-3" onSubmit={saveShutUntil}>
            <div className="flex flex-col gap-2">
              <Label htmlFor="shut-until">{t('billingTab.shutUntilInput')}</Label>
              <Input
                id="shut-until"
                type="datetime-local"
                value={shutUntil}
                onChange={(e) => setShutUntil(e.target.value)}
              />
            </div>
            <Button type="submit" variant="outline" disabled={setGrace.isPending}>
              {t('billingTab.saveShutUntil')}
            </Button>
            {b.shutUntil ? (
              <Button
                type="button"
                variant="ghost"
                disabled={setGrace.isPending}
                onClick={() => setGrace.mutate({ shutUntil: null })}
              >
                {t('billingTab.clearShutUntil')}
              </Button>
            ) : null}
          </form>
        </div>
      ) : null}
      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          {t('billingTab.failed')}
        </p>
      ) : null}
      <p className="m-0 text-sm text-muted-foreground">{t('billingTab.delay')}</p>
    </div>
  );
}
