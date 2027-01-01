// `/login`: the email, then the code emailed to it, then the code of the authenticator app. A
// staff member who has no authenticator yet sees the QR code to set one up and confirms it with
// its first code. "Sign in with a passkey" stands for both steps at once. `?next=passkeys`, set by
// "Sign in again" of the passkeys page, leads back there; no other address is taken from the URL.
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import { AuthLayout, Button, Input, Label } from '@erp/ui';
import { useRouter } from '@tanstack/react-router';
import { type FormEvent, useState } from 'react';
import {
  forgetSession,
  sendCode,
  startEnrolment,
  verifyAuthenticatorCode,
  verifyEmailCode,
} from '../api';
import { QrCode, secretOf } from '../qr';

type Step = 'email' | 'code' | 'authenticator' | 'enrol';
type Problem =
  | 'sendFailed'
  | 'codeRefused'
  | 'authenticatorRefused'
  | 'enrolFailed'
  | 'passkeyRefused'
  | 'enrolClosed'
  | null;

export function LoginPage() {
  const { t } = useTranslation('admin');
  const router = useRouter();
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [totp, setTotp] = useState('');
  const [uri, setUri] = useState('');
  const [problem, setProblem] = useState<Problem>(null);
  const [busy, setBusy] = useState(false);

  async function signedIn() {
    const { next } = router.state.location.search as { next?: unknown };
    forgetSession();
    await router.navigate({ to: next === 'passkeys' ? '/passkeys' : '/' });
  }

  async function withPasskey() {
    setBusy(true);
    setProblem(null);
    try {
      // A piece of the page that could not be loaded is a refusal like any other.
      const ok = await import('../passkey')
        .then((passkey) => passkey.signInWithPasskey())
        .catch(() => false);
      if (ok) await signedIn();
      else setProblem('passkeyRefused');
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      if (step === 'email') {
        if (await sendCode(email.trim())) setStep('code');
        else setProblem('sendFailed');
      } else if (step === 'code') {
        const next = await verifyEmailCode(email.trim(), code.trim());
        if (next === 'refused') setProblem('codeRefused');
        else if (next === 'closed') setProblem('enrolClosed');
        else if (next === 'authenticator') setStep('authenticator');
        else {
          const found = await startEnrolment();
          if (found) {
            setUri(found);
            setStep('enrol');
          } else setProblem('enrolFailed');
        }
      } else if (await verifyAuthenticatorCode(totp.trim())) {
        await signedIn();
      } else {
        setProblem(step === 'enrol' ? 'enrolFailed' : 'authenticatorRefused');
      }
    } finally {
      setBusy(false);
    }
  }

  const secret = secretOf(uri);
  return (
    <AuthLayout title={step === 'enrol' ? t('signIn.enrolTitle') : t('signIn.title')}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {step === 'email' ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">{t('signIn.email')}</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
        ) : null}
        {step === 'code' ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">{t('signIn.codeSentTo', { email })}</p>
            <Label htmlFor="code">{t('signIn.code')}</Label>
            <Input
              id="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </div>
        ) : null}
        {step === 'authenticator' || step === 'enrol' ? (
          <div className="flex flex-col gap-3">
            {step === 'enrol' ? (
              <>
                <p className="text-sm text-muted-foreground">{t('signIn.enrolHint')}</p>
                <QrCode value={uri} label={t('signIn.enrolQrLabel')} />
                <p className="text-center text-sm">
                  <span className="text-muted-foreground">{t('signIn.enrolKey')}: </span>
                  <code data-slot="enrol-key" className="break-all font-mono">
                    {secret}
                  </code>
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">{t('signIn.authenticatorHint')}</p>
            )}
            <Label htmlFor="totp">{t('signIn.authenticatorCode')}</Label>
            <Input
              id="totp"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              value={totp}
              onChange={(e) => setTotp(e.target.value)}
            />
          </div>
        ) : null}
        {problem ? (
          <p role="alert" className="text-sm text-destructive">
            {t(`signIn.${problem}`)}
          </p>
        ) : null}
        <Button type="submit" disabled={busy}>
          {step === 'email'
            ? t('signIn.sendCode')
            : step === 'code'
              ? t('signIn.next')
              : step === 'enrol'
                ? t('signIn.confirm')
                : t('signIn.verify')}
        </Button>
        {step === 'email' && typeof window.PublicKeyCredential === 'function' ? (
          <Button
            type="button"
            variant="outline"
            className="max-md:min-h-11"
            disabled={busy}
            onClick={() => void withPasskey()}
          >
            {t('signIn.passkey')}
          </Button>
        ) : null}
        {step !== 'email' ? (
          <Button
            type="button"
            variant="link"
            onClick={() => {
              setStep('email');
              setCode('');
              setTotp('');
              setProblem(null);
            }}
          >
            {t('signIn.useAnotherEmail')}
          </Button>
        ) : null}
        <LanguageSwitch appEnv={__APP_ENV__} />
      </form>
    </AuthLayout>
  );
}
