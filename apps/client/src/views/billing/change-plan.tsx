// The billing user's choice of plan and seats on `/billing` (TUI08, QU08.9), only with
// `billing.self_service`. What is offered follows the answer of `billing.plans`: with a current
// subscription "See what changes" and a confirm step; without one "Continue to payment", which the
// page sends the same way as "Add payment". Nothing is changed before the confirm step, and after
// an answer that got lost the state is read again before a new try is offered.
import { useTranslation } from '@erp/i18n';
import { Button, Input, Label } from '@erp/ui';
import { type UseQueryResult, useMutation } from '@tanstack/react-query';
import { type FormEvent, type RefObject, useEffect, useRef, useState } from 'react';
import { api, errorCode, queryClient } from '../../api';
import { billingStatusQuery } from './billing';
import { ConfirmChange, type Step, type Terms } from './confirm-change';
import { mayChoose, PlanCards, type Plans, planNameOf } from './plan-cards';
import { type BillingProblem, billingProblem } from './problems';

export const billingPlansQuery = () => ({
  queryKey: ['billing-plans'] as const,
  queryFn: () => api.billing.plans(),
});

const SEATS_MAX = 100_000;
/** The refusals that are about the number typed in the seats field. */
const SEAT_PROBLEMS = new Set(['problems.seatsOutOfRange', 'problems.seatLimit']);
/** The answers that say that nothing was changed; after any other the state is read again. */
const REFUSED = new Set(['VALIDATION', 'SEAT_LIMIT', 'FORBIDDEN', 'NOT_FOUND', 'RATE_LIMITED']);

type Outcome = 'done' | 'checking' | 'notShown' | 'unknown';

export function ChangePlan({
  plans,
  usedSeats,
  paysNow,
  paying,
  payProblem,
  onPay,
  onEdit,
  seatsField,
  heading,
}: {
  plans: UseQueryResult<Plans>;
  usedSeats: number;
  /** A running trial ends with the payment. */
  paysNow: boolean;
  /** A payment page is being asked for, or the browser is on its way to it. */
  paying: boolean;
  payProblem: BillingProblem | undefined;
  onPay: (planKey: string, seats: number) => void;
  /** The form changed: what was said about its old content goes. */
  onEdit: () => void;
  seatsField: RefObject<HTMLInputElement | null>;
  heading: RefObject<HTMLHeadingElement | null>;
}) {
  const { t } = useTranslation('billing');
  // Untouched fields follow the server.
  const [picked, setPicked] = useState<string>();
  const [typed, setTyped] = useState<string>();
  const [problem, setProblem] = useState<BillingProblem>();
  const [note, setNote] = useState<'choose' | 'unchanged'>();
  const [step, setStep] = useState<Step>();
  const [outcome, setOutcome] = useState<Outcome>();
  const seeButton = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<'see' | 'seats'>('see');
  /** One call at a time: set in the same moment as the call, before the page is drawn again. */
  const sending = useRef(false);
  /** An answer for an older content of the form is dropped. */
  const version = useRef(0);
  const sent = useRef<Terms>(undefined);
  const retried = useRef(false);

  const preview = useMutation({ mutationFn: (terms: Terms) => api.billing.preview(terms) });
  const change = useMutation({
    mutationFn: (request: Terms & { prorationDate: number }) => api.billing.change(request),
    // Also when the user has left the page: what is kept of the workspace is old now.
    onSuccess: (answer) => {
      queryClient.setQueryData<Plans>(billingPlansQuery().queryKey, (old) =>
        old ? { ...old, current: { ...old.current, ...answer } } : old,
      );
      void queryClient.invalidateQueries({ queryKey: billingPlansQuery().queryKey });
      void queryClient.invalidateQueries({ queryKey: billingStatusQuery().queryKey });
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
  const chosen =
    picked && mayChoose(data, picked)
      ? picked
      : mayChoose(data, current.planKey)
        ? current.planKey
        : undefined;
  const seats = typed ?? String(current.seats ?? Math.max(usedSeats, 1));
  const unsure = outcome === 'checking' || outcome === 'unknown';
  const busy = paying || preview.isPending || change.isPending || outcome === 'checking';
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
    const answer = await plans.refetch();
    sending.current = false;
    if (answer.isError || !answer.data) return setOutcome('unknown');
    const now = answer.data.current;
    const arrived = now.planKey === sent.current?.planKey && now.seats === sent.current.seats;
    if (arrived) {
      setPicked(undefined);
      setTyped(undefined);
    }
    setOutcome(arrived ? 'done' : 'notShown');
    void queryClient.invalidateQueries({ queryKey: billingStatusQuery().queryKey });
  };

  const see = (terms: Terms) => {
    const asked = version.current;
    sending.current = true;
    preview.mutate(terms, {
      onSuccess: (answer) => {
        if (asked !== version.current) return;
        sending.current = false;
        returnTo.current = 'see';
        setStep({
          terms,
          preview: answer,
          before: { plan: planNameOf(data, current.planKey), seats: current.seats ?? 0 },
          after: { plan: planNameOf(data, terms.planKey) },
          renewed: false,
        });
      },
      onError: (error) => {
        if (asked !== version.current) return;
        sending.current = false;
        refuse(error);
        if (SEAT_PROBLEMS.has(billingProblem(error).key)) seatsField.current?.focus();
      },
    });
  };

  const confirm = () => {
    if (!step || sending.current) return;
    sending.current = true;
    sent.current = step.terms;
    setStep({ ...step, renewed: false });
    change.mutate(
      { ...step.terms, prorationDate: step.preview.prorationDate },
      {
        onSuccess: () => {
          sending.current = false;
          setPicked(undefined);
          setTyped(undefined);
          setStep(undefined);
          setOutcome('done');
        },
        onError: (error) => {
          if (billingProblem(error).key === 'problems.previewExpired') {
            preview.mutate(step.terms, {
              onSuccess: (answer) => {
                sending.current = false;
                setStep({ ...step, preview: answer, renewed: true });
              },
              onError: (again) => {
                sending.current = false;
                refuse(again);
                setStep(undefined);
              },
            });
            return;
          }
          setStep(undefined);
          if (REFUSED.has(errorCode(error) ?? '')) {
            sending.current = false;
            refuse(error);
          } else {
            returnTo.current = 'see';
            void readAgain();
          }
        },
      },
    );
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (sending.current || busy) return;
    if (outcome === 'unknown') return void readAgain();
    setProblem(undefined);
    setNote(undefined);
    setOutcome(undefined);
    if (!chosen) return setNote('choose');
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

  const button =
    outcome === 'unknown' ? 'change.readAgain' : subscribed ? 'change.see' : 'page.continue';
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
              aria-invalid={seatsWrong || undefined}
              aria-describedby={said ? 'billing-seats-problem' : undefined}
              onChange={(event) => {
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
          <Button
            ref={seeButton}
            type="submit"
            className="aria-disabled:opacity-50"
            aria-disabled={busy || undefined}
            aria-describedby={!subscribed && paysNow ? 'billing-pays-now' : undefined}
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
        busy={change.isPending || (step !== undefined && preview.isPending)}
        onConfirm={confirm}
        onClose={() => {
          returnTo.current = 'see';
          setStep(undefined);
        }}
        onClosed={focusBack}
      />
    </div>
  );
}
