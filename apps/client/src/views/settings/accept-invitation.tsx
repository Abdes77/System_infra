// `/accept-invitation?id=`: where the link of an invitation email lands. A visitor without a
// session signs in with the emailed code first (the library creates the user on the first
// sign-in); then the invitation is accepted and the visitor arrives in the workspace with the
// roles the invitation carries. A chunk of its own, because it holds the sign-in form.
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import { AuthLayout } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { goOnAfterSignIn, passwordHref } from '../../after-sign-in';
import { brandingQuery } from '../../api';
import { secondFactorTo, toChallenge } from '../../next-path';
import { useSigninOptions } from '../../signin-options';
import { showSwitch } from '../show-switch';
import { SignInForm, UnderSignIn } from '../sign-in-form';
import { TOUCH } from '../touch';

type Phase = 'working' | 'sign-in' | 'failed';

type Accepted = 'ok' | 'signed-out' | 'second-factor' | 'refused';

/** Accepts the invitation as the signed-in user, whose session may still need a second factor. */
async function accept(invitationId: string): Promise<Accepted> {
  const res = await fetch('/api/auth/organization/accept-invitation', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-build-id': __BUILD_ID__ },
    body: JSON.stringify({ invitationId }),
  });
  if (res.ok) return 'ok';
  if (res.status === 401) return 'signed-out';
  const body = res.status === 403 ? await res.json().catch(() => null) : null;
  return body?.code === 'SIGNIN_REQUIRED' && body.reason === 'second-factor'
    ? 'second-factor'
    : 'refused';
}

export function AcceptInvitationPage({ invitationId }: { invitationId: string }) {
  const { t } = useTranslation('shell');
  const router = useRouter();
  const branding = useQuery(brandingQuery());
  const { options, read } = useSigninOptions();
  const [phase, setPhase] = useState<Phase>(invitationId ? 'working' : 'failed');
  const started = useRef(false);
  const here = `/accept-invitation?id=${encodeURIComponent(invitationId)}`;

  /** Accepts and arrives; without a session `signedOut` is shown. */
  async function run(signedOut: Phase): Promise<void> {
    try {
      const result = await accept(invitationId);
      if (result === 'ok') {
        await goOnAfterSignIn(router, {});
      } else if (result === 'second-factor') {
        router.history.replace(secondFactorTo(here));
      } else {
        setPhase(result === 'signed-out' ? signedOut : 'failed');
      }
    } catch {
      setPhase('failed');
    }
  }

  useEffect(() => {
    if (started.current || !invitationId) return;
    started.current = true;
    void run('sign-in');
  }, []);

  return (
    <main className={TOUCH}>
      <AuthLayout
        title={<h1>{branding.data?.name ?? t('members.accept.title')}</h1>}
        footer={phase === 'sign-in' ? <UnderSignIn options={options} /> : null}
      >
        {phase === 'working' ? (
          <p className="text-sm text-muted-foreground">{t('members.accept.working')}</p>
        ) : null}
        {phase === 'failed' ? (
          <p role="alert" className="text-sm text-destructive">
            {t('members.accept.failed')}
          </p>
        ) : null}
        {phase === 'sign-in' ? (
          <>
            <p className="mb-5 text-sm text-muted-foreground">{t('members.accept.signInFirst')}</p>
            <SignInForm
              options={options}
              search={{ next: here }}
              onSession={() => run('failed')}
              onChallenge={() => toChallenge(router.history, secondFactorTo(here))}
              onOutdated={read}
              onForgotten={(email) =>
                router.history.push(passwordHref({ next: here }), { signinEmail: email })
              }
            />
          </>
        ) : null}
        <LanguageSwitch appEnv={showSwitch} />
      </AuthLayout>
    </main>
  );
}
