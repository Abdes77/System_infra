// `/billing`: the plan by its name, the state of the subscription and the trial (TUI08, QU08.9 and
// QU08.10). While the workspace is locked it is the only page that opens (the router redirects
// every other route here). The billing user gets the payment page of the payment service and,
// where there is no payment yet, "Add payment"; everyone else is told whom to ask. No card is
// asked for here: paying happens at an address the server answers with.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button, Input, Label } from '@erp/ui';
import { QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { api, errorCode, meQuery, queryClient } from '../../api';
import { cachedMe } from '../../page-data';
import { PLAN_ENTRIES } from '../plan-pages/entries';
import { PlanPage } from '../plan-pages/parts';
import { billingStatusQuery } from './billing';
import { type BillingProblem, billingProblem } from './problems';
import { TrialLines, trialOf } from './trial';

type Status = Awaited<ReturnType<typeof api.billing.status>>;

const POLL_MS = 5_000;
const SEATS_MAX = 100_000;
const ENTRY = PLAN_ENTRIES[0];
/** The refusals that are about the number typed in the seats field. */
const SEAT_PROBLEMS = new Set(['problems.seatsOutOfRange', 'problems.seatLimit']);

type FocusTarget = 'seats' | 'add' | 'portal';

/** The payment page, "Add payment" and the sentences around them: the billing user's part. */
function Payment({ status, checkoutDone }: { status: Status; checkoutDone: boolean }) {
  const { t } = useTranslation('billing');
  const me = useQuery(meQuery()).data;
  const [open, setOpen] = useState(false);
  const [seats, setSeats] = useState('');
  const [invalid, setInvalid] = useState<BillingProblem>();
  const seatsField = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const portalButton = useRef<HTMLButtonElement>(null);
  // Where the focus goes once the control it goes to is on the page and enabled.
  const focusNext = useRef<FocusTarget>(undefined);
  useEffect(() => {
    if (!focusNext.current) return;
    const target = { seats: seatsField, add: addButton, portal: portalButton }[focusNext.current]
      .current;
    if (!target || target.disabled) return;
    focusNext.current = undefined;
    target.focus();
  });

  // One checkout at a time: set in the same moment as the call, before the page is drawn again.
  const sending = useRef(false);

  // Given to `mutate`, not to `useMutation`: an answer that comes after the user went to another
  // page of the app does not take them away from it.
  const leave = { onSuccess: ({ url }: { url: string }) => window.location.assign(url) };
  const portal = useMutation({
    mutationFn: () => api.billing.portal(),
    onError: (error) => {
      // With the seats field already open, the focus goes there.
      const other = open ? 'seats' : 'add';
      focusNext.current = offersInstead(error) ? other : 'portal';
    },
  });
  const checkout = useMutation({
    mutationFn: (count: number) => api.billing.checkout({ planKey: status.plan.key, seats: count }),
    onError: (error) => {
      sending.current = false;
      const has = billingProblem(error).key === 'problems.hasSubscription';
      // There is a payment page after all: an older "not found" of it no longer counts.
      if (has) portal.reset();
      focusNext.current = has ? 'portal' : 'seats';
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
      void queryClient.invalidateQueries({ queryKey: billingStatusQuery().queryKey });
    };
    window.addEventListener('pageshow', shown);
    return () => window.removeEventListener('pageshow', shown);
  }, [resetCheckout]);

  const refusal = checkout.isError ? billingProblem(checkout.error) : undefined;
  const paid = refusal?.key === 'problems.hasSubscription';
  // Without a payment customer there is no payment page: "Add payment" takes its place. Not when
  // a payment was just made or is known to be there: the server has yet to follow, and the
  // payment page is tried again.
  const offersInstead = (error: unknown) =>
    !checkoutDone && !paid && errorCode(error) === 'NOT_FOUND';
  const portalMissing = portal.isError && offersInstead(portal.error);
  const trial = trialOf(status);
  const canAdd =
    !checkoutDone && !paid && (trial === 'cardless' || trial === 'ended' || portalMissing);
  const problem = invalid ?? (paid ? undefined : refusal);
  const seatsWrong = problem !== undefined && SEAT_PROBLEMS.has(problem.key);
  // While a payment page is on its way, "Cancel" could not stop it.
  const leaving = checkout.isPending || checkout.isSuccess;

  const start = () => {
    setSeats(String(Math.max(status.seats.used, 1)));
    focusNext.current = 'seats';
    setOpen(true);
  };
  const cancel = () => {
    checkout.reset();
    setInvalid(undefined);
    focusNext.current = 'add';
    setOpen(false);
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
    sending.current = true;
    checkout.mutate(count, leave);
  };

  return (
    <div className="flex flex-col gap-3" data-slot="billing-payment">
      {checkoutDone ? (
        <p role="status" className="m-0 text-sm">
          {t('page.received')}
        </p>
      ) : null}
      {portalMissing ? (
        <p role="status" className="m-0 text-sm">
          {t('page.noPortal')}
        </p>
      ) : null}
      {paid ? (
        <p role="alert" className="m-0 text-sm">
          {t('problems.hasSubscription')}
        </p>
      ) : null}
      {!portalMissing ? (
        <div className="flex flex-col items-start gap-2">
          <p className="m-0 text-sm text-muted-foreground">{t('page.payHere')}</p>
          <Button
            ref={portalButton}
            type="button"
            variant={canAdd ? 'outline' : 'default'}
            disabled={portal.isPending}
            onClick={() => portal.mutate(undefined, leave)}
          >
            {t('page.portal')}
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
                aria-invalid={seatsWrong || undefined}
                aria-describedby={problem ? 'billing-seats-problem' : undefined}
                onChange={(event) => setSeats(event.target.value)}
              />
              {problem ? (
                <p id="billing-seats-problem" role="alert" className="m-0 text-sm text-destructive">
                  {t(problem.key, { ...problem.values })}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={leaving}>
                  {t('page.continue')}
                </Button>
                <Button type="button" variant="outline" disabled={leaving} onClick={cancel}>
                  {t('page.cancel')}
                </Button>
              </div>
            </form>
          ) : (
            <Button
              ref={addButton}
              type="button"
              aria-describedby={status.state === 'trialing' ? 'billing-pays-now' : undefined}
              onClick={start}
            >
              {t('page.addPayment')}
            </Button>
          )}
        </div>
      ) : null}
      <p className="m-0 text-sm text-muted-foreground">
        {t(me?.features?.includes('billing.self_service') ? 'page.stopWrite' : 'page.changeWrite')}
      </p>
    </div>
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

  // Paid again: the shell still holds a locked `me.get`; it is read again at once and the shell
  // takes the user to the first page.
  useEffect(() => {
    if (data && !data.locked && cachedMe()?.locked) {
      void queryClient.invalidateQueries({ queryKey: meQuery().queryKey });
    }
  }, [data]);

  // After "Try again" worked its button is gone: the focus goes to the heading of the page.
  const retried = useRef(false);
  const loaded = data !== undefined;
  useEffect(() => {
    if (!retried.current || !loaded) return;
    retried.current = false;
    const active = document.activeElement;
    if (!active?.isConnected || active === document.body) {
      document.getElementById(`${ENTRY.key}-title`)?.focus();
    }
  }, [loaded]);

  if (failed) {
    return (
      <Alert variant="destructive">
        <AlertDescription className="flex flex-col items-start gap-2">
          {t('page.loadFailed')}
          <Button
            type="button"
            variant="outline"
            className="max-md:min-h-11"
            onClick={() => {
              retried.current = true;
              void status.refetch();
            }}
          >
            {t('page.tryAgain')}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (!data) {
    return (
      <p role="status" className="text-muted-foreground">
        {t('page.loading')}
      </p>
    );
  }

  const day = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(iso));
  const since = data.pastDueSince ? day(data.pastDueSince) : '';
  const trial = trialOf(data);
  const state = data.locked
    ? t('page.stateLocked', { since })
    : data.pastDueSince && data.lockAt
      ? t('page.stateOverdue', { since, lockAt: day(data.lockAt) })
      : trial === 'ended'
        ? t('page.stateTrialEnded')
        : data.state === 'trialing'
          ? t('page.stateTrial')
          : t('page.stateOk');
  const payer = data.payer
    ? t('page.payer', { name: data.payer.name || data.payer.email, email: data.payer.email })
    : t('page.payerUnknown');
  const seesTrial = data.billingUser || me?.grants?.manageMembers === true;

  return (
    <div data-slot="billing-page" className="max-w-xl">
      <PlanPage entry={ENTRY}>
        <div className="flex flex-col gap-1 text-sm text-muted-foreground">
          <p className="m-0">{t('page.plan', { plan: data.plan.name })}</p>
          <p className="m-0" data-slot="seats">
            {data.seats.limit === null
              ? t('page.seatsUnlimited', { used: data.seats.used })
              : t('page.seats', { used: data.seats.used, limit: data.seats.limit })}
          </p>
        </div>
        <Alert
          variant={data.pastDueSince || trial === 'ended' ? 'destructive' : 'default'}
          data-slot="billing-state"
        >
          <AlertDescription>{state}</AlertDescription>
        </Alert>
        {seesTrial ? <TrialLines status={data} /> : null}
        {data.billingUser ? (
          <Payment status={data} checkoutDone={checkoutDone} />
        ) : data.pastDueSince || trial === 'ended' ? (
          <p className="m-0" data-slot="billing-payer">
            {payer}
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
