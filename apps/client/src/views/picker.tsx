// `/` on `app.<domain>`: the workspaces of the signed-in user; picking one hands the session over.
// A workspace that did not open, picked here or wanted at the sign-in, is explained above the list.
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import { AuthLayout, Button, inAppHref } from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import {
  accountHref,
  companySignIn,
  isPlatformMethod,
  loginHref,
  openWorkspace,
  type WorkspaceRefusal,
} from '../after-sign-in';
import { myTenantsQuery, signOut } from '../api';
import { ownerQuery } from '../session-signal';
import { useSigninOptions } from '../signin-options';
import { showSwitch } from './show-switch';
import { TOUCH } from './touch';

export function TenantPicker() {
  const { t } = useTranslation(['shell', 'auth']);
  const router = useRouter();
  const client = useQueryClient();
  // Whose workspaces these are: read before the page shows, and another person's page is a new one.
  const owner = client.getQueryData(ownerQuery().queryKey);
  const mine = useQuery(myTenantsQuery());
  // Where the emailed code is the only way, the account page has nothing to set.
  const { options } = useSigninOptions();
  const hasAccount = options?.methods.some((method) => method !== 'email-code') === true;
  const [refused, setRefused] = useState<WorkspaceRefusal | null>(() => {
    // The history entry outlives the person it was written for. Somebody the server did not name
    // (an empty id) is nobody in particular: two of them need not be the same person.
    const { signinRefused } = router.state.location.state;
    return signinRefused && owner?.id && signinRefused.user === owner.id ? signinRefused : null;
  });
  const [opening, setOpening] = useState<string | null>(null);

  async function open(workspace: { id: string; host: string; name: string }) {
    const { id: tenantId, host, name } = workspace;
    setOpening(tenantId);
    setRefused(null);
    // The page wanted at the sign-in is still wanted when its workspace opens at a second try.
    const next = refused?.host === host ? refused.next : undefined;
    const opened = await openWorkspace(router, { tenantId, host, name }, next);
    if (typeof opened === 'string') return;
    setRefused(opened);
    setOpening(null);
  }

  async function company({ host, name, next }: WorkspaceRefusal) {
    setOpening(host);
    const opened = await companySignIn(router, host, next);
    if (opened === 'dropped') return;
    if (opened !== 'leaving') setRefused(name ? { name, ...opened } : opened);
    setOpening(null);
  }

  const workspaces = mine.data?.tenants ?? [];
  return (
    <main className={TOUCH}>
      <AuthLayout title={t('shell:chooseWorkspace')}>
        <div className="flex flex-col gap-3">
          {refused ? (
            <Refused
              refusal={refused}
              busy={opening !== null}
              onCompany={() => void company(refused)}
            />
          ) : null}
          {mine.isSuccess && workspaces.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('shell:noWorkspaces')}</p>
          ) : null}
          {workspaces.map((w) => (
            <Button
              key={w.id}
              variant="outline"
              className="h-auto justify-between py-3"
              disabled={opening !== null}
              onClick={() => void open(w)}
            >
              <span className="font-medium">{w.name}</span>
              <span className="text-xs text-muted-foreground">{w.host}</span>
            </Button>
          ))}
          <div className="flex flex-wrap items-center justify-center gap-x-2">
            {owner?.email ? (
              <span
                data-slot="picker-owner"
                dir="ltr"
                className="min-w-0 break-all text-xs text-muted-foreground"
              >
                {owner.email}
              </span>
            ) : null}
            <Button
              variant="link"
              onClick={async () => {
                if (await signOut()) await router.navigate({ to: '/login' });
              }}
            >
              {t('auth:signOut')}
            </Button>
          </div>
          {hasAccount ? (
            <a
              href="/account"
              className="inline-flex min-h-9 items-center justify-center text-sm text-primary underline underline-offset-4"
              onClick={(event) => {
                if (inAppHref(event) === null) return;
                event.preventDefault();
                router.history.push('/account');
              }}
            >
              {t('auth:account.menu')}
            </a>
          ) : null}
          <LanguageSwitch appEnv={showSwitch} />
        </div>
      </AuthLayout>
    </main>
  );
}

/** Why a workspace did not open, and what the person can do about it. */
function Refused({
  refusal,
  busy,
  onCompany,
}: {
  refusal: WorkspaceRefusal;
  busy: boolean;
  onCompany: () => void;
}) {
  const { t } = useTranslation(['shell', 'auth']);
  const router = useRouter();
  const { is, host, name = host, next, methods = [] } = refusal;

  /** Signs in anew: here, or for the company's own sign-in on the workspace's page. */
  function signIn(method?: string): void {
    if (method === 'sso') {
      onCompany();
      return;
    }
    const platform = isPlatformMethod(method) ? method : undefined;
    router.history.push(loginHref({ workspace: host, next, method: platform, again: 1 }));
  }

  const wide = 'h-auto min-h-9 break-words whitespace-normal';
  const known = methods.filter((method) => METHODS.includes(method));
  const text = () => {
    if (is === 'failed') return t('shell:workspaceOpenFailed');
    if (is === 'methods' && known.length === 0) return t('auth:noWayIn');
    return t(`auth:workspaceRefused.${is}`, { host, workspace: name });
  };
  return (
    <div className="flex flex-col gap-3 border-b pb-4">
      <p
        role="alert"
        className={`text-sm break-words ${is === 'failed' ? 'text-destructive' : ''}`}
      >
        {text()}
      </p>
      {is === 'old' ? (
        <Button className={wide} disabled={busy} onClick={() => signIn(methods[0])}>
          {t('auth:workspaceRefused.signInAgain', { workspace: name })}
        </Button>
      ) : null}
      {is === 'methods'
        ? known.map((method) => (
            <Button key={method} className={wide} disabled={busy} onClick={() => signIn(method)}>
              {t(`auth:with.${method}`)}
            </Button>
          ))
        : null}
      {is === 'methods' && known.includes('passkey') ? (
        <Button variant="link" onClick={() => router.history.push(accountHref(host, next))}>
          {t('auth:account.addPasskey')}
        </Button>
      ) : null}
    </div>
  );
}

/** The ways of signing in that have a text (`auth:with`). */
const METHODS = ['email-code', 'password', 'passkey', 'google', 'microsoft', 'sso'];
