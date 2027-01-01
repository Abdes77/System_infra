// The plan tab of a tenant: its plan, each feature with where it comes from (the plan, an override
// on, an override off) and the limits, by their names. Seen with `tenants.read`; changes need
// `plans.write`; every change is one call of `overrides.*` and reaches the client server within its
// 30 s cache time. A change of the plan asks first. Switching the restore of a workspace off while a
// restore of it runs asks too: its progress, cancel and undo would answer `feature_off`.
import type { Overrides, Plan } from '@erp/api-contract-admin';
import {
  CONFIG_LIMIT_KEYS,
  DEFAULT_CONFIG_LIMITS,
  DEFAULT_WORKFLOW_LIMITS,
  isLimitValue,
  ROLES_PER_USER_DEFAULT,
  ROLES_PER_USER_KEY,
  SITE_LIMIT_DEFAULTS,
  WORKFLOW_LIMIT_KEYS,
} from '@erp/config';
import { useTranslation } from '@erp/i18n';
import {
  Button,
  cn,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useRef, useState } from 'react';
import { api, errorCode } from '../../api';
import { policiesQuery } from '../../routes/billing-policies/queries';
import { limitDefault, limitHelp, limitName, unsetValue } from '../../routes/plans/limit-names';
import { plansListQuery, wholeNumber } from '../../routes/plans/queries';
import {
  ConfirmDialog,
  Field,
  type IssueText,
  issueKeys,
  issueText,
  REFUSALS,
  TableBox,
  TOUCH,
} from '../page-parts';
import { useSameStaff } from '../same-staff';
import { overridesQuery } from './overrides-query';
import { PresetSection } from './preset';
import { useReadNow } from './stage-form';

type Feature = Overrides['features'][number];
type Limit = Overrides['limits'][number];
/** What is known about a restore of this workspace: one that has not ended, none, or no answer. */
type Runs = 'running' | 'none' | 'unknown';

const NS = 'planTab';
const RESTORE = 'tenant_restore';
/** The states of a restore run that is over. */
const ENDED = new Set(['done', 'failed', 'cancelled']);

/** The limits that are always listed, each with what holds where nothing sets it. */
const DEFAULTS: [string, number | null][] = [
  ...(Object.keys(CONFIG_LIMIT_KEYS) as (keyof typeof CONFIG_LIMIT_KEYS)[]).map(
    (member): [string, number] => [CONFIG_LIMIT_KEYS[member], DEFAULT_CONFIG_LIMITS[member]],
  ),
  ['datasources.calls_month', limitDefault('datasources.calls_month')],
  ['imports.schedules', limitDefault('imports.schedules')],
  [ROLES_PER_USER_KEY, ROLES_PER_USER_DEFAULT],
  ...(Object.keys(WORKFLOW_LIMIT_KEYS) as (keyof typeof WORKFLOW_LIMIT_KEYS)[]).map(
    (member): [string, number] => [WORKFLOW_LIMIT_KEYS[member], DEFAULT_WORKFLOW_LIMITS[member]],
  ),
  ...Object.entries(SITE_LIMIT_DEFAULTS),
];
const LISTED = new Map(DEFAULTS);

const defaultOf = (key: string): number | null => LISTED.get(key) ?? limitDefault(key);

/** The limits the answer lists and, always, those of `DEFAULTS`, sorted by key. */
function withDefaults(limits: readonly Limit[]): Limit[] {
  const known = new Set(limits.map((l) => l.key));
  const added: Limit[] = DEFAULTS.filter(([key]) => !known.has(key)).map(([key, value]) => ({
    key,
    plan: null,
    override: null,
    effective: value ?? 0,
  }));
  const shown = limits.map((l) => {
    const fallback = defaultOf(l.key);
    const set = l.override ?? l.plan;
    // A limit that does not count is as good as unset (`isLimitValue`); 0 counts.
    return fallback !== null && !isLimitValue(set) ? { ...l, effective: fallback } : l;
  });
  return [...shown, ...added].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** A limit in force without an override; `byDefault`: the plan sets none that counts. */
type InForce = { value: number | null; byDefault: boolean };

/** What another plan changes for the workspace; what an override sets stays as it is. */
type PlanChanges = {
  on: string[];
  off: string[];
  limits: { key: string; from: InForce; to: InForce }[];
  /** The billing policies, by key, where the customer follows another one with the plan. */
  policy: { from: string; to: string } | null;
};

function planChanges(data: Overrides, target: Plan): PlanChanges {
  const byPlan = data.features.filter((f) => f.override === null);
  const has = (key: string) => target.features.includes(key);
  const policy = { from: data.billing.effectivePolicy, to: target.billingPolicy ?? 'default' };
  const now = new Map(data.limits.map((l) => [l.key, l]));
  /** The value in force without an override; null: no limit, or no value that is known. */
  const inForce = (key: string, set: number | null): InForce => {
    const fallback = defaultOf(key);
    if (fallback !== null && !isLimitValue(set)) return { value: fallback, byDefault: true };
    return { value: set, byDefault: false };
  };
  return {
    on: byPlan.filter((f) => !f.inPlan && has(f.key)).map((f) => f.key),
    off: byPlan.filter((f) => f.inPlan && !has(f.key)).map((f) => f.key),
    limits: [...new Set([...now.keys(), ...Object.keys(target.limits)])]
      .filter((key) => (now.get(key)?.override ?? null) === null)
      .sort()
      .map((key) => ({
        key,
        from: inForce(key, now.get(key)?.plan ?? null),
        to: inForce(key, target.limits[key] ?? null),
      }))
      .filter((l) => l.from.value !== l.to.value),
    policy: data.billing.policy === null && policy.from !== policy.to ? policy : null,
  };
}

export function PlanTab({ tenantId, canWrite }: { tenantId: string; canWrite: boolean }) {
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
  // Also when there is old data: a refusal or a workspace that is gone takes it away.
  const gone = code === 'FORBIDDEN' || code === 'NOT_FOUND';
  return (
    <div ref={box} tabIndex={-1} className={cn('flex min-w-0 flex-col gap-4 outline-none', TOUCH)}>
      {gone ? (
        <p role="alert" data-slot="plan-refused" className="m-0 text-sm text-destructive">
          {code === 'FORBIDDEN' ? t('pageParts.notAllowed') : t('tenant.notFound')}
        </p>
      ) : overrides.data ? (
        <>
          {overrides.isError ? (
            <div data-slot="refresh-failed" className="flex flex-wrap items-center gap-3">
              <p role="alert" className="m-0 text-sm text-destructive">
                {t('pageParts.refreshFailed')}
              </p>
              {retry}
            </div>
          ) : null}
          <PlanView key={tenantId} tenantId={tenantId} data={overrides.data} canWrite={canWrite} />
        </>
      ) : overrides.isError ? (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="m-0 text-sm text-destructive">
            {t('planTab.failed')}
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

/** The question before the plan changes, with the plans as they were when it was asked. */
type PlanQuestion = {
  id: number;
  open: boolean;
  from: string;
  fromName: string;
  to: string;
  toName: string;
  changes: PlanChanges;
  restore: Runs | 'checking';
  problem?: string | undefined;
};
/** The question before the restore of this workspace is switched off. */
type RestoreQuestion = {
  open: boolean;
  enabled: boolean | null;
  runs: Exclude<Runs, 'none'>;
  problem?: string | undefined;
};

function PlanView({
  tenantId,
  data,
  canWrite,
}: {
  tenantId: string;
  data: Overrides;
  canWrite: boolean;
}) {
  const { t, i18n } = useTranslation('admin');
  const queryClient = useQueryClient();
  const number = new Intl.NumberFormat(i18n.language);
  const plans = useQuery(plansListQuery());
  const [chosen, setChosen] = useState<string | null>(null);
  const [limitKey, setLimitKey] = useState('');
  const [limitValue, setLimitValue] = useState('');
  const [said, setSaid] = useState('');
  const [failure, setFailure] = useState<IssueText | null>(null);
  const [question, setQuestion] = useState<PlanQuestion | null>(null);
  const [restoreQuestion, setRestoreQuestion] = useState<RestoreQuestion | null>(null);
  const [busy, setBusy] = useState(false);
  /** True from the click on: `busy` is drawn a turn later, after a second click. */
  const sending = useRef(false);
  const asked = useRef(0);

  /** A read that is under way may be older than the change: it is dropped and asked again. */
  const reread = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['tenants'] }),
      // A plan that was refused is retired or gone by now: it must not stay on offer.
      queryClient.invalidateQueries({ queryKey: plansListQuery().queryKey }),
    ]);

  const begin = () => {
    sending.current = true;
    setBusy(true);
    setSaid('');
    setFailure(null);
  };
  const end = () => {
    sending.current = false;
    setBusy(false);
  };
  const readNow = useReadNow(tenantId);
  /** Of a question that is open, or of a click that asks nothing. */
  const sameStaff = useSameStaff(question?.open === true || restoreQuestion?.open === true);
  /** Of the limit that is being typed. */
  const sameLimitStaff = useSameStaff(limitKey !== '' || limitValue !== '');
  /**
   * The problem after an answer that says nothing of the change, which may have arrived all the
   * same: the customer is read again; null when the change is there.
   */
  const unanswered = async (landed: (now: Overrides) => boolean): Promise<string[] | null> => {
    const now = await readNow();
    if (!now) return issueKeys(NS, 'unchecked');
    return landed(now) ? null : issueKeys(NS, 'unknown');
  };
  const isRefusal = (error: unknown) => REFUSALS.has(errorCode(error) ?? '');
  /** One change: said when it is saved, else the refusal, which is also answered. */
  const write = async (
    call: () => Promise<unknown>,
    landed: (now: Overrides) => boolean,
    drawn: readonly string[] = [],
    check = sameStaff,
  ): Promise<IssueText | null> => {
    begin();
    let refused: IssueText | null = null;
    try {
      await check();
      await call();
    } catch (error) {
      if (isRefusal(error)) refused = issueText(NS, error, drawn);
      else {
        const problem = await unanswered(landed);
        if (problem) refused = { fields: {}, problem };
      }
    }
    await reread();
    if (refused) setFailure(refused);
    else setSaid(t('planTab.saved'));
    end();
    return refused;
  };

  const restoreRuns = async (): Promise<Runs> => {
    try {
      const { rows } = await api.tenantRestore.list({ tenantId });
      return rows.some((run) => !ENDED.has(run.state)) ? 'running' : 'none';
    } catch (error) {
      // Already off for this workspace: a switch ends nothing.
      const reason = (error as { data?: { reason?: unknown } } | null)?.data?.reason;
      return errorCode(error) === 'FORBIDDEN' && reason === 'feature_off' ? 'none' : 'unknown';
    }
  };

  const sendFeature = (key: string, enabled: boolean | null) =>
    write(
      () => api.overrides.setFeature({ tenantId, key, enabled }),
      (now) => now.features.find((f) => f.key === key)?.override === enabled,
    );
  /** Whether the override of a limit is `value`; null: there is none. */
  const hasLimit = (key: string, value: number | null) => (now: Overrides) =>
    (now.limits.find((l) => l.key === key)?.override ?? null) === value;

  const switchFeature = async (f: Feature, enabled: boolean | null) => {
    if (sending.current || f.override === enabled) return;
    // Also where the page shows it off: somebody else may have switched it on since.
    const endsRestore = f.key === RESTORE && (enabled === false || (enabled === null && !f.inPlan));
    if (endsRestore) {
      begin();
      const runs = await restoreRuns();
      end();
      if (runs !== 'none') {
        setRestoreQuestion({ open: true, enabled, runs });
        return;
      }
    }
    await sendFeature(f.key, enabled);
  };

  const confirmRestore = async () => {
    const q = restoreQuestion;
    if (!q || sending.current) return;
    setRestoreQuestion({ ...q, problem: undefined });
    const refused = await sendFeature(RESTORE, q.enabled);
    setRestoreQuestion({
      ...q,
      open: refused !== null,
      problem: refused?.problem ? t(refused.problem) : undefined,
    });
    // A refusal is said in the question; not a second time behind it.
    if (refused) setFailure(null);
  };

  const all = plans.data?.plans ?? [];
  // A retired plan is offered only where it is the present one.
  const options = all
    .filter((p) => p.status === 'active' && p.key !== data.planKey)
    .map((p) => ({ key: p.key, name: p.name || p.key }));
  const present = { key: data.planKey, name: data.planName || data.planKey };
  const offered = [present, ...options].sort((a, b) => (a.key < b.key ? -1 : 1));
  const planKey = offered.some((p) => p.key === chosen) ? (chosen as string) : data.planKey;

  const askPlan = () => {
    const target = all.find((p) => p.key === planKey);
    if (sending.current || !target || planKey === data.planKey) return;
    setSaid('');
    setFailure(null);
    const restore = data.features.find((f) => f.key === RESTORE);
    // Only a restore that the present plan gives (no override) can end with the plan.
    const endsRestore =
      restore?.enabled === true && restore.override === null && !target.features.includes(RESTORE);
    asked.current += 1;
    const id = asked.current;
    setQuestion({
      id,
      open: true,
      from: data.planKey,
      fromName: present.name,
      to: target.key,
      toName: target.name || target.key,
      changes: planChanges(data, target),
      restore: endsRestore ? 'checking' : 'none',
    });
    if (endsRestore) {
      void restoreRuns().then((restore) =>
        setQuestion((q) => (q?.id === id ? { ...q, restore } : q)),
      );
    }
  };

  const confirmPlan = async () => {
    const q = question;
    if (!q || sending.current) return;
    setQuestion({ ...q, problem: undefined });
    begin();
    let sent = false;
    let problem: string[] | null = null;
    let stale = false;
    try {
      // The server keeps no version of this: the plan is read again, so that a change somebody
      // else made since the question was asked is not written over.
      const now = await api.overrides.get({ tenantId });
      // The chosen one in force already: an earlier try arrived without its answer, nothing to send.
      stale = now.planKey !== q.from && now.planKey !== q.to;
      if (now.planKey === q.from) {
        await sameStaff();
        sent = true;
        await api.overrides.setPlan({ tenantId, planKey: q.to });
      }
    } catch (error) {
      problem =
        sent && !isRefusal(error)
          ? await unanswered((now) => now.planKey === q.to)
          : issueText(NS, error, []).problem;
    }
    await reread();
    if (problem) setQuestion({ ...q, problem: t(problem) });
    else {
      setQuestion({ ...q, open: false });
      setChosen(null);
      if (stale) setFailure({ fields: {}, problem: issueKeys(NS, 'stale') });
      else setSaid(t('planTab.saved'));
    }
    end();
  };

  const addLimit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending.current) return;
    const key = limitKey.trim();
    const read = wholeNumber(limitValue.trim());
    const value = typeof read === 'number' && read < 0 ? 'out_of_range' : read;
    if (key === '' || typeof value !== 'number') {
      const fields: IssueText['fields'] = {};
      if (key === '') fields.key = issueKeys(NS, 'required', 'key');
      if (typeof value !== 'number') fields.value = issueKeys(NS, value, 'value');
      setSaid('');
      setFailure({ fields, problem: ['pageParts.issue.check'] });
      return;
    }
    const refused = await write(
      () => api.overrides.setLimit({ tenantId, key, value }),
      hasLimit(key, value),
      ['key', 'value'],
      sameLimitStaff,
    );
    if (refused) return;
    setLimitKey('');
    setLimitValue('');
  };

  const removeLimit = async (l: Limit) => {
    if (sending.current || l.override === null) return;
    await write(
      () => api.overrides.setLimit({ tenantId, key: l.key, value: null }),
      hasLimit(l.key, null),
    );
  };

  const fieldError = (name: string) => {
    const keys = failure?.fields[name];
    return keys ? t(keys) : undefined;
  };
  // Stays enabled: a disabled button would lose the focus. A click on it does nothing.
  const off = (no: boolean) => ({
    'aria-disabled': busy || no || undefined,
    className: busy || no ? 'opacity-50' : undefined,
  });
  const limits = withDefaults(data.limits);
  const cell = (value: number | null) =>
    value === null ? t('pageParts.none') : number.format(value);
  const list = (keys: string[]) => new Intl.ListFormat(i18n.language).format(keys);
  const defaultText = (value: number) => t('limitZero.default', { value: number.format(value) });
  /** A value of the question before a plan change. */
  const amount = (key: string, { value, byDefault }: InForce) => {
    if (value !== null) return byDefault ? defaultText(value) : number.format(value);
    // Without a value: what holds then, where that is known.
    return unsetValue(t, key, number) ?? t('planTab.ask.noValue');
  };
  /** What a row says is in force. */
  const effective = (l: Limit) => {
    const set = l.override ?? l.plan;
    const fallback = defaultOf(l.key);
    return fallback !== null && !isLimitValue(set) ? defaultText(fallback) : cell(l.effective);
  };
  const changes = question?.changes;
  const policies = useQuery({ ...policiesQuery(), enabled: Boolean(changes?.policy) });
  const policyName = (key: string) =>
    policies.data?.policies.find((p) => p.key === key)?.name || key;

  const answered = said !== '' || Boolean(failure?.problem);
  return (
    <div
      className={cn(
        'flex min-w-0 flex-col gap-8',
        // A control that gets the focus is scrolled to below the answer, never behind it.
        answered && '[&_:is(button,a,input,select)]:scroll-mt-32',
      )}
      data-slot="plan-tab"
    >
      {canWrite ? null : (
        <p data-slot="plan-read-only" className="m-0 text-sm text-muted-foreground">
          {t('planTab.readOnly')}
        </p>
      )}
      {/* The tables are long: the answer stays in sight of the row that was changed. */}
      <div
        className={
          !answered
            ? 'sr-only'
            : 'sticky top-2 z-10 rounded-md border bg-card px-4 py-3 text-sm shadow-sm'
        }
      >
        <p role="status" aria-live="polite" data-slot="plan-said" className="m-0">
          {said}
        </p>
        {failure?.problem ? (
          <div role="alert" data-slot="plan-problem" className="text-destructive">
            <p className="m-0">{t(failure.problem)}</p>
            {failure.more?.map((keys) => (
              <p key={keys.join()} className="m-0">
                {t(keys)}
              </p>
            ))}
          </div>
        ) : null}
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="m-0 text-lg font-semibold">{t('planTab.plan')}</h2>
        <p className="m-0" data-slot="plan-current">
          {t('planTab.current', { plan: present.name })}
        </p>
        {!canWrite ? null : plans.data ? (
          <div className="flex flex-wrap items-end gap-3">
            <Field id="plan-select" label={t('planTab.change')}>
              {(control) => (
                <select
                  {...control}
                  className="h-9 rounded-md border bg-transparent px-3 text-sm"
                  value={planKey}
                  onChange={(e) => setChosen(e.target.value)}
                >
                  {offered.map((plan) => (
                    <option key={plan.key} value={plan.key}>
                      {plan.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Button
              type="button"
              variant="outline"
              {...off(planKey === data.planKey)}
              onClick={askPlan}
            >
              {t('planTab.save')}
            </Button>
          </div>
        ) : plans.isError ? (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="m-0 text-sm text-destructive">
              {t('planTab.plansFailed')}
            </p>
            <Button type="button" variant="outline" onClick={() => void plans.refetch()}>
              {t('pageParts.retry')}
            </Button>
          </div>
        ) : (
          <span role="status" className="text-sm text-muted-foreground">
            {t('common:loading')}
          </span>
        )}
      </section>

      <PresetSection tenantId={tenantId} data={data} canWrite={canWrite} />

      <section className="flex min-w-0 flex-col gap-3">
        <h2 className="m-0 text-lg font-semibold">{t('planTab.features')}</h2>
        <TableBox wide label={t('planTab.features')}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('planTab.feature')}</TableHead>
                <TableHead>{t('planTab.state')}</TableHead>
                <TableHead>{t('planTab.sourceHead')}</TableHead>
                {canWrite ? (
                  <TableHead>
                    <span className="sr-only">{t('planTab.actions')}</span>
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.features.map((f) => (
                <TableRow key={f.key} data-feature={f.key} data-source={f.source}>
                  <TableCell className="min-w-56 whitespace-normal">
                    <span id={`plan-feature-${f.key}`} className="font-medium">
                      {f.key}
                    </span>
                    {f.description ? (
                      <span className="block text-sm text-muted-foreground">{f.description}</span>
                    ) : null}
                  </TableCell>
                  <TableCell data-slot="feature-state" data-label={t('planTab.state')}>
                    {f.enabled ? t('planTab.on') : t('planTab.off')}
                  </TableCell>
                  <TableCell data-slot="feature-source" data-label={t('planTab.sourceHead')}>
                    {t(`planTab.source.${f.source}`)}
                  </TableCell>
                  {canWrite ? (
                    <TableCell>
                      <div className="flex flex-wrap justify-end gap-2">
                        {(
                          [
                            [true, 'forceOn', 'outline'],
                            [false, 'forceOff', 'outline'],
                            [null, 'usePlan', 'ghost'],
                          ] as const
                        ).map(([enabled, label, variant]) => (
                          <Button
                            key={label}
                            type="button"
                            size="sm"
                            variant={variant}
                            aria-describedby={`plan-feature-${f.key}`}
                            {...off(f.override === enabled)}
                            onClick={() => void switchFeature(f, enabled)}
                          >
                            {t(`planTab.${label}`)}
                          </Button>
                        ))}
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableBox>
      </section>

      <section className="flex min-w-0 flex-col gap-3">
        <h2 className="m-0 text-lg font-semibold">{t('planTab.limits')}</h2>
        <TableBox wide label={t('planTab.limits')}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('planTab.limit')}</TableHead>
                <TableHead>{t('planTab.defaultValue')}</TableHead>
                <TableHead>{t('planTab.planValue')}</TableHead>
                <TableHead>{t('planTab.overrideValue')}</TableHead>
                <TableHead>{t('planTab.effective')}</TableHead>
                {canWrite ? (
                  <TableHead>
                    <span className="sr-only">{t('planTab.actions')}</span>
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {limits.map((l) => {
                const name = limitName(t, l.key);
                return (
                  <TableRow key={l.key} data-limit={l.key}>
                    <th scope="row" className="px-3 py-2 text-start align-middle font-medium">
                      <span id={`plan-limit-${l.key}`} className="block">
                        {name}
                      </span>
                      {name === l.key ? null : (
                        <span className="block text-[13px] font-normal text-muted-foreground">
                          {l.key}
                        </span>
                      )}
                    </th>
                    <TableCell data-slot="limit-default" data-label={t('planTab.defaultValue')}>
                      {cell(defaultOf(l.key))}
                    </TableCell>
                    <TableCell data-slot="limit-plan" data-label={t('planTab.planValue')}>
                      {cell(l.plan)}
                    </TableCell>
                    <TableCell data-slot="limit-override" data-label={t('planTab.overrideValue')}>
                      {cell(l.override)}
                    </TableCell>
                    <TableCell data-slot="limit-effective" data-label={t('planTab.effective')}>
                      {effective(l)}
                    </TableCell>
                    {canWrite ? (
                      <TableCell className="text-end">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          aria-describedby={`plan-limit-${l.key}`}
                          {...off(l.override === null)}
                          onClick={() => void removeLimit(l)}
                        >
                          {t('planTab.removeLimit')}
                        </Button>
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableBox>
        {canWrite ? (
          <form
            noValidate
            className="flex flex-wrap items-start gap-3"
            onSubmit={(e) => void addLimit(e)}
          >
            <Field id="limit-key" label={t('planTab.limitKey')} error={fieldError('key')}>
              {(control) => (
                <Input
                  {...control}
                  list="limit-keys"
                  autoCapitalize="none"
                  autoComplete="off"
                  readOnly={busy}
                  value={limitKey}
                  onChange={(e) => {
                    setLimitKey(e.target.value);
                    setFailure(null);
                  }}
                />
              )}
            </Field>
            <datalist id="limit-keys">
              {limits.map((l) => (
                <option key={l.key} value={l.key}>
                  {limitName(t, l.key)}
                </option>
              ))}
            </datalist>
            <Field
              id="limit-value"
              label={t('planTab.limitValue')}
              help={limitHelp(t, limitKey.trim(), number)}
              error={fieldError('value')}
            >
              {(control) => (
                <Input
                  {...control}
                  inputMode="numeric"
                  autoComplete="off"
                  readOnly={busy}
                  value={limitValue}
                  onChange={(e) => {
                    setLimitValue(e.target.value);
                    setFailure(null);
                  }}
                />
              )}
            </Field>
            <Button
              type="submit"
              variant="outline"
              className="mt-5"
              aria-disabled={busy || undefined}
            >
              {t('planTab.setLimit')}
            </Button>
          </form>
        ) : null}
      </section>
      <p className="m-0 text-sm text-muted-foreground">{t('planTab.delay')}</p>

      <ConfirmDialog
        open={question?.open === true}
        title={t('planTab.ask.title')}
        text={
          question ? (
            <>
              <span className="block">
                {t('planTab.ask.plans', { from: question.fromName, to: question.toName })}
              </span>
              <span className="block">{t('planTab.ask.price')}</span>
              <span className="block">{t('planTab.ask.follows')}</span>
              {question.restore === 'none' ? null : (
                <span className="block" data-slot="restore-warning">
                  {t(`planTab.restore.${question.restore}`)}
                </span>
              )}
            </>
          ) : null
        }
        confirm={t('planTab.save')}
        busy={busy}
        problem={question?.problem}
        confirmDisabled={question?.restore === 'checking'}
        onConfirm={confirmPlan}
        onClose={() => setQuestion((q) => (q ? { ...q, open: false } : q))}
      >
        {changes ? (
          <div data-slot="plan-changes" className="flex min-w-0 flex-col gap-2 text-sm break-words">
            {changes.off.length > 0 ? (
              <p className="m-0">{t('planTab.ask.off', { list: list(changes.off) })}</p>
            ) : null}
            {changes.on.length > 0 ? (
              <p className="m-0">{t('planTab.ask.on', { list: list(changes.on) })}</p>
            ) : null}
            {changes.limits.length > 0 ? (
              <>
                <p className="m-0">{t('planTab.ask.limits')}</p>
                <ul className="m-0 flex list-disc flex-col gap-1 ps-5">
                  {changes.limits.map((l) => (
                    <li key={l.key}>
                      {t('planTab.ask.limit', {
                        name: limitName(t, l.key),
                        from: amount(l.key, l.from),
                        to: amount(l.key, l.to),
                      })}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {changes.off.length + changes.on.length + changes.limits.length === 0 ? (
              <p className="m-0">{t('planTab.ask.nothing')}</p>
            ) : null}
            {changes.policy ? (
              <p className="m-0" data-slot="plan-policy">
                {t('planTab.ask.policy', {
                  from: policyName(changes.policy.from),
                  to: policyName(changes.policy.to),
                })}
              </p>
            ) : null}
            <p className="m-0">{t('planTab.ask.overrides')}</p>
          </div>
        ) : null}
      </ConfirmDialog>
      <ConfirmDialog
        open={restoreQuestion?.open === true}
        title={t('planTab.restore.title')}
        text={restoreQuestion ? t(`planTab.restore.${restoreQuestion.runs}`) : ''}
        confirm={t('planTab.forceOff')}
        busy={busy}
        problem={restoreQuestion?.problem}
        onConfirm={confirmRestore}
        onClose={() => setRestoreQuestion((q) => (q ? { ...q, open: false } : q))}
      />
    </div>
  );
}
