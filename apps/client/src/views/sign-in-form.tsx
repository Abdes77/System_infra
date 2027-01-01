// The sign-in form of `/login`, `/accept-invitation` and the window that asks to sign in again: the
// email, then the emailed code, or where a password is accepted the email with it; under them the
// passkey, Google and Microsoft, which work on the platform address and are links to it on a
// workspace. It reads nothing itself: what the address accepts comes as `options`, where a finished
// sign-in leads is the caller's.
import { useTranslation } from '@erp/i18n';
import { navIcon } from '@erp/runtime';
import { Button, Checkbox, Input, Label, Separator } from '@erp/ui';
import {
  type ComponentProps,
  type FormEvent,
  Fragment,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { type PlatformLinkOptions, platformHref, platformLink } from '../after-sign-in';
import { type SigninRefusal, sendCode, signInWithCode } from '../api';
import { linksToPlatform, SignInNote } from '../app-kind';
import { isAppHost } from '../host';
import {
  type KeptPage,
  PLATFORM_METHODS,
  type PlatformMethod,
  type SigninSearch,
} from '../next-path';
import { signInWithPassword } from '../password-calls';
import { keepChoice, keptChoice, type SigninOptions, type SigninView } from '../signin-options';
import { leaveFor, type SocialMethod, type SocialRefusal } from '../social-calls';
import { useEmptied } from '../use-emptied';
import { appCode } from './login-second-factor-calls';

type Problem =
  | 'sendFailed'
  | 'codeRefused'
  | 'passwordRefused'
  | `refusal.${Exclude<SigninRefusal, 'refused'>}`;

/** What stands above the methods: why one of the platform's methods did not work. */
export interface SigninNotice {
  text:
    | SocialRefusal
    | `refusal.${Exclude<SigninRefusal, 'refused'>}`
    | 'passkey.refused'
    | 'passkey.closed';
  /** The provider it is about; without one the sentence names both. */
  provider?: SocialMethod | undefined;
}

/** Whether this browser knows passkeys at all; asked without the library. */
const hasPasskeys = () => typeof globalThis.PublicKeyCredential === 'function';

/** Whether the page runs as the installed app, in a window of its own. */
export const isInstalled = () =>
  globalThis.matchMedia?.('(display-mode: standalone)').matches === true;

/** So long the page waits to be left; then its buttons work again. */
const LEAVE_MS = 8_000;

/** Resolves when the page is still here after that time, or here again by "Back". */
const stillHere = () =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener('pageshow', back);
      resolve();
    };
    const back = (event: PageTransitionEvent) => event.persisted && done();
    const timer = setTimeout(done, LEAVE_MS);
    window.addEventListener('pageshow', back);
  });

/** After these the same code cannot help any more: the form starts again at the email. */
const START_AGAIN: readonly SigninRefusal[] = ['network', 'method', 'sso', 'again'];

export interface SignInFormProps {
  /** The answer of `readOptions`; null while there is none: the emailed code alone. */
  options: SigninOptions | null;
  /** The address of the person who signs in again; it cannot be changed. */
  fixedEmail?: string;
  /** Signed in. The form stays busy until it is done. */
  onSession: () => void | Promise<void>;
  /** Before the ids of the fields: over a page with fields of its own none may be there twice. */
  idPrefix?: string;
  /** A first factor is about to go out: with its answer the session of before may be gone. */
  onFactor?: (() => void) | undefined;
  /** It came to neither a session nor a challenge. */
  onNoFactor?: ((why: SigninRefusal | 'closed') => void) | undefined;
  /** The first factor was right and the authenticator is asked for next; there is no session yet. */
  onChallenge: () => void;
  /** The view to begin with, instead of the one used last here. */
  startWith?: SigninView | undefined;
  /** The address to begin with. */
  initialEmail?: string | undefined;
  /** "Forgotten or no password yet?" was pressed, with what stands in the address field. */
  onForgotten?: (email: string) => void;
  /**
   * Where the sign-in leads, for the links to the platform address and for Google and Microsoft,
   * which leave the page. Without it neither is offered.
   */
  search?: SigninSearch | undefined;
  /** The page kept for one person, for the same links (`KeptPage`). */
  kept?: KeptPage | undefined;
  /** A workspace's links open a tab of their own, so that the page with the form stays. */
  inNewTab?: boolean;
  /** The platform's method to begin with: a provider starts by itself, once. */
  beginWith?: PlatformMethod | undefined;
  /** A provider is about to be started. */
  onLeave?: () => void;
  /** Why the person is here again; gone with the next try. */
  notice?: SigninNotice | undefined;
  /** What the address accepts may have changed: the caller reads `options` again. */
  onOutdated?: () => void;
}

export function SignInForm(props: SignInFormProps) {
  const { options, fixedEmail, onSession, onChallenge, onOutdated, search } = props;
  const { t } = useTranslation('auth');
  const id = (name: string) => `${props.idPrefix ?? ''}${name}`;
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [typedEmail, setEmail] = useState(props.initialEmail ?? '');
  const [code, setCode] = useState('');
  const [choice, setChoice] = useState(() => {
    const kept = keptChoice();
    // Whoever comes for one of the platform's methods chose on the page before, ticked or not:
    // what was ticked here another time does not make this sign-in last longer.
    if (props.beginWith) return { ...kept, remember: search?.remember === 1 };
    // Ticked on the workspace's page.
    return search?.remember ? { ...kept, remember: true } : kept;
  });
  const [chosenView, setView] = useState(props.startWith);
  const [begin] = useState(props.beginWith);
  const [notice, setNotice] = useState(props.notice);
  /** The provider the page is being left for. */
  const [leaving, setLeaving] = useState<SocialMethod | null>(null);
  const [installed] = useState(isInstalled);
  const onPlatform = isAppHost();
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  const shownStep = useRef(step);
  const password = useRef<HTMLInputElement>(null);

  const email = fixedEmail ?? typedEmail.trim();
  const offersRemember = options?.remember === true;
  const offersCode = !options || options.methods.includes('email-code');
  const offersPassword = options?.methods.includes('password') === true;
  /** On the platform address: whether the workspace that will open takes the method too. */
  const suits = (method: string) => options?.workspaceMethods?.includes(method) !== false;
  // One of the two typed ways suits: its view comes first, until the person changes it.
  const suited: SigninView | undefined =
    suits('password') === suits('email-code')
      ? undefined
      : suits('password')
        ? 'password'
        : 'email-code';
  const view = chosenView ?? suited ?? choice.method;
  const byPassword = step === 'email' && offersPassword && (view === 'password' || !offersCode);

  // The field of a new step takes the focus: the button pressed may be gone, or mean another thing.
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    field.current?.focus();
  }, [step]);

  // A page the browser keeps in memory comes back without the code.
  useEffect(() => {
    const leave = () => flushSync(() => setCode(''));
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, []);

  function toEmail(why: Problem | null): void {
    setStep('email');
    setCode('');
    setProblem(why);
  }

  /** One call at a time; what was typed stays whatever comes of it. */
  async function run(work: () => Promise<void>): Promise<void> {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setProblem(null);
    setNotice(undefined);
    try {
      await work();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  /** Sends a first factor; the caller hears of it before, and when it came to nothing. */
  async function factor<R extends 'session' | 'challenge' | 'closed' | SigninRefusal>(
    send: () => Promise<R>,
  ): Promise<R> {
    props.onFactor?.();
    const result = await send();
    if (result !== 'session' && result !== 'challenge') props.onNoFactor?.(result);
    return result;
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
      const result = await factor(() =>
        signInWithCode(email, appCode(code), offersRemember && choice.remember),
      );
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
      const result = await factor(() =>
        signInWithPassword(email, typed, offersRemember && choice.remember),
      );
      if (result === 'session') return onSession();
      if (result === 'challenge') return onChallenge();
      if (result === 'refused') return setProblem('passwordRefused');
      setProblem(`refusal.${result}`);
      if (START_AGAIN.includes(result)) onOutdated?.();
    });

  // The box is on the page only where it is offered; before that the workspace's page decided.
  const staysOnPlatform = offersRemember ? choice.remember : search?.remember === 1;

  const byPasskey = () =>
    run(async () => {
      const calls = await import('../passkey').catch(() => null);
      const result = calls ? await factor(() => calls.signInWithPasskey(staysOnPlatform)) : 'lost';
      if (result === 'session') return onSession();
      if (result === 'challenge') return onChallenge();
      if (result === 'closed' || result === 'refused') {
        return setNotice({ text: `passkey.${result}` });
      }
      setNotice({ text: `refusal.${result}` });
      if (START_AGAIN.includes(result)) onOutdated?.();
    });

  const byProvider = (provider: SocialMethod, remember: boolean) =>
    run(async () => {
      setLeaving(provider);
      props.onLeave?.();
      const result = await leaveFor(provider, search ?? {}, remember);
      if (result === 'leaving') await stillHere();
      setLeaving(null);
      if (result === 'leaving') return;
      const text = result === 'refused' ? 'provider.failed' : (`refusal.${result}` as const);
      setNotice({ text, provider });
      if (START_AGAIN.includes(result)) onOutdated?.();
    });

  const begun = useRef(false);
  useEffect(() => {
    if (begun.current || !begin) return;
    begun.current = true;
    // Browsers want a press before their dialog; its code is there by then.
    if (begin === 'passkey') void import('../passkey').catch(() => {});
    else void byProvider(begin, search?.remember === 1);
  }, []);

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

  const typed = offersCode || offersPassword;
  const offered = (method: PlatformMethod) =>
    // Without an answer yet the one the person came for has its button all the same.
    (options?.methods.includes(method) ?? method === begin) &&
    (method !== 'passkey' || hasPasskeys()) &&
    (onPlatform || linksToPlatform()) &&
    (search !== undefined || (onPlatform && method === 'passkey'));
  const ways = PLATFORM_METHODS.filter(offered);
  ways.sort((a, b) => Number(suits(b)) - Number(suits(a)));
  const typedSuits =
    !typed || (offersCode && suits('email-code')) || (offersPassword && suits('password'));
  /** Above what is typed: the method the person came for, or those the workspace takes. */
  const first = ways.filter((method) =>
    begin && ways.includes(begin) ? method === begin : !typedSuits && !installed && suits(method),
  );
  const others = ways.filter((method) => !first.includes(method));
  /** Those that leave the installed app: a provider's page, and from a workspace every one. */
  const leaves = (method: PlatformMethod) =>
    (installed || props.inNewTab === true) && (!onPlatform || method !== 'passkey');
  /** Those that open a tab of their own. */
  const opens = props.inNewTab === true && !onPlatform;
  const leaver = [...first, ...others].find(leaves);

  const buttons = (methods: PlatformMethod[]) =>
    methods.length === 0 ? null : (
      <div className="flex flex-col gap-2">
        {methods.map((method) => {
          const Icon = navIcon(method === 'passkey' ? 'key-round' : 'globe');
          const large = method === begin && first.includes(method);
          const look = {
            variant: large ? 'default' : 'outline',
            size: large ? 'lg' : 'default',
            className: 'h-auto min-h-9 whitespace-normal',
            'aria-describedby': leaves(method) ? id('leaves-app') : undefined,
          } as const;
          const label = (
            <>
              {Icon ? <Icon aria-hidden="true" /> : null}
              {t(`with.${method}`)}
            </>
          );
          return (
            <Fragment key={method}>
              {method === leaver ? (
                <p id={id('leaves-app')} className="text-sm text-muted-foreground">
                  {t(opens ? 'again.newTab' : 'leavesApp')}
                </p>
              ) : null}
              {onPlatform ? (
                <Button
                  type="button"
                  {...look}
                  disabled={busy}
                  onClick={() =>
                    void (method === 'passkey' ? byPasskey() : byProvider(method, staysOnPlatform))
                  }
                >
                  {label}
                </Button>
              ) : (
                <PlatformAnchor
                  method={method}
                  options={{
                    platformUrl: options?.platformUrl ?? '',
                    search: search ?? {},
                    remember: offersRemember && choice.remember,
                    kept: props.kept,
                  }}
                  look={look}
                  inNewTab={opens}
                >
                  {label}
                </PlatformAnchor>
              )}
            </Fragment>
          );
        })}
      </div>
    );

  const box = offersRemember ? (
    <div className="flex items-center gap-2">
      <Checkbox
        id={id('stay-signed-in')}
        checked={choice.remember}
        onCheckedChange={(on) => {
          const next = { ...choice, remember: on === true };
          setChoice(next);
          keepChoice(next);
        }}
      />
      <Label htmlFor={id('stay-signed-in')}>{t('staySignedIn')}</Label>
    </div>
  ) : null;

  const shown: SigninNotice['text'] | 'passkey.unsupported' | undefined =
    notice?.text ??
    (begin !== 'passkey' || busy
      ? undefined
      : !hasPasskeys()
        ? 'passkey.unsupported'
        : options && !options.methods.includes('passkey')
          ? 'refusal.method'
          : undefined);
  const quiet = shown === 'passkey.closed' || shown === 'passkey.unsupported';
  const about = shown ? (
    <p
      role={quiet ? 'status' : 'alert'}
      className={`text-sm ${quiet ? 'text-muted-foreground' : 'text-destructive'}`}
    >
      {t(shown, { provider: t(`provider.${notice?.provider ?? 'either'}`) })}
    </p>
  ) : null;

  const atCode = step === 'code';
  return (
    <div className="flex flex-col gap-5">
      {about}
      {leaving ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('provider.leaving', { provider: t(`provider.${leaving}`) })}
        </p>
      ) : null}
      {atCode ? null : buttons(first)}
      {!atCode && first.length > 0 && (typed || others.length > 0) ? <Or text={t('or')} /> : null}
      {typed ? (
        <form onSubmit={submit} className="flex flex-col gap-5">
          {step === 'email' ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor={id('email')} className="font-semibold">
                {t('email')}
              </Label>
              <Input
                ref={field}
                id={id('email')}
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
              <p id={id('code-sent')} className="text-sm break-words text-muted-foreground">
                {t('codeSentTo', { email })}
              </p>
              <div className="flex flex-col gap-2">
                <Label htmlFor={id('code')} className="font-semibold">
                  {t('code')}
                </Label>
                <Input
                  ref={field}
                  id={id('code')}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  aria-describedby={id('code-sent')}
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
              id={id('password')}
              label={t('password')}
              autoComplete="current-password"
              inputRef={password}
            />
          ) : null}
          {box}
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
      ) : (
        <>
          {alert}
          {ways.length > 0 ? box : <p className="text-sm text-muted-foreground">{t('noWayIn')}</p>}
        </>
      )}
      {!atCode && typed && others.length > 0 ? <Or text={t('or')} /> : null}
      {atCode ? null : buttons(others)}
    </div>
  );
}

/** The line between two kinds of methods. */
function Or({ text }: { text: string }) {
  const line = <Separator className="flex-1 data-[orientation=horizontal]:w-auto" />;
  return (
    <div className="flex items-center gap-3 text-sm text-muted-foreground">
      {line}
      {text}
      {line}
    </div>
  );
}

interface PlatformAnchorProps {
  method: PlatformMethod;
  options: PlatformLinkOptions;
  look: Omit<ComponentProps<typeof Button>, 'children'>;
  inNewTab: boolean;
  children: ReactNode;
}

/** A workspace's link to a method that works on the platform address. */
function PlatformAnchor({ method, options, look, inNewTab, children }: PlatformAnchorProps) {
  return (
    <Button asChild {...look}>
      {/* A wanted path the link has no room for is kept when the person goes, not before. */}
      <a
        href={platformHref(method, options).href}
        {...(inNewTab ? { target: '_blank', rel: 'noopener' } : {})}
        onClick={() => void platformLink(method, options)}
      >
        {children}
      </a>
    </Button>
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
  useEmptied(inputRef);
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
      <SignInNote />
      {options?.methods.some((method) => method !== 'email-code') ? (
        <p className="max-w-sm text-center text-sm text-muted-foreground">
          {t('securedBy', { domain: options.platformDomain })}
        </p>
      ) : null}
    </>
  );
}
