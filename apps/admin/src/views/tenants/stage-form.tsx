// The drawer that changes a customer's own rules (`overrides.setStage`): the billing policy, the
// days until read-only and until shut, the fixed dates, and "Days to add" to the lock date of an
// overdue payment. Only changed fields are sent, always with a reason. The server keeps no version,
// so the customer is read again before anything is written: where someone else changed a stage or a
// date in between nothing is sent and the newest values are shown. When the new values make the
// customer read-only or shut now, the form asks once more. An answer that got lost is looked up.
import type { BillingPolicy, Overrides } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button, Input, Textarea } from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api, errorCode, meQuery } from '../../api';
import { policiesQuery } from '../../routes/billing-policies/queries';
import { wholeNumber } from '../../routes/plans/queries';
import {
  ConfirmDialog,
  changedFields,
  Field,
  FormDrawer,
  type IssueText,
  issueKeys,
  issueText,
  mergeNewest,
  ProblemText,
  REASON_MAX,
  REFUSALS,
} from '../page-parts';
import { useSameStaff } from '../same-staff';
import {
  type Billing,
  DAY_MS,
  lockDay,
  type StageChange,
  stageToAsk,
  toLocal,
  useMoment,
  zone,
} from './billing-facts';
import { overridesQuery } from './overrides-query';

const NS = 'billingTab';
const NO_ISSUES: IssueText = { fields: {}, problem: null };
const DRAWN = ['policy', 'graceDays', 'shutDays', 'graceUntil', 'shutUntil', 'reason'];

type Values = {
  policy: string;
  graceDays: string;
  shutDays: string;
  graceUntil: string;
  shutUntil: string;
  extend: string;
};
type TextField = 'graceDays' | 'shutDays' | 'graceUntil' | 'shutUntil';

const valuesOf = (billing: Billing): Values => ({
  policy: billing.policy ?? '',
  graceDays: String(billing.graceDays),
  shutDays: String(billing.shutDays),
  graceUntil: toLocal(billing.graceUntil),
  shutUntil: toLocal(billing.shutUntil),
  extend: '',
});

/** What a colleague may have changed and this form would write over or ask wrongly about. */
const version = (billing: Billing): string =>
  JSON.stringify([
    billing.policy,
    billing.graceDays,
    billing.shutDays,
    billing.graceUntil,
    billing.shutUntil,
    billing.pastDueSince,
    billing.subscription?.ended,
    billing.subscription?.ownUntil,
    billing.subscription?.held,
  ]);

/** The exact new lock date for "Days to add", to the millisecond; null where there is none. */
function extended(billing: Billing, days: string): string | null {
  const read = wholeNumber(days.trim());
  const from = lockDay(billing);
  if (typeof read !== 'number' || !from) return null;
  const at = new Date(Date.parse(from) + read * DAY_MS);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

/** The changed fields as `setStage` takes them, or the refused fields with their codes. */
function readChange(
  values: Values,
  opened: Billing,
): { change: StageChange; codes: Record<string, string> } {
  const from = valuesOf(opened);
  const change: StageChange = {};
  const codes: Record<string, string> = {};
  if (values.policy !== from.policy) change.policy = values.policy || null;
  for (const field of ['graceDays', 'shutDays'] as const) {
    if (values[field].trim() === from[field]) continue;
    if (values[field].trim() === '') {
      change[field] = null;
      continue;
    }
    const read = wholeNumber(values[field].trim());
    if (typeof read === 'number') change[field] = read;
    else codes[field] = read;
  }
  for (const field of ['graceUntil', 'shutUntil'] as const) {
    if (values[field] === from[field]) continue;
    const at = new Date(values[field]);
    if (values[field] === '') change[field] = null;
    else if (Number.isNaN(at.getTime())) codes[field] = 'invalid_date';
    else change[field] = at.toISOString();
  }
  if (values.extend.trim() !== '') {
    const at = extended(opened, values.extend);
    const read = wholeNumber(values.extend.trim());
    if (at) change.graceUntil = at;
    else codes.extend = typeof read === 'number' ? 'out_of_range' : read;
  }
  return { change, codes };
}

/** What the server refuses whatever else is sent: a date that has passed, a number below 0. */
const isRefused = (change: StageChange, now: number): boolean =>
  [change.graceUntil, change.shutUntil].some((at) => at && Date.parse(at) <= now) ||
  [change.graceDays, change.shutDays].some((days) => typeof days === 'number' && days < 0);

/** The policy a customer follows with `key` as its own; '' or null: the one of its plan. */
const policyOf = (
  policies: BillingPolicy[],
  key: string | null,
  planKey: string,
): BillingPolicy | undefined =>
  key
    ? policies.find((p) => p.key === key)
    : (policies.find((p) => p.plans.includes(planKey)) ??
      policies.find((p) => p.key === 'default'));

/** Whether what is stored now is what was sent; a field given back to the policy tells nothing. */
function holds(billing: Billing, change: StageChange): boolean {
  const same = (field: keyof StageChange) => {
    const sent = change[field];
    if (sent === undefined) return true;
    if (field === 'graceUntil' || field === 'shutUntil') {
      const stored = billing[field];
      return sent === null ? stored === null : Date.parse(stored ?? '') === Date.parse(`${sent}`);
    }
    if (field === 'policy') return billing.policy === sent;
    return sent === null || billing[field] === sent;
  };
  return (['policy', 'graceDays', 'shutDays', 'graceUntil', 'shutUntil'] as const).every(same);
}

/** The customer as it is now, past every read that is already under way; null without an answer. */
export function useReadNow(tenantId: string): () => Promise<Overrides | null> {
  const client = useQueryClient();
  return async () => {
    await client.cancelQueries({ queryKey: overridesQuery(tenantId).queryKey });
    return client.fetchQuery({ ...overridesQuery(tenantId), staleTime: 0 }).catch(() => null);
  };
}

type Question = {
  open: boolean;
  change: StageChange;
  reason: string;
  stage: 'restricted' | 'shut';
};

export function StageForm({
  open,
  tenantId,
  data,
  name,
  canWrite,
  onClose,
  onSaved,
}: {
  open: boolean;
  tenantId: string;
  /** The customer as it was when the drawer opened. */
  data: Overrides;
  name: string;
  canWrite: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const when = useMoment();
  const me = useQuery(meQuery());
  const policies = useQuery(policiesQuery());
  const readNow = useReadNow(tenantId);
  const sameStaff = useSameStaff(open);
  /** What the form was opened with, or the newest after `stale`. */
  const [opened, setOpened] = useState(data);
  const [values, setValues] = useState(() => valuesOf(data.billing));
  const [reason, setReason] = useState('');
  const [issues, setIssues] = useState(NO_ISSUES);
  /** The fields someone else changed while the form was open. */
  const [theirs, setTheirs] = useState<(keyof Values)[]>([]);
  /** The fields typed before a `stale`: a second one must not replace them either. */
  const [mine, setMine] = useState<(keyof Values)[]>([]);
  const [newestHere, setNewestHere] = useState(false);
  const [question, setQuestion] = useState<Question | null>(null);
  const [busy, setBusy] = useState(false);
  /** True from the first answer on: `busy` is drawn a turn later, after a second click. */
  const sending = useRef(false);
  /** What was sent and got no answer: it may be stored all the same, now or a moment later. */
  const unsure = useRef<{ change: StageChange; reason: string } | null>(null);
  /** The date fields: one typed in part has the value '', which would remove the stored date. */
  const dates = useRef<Partial<Record<TextField, HTMLInputElement | null>>>({});

  const from = valuesOf(opened.billing);
  const list: BillingPolicy[] = policies.data?.policies ?? [];
  const refuse = (problem: string[], fields: IssueText['fields'] = {}) =>
    setIssues({ fields, problem });

  /** Whether `change` is what is stored now, written by this person for this reason. */
  const isOurs = (now: Overrides, change: StageChange, why: string): boolean => {
    const written = now.billing.override;
    return (
      me.data !== undefined &&
      written?.by === me.data.staffId &&
      written.reason === why &&
      holds(now.billing, change)
    );
  };

  /** Something was stored since the form opened: nothing is sent, what was typed stays. */
  const stale = (now: Overrides) => {
    const next = valuesOf(now.billing);
    const merged = mergeNewest(values, from, next, mine);
    const last = unsure.current;
    const arrived = last !== null && isOurs(now, last.change, last.reason);
    unsure.current = null;
    if (merged.extend.trim() !== '' && (arrived || !lockDay(now.billing))) {
      // These days are in the new lock date already, or there is none to add them to any more.
      merged.extend = '';
      merged.graceUntil = next.graceUntil;
    } else if (merged.extend.trim() !== '') {
      merged.graceUntil = toLocal(extended(now.billing, merged.extend)) || next.graceUntil;
    }
    setValues(merged);
    setMine((last) => [...last, ...changedFields(values, from)]);
    setTheirs((last) => [...last, ...changedFields(next, from)]);
    setOpened(now);
    setNewestHere(true);
    refuse(issueKeys(NS, arrived ? 'arrived' : 'stale'));
  };

  /** Whether exactly this was sent before without an answer and is stored by now. */
  const alreadyStored = (now: Overrides, change: StageChange, why: string): boolean =>
    unsure.current?.reason === why &&
    JSON.stringify(unsure.current.change) === JSON.stringify(change) &&
    isOurs(now, change, why);

  const saved = async () => {
    await client.invalidateQueries({ queryKey: ['tenants'] });
    onSaved();
  };

  /** The call itself, after the customer was read as `now`. */
  const send = async (change: StageChange, why: string, now: Overrides) => {
    try {
      await sameStaff();
      await api.overrides.setStage({ tenantId, ...change, reason: why });
    } catch (error) {
      if (REFUSALS.has(errorCode(error) ?? '')) {
        const refused = issueText(NS, error, DRAWN);
        setIssues(refused);
        await client.invalidateQueries({ queryKey: ['tenants'] });
        return;
      }
      // No answer that says anything: the change may have arrived all the same.
      unsure.current = { change, reason: why };
      const after = await readNow();
      if (!after) return refuse(issueKeys(NS, 'unchecked'));
      const written = after.billing.override;
      if ((written?.at ?? null) === (now.billing.override?.at ?? null)) {
        return refuse(issueKeys(NS, 'unknown'));
      }
      if (!isOurs(after, change, why)) return refuse(issueKeys(NS, 'unchecked'));
    }
    await saved();
  };

  const start = () => {
    sending.current = true;
    setBusy(true);
    setIssues(NO_ISSUES);
    setNewestHere(false);
  };
  const end = () => {
    sending.current = false;
    setBusy(false);
  };

  const submit = () => {
    if (sending.current) return;
    const { change, codes } = readChange(values, opened.billing);
    for (const field of ['graceUntil', 'shutUntil'] as const) {
      if (dates.current[field]?.validity?.badInput) codes[field] = 'invalid_date';
    }
    const why = reason.trim();
    if (why === '') codes.reason = 'required';
    else if (why.length > REASON_MAX) codes.reason = 'too_long';
    const marked = Object.entries(codes).map(([f, code]) => [f, issueKeys(NS, code, f)]);
    setNewestHere(false);
    if (marked.length > 0) {
      return refuse(['pageParts.issue.check'], Object.fromEntries(marked));
    }
    if (Object.keys(change).length === 0) return refuse(issueKeys(NS, 'nothing'));
    start();
    const run = async () => {
      const [now, rules] = await Promise.all([
        readNow(),
        client.fetchQuery({ ...policiesQuery(), staleTime: 0 }).catch(() => null),
      ]);
      if (!now || !rules) return refuse(issueKeys(NS, 'unread'));
      if (version(now.billing) !== version(opened.billing)) {
        return alreadyStored(now, change, why) ? saved() : stale(now);
      }
      const before = rules.policies.find((p) => p.key === now.billing.effectivePolicy);
      const after =
        change.policy === undefined ? before : policyOf(rules.policies, change.policy, now.planKey);
      const at = Date.now();
      // A policy that is gone, a date that has passed: the server refuses it, so nothing would
      // become read-only or shut and there is nothing to ask about.
      const stage =
        before && after && !isRefused(change, at)
          ? stageToAsk(now.billing, change, before, after, at)
          : null;
      if (stage) return setQuestion({ open: true, change, reason: why, stage });
      await send(change, why, now);
    };
    return run().finally(end);
  };

  const confirm = () => {
    const q = question;
    if (!q || sending.current) return;
    start();
    const run = async () => {
      const now = await readNow();
      if (!now) refuse(issueKeys(NS, 'unread'));
      else if (version(now.billing) !== version(opened.billing)) stale(now);
      else await send(q.change, q.reason, now);
      setQuestion({ ...q, open: false });
    };
    return run().finally(end);
  };

  const errorOf = (field: string) => {
    const keys = issues.fields[field];
    return keys ? t(keys) : undefined;
  };
  /** The newest saved value of a field that both have changed, in words. */
  const newestOf = (field: keyof Values): string | undefined => {
    if (!theirs.includes(field) || values[field] === from[field]) return undefined;
    const value =
      field === 'policy'
        ? (list.find((p) => p.key === from.policy)?.name ?? from.policy) ||
          t('billingTab.asPlanShort')
        : field === 'graceUntil'
          ? from.graceUntil && when(opened.billing.graceUntil)
          : field === 'shutUntil'
            ? from.shutUntil && when(opened.billing.shutUntil)
            : from[field];
    return t('pageParts.newest', { value: value || t('pageParts.nothing') });
  };
  /**
   * With another policy chosen: that a number left as it is moves with the policy, where it may be
   * the policy's (the server does not say which it is, only one that differs is surely its own).
   */
  const movesWith = (field: TextField): string | undefined => {
    if (field !== 'graceDays' && field !== 'shutDays') return undefined;
    if (values.policy === from.policy || values[field].trim() !== from[field]) return undefined;
    const before = list.find((p) => p.key === opened.billing.effectivePolicy);
    const after = policyOf(list, values.policy, opened.planKey);
    const now = opened.billing[field];
    if (!before || !after || before[field] !== now || after[field] === now) return undefined;
    return t('billingTab.daysMove', { days: after[field], now });
  };
  const set = (patch: Partial<Values>) => {
    setValues((last) => ({ ...last, ...patch }));
    setIssues(NO_ISSUES);
  };
  /**
   * Of a subscription that is over or set to end: the two fixed dates can only end access later. Of one
   * that waits for its notice (`held`) they do the opposite: a date ends the waiting. Nothing is said while
   * its end may be the closing's, which is taken back.
   */
  const subscription = opened.billing.subscription;
  const endNote = subscription?.held
    ? t('billingTab.heldEnd')
    : subscription?.ownUntil && !subscription.closing
      ? t('billingTab.laterEnd', { date: when(subscription.ownUntil) })
      : undefined;
  const lockAt = lockDay(opened.billing);
  const input = (field: TextField, label: string, help: string, date: boolean) => (
    <Field
      id={`stage-${field}`}
      label={label}
      help={[newestOf(field), movesWith(field), date ? endNote : undefined, help]
        .filter(Boolean)
        .join(' ')}
      error={errorOf(field)}
    >
      {(control) => (
        <Input
          {...control}
          ref={(el) => {
            if (date) dates.current[field] = el;
          }}
          type={date ? 'datetime-local' : 'text'}
          inputMode={date ? undefined : 'numeric'}
          autoComplete="off"
          value={values[field]}
          onChange={(event) =>
            // A date typed by hand takes the place of "Days to add".
            set(
              field === 'graceUntil'
                ? { graceUntil: event.target.value, extend: '' }
                : { [field]: event.target.value },
            )
          }
        />
      )}
    </Field>
  );

  const ofPlan = policyOf(list, null, opened.planKey);
  const known = list.some((p) => p.key === from.policy);
  const target = extended(opened.billing, values.extend);

  return (
    <>
      <FormDrawer
        open={open}
        title={t('billingTab.formTitle', { name })}
        dirty={changedFields(values, from).length > 0 || reason !== ''}
        busy={busy}
        readOnly={canWrite ? undefined : t('billingTab.readOnly')}
        onSubmit={submit}
        onClose={onClose}
        problem={
          issues.problem ? (
            <>
              <ProblemText issue={issues} />
              {newestHere ? (
                <>
                  <p className="m-0">{t('pageParts.newestHere')}</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="text-foreground"
                    onClick={() => {
                      setValues(from);
                      setMine([]);
                      setTheirs([]);
                      setIssues(NO_ISSUES);
                      setNewestHere(false);
                    }}
                  >
                    {t('pageParts.takeNewest')}
                  </Button>
                </>
              ) : null}
            </>
          ) : null
        }
      >
        {policies.data ? (
          <Field
            id="stage-policy"
            label={t('billingTab.policy')}
            help={newestOf('policy')}
            error={errorOf('policy')}
          >
            {(control) => (
              <select
                {...control}
                className="h-9 w-full rounded-md border bg-transparent px-3 text-sm"
                value={values.policy}
                onChange={(event) => set({ policy: event.target.value })}
              >
                <option value="">
                  {t('billingTab.asPlan', { name: ofPlan?.name ?? 'default' })}
                </option>
                {known || from.policy === '' ? null : (
                  <option value={from.policy}>{from.policy}</option>
                )}
                {list.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        ) : policies.isError ? (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="m-0 text-sm text-destructive">
              {t('billingTab.policiesFailed')}
            </p>
            <Button type="button" variant="outline" onClick={() => void policies.refetch()}>
              {t('pageParts.retry')}
            </Button>
          </div>
        ) : (
          <p role="status" className="m-0 text-sm text-muted-foreground">
            {t('common:loading')}
          </p>
        )}
        {input('graceDays', t('billingTab.graceDaysInput'), t('billingTab.daysHelp'), false)}
        {input('shutDays', t('billingTab.shutDaysInput'), t('billingTab.daysHelp'), false)}
        {lockAt ? (
          <Field
            id="stage-extend"
            label={t('billingTab.extendBy')}
            help={
              target
                ? t('billingTab.extendTo', {
                    from: when(lockAt),
                    to: when(target),
                  })
                : t('billingTab.extendHelp', { from: when(lockAt) })
            }
            error={errorOf('extend')}
          >
            {(control) => (
              <Input
                {...control}
                inputMode="numeric"
                autoComplete="off"
                value={values.extend}
                onChange={(event) => {
                  const days = event.target.value;
                  const at = extended(opened.billing, days);
                  set({ extend: days, graceUntil: at ? toLocal(at) : from.graceUntil });
                }}
              />
            )}
          </Field>
        ) : null}
        {input(
          'graceUntil',
          t('billingTab.graceUntil'),
          t('billingTab.dateHelp', { zone: zone() }),
          true,
        )}
        {input(
          'shutUntil',
          t('billingTab.shutUntil'),
          t('billingTab.dateHelp', { zone: zone() }),
          true,
        )}
        <Field
          id="stage-reason"
          label={t('billingTab.reason')}
          required
          help={t('pageParts.reasonHelp', { max: REASON_MAX })}
          error={errorOf('reason')}
        >
          {(control) => (
            <Textarea
              {...control}
              rows={3}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setIssues(NO_ISSUES);
              }}
            />
          )}
        </Field>
      </FormDrawer>
      <ConfirmDialog
        open={question?.open === true}
        title={question ? t(`billingTab.ask.${question.stage}`, { name }) : ''}
        text={t('billingTab.ask.text')}
        confirm={t('billingTab.ask.confirm')}
        destructive
        busy={busy}
        onConfirm={confirm}
        onClose={() => setQuestion((q) => (q ? { ...q, open: false } : q))}
      />
    </>
  );
}
