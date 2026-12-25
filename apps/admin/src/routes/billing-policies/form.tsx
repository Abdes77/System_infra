// The drawer of `/billing-policies`: a new policy (it starts with the values of `default`) or an
// existing one. A change is sent with the `updatedAt` the form was opened with. When someone else
// saved in between (`stale`) nothing is overwritten: what was typed stays, every other field gets
// the newest value, and a typed field that they changed too shows theirs below it. A policy that
// was not changed is not sent.
import type { BillingPolicy, BillingPolicySaveInput } from '@erp/api-contract-admin';
import { FEATURES } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { Button, Checkbox, Input } from '@erp/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api, errorCode } from '../../api';
import { sameSession } from '../../staff-session';
import {
  ChoiceRow,
  changedFields,
  conflictReason,
  Field,
  FormDrawer,
  type IssueText,
  issueKeys,
  issueText,
  mergeNewest,
  ProblemText,
  REFUSALS,
} from '../../views/page-parts';
import { useSameStaff } from '../../views/same-staff';
import { type PolicyValues, policiesQuery, readValues, storePolicy, valuesOf } from './queries';

const NS = 'policiesPage';
const NO_ISSUES: IssueText = { fields: {}, problem: null };
/** The features a policy may name: every one but the staff API's. */
export const POLICY_FEATURES = FEATURES.filter((f) => f.key !== 'admin.core');

const BLANK: PolicyValues = {
  key: '',
  name: '',
  graceDays: '',
  shutDays: '',
  trialReadonlyDays: '',
  reminderDays: '',
  trialReminderDays: '',
  readonlyFeatures: null,
};

/** The fields the form draws: a refusal of anything else is said at its top. */
const DRAWN = Object.keys(BLANK);

type TextField = Exclude<keyof PolicyValues, 'readonlyFeatures'>;

export function PolicyForm({
  open,
  policy,
  canWrite,
  onClose,
  onSaved,
}: {
  open: boolean;
  policy: BillingPolicy | null;
  canWrite: boolean;
  onClose: () => void;
  onSaved: (policy: BillingPolicy) => void;
}) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  /** What the form was opened with, or the newest after `stale`: the values and their version. */
  const [from, setFrom] = useState(() => {
    if (policy) return { values: valuesOf(policy), updatedAt: policy.updatedAt };
    const standard = queryClient
      .getQueryData(policiesQuery().queryKey)
      ?.policies.find((p) => p.key === 'default');
    const values = standard ? { ...valuesOf(standard), key: '', name: '' } : BLANK;
    return { values, updatedAt: 'new' };
  });
  const [values, setValues] = useState(from.values);
  const [issues, setIssues] = useState(NO_ISSUES);
  /** The fields someone else changed while the form was open. */
  const [theirs, setTheirs] = useState<(keyof PolicyValues)[]>([]);
  /** The fields typed before a `stale`: a second one must not replace them either. */
  const [mine, setMine] = useState<(keyof PolicyValues)[]>([]);
  /** The last save was `stale` and the newest values were read after it. */
  const [newestHere, setNewestHere] = useState(false);

  /** A save got no answer: it may be stored all the same, so an untouched form is sent again. */
  const unsure = useRef(false);
  const sameStaff = useSameStaff(open);

  const save = useMutation({
    mutationFn: async (input: BillingPolicySaveInput) => {
      await sameStaff();
      return api.billingPolicies.save(input);
    },
    onMutate: sameSession,
    onSuccess: (saved, _input, isMine) => {
      if (isMine()) storePolicy(queryClient, saved);
      onSaved(saved);
    },
    onError: async (error, input) => {
      const reason = conflictReason(error);
      if (!REFUSALS.has(errorCode(error) ?? '')) unsure.current = true;
      const refused = issueText(NS, error, DRAWN);
      setIssues(
        reason === 'policy_exists'
          ? { fields: { key: issueKeys(NS, reason) }, problem: ['pageParts.issue.check'] }
          : refused,
      );
      if (reason !== 'stale') return;
      // The newest values, which the table shows too. Without them the refusal alone is said.
      const answer = await queryClient
        .fetchQuery({ ...policiesQuery(), staleTime: 0 })
        .catch(() => null);
      const newest = answer?.policies.find((p) => p.key === input.key);
      if (!newest) return;
      const next = valuesOf(newest);
      setValues((typed) => mergeNewest(typed, from.values, next, mine));
      setMine((last) => [...last, ...changedFields(values, from.values)]);
      setTheirs((last) => [...last, ...changedFields(next, from.values)]);
      setFrom({ values: next, updatedAt: newest.updatedAt });
      unsure.current = false;
      setNewestHere(true);
    },
  });

  const submit = () => {
    setNewestHere(false);
    const read = readValues(values, from.updatedAt);
    if ('codes' in read) {
      const fields = Object.entries(read.codes).map(([f, code]) => [f, issueKeys(NS, code, f)]);
      setIssues({ fields: Object.fromEntries(fields), problem: ['pageParts.issue.check'] });
      return;
    }
    // `mine`: typed before a `stale`; also where it equalled the newest it is still what is wanted.
    const same = mine.length === 0 && changedFields(values, from.values).length === 0;
    if (policy && same && !unsure.current) {
      setIssues({ fields: {}, problem: issueKeys(NS, 'nothing') });
      return;
    }
    setIssues(NO_ISSUES);
    save.mutate(read.input);
  };

  /** The newest saved value of a field that both have changed, in words. */
  const newestOf = (field: keyof PolicyValues): string | undefined => {
    if (!theirs.includes(field)) return undefined;
    if (JSON.stringify(values[field]) === JSON.stringify(from.values[field])) return undefined;
    const value = from.values[field];
    // Only the features can be null (all of them); a chosen list is named, not counted.
    if (value === null) return t('pageParts.newest', { value: t('policiesPage.allFeatures') });
    const shown = Array.isArray(value) ? value.join(', ') : value;
    return t('pageParts.newest', { value: shown || t('pageParts.nothing') });
  };
  const errorOf = (field: keyof PolicyValues) => {
    const keys = issues.fields[field];
    return keys ? t(keys) : undefined;
  };
  const text = (field: TextField, help: string | undefined, numeric: boolean, fixed = false) => (
    <Field
      id={`policy-${field}`}
      label={t(`policiesPage.${field}`)}
      required={!fixed && field !== 'reminderDays' && field !== 'trialReminderDays'}
      help={[newestOf(field), help].filter(Boolean).join(' ')}
      error={errorOf(field)}
    >
      {(control) => (
        <Input
          {...control}
          autoComplete="off"
          inputMode={numeric ? 'numeric' : undefined}
          disabled={fixed}
          value={values[field]}
          onChange={(event) => {
            const typed = event.target.value;
            setValues((last) => ({ ...last, [field]: typed }));
          }}
        />
      )}
    </Field>
  );

  return (
    <FormDrawer
      open={open}
      title={
        policy ? t('policiesPage.changeTitle', { name: policy.name }) : t('policiesPage.create')
      }
      dirty={changedFields(values, from.values).length > 0}
      busy={save.isPending}
      readOnly={canWrite ? undefined : t('policiesPage.readOnly')}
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
                    setValues(from.values);
                    setMine([]);
                    setTheirs([]);
                    setIssues(NO_ISSUES);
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
      {text('name', undefined, false)}
      {text('key', t(policy ? 'policiesPage.keyFixed' : 'policiesPage.keyHelp'), false, !!policy)}
      <div className="grid gap-4 sm:grid-cols-2">
        {text('graceDays', t('policiesPage.graceDaysHelp'), true)}
        {text('shutDays', t('policiesPage.shutDaysHelp'), true)}
      </div>
      {text('trialReadonlyDays', t('policiesPage.trialReadonlyDaysHelp'), true)}
      {text('reminderDays', t('policiesPage.reminderDaysHelp'), true)}
      {text('trialReminderDays', t('policiesPage.trialReminderDaysHelp'), true)}
      <FeatureChoice
        value={values.readonlyFeatures}
        newest={newestOf('readonlyFeatures')}
        error={errorOf('readonlyFeatures')}
        onChange={(readonlyFeatures) => setValues((last) => ({ ...last, readonlyFeatures }))}
      />
    </FormDrawer>
  );
}

/** "Features that stay on while read-only": all of them, or a chosen list. */
function FeatureChoice({
  value,
  newest,
  error,
  onChange,
}: {
  value: string[] | null;
  newest: string | undefined;
  error: string | undefined;
  onChange: (value: string[] | null) => void;
}) {
  const { t } = useTranslation('admin');
  /** The last chosen list, kept while "all" is picked in between. */
  const chosen = useRef(value ?? []);
  const change = (next: string[] | null) => {
    // The list that stands, not the last one picked here: after `stale` it may be the newest.
    if (value) chosen.current = value;
    onChange(next);
  };
  const on = new Set(value);
  const id = 'policy-readonlyFeatures';
  const told = [newest && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ');
  // A saved key that is no feature any more stays in the list, so that it can be taken off.
  const gone = (value ?? []).filter((key) => !POLICY_FEATURES.some((f) => f.key === key));
  const offered = [...gone.map((key) => ({ key, description: '' })), ...POLICY_FEATURES];
  return (
    <fieldset
      data-field={id}
      aria-describedby={told || undefined}
      className="flex min-w-0 flex-col gap-1"
    >
      <legend className="mb-1.5 text-sm leading-none font-semibold">
        {t('policiesPage.readonlyFeatures')}
      </legend>
      {[null, chosen.current].map((option) => (
        <ChoiceRow
          key={option === null ? 'all' : 'chosen'}
          control={
            <input
              type="radio"
              name={id}
              className="size-4 accent-primary"
              checked={(value === null) === (option === null)}
              data-invalid={(error && (value === null) === (option === null)) || undefined}
              onChange={() => change(option)}
            />
          }
        >
          {t(option === null ? 'policiesPage.allFeatures' : 'policiesPage.someFeatures')}
        </ChoiceRow>
      ))}
      {newest ? (
        <p id={`${id}-help`} className="m-0 break-words text-[13px] text-muted-foreground">
          {newest}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="m-0 text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
      {value === null ? null : (
        <>
          <p role="status" className="m-0 text-[13px] text-muted-foreground">
            {t('policiesPage.chosen', { count: value.length })}
          </p>
          <div
            data-slot="policy-features"
            className="max-h-72 overflow-y-auto rounded-md border px-3 py-1"
          >
            {offered.map((feature) => (
              <ChoiceRow
                key={feature.key}
                control={
                  <Checkbox
                    aria-labelledby={`policy-feature-${feature.key}`}
                    aria-describedby={`policy-feature-${feature.key}-help`}
                    checked={on.has(feature.key)}
                    onCheckedChange={(checked) => {
                      const rest = value.filter((key) => key !== feature.key);
                      change(checked === true ? [...rest, feature.key].sort() : rest);
                    }}
                  />
                }
              >
                <span id={`policy-feature-${feature.key}`} className="block font-medium">
                  {feature.key}
                </span>
                <span
                  id={`policy-feature-${feature.key}-help`}
                  className="block text-[13px] text-muted-foreground"
                >
                  {feature.description}
                </span>
              </ChoiceRow>
            ))}
          </div>
        </>
      )}
    </fieldset>
  );
}
