// `/account` on `app.<domain>`: how the person signs in, and where they are signed in. A page of its
// own, not of blocks: the platform address has no workspace, so no page configuration and no page
// runtime, and its data are the person's own credentials, which no block may hold.
//
// Everything below the person's address is keyed by it: when the server names somebody else, open
// questions, typed text and backup codes on the screen go at once.
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import { Button, inAppHref, PageHeader } from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearch } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { continueToWorkspace } from '../../after-sign-in';
import { type api, signOut } from '../../api';
import type { SigninSearch } from '../../next-path';
import { onSession } from '../../session-signal';
import { useSigninOptions } from '../../signin-options';
import { showSwitch } from '../show-switch';
import { accountQuery } from './account-calls';
import { AuthenticatorSection } from './authenticator';
import { LinkedSection } from './linked';
import { PasskeysSection } from './passkeys';
import { PasswordSection } from './password';
import { SignInsSection } from './sign-ins';

/** What `signin.account` answers. */
export type AccountFacts = Awaited<ReturnType<typeof api.signin.account>>;

/** The page is read again when another tab tells of a sign-in or sign-out, and on coming back. */
function useReadAgain(): void {
  const client = useQueryClient();
  useEffect(() => {
    const read = () => {
      if (document.visibilityState === 'hidden') return;
      void client.invalidateQueries({ queryKey: ['account'] });
    };
    const stop = onSession(read);
    window.addEventListener('focus', read);
    window.addEventListener('visibilitychange', read);
    return () => {
      stop();
      window.removeEventListener('focus', read);
      window.removeEventListener('visibilitychange', read);
    };
  }, [client]);
}

export function AccountPage() {
  const { t } = useTranslation(['auth', 'common']);
  const router = useRouter();
  const account = useQuery(accountQuery());
  useReadAgain();

  async function leave() {
    if (await signOut()) await router.navigate({ to: '/login' });
  }

  return (
    <main className="min-h-svh bg-muted px-[max(1rem,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))] py-6">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
        <PageHeader title={t('auth:account.title')} />
        <a
          href="/"
          className="inline-flex min-h-9 items-center self-start text-sm underline underline-offset-4"
          onClick={(event) => {
            if (inAppHref(event) === null) return;
            event.preventDefault();
            router.history.push('/');
          }}
        >
          {t('auth:account.workspaces')}
        </a>
        {account.data ? (
          <Sections key={account.data.email} account={account.data} onSignOut={leave} />
        ) : account.isError ? (
          <>
            <p role="alert" className="text-destructive">
              {t('auth:account.failed')}
            </p>
            <Button className="self-start" onClick={() => void account.refetch()}>
              {t('auth:secondFactor.tryAgain')}
            </Button>
          </>
        ) : (
          <p role="status" className="text-muted-foreground">
            {t('auth:account.loading')}
          </p>
        )}
        <LanguageSwitch appEnv={showSwitch} />
      </div>
    </main>
  );
}

function Sections({ account, onSignOut }: { account: AccountFacts; onSignOut(): void }) {
  const { t } = useTranslation('auth');
  const { workspace, next }: SigninSearch = useSearch({ strict: false });
  /** A passkey was added in this visit, so this sign-in holds it: the workspace may be tried. */
  const [added, setAdded] = useState(false);
  const has = (method: string) => account.deployed.includes(method);
  return (
    <>
      <p className="flex flex-wrap items-center gap-x-1 text-sm">
        <span className="break-all">
          {t('account.signedInAs')} <bdi dir="ltr">{account.email}</bdi>.
        </span>
        <span>{t('account.notYou')}</span>
        <Button variant="link" className="px-1" onClick={onSignOut}>
          {t('signOut')}
        </Button>
      </p>
      {workspace && added ? <Continue host={workspace} next={next} /> : null}
      {has('password') ? <PasswordSection account={account} /> : null}
      {has('totp') ? <AuthenticatorSection account={account} /> : null}
      {has('passkey') ? <PasskeysSection account={account} onAdded={() => setAdded(true)} /> : null}
      {has('google') || has('microsoft') ? <LinkedSection account={account} /> : null}
      <SignInsSection onSignOut={onSignOut} />
    </>
  );
}

/** On into the workspace that was asked for, with the sign-in that now holds the passkey. */
function Continue({ host, next }: { host: string; next: string | undefined }) {
  const { t } = useTranslation('auth');
  const router = useRouter();
  const { options } = useSigninOptions(host);
  const [busy, setBusy] = useState(false);
  return (
    <Button
      className="h-auto min-h-9 self-start break-words whitespace-normal"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await continueToWorkspace(router, host, next);
        setBusy(false);
      }}
    >
      {t('account.continue', { workspace: options?.workspace?.name ?? host })}
    </Button>
  );
}
