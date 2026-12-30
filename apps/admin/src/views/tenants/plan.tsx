// The plan tab of a tenant: its plan, each feature with where it comes from (the plan, an override
// on, an override off) and the limits. Changes need `plans.write`; every change is one call of
// `overrides.*` and reaches the client server within its 30 s cache time.
import type { Overrides } from '@erp/api-contract-admin';
import {
  CHECKLIST_TEMPLATES_LIMIT,
  CONFIG_LIMIT_KEYS,
  DEFAULT_CONFIG_LIMITS,
  isLimitValue,
} from '@erp/config';
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { api, errorCode, plansQuery } from '../../api';
import { overridesQuery } from './overrides-query';

type Feature = Overrides['features'][number];
type Limit = Overrides['limits'][number];

/**
 * The limits with a default of their own: the fair-use limits of the configuration
 * (configuration.md §6.7) and the number of checklist templates.
 */
const DEFAULTS: Record<string, number> = {
  ...Object.fromEntries(
    (Object.keys(CONFIG_LIMIT_KEYS) as (keyof typeof CONFIG_LIMIT_KEYS)[]).map((member) => [
      CONFIG_LIMIT_KEYS[member],
      DEFAULT_CONFIG_LIMITS[member],
    ]),
  ),
  [CHECKLIST_TEMPLATES_LIMIT.key]: CHECKLIST_TEMPLATES_LIMIT.default,
};

/** The limits the answer lists and, always, those of `DEFAULTS` at their default. */
function withDefaults(limits: readonly Limit[]): Limit[] {
  const known = new Set(limits.map((l) => l.key));
  const added: Limit[] = Object.entries(DEFAULTS)
    .filter(([key]) => !known.has(key))
    .map(([key, value]) => ({ key, plan: null, override: null, effective: value }));
  const shown = limits.map((l) => {
    const fallback = DEFAULTS[l.key];
    const set = l.override ?? l.plan;
    // A limit with a default that does not count is as good as unset (`limitOr`).
    return fallback !== undefined && !isLimitValue(set) ? { ...l, effective: fallback } : l;
  });
  return [...shown, ...added].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

export function PlanTab({ tenantId, canWrite }: { tenantId: string; canWrite: boolean }) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const overrides = useQuery(overridesQuery(tenantId));
  const plans = useQuery(plansQuery());
  const [chosen, setChosen] = useState<string | null>(null);
  const [limitKey, setLimitKey] = useState('');
  const [limitValue, setLimitValue] = useState('');
  const [failed, setFailed] = useState(false);

  const done = async () => {
    setFailed(false);
    await queryClient.invalidateQueries({ queryKey: ['tenants'] });
  };
  const options = { onSuccess: done, onError: () => setFailed(true) };
  const setPlan = useMutation({
    mutationFn: (planKey: string) => api.overrides.setPlan({ tenantId, planKey }),
    ...options,
  });
  const setFeature = useMutation({
    mutationFn: (v: { key: string; enabled: boolean | null }) =>
      api.overrides.setFeature({ tenantId, ...v }),
    ...options,
  });
  const setLimit = useMutation({
    mutationFn: (v: { key: string; value: number | null }) =>
      api.overrides.setLimit({ tenantId, ...v }),
    ...options,
  });

  const data = overrides.data;
  if (overrides.isError) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {errorCode(overrides.error) === 'NOT_FOUND' ? t('tenant.notFound') : t('planTab.failed')}
      </p>
    );
  }
  if (!data) return null;
  const planKey = chosen ?? data.planKey;
  const busy = setPlan.isPending || setFeature.isPending || setLimit.isPending;

  function addLimit(event: FormEvent) {
    event.preventDefault();
    const value = Number(limitValue);
    if (limitKey.trim() === '' || limitValue.trim() === '' || !Number.isInteger(value)) return;
    setLimit.mutate({ key: limitKey.trim(), value });
    setLimitKey('');
    setLimitValue('');
  }

  const sourceLabel = (f: Feature) => t(`planTab.source.${f.source}`);
  return (
    <div className="flex flex-col gap-8" data-slot="plan-tab">
      <section className="flex flex-col gap-3">
        <h2 className="m-0 text-lg font-semibold">{t('planTab.plan')}</h2>
        <p className="m-0" data-slot="plan-current">
          {t('planTab.current', { plan: data.planName || data.planKey })}
        </p>
        {canWrite ? (
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="plan-select">{t('planTab.change')}</Label>
              <select
                id="plan-select"
                className="h-9 rounded-md border bg-transparent px-3 text-sm"
                value={planKey}
                onChange={(e) => setChosen(e.target.value)}
              >
                {plans.data?.plans.map((plan) => (
                  <option key={plan.key} value={plan.key}>
                    {plan.name || plan.key}
                  </option>
                ))}
              </select>
            </div>
            <Button
              variant="outline"
              disabled={busy || planKey === data.planKey}
              onClick={() => setPlan.mutate(planKey)}
            >
              {t('planTab.save')}
            </Button>
          </div>
        ) : null}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="m-0 text-lg font-semibold">{t('planTab.features')}</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('planTab.feature')}</TableHead>
              <TableHead>{t('planTab.state')}</TableHead>
              <TableHead>{t('planTab.sourceHead')}</TableHead>
              {canWrite ? <TableHead /> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.features.map((f) => (
              <TableRow key={f.key} data-feature={f.key} data-source={f.source}>
                <TableCell>
                  <span className="font-medium">{f.key}</span>
                  {f.description ? (
                    <span className="block text-sm text-muted-foreground">{f.description}</span>
                  ) : null}
                </TableCell>
                <TableCell data-slot="feature-state">
                  {f.enabled ? t('planTab.on') : t('planTab.off')}
                </TableCell>
                <TableCell data-slot="feature-source">{sourceLabel(f)}</TableCell>
                {canWrite ? (
                  <TableCell>
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy || f.override === true}
                        onClick={() => setFeature.mutate({ key: f.key, enabled: true })}
                      >
                        {t('planTab.forceOn')}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy || f.override === false}
                        onClick={() => setFeature.mutate({ key: f.key, enabled: false })}
                      >
                        {t('planTab.forceOff')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy || f.override === null}
                        onClick={() => setFeature.mutate({ key: f.key, enabled: null })}
                      >
                        {t('planTab.usePlan')}
                      </Button>
                    </div>
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="m-0 text-lg font-semibold">{t('planTab.limits')}</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('planTab.limit')}</TableHead>
              <TableHead>{t('planTab.defaultValue')}</TableHead>
              <TableHead>{t('planTab.planValue')}</TableHead>
              <TableHead>{t('planTab.overrideValue')}</TableHead>
              <TableHead>{t('planTab.effective')}</TableHead>
              {canWrite ? <TableHead /> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {withDefaults(data.limits).map((l) => (
              <TableRow key={l.key} data-limit={l.key}>
                <TableCell>{l.key}</TableCell>
                <TableCell data-slot="limit-default">{DEFAULTS[l.key] ?? '–'}</TableCell>
                <TableCell>{l.plan ?? '–'}</TableCell>
                <TableCell>{l.override ?? '–'}</TableCell>
                <TableCell>{l.effective}</TableCell>
                {canWrite ? (
                  <TableCell className="text-end">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy || l.override === null}
                      onClick={() => setLimit.mutate({ key: l.key, value: null })}
                    >
                      {t('planTab.removeLimit')}
                    </Button>
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {canWrite ? (
          <form className="flex flex-wrap items-end gap-3" onSubmit={addLimit}>
            <div className="flex flex-col gap-2">
              <Label htmlFor="limit-key">{t('planTab.limitKey')}</Label>
              <Input
                id="limit-key"
                autoCapitalize="none"
                value={limitKey}
                onChange={(e) => setLimitKey(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="limit-value">{t('planTab.limitValue')}</Label>
              <Input
                id="limit-value"
                type="number"
                min={0}
                value={limitValue}
                onChange={(e) => setLimitValue(e.target.value)}
              />
            </div>
            <Button type="submit" variant="outline" disabled={busy}>
              {t('planTab.setLimit')}
            </Button>
          </form>
        ) : null}
      </section>
      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          {t('planTab.failed')}
        </p>
      ) : null}
      <p className="m-0 text-sm text-muted-foreground">{t('planTab.delay')}</p>
    </div>
  );
}
