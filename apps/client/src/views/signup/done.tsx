// `/signup/done` on `app.<domain>`: where Checkout returns. Polls `signup.status` until the
// workspace exists, then follows the hand-off URL into it. A card-less trial that was refused
// after its code comes back with a Checkout: the visitor is offered the payment page. A payment
// whose event is still to come is said as being processed, with nothing to press.
import { useTranslation } from '@erp/i18n';
import { AuthLayout, Button } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { api, errorCode, signOut } from '../../api';
import { redeemUrl } from '../../host';
import { forgetAsked, issuesOf } from './rules';

const POLL_MS = 500;

export function SignupDonePage({ signupId }: { signupId: string }) {
  const { t } = useTranslation(['billing', 'auth']);
  const status = useQuery({
    queryKey: ['signup', signupId],
    queryFn: () => api.signup.status({ signupId }),
    enabled: signupId !== '',
    retry: 2,
    retryDelay: 500,
    // A refusal with its reason stays one: only "Try again" asks again. So does "not yours".
    refetchInterval: (query) =>
      query.state.data?.handoffUrl ||
      (query.state.data?.checkoutUrl && query.state.data.payment !== 'processing') ||
      issuesOf(query.state.error).length > 0 ||
      errorCode(query.state.error) === 'NOT_FOUND'
        ? false
        : POLL_MS,
  });
  const followed = useRef(false);
  const handoffUrl = status.data?.handoffUrl ?? null;
  const checkoutUrl = status.data?.checkoutUrl;
  // Success: what the link asked for is used up. A refused trial is still `started` and keeps it.
  const succeeded = status.data !== undefined && status.data.status !== 'started';

  useEffect(() => {
    if (succeeded) forgetAsked();
  }, [succeeded]);

  useEffect(() => {
    // The hand-off is valid once: follow it one time only.
    if (handoffUrl && !followed.current) {
      followed.current = true;
      window.location.assign(redeemUrl(handoffUrl));
    }
  }, [handoffUrl]);

  // Without any answer yet, each further poll is `pending` again: the error stays until one comes,
  // so "Try again" does not vanish under the pointer or the focus.
  const failed = signupId === '' || status.isError || (!status.data && status.errorUpdateCount > 0);
  const issue = issuesOf(status.error)[0];
  // No signup, or one of another account: asking again never helps, another sign-in may.
  const notYours = !status.data && errorCode(status.error) === 'NOT_FOUND';
  // Paid already: a later question without an answer takes nothing back and offers nothing.
  const processing = status.data?.payment === 'processing' && !issue;
  // Past the payment or the code nothing leads back: another signup would be paid for again. With a
  // signup in the address the visitor comes from there, also while no answer says so; only a
  // refusal with its reason says that nothing was paid (a paid signup is never judged again).
  const mayGoBack = signupId === '' || (issue !== undefined && !succeeded);
  const reason =
    issue?.code === 'self_signup_off'
      ? 'signup.selfSignupOff'
      : issue?.path === 'planKey'
        ? issue.code === 'unknown'
          ? 'signup.planGone'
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

  /** To the sign-in page without this session; without an answer the button stays for another try. */
  async function signInAgain() {
    if (await signOut().catch(() => false)) window.location.assign('/login');
  }

  function content() {
    if (processing) {
      return (
        <p role="status" className="text-sm text-muted-foreground">
          {t('signup.paymentProcessing')}
        </p>
      );
    }
    if (failed) {
      return (
        <>
          <p role="alert" className="text-sm text-destructive">
            {t(reason)}
          </p>
          {notYours ? (
            <Button type="button" className="max-md:h-11" onClick={signInAgain}>
              {t('auth:signOut')}
            </Button>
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
    if (checkoutUrl) {
      return (
        <>
          <p role="alert" className="text-sm">
            {t('signup.trialRefused')}
          </p>
          <Button
            type="button"
            className="max-md:h-11"
            onClick={() => window.location.assign(checkoutUrl)}
          >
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
    <main>
      <AuthLayout title={t('signup.doneTitle')}>
        <div className="flex flex-col gap-4">{content()}</div>
      </AuthLayout>
    </main>
  );
}
