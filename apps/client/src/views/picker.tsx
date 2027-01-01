// `/` on `app.<domain>`: the workspaces of the signed-in user; picking one hands the session over.
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import { AuthLayout, Button } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { api, errorData, myTenantsQuery, needsSecondFactor, signOut } from '../api';
import { redeemUrl } from '../host';
import { goTo } from '../outgoing';
import { showSwitch } from './login';

/** The sign-in page of a workspace, by way of the route that takes the caller's sign-in along. */
function signInAt(host: string, from: unknown): string {
  return typeof from === 'string'
    ? `https://${host}/api/handoff/signin?from=${encodeURIComponent(from)}`
    : `https://${host}/login`;
}

export function TenantPicker() {
  const { t } = useTranslation(['shell', 'auth']);
  const router = useRouter();
  const mine = useQuery(myTenantsQuery());
  const [failed, setFailed] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);

  async function open(tenantId: string, host: string) {
    setOpening(tenantId);
    setFailed(false);
    try {
      const { url } = await api.tenants.handoff({ tenantId });
      if (goTo(redeemUrl(url))) return;
    } catch (error) {
      // No hand-off carries a sign-in without the second factor the workspace, or the person's own
      // authenticator, asks for: they sign in on the workspace's own address.
      // `from` lets the sign-out there end the session here too (the route leads on to `/login`).
      if (needsSecondFactor(error) && goTo(redeemUrl(signInAt(host, errorData(error).from))))
        return;
      // Any other failure is said below, like an address the browser is not sent to.
    }
    setFailed(true);
    setOpening(null);
  }

  const workspaces = mine.data?.tenants ?? [];
  return (
    <AuthLayout title={t('shell:chooseWorkspace')}>
      <div className="flex flex-col gap-3">
        {mine.isSuccess && workspaces.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('shell:noWorkspaces')}</p>
        ) : null}
        {workspaces.map((w) => (
          <Button
            key={w.id}
            variant="outline"
            className="h-auto justify-between py-3"
            disabled={opening !== null}
            onClick={() => open(w.id, w.host)}
          >
            <span className="font-medium">{w.name}</span>
            <span className="text-xs text-muted-foreground">{w.host}</span>
          </Button>
        ))}
        {failed ? (
          <p role="alert" className="text-sm text-destructive">
            {t('shell:workspaceOpenFailed')}
          </p>
        ) : null}
        <Button
          variant="link"
          onClick={async () => {
            if (await signOut()) await router.navigate({ to: '/login' });
          }}
        >
          {t('auth:signOut')}
        </Button>
        <LanguageSwitch appEnv={showSwitch} />
      </div>
    </AuthLayout>
  );
}
