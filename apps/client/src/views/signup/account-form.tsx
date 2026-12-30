// Signing in on the signup pages themselves: the email address, then the emailed code. The page
// around it stays where it is, so nothing the visitor was doing there is lost on the way. Who has an
// authenticator goes on to `/login/second-factor`, which comes back to the page.
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import { Button, Input, Label } from '@erp/ui';
import { useRouter } from '@tanstack/react-router';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { type SigninRefusal, sendCode, signInWithCode } from '../../api';
import { secondFactorTo, toChallenge } from '../../next-path';
import { showSwitch } from '../show-switch';

type Problem = 'sendFailed' | 'generic' | SigninRefusal | null;

export function AccountForm({
  notice,
  takesFocus = notice !== undefined,
  here,
  onSignedIn,
}: {
  /** Why the visitor is asked to sign in; none when they have only just come. */
  notice?: string | undefined;
  /** Whether the first field has the focus when the form opens; with a notice it has. */
  takesFocus?: boolean;
  /** The address of the page around the form, for the way back from the second factor. */
  here: string;
  onSignedIn: () => Promise<void>;
}) {
  const { t } = useTranslation(['billing', 'auth']);
  const router = useRouter();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<Problem>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(notice);
  const field = useRef<HTMLInputElement>(null);

  // The button is disabled while an answer is awaited, which drops its focus, and the next step has
  // another field. A first opening moves nothing.
  const moved = useRef(takesFocus);
  useEffect(() => {
    if (moved.current && !busy) field.current?.focus();
  }, [step, busy]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    moved.current = true;
    setBusy(true);
    setProblem(null);
    setSaid(undefined);
    try {
      if (step === 'email') {
        if (await sendCode(email.trim())) setStep('code');
        else setProblem('sendFailed');
      } else {
        const result = await signInWithCode(email.trim(), code.trim());
        if (result === 'challenge') toChallenge(router.history, secondFactorTo(here));
        else if (result === 'session') await onSignedIn();
        else setProblem(result);
      }
    } catch {
      // No answer at all.
      setProblem(step === 'email' ? 'sendFailed' : 'generic');
    }
    setBusy(false);
  }

  /** After the code was right the refusals have the sign-in form's own texts. */
  const wordsOf = (is: NonNullable<Problem>): string => {
    if (is === 'refused') return t('billing:signup.codeRefused');
    if (is === 'sendFailed' || is === 'generic') return t(`billing:signup.${is}`);
    return t(`auth:refusal.${is}`);
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {said ? (
        <p role="alert" className="text-sm">
          {said}
        </p>
      ) : null}
      {step === 'email' ? (
        <div key="email" className="flex flex-col gap-2">
          <Label htmlFor="email">{t('auth:email')}</Label>
          <Input
            id="email"
            ref={field}
            className="max-md:h-11"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
      ) : (
        <div key="code" className="flex flex-col gap-2">
          <p id="code-note" className="text-sm text-muted-foreground">
            {t('auth:codeSentTo', { email: email.trim() })}
          </p>
          <Label htmlFor="code">{t('auth:code')}</Label>
          <Input
            id="code"
            ref={field}
            className="max-md:h-11"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            value={code}
            aria-describedby="code-note"
            onChange={(e) => setCode(e.target.value)}
          />
        </div>
      )}
      {problem ? (
        <p role="alert" className="text-sm text-destructive">
          {wordsOf(problem)}
        </p>
      ) : null}
      <Button type="submit" className="max-md:h-11" disabled={busy}>
        {step === 'email' ? t('auth:sendCode') : t('billing:signup.verify')}
      </Button>
      {step === 'code' ? (
        <Button
          type="button"
          variant="link"
          className="max-md:h-11"
          onClick={() => {
            setStep('email');
            setCode('');
            setProblem(null);
          }}
        >
          {t('auth:useAnotherEmail')}
        </Button>
      ) : null}
      <LanguageSwitch appEnv={showSwitch} />
    </form>
  );
}
