// `/billing`: the plan by its name, the state of the subscription and the trial (TUI08, QU08.9 and
// QU08.10). While the workspace is locked it is the only page that opens (the router redirects
// every other route here). The billing user gets the payment page of the payment service and,
// where there is no payment yet, "Add payment"; with `billing.self_service` the choice of plan and
// seats (`change-plan.tsx`). Everyone else is told whom to ask. No card is asked for here: paying
// happens at an address the server answers with.
import { formatMoney } from '@erp/blocks';
import { text, useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button, Input, Label } from '@erp/ui';
import { QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { type api, errorCode, meQuery, queryClient } from '../../api';
import { allowedAddress, goTo } from '../../outgoing';
import { ownWork } from '../../own-api';
import { cachedMe } from '../../page-data';
import { PlanPage } from '../plan-pages/parts';
import { billingStatusQuery } from './billing';
import { billingPlansQuery, ChangePlan } from './change-plan';
import { cancelledOf, endableOf, endedOf } from './end-state';
import { CHECK_AFTER_MS, forgetTerms, keepTerms, readTerms, type Terms } from './kept';
import { missingLines } from './left-out';
import { endlessOf, NextOfferPart, OfferHolds } from './next-offer';
import { ToPayLines } from './plan-cards';
import { type BillingProblem, billingProblem } from './problems';
import { Subscription } from './subscription';
import { TrialLines, trialOf } from './trial';

type Status = Awaited<ReturnType<typeof api.billing.status>>;

const POLL_MS = 5_000;
const SEATS_MAX = 100_000;
/** The refusals that are about the number typed in the seats field. */
const SEAT_PROBLEMS = new Set(['problems.seatsOutOfRange', 'problems.seatLimit']);

type FocusTarget = 'seats' | 'add' | 'portal' | 'check';

/** The answer with a payment page; one the browser may not go to is a failure of the call. */
function payable(answer: { url: string }): { url: string } {
  if (allowedAddress(answer.url) === null) throw new Error('billing: refused address');
  return answer;
}

/** What of the status moves when a payment arrives. */
const signatureOf = (status: Status) =>
  [
    status.state,
    status.trialEndsAt,
    status.readOnlyAt,
    status.pastDueSince,
    status.plan.key,
    status.seats.limit,
    // The first payment also makes the payment customer; the seat limit may stay the same.
    status.portal === false,
    status.subscribed === false,
  ].join('|');

/** The payment page, "Add payment" and the sentences around them: the billing user's part. */
function Payment({
  userId,
  status,
  checkoutDone,
}: {
  userId: string;
  status: Status;
  checkoutDone: boolean;
}) {
  const { t } = useTranslation('billing');
  const me = useQuery(meQuery()).data;
  // The addresses are made for the payer who asks: nobody after them is taken there.
  const [work] = useState(ownWork);
  const [open, setOpen] = useState(false);
  const [seats, setSeats] = useState('');
  const [invalid, setInvalid] = useState<BillingProblem>();
  const seatsField = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const portalButton = useRef<HTMLButtonElement>(null);
  const checkButton = useRef<HTMLButtonElement>(null);
  const planHeading = useRef<HTMLHeadingElement>(null);
  // Where the focus goes once the control it goes to is on the page and enabled.
  const focusNext = useRef<FocusTarget>(undefined);
  useEffect(() => {
    if (!focusNext.current) return;
    const targets = {
      seats: seatsField,
      add: addButton,
      portal: portalButton,
      check: checkButton,
    };
    // With the plan cards on the page there is no "Add payment": its place is their heading.
    const target =
      targets[focusNext.current].current ??
      (focusNext.current === 'add' ? planHeading.current : null);
    if (!target || ('disabled' in target && target.disabled)) return;
    focusNext.current = undefined;
    target.focus();
  });

  // The plans are asked for only with the feature; what they say about a subscription decides.
  const selfService = me?.features?.includes('billing.self_service') === true;
  const plans = useQuery({ ...billingPlansQuery(), enabled: selfService });
  const subscribed = selfService && typeof plans.data?.current.seats === 'number';
  const plansFailed = !plans.data && (plans.isError || plans.errorUpdateCount > 0);

  // One checkout at a time: set in the same moment as the call, before the page is drawn again.
  const sending = useRef(false);

  // Given to `mutate`, not to `useMutation`: an answer that comes after the user went to another
  // page of the app does not take them away from it.
  // `always`, on every call of this part: without a connection it fails now and is said. By default
  // TanStack Query would keep it and send it later, by then perhaps as another user.
  const leave = { onSuccess: ({ url }: { url: string }) => goTo(url) };
  const portal = useMutation({
    networkMode: 'always',
    mutationFn: async () => payable(await work.api.billing.portal()),
    onError: (error) => {
      // With the seats field already open, the focus goes there.
      const other = open ? 'seats' : 'add';
      focusNext.current = offersInstead(error) ? other : 'portal';
    },
  });
  // A checkout was refused because a payment is being processed: the terms asked for, and the
  // status as it stood then. It is over as soon as the status moves.
  const [waiting, setWaiting] = useState<Terms>();
  const [notProcessed, setNotProcessed] = useState(false);
  const signature = signatureOf(status);
  const trial = trialOf(status);
  const refusedWait = waiting?.signature === signature;
  // The status moved: what the plans said about the subscription may have moved with it.
  const seen = useRef(signature);
  useEffect(() => {
    if (seen.current === signature) return;
    seen.current = signature;
    void work.cache.invalidateQueries({ queryKey: billingPlansQuery().queryKey });
  }, [signature, work]);

  // Back from the payment page (`?checkout=done`). The payment has arrived when the workspace no
  // longer waits for its first one and, where this tab kept how things stood, the status has moved. Until
  // then the page waits; after `CHECK_AFTER_MS` it offers "Check again" with the kept terms, or
  // the form when they are not known. A way back from long ago is the usual page.
  const [kept] = useState(() => (checkoutDone ? readTerms(userId) : undefined));
  const terms = kept === 'old' ? undefined : kept;
  const [over, setOver] = useState(kept === 'old');
  const [due, setDue] = useState(false);
  // Without a payment customer nothing was ever paid here. An older server does not say.
  const noCustomer = status.portal === false;
  // Nothing is being paid: the server says so, also of a subscription that ended.
  const unpaid =
    status.subscribed === undefined
      ? trial === 'cardless' || trial === 'ended' || noCustomer
      : !status.subscribed;
  const arrived = !unpaid && terms?.signature !== signature;
  const returning = checkoutDone && !over && !arrived;
  useEffect(() => {
    if (!returning) return;
    const timer = setTimeout(() => setDue(true), CHECK_AFTER_MS);
    return () => clearTimeout(timer);
  }, [returning]);
  useEffect(() => {
    if (kept === 'old' || (checkoutDone && arrived)) forgetTerms();
  }, [kept, checkoutDone, arrived]);
  /** The wait ran out and there is nothing to ask with: the page is the usual one. */
  const unheard = returning && due && !terms;
  const processing = refusedWait || (returning && !unheard);
  const checkable = refusedWait || (returning && due && terms !== undefined);
  const asked = refusedWait ? waiting : terms;
  /** The way back still holds the page: nothing to pay is offered. */
  const held = checkoutDone && !over && !unheard;

  // "Add payment" and "Continue to payment" of the plan cards are this one call.
  const checkout = useMutation({
    networkMode: 'always',
    mutationFn: async (asked: { planKey: string; seats: number }) =>
      payable(await work.api.billing.checkout(asked)),
    onError: (error, asked) => {
      sending.current = false;
      const { key } = billingProblem(error);
      const has = key === 'problems.hasSubscription';
      // There is a payment page after all: an older "not found" of it no longer counts.
      if (has) portal.reset();
      // What the plans said no longer holds.
      if (has || key === 'problems.planNotAvailable' || key === 'problems.noPrice') {
        void work.cache.invalidateQueries({ queryKey: billingPlansQuery().queryKey });
      }
      focusNext.current = has ? 'portal' : 'seats';
      if (key === 'problems.paymentProcessing') {
        focusNext.current = 'check';
        setWaiting({ ...asked, signature });
        setOpen(false);
        void work.cache.invalidateQueries({ queryKey: billingStatusQuery().queryKey });
      }
    },
  });
  // "Check again" is the same call with the same terms: the server answers it from the payment it
  // knows of, and attaches it itself when its event is overdue. An address in the answer means that
  // nothing is being processed; the page does not go there by itself, the user adds payment again.
  const check = useMutation({
    networkMode: 'always',
    mutationFn: (same: Terms) =>
      work.api.billing.checkout({
        planKey: same.planKey,
        // The same, unless more members have joined: the server refuses fewer seats than are in
        // use before it looks at any payment.
        seats: Math.max(same.seats, status.seats.used),
      }),
    onSuccess: () => {
      forgetTerms();
      setOver(true);
      setWaiting(undefined);
      setNotProcessed(true);
      checkout.reset();
      focusNext.current = 'add';
    },
    onError: (error) => {
      const has = billingProblem(error).key === 'problems.hasSubscription';
      if (has) {
        forgetTerms();
        setOver(true);
        setWaiting(undefined);
        checkout.reset();
        portal.reset();
        void work.cache.invalidateQueries({ queryKey: billingStatusQuery().queryKey });
        void work.cache.invalidateQueries({ queryKey: billingPlansQuery().queryKey });
      }
      focusNext.current = has ? 'portal' : 'check';
    },
    onSettled: () => {
      sending.current = false;
    },
  });
  // Back from the payment page through the browser's page cache: the buttons work again, and the
  // state is read at once, because the payment may have been made meanwhile.
  const resetCheckout = checkout.reset;
  useEffect(() => {
    const shown = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      sending.current = false;
      resetCheckout();
      void work.cache.invalidateQueries({ queryKey: billingStatusQuery().queryKey });
      void work.cache.invalidateQueries({ queryKey: billingPlansQuery().queryKey });
    };
    window.addEventListener('pageshow', shown);
    return () => window.removeEventListener('pageshow', shown);
  }, [resetCheckout, work]);

  // The status moved while the payment was waited for: the page is the usual one again.
  useEffect(() => {
    if (!waiting || waiting.signature === signature) return;
    setWaiting(undefined);
    resetCheckout();
  }, [waiting, signature, resetCheckout]);
  // A focus that was on "Check again" when it left goes to the heading.
  const checkShown = useRef(false);
  useEffect(() => {
    const left = checkShown.current && !checkable;
    checkShown.current = checkable;
    if (!left) return;
    const active = document.activeElement;
    if (!active?.isConnected || active === document.body) {
      document.getElementById('billing-title')?.focus();
    }
  }, [checkable]);

  const refused = checkout.isError ? billingProblem(checkout.error) : undefined;
  const refusal = refused?.key === 'problems.paymentProcessing' ? undefined : refused;
  const checkProblem = check.isError ? billingProblem(check.error) : undefined;
  const paid =
    refusal?.key === 'problems.hasSubscription' || checkProblem?.key === 'problems.hasSubscription';
  const still = checkProblem?.key === 'problems.paymentProcessing';
  // Without a payment customer there is no payment page: "Add payment" takes its place. Not when
  // a payment was just made or is known to be there: the server has yet to follow, and the
  // payment page is tried again.
  const offersInstead = (error: unknown) =>
    !held && !paid && !subscribed && errorCode(error) === 'NOT_FOUND';
  const portalMissing = portal.isError && offersInstead(portal.error);
  const mayPay =
    !processing && !held && !paid && !subscribed && (unpaid || portalMissing || notProcessed);
  // With the plan cards, "Continue to payment" stands there; without their answer, the button.
  // A plan without a price cannot be paid for: with the choice of plans that stands in its place.
  const priceless = status.noPrice === true;
  const canAdd = mayPay && !priceless && (!selfService || plansFailed);
  // The button, or the form with the keyboard in it, went because there is no price: on at the heading.
  const payWorked = useRef(false);
  const addShown = useRef(false);
  useEffect(() => {
    const left = addShown.current && !canAdd;
    addShown.current = canAdd;
    if (!left || !priceless || !payWorked.current) return;
    const active = document.activeElement;
    if (!active?.isConnected || active === document.body) {
      document.getElementById('billing-title')?.focus();
    }
  }, [canAdd, priceless]);
  // While a payment may be under way only a known subscription can be changed, nothing new paid.
  const choosing = selfService && !processing && (subscribed || (!held && !paid));
  // The payment page is offered where there is something to manage there.
  const hasPortal = !processing && !portalMissing && (paid || subscribed || !noCustomer);
  // One main action: paying or changing the plan where the page offers it, but the payment page
  // while a payment is overdue on a subscription, and where it is all there is.
  const choosingButton = choosing && !plansFailed && plans.data?.plans.length !== 0;
  // Before a new plan is bought, an invoice that is still open: unpaid, it keeps the workspace locked.
  const debtFirst = status.pastDueSince !== null && status.subscribed === false;
  // What a new plan does while it is open, as far as the status tells (autobuild/SPEC.md, D18): nothing
  // where the payment service only gave the subscription up; where all is over it opens the workspace,
  // but with `payOpensDays` an older one may still be given up and not over.
  const openInvoice = endedOf(status)
    ? 'page.openInvoiceToo'
    : status.payOpensDays === undefined
      ? 'page.openInvoiceFirst'
      : 'page.openInvoiceMayLock';
  const portalFirst =
    hasPortal &&
    (debtFirst || (!canAdd && (!choosingButton || (subscribed && status.pastDueSince !== null))));
  // Whoever ends here, or has, needs no letter to stop.
  const stopsHere = endableOf(status) || cancelledOf(status);
  /** Access is over or ends by itself: other sentences say what to do. */
  const isOver = endedOf(status) !== null || status.payOpensDays !== undefined;
  const problem = invalid ?? (paid ? undefined : refusal);
  const seatsWrong = problem !== undefined && SEAT_PROBLEMS.has(problem.key);
  // While a payment page is on its way, "Cancel" could not stop it.
  const leaving = checkout.isPending || checkout.isSuccess;

  const start = () => {
    // The plan's smallest number can be above the number of users.
    setSeats(String(status.toPay?.seats ?? Math.max(status.seats.used, 1)));
    setNotProcessed(false);
    check.reset();
    focusNext.current = 'seats';
    setOpen(true);
  };
  const cancel = () => {
    checkout.reset();
    setInvalid(undefined);
    focusNext.current = 'add';
    setOpen(false);
  };
  const pay = (planKey: string, count: number) => {
    if (sending.current) return;
    sending.current = true;
    checkout.mutate(
      { planKey, seats: count },
      {
        onSuccess: (answer) => {
          keepTerms(userId, { planKey, seats: count, signature });
          leave.onSuccess(answer);
        },
      },
    );
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (sending.current) return;
    const count = Number(seats);
    if (!Number.isInteger(count) || count < 1 || count > SEATS_MAX) {
      setInvalid({ key: 'problems.seatsOutOfRange' });
      seatsField.current?.focus();
      return;
    }
    setInvalid(undefined);
    pay(status.plan.key, count);
  };
  const checkAgain = () => {
    if (!asked || sending.current) return;
    sending.current = true;
    check.mutate(asked);
  };

  return (
    <div className="flex flex-col gap-3" data-slot="billing-payment">
      {checkoutDone && arrived && !over ? (
        <p role="status" className="m-0 text-sm">
          {t('page.received')}
        </p>
      ) : null}
      {processing ? (
        <div className="flex flex-col items-start gap-2" data-slot="billing-processing">
          <p role="status" className="m-0 text-sm font-medium">
            {t(still ? 'page.stillProcessing' : 'problems.paymentProcessing')}
          </p>
          <p className="m-0 text-sm text-muted-foreground">
            {t(checkable ? 'page.processingHelp' : 'page.followsSelf')}
          </p>
          {checkable ? (
            <Button
              ref={checkButton}
              type="button"
              variant="outline"
              disabled={check.isPending}
              onClick={checkAgain}
            >
              {t('page.checkAgain')}
            </Button>
          ) : null}
          {checkProblem && !still ? (
            <p role="alert" className="m-0 text-sm text-destructive">
              {t(checkProblem.key, { ...checkProblem.values })}
            </p>
          ) : null}
        </div>
      ) : null}
      {unheard && !processing ? (
        <p role="status" className="m-0 text-sm">
          {t('page.unheard')}
        </p>
      ) : null}
      {notProcessed && mayPay ? (
        <p role="status" className="m-0 text-sm">
          {t(canAdd ? 'page.notProcessed' : 'change.notProcessed')}
        </p>
      ) : null}
      {portalMissing && !processing ? (
        <p role="status" className="m-0 text-sm">
          {t(
            selfService && !plansFailed
              ? 'change.noPortal'
              : priceless
                ? 'page.noPortalOnly'
                : 'page.noPortal',
          )}
        </p>
      ) : null}
      {paid ? (
        <p role="alert" className="m-0 text-sm">
          {t('problems.hasSubscription')}
        </p>
      ) : null}
      {debtFirst ? (
        <p className="m-0 text-sm font-medium" data-slot="billing-open-invoice">
          {t(openInvoice)}
        </p>
      ) : null}
      {hasPortal ? (
        <div className="flex flex-col items-start gap-2">
          {debtFirst ? null : (
            <p className="m-0 text-sm text-muted-foreground">
              {t(canAdd ? 'page.payHereToo' : 'page.payHere')}
            </p>
          )}
          <Button
            ref={portalButton}
            type="button"
            variant={portalFirst ? 'default' : 'outline'}
            disabled={portal.isPending}
            onClick={() => portal.mutate(undefined, leave)}
          >
            {t(canAdd && !debtFirst ? 'page.portalDetails' : 'page.portal')}
          </Button>
          {portal.isError ? (
            <p role="alert" className="m-0 text-sm text-destructive">
              {t('page.portalFailed')}
            </p>
          ) : null}
        </div>
      ) : null}
      {canAdd ? (
        <div className="flex flex-col items-start gap-2">
          {status.state === 'trialing' ? (
            <p id="billing-pays-now" className="m-0 text-sm">
              {t('page.paysNow')}
            </p>
          ) : hasPortal ? (
            <p className="m-0 text-sm">{t('page.paysPlan')}</p>
          ) : null}
          {open ? (
            <form noValidate onSubmit={submit} className="flex flex-col items-start gap-2">
              <Label htmlFor="billing-seats">{t('page.seatsField')}</Label>
              <Input
                ref={seatsField}
                id="billing-seats"
                type="number"
                inputMode="numeric"
                min={Math.max(status.seats.used, 1)}
                max={SEATS_MAX}
                className="w-32"
                value={seats}
                onFocus={() => {
                  payWorked.current = true;
                }}
                aria-invalid={seatsWrong || undefined}
                aria-describedby={problem ? 'billing-seats-problem' : undefined}
                onChange={(event) => setSeats(event.target.value)}
              />
              {problem ? (
                <p id="billing-seats-problem" role="alert" className="m-0 text-sm text-destructive">
                  {t(problem.key, { ...problem.values })}
                </p>
              ) : null}
              {status.toPay ? (
                <ToPayLines id="billing-to-pay" toPay={status.toPay} seats={Number(seats)} />
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  disabled={leaving}
                  aria-describedby={status.toPay ? 'billing-to-pay' : undefined}
                >
                  {t('page.continue')}
                </Button>
                <Button type="button" variant="outline" disabled={leaving} onClick={cancel}>
                  {t('page.cancel')}
                </Button>
              </div>
            </form>
          ) : (
            <>
              {status.toPay ? (
                <ToPayLines id="billing-to-pay" toPay={status.toPay} seats={status.toPay.seats} />
              ) : null}
              <Button
                ref={addButton}
                type="button"
                variant={portalFirst ? 'outline' : 'default'}
                aria-describedby={
                  [
                    status.state === 'trialing' ? 'billing-pays-now' : '',
                    status.toPay ? 'billing-to-pay' : '',
                  ]
                    .filter(Boolean)
                    .join(' ') || undefined
                }
                onFocus={() => {
                  payWorked.current = true;
                }}
                onClick={start}
              >
                {t('page.addPayment')}
              </Button>
            </>
          )}
        </div>
      ) : null}
      {choosing ? (
        <ChangePlan
          userId={userId}
          plans={plans}
          features={me?.features ?? []}
          usedSeats={status.seats.used}
          paysNow={status.state === 'trialing'}
          paying={leaving}
          payProblem={refusal}
          // No amount while a payment is awaited or where there is nothing to buy.
          toPay={mayPay ? status.toPay : undefined}
          lesser={portalFirst}
          onPay={(planKey, count) => {
            setNotProcessed(false);
            check.reset();
            pay(planKey, count);
          }}
          onEdit={() => {
            if (!sending.current) checkout.reset();
          }}
          seatsField={seatsField}
          heading={planHeading}
        />
      ) : null}
      {mayPay && priceless && !selfService ? (
        <p className="m-0 text-sm" data-slot="billing-no-price">
          {t(stopsHere || isOver ? 'page.planWrite' : 'page.planWriteStop')}
        </p>
      ) : isOver || (stopsHere && selfService) ? null : (
        <p className="m-0 text-sm text-muted-foreground">
          {t(stopsHere ? 'page.changeOnly' : selfService ? 'page.stopWrite' : 'page.changeWrite')}
        </p>
      )}
    </div>
  );
}

/**
 * The price the company was told of by mail that is still to come (Q42.304), with the facts of the mail.
 * Its day is a day in UTC, as the mail names it, whatever the reader's own zone is.
 */
function NextPrice({ next }: { next: NonNullable<Status['nextPrice']> }) {
  const { t, i18n } = useTranslation('billing');
  const { unitAmount, currency, interval, tax, from, atPurchase } = next;
  const year = interval === 'year';
  const values = {
    price: formatMoney({ amount: unitAmount, currency: currency.toUpperCase() }, i18n.language),
    date: from
      ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeZone: 'UTC' }).format(
          new Date(from),
        )
      : '',
  };
  const said = atPurchase
    ? t(year ? 'page.nextPriceBuyYear' : 'page.nextPriceBuyMonth', values)
    : from
      ? t(year ? 'page.nextPriceDayYear' : 'page.nextPriceDayMonth', values)
      : t(year ? 'page.nextPriceBillYear' : 'page.nextPriceBillMonth', values);
  return (
    <p className="m-0 break-words text-sm font-medium" data-slot="billing-next-price">
      {said}
      {tax === 'exclusive' ? ` ${t('page.nextPriceTaxAdded')}` : null}
      {tax === 'inclusive' ? ` ${t('page.nextPriceTaxIncluded')}` : null}
    </p>
  );
}

function Billing({ checkoutDone }: { checkoutDone: boolean }) {
  const { t, i18n } = useTranslation('billing');
  // The route's loader has the status in the app's client: read from there, with no second
  // request; an error the loader met is drawn as it is. The poll goes on.
  const status = useQuery({
    ...billingStatusQuery(),
    refetchInterval: POLL_MS,
    refetchOnMount: false,
    retryOnMount: false,
  });
  const me = useQuery(meQuery()).data;
  const data = status.data;
  // Without an answer the error stays, also while the poll or "Try again" asks once more, so the
  // button keeps the focus.
  const failed = !data && (status.isError || status.errorUpdateCount > 0);

  // Paid again, or gone on with another offer: the shell still holds a locked or read-only `me.get`;
  // it is read again at once, and with each later reading of the status while it lags behind (a server
  // keeps the state of a workspace for a short while).
  const readAt = status.dataUpdatedAt;
  useEffect(() => {
    if (!data || readAt === 0) return;
    const shell = cachedMe();
    const reopened = data.stage !== undefined && !['restricted', 'shut'].includes(data.stage);
    if ((!data.locked && shell?.locked) || (reopened && shell?.stage === 'restricted')) {
      // One that is under way goes on.
      void queryClient.invalidateQueries(
        { queryKey: meQuery().queryKey },
        { cancelRefetch: false },
      );
    }
  }, [data, readAt]);

  // After "Try again" worked its button is gone: the focus goes to the heading of the page.
  const retried = useRef(false);
  const loaded = data !== undefined;
  useEffect(() => {
    if (!retried.current || !loaded) return;
    retried.current = false;
    const active = document.activeElement;
    if (!active?.isConnected || active === document.body) {
      document.getElementById('billing-title')?.focus();
    }
  }, [loaded]);

  if (!data) {
    return (
      <div className="max-w-xl">
        <PlanPage page="billing">
          {failed ? (
            <Alert variant="destructive">
              <AlertDescription className="flex flex-col items-start gap-2">
                {t('page.loadFailed')}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    retried.current = true;
                    void status.refetch();
                  }}
                >
                  {t('page.tryAgain')}
                </Button>
              </AlertDescription>
            </Alert>
          ) : (
            <p role="status" className="text-muted-foreground">
              {t('page.loading')}
            </p>
          )}
        </PlanPage>
      </div>
    );
  }

  const day = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(iso));
  const since = data.pastDueSince ? day(data.pastDueSince) : '';
  const trial = trialOf(data);
  // Cancelled and still running; nothing is charged at its end.
  const cancelled = data.endsAt && cancelledOf(data) ? { date: day(data.endsAt) } : null;
  const end = endedOf(data);
  const endless = end === null ? endlessOf(data) : null;
  const endlessSaid = () => {
    const title = endless?.title ? text(endless.title, i18n.language) : '';
    return title ? t('page.stateNoEnd', { title }) : t('page.stateNoEndPlain');
  };
  // The banner above the page then says that nothing can be saved, and whom to ask.
  const bannered = me?.stage === 'restricted';
  const overdue = () => {
    const lockAt = day(data.lockAt as string);
    // An older server does not say when the workspace becomes read-only.
    if (!data.readOnlyAt) return t('page.stateOverdue', { since, lockAt });
    const over = data.stage === 'restricted' || Date.parse(data.readOnlyAt) <= Date.now();
    return t(over ? 'page.stateOverdueReadOnly' : 'page.stateOverdueBoth', {
      since,
      readOnlyAt: day(data.readOnlyAt),
      lockAt,
    });
  };
  // The end is asked first: an ended workspace is locked too, and not for an overdue payment.
  const endSaid = () => {
    if (end === 'shut') return t('page.stateEnded', { date: day(data.endedAt as string) });
    if (end === 'over') return t('page.stateOver');
    const date = day(data.endsAt as string);
    return t(data.billingUser ? 'page.stateOpenChoose' : 'page.stateOpen', { date });
  };
  const state = end
    ? endSaid()
    : data.locked
      ? t('page.stateLocked', { since })
      : data.pastDueSince && data.lockAt
        ? overdue()
        : trial === 'ended'
          ? t(
              data.nextOffer
                ? 'page.stateTrialEndedNext'
                : bannered
                  ? 'page.stateTrialEndedShort'
                  : 'page.stateTrialEnded',
            )
          : data.state === 'trialing'
            ? cancelled && trial === 'card'
              ? t('page.stateTrialCancelled', cancelled)
              : t('page.stateTrial')
            : endless
              ? endlessSaid()
              : data.portal === false
                ? t('page.stateNoPayment')
                : data.subscribed === false
                  ? t('page.stateNoSubscription')
                  : cancelled
                    ? t('page.stateCancelled', cancelled)
                    : // Nobody but the payer is told whether there is a subscription at all.
                      t(data.billingUser ? 'page.stateOk' : 'page.stateNothingDue');
  // After an ended trial there are no payment details yet to update.
  const payer = data.payer
    ? t(trial === 'ended' ? 'page.payerTrial' : 'page.payer', {
        name: data.payer.name || data.payer.email,
        email: data.payer.email,
      })
    : t(trial === 'ended' ? 'page.payerUnknownTrial' : 'page.payerUnknown');
  // Nothing is owed there, so nobody is asked to pay: only who can answer questions, when known.
  const over =
    trial === 'card'
      ? cancelled
      : trial === null && (end !== null || cancelled || data.subscribed === false);
  // Cancelled and still running: the day, unless the line above says it, and what comes after.
  const stateSaysCancelled =
    cancelled !== null &&
    (state === t('page.stateCancelled', cancelled) ||
      state === t('page.stateTrialCancelled', cancelled));
  const kept = data.keptUntil ? day(data.keptUntil) : null;
  const dataLine = () => {
    if (end === 'shut') {
      return kept ? t('page.endedData', { date: kept }) : t('page.endedDataNoDay');
    }
    if (end === 'open') return kept ? t('page.keptUntil', { date: kept }) : t('page.keptNoDay');
    return null;
  };
  const seesTrial = data.billingUser || me?.grants?.manageMembers === true;

  return (
    <div data-slot="billing-page" className="max-w-xl">
      <PlanPage page="billing">
        <div className="flex flex-col gap-1 text-sm text-muted-foreground">
          <p className="m-0">{t('page.plan', { plan: data.plan.name })}</p>
          <p className="m-0" data-slot="seats">
            {data.seats.limit === null
              ? t('page.seatsUnlimited', { used: data.seats.used })
              : t('page.seats', { used: data.seats.used, limit: data.seats.limit })}
          </p>
        </div>
        {data.billingUser && data.nextPrice ? <NextPrice next={data.nextPrice} /> : null}
        <Alert
          variant={data.pastDueSince || trial === 'ended' ? 'destructive' : 'default'}
          data-slot="billing-state"
        >
          <AlertDescription>{state}</AlertDescription>
        </Alert>
        {cancelled ? (
          <div className="flex flex-col gap-1 text-sm" data-slot="billing-cancelled">
            {stateSaysCancelled ? null : <p className="m-0">{t('page.cancelledDay', cancelled)}</p>}
            <p className="m-0">
              {data.openUntil
                ? t('page.afterEndLater', { open: day(data.openUntil) })
                : t('end.access')}{' '}
              {kept ? t('end.data', { date: kept }) : t('end.dataNoDay')}
            </p>
          </div>
        ) : null}
        {end === 'shut' || end === 'open' ? (
          <p className="m-0 text-sm" data-slot="billing-data">
            {dataLine()}
          </p>
        ) : null}
        {data.payOpensDays !== undefined ? (
          <p className="m-0 text-sm font-medium" data-slot="billing-debt">
            {t('page.payOpens', { count: data.payOpensDays })}
          </p>
        ) : end && data.pastDueSince ? (
          <p className="m-0 text-sm font-medium" data-slot="billing-debt">
            {t('page.debtToo', { since })}
          </p>
        ) : null}
        {seesTrial ? <TrialLines status={data} /> : null}
        {endless ? (
          <div className="text-sm">
            <OfferHolds
              offer={endless}
              lacks={me ? missingLines(endless.featuresOff, me.features, t) : []}
            />
          </div>
        ) : null}
        {data.billingUser ? (
          // A part of one user: another one starts it anew.
          me ? (
            <Subscription key={me.user.id} status={data}>
              <Payment userId={me.user.id} status={data} checkoutDone={checkoutDone} />
              <NextOfferPart status={data} plansKey={billingPlansQuery().queryKey} />
            </Subscription>
          ) : null
        ) : data.pastDueSince || trial === 'ended' ? (
          bannered ? null : (
            <p className="m-0" data-slot="billing-payer">
              {payer}
            </p>
          )
        ) : over && data.payer ? (
          <p className="m-0 text-sm" data-slot="billing-payer">
            {t('page.whoToAsk', {
              name: data.payer.name || data.payer.email,
              email: data.payer.email,
            })}
          </p>
        ) : null}
      </PlanPage>
    </div>
  );
}

/** The page reads and writes through the app's client, inside the page runtime's one too. */
export function BillingPage({ checkoutDone = false }: { checkoutDone?: boolean }) {
  return (
    <QueryClientProvider client={queryClient}>
      <Billing checkoutDone={checkoutDone} />
    </QueryClientProvider>
  );
}
