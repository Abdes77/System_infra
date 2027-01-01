// The billing user's choice of plan and seats on `/billing` (TUI08, QU08.9), only with
// `billing.self_service`. What is offered follows the answer of `billing.plans`: with a current
// subscription "See what changes" and a confirm step; without one "Continue to payment", which the
// page sends the same way as "Add payment". Nothing is changed before the confirm step; "Confirm"
// first reads whether the workspace and the price are still those of the preview, and gets new
// figures when they are not. After an answer that got lost the state is read again before a new try
// is offered.
import { useTranslation } from '@erp/i18n';
import { Button, Input, Label } from '@erp/ui';
import { type UseQueryResult, useMutation } from '@tanstack/react-query';
import { type FormEvent, type RefObject, useEffect, useRef, useState } from 'react';
import { api, errorCode, meQuery, queryClient } from '../../api';
import { ownWork } from '../../own-api';
import { billingStatusQuery } from './billing';
import { ConfirmChange, type Preview, type Step, type Terms } from './confirm-change';
import {
  lacksFeatures,
  mayChoose,
  mayChooseAny,
  PlanCards,
  type Plans,
  planNameOf,
  type ToPay,
  ToPayLines,
} from './plan-cards';
import { type BillingProblem, billingProblem } from './problems';

const askPlans = async (): Promise<Plans> => {
  try {
    return await api.billing.plans();
  } catch (error) {
    // `billing.self_service` was switched off meanwhile: the page then says how to change the plan.
    if (errorCode(error) === 'NOT_FOUND') {
      void queryClient.invalidateQueries({ queryKey: meQuery().queryKey });
    }
    throw error;
  }
};

export const billingPlansQuery = () => ({
  queryKey: ['billing-plans'] as const,
  queryFn: askPlans,
});

/** What the figures of a preview rest on: plan and seats before it, the price of the plan after. */
const basisOf = (plans: Plans, planKey: string): string =>
  JSON.stringify([
    plans.current.planKey,
    plans.current.seats,
    plans.plans.find((plan) => plan.key === planKey)?.price ?? null,
  ]);

/** The workspace has exactly this plan and these seats. */
const has = (plans: Plans, terms: Terms | undefined): boolean =>
  plans.current.planKey === terms?.planKey && plans.current.seats === terms.seats;

const SEATS_MAX = 100_000;
/** The refusals that are about the number typed in the seats field. */
const SEAT_PROBLEMS = new Set(['problems.seatsOutOfRange', 'problems.seatLimit']);
/**
 * The answers that say that nothing was changed; after any other the state is read again. Only
 * `changed_meanwhile` does not say so: `send` reads the state for it.
 */
const REFUSED = new Set(['VALIDATION', 'SEAT_LIMIT', 'FORBIDDEN', 'NOT_FOUND', 'RATE_LIMITED']);

type Outcome = 'done' | 'checking' | 'notShown' | 'unknown';

export function ChangePlan({
  userId,
  plans,
  features,
  usedSeats,
  paysNow,
  paying,
  payProblem,
  toPay,
  lesser,
  onPay,
  onEdit,
  seatsField,
  heading,
}: {
  /** Whoever confirms here. */
  userId: string;
  plans: UseQueryResult<Plans>;
  /** What the workspace can use now, for a plan that is not in the list. */
  features: readonly string[];
  usedSeats: number;
  /** A running trial ends with the payment. */
  paysNow: boolean;
  /** A payment page is being asked for, or the browser is on its way to it. */
  paying: boolean;
  payProblem: BillingProblem | undefined;
  /** What paying for the plan of the workspace costs, while nothing is paid for. */
  toPay: ToPay | undefined;
  /** The page's main action is elsewhere: the button here is not filled. */
  lesser: boolean;
  onPay: (planKey: string, seats: number) => void;
  /** The form changed: what was said about its old content goes. */
  onEdit: () => void;
  seatsField: RefObject<HTMLInputElement | null>;
  heading: RefObject<HTMLHeadingElement | null>;
}) {
  const { t } = useTranslation('billing');
  // Of the person who opened the form: nothing is asked, sent or kept once somebody else is signed in.
  const [work] = useState(ownWork);
  // Untouched fields follow the server.
  const [picked, setPicked] = useState<string>();
  const [typed, setTyped] = useState<string>();
  const [problem, setProblem] = useState<BillingProblem>();
  const [note, setNote] = useState<'choose' | 'empty' | 'unchanged'>();
  const [step, setStep] = useState<Step>();
  const [outcome, setOutcome] = useState<Outcome>();
  /** From "Confirm" until its answer, or the state after a lost one, is known. */
  const [working, setWorking] = useState(false);
  const seeButton = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<'see' | 'seats'>('see');
  /** One call at a time: set in the same moment as the call, before the page is drawn again. */
  const sending = useRef(false);
  /** An answer for an older content of the form is dropped. */
  const version = useRef(0);
  const sent = useRef<Terms>(undefined);
  const retried = useRef(false);
  /** False once the user has left: nothing more is sent. */
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  /** The plans asked for now: never the answer of a question that was already on its way. */
  const readPlans = async (): Promise<Plans> => {
    const now = await work.ask(askPlans);
    work.cache.setQueryData<Plans>(billingPlansQuery().queryKey, now);
    return now;
  };

  // `always`: without a connection a call fails now and is said. By default TanStack Query would keep
  // it, and send it, a charge too, whenever the connection is back.
  const preview = useMutation({
    networkMode: 'always',
    mutationFn: (terms: Terms) => work.api.billing.preview(terms),
  });
  const change = useMutation({
    networkMode: 'always',
    mutationFn: (request: Terms & Pick<Preview, 'prorationDate' | 'dueNow' | 'price'>) =>
      work.api.billing.change(request),
    // Also when the user has left the page: what is kept of the workspace is old now.
    onSuccess: (answer) => {
      work.cache.setQueryData<Plans>(billingPlansQuery().queryKey, (old) =>
        old ? { ...old, current: { ...old.current, ...answer } } : old,
      );
      void work.cache.invalidateQueries({ queryKey: billingPlansQuery().queryKey });
      void work.cache.invalidateQueries({ queryKey: billingStatusQuery().queryKey });
    },
  });

  const data = plans.data;
  // After "Try again" worked its button is gone: the focus goes to the heading.
  const loaded = data !== undefined;
  useEffect(() => {
    if (!retried.current || !loaded) return;
    retried.current = false;
    const active = document.activeElement;
    if (!active?.isConnected || active === document.body) heading.current?.focus();
  }, [loaded, heading]);
  // A change that did not show at first shows now.
  useEffect(() => {
    if (outcome !== 'notShown' && outcome !== 'unknown') return;
    if (!data || !has(data, sent.current)) return;
    setPicked(undefined);
    setTyped(undefined);
    setOutcome('done');
  }, [outcome, data]);

  const title = (
    <h2 ref={heading} id="billing-change-title" tabIndex={-1} className="m-0 text-base font-bold">
      {t('change.title')}
    </h2>
  );

  if (!data) {
    // The error stays while it is asked again, so that the button keeps the focus.
    const failed = plans.isError || plans.errorUpdateCount > 0;
    const denied = errorCode(plans.error) === 'FORBIDDEN';
    return (
      <div data-slot="billing-change" className="flex w-full flex-col items-start gap-2">
        {title}
        {failed ? (
          <>
            <p role="alert" className="m-0 text-sm text-destructive">
              {t(denied ? 'problems.notAllowed' : 'change.loadFailed')}
            </p>
            {denied ? null : (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  retried.current = true;
                  void plans.refetch();
                }}
              >
                {t('page.tryAgain')}
              </Button>
            )}
          </>
        ) : (
          <p role="status" className="m-0 text-sm text-muted-foreground">
            {t('change.loading')}
          </p>
        )}
      </div>
    );
  }

  const { current } = data;
  const subscribed = current.seats !== null;
  // A picked plan that left the list is not replaced by another one: the user chooses again.
  const wanted = picked ?? current.planKey;
  const chosen = mayChoose(data, wanted) ? wanted : undefined;
  // Only of the workspace's own plan does the server say what paying costs.
  const costs = !subscribed && chosen === current.planKey ? toPay : undefined;
  // The plan's smallest number can be above the number of users.
  const seats = typed ?? String(current.seats ?? costs?.seats ?? Math.max(usedSeats, 1));
  // Another plan than one whose price is kept: that price ends with it.
  const keptEnds =
    chosen !== undefined &&
    chosen !== current.planKey &&
    data.plans.some((plan) => plan.key === current.planKey && plan.held);
  const describedBy = [
    !subscribed && paysNow ? 'billing-pays-now' : '',
    keptEnds ? 'billing-kept-ends' : '',
    costs ? 'billing-to-pay' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const unsure = outcome === 'checking' || outcome === 'unknown';
  const busy = paying || working || preview.isPending || outcome === 'checking';
  const said = problem ?? (subscribed ? undefined : payProblem);
  const seatsWrong = said !== undefined && SEAT_PROBLEMS.has(said.key);

  const edit = () => {
    setProblem(undefined);
    setNote(undefined);
    onEdit();
    if (unsure) return;
    setOutcome(undefined);
    version.current += 1;
    sending.current = false;
    preview.reset();
  };

  /** A refusal: said in words, the focus on what it is about, and the state read again. */
  const refuse = (error: unknown) => {
    const next = billingProblem(error);
    setProblem(next);
    returnTo.current = SEAT_PROBLEMS.has(next.key) ? 'seats' : 'see';
    if (next.key !== 'problems.seatsOutOfRange') void plans.refetch();
  };
  const focusBack = () => {
    (returnTo.current === 'seats' ? seatsField : seeButton).current?.focus();
  };

  const readAgain = async () => {
    sending.current = true;
    setOutcome('checking');
    try {
      const arrived = has(await readPlans(), sent.current);
      if (arrived) {
        setPicked(undefined);
        setTyped(undefined);
      }
      setOutcome(arrived ? 'done' : 'notShown');
      void work.cache.invalidateQueries({ queryKey: billingStatusQuery().queryKey });
    } catch {
      setOutcome('unknown');
    } finally {
      sending.current = false;
    }
  };

  const stepOf = (terms: Terms, from: Plans, answer: Preview, renewed: Step['renewed']): Step => ({
    terms,
    preview: answer,
    before: { plan: planNameOf(from, from.current.planKey), seats: from.current.seats ?? 0 },
    after: { plan: planNameOf(from, terms.planKey) },
    basis: basisOf(from, terms.planKey),
    lacks: lacksFeatures(from, terms.planKey, features),
    renewed,
  });

  const see = (terms: Terms) => {
    const asked = version.current;
    sending.current = true;
    preview.mutate(terms, {
      onSuccess: (answer) => {
        if (asked !== version.current) return;
        sending.current = false;
        returnTo.current = 'see';
        setStep(stepOf(terms, data, answer, false));
      },
      onError: (error) => {
        if (asked !== version.current) return;
        sending.current = false;
        refuse(error);
        if (SEAT_PROBLEMS.has(billingProblem(error).key)) seatsField.current?.focus();
      },
    });
  };

  /** New figures for the same terms, from the workspace as it is now; the user confirms again. */
  const renew = async (
    terms: Terms,
    now: Plans,
    why: Exclude<Step['renewed'], false> = 'newFigures',
  ) => {
    if (!alive.current) return;
    returnTo.current = 'see';
    if (has(now, terms)) {
      setNote('unchanged');
      return setStep(undefined);
    }
    if (now.current.seats === null || !mayChoose(now, terms.planKey)) {
      const ended = why === 'changedMeanwhile' ? why : 'noSubscription';
      const gone = now.current.seats === null ? ended : 'planNotAvailable';
      setProblem({ key: `problems.${gone}` });
      return setStep(undefined);
    }
    const answer = await preview.mutateAsync(terms);
    if (alive.current) setStep(stepOf(terms, now, answer, why));
  };

  /** Sends the change of `shown`. It throws only what says that nothing was changed. */
  const send = async (shown: Step) => {
    const { terms } = shown;
    // The figures hold only for the workspace and the price they were made for: another tab, or
    // staff, may have changed them since.
    const now = await readPlans();
    // Another tab may have signed somebody else in: the confirmation was not theirs. Asked last, so
    // that nothing slow lies between this answer and the change (the server takes the change from the
    // billing user only).
    const me = await work.api.me.get();
    if (!alive.current) return;
    if (me.user.id !== userId) {
      setStep(undefined);
      // The page then becomes that of the user who is signed in.
      void work.cache.invalidateQueries({ queryKey: billingStatusQuery().queryKey });
      return void work.cache.invalidateQueries({ queryKey: meQuery().queryKey });
    }
    if (basisOf(now, terms.planKey) !== shown.basis) return renew(terms, now);
    sent.current = terms;
    try {
      // The amount the customer agreed to, as the server sent it: nothing else is charged.
      // What was shown goes back and is compared: nothing is changed at another price or amount.
      const { prorationDate, dueNow, price } = shown.preview;
      await change.mutateAsync({ ...terms, prorationDate, dueNow, ...(price ? { price } : {}) });
    } catch (error) {
      if (!alive.current) return;
      const { key } = billingProblem(error);
      if (key === 'problems.previewExpired') return renew(terms, await readPlans());
      if (key === 'problems.amountChanged') {
        return renew(terms, await readPlans(), 'amountChanged');
      }
      if (key === 'problems.changedMeanwhile') {
        // The state of the payment may be another one too.
        void work.cache.invalidateQueries({ queryKey: billingStatusQuery().queryKey });
        try {
          return await renew(terms, await readPlans(), 'changedMeanwhile');
        } catch {
          // Said as it is, not why there are no figures: that could say that nothing was changed.
          throw error;
        }
      }
      if (REFUSED.has(errorCode(error) ?? '')) throw error;
      returnTo.current = 'see';
      setStep(undefined);
      return readAgain();
    }
    setPicked(undefined);
    setTyped(undefined);
    setStep(undefined);
    setOutcome('done');
  };

  const confirm = async () => {
    if (!step || sending.current) return;
    sending.current = true;
    setWorking(true);
    setStep({ ...step, renewed: false });
    try {
      await send(step);
    } catch (error) {
      if (alive.current) {
        refuse(error);
        setStep(undefined);
      }
    } finally {
      sending.current = false;
      setWorking(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (sending.current || busy) return;
    if (outcome === 'unknown') return void readAgain();
    setProblem(undefined);
    setNote(undefined);
    setOutcome(undefined);
    if (!chosen) return setNote(mayChooseAny(data) ? 'choose' : 'empty');
    const count = Number(seats);
    if (!Number.isInteger(count) || count < 1 || count > SEATS_MAX) {
      setProblem({ key: 'problems.seatsOutOfRange' });
      seatsField.current?.focus();
      return;
    }
    if (!subscribed) return onPay(chosen, count);
    if (chosen === current.planKey && count === current.seats) return setNote('unchanged');
    see({ planKey: chosen, seats: count });
  };

  // Without the costs there is nothing to confirm: the same button asks once more.
  const uncosted = problem?.key === 'problems.previewUnavailable';
  const button =
    outcome === 'unknown'
      ? 'change.readAgain'
      : !subscribed
        ? 'page.continue'
        : uncosted
          ? 'page.tryAgain'
          : 'change.see';
  return (
    <div data-slot="billing-change" className="flex w-full flex-col items-start gap-2">
      {title}
      {data.plans.length === 0 ? (
        <p className="m-0 text-sm">{t('change.empty')}</p>
      ) : (
        <form
          noValidate
          aria-labelledby="billing-change-title"
          onSubmit={submit}
          className="flex w-full flex-col items-start gap-3"
        >
          <PlanCards
            plans={data}
            chosen={chosen}
            onChoose={(planKey) => {
              if (paying) return;
              setPicked(planKey);
              edit();
            }}
          />
          <div className="flex flex-col items-start gap-2">
            <Label htmlFor="billing-seats">{t('page.seatsField')}</Label>
            <Input
              ref={seatsField}
              id="billing-seats"
              type="number"
              inputMode="numeric"
              min={1}
              max={SEATS_MAX}
              className="w-32"
              value={seats}
              // The payment page that is being asked for has the number as it was sent.
              readOnly={paying}
              aria-invalid={seatsWrong || undefined}
              aria-describedby={said ? 'billing-seats-problem' : undefined}
              onChange={(event) => {
                if (paying) return;
                setTyped(event.target.value);
                edit();
              }}
            />
          </div>
          {said ? (
            <p id="billing-seats-problem" role="alert" className="m-0 text-sm text-destructive">
              {t(said.key, { ...said.values })}
            </p>
          ) : null}
          {!subscribed && paysNow ? (
            <p id="billing-pays-now" className="m-0 text-sm">
              {t('page.paysNow')}
            </p>
          ) : null}
          {!subscribed && chosen && lacksFeatures(data, chosen, features) ? (
            <p data-slot="plan-lacks" className="m-0 text-sm">
              {t('change.lacks')}
            </p>
          ) : null}
          {keptEnds ? (
            <p id="billing-kept-ends" className="m-0 text-sm">
              {t('change.keptEnds')}
            </p>
          ) : null}
          {costs ? <ToPayLines id="billing-to-pay" toPay={costs} seats={Number(seats)} /> : null}
          <Button
            ref={seeButton}
            type="submit"
            variant={lesser ? 'outline' : 'default'}
            className="aria-disabled:opacity-50"
            aria-disabled={busy || undefined}
            aria-describedby={describedBy || undefined}
          >
            {t(button)}
          </Button>
        </form>
      )}
      <p role="status" className="m-0 text-sm">
        {note
          ? t(`change.${note}`)
          : preview.isPending && !step
            ? t('change.looking')
            : outcome === 'done' || outcome === 'checking'
              ? t(`change.${outcome}`)
              : ''}
      </p>
      {outcome === 'notShown' || outcome === 'unknown' ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t(`change.${outcome}`)}
        </p>
      ) : null}
      <ConfirmChange
        step={step}
        busy={working}
        onConfirm={() => void confirm()}
        onClose={() => {
          returnTo.current = 'see';
          setStep(undefined);
        }}
        onClosed={focusBack}
      />
    </div>
  );
}
