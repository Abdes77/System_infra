// `/signup/done` on `app.<domain>`: where Checkout returns. Polls `signup.status` until the
// workspace exists, then follows the hand-off URL into it. A card-less trial that was refused
// after its code comes back with a Checkout: the visitor is offered the payment page; where the offer had
// a price of its own there is none, and the visitor goes on to the signup without the offer. A payment
// whose event is still to come is said as being processed, with nothing to press. Who comes back
// without a session (another browser, a session that ended) signs in here and goes on. Who is
// signed in reads their own address, from the session, before any payment button.
import { useTranslation } from '@erp/i18n';
import { AuthLayout, Button } from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useRouter } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { api, errorCode, forgetFetched, needsSecondFactor } from '../../api';
import { redeemUrl } from '../../host';
import { secondFactorTo } from '../../next-path';
import { allowedAddress, goTo } from '../../outgoing';
import { AccountForm } from './account-form';
import { forgetAsked, issuesOf, offerRefused, signupHref } from './rules';
import { SignedInAs, SignOut, useSessionEmail } from './signed-in-as';
import { SignupOff, saysSignupOff } from './signup-off';
import { mustSignIn } from './who';

const POLL_MS = 500;

export function SignupDonePage({ signupId }: { signupId: string }) {
  const { t } = useTranslation(['billing', 'auth']);
  const client = useQueryClient();
  const router = useRouter();
  /** Where a sign-in in two steps comes back to. */
  const here = `/signup/done?signupId=${encodeURIComponent(signupId)}`;
  const [signedOut, setSignedOut] = useState(false);
  /** Asks the server; nobody signed in is remembered here, for the query itself is then dropped. */
  const ask = () =>
    api.signup.status({ signupId }).catch((error: unknown) => {
      if (mustSignIn(error)) setSignedOut(true);
      // Signed in, but not with the second factor that is asked for.
      if (needsSecondFactor(error)) router.history.replace(secondFactorTo(here));
      throw error;
    });
  const status = useQuery({
    queryKey: ['signup', signupId],
    queryFn: ask,
    enabled: signupId !== '' && !signedOut,
    // Who is signed in is a sure answer, and so is an offer that was refused.
    retry: (count, error) =>
      count < 2 && !mustSignIn(error) && errorCode(error) !== 'NOT_FOUND' && !offerRefused(error),
    retryDelay: 500,
    // A refusal with its reason stays one: only "Try again" asks again. "Not yours" is asked again
    // when the tab is looked at again; after an answer the page goes on, for another tab may have
    // signed somebody else in for a while.
    refetchInterval: (query) =>
      query.state.data?.handoffUrl ||
      (query.state.data?.checkoutUrl && query.state.data.payment !== 'processing') ||
      issuesOf(query.state.error).length > 0 ||
      (!query.state.data && errorCode(query.state.error) === 'NOT_FOUND')
        ? false
        : POLL_MS,
  });
  const followed = useRef(false);
  const handoffUrl = status.data?.handoffUrl ?? null;
  const checkoutUrl = status.data?.checkoutUrl;
  // Null: none was answered, or one the browser is not sent to, which counts as no answer.
  const workspace = handoffUrl === null ? null : redeemUrl(handoffUrl);
  const payment = allowedAddress(checkoutUrl);
  const unusable =
    handoffUrl === null ? checkoutUrl !== undefined && payment === null : workspace === null;
  // Success: what the link asked for is used up. A refused trial is still `started` and keeps it.
  const succeeded = status.data !== undefined && status.data.status !== 'started';

  useEffect(() => {
    if (succeeded) forgetAsked();
  }, [succeeded]);

  useEffect(() => {
    // The hand-off is valid once: follow it one time only.
    if (workspace && !followed.current) followed.current = goTo(workspace);
  }, [workspace]);

  // Without any answer yet, each further poll is `pending` again: the error stays until one comes,
  // so "Try again" does not vanish under the pointer or the focus.
  const failed =
    signupId === '' || status.isError || unusable || (!status.data && status.errorUpdateCount > 0);
  const issue = issuesOf(status.error)[0];
  // The price of an offer goes with it: on to the plan's own terms, with the plan and the seats that were
  // kept. In place of this page, so that Back does not lead here again.
  const withoutOffer = offerRefused(status.error);
  useEffect(() => {
    if (withoutOffer) router.history.replace(signupHref({ withoutOffer: true }, false));
  }, [withoutOffer, router]);
  // No signup, or one of another account: asking again never helps, another sign-in may.
  const notYours = !status.data && errorCode(status.error) === 'NOT_FOUND';
  // These views do not ask by themselves. Meanwhile the one who paid may have signed in again in
  // another tab, or somebody else, whom the payment page of the one before is not for. Asked beside
  // the query, so that the page changes only when there is an answer.
  const still = signedOut || notYours || checkoutUrl !== undefined;
  /** Counts the sign-outs and sign-ins on this page: an answer to a question before one is late. */
  const turn = useRef(0);
  useEffect(() => {
    if (!still) return;
    const look = async () => {
      if (document.visibilityState !== 'visible') return;
      const mine = turn.current;
      try {
        const answer = await ask();
        if (mine !== turn.current) return;
        client.setQueryData(['signup', signupId], answer);
        setSignedOut(false);
      } catch (error) {
        if (mine !== turn.current) return;
        if (!notYours && errorCode(error) === 'NOT_FOUND') {
          await client.resetQueries({ queryKey: ['signup', signupId] });
        }
      }
    };
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  });
  // Also asked when a question of the page itself is answered "not yours" while an answer to the one
  // before still stands: in a window that stays in sight nobody comes back to the tab.
  const email = useSessionEmail(signedOut, errorCode(status.error) === 'NOT_FOUND', () => {
    // What is here, and what is on its way, was for the one before.
    turn.current += 1;
    void client.resetQueries({ queryKey: ['signup', signupId] });
  });
  function leave() {
    turn.current += 1;
    setSignedOut(true);
  }
  // Paid already: a later question without an answer takes nothing back and offers nothing.
  const processing = status.data?.payment === 'processing' && !issue;
  // Past the payment or the code nothing leads back: another signup would be paid for again. With a
  // signup in the address the visitor comes from there, also while no answer says so; only a
  // refusal with its reason says that nothing was paid (a paid signup is never judged again).
  const mayGoBack = signupId === '' || (issue !== undefined && !succeeded);
  const reason =
    issue?.path === 'planKey'
      ? issue.code === 'unknown'
        ? 'signup.planGone'
        : issue.code === 'no_price'
          ? // Asked only after the code: the offer was refused, and its plan has no price.
            'signup.cannotGoOn'
          : 'signup.planUnpayable'
      : issue?.path === 'seats'
        ? 'signup.seatsGone'
        : succeeded
          ? 'signup.generic'
          : signupId === ''
            ? 'signup.statusFailed'
            : notYours
              ? 'signup.notYours'
              : 'signup.statusUnanswered';

  function content() {
    if (signedOut) {
      return (
        <AccountForm
          notice={t('signup.signInToGoOn')}
          here={here}
          onSignedIn={async () => {
            turn.current += 1;
            forgetFetched();
            setSignedOut(false);
          }}
        />
      );
    }
    if (processing) {
      return (
        <p role="status" className="text-sm text-muted-foreground">
          {t('signup.paymentProcessing')}
        </p>
      );
    }
    if (withoutOffer) {
      return (
        <p role="status" className="text-sm text-muted-foreground">
          {t('signup.loading')}
        </p>
      );
    }
    // Switched off for everybody here: neither asking again nor the form leads on.
    if (saysSignupOff(status.error)) return <SignupOff />;
    if (failed) {
      return (
        <>
          <p role="alert" className="text-sm text-destructive">
            {t(reason)}
          </p>
          {notYours ? (
            <SignOut onSignedOut={leave} />
          ) : signupId !== '' ? (
            <Button type="button" className="max-md:h-11" onClick={() => void status.refetch()}>
              {t('signup.tryAgain')}
            </Button>
          ) : null}
          {mayGoBack ? (
            <Button asChild variant="outline" className="max-md:h-11">
              <Link to="/signup" search={{ cancelled: false }}>
                {t('signup.backToSignup')}
              </Link>
            </Button>
          ) : null}
        </>
      );
    }
    if (payment) {
      return (
        <>
          <p role="alert" className="text-sm">
            {t('signup.trialRefused')}
          </p>
          <Button type="button" className="max-md:h-11" onClick={() => goTo(payment)}>
            {t('signup.continueToPayment')}
          </Button>
        </>
      );
    }
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {status.data?.status === 'started' ? t('signup.waitingForPayment') : t('signup.settingUp')}
      </p>
    );
  }

  return (
    <main className="max-md:[&_select]:min-h-11">
      <AuthLayout title={t('signup.doneTitle')}>
        <div className="flex flex-col gap-4">
          {email !== null && !signedOut ? (
            // "Not yours" has "Sign out" as its main action, after the reason.
            <SignedInAs email={email} onSignedOut={notYours ? undefined : leave} />
          ) : null}
          {content()}
        </div>
      </AuthLayout>
    </main>
  );
}
