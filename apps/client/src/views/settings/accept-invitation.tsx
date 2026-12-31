// `/accept-invitation?id=`: where the link of an invitation email lands. A visitor without a
// session signs in with the emailed code first (the library creates the user on the first
// sign-in); then the invitation is accepted and the visitor arrives in the workspace with the
// roles the invitation carries.
import { useTranslation } from '@erp/i18n';
import { AuthLayout, Button, Input, Label } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { brandingQuery, sendCode, signInWithCode } from '../../api';
import { secondFactorHref, toChallenge } from '../../next-path';
import { forgetSession } from '../root';

type Phase = 'working' | 'email' | 'code' | 'failed';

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
  const { t } = useTranslation(['shell', 'auth']);
  const router = useRouter();
  const branding = useQuery(brandingQuery());
  const [phase, setPhase] = useState<Phase>(invitationId ? 'working' : 'failed');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<'sendFailed' | 'codeRefused' | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);
  const here = `/accept-invitation?id=${encodeURIComponent(invitationId)}`;

  async function run(): Promise<void> {
    const result = await accept(invitationId);
    if (result === 'ok') {
      forgetSession();
      await router.navigate({ to: '/' });
    } else if (result === 'second-factor') {
      router.history.replace(secondFactorHref(here));
    } else {
      setPhase(result === 'signed-out' && phase !== 'code' ? 'email' : 'failed');
    }
  }

  useEffect(() => {
    if (started.current || !invitationId) return;
    started.current = true;
    void run().catch(() => setPhase('failed'));
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      if (phase === 'email') {
        if (await sendCode(email.trim())) setPhase('code');
        else setProblem('sendFailed');
        return;
      }
      const result = await signInWithCode(email.trim(), code.trim());
      if (result === 'refused') setProblem('codeRefused');
      else if (result === 'challenge') toChallenge(router.history, here);
      else await run();
    } finally {
      setBusy(false);
    }
  }

  const name = branding.data?.name;
  return (
    <AuthLayout title={name ?? t('shell:members.accept.title')}>
      {phase === 'working' ? (
        <p className="text-sm text-muted-foreground">{t('shell:members.accept.working')}</p>
      ) : null}
      {phase === 'failed' ? (
        <p role="alert" className="text-sm text-destructive">
          {t('shell:members.accept.failed')}
        </p>
      ) : null}
      {phase === 'email' || phase === 'code' ? (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">{t('shell:members.accept.signInFirst')}</p>
          {phase === 'email' ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor="email">{t('auth:email')}</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted-foreground">{t('auth:codeSentTo', { email })}</p>
              <Label htmlFor="code">{t('auth:code')}</Label>
              <Input
                id="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
          )}
          {problem ? (
            <p role="alert" className="text-sm text-destructive">
              {t(`auth:${problem}`)}
            </p>
          ) : null}
          <Button type="submit" disabled={busy}>
            {phase === 'email' ? t('auth:sendCode') : t('auth:signIn')}
          </Button>
        </form>
      ) : null}
    </AuthLayout>
  );
}
