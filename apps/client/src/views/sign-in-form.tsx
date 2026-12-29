// The sign-in form of `/login`, `/accept-invitation` and the window that asks to sign in again: the
// email, then the emailed code, or where a password is accepted the email with it. It reads nothing itself: what the address accepts comes as
// `options`, where a finished sign-in leads is the caller's.
import { useTranslation } from '@erp/i18n';
import { Button, Checkbox, Input, Label } from '@erp/ui';
import { type FormEvent, type RefObject, useEffect, useRef, useState } from 'react';
import { type SigninRefusal, sendCode, signInWithCode } from '../api';
import { signInWithPassword } from '../password-calls';
import { keepChoice, keptChoice, type SigninOptions, type SigninView } from '../signin-options';
import { appCode } from './login-second-factor-calls';

type Problem =
  | 'sendFailed'
  | 'codeRefused'
  | 'passwordRefused'
  | `refusal.${Exclude<SigninRefusal, 'refused'>}`;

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
  /** The view to begin with, instead of the one used last here. */
  startWith?: SigninView | undefined;
  /** The address to begin with. */
  initialEmail?: string | undefined;
  /** "Forgotten or no password yet?" was pressed, with what stands in the address field. */
  onForgotten?: (email: string) => void;
  /** What the address accepts may have changed: the caller reads `options` again. */
  onOutdated?: () => void;
}

export function SignInForm(props: SignInFormProps) {
  const { options, fixedEmail, onSession, onChallenge, onOutdated } = props;
  const { t } = useTranslation('auth');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [typedEmail, setEmail] = useState(props.initialEmail ?? '');
  const [code, setCode] = useState('');
  const [choice, setChoice] = useState(keptChoice);
  const [view, setView] = useState<SigninView>(() => props.startWith ?? keptChoice().method);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const shownStep = useRef(step);
  const password = useRef<HTMLInputElement>(null);

  const email = fixedEmail ?? typedEmail.trim();
  const offersRemember = options?.remember === true;
  const offersCode = !options || options.methods.includes('email-code');
  const offersPassword = options?.methods.includes('password') === true;
  const byPassword = step === 'email' && offersPassword && (view === 'password' || !offersCode);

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

  /** Keeps the view used last on the device. */
  function keepMethod(method: SigninView): void {
    if (choice.method === method) return;
    const next = { ...choice, method };
    setChoice(next);
    keepChoice(next);
  }

  function changeView(to: SigninView): void {
    setView(to);
    setProblem(null);
    keepMethod(to);
    // The button pressed is gone.
    field.current?.focus();
  }

  const send = () =>
    run(async () => {
      keepMethod('email-code');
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

  const signInByPassword = () =>
    run(async () => {
      const typed = password.current?.value ?? '';
      keepMethod('password');
      const result = await signInWithPassword(email, typed, offersRemember && choice.remember);
      if (result === 'session') return onSession();
      if (result === 'challenge') return onChallenge();
      if (result === 'refused') return setProblem('passwordRefused');
      setProblem(`refusal.${result}`);
      if (START_AGAIN.includes(result)) onOutdated?.();
    });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    void (step === 'code' ? signIn() : byPassword ? signInByPassword() : send());
  }

  const alert = problem ? (
    <p role="alert" className="text-sm text-destructive">
      {t(problem)}
    </p>
  ) : null;

  if (!offersCode && !offersPassword) {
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
            autoComplete={byPassword ? 'username' : 'email'}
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
      {byPassword ? (
        <PasswordField
          id="password"
          label={t('password')}
          autoComplete="current-password"
          inputRef={password}
        />
      ) : null}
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
          {step === 'email' && !byPassword ? t('sendCode') : t('signIn')}
        </Button>
        {byPassword && props.onForgotten ? (
          <Button
            type="button"
            variant="link"
            disabled={busy}
            onClick={() => props.onForgotten?.(email)}
          >
            {t('forgotten')}
          </Button>
        ) : null}
        {step === 'email' && offersPassword && offersCode ? (
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => changeView(byPassword ? 'email-code' : 'password')}
          >
            {byPassword ? t('useCode') : t('usePassword')}
          </Button>
        ) : null}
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

export interface PasswordFieldProps {
  id: string;
  label: string;
  autoComplete: 'current-password' | 'new-password';
  inputRef: RefObject<HTMLInputElement | null>;
  describedBy?: string | undefined;
  invalid?: boolean;
}

/**
 * A field for a password, with a button that shows it. What is typed stays in the field alone
 * (React would copy a state into its markup) and goes when the browser leaves the page.
 */
export function PasswordField(props: PasswordFieldProps) {
  const { id, label, autoComplete, inputRef, describedBy, invalid } = props;
  const { t } = useTranslation('auth');
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const leave = () => {
      if (inputRef.current) inputRef.current.value = '';
    };
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, [inputRef]);
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id} className="font-semibold">
        {label}
      </Label>
      <Input
        ref={inputRef}
        id={id}
        type={shown ? 'text' : 'password'}
        autoComplete={autoComplete}
        autoCapitalize="none"
        spellCheck={false}
        dir="ltr"
        required
        aria-describedby={describedBy}
        aria-invalid={invalid}
        className="md:text-base"
      />
      <Button
        type="button"
        variant="link"
        size="sm"
        className="self-end"
        aria-controls={id}
        onClick={() => setShown(!shown)}
      >
        {shown ? t('hidePassword') : t('showPassword')}
      </Button>
    </div>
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
