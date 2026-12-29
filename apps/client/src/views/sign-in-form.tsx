// The sign-in form of `/login`, `/accept-invitation` and the window that asks to sign in again: the
// email, then the emailed code. It reads nothing itself: what the address accepts comes as
// `options`, where a finished sign-in leads is the caller's.
import { useTranslation } from '@erp/i18n';
import { Button, Checkbox, Input, Label } from '@erp/ui';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { type SigninRefusal, sendCode, signInWithCode } from '../api';
import { keepChoice, keptChoice, type SigninOptions, type SigninView } from '../signin-options';
import { appCode } from './login-second-factor-calls';

type Problem = 'sendFailed' | 'codeRefused' | `refusal.${Exclude<SigninRefusal, 'refused'>}`;

/** After these the same code cannot help any more: the form starts again at the email. */
const START_AGAIN: readonly SigninRefusal[] = ['network', 'method', 'sso', 'again'];

export interface SignInFormProps {
  /** The answer of `readOptions`; null while there is none: the emailed code alone. */
  options: SigninOptions | null;
  /** The address of the person who signs in again; it cannot be changed. */
  fixedEmail?: string;
  /** Signed in. The form stays busy until it is done. */
  onSession: () => void | Promise<void>;
  /** The first factor was right and the authenticator is asked for next; there is no session yet. */
  onChallenge: () => void;
  /** The view to begin with, instead of the one used last here. The emailed code is the only one. */
  startWith?: SigninView;
  /** What the address accepts may have changed: the caller reads `options` again. */
  onOutdated?: () => void;
}

export function SignInForm(props: SignInFormProps) {
  const { options, fixedEmail, onSession, onChallenge, onOutdated } = props;
  const { t } = useTranslation('auth');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [typedEmail, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [choice, setChoice] = useState(keptChoice);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const shownStep = useRef(step);

  const email = fixedEmail ?? typedEmail.trim();
  const offersRemember = options?.remember === true;

  // The field of a new step takes the focus: the button pressed may be gone, or mean another thing.
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    field.current?.focus();
  }, [step]);

  function toEmail(why: Problem | null): void {
    setStep('email');
    setCode('');
    setProblem(why);
  }

  /** One call at a time; what was typed stays whatever comes of it. */
  async function run(work: () => Promise<void>): Promise<void> {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  }

  const send = () =>
    run(async () => {
      if (await sendCode(email)) {
        setCode('');
        return setStep('code');
      }
      setProblem('sendFailed');
      onOutdated?.();
    });

  const signIn = () =>
    run(async () => {
      const result = await signInWithCode(email, appCode(code), offersRemember && choice.remember);
      if (result === 'session') return onSession();
      if (result === 'challenge') return onChallenge();
      if (result === 'refused') return setProblem('codeRefused');
      if (!START_AGAIN.includes(result)) return setProblem(`refusal.${result}`);
      toEmail(`refusal.${result}`);
      onOutdated?.();
    });

  function submit(event: FormEvent) {
    event.preventDefault();
    void (step === 'email' ? send() : signIn());
  }

  const alert = problem ? (
    <p role="alert" className="text-sm text-destructive">
      {t(problem)}
    </p>
  ) : null;

  if (options && !options.methods.includes('email-code')) {
    return (
      <div className="flex flex-col gap-5">
        {alert}
        <p className="text-sm text-muted-foreground">{t('noWayIn')}</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      {step === 'email' ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor="email" className="font-semibold">
            {t('email')}
          </Label>
          <Input
            ref={field}
            id="email"
            type="email"
            autoComplete="email"
            placeholder={t('emailPlaceholder')}
            required
            readOnly={fixedEmail !== undefined}
            className="md:text-base"
            value={fixedEmail ?? typedEmail}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
      ) : (
        <>
          <p id="code-sent" className="text-sm break-words text-muted-foreground">
            {t('codeSentTo', { email })}
          </p>
          <div className="flex flex-col gap-2">
            <Label htmlFor="code" className="font-semibold">
              {t('code')}
            </Label>
            <Input
              ref={field}
              id="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              aria-describedby="code-sent"
              required
              className="md:text-base"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </div>
        </>
      )}
      {offersRemember ? (
        <div className="flex items-center gap-2">
          <Checkbox
            id="stay-signed-in"
            checked={choice.remember}
            onCheckedChange={(on) => {
              const next = { ...choice, remember: on === true };
              setChoice(next);
              keepChoice(next);
            }}
          />
          <Label htmlFor="stay-signed-in">{t('staySignedIn')}</Label>
        </div>
      ) : null}
      {alert}
      <div className="flex flex-col gap-2">
        <Button type="submit" disabled={busy}>
          {step === 'email' ? t('sendCode') : t('signIn')}
        </Button>
        {step === 'code' ? (
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => (fixedEmail === undefined ? toEmail(null) : void send())}
          >
            {fixedEmail === undefined ? t('useAnotherEmail') : t('newCode')}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/** What stands under the card of a page with the form (`footer` of `AuthLayout`). */
export function UnderSignIn({ options }: { options: SigninOptions | null }) {
  const { t } = useTranslation('auth');
  return (
    <>
      {/* The place of <SignInNote /> (track TUI19): directly under the card, above the line below. */}
      {options?.methods.some((method) => method !== 'email-code') ? (
        <p className="max-w-sm text-center text-sm text-muted-foreground">
          {t('securedBy', { domain: options.platformDomain })}
        </p>
      ) : null}
    </>
  );
}
