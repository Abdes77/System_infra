// The drawer of `/trials`: a new offer or an existing one. A change is sent with the `version` of
// the values the form was opened with, never one that was answered or read since: when someone else
// saved or ended the offer in between (`stale`) nothing is overwritten, what was typed stays, every
// other field gets the newest value, and a typed field that they changed too shows theirs. An offer
// that was not changed is not sent, unless the save fills in limits that it lacks.
import type { TrialOffer, TrialOfferSaveInput } from '@erp/api-contract-admin';
import { FEATURES } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { Button, Checkbox, Input } from '@erp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { api, errorCode, issuesOf } from '../../api';
import { sameSession } from '../../staff-session';
import {
  ChoiceRow,
  changedFields,
  conflictReason,
  Field,
  type FieldControl,
  FormDrawer,
  type IssueText,
  issueKeys,
  issueText,
  mergeNewest,
  ProblemText,
  REFUSALS,
} from '../../views/page-parts';
import { useSameStaff } from '../../views/same-staff';
import { KNOWN_LIMIT_KEYS, limitHelp, limitName } from '../plans/limit-names';
import { plansListQuery } from '../plans/queries';
import {
  limitField,
  missingGuards,
  type OfferValues,
  offersQuery,
  openedWith,
  readValues,
  SCOPES,
  sameOffer,
  storeOffer,
} from './queries';

const NS = 'trialsPage';
const NO_ISSUES: IssueText = { fields: {}, problem: null };
/** The features a trial may leave off: every one but the staff API's (the server takes these). */
const TRIAL_FEATURES = FEATURES.filter((f) => f.key !== 'admin.core');
const SELECT = 'h-9 w-full rounded-md border bg-transparent px-3 text-sm disabled:opacity-50';

type Name = keyof OfferValues;

const noop = (): void => {};

export function OfferForm({
  open,
  offer,
  canWrite,
  onClose,
  onSaved,
}: {
  open: boolean;
  /** The offer as it was when the drawer was opened, or null for a new one. */
  offer: TrialOffer | null;
  canWrite: boolean;
  onClose: () => void;
  onSaved: (who: string) => void;
}) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [from, setFrom] = useState(() => openedWith(offer));
  const [values, setValues] = useState(from.values);
  const [issues, setIssues] = useState(NO_ISSUES);
  /** The fields someone else changed while the form was open. */
  const [theirs, setTheirs] = useState<Name[]>([]);
  /** The fields typed before a `stale`: a second one must not replace them either. */
  const [mine, setMine] = useState<Name[]>([]);
  /** The last save was `stale` and the newest values were read after it. */
  const [newestHere, setNewestHere] = useState(false);
  // Without the plans no offer can be made: a list that failed is asked for again at each opening.
  const plans = useQuery({ ...plansListQuery(), enabled: open, refetchOnMount: false });
  /** A moment that was typed in part: the field's value is then empty, which would clear it. */
  const until = useRef<HTMLInputElement>(null);
  const planName = (key: string): string =>
    plans.data?.plans.find((plan) => plan.key === key)?.name || key;

  /** A save got no answer: it may be stored all the same, so an untouched form is sent again. */
  const unsure = useRef(false);
  const sameStaff = useSameStaff(open);

  const save = useMutation({
    mutationFn: async (input: TrialOfferSaveInput) => {
      await sameStaff();
      return api.trials.offers.save(input);
    },
    onMutate: sameSession,
    onSuccess: (saved, _input, isMine) => {
      if (isMine()) storeOffer(queryClient, saved);
      onSaved(
        saved.code ?? saved.email ?? t('trialsPage.everyone', { plan: planName(saved.planKey) }),
      );
    },
    onError: async (error, input) => {
      const reason = conflictReason(error);
      if (!REFUSALS.has(errorCode(error) ?? '')) unsure.current = true;
      const refused = issueText(NS, fieldPaths(error), drawn(input));
      const at =
        reason === 'code_taken' ? 'code' : reason === 'plan_offer_exists' ? 'planKey' : null;
      setIssues(
        at && reason
          ? { fields: { [at]: issueKeys(NS, reason) }, problem: ['pageParts.issue.check'] }
          : refused,
      );
      if (reason !== 'stale') return;
      // The newest values, which the table shows too. Without them the refusal alone is said.
      const answer = await queryClient
        .fetchQuery({ ...offersQuery({}), staleTime: 0 })
        .catch(() => null);
      // By the offer and not by the version: someone else's change may have made a new one.
      const newest = answer?.offers.find(
        (o) => o.id === input.id || (offer !== null && sameOffer(o, offer)),
      );
      if (!newest) return;
      storeOffer(queryClient, newest);
      const next = openedWith(newest);
      setValues((typed) => mergeNewest(typed, from.values, next.values, mine));
      setMine((last) => [...last, ...changedFields(values, from.values)]);
      setTheirs((last) => [...last, ...changedFields(next.values, from.values)]);
      setFrom(next);
      unsure.current = false;
      setNewestHere(true);
    },
  });

  const submit = (): Promise<unknown> | undefined => {
    setNewestHere(false);
    const read = readValues(values, from);
    const codes: Record<string, string> = 'codes' in read ? read.codes : {};
    if (until.current?.validity?.badInput) codes.validUntil = 'invalid_date';
    if ('codes' in read || Object.keys(codes).length > 0) {
      const fields = Object.entries(codes).map(([f, code]) => [f, issueKeys(NS, code, f)]);
      setIssues({ fields: Object.fromEntries(fields), problem: ['pageParts.issue.check'] });
      return undefined;
    }
    // `mine`: typed before a `stale`; also where it equalled the newest it is still what is wanted.
    const same = mine.length === 0 && changedFields(values, from.values).length === 0;
    // An old offer without the guards is still sent untouched: the save fills them in.
    if (offer && same && !unsure.current && missingGuards(values.limits).length === 0) {
      setIssues({ fields: {}, problem: issueKeys(NS, 'nothing') });
      return undefined;
    }
    setIssues(NO_ISSUES);
    // A refusal is shown by `onError`; the promise only says when it is over.
    return save.mutateAsync(read.input).then(noop, noop);
  };

  const set = <K extends Name>(field: K, value: OfferValues[K]) =>
    setValues((last) => ({ ...last, [field]: value }));
  const errorOf = (field: string): string | undefined => {
    const keys = issues.fields[field];
    return keys ? t(keys) : undefined;
  };
  /** The newest saved value of a field that both have changed, in words. */
  const newestOf = (field: Name): string | undefined => {
    if (!theirs.includes(field)) return undefined;
    if (JSON.stringify(values[field]) === JSON.stringify(from.values[field])) return undefined;
    const value = from.values[field];
    const shown =
      typeof value === 'boolean'
        ? t(value ? 'trialsPage.cardNeeded' : 'trialsPage.noCard')
        : Array.isArray(value)
          ? value.join(', ')
          : typeof value === 'object'
            ? Object.entries(value)
                .map(([key, amount]) => `${limitName(t, key)}: ${amount}`)
                .join(', ')
            : field === 'planKey'
              ? planName(value)
              : value.replace('T', ' ');
    return t('pageParts.newest', { value: shown || t('pageParts.nothing') });
  };
  const row = (
    field: Exclude<Name, 'scope' | 'cardRequired' | 'featuresOff' | 'limits'>,
    label: string,
    help: string | undefined,
    required: boolean,
    control: (c: FieldControl) => ReactNode,
  ) => (
    <Field
      id={`offer-${field}`}
      label={label}
      required={required}
      help={[newestOf(field), help].filter(Boolean).join(' ') || undefined}
      error={errorOf(field)}
    >
      {control}
    </Field>
  );
  const text = (
    field: 'code' | 'email' | 'days' | 'maxUses',
    help: string,
    { numeric = false, required = false } = {},
  ) =>
    row(field, t(`trialsPage.field.${field}`), help, required, (control) => (
      <Input
        {...control}
        type={field === 'email' ? 'email' : 'text'}
        autoComplete="off"
        autoCapitalize="none"
        inputMode={numeric ? 'numeric' : undefined}
        value={values[field]}
        onChange={(event) => set(field, event.target.value)}
      />
    ));

  // Only an active plan can be chosen; the chosen one stays, also while the list is not there.
  const offered = (plans.data?.plans ?? []).filter(
    (plan) => plan.status === 'active' || plan.key === values.planKey,
  );
  const gone = values.planKey !== '' && !offered.some((plan) => plan.key === values.planKey);
  const ended = from.status === 'ended';
  const readOnly = !canWrite
    ? t('trialsPage.readOnly')
    : ended
      ? t('trialsPage.endedReadOnly')
      : undefined;

  return (
    <FormDrawer
      open={open}
      title={t(
        offer === null
          ? 'trialsPage.create'
          : readOnly
            ? 'trialsPage.viewTitle'
            : 'trialsPage.changeTitle',
      )}
      dirty={changedFields(values, from.values).length > 0}
      busy={save.isPending}
      readOnly={readOnly}
      onSubmit={submit}
      onClose={onClose}
      problem={
        issues.problem ? (
          <>
            <ProblemText issue={issues} />
            {newestHere && !readOnly ? (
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
      <fieldset className="flex min-w-0 flex-col gap-1" disabled={offer !== null}>
        <legend className="mb-1.5 text-sm leading-none font-semibold">
          {t('trialsPage.scope')}
        </legend>
        {SCOPES.map((scope) => (
          <ChoiceRow
            key={scope}
            control={
              <input
                type="radio"
                name="offer-scope"
                value={scope}
                className="size-4 accent-primary"
                checked={values.scope === scope}
                onChange={() => {
                  set('scope', scope);
                  setIssues(NO_ISSUES);
                }}
              />
            }
          >
            {t(`trialsPage.scopeValue.${scope}`)}
          </ChoiceRow>
        ))}
        {offer ? (
          <p className="m-0 text-[13px] text-muted-foreground">{t('trialsPage.scopeFixed')}</p>
        ) : null}
      </fieldset>
      {values.scope === 'campaign'
        ? text('code', t('trialsPage.codeHelp'), { required: true })
        : null}
      {values.scope === 'prospect'
        ? text('email', t('trialsPage.emailHelp'), { required: true })
        : null}
      {row(
        'planKey',
        t('trialsPage.plan'),
        plans.isError ? t('trialsPage.plansFailed') : undefined,
        true,
        (control) => (
          <select
            {...control}
            className={SELECT}
            value={values.planKey}
            onChange={(event) => set('planKey', event.target.value)}
          >
            <option value="">{t('trialsPage.choosePlan')}</option>
            {gone ? <option value={values.planKey}>{values.planKey}</option> : null}
            {offered.map((plan) => (
              <option key={plan.key} value={plan.key}>
                {plan.name || plan.key}
              </option>
            ))}
          </select>
        ),
      )}
      {text('days', t('trialsPage.daysHelp'), { numeric: true, required: true })}
      <div className="flex flex-col gap-1">
        <ChoiceRow
          control={
            <Checkbox
              id="offer-cardRequired"
              aria-labelledby="offer-cardRequired-label"
              aria-describedby={newestOf('cardRequired') ? 'offer-cardRequired-help' : undefined}
              checked={values.cardRequired}
              onCheckedChange={(checked) => set('cardRequired', checked === true)}
            />
          }
        >
          <span id="offer-cardRequired-label">{t('trialsPage.cardRequired')}</span>
        </ChoiceRow>
        {newestOf('cardRequired') ? (
          <p id="offer-cardRequired-help" className="m-0 text-[13px] text-muted-foreground">
            {newestOf('cardRequired')}
          </p>
        ) : null}
      </div>
      <FeaturesOff
        value={values.featuresOff}
        newest={newestOf('featuresOff')}
        error={errorOf('featuresOff')}
        onChange={(next) => set('featuresOff', next)}
      />
      <TrialLimits
        value={values.limits}
        newest={newestOf('limits')}
        errorOf={(key) => errorOf(limitField(key))}
        saves={!readOnly}
        onChange={(next) => set('limits', next)}
      />
      {text('maxUses', t('trialsPage.maxUsesHelp'), { numeric: true })}
      {row(
        'validUntil',
        t('trialsPage.field.validUntil'),
        t('trialsPage.validUntilHelp', {
          zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
        false,
        (control) => (
          <Input
            {...control}
            ref={until}
            type="datetime-local"
            value={values.validUntil}
            onChange={(event) => set('validUntil', event.target.value)}
          />
        ),
      )}
    </FormDrawer>
  );
}

/** The features that are off during the trial; a saved key that is no feature can be taken off. */
function FeaturesOff({
  value,
  newest,
  error,
  onChange,
}: {
  value: string[];
  newest: string | undefined;
  error: string | undefined;
  onChange: (value: string[]) => void;
}) {
  const { t } = useTranslation('admin');
  const unknown = value.filter((key) => !TRIAL_FEATURES.some((f) => f.key === key));
  const offered = [...unknown.map((key) => ({ key, description: '' })), ...TRIAL_FEATURES];
  const on = new Set(value);
  const id = 'offer-featuresOff';
  const told = [newest && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <fieldset
      data-field={id}
      data-invalid={error ? true : undefined}
      tabIndex={error ? -1 : undefined}
      aria-describedby={told || undefined}
      className="flex min-w-0 flex-col gap-1"
    >
      <legend className="mb-1.5 text-sm leading-none font-semibold">
        {t('trialsPage.featuresOff')}
      </legend>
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
      <div className="max-h-60 overflow-y-auto rounded-md border px-3 py-1">
        {offered.map((feature) => (
          <ChoiceRow
            key={feature.key}
            control={
              <Checkbox
                aria-labelledby={`offer-feature-${feature.key}`}
                checked={on.has(feature.key)}
                onCheckedChange={(checked) => {
                  const rest = value.filter((key) => key !== feature.key);
                  onChange(checked === true ? [...rest, feature.key].sort() : rest);
                }}
              />
            }
          >
            <span id={`offer-feature-${feature.key}`} className="block font-medium">
              {feature.key}
            </span>
            <span className="block text-[13px] text-muted-foreground">{feature.description}</span>
          </ChoiceRow>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * The limits during the trial: each with its value and "Remove", and one more to add. A guard of
 * the server (`TRIAL_DEFAULTS`) that is not in the list, removed or never there, is stored with its
 * default at a save: the list says so, at the control that has the focus after "Remove".
 */
function TrialLimits({
  value,
  newest,
  errorOf,
  saves,
  onChange,
}: {
  value: Record<string, string>;
  newest: string | undefined;
  errorOf: (key: string) => string | undefined;
  /** False where nothing can be saved. */
  saves: boolean;
  onChange: (value: Record<string, string>) => void;
}) {
  const { t, i18n } = useTranslation('admin');
  const number = new Intl.NumberFormat(i18n.language);
  const [chosen, setChosen] = useState('');
  /** The id of the control that gets the focus after a row was added or removed. */
  const [focus, setFocus] = useState<string | null>(null);
  const box = useRef<HTMLFieldSetElement>(null);
  const free = KNOWN_LIMIT_KEYS.filter((key) => !Object.hasOwn(value, key));
  const filled = missingGuards(value)
    .map(([key, amount]) => `${limitName(t, key)}: ${number.format(amount)}`)
    .join(', ');
  const choice = free.includes(chosen) ? chosen : (free[0] ?? '');
  useEffect(() => {
    if (focus === null) return;
    box.current?.querySelector<HTMLElement>(`[id="${focus}"]`)?.focus();
    setFocus(null);
  }, [focus]);
  return (
    <fieldset ref={box} data-field="offer-limits" className="flex min-w-0 flex-col gap-3">
      <legend className="mb-1.5 text-sm leading-none font-semibold">
        {t('trialsPage.limits')}
      </legend>
      {newest ? (
        <p className="m-0 break-words text-[13px] text-muted-foreground">{newest}</p>
      ) : null}
      {Object.entries(value).map(([key, amount]) => (
        <div key={key} data-limit={key} className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <Field
              id={`offer-limit-${key}`}
              label={limitName(t, key)}
              help={limitHelp(t, key, number)}
              error={errorOf(key)}
            >
              {(control) => (
                <Input
                  {...control}
                  inputMode="numeric"
                  autoComplete="off"
                  value={amount}
                  onChange={(event) => onChange({ ...value, [key]: event.target.value })}
                />
              )}
            </Field>
          </div>
          <Button
            type="button"
            variant="ghost"
            className="mt-5"
            aria-label={t('trialsPage.removeLimit', { name: limitName(t, key) })}
            onClick={() => {
              const { [key]: _, ...rest } = value;
              onChange(rest);
              setFocus('offer-newLimit');
            }}
          >
            {t('trialsPage.remove')}
          </Button>
        </div>
      ))}
      {choice === '' ? null : (
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Field
              id="offer-newLimit"
              label={t('trialsPage.newLimit')}
              help={saves && filled ? t('trialsPage.guardsFilled', { limits: filled }) : undefined}
            >
              {(control) => (
                <select
                  {...control}
                  className={SELECT}
                  value={choice}
                  onChange={(event) => setChosen(event.target.value)}
                >
                  {free.map((key) => (
                    <option key={key} value={key}>
                      {limitName(t, key)}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              onChange({ ...value, [choice]: '' });
              setFocus(`offer-limit-${choice}`);
            }}
          >
            {t('trialsPage.addLimit')}
          </Button>
        </div>
      )}
    </fieldset>
  );
}

/** The fields the form draws for these values: a refusal of anything else is said at its top. */
function drawn(input: TrialOfferSaveInput): string[] {
  return [
    ...(input.scope === 'campaign' ? ['code'] : []),
    ...(input.scope === 'prospect' ? ['email'] : []),
    'planKey',
    'days',
    'featuresOff',
    'maxUses',
    'validUntil',
    ...Object.keys(input.limits ?? {}).map(limitField),
  ];
}

/** The error with `limits.<key>` as the path of that limit's field. */
function fieldPaths(error: unknown): unknown {
  const issues = issuesOf(error);
  if (issues.length === 0) return error;
  const { code } = error as { code?: unknown };
  return {
    code,
    data: {
      issues: issues.map((issue) =>
        issue.path.startsWith('limits.')
          ? { ...issue, path: limitField(issue.path.slice('limits.'.length)) }
          : issue,
      ),
    },
  };
}
