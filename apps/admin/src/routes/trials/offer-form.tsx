// The drawer of `/trials`: a new offer or an existing one. A change is sent with the `version` of
// the values the form was opened with, never one that was answered or read since: when someone else
// saved or ended the offer in between (`stale`) nothing is overwritten, what was typed stays, every
// other field gets the newest value, and a typed field that they changed too shows theirs. An offer
// that was not changed is not sent, unless the save fills in limits that it lacks. A new offer is
// kept as a draft or published, which asks first; of a published one a save with other content makes
// a version, which the drawer says before it, and an earlier version can be offered again.
import type { TrialOffer, TrialOfferSaveInput } from '@erp/api-contract-admin';
import { FEATURES } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { Button, Checkbox, Input, Textarea } from '@erp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { api, errorCode, issuesOf, meQuery } from '../../api';
import { sameSession } from '../../staff-session';
import {
  ChoiceRow,
  ConfirmDialog,
  changedFields,
  conflictReason,
  Field,
  type FieldControl,
  FormDrawer,
  type IssueText,
  issueKeys,
  issueText,
  ProblemText,
  REFUSALS,
} from '../../views/page-parts';
import { useSameStaff } from '../../views/same-staff';
import { KNOWN_LIMIT_KEYS, limitHelp, limitName } from '../plans/limit-names';
import { usePriceWords } from '../plans/price-words';
import { plansListQuery } from '../plans/queries';
import { VersionFigures } from './figures';
import {
  Choices,
  EarlierVersions,
  Group,
  nextOffers,
  RecordKinds,
  useOfferName,
  useWho,
} from './offer-fields';
import { OfferPriceField } from './offer-price';
import {
  afterStale,
  choiceOf,
  fieldsUnder,
  isPublished,
  languagesOf,
  limitField,
  makesVersion,
  missingGuards,
  OFFERS,
  type OfferValues,
  offersQuery,
  openedWith,
  readValues,
  SCOPES,
  storeOffer,
  WORDS,
} from './queries';
import { familyOf, rowsOf } from './versions';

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
  /** What is to be said of the change that was made. */
  onSaved: (said: string) => void;
}) {
  const { t, i18n } = useTranslation('admin');
  const whoIs = useWho();
  const nameOf = useOfferName();
  const { price } = usePriceWords();
  const queryClient = useQueryClient();
  const [from, setFrom] = useState(() => openedWith(offer));
  const [values, setValues] = useState(from.values);
  const [issues, setIssues] = useState(NO_ISSUES);
  /** The fields someone else changed while the form was open. */
  const [theirs, setTheirs] = useState<Name[]>([]);
  /** The fields typed before a `stale`: a second one must not replace them either. */
  const [mine, setMine] = useState<Name[]>([]);
  /** A price that was chosen went with its plan: said until one is chosen again. */
  const [planChanged, setPlanChanged] = useState(false);
  /**
   * The last save was `stale` and the newest values were read after it; `published`: by then the draft
   * was published, and a field that is fixed since took its value in place of what was typed.
   */
  const [newestHere, setNewestHere] = useState<'changed' | 'published' | null>(null);
  // Without the plans no offer can be made: a list that failed is asked for again at each opening.
  const plans = useQuery({ ...plansListQuery(), enabled: open, refetchOnMount: false });
  /** A moment that was typed in part: the field's value is then empty, which would clear it. */
  const until = useRef<HTMLInputElement>(null);
  const planList = plans.data?.plans ?? [];
  const planName = (key: string): string => planList.find((plan) => plan.key === key)?.name || key;
  // Every offer, for the earlier versions of this one and for what can follow it.
  // Read at each opening: with a filter on, the table behind the drawer reads another list.
  const offers = useQuery({ ...offersQuery({}), enabled: open, refetchOnMount: 'always' });
  const rows = rowsOf(offers.data?.offers ?? []);
  const ownRow = rows.find((own) => from.offer && familyOf(own.offer) === familyOf(from.offer));
  const nameOfNext = (family: string): string => {
    const next = rows.find((other) => familyOf(other.offer) === family);
    return next ? nameOf(next.offer, planList) : t('trialsPage.unknownOffer');
  };
  /** The question before an offer is published; its promise holds the drawer back. */
  const [asked, setAsked] = useState<Asked | null>(null);
  /** The earlier version that is to be offered again; kept while its question fades out. */
  const [again, setAgain] = useState<{ version: TrialOffer; open: boolean } | null>(null);

  /** A save got no answer: it may be stored all the same, so an untouched form is sent again. */
  const unsure = useRef(false);
  /** The first save of a new offer: what was sent, and the ids of what was there before it. */
  const first = useRef<{ sent: TrialOfferSaveInput; ids: Set<string> } | null>(null);
  const sameStaff = useSameStaff(open);

  const save = useMutation({
    mutationFn: async (input: TrialOfferSaveInput) => {
      await sameStaff();
      if (input.id !== undefined) return api.trials.offers.save(input);
      if (!unsure.current) {
        const there = offers.data?.offers.map((o) => o.id);
        first.current = there ? { sent: input, ids: new Set(there) } : null;
      }
      const made = unsure.current ? await madeBefore(input) : undefined;
      return api.trials.offers.save(
        made ? { ...input, id: made.id, expectedVersion: made.version } : input,
      );
    },
    onMutate: sameSession,
    onSuccess: (saved, input, isMine) => {
      if (isMine()) storeOffer(queryClient, saved);
      const said = { draft: 'savedDraft', active: 'published', ended: 'saved', as: 'saved' };
      onSaved(t(`trialsPage.${said[input.status ?? 'as']}`, { who: whoIs(saved, planList) }));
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
      const newest = rowsOf(answer?.offers ?? []).find(({ versions }) =>
        versions.some((version) => version.id === input.id),
      )?.offer;
      if (!newest) return;
      storeOffer(queryClient, newest);
      const next = openedWith(newest);
      // Nothing is typed while a save runs: these are the values that were sent.
      const merged = afterStale(values, from.values, newest, mine);
      setValues(merged.values);
      setMine(merged.mine);
      if (merged.priceGone) setPlanChanged(true);
      setTheirs((last) => [...last, ...changedFields(next.values, from.values)]);
      setFrom(next);
      unsure.current = false;
      setNewestHere(merged.fixed ? 'published' : 'changed');
    },
  });

  /**
   * The new offer the first save stored without an answer that came back: this person's own, for whom
   * and for what that save named, and not there before. It is changed then, and no second one is made.
   * Anybody else's is left alone: the save is sent as it is, and the server refuses it where it must.
   * When the list cannot be read the save fails as well, and can be tried again.
   */
  async function madeBefore(input: TrialOfferSaveInput): Promise<TrialOffer | undefined> {
    if (!first.current) return undefined;
    const { sent, ids } = first.current;
    const [now, me] = await Promise.all([
      queryClient.fetchQuery({ ...offersQuery({}), staleTime: 0 }),
      queryClient.fetchQuery(meQuery()),
    ]);
    return now.offers.find(
      (o) =>
        !ids.has(o.id) &&
        o.createdBy === me.staffId &&
        isFor(o, sent) &&
        // A published one is fixed: for somebody or something else this is another offer.
        (o.status === 'draft' || (o.status === 'active' && isFor(o, input))),
    );
  }

  /** A refusal is shown by `onError`; the promise only says when it is over. */
  const send = (input: TrialOfferSaveInput) => save.mutateAsync(input).then(noop, noop);
  /** `status`: kept as a draft or published; absent for an offer that is published already. */
  const submit = (status?: 'draft' | 'active'): Promise<unknown> | undefined => {
    setNewestHere(null);
    const { input, codes } = readValues(values, from);
    if (until.current?.validity?.badInput) codes.validUntil = 'invalid_date';
    if (Object.keys(codes).length > 0) {
      const fields = Object.entries(codes).map(([f, code]) => [f, issueKeys(NS, code, f)]);
      setIssues({ fields: Object.fromEntries(fields), problem: ['pageParts.issue.check'] });
      return undefined;
    }
    // `mine`: typed before a `stale`; also where it equalled the newest it is still what is wanted.
    const same = mine.length === 0 && changedFields(values, from.values).length === 0;
    // An old offer without the guards is still sent untouched: the save fills them in. Publishing
    // is a change by itself.
    const whole = !unsure.current && missingGuards(values.limits).length === 0;
    if (offer && same && whole && status !== 'active') {
      setIssues({ fields: {}, problem: issueKeys(NS, 'nothing') });
      return undefined;
    }
    setIssues(NO_ISSUES);
    if (status === undefined) return send(input);
    if (status === 'draft') return send({ ...input, status });
    return new Promise<void>((done) => setAsked({ input: { ...input, status }, done }));
  };
  const answered = () => {
    setAsked(null);
    asked?.done();
  };

  const set = <K extends Name>(field: K, value: OfferValues[K]) =>
    setValues((last) => ({ ...last, [field]: value }));
  /** A price of a plan, or with another plan that one's own: a price of the plan before is never sent. */
  const setPrice = (change: { priceId: string; planKey?: string }) => {
    setPlanChanged(
      change.planKey !== undefined && (planChanged || values.priceId !== change.priceId),
    );
    setValues((last) => ({ ...last, ...change }));
    // What was said of the price before says nothing of this one.
    setIssues(({ fields: { priceId: _gone, ...fields }, ...rest }) => ({ ...rest, fields }));
  };
  const errorOf = (field: string): string | undefined => {
    const keys = issues.fields[field];
    return keys ? t(keys) : undefined;
  };
  /** The newest saved value of a field that both have changed, in words. */
  const newestOf = (field: Name): string | undefined => {
    if (![field, ...fieldsUnder(field)].some((one) => theirs.includes(one))) return undefined;
    // Theirs is the other answer of the choice above it: that one says so, with what stands under it.
    const choice = choiceOf(field);
    if (choice && values[choice] !== from.values[choice]) return undefined;
    if (JSON.stringify(values[field]) === JSON.stringify(from.values[field])) return undefined;
    return t('pageParts.newest', { value: inWords(field) || t('pageParts.nothing') });
  };
  const inWords = (field: Name): string => {
    const value = from.values[field] ?? '';
    if (typeof value === 'boolean') {
      const answer = t(`trialsPage.${ANSWERS[field]?.[value ? 0 : 1]}`);
      const below = field === 'noEnd' ? 'days' : field === 'allKinds' ? 'recordTypes' : null;
      return value || !below ? answer : `${answer}: ${inWords(below)}`;
    }
    if (Array.isArray(value)) return value.join(', ');
    if (typeof value === 'object') {
      return Object.entries(value)
        .map(([key, amount]) => `${limitName(t, key)}: ${amount}`)
        .join(', ');
    }
    if (field === 'scope') return t(`trialsPage.scopeValue.${value}`);
    if (field === 'planKey') return planName(value);
    if (field === 'priceId') {
      return from.offer?.price ? price(from.offer.price) : t('trialsPage.price.plans');
    }
    if (field === 'nextFamily') return value ? nameOfNext(value) : t('trialsPage.noNext');
    return field === 'validUntil' ? value.replace('T', ' ') : value;
  };
  const row = (
    field: Name,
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
    field: 'code' | 'email' | 'days' | 'perPerson' | 'maxUses',
    help: string,
    { numeric = false, required = false, disabled = false } = {},
  ) =>
    row(field, t(`trialsPage.field.${field}`), help, required, (control) => (
      <Input
        {...control}
        type={field === 'email' ? 'email' : 'text'}
        autoComplete="off"
        autoCapitalize="none"
        inputMode={numeric ? 'numeric' : undefined}
        disabled={disabled}
        value={values[field]}
        onChange={(event) => set(field, event.target.value)}
      />
    ));

  // Only an active plan can be chosen; the chosen one stays, also while the list is not there.
  const offered = planList.filter(
    (plan) => plan.status === 'active' || plan.key === values.planKey,
  );
  const gone = values.planKey !== '' && !offered.some((plan) => plan.key === values.planKey);
  // The same for the offer that follows.
  const following = nextOffers(rows, from.offer);
  const goneNext =
    values.nextFamily !== '' && !following.some((next) => familyOf(next) === values.nextFamily);
  const fixed = isPublished(from.offer);
  const readOnly = !canWrite
    ? t('trialsPage.readOnly')
    : from.offer?.status === 'ended'
      ? t('trialsPage.endedReadOnly')
      : undefined;
  const dirty = changedFields(values, from.values).length > 0;
  const length = values.noEnd ? 'none' : 'days';

  return (
    <>
      <FormDrawer
        open={open}
        title={t(
          offer === null
            ? 'trialsPage.create'
            : readOnly
              ? 'trialsPage.viewTitle'
              : 'trialsPage.changeTitle',
        )}
        dirty={dirty}
        busy={save.isPending}
        readOnly={readOnly}
        submit={fixed ? undefined : t('trialsPage.saveDraft')}
        second={
          fixed ? undefined : { label: t('trialsPage.publish'), onSubmit: () => submit('active') }
        }
        note={!readOnly && makesVersion(values, from) ? t('trialsPage.newVersion') : ''}
        onSubmit={() => submit(fixed ? undefined : 'draft')}
        onClose={onClose}
        problem={
          issues.problem ? (
            <>
              <ProblemText issue={issues} />
              {newestHere && !readOnly ? (
                <>
                  {newestHere === 'published' ? (
                    <p className="m-0">{t('trialsPage.publishedMeanwhile')}</p>
                  ) : null}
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
                      setPlanChanged(false);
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
        <fieldset className="flex min-w-0 flex-col gap-1" disabled={fixed}>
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
          {fixed ? (
            <p className="m-0 text-[13px] text-muted-foreground">{t('trialsPage.scopeFixed')}</p>
          ) : null}
        </fieldset>
        {values.scope === 'campaign'
          ? text('code', t(fixed ? 'trialsPage.codeFixed' : 'trialsPage.codeHelp'), {
              required: !fixed,
              disabled: fixed,
            })
          : null}
        {values.scope === 'prospect'
          ? text('email', t(fixed ? 'trialsPage.emailFixed' : 'trialsPage.emailHelp'), {
              required: !fixed,
              disabled: fixed,
            })
          : null}
        {row(
          'planKey',
          t('trialsPage.plan'),
          fixed
            ? t('trialsPage.planFixed')
            : plans.isError
              ? t('trialsPage.plansFailed')
              : undefined,
          !fixed,
          (control) => (
            <select
              {...control}
              disabled={fixed}
              className={SELECT}
              value={values.planKey}
              onChange={(event) => setPrice({ planKey: event.target.value, priceId: '' })}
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
        <OfferPriceField
          open={open}
          planKey={values.planKey}
          value={values.priceId}
          own={from.offer?.price}
          planChanged={planChanged}
          newest={newestOf('priceId')}
          error={errorOf('priceId')}
          onChange={(priceId) => setPrice({ priceId })}
        />
        <Group
          id="offer-length"
          label={t('trialsPage.length')}
          help={newestOf('noEnd')}
          error={values.noEnd ? errorOf('days') : undefined}
        >
          <Choices
            name="offer-length"
            value={length}
            options={[
              { value: 'days', label: t('trialsPage.endsAfter') },
              { value: 'none', label: t('trialsPage.noEndShort') },
            ]}
            onChange={(value) => set('noEnd', value === 'none')}
          />
        </Group>
        {values.noEnd
          ? text('perPerson', t('trialsPage.perPersonHelp'), { numeric: true, required: true })
          : text('days', t('trialsPage.daysHelp'), { numeric: true, required: true })}
        {values.noEnd ? null : (
          <div className="flex flex-col gap-1">
            <ChoiceRow
              control={
                <Checkbox
                  id="offer-cardRequired"
                  aria-labelledby="offer-cardRequired-label"
                  aria-describedby={
                    newestOf('cardRequired') ? 'offer-cardRequired-help' : undefined
                  }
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
        )}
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
        <RecordKinds
          all={values.allKinds}
          keys={values.recordTypes}
          typed={values.newKind}
          newest={newestOf('allKinds') ?? newestOf('recordTypes')}
          error={errorOf('recordTypes')}
          onChange={(change) => setValues((last) => ({ ...last, ...change }))}
        />
        {values.noEnd
          ? null
          : row(
              'nextFamily',
              t('trialsPage.field.nextFamily'),
              t(offers.isError ? 'trialsPage.offersFailed' : 'trialsPage.nextHelp'),
              false,
              (control) => (
                <select
                  {...control}
                  className={SELECT}
                  value={values.nextFamily}
                  onChange={(event) => set('nextFamily', event.target.value)}
                >
                  <option value="">{t('trialsPage.noNext')}</option>
                  {goneNext ? (
                    <option value={values.nextFamily}>{nameOfNext(values.nextFamily)}</option>
                  ) : null}
                  {following.map((next) => (
                    <option key={familyOf(next)} value={familyOf(next)}>
                      {nameOf(next, planList)}
                    </option>
                  ))}
                </select>
              ),
            )}
        {WORDS.flatMap((field) =>
          languagesOf(values).map((tag) => {
            const name = `${field}_${tag}` as const;
            const Control = field === 'title' ? Input : Textarea;
            const language = languageName(i18n.language, tag);
            return (
              <div key={name}>
                {row(
                  name,
                  t(`trialsPage.field.${field}`, { language }),
                  t(`trialsPage.${field}Help`),
                  false,
                  (control) => (
                    <Control
                      {...control}
                      lang={tag}
                      autoComplete="off"
                      value={values[name] ?? ''}
                      onChange={(event: { target: { value: string } }) =>
                        set(name, event.target.value)
                      }
                    />
                  ),
                )}
              </div>
            );
          }),
        )}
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
        {ownRow ? <VersionFigures row={ownRow} /> : null}
        {ownRow ? (
          <EarlierVersions
            row={ownRow}
            nameOfNext={nameOfNext}
            blocked={dirty}
            onReoffer={readOnly ? undefined : (version) => setAgain({ version, open: true })}
          />
        ) : offer && offers.isError ? (
          <p data-slot="versions-failed" className="m-0 text-[13px] text-muted-foreground">
            {t('trialsPage.versionsFailed')}
          </p>
        ) : null}
      </FormDrawer>
      <ConfirmDialog
        open={asked !== null}
        title={t('trialsPage.publishTitle')}
        text={t('trialsPage.publishText')}
        confirm={t('trialsPage.publish')}
        busy={save.isPending}
        onConfirm={() => (asked ? send(asked.input).then(answered) : Promise.resolve())}
        onClose={answered}
      />
      {again ? (
        <ReofferQuestion
          key={again.version.id}
          open={again.open}
          version={again.version}
          onClose={() => setAgain((last) => (last ? { ...last, open: false } : null))}
          onDone={(saved) => {
            setAgain((last) => (last ? { ...last, open: false } : null));
            onSaved(t('trialsPage.reoffered', { who: whoIs(saved, planList) }));
          }}
        />
      ) : null}
    </>
  );
}

/** What is saved once the question is answered, and the end of the promise the drawer waits for. */
type Asked = { input: TrialOfferSaveInput; done: () => void };

/** The words for both answers of a field that is a choice of two: when it holds, and when not. */
const ANSWERS: Partial<Record<Name, [string, string]>> = {
  noEnd: ['noEndShort', 'endsAfter'],
  cardRequired: ['cardNeeded', 'noCard'],
  allKinds: ['allKinds', 'someKinds'],
};

/** The name of a language; its tag when the browser refuses it (the server takes more tags). */
function languageName(language: string, tag: string): string {
  try {
    return new Intl.DisplayNames([language], { type: 'language' }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}

/** The question before an earlier version is offered again. */
function ReofferQuestion({
  open,
  version,
  onClose,
  onDone,
}: {
  open: boolean;
  version: TrialOffer;
  onClose: () => void;
  onDone: (saved: TrialOffer) => void;
}) {
  const { t, i18n } = useTranslation('admin');
  const queryClient = useQueryClient();
  const sameStaff = useSameStaff(open);
  const reoffer = useMutation({
    mutationFn: async () => {
      await sameStaff();
      return api.trials.offers.reoffer({ id: version.id });
    },
    onMutate: sameSession,
    onSuccess: (saved, _input, isMine) => {
      if (isMine()) storeOffer(queryClient, saved);
      onDone(saved);
    },
    onError: (error) => {
      // Somebody else changed the offer: what stands behind the question is read again.
      if (conflictReason(error) === 'stale') {
        void queryClient.invalidateQueries({ queryKey: OFFERS });
      }
    },
  });
  const problem = !reoffer.isError
    ? null
    : conflictReason(reoffer.error) === 'stale'
      ? 'trialsPage.reofferStale'
      : issueText(NS, reoffer.error, []).problem;
  const date = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'medium',
  }).format(new Date(version.createdAt));
  return (
    <ConfirmDialog
      open={open}
      title={t('trialsPage.reofferTitle')}
      text={t('trialsPage.reofferText', { date })}
      confirm={t('trialsPage.reoffer')}
      busy={reoffer.isPending}
      problem={problem ? t(problem) : undefined}
      onConfirm={() => reoffer.mutateAsync().then(noop, noop)}
      onClose={onClose}
    />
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
  return (
    <Group id="offer-featuresOff" label={t('trialsPage.featuresOff')} help={newest} error={error}>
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
    </Group>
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

/** Whether a stored offer is for whom and for what the input names; codes and addresses are stored in lower case. */
function isFor(offer: TrialOffer, input: TrialOfferSaveInput): boolean {
  const stored = (text: string | null | undefined) => text?.trim().toLowerCase() ?? '';
  return (
    offer.scope === input.scope &&
    offer.planKey === input.planKey &&
    stored(offer.code) === stored(input.code) &&
    stored(offer.email) === stored(input.email)
  );
}

/** The fields the form draws for these values: a refusal of anything else is said at its top. */
function drawn(input: TrialOfferSaveInput): string[] {
  return [
    ...(input.scope === 'campaign' ? ['code'] : []),
    ...(input.scope === 'prospect' ? ['email'] : []),
    ...(input.days === null ? ['perPerson'] : ['nextFamily']),
    'planKey',
    'priceId',
    'days',
    'featuresOff',
    'recordTypes',
    'maxUses',
    'validUntil',
    ...Object.keys(input.limits ?? {}).map(limitField),
    ...WORDS.flatMap((field) => Object.keys(input[field] ?? {}).map((tag) => `${field}_${tag}`)),
  ];
}

/** The error with `limits.<key>` as the path of that limit's field, and `title.<tag>` likewise. */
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
          : { ...issue, path: issue.path.replace(/^(title|description)\./, '$1_') },
      ),
    },
  };
}
