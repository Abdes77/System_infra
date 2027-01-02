// The drawer of `/plans` (a new plan) and of a plan's page (its content). A change is sent with the
// `version` the form was opened with. When someone else saved in between (`stale`) nothing is
// overwritten: what was typed stays, every other field gets the newest value, and a typed field that
// they changed too shows theirs below it. A plan that was not changed is not sent. A change that
// workspaces get at once, publishing and retiring ask first.
import type { Plan, PlanSaveInput } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button, Checkbox, Input, Textarea } from '@erp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useRef, useState } from 'react';
import { api, errorCode } from '../../api';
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
import { policiesQuery } from '../billing-policies/queries';
import { OFFERS } from '../trials/queries';
import { lacksFeature, useAfterCancellation } from './after-cancellation';
import { LiveQuestion, type QuestionKind } from './live-question';
import {
  languagesOf,
  type PlanValues,
  planQuery,
  planScope,
  readValues,
  storePlan,
  valuesOf,
} from './queries';

const NS = 'plansPage';
const NO_ISSUES: IssueText = { fields: {}, problem: null };
/** The fields whose change the workspaces on a plan get at once. */
const LIVE_FIELDS = ['seatMin', 'seatMax', 'billingPolicy', 'public', 'status'] as const;
const SELECT = 'h-9 w-full rounded-md border bg-transparent px-3 text-sm disabled:opacity-50';

type Asked = { input: PlanSaveInput; kind: QuestionKind; done: () => void };
type Name = keyof PlanValues;

export function PlanForm({
  open,
  plan,
  canWrite,
  onClose,
  onSaved,
}: {
  open: boolean;
  /** The plan as it is now, or null for a new one. */
  plan: Plan | null;
  canWrite: boolean;
  onClose: () => void;
  onSaved: (plan: Plan) => void;
}) {
  const { t, i18n } = useTranslation('admin');
  const queryClient = useQueryClient();
  /** What the form was opened with, or the newest after `stale`: the values and their version. */
  const [from, setFrom] = useState(() => ({
    values: valuesOf(plan),
    version: plan?.version ?? 'new',
  }));
  const [values, setValues] = useState(from.values);
  const [issues, setIssues] = useState(NO_ISSUES);
  /** The fields someone else changed while the form was open. */
  const [theirs, setTheirs] = useState<Name[]>([]);
  /** The fields typed before a `stale`: a second one must not replace them either. */
  const [mine, setMine] = useState<Name[]>([]);
  /** The last save was `stale` and the newest values were read after it. */
  const [newestHere, setNewestHere] = useState(false);
  const [asked, setAsked] = useState<Asked | null>(null);
  /** Kept while the question fades out. */
  const [kind, setKind] = useState<QuestionKind>('change');
  const policies = useQuery({ ...policiesQuery(), enabled: open });
  const after = useAfterCancellation(open);
  /** A save got no answer: it may be stored all the same, so an untouched form is sent again. */
  const unsure = useRef(false);
  const sameStaff = useSameStaff(open);

  const save = useMutation({
    ...(plan ? { scope: planScope(plan.key) } : {}),
    mutationFn: async (input: PlanSaveInput) => {
      await sameStaff();
      return api.plans.save(input);
    },
    onMutate: sameSession,
    onSuccess: (saved, _input, isMine) => {
      if (isMine()) storePlan(queryClient, saved);
      onSaved(saved);
    },
    onError: async (error, input) => {
      const reason = conflictReason(error);
      if (!REFUSALS.has(errorCode(error) ?? '')) unsure.current = true;
      // `description.en` belongs to the field of that language.
      const refused = issueText(NS, fieldPaths(error), Object.keys(values));
      setIssues(
        reason === 'plan_exists'
          ? { fields: { key: issueKeys(NS, reason) }, problem: ['pageParts.issue.check'] }
          : refused,
      );
      if (reason !== 'stale') return;
      // The newest values, which the page shows too. Without them the refusal alone is said.
      const newest = await queryClient
        .fetchQuery({ ...planQuery(input.key), staleTime: 0 })
        .catch(() => null);
      if (!newest) return;
      // They may have named an offer that was made since: the offers are read anew before anything is said of it.
      if (newest.nextFamily) {
        await queryClient.invalidateQueries({ queryKey: OFFERS }).catch(noop);
      }
      storePlan(queryClient, newest);
      const next = valuesOf(newest);
      setValues((typed) => mergeNewest(typed, from.values, next, mine));
      setMine((last) => [...last, ...changedFields(values, from.values)]);
      setTheirs((last) => [...last, ...changedFields(next, from.values)]);
      setFrom({ values: next, version: newest.version });
      unsure.current = false;
      setNewestHere(true);
    },
  });
  /** Sends; a refusal is shown by `onError`, so the promise only says when it is over. */
  const send = (input: PlanSaveInput) => save.mutateAsync(input).then(noop, noop);

  /** The promise holds the drawer back while the question or its save is under way. */
  const submit = (): Promise<unknown> | undefined => {
    setNewestHere(false);
    const read = readValues(values, from.version);
    if ('codes' in read) {
      const fields = Object.entries(read.codes).map(([f, code]) => [f, issueKeys(NS, code, f)]);
      setIssues({ fields: Object.fromEntries(fields), problem: ['pageParts.issue.check'] });
      return undefined;
    }
    // `mine`: typed before a `stale`; also where it equalled the newest it is still what is wanted.
    const same = mine.length === 0 && changedFields(values, from.values).length === 0;
    if (plan && same && !unsure.current) {
      setIssues({ fields: {}, problem: issueKeys(NS, 'nothing') });
      return undefined;
    }
    setIssues(NO_ISSUES);
    // An older server did not say what follows, and the form does not say for it that nothing does.
    if (plan && plan.nextFamily === undefined && values.nextFamily === '') {
      delete read.input.nextFamily;
    }
    const question = questionFor(values, from.values, plan);
    if (!question) return send(read.input);
    setKind(question);
    return new Promise<void>((done) => setAsked({ input: read.input, kind: question, done }));
  };
  const answer = () => {
    setAsked(null);
    asked?.done();
  };

  const set = (field: Name, value: string) => setValues((last) => ({ ...last, [field]: value }));
  const offered = policies.data?.policies ?? [];
  const policyName = (key: string): string =>
    key === ''
      ? t('plansPage.defaultPolicy')
      : (offered.find((policy) => policy.key === key)?.name ?? key);
  /** The newest saved value of a field that both have changed, in words. */
  const newestOf = (field: Name): string | undefined => {
    if (!theirs.includes(field) || values[field] === from.values[field]) return undefined;
    const value = from.values[field] ?? '';
    const shown =
      field === 'public'
        ? t(value === 'true' ? 'plansPage.yes' : 'plansPage.no')
        : field === 'status'
          ? t(`plansPage.statusValue.${value}`)
          : field === 'billingPolicy'
            ? policyName(value)
            : field === 'nextFamily'
              ? value === ''
                ? t('plansPage.after.none')
                : after.nameOf(value)
              : value;
    return t('pageParts.newest', { value: shown || t('pageParts.nothing') });
  };
  const errorOf = (field: Name) => {
    const keys = issues.fields[field];
    return keys ? t(keys) : undefined;
  };
  const row = (
    field: Name,
    label: string,
    help: string | undefined,
    required: boolean,
    control: (c: FieldControl) => ReactNode,
  ) => (
    <Field
      id={`plan-${field}`}
      label={label}
      required={required}
      help={[newestOf(field), help].filter(Boolean).join(' ') || undefined}
      error={errorOf(field)}
    >
      {control}
    </Field>
  );
  const text = (
    field: Name,
    label: string,
    help: string | undefined,
    { numeric = false, required = false, fixed = false } = {},
  ) =>
    row(field, label, help, required, (control) => (
      <Input
        {...control}
        autoComplete="off"
        inputMode={numeric ? 'numeric' : undefined}
        disabled={fixed}
        value={values[field] ?? ''}
        onChange={(event) => set(field, event.target.value)}
      />
    ));
  // The chosen policy stays chosen while the list is loading or could not be loaded.
  const gone = values.billingPolicy !== '' && !offered.some((p) => p.key === values.billingPolicy);
  // The same for the offer after a cancellation; one that cannot be taken any more stays too, and is marked.
  const named = values.nextFamily;
  const namedProblem = named === '' ? null : after.problem(named);
  const namedApart = named !== '' && !after.choices.some(({ family }) => family === named);
  const afterHelp = [
    t('plansPage.after.help'),
    after.failed
      ? t('plansPage.after.failed')
      : after.known && after.choices.length === 0
        ? t('plansPage.after.noFit')
        : '',
    namedProblem ? t(`plansPage.after.${namedProblem}`) : '',
    named !== '' && lacksFeature(plan) ? t('plansPage.after.noFeature') : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <>
      <FormDrawer
        open={open}
        title={
          plan ? t('plansPage.changeTitle', { name: plan.name || plan.key }) : t('plansPage.create')
        }
        dirty={changedFields(values, from.values).length > 0}
        busy={save.isPending}
        readOnly={canWrite ? undefined : t('plansPage.readOnly')}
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
        {text('name', t('plansPage.name'), undefined, { required: true })}
        {text('key', t('plansPage.key'), t(plan ? 'plansPage.keyFixed' : 'plansPage.keyHelp'), {
          required: !plan,
          fixed: !!plan,
        })}
        {languagesOf(values).map((tag) => {
          const field = `description_${tag}` as const;
          return (
            <div key={tag}>
              {row(
                field,
                t('plansPage.description', { language: languageName(i18n.language, tag) }),
                undefined,
                false,
                (control) => (
                  <Textarea
                    {...control}
                    rows={3}
                    lang={tag}
                    value={values[field] ?? ''}
                    onChange={(event) => set(field, event.target.value)}
                  />
                ),
              )}
            </div>
          );
        })}
        <div className="flex flex-col gap-1">
          <ChoiceRow
            control={
              <Checkbox
                id="plan-public"
                aria-describedby="plan-public-help"
                aria-labelledby="plan-public-label"
                checked={values.public === 'true'}
                onCheckedChange={(checked) => set('public', String(checked === true))}
              />
            }
          >
            <span id="plan-public-label">{t('plansPage.publicLabel')}</span>
          </ChoiceRow>
          <p id="plan-public-help" className="m-0 text-[13px] text-muted-foreground">
            {[newestOf('public'), t('plansPage.publicHelp')].filter(Boolean).join(' ')}
          </p>
        </div>
        {text('sort', t('plansPage.sort'), t('plansPage.sortHelp'), {
          numeric: true,
          required: true,
        })}
        <div className="grid gap-4 sm:grid-cols-2">
          {text('seatMin', t('plansPage.seatMin'), undefined, { numeric: true, required: true })}
          {text('seatMax', t('plansPage.seatMax'), t('plansPage.seatMaxHelp'), { numeric: true })}
        </div>
        {row(
          'billingPolicy',
          t('plansPage.billingPolicy'),
          policies.isError ? t('plansPage.policiesFailed') : undefined,
          false,
          (control) => (
            <select
              {...control}
              className={SELECT}
              value={values.billingPolicy}
              onChange={(event) => set('billingPolicy', event.target.value)}
            >
              <option value="">{t('plansPage.defaultPolicy')}</option>
              {gone ? <option value={values.billingPolicy}>{values.billingPolicy}</option> : null}
              {offered.map((policy) => (
                <option key={policy.key} value={policy.key}>
                  {policy.name}
                </option>
              ))}
            </select>
          ),
        )}
        {row('nextFamily', t('plansPage.after.label'), afterHelp, false, (control) => (
          <select
            {...control}
            className={SELECT}
            value={named}
            onChange={(event) => set('nextFamily', event.target.value)}
          >
            <option value="">{t('plansPage.after.none')}</option>
            {namedApart ? (
              <option value={named}>
                {namedProblem
                  ? t('plansPage.after.marked', { offer: after.nameOf(named) })
                  : after.nameOf(named)}
              </option>
            ) : null}
            {after.choices.map(({ family, name }) => (
              <option key={family} value={family}>
                {name}
              </option>
            ))}
          </select>
        ))}
        {row('status', t('plansPage.status'), t('plansPage.statusHelp'), false, (control) => (
          <select
            {...control}
            className={SELECT}
            value={values.status}
            onChange={(event) => set('status', event.target.value)}
          >
            <option value="active">{t('plansPage.statusValue.active')}</option>
            <option value="retired">{t('plansPage.statusValue.retired')}</option>
          </select>
        ))}
      </FormDrawer>
      <LiveQuestion
        open={asked !== null}
        kind={kind}
        count={plan?.tenantCount ?? 0}
        busy={save.isPending}
        onConfirm={() => (asked ? send(asked.input).then(answer) : Promise.resolve())}
        onClose={answer}
      />
    </>
  );
}

const noop = (): void => {};

/** The name of a language; its tag when the browser refuses it (the server takes more tags). */
function languageName(language: string, tag: string): string {
  try {
    return new Intl.DisplayNames([language], { type: 'language' }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}

/**
 * The question a save needs, or null: publishing and retiring always, the rest on a live plan.
 * Customers see a plan that is public and active, so making a public plan active publishes it too.
 */
function questionFor(values: PlanValues, from: PlanValues, plan: Plan | null): QuestionKind | null {
  const now = (field: (typeof LIVE_FIELDS)[number]) => values[field].trim();
  const changed = (field: (typeof LIVE_FIELDS)[number]) => now(field) !== from[field];
  if (now('status') === 'retired' && (plan === null || changed('status'))) return 'retire';
  if (now('public') === 'true' && (plan === null || changed('public') || changed('status'))) {
    return 'publish';
  }
  return plan && plan.tenantCount > 0 && LIVE_FIELDS.some(changed) ? 'change' : null;
}

/** The error with `description.<tag>` as the path `description_<tag>`, the field's name. */
function fieldPaths(error: unknown): unknown {
  const { code, data } = (error ?? {}) as {
    code?: unknown;
    data?: { issues?: { path: string; code: string }[]; reason?: unknown };
  };
  if (!Array.isArray(data?.issues)) return error;
  const issues = data.issues.map((issue) => ({
    ...issue,
    path: issue.path.replace(/^description\./, 'description_'),
  }));
  return { code, data: { ...data, issues } };
}
