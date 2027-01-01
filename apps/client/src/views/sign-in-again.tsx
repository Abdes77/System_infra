// The window over the page in which a person signs in again (TUI01B-DESIGN.md, section 4). It belongs
// to the shell and to no page: `Root` draws it beside the page, which stays as it is. The address is
// that of the person signed in; whether it worked says the server (`me.signIn.authenticatedAt`, on
// the platform address `signin.account`), never the window. From the first factor until it is known
// who is signed in the page rests (`restHere`).
//
// A code or a password stands in its field only, as on the pages of the sign-in.
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from '@erp/ui';
import { useRouter, useRouterState } from '@tanstack/react-router';
import { type FormEvent, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { SIGNED_IN_PATH } from '../after-sign-in';
import {
  type AppEventName,
  api,
  meQuery,
  onAppEvent,
  queryClient,
  type SigninRefusal,
} from '../api';
import { isAppHost } from '../host';
import {
  leaveHere,
  onSession,
  ownerQuery,
  platformSession,
  restHere,
  wakeHere,
} from '../session-signal';
import {
  type AgainWindow,
  againWindow,
  closeAgain,
  heldUser,
  onAgainWindow,
} from '../sign-in-again';
import { readOptions, type SigninOptions } from '../signin-options';
import { useEmptied } from '../use-emptied';
import {
  appCode,
  backupCode,
  type EndedWhy,
  readSession,
  verify,
} from './login-second-factor-calls';
import { isInstalled, SignInForm, type SigninNotice } from './sign-in-form';

const WAYS = ['email-code', 'password', 'passkey', 'google', 'microsoft', 'sso'];

/** After these events the page behind is another one, or another person's. */
const GONE: AppEventName[] = ['unauthenticated', 'signed-out', 'other-person'];

export function SignInAgain() {
  const shown = useSyncExternalStore(onAgainWindow, againWindow);
  return shown ? <Window shown={shown} /> : null;
}

interface Person {
  id: string;
  email: string;
  /** When the session of now was signed in, as the server says it; nothing on the platform. */
  since: string;
}

/** Who is signed in here, asked now; undefined when the server did not say. */
async function readPerson(): Promise<Person | undefined> {
  if (isAppHost()) {
    const owner = await queryClient
      .fetchQuery({ ...ownerQuery(), staleTime: 0 })
      .catch(() => undefined);
    return owner?.id ? { ...owner, since: '' } : undefined;
  }
  const me = await queryClient
    .fetchQuery({ ...meQuery(), staleTime: 0 })
    .catch(() => queryClient.getQueryData(meQuery().queryKey));
  return me && { id: me.user.id, email: me.user.email, since: me.signIn?.authenticatedAt ?? '' };
}

/** Whether the session is that person's and newer than it was: what the server says, or null. */
async function isFresh(person: Person): Promise<boolean | null> {
  if (heldUser() !== person.id) return null;
  if (!isAppHost()) {
    const { signIn } = queryClient.getQueryData(meQuery().queryKey) ?? {};
    return Date.parse(signIn?.authenticatedAt ?? '') > (Date.parse(person.since) || 0);
  }
  const account = await api.signin.account().catch(() => null);
  return heldUser() === person.id ? account?.fresh === true : null;
}

/**
 * Whether the browser has the session of before: `unknown` once the answer to a first factor was
 * lost, `no` from the moment the authenticator's code is asked for until the person is signed in.
 */
type HasSession = 'yes' | 'unknown' | 'no';

/** Back to what had the keyboard, or to the page when that is not there any more. */
function returnFocus(to: HTMLElement | undefined): void {
  to?.focus();
  if (to && document.activeElement === to) return;
  const main = document.querySelector('main');
  if (!main) return;
  main.tabIndex = -1;
  main.focus();
}

function Window({ shown }: { shown: AgainWindow }) {
  const { t, i18n } = useTranslation('auth');
  const router = useRouter();
  /** Undefined until they are read; null: the emailed code alone. */
  const [options, setOptions] = useState<SigninOptions | null>();
  /** Undefined until they are read; null when the server did not say. */
  const [person, setPerson] = useState<Person | null>();
  const [step, setStep] = useState<'first' | 'code'>('first');
  const [notice, setNotice] = useState<SigninNotice>();
  /** Why the step with the code led back to the beginning. */
  const [ended, setEnded] = useState<EndedWhy>();
  /** Grows when the form starts anew. */
  const [round, setRound] = useState(0);
  /** The person wants to close the window while there is no session. */
  const [leaving, setLeaving] = useState(false);
  const session = useRef<HasSession>('yes');
  /** A first factor is under way, or who is signed in is being read after one. */
  const sending = useRef(false);
  const stay = useRef<HTMLButtonElement>(null);
  const [holder] = useState(heldUser);
  const [installed] = useState(isInstalled);

  const read = async () => {
    const answer = await readOptions();
    setOptions((before) => answer ?? before ?? null);
  };
  const load = async () => {
    setPerson(undefined);
    const now = await readPerson();
    // Somebody else by now: the page behind is theirs, and nothing is asked of them for it.
    if (now && holder !== undefined && now.id !== holder) return closeAgain(false);
    setPerson(now ?? null);
  };
  const begun = useRef(false);
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    void read();
    void load();
  }, []);

  /** Closes the window when the person of the page has signed in anew, here or in another tab. */
  const check = async (): Promise<boolean> => {
    if (!person || againWindow() !== shown) return true;
    const fresh = await isFresh(person);
    if (againWindow() !== shown) return true;
    if (fresh === false) return false;
    closeAgain(fresh === true);
    return true;
  };
  const latest = useRef(check);
  latest.current = check;

  useEffect(() => {
    const stops = GONE.map((name) => onAppEvent(name, () => closeAgain(false)));
    /** Between the factors nothing that comes from elsewhere counts. */
    const isQuiet = () => session.current === 'yes' && !sending.current;
    const look = () => void (isQuiet() && latest.current());
    const who = isAppHost() ? 'owner' : 'me';
    stops.push(
      queryClient.getQueryCache().subscribe((event) => {
        if (event.type !== 'updated' || event.query.queryKey[0] !== who) return;
        // After the owner rule, which hears it in the same tick.
        if (event.action.type === 'success') queueMicrotask(look);
      }),
      // The tab that was opened for it may have done it as the same person, of whom nobody asks.
      onSession(() => {
        if (isQuiet()) void queryClient.refetchQueries({ queryKey: [who] });
      }),
    );
    return () => {
      for (const stop of stops) stop();
    };
  }, []);

  // The page behind was left for one of the sign-in (a session that is good for the second factor
  // alone, sign-in-again.ts): that page is the way on, and this window was for the one before it.
  const left = useRouterState({ select: (s) => /^\/login(\/|$)/.test(s.location.pathname) });
  useEffect(() => {
    if (!left) return;
    closeAgain(false);
    void wakeHere(false);
  }, [left]);

  useEffect(() => {
    if (leaving) stay.current?.focus();
  }, [leaving]);

  // The window opens before it can ask for anything: the keyboard goes on to what can be done.
  const box = useRef<HTMLDivElement>(null);
  const isReady = !!person && options !== undefined;
  useEffect(() => {
    if (!isReady || step !== 'first') return;
    box.current
      ?.querySelector<HTMLElement>('form input[type="password"], form button[type="submit"]')
      ?.focus();
  }, [isReady, step, round]);

  function again(why?: SigninNotice): void {
    setNotice(why);
    setRound((n) => n + 1);
  }

  async function signedIn(): Promise<void> {
    sending.current = true;
    setLeaving(false);
    await wakeHere(true);
    session.current = 'yes';
    sending.current = false;
    // Signed in, but the server did not say so: the person may try once more.
    if (!(await check())) {
      setStep('first');
      again({ text: 'refusal.lost' });
    }
  }

  function noFactor(why: SigninRefusal | 'closed'): void {
    setEnded(undefined);
    sending.current = false;
    // Without a session already: the page rests on until there is one again.
    if (session.current !== 'yes') return;
    // An answer that was lost may have ended the session all the same.
    if (why === 'lost') session.current = 'unknown';
    else void wakeHere(false);
  }

  async function close(): Promise<void> {
    if (sending.current) return;
    if (session.current === 'unknown') {
      const now = await platformSession();
      if (againWindow() !== shown || session.current !== 'unknown') return;
      if (now === undefined) return again({ text: 'refusal.lost' });
      if (now !== null) {
        session.current = 'yes';
        void wakeHere(false);
      } else session.current = 'no';
    }
    if (session.current === 'yes') closeAgain(false);
    else setLeaving(true);
  }

  const typed =
    options === null || options?.methods.some((m) => ['email-code', 'password'].includes(m));
  /** Nothing can be signed in with inside the app: the person leaves it, and the page. */
  const leavesApp = installed && !isAppHost() && options !== undefined && !typed;
  const next = leavesApp ? router.state.location.publicHref : SIGNED_IN_PATH;
  const links = !isAppHost() && (leavesApp || !installed);

  const ways = (shown.methods ?? options?.methods ?? []).filter((way) => WAYS.includes(way));
  const sentence =
    shown.reason === 'fresh'
      ? t('again.fresh')
      : ways.length === 0
        ? t('again.acceptsOther')
        : t('again.accepts', {
            ways: new Intl.ListFormat(i18n.language, { type: 'disjunction' }).format(
              ways.map((way) => t(`way.${way}`)),
            ),
          });

  return (
    <Dialog open onOpenChange={(open) => !open && void close()}>
      <DialogContent
        ref={box}
        closeLabel={t('again.close')}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md"
        // A press beside the window is no wish to leave the page.
        onInteractOutside={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus(shown.focus);
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('again.title')}</DialogTitle>
          <DialogDescription>{step === 'code' ? t('again.code') : sentence}</DialogDescription>
        </DialogHeader>
        {ended ? (
          <p role="alert" className="text-sm text-destructive">
            {t(`secondFactor.ended.${ended}`)}
          </p>
        ) : null}
        {leavesApp ? <p className="text-sm">{t('again.leavesApp')}</p> : null}
        {person === null ? (
          <>
            <p role="alert" className="text-sm text-destructive">
              {t('again.noAddress')}
            </p>
            <Button type="button" onClick={() => void load()}>
              {t('secondFactor.tryAgain')}
            </Button>
          </>
        ) : !person || options === undefined ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t('secondFactor.hint.checking')}
          </p>
        ) : step === 'code' ? (
          <CodeStep
            onSignedIn={signedIn}
            onEnded={(why) => {
              setEnded(why);
              setStep('first');
              again();
            }}
          />
        ) : (
          <SignInForm
            key={round}
            options={options}
            fixedEmail={person.email}
            idPrefix="again-"
            search={links ? { next } : undefined}
            inNewTab={links && !leavesApp}
            notice={notice}
            onFactor={() => {
              sending.current = true;
              setLeaving(false);
              restHere();
            }}
            onNoFactor={noFactor}
            onSession={signedIn}
            onChallenge={() => {
              sending.current = false;
              session.current = 'no';
              setEnded(undefined);
              setStep('code');
            }}
            onOutdated={read}
          />
        )}
        {leaving ? (
          <div className="flex flex-col gap-2 border-t pt-4">
            <p role="alert" className="text-sm">
              {t(step === 'code' ? 'again.signedOut' : 'again.signedOutFirst')}
            </p>
            <Button ref={stay} type="button" variant="outline" onClick={() => setLeaving(false)}>
              {t('again.stay')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                closeAgain(false);
                leaveHere();
              }}
            >
              {t('again.leave')}
            </Button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

interface CodeStepProps {
  /** The code was accepted. Busy until it is done. */
  onSignedIn: () => Promise<void>;
  /** The sign-in is over without it: it begins again with the first factor. */
  onEnded: (why: EndedWhy) => void;
}

type Problem = { key: string; count?: number };

/** The authenticator's code, or a backup code, sent as the second-factor page sends it. */
function CodeStep({ onSignedIn, onEnded }: CodeStepProps) {
  const { t } = useTranslation('auth');
  /** `only`: the authenticator was never confirmed. */
  const [backup, setBackup] = useState<'no' | 'yes' | 'only'>('no');
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  useEmptied(field);
  useEffect(() => {
    field.current?.focus();
  }, [backup]);

  function change(to: typeof backup): void {
    setProblem(undefined);
    setBackup(to);
  }

  async function send(): Promise<void> {
    const text = field.current?.value ?? '';
    const code = backup === 'no' ? appCode(text) : backupCode(text);
    if (!code) return;
    const out = await verify(backup === 'no' ? 'verify-totp' : 'verify-backup-code', code);
    switch (out.is) {
      case 'ok':
        return onSignedIn();
      case 'wrong':
        if (field.current) field.current.value = '';
        field.current?.focus();
        return setProblem({ key: out.problem });
      case 'again':
        return setProblem({ key: 'general' });
      case 'wait':
        return setProblem({ key: 'wait', count: out.seconds });
      case 'halfEnrolled':
        return change('only');
      case 'ended':
        return onEnded(out.why);
      case 'unavailable':
        return onEnded('expired');
    }
    // The code may have been accepted although the answer was lost.
    if ((await readSession())?.session === 'full') return onSignedIn();
    setProblem({ key: 'network' });
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setProblem(undefined);
    try {
      await send();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const byApp = backup === 'no';
  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Label htmlFor="again-second-factor" className="font-semibold">
          {t(byApp ? 'secondFactor.appCode' : 'secondFactor.backupCode')}
        </Label>
        <Input
          key={backup}
          ref={field}
          id="again-second-factor"
          required
          dir="ltr"
          autoCapitalize="none"
          spellCheck={false}
          inputMode={byApp ? 'numeric' : undefined}
          autoComplete={byApp ? 'one-time-code' : 'off'}
          aria-invalid={problem?.key.startsWith('wrong') === true}
          aria-describedby={problem ? 'again-hint again-problem' : 'again-hint'}
          className="md:text-base"
        />
        <p id="again-hint" className="text-sm text-muted-foreground">
          {t(
            byApp
              ? 'secondFactor.hint.code'
              : backup === 'only'
                ? 'secondFactor.hint.backupOnly'
                : 'secondFactor.hint.backup',
          )}
        </p>
      </div>
      {problem ? (
        <p id="again-problem" role="alert" className="text-sm text-destructive">
          {t(`secondFactor.problem.${problem.key}`, { count: problem.count })}
        </p>
      ) : null}
      <div className="flex flex-col gap-2">
        <Button type="submit" disabled={busy}>
          {t('signIn')}
        </Button>
        {backup === 'only' ? null : (
          <Button
            type="button"
            variant="link"
            disabled={busy}
            onClick={() => change(byApp ? 'yes' : 'no')}
          >
            {t(byApp ? 'secondFactor.useBackup' : 'secondFactor.useApp')}
          </Button>
        )}
      </div>
    </form>
  );
}
