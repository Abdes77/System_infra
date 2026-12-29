// `/login`: the workspace's logo, name and colours, on the platform address the platform's own, and
// the sign-in form with what this address accepts. With `workspace` on the platform address, a
// session that is there may be somebody else's: the page says whose it is and asks. A chunk of its
// own.
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import { AuthBrand, AuthLayout, Button } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { goOnAfterSignIn, passwordHref, secondFactorHref } from '../after-sign-in';
import { brandingQuery, signOut } from '../api';
import { isAppHost } from '../host';
import { type SigninSearch, takeLongNext, toChallenge, withKept } from '../next-path';
import { type PlatformOwner, platformOwner } from '../session-signal';
import { useSigninOptions } from '../signin-options';
import { showSwitch } from './show-switch';
import { SignInForm, UnderSignIn } from './sign-in-form';

export function LoginPage() {
  const { t } = useTranslation(['auth', 'common']);
  const router = useRouter();
  const search: SigninSearch = useSearch({ strict: false });
  const { workspace, again, error } = search;
  const branding = useQuery({ ...brandingQuery(), enabled: !isAppHost() });
  const { options, read } = useSigninOptions(workspace);
  // A sign-in on the platform that was left for this page leaves no path to the next person.
  useState(() => (isAppHost() ? undefined : takeLongNext()));

  /** Whether a session that is here already may lead into the workspace, once the person says so. */
  const asks = workspace !== undefined && !again && !error;
  /** Whose session is here; null for nobody, undefined until it is known. */
  const [owner, setOwner] = useState<PlatformOwner | null>();
  /** Grows when the page starts anew. */
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!asks) return;
    let live = true;
    setOwner(undefined);
    // Without an answer the person signs in: nobody goes on with a session of an unknown one.
    void platformOwner().then((now) => live && setOwner(now ?? null));
    return () => {
      live = false;
    };
  }, [asks, workspace, round]);

  /** What the page that set a password left for this one. */
  const [arrived] = useState(() => router.state.location.state);
  function toPassword(email: string): void {
    const { signinNext } = router.state.location.state;
    router.history.push(passwordHref(search), {
      signinEmail: email,
      ...(signinNext ? { signinNext } : {}),
    });
  }

  /** With the page that was asked for without a session. */
  const wanted = () => withKept(search, router.state.location.state);
  async function goOn(): Promise<void> {
    if (!(await goOnAfterSignIn(router, wanted()))) setRound((n) => n + 1);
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
            onSession={goOn}
            onChallenge={() => toChallenge(router.history, secondFactorHref(wanted()))}
            onOutdated={read}
          />
        </div>
      ) : null}
      <LanguageSwitch appEnv={showSwitch} />
    </AuthLayout>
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
