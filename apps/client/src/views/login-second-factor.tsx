// `/login/second-factor?next=<path>`: the step after a first factor. Someone with an authenticator
// enters its code, or a backup code; someone whose workspace requires one sets it up, keeps the
// backup codes and goes on. With `setup=1` someone who is signed in sets one up of their own free
// will. What the server's answers mean is in `login-second-factor-calls.ts`.
//
// The secret and the backup codes live in this component's state only, the password and typed codes
// in their field only:
// never in the address, the history entry, a store, a message to another tab, the console or an
// error. They go when their view goes, and when the browser leaves the page. An error reporter
// added to the client must leave this page out of its recordings. This page never signs out: that
// would empty the unsent changes of the device.
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import { AuthLayout, BrandMark, Button, Checkbox, Input, Label } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useBlocker, useRouter, useSearch } from '@tanstack/react-router';
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { goOnAfterSignIn, loginHref, passwordHref } from '../after-sign-in';
import { brandingQuery } from '../api';
import { isAppHost } from '../host';
import { forgetLeft, type SigninSearch } from '../next-path';
import { tellFactor } from '../session-signal';
import { useFactorEnd } from '../use-factor-end';
import {
  type Account,
  appCode,
  backupCode,
  type EndedWhy,
  type Enrolment,
  enable,
  type Refusal,
  readAccount,
  readSession,
  verify,
} from './login-second-factor-calls';
import { QrCode } from './login-second-factor-qr';
import { showSwitch } from './show-switch';

type View =
  | { name: 'checking' }
  | { name: 'code' }
  /** `half`: the authenticator was never confirmed, only a backup code works. */
  | { name: 'backup'; half?: boolean }
  /** `otherTab`: a second tab made a new secret, this tab's is dead. */
  | { name: 'intro'; otherTab?: boolean }
  /** `setup`: this person has an authenticator already. */
  | { name: 'already' }
  | { name: 'password' }
  | { name: 'scan'; enrolment: Enrolment }
  /** `signedIn` false: the sign-in was lost, the authenticator may be set up all the same. */
  | { name: 'codes'; codes: string[]; signedIn: boolean }
  | { name: 'ended'; why: EndedWhy }
  | { name: 'unavailable' };

type Problem =
  | { key: 'wrongCode' | 'wrongBackup' | 'wrongPassword' | 'network' | 'later' | 'general' }
  | { key: 'wait'; seconds: number };

/** Tells the other tabs of this browser that a new secret replaced theirs; the word is all it says. */
const CHANNEL = 'erp-second-factor';
const STARTED = 'started';

const CODES_FILE = 'backup-codes.txt';

export function SecondFactorPage() {
  const { t } = useTranslation(['auth', 'common']);
  const router = useRouter();
  const search: SigninSearch = useSearch({ strict: false });
  const appHost = isAppHost();
  const branding = useQuery({ ...brandingQuery(), enabled: !appHost });

  const [view, setView] = useState<View>({ name: 'checking' });
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  /** The answer to the first code whose effect is not known: the server could not be asked. */
  const [unsettled, setUnsettled] = useState<Refusal | null>(null);
  const [saved, setSaved] = useState(false);
  /** How often leaving was refused because the codes are not saved. */
  const [reminded, setReminded] = useState(0);

  const heading = useRef<HTMLHeadingElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLButtonElement>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  /** The codes are saved, or there are none on screen: leaving is free. */
  const savedNow = useRef(true);
  /** One call at a time. */
  const calling = useRef(false);
  /** Grows when the page is left or its secret dropped: an answer from before changes nothing. */
  const epoch = useRef(0);
  /** Calls without an answer, one after the other. */
  const lost = useRef(0);
  /** A first code of this secret got no answer: the server may have accepted it. */
  const maybeAccepted = useRef(false);
  /** Whose session was here when the page asked: read only where that matters. */
  const account = useRef<Account | null>(null);
  /** With `setup`: the session was a full one from the start, so a full one says nothing new. */
  const ownWill = useRef(false);
  const shown = useRef(view);
  shown.current = view;
  useFactorEnd();

  /** The field holds what is typed, and nothing else does: React would copy a state into its markup. */
  const typed = () => field.current?.value ?? '';
  const emptyField = () => {
    if (field.current) field.current.value = '';
  };

  /** A new view; everything typed or shown before is gone. */
  function show(to: View): void {
    if (to.name === 'scan') maybeAccepted.current = false;
    savedNow.current = to.name !== 'codes';
    // A fresh sign-in the other tabs wait for (`again` of the page before) came to nothing.
    if (to.name === 'ended') tellFactor(false);
    setSaved(false);
    setReminded(0);
    emptyField();
    setProblem(null);
    setUnsettled(null);
    setView(to);
  }

  /** Runs one call; `live` tells whether its answer still counts. */
  async function run(work: (live: () => boolean) => Promise<void>): Promise<void> {
    if (calling.current) return;
    calling.current = true;
    setBusy(true);
    setProblem(null);
    const mine = epoch.current;
    const live = () => epoch.current === mine;
    try {
      await work(live);
    } finally {
      if (live()) {
        calling.current = false;
        setBusy(false);
      }
    }
  }

  /** Answers still under way no longer count. */
  function giveUp(): void {
    epoch.current += 1;
    calling.current = false;
    setBusy(false);
  }

  /** Signed in: on to the wanted page, with nothing left of the person before. */
  function goOn(): void {
    tellFactor(false);
    show({ name: 'checking' });
    void goOnAfterSignIn(router, { ...search, next: search.next ?? '/' });
  }

  /**
   * Somebody is signed in here, and nothing says that they did it on this page. On this address
   * that is enough; into a workspace nobody goes with it unasked, so the sign-in page asks.
   */
  function signedInAlready(): void {
    if (!search.workspace) goOn();
    else {
      show({ name: 'checking' });
      router.history.replace(loginHref({ ...search, again: undefined }));
    }
  }

  /** From the backup codes, which may have been on the screen for long. */
  const goOnFromCodes = () =>
    run(async (live) => {
      const now = search.workspace ? await readAccount() : null;
      if (!live()) return;
      if (now?.id === account.current?.id) goOn();
      else signedInAlready();
    });

  /** To the sign-in page, which must not lead on by itself where a session is still there. */
  function signInAgain(): void {
    tellFactor(false);
    const again = search.workspace || ownWill.current ? 1 : undefined;
    show({ name: 'checking' });
    router.history.replace(loginHref({ ...search, again }));
  }

  /** Away from a set-up that nobody has to finish. */
  function notNow(): void {
    if (!search.workspace) goOn();
    else {
      show({ name: 'checking' });
      router.history.replace('/');
    }
  }

  const check = () =>
    run(async (live) => {
      const answer = await readSession();
      if (!live()) return;
      if (!answer) return setProblem({ key: 'network' });
      ownWill.current = answer.session === 'full' && search.setup === 1;
      if (answer.session === 'full' && !ownWill.current) return signedInAlready();
      if (ownWill.current || (answer.session === 'pending' && search.workspace)) {
        const here = await readAccount();
        if (!live()) return;
        if (!here) return here === null ? signInAgain() : setProblem({ key: 'network' });
        account.current = here;
        if (ownWill.current && here.authenticator) return show({ name: 'already' });
      }
      if (answer.session !== 'none') {
        return show({ name: answer.authenticator ? 'intro' : 'unavailable' });
      }
      // A challenge has no session: only the sign-in page's marker tells it from a stranger.
      if (router.state.location.state.secondFactor === 'challenge') return show({ name: 'code' });
      signInAgain();
    });

  function wrong(key: 'wrongCode' | 'wrongBackup' | 'wrongPassword'): void {
    emptyField();
    setProblem({ key });
    field.current?.focus();
  }

  /** What an answer other than "ok" leads to, outside `scan`. */
  async function refused(out: Refusal, live: () => boolean): Promise<void> {
    if (out.is !== 'lost') lost.current = 0;
    switch (out.is) {
      case 'wrong':
        return wrong(out.problem);
      case 'again':
        return setProblem({ key: 'general' });
      case 'wait':
        return setProblem({ key: 'wait', seconds: out.seconds });
      case 'unavailable':
        return show({ name: 'unavailable' });
      case 'halfEnrolled':
        return show({ name: 'backup', half: true });
      case 'ended':
        return show({ name: 'ended', why: out.why });
    }
    lost.current += 1;
    const answer = await readSession();
    if (!live()) return;
    if (answer?.session === 'full' && !ownWill.current) return signedInAlready();
    setProblem({ key: lost.current > 1 ? 'later' : 'network' });
  }

  const signIn = (route: 'verify-totp' | 'verify-backup-code', code: string) =>
    run(async (live) => {
      const out = await verify(route, code);
      if (!live()) return;
      if (out.is === 'ok') return goOn();
      await refused(out, live);
    });

  const start = (password?: string) =>
    run(async (live) => {
      if (ownWill.current) {
        // Somebody else may have signed in meanwhile, in another tab.
        const now = await readAccount();
        if (!live()) return;
        if (now === undefined) return setProblem({ key: 'network' });
        if (now?.id !== account.current?.id) return show({ name: 'ended', why: 'expired' });
      }
      const out = await enable(t('common:brand'), password);
      // Only now is the secret of another tab dead.
      if (out.is === 'started') channel.current?.postMessage(STARTED);
      if (!live()) return;
      if (out.is === 'started') {
        lost.current = 0;
        return show({ name: 'scan', enrolment: out.enrolment });
      }
      // How the page learns that this person has a password.
      if (out.is === 'wrong' && password === undefined) return show({ name: 'password' });
      await refused(ofOwnWill(out), live);
    });

  /** A full session that is refused as if it were none is not recent enough to set one up. */
  const ofOwnWill = (out: Refusal): Refusal =>
    ownWill.current && out.is === 'ended' && out.why === 'expired'
      ? { is: 'ended', why: 'tooOld' }
      : out;

  /**
   * What the session says of a first code whose effect is not known: was the authenticator set up,
   * and is its person signed in? Undefined without an answer.
   */
  async function wasSetUp(): Promise<{ done: boolean; signedIn: boolean } | undefined> {
    const answer = await readSession();
    if (!answer) return undefined;
    if (!ownWill.current || answer.session !== 'full') {
      return { done: answer.session !== 'pending', signedIn: answer.session === 'full' };
    }
    // The session was a full one before, too: only the person's own data tell.
    const now = await readAccount();
    if (!now) return undefined;
    const same = now.id === account.current?.id;
    return { done: !same || now.authenticator, signedIn: same };
  }

  /**
   * The first code of a new authenticator got `out`, and the server may have set it up all the
   * same: the backup codes are shown unless the session says it did not.
   */
  async function settle(out: Refusal, codes: string[], live: () => boolean): Promise<void> {
    const state = await wasSetUp();
    if (!live()) return;
    if (!state) {
      setUnsettled(out);
      return setProblem({ key: 'network' });
    }
    if (state.done) return show({ name: 'codes', codes, signedIn: state.signedIn });
    setUnsettled(null);
    if (ownWill.current && out.is === 'ended') return void refused(ofOwnWill(out), live);
    if (!plainInScan(out, live)) {
      if (out.is === 'lost') setProblem({ key: lost.current > 1 ? 'later' : 'network' });
      else if (out.is === 'wait') setProblem({ key: 'wait', seconds: out.seconds });
      else setProblem({ key: 'general' });
    }
  }

  /** The answers to a first code that say for certain that it was not accepted. */
  function plainInScan(out: Refusal, live: () => boolean): boolean {
    const plain =
      out.is === 'wrong' ||
      (out.is === 'wait' && out.early) ||
      (out.is === 'ended' && (out.why === 'networkRefused' || out.noSignIn === true));
    if (plain) void refused(out, live);
    return plain;
  }

  const confirm = (code: string, codes: string[]) =>
    run(async (live) => {
      const out = await verify('verify-totp', code);
      if (!live()) return;
      if (out.is === 'ok') return show({ name: 'codes', codes, signedIn: true });
      if (out.is === 'lost') {
        lost.current += 1;
        maybeAccepted.current = true;
      } else {
        lost.current = 0;
        if (!maybeAccepted.current && plainInScan(out, live)) return;
      }
      await settle(out, codes, live);
    });

  useEffect(forgetLeft, []);

  // The page starts by asking who is here, and forgets everything when the browser leaves it: a
  // page kept in memory comes back without its secrets and asks again.
  useEffect(() => {
    const leave = () => {
      giveUp();
      flushSync(() => show({ name: 'checking' }));
    };
    const back = (event: PageTransitionEvent) => {
      if (event.persisted) void check();
    };
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', back);
    void check();
    return () => {
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', back);
      giveUp();
    };
  }, []);

  // Another tab of this browser started again: the secret on this screen is dead. In `codes` the
  // authenticator is set up, so nothing can replace it.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const open = new BroadcastChannel(CHANNEL);
    channel.current = open;
    open.onmessage = (event) => {
      if (event.data !== STARTED || shown.current.name !== 'scan') return;
      giveUp();
      show({ name: 'intro', otherTab: true });
    };
    return () => {
      channel.current = null;
      open.close();
    };
  }, []);

  // A new view starts at its field; `scan` at its heading, before the QR code its field follows.
  useEffect(() => {
    if (view.name === 'checking') return;
    const target = view.name === 'scan' ? heading.current : (field.current ?? heading.current);
    target?.focus();
  }, [view]);

  const waitSeconds = problem?.key === 'wait' ? problem.seconds : 0;
  useEffect(() => {
    if (waitSeconds === 0) return;
    const timer = setTimeout(() => setProblem(null), waitSeconds * 1000);
    return () => clearTimeout(timer);
  }, [waitSeconds]);

  // The backup codes are shown once: nobody leaves them by accident.
  useBlocker({
    shouldBlockFn: () => {
      if (savedNow.current) return false;
      setReminded((n) => n + 1);
      box.current?.focus();
      return true;
    },
    enableBeforeUnload: () => !savedNow.current,
    disabled: view.name !== 'codes',
  });

  function submit(event: FormEvent): void {
    event.preventDefault();
    if (waitSeconds > 0) return;
    const text = typed();
    const code = view.name === 'backup' ? backupCode(text) : appCode(text);
    if (view.name === 'password') {
      if (text) void start(text);
    } else if (!code) return;
    else if (view.name === 'code') void signIn('verify-totp', code);
    else if (view.name === 'backup') void signIn('verify-backup-code', code);
    else if (view.name === 'scan') void confirm(code, view.enrolment.codes);
  }

  const message = problem ? (
    <p id="second-factor-problem" role="alert" className="text-sm text-destructive">
      {problem.key === 'wait'
        ? t('secondFactor.problem.wait', { count: problem.seconds })
        : t(`secondFactor.problem.${problem.key}`)}
    </p>
  ) : null;

  const isWrong = problem?.key.startsWith('wrong') === true;
  const inputProps = {
    id: 'second-factor-field',
    ref: field,
    required: true,
    'aria-invalid': isWrong,
    'aria-describedby': problem ? 'second-factor-problem' : undefined,
  };
  const appCodeField = (
    <div className="flex flex-col gap-2">
      <Label htmlFor="second-factor-field">{t('secondFactor.appCode')}</Label>
      <Input {...inputProps} inputMode="numeric" autoComplete="one-time-code" dir="ltr" />
    </div>
  );
  const submitButton = (label: string) => (
    <Button type="submit" disabled={busy || waitSeconds > 0}>
      {label}
    </Button>
  );
  const link = (label: string, onClick: () => void) => (
    <Button type="button" variant="link" disabled={busy} onClick={onClick}>
      {label}
    </Button>
  );
  const hint = (text: string) => <p className="text-sm text-muted-foreground">{text}</p>;

  /** Whose authenticator it will be, where nobody has just typed their address. */
  const ownAccount =
    ownWill.current && account.current ? (
      <p className="text-sm font-semibold break-all">
        <bdi dir="ltr">{account.current.email}</bdi>
      </p>
    ) : null;

  function body(): ReactNode {
    switch (view.name) {
      case 'checking':
        return (
          <>
            {message ?? hint(t('secondFactor.hint.checking'))}
            {problem ? (
              <Button type="button" disabled={busy} onClick={() => void check()}>
                {t('secondFactor.tryAgain')}
              </Button>
            ) : null}
          </>
        );
      case 'code':
        return (
          <>
            {hint(t('secondFactor.hint.code'))}
            {appCodeField}
            {message}
            {submitButton(t('signIn'))}
            {link(t('secondFactor.useBackup'), () => show({ name: 'backup' }))}
            {link(t('secondFactor.startAgain'), signInAgain)}
          </>
        );
      case 'backup':
        return (
          <>
            {hint(t(view.half ? 'secondFactor.hint.backupOnly' : 'secondFactor.hint.backup'))}
            <div className="flex flex-col gap-2">
              <Label htmlFor="second-factor-field">{t('secondFactor.backupCode')}</Label>
              <Input
                {...inputProps}
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                dir="ltr"
              />
            </div>
            {message}
            {submitButton(t('signIn'))}
            {view.half ? null : link(t('secondFactor.useApp'), () => show({ name: 'code' }))}
            {link(t('secondFactor.startAgain'), signInAgain)}
          </>
        );
      case 'intro':
        return (
          <>
            {view.otherTab ? (
              <p role="alert" className="text-sm">
                {t('secondFactor.otherTab')}
              </p>
            ) : null}
            {hint(t(ownWill.current ? 'secondFactor.hint.introOwn' : 'secondFactor.hint.intro'))}
            {ownAccount}
            {message}
            <Button type="button" disabled={busy || waitSeconds > 0} onClick={() => void start()}>
              {t('secondFactor.setUp')}
            </Button>
            {ownWill.current ? link(t('secondFactor.notNow'), notNow) : null}
          </>
        );
      case 'already':
        return (
          <>
            {hint(t('secondFactor.hint.already'))}
            {ownAccount}
            <Button type="button" onClick={signedInAlready}>
              {t('secondFactor.back')}
            </Button>
          </>
        );
      case 'password':
        return (
          <>
            {hint(t('secondFactor.hint.password'))}
            <div className="flex flex-col gap-2">
              <Label htmlFor="second-factor-field">{t('password')}</Label>
              <Input
                {...inputProps}
                type="password"
                autoComplete="current-password"
                maxLength={128}
              />
            </div>
            {message}
            {submitButton(t('secondFactor.continue'))}
            {link(t('secondFactor.forgottenPassword'), () =>
              router.history.push(passwordHref(search), { signinEmail: account.current?.email }),
            )}
            {link(t('secondFactor.startAgain'), signInAgain)}
          </>
        );
      case 'scan':
        return (
          <>
            {hint(t('secondFactor.hint.scan'))}
            <QrCode value={view.enrolment.uri} label={t('secondFactor.qrLabel')} />
            {hint(t('secondFactor.hint.oldEntry'))}
            <SecretKey secret={view.enrolment.secret} />
            {unsettled ? null : appCodeField}
            {message}
            {unsettled
              ? retryButton(unsettled, view.enrolment.codes)
              : submitButton(t('secondFactor.confirm'))}
          </>
        );
      case 'codes':
        return (
          <>
            {view.signedIn ? null : (
              <p role="alert" className="text-sm">
                {t('secondFactor.ended.maybeSetUp')}
              </p>
            )}
            {hint(t('secondFactor.hint.codes'))}
            <BackupCodes codes={view.codes} />
            <div className="flex items-center gap-2">
              <Checkbox
                id="second-factor-saved"
                ref={box}
                checked={saved}
                aria-describedby={reminded > 0 && !saved ? 'second-factor-reminder' : undefined}
                onCheckedChange={(on) => {
                  savedNow.current = on === true;
                  setSaved(on === true);
                }}
              />
              <Label htmlFor="second-factor-saved">{t('secondFactor.saved')}</Label>
            </div>
            {reminded > 0 && !saved ? (
              <p
                key={reminded}
                id="second-factor-reminder"
                role="alert"
                className="text-sm text-destructive"
              >
                {t('secondFactor.saveFirst')}
              </p>
            ) : null}
            <Button
              type="button"
              disabled={!saved}
              aria-describedby="second-factor-tick"
              onClick={view.signedIn ? () => void goOnFromCodes() : signInAgain}
            >
              {t(view.signedIn ? 'secondFactor.continue' : 'secondFactor.signInAgain')}
            </Button>
            <p id="second-factor-tick" className="text-sm text-muted-foreground">
              {t('secondFactor.tickFirst')}
            </p>
          </>
        );
      case 'ended':
        return (
          <>
            {hint(t(`secondFactor.ended.${view.why}`))}
            <Button type="button" onClick={signInAgain}>
              {t('secondFactor.signInAgain')}
            </Button>
          </>
        );
      case 'unavailable':
        if (ownWill.current) {
          return (
            <>
              {hint(t('secondFactor.unavailableOwn'))}
              {link(t('secondFactor.back'), notNow)}
            </>
          );
        }
        return (
          <>
            {hint(t('secondFactor.unavailable'))}
            {link(t('secondFactor.signInAgain'), signInAgain)}
          </>
        );
    }
  }

  const retryButton = (out: Refusal, codes: string[]) => (
    <Button
      type="button"
      disabled={busy}
      onClick={() => void run((live) => settle(out, codes, live))}
    >
      {t('secondFactor.tryAgain')}
    </Button>
  );

  const { name, logoUrl } = branding.data ?? {};
  return (
    // No translation service reads the key and the codes.
    <div translate="no">
      <AuthLayout
        logo={
          logoUrl ? (
            <img src={logoUrl} alt={name ?? ''} className="h-12 w-auto" />
          ) : (
            <BrandMark className="h-12 w-auto" />
          )
        }
        title={
          <h1 ref={heading} tabIndex={-1} className="outline-none">
            {t(`secondFactor.title.${view.name}`)}
          </h1>
        }
      >
        <form onSubmit={submit} className="flex flex-col gap-4" data-view={view.name}>
          {body()}
          <LanguageSwitch appEnv={showSwitch} />
        </form>
      </AuthLayout>
    </div>
  );
}

/** A button that copies `text`, only when pressed, and says whether it worked. */
function CopyButton({ text, label }: { text: string; label: string }) {
  const { t } = useTranslation('auth');
  const [state, setState] = useState<'copied' | 'copyFailed' | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('copyFailed');
    }
  }
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
        {label}
      </Button>
      <span role="status" className="text-sm text-muted-foreground">
        {state ? t(`secondFactor.${state}`) : ''}
      </span>
    </>
  );
}

/** The key for an app that cannot scan, in groups of four that hold no added space. */
function SecretKey({ secret }: { secret: string }) {
  const { t } = useTranslation('auth');
  return (
    <div className="flex flex-col items-center gap-2" translate="no">
      <p className="text-sm text-muted-foreground">{t('secondFactor.key')}</p>
      <code dir="ltr" translate="no" className="text-center font-mono text-sm">
        {secret.match(/.{1,4}/g)?.map((group, at) => (
          <span key={at} className="mx-1 inline-block">
            {group}
          </span>
        ))}
      </code>
      <CopyButton text={secret} label={t('secondFactor.copyKey')} />
    </div>
  );
}

function BackupCodes({ codes }: { codes: string[] }) {
  const { t } = useTranslation('auth');
  const text = `${codes.join('\n')}\n`;
  /** A file made here, on a press; its address is taken back once the browser has begun to save it. */
  function download() {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = CODES_FILE;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
  return (
    <div className="flex flex-col gap-3" translate="no">
      <ol
        aria-label={t('secondFactor.codesLabel')}
        className="grid grid-cols-2 gap-2 rounded-md border p-3 text-center text-sm"
      >
        {codes.map((code) => (
          <li key={code}>
            <code dir="ltr" translate="no" className="font-mono">
              {code}
            </code>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton text={text} label={t('secondFactor.copyCodes')} />
        <Button type="button" variant="outline" size="sm" onClick={download}>
          {t('secondFactor.download')}
        </Button>
      </div>
    </div>
  );
}
