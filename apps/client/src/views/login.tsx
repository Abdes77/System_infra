// `/login`: the workspace's logo, name and colours, then the email, then the emailed code.
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import { AuthLayout, BrandMark, Button, Input, Label } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearch } from '@tanstack/react-router';
import { type FormEvent, useState } from 'react';
import { brandingQuery, sendCode, signInWithCode } from '../api';
import { SignInNote } from '../app-kind';
import { isAppHost } from '../host';
import { safeNext, toChallenge } from '../next-path';
import { forgetBefore } from './root';

type Step = 'email' | 'code';
type Problem = 'sendFailed' | 'codeRefused' | null;

export const showSwitch = __APP_ENV__;

export function LoginPage() {
  const { t } = useTranslation('auth');
  const router = useRouter();
  const next = safeNext(useSearch({ strict: false }).next);
  const appHost = isAppHost();
  const branding = useQuery({ ...brandingQuery(), enabled: !appHost });
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<Problem>(null);
  const [busy, setBusy] = useState(false);

  const name = branding.data?.name;
  const logoUrl = branding.data?.logoUrl;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      if (step === 'email') {
        if (await sendCode(email.trim())) setStep('code');
        else setProblem('sendFailed');
        return;
      }
      const result = await signInWithCode(email.trim(), code.trim());
      if (result === 'refused') return setProblem('codeRefused');
      if (result === 'challenge') return toChallenge(router.history, next);
      forgetBefore(next);
      // The router sends a session that still needs its second factor on to that page.
      if (next) router.history.replace(next);
      else await router.navigate({ to: '/' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="max-md:[&_:is(button,input,select)]:min-h-11">
      <AuthLayout
        logo={
          logoUrl ? (
            <img src={logoUrl} alt={name ?? ''} className="h-12 w-auto" />
          ) : (
            <BrandMark className="h-12 w-auto" />
          )
        }
        title={name ?? t('signIn')}
      >
        <form onSubmit={submit} className="flex flex-col gap-4">
          {step === 'email' ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor="email">{t('email')}</Label>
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
              <p className="text-sm text-muted-foreground">{t('codeSentTo', { email })}</p>
              <Label htmlFor="code">{t('code')}</Label>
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
              {t(problem)}
            </p>
          ) : null}
          <Button type="submit" disabled={busy}>
            {step === 'email' ? t('sendCode') : t('signIn')}
          </Button>
          {step === 'code' ? (
            <Button
              type="button"
              variant="link"
              onClick={() => {
                setStep('email');
                setCode('');
                setProblem(null);
              }}
            >
              {t('useAnotherEmail')}
            </Button>
          ) : null}
          <LanguageSwitch appEnv={showSwitch} />
        </form>
        <SignInNote />
      </AuthLayout>
    </main>
  );
}
