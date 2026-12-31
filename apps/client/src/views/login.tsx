// `/login`: the workspace's logo, name and colours, on the platform address the platform's own, and
// the sign-in form with what this address accepts. With `workspace` on the platform address, a
// session that is there may be somebody else's: the page says whose it is and asks, unless the
// person is just back from Google or Microsoft with it. A sign-in these refused comes back with
// `error`: the page says why. With `again` a fresh sign-in is asked for, perhaps while other tabs of
// this address are open: they are told, because they have no session until it is done. A chunk of
// its own, also of the last words in a tab that a workspace's page opened for it (`SignedInPage`).
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import { AuthBrand, AuthLayout, Button } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useRouterState, useSearch } from '@tanstack/react-router';
import { type ReactElement, useEffect, useRef, useState } from 'react';
import {
  goOnAfterSignIn,
  loginHref,
  passwordHref,
  SIGNED_IN_PATH,
  secondFactorHref,
} from '../after-sign-in';
import { brandingQuery, signOut } from '../api';
import { isAppHost } from '../host';
import {
  forgetLeft,
  keptOf,
  type SigninSearch,
  takeLongNext,
  toChallenge,
  withKept,
} from '../next-path';
import {
  announceSession,
  type PlatformOwner,
  platformOwner,
  platformSession,
  tellFactor,
} from '../session-signal';
import { useSigninOptions } from '../signin-options';
import { isBack, readLeft, socialRefusal } from '../social-calls';
import { useFactorEnd } from '../use-factor-end';
import { showSwitch } from './show-switch';
import { SignInForm, type SigninNotice, UnderSignIn } from './sign-in-form';
import { TOUCH } from './touch';

/**
 * Of `/login` and of `/signed-in`, which share this chunk. The router keeps the component when one
 * leads to the other, so the address of now decides, not the one it was first drawn for.
 */
export function LoginPage(): ReactElement {
  const ended = useRouterState({ select: (s) => s.location.pathname === SIGNED_IN_PATH });
  return ended ? <SignedInPage /> : <SignIn />;
}

function SignIn() {
  const { t } = useTranslation(['auth', 'common']);
  const router = useRouter();
  const search: SigninSearch = useSearch({ strict: false });
  const { workspace, again, error } = search;
  const branding = useQuery({ ...brandingQuery(), enabled: !isAppHost() });
  const { options, read } = useSigninOptions(workspace);
  // A sign-in on the platform that was left for this page leaves no path to the next person.
  useState(() => (isAppHost() ? undefined : takeLongNext()));

  /** What the person left here for a provider, whichever way they arrive now; read once. */
  const [left] = useState(() => (isAppHost() ? readLeft() : null));
  /** Why the provider's sign-in was refused, kept while the address forgets it. */
  const [refused, setRefused] = useState<SigninNotice | undefined>(() =>
    error ? { text: socialRefusal(error), provider: left?.method } : undefined,
  );
  /**
   * The person left for a provider and is here without a refusal: signed in, or they gave it up.
   * A link that names a method is a new start (`onLeave` takes the name out of the address).
   */
  const [returned, setReturned] = useState(() => left !== null && !error && !search.method);
  /** The start whose session may lead straight on, once. */
  const back = useRef(returned ? left : null);
  /** Whether a session that is here already may lead into the workspace, once the person says so. */
  const asks = workspace !== undefined && !refused && !error && (!again || returned);
  /** Whose session is here; null for nobody, undefined until it is known. */
  const [owner, setOwner] = useState<PlatformOwner | null>();
  /** Grows when the page starts anew. */
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!asks) return;
    let live = true;
    setOwner(undefined);
    // Without an answer the person signs in: nobody goes on with a session of an unknown one.
    void platformSession().then((now) => {
      if (!live) return;
      const start = back.current;
      back.current = null;
      if (start && isBack(start, now, search)) return goOn();
      // Used up: the address need not keep it.
      if (search.back) readdress(search);
      setOwner(now?.owner ?? null);
    });
    return () => {
      live = false;
    };
  }, [asks, workspace, round]);

  /** This page led on, out of this document: whoever sees it again need not be the same person. */
  const ledOn = useRef(false);
  useEffect(() => {
    forgetLeft();
    // The page as it was, shown again by "Back": the provider's sign-in was given up, or the page
    // still holds the address of whoever went on from here.
    const shown = (event: PageTransitionEvent) => {
      if (!event.persisted || !(readLeft() || ledOn.current)) return;
      ledOn.current = false;
      forgetLeft();
      setRefused(undefined);
      setReturned(true);
      setRound((n) => n + 1);
    };
    window.addEventListener('pageshow', shown);
    return () => window.removeEventListener('pageshow', shown);
  }, []);

  /** Another search for this history entry, which keeps the page that was asked for. */
  function readdress(to: SigninSearch): void {
    router.history.replace(loginHref(to), keptOf(router.state.location.state));
  }
  const readError = useRef(false);
  useEffect(() => {
    if (!error || readError.current) return;
    readError.current = true;
    // The provider's answer names neither the workspace nor the page.
    const wish = left && { workspace: left.workspace, next: left.next, remember: left.remember };
    readdress({ ...search, ...wish, error: undefined, method: undefined, again: 1 });
  }, [error]);

  /** What the page that set a password left for this one. */
  const [arrived] = useState(() => router.state.location.state);
  function toPassword(email: string): void {
    router.history.push(passwordHref(search), {
      ...keptOf(router.state.location.state),
      signinEmail: email,
    });
  }

  /** With the page that was asked for without a session, unless it is kept for one person. */
  function wanted(): SigninSearch {
    const kept = withKept(search, router.state.location.state);
    // A path the provider's way back had no room for.
    const next = left?.workspace === workspace ? left?.next : undefined;
    return { ...kept, next: kept.next ?? next };
  }
  useFactorEnd();
  async function goOn(): Promise<void> {
    tellFactor(false);
    forgetLeft();
    if (await goOnAfterSignIn(router, wanted())) {
      ledOn.current = true;
      return;
    }
    setRefused(undefined);
    setRound((n) => n + 1);
  }
  const form = useRef<HTMLDivElement>(null);
  const shows = asks ? (owner === undefined ? 'wait' : owner ? 'ask' : 'form') : 'form';
  /** "Somebody else" was pressed: that button is gone, so the form in its place takes the focus. */
  const pressed = useRef(false);
  useEffect(() => {
    if (shows !== 'form' || !pressed.current) return;
    pressed.current = false;
    form.current?.querySelector('input')?.focus();
  }, [shows]);

  return (
    <main className={TOUCH}>
      <AuthLayout
        logo={
          <AuthBrand
            name={branding.data?.name ?? t('common:brand')}
            logoUrl={branding.data?.logoUrl}
          />
        }
        title={<h1>{t('signIn')}</h1>}
        footer={<UnderSignIn options={options} />}
      >
        {shows === 'wait' ? (
          <p className="text-sm text-muted-foreground">{t('secondFactor.hint.checking')}</p>
        ) : null}
        {shows === 'ask' && owner ? (
          <ContinueAs
            owner={owner}
            workspace={options?.workspace?.name}
            onOther={setOwner}
            onContinue={goOn}
            onSignedOut={() => {
              pressed.current = true;
              setOwner(null);
            }}
          />
        ) : null}
        {shows === 'form' ? (
          <div ref={form} className="flex flex-col gap-5">
            {arrived.signinPasswordSet ? (
              <p role="status" className="text-sm">
                {t('reset.done')}
              </p>
            ) : null}
            <SignInForm
              key={round}
              options={options}
              startWith={arrived.signinPasswordSet ? 'password' : undefined}
              initialEmail={arrived.signinEmail}
              onForgotten={toPassword}
              search={wanted()}
              kept={keptOf(router.state.location.state)}
              beginWith={search.method}
              onLeave={() => search.method && readdress({ ...search, method: undefined })}
              notice={refused}
              onFactor={again ? () => tellFactor(true) : undefined}
              // Without an answer the session of before may be gone: the other tabs wait on.
              onNoFactor={(why) => why !== 'lost' && tellFactor(false)}
              onSession={goOn}
              onChallenge={() => toChallenge(router.history, secondFactorHref(wanted()))}
              onOutdated={read}
            />
          </div>
        ) : null}
        <LanguageSwitch appEnv={showSwitch} />
      </AuthLayout>
    </main>
  );
}

/**
 * `/signed-in` of a workspace: where the tab ends that its page opened for a fresh sign-in on the
 * platform address. The page that waits is told, and reads for itself who is signed in.
 */
function SignedInPage() {
  const { t } = useTranslation(['auth', 'common']);
  const router = useRouter();
  const branding = useQuery({ ...brandingQuery(), enabled: !isAppHost() });
  const [isIn, setIsIn] = useState(false);
  useEffect(() => {
    let live = true;
    void platformSession().then((now) => {
      if (!live) return;
      // Nobody came from a sign-in: somebody opened this address by themselves.
      if (now === null) return router.history.replace('/login');
      announceSession();
      setIsIn(true);
    });
    return () => {
      live = false;
    };
  }, [router]);
  return (
    <main className={TOUCH}>
      <AuthLayout
        logo={
          <AuthBrand
            name={branding.data?.name ?? t('common:brand')}
            logoUrl={branding.data?.logoUrl}
          />
        }
        title={<h1>{t(isIn ? 'signedIn.title' : 'signIn')}</h1>}
      >
        <p role="status" className="text-sm text-muted-foreground">
          {t(isIn ? 'signedIn.text' : 'secondFactor.hint.checking')}
        </p>
        <LanguageSwitch appEnv={showSwitch} />
      </AuthLayout>
    </main>
  );
}

interface ContinueAsProps {
  owner: PlatformOwner;
  /** The name of the workspace that will open, when it is known. */
  workspace: string | undefined;
  /** Somebody else is signed in by now, or nobody (null). */
  onOther: (now: PlatformOwner | null) => void;
  onContinue: () => Promise<void>;
  onSignedOut: () => void;
}

/** Asks whether the person at the screen is the one signed in here. */
function ContinueAs({ owner, workspace, onOther, onContinue, onSignedOut }: ContinueAsProps) {
  const { t } = useTranslation('auth');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function run(work: () => Promise<void>): Promise<void> {
    setBusy(true);
    setFailed(false);
    try {
      await work();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const goOn = () =>
    run(async () => {
      // This page hears nothing of a sign-in in another tab: it asks again whose session it is.
      const now = await platformOwner();
      if (now === undefined) return setFailed(true);
      if (now?.id !== owner.id) return onOther(now);
      await onContinue();
    });

  const leave = () =>
    run(async () => {
      if (await signOut()) onSignedOut();
    });

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">
        {workspace ? t('continueAs.text', { workspace }) : t('continueAs.textUnnamed')}
      </p>
      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          {t('continueAs.failed')}
        </p>
      ) : null}
      <div className="flex flex-col gap-2">
        <Button
          type="button"
          disabled={busy}
          className="h-auto min-h-9 break-all whitespace-normal"
          onClick={() => void goOn()}
        >
          {t('continueAs.continue', { email: owner.email })}
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => void leave()}>
          {t('continueAs.other')}
        </Button>
      </div>
    </div>
  );
}
