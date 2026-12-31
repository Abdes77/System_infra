// `/login/password`: sets a first or a new password with a code from the person's email, with the
// search of `/login`. Where this address takes no passwords the page leads to the platform's own
// page, and names the workspace; where that takes none either, or the platform knows no workspace by
// this address (an app of another address, `app-kind.ts`), it says so and leads back. The
// password lives in its field alone, the code in this component's state: never in an address, a
// history entry, a store or a query cache. Before the code is accepted the page looks and asks the
// same for every address. A chunk of its own.
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import { AuthBrand, AuthLayout, Button, Input, Label } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearch } from '@tanstack/react-router';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { forgetBefore, loginHref, platformPasswordLink, workspaceLogin } from '../after-sign-in';
import { brandingQuery, type SigninRefusal } from '../api';
import { linksToPlatform } from '../app-kind';
import { isAppHost } from '../host';
import { forgetLeft, keptOf, type SigninSearch, wantedPath, withKept } from '../next-path';
import { goTo } from '../outgoing';
import { brokenRule, type PasswordRule, requestPasswordCode, setPassword } from '../password-calls';
import { announceSession } from '../session-signal';
import { readOptions, type SigninOptions } from '../signin-options';
import { appCode } from './login-second-factor-calls';
import { showSwitch } from './show-switch';
import { PasswordField } from './sign-in-form';
import { TOUCH } from './touch';

type Problem =
  | { at: 'code' }
  | { at: 'password'; rule: PasswordRule }
  | { at: 'form'; why: Exclude<SigninRefusal, 'refused'> };

const RULE_TEXT = {
  PASSWORD_TOO_SHORT: 'reset.tooShort',
  PASSWORD_TOO_LONG: 'reset.tooLong',
  password_equals_address: 'reset.isAddress',
} as const;

export function PasswordPage() {
  const { t } = useTranslation(['auth', 'common']);
  const router = useRouter();
  const search: SigninSearch = useSearch({ strict: false });
  const appHost = isAppHost();
  const branding = useQuery({ ...brandingQuery(), enabled: !appHost });

  /** Undefined while they are read, null without an answer. */
  const [options, setOptions] = useState<SigninOptions | null>();
  const turn = useRef(0);
  async function read(): Promise<void> {
    turn.current += 1;
    const mine = turn.current;
    const answer = await readOptions(search.workspace);
    if (mine === turn.current) setOptions((before) => answer ?? before ?? null);
  }
  useEffect(() => void read(), [search.workspace]);
  useEffect(forgetLeft, []);

  const [step, setStep] = useState<'email' | 'code' | 'done'>('email');
  const [typedEmail, setEmail] = useState(() => router.state.location.state.signinEmail ?? '');
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const password = useRef<HTMLInputElement>(null);
  const shownStep = useRef(step);
  const email = typedEmail.trim();

  // The field of a new step takes the focus: the button pressed is gone.
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    field.current?.focus();
  }, [step]);

  useEffect(() => {
    const leave = () => setCode('');
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, []);

  /** The page asked for, also the one kept without being named in the address. */
  const wanted = () => wantedPath(withKept(search, router.state.location.state));
  /** On the platform, asked by a workspace: the way back is that workspace's own sign-in page. */
  const workspace = appHost && search.workspace ? options?.workspace : null;
  /** What the history entry of `/login` is given. */
  const kept = () => keptOf(router.state.location.state);
  function back(): void {
    if (workspace && goTo(workspaceLogin(workspace.host, wanted()))) return;
    router.history.push(loginHref(search), kept());
  }

  async function run(work: () => Promise<void>): Promise<void> {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  }

  function refused(why: Exclude<SigninRefusal, 'refused'>): void {
    setProblem({ at: 'form', why });
    if (why === 'method') void read();
  }

  const send = () =>
    run(async () => {
      const result = await requestPasswordCode(email);
      if (result !== 'sent') return refused(result);
      setCode('');
      setStep('code');
    });

  const set = () =>
    run(async () => {
      const typed = password.current?.value ?? '';
      const rule = brokenRule(typed, email);
      if (rule) {
        setProblem({ at: 'password', rule });
        return password.current?.focus();
      }
      const result = await setPassword(email, appCode(code), typed);
      if (result === 'refused') {
        setProblem({ at: 'code' });
        return field.current?.focus();
      }
      if (
        result === 'PASSWORD_TOO_SHORT' ||
        result === 'PASSWORD_TOO_LONG' ||
        result === 'password_equals_address'
      ) {
        setProblem({ at: 'password', rule: result });
        return password.current?.focus();
      }
      if (result !== 'ok') return refused(result);
      // Every session of the person has ended, the one here too.
      forgetBefore(search);
      announceSession(null);
      setCode('');
      if (workspace) return setStep('done');
      router.history.replace(loginHref(search), {
        ...kept(),
        signinEmail: email,
        signinPasswordSet: true,
      });
    });

  function submit(event: FormEvent): void {
    event.preventDefault();
    void (step === 'email' ? send() : set());
  }

  const text = (of: string) => <p className="text-sm text-muted-foreground">{of}</p>;
  const backButton = (
    <Button type="button" variant="link" disabled={busy} onClick={back}>
      {t('reset.back')}
    </Button>
  );

  function body() {
    if (options === undefined) return text(t('secondFactor.hint.checking'));
    if (options === null) {
      return (
        <div className="flex flex-col gap-4">
          <p role="alert" className="text-sm text-destructive">
            {t('refusal.lost')}
          </p>
          <Button
            type="button"
            onClick={() => {
              setOptions(undefined);
              void read();
            }}
          >
            {t('secondFactor.tryAgain')}
          </Button>
          {backButton}
        </div>
      );
    }
    if (step === 'done') {
      return (
        <div className="flex flex-col gap-4">
          <p role="status" className="text-sm">
            {t('reset.doneElsewhere', { workspace: workspace?.name })}
          </p>
          <Button type="button" onClick={back}>
            {t('reset.toSignIn')}
          </Button>
        </div>
      );
    }
    if (!options.methods.includes('password')) {
      const domain = options.platformDomain;
      return (
        <div className="flex flex-col gap-4">
          {/* An app of another address has no link to the platform either (`linksToPlatform`). */}
          {appHost || !linksToPlatform() ? (
            text(t('reset.notAccepted'))
          ) : (
            <>
              {text(t('reset.onPlatform', { domain }))}
              <Button asChild>
                <a href={platformPasswordLink(options.platformUrl, wanted())}>
                  {t('reset.onPlatformLink', { domain })}
                </a>
              </Button>
            </>
          )}
          {backButton}
        </div>
      );
    }
    const passwordProblem = problem?.at === 'password' ? problem.rule : null;
    return (
      <form onSubmit={submit} className="flex flex-col gap-5">
        {step === 'email' ? (
          <>
            {text(t('reset.intro'))}
            <div className="flex flex-col gap-2">
              <Label htmlFor="email" className="font-semibold">
                {t('email')}
              </Label>
              <Input
                ref={field}
                id="email"
                type="email"
                autoComplete="username"
                placeholder={t('emailPlaceholder')}
                required
                className="md:text-base"
                value={typedEmail}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </>
        ) : (
          <>
            <p id="code-sent" className="text-sm break-words text-muted-foreground">
              {t('reset.codeSent', { email })}
            </p>
            {/* For the password manager: whose password the next field holds. */}
            <input hidden readOnly autoComplete="username" value={email} />
            <div className="flex flex-col gap-2">
              <Label htmlFor="code" className="font-semibold">
                {t('code')}
              </Label>
              <Input
                ref={field}
                id="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                dir="ltr"
                required
                aria-invalid={problem?.at === 'code'}
                aria-describedby={problem?.at === 'code' ? 'code-problem' : 'code-sent'}
                className="md:text-base"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              {problem?.at === 'code' ? (
                <p id="code-problem" role="alert" className="text-sm text-destructive">
                  {t('codeRefused')}
                </p>
              ) : null}
            </div>
            <div className="flex flex-col gap-2">
              <PasswordField
                id="new-password"
                label={t('reset.newPassword')}
                autoComplete="new-password"
                inputRef={password}
                invalid={passwordProblem !== null}
                describedBy={passwordProblem ? 'password-problem password-rules' : 'password-rules'}
              />
              <p id="password-rules" className="text-sm text-muted-foreground">
                {t('reset.rules')}
              </p>
              {passwordProblem ? (
                <p id="password-problem" role="alert" className="text-sm text-destructive">
                  {t(RULE_TEXT[passwordProblem])}
                </p>
              ) : null}
            </div>
            {text(t('reset.signsOut'))}
          </>
        )}
        {problem?.at === 'form' ? (
          <p role="alert" className="text-sm text-destructive">
            {t(`refusal.${problem.why}`)}
          </p>
        ) : null}
        <div className="flex flex-col gap-2">
          <Button type="submit" disabled={busy}>
            {step === 'email' ? t('sendCode') : t('reset.submit')}
          </Button>
          {step === 'code' ? (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setProblem(null);
                setCode('');
                setStep('email');
              }}
            >
              {t('useAnotherEmail')}
            </Button>
          ) : null}
          {backButton}
        </div>
      </form>
    );
  }

  return (
    <main className={TOUCH}>
      <AuthLayout
        logo={
          <AuthBrand
            name={branding.data?.name ?? t('common:brand')}
            logoUrl={branding.data?.logoUrl}
          />
        }
        title={<h1>{t('reset.title')}</h1>}
      >
        <div className="flex flex-col gap-4">
          {body()}
          <LanguageSwitch appEnv={showSwitch} />
        </div>
      </AuthLayout>
    </main>
  );
}
