// `/` on `app.<domain>`: the workspaces of the signed-in user; picking one hands the session over.
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import { ownCache } from '@erp/runtime';
import { AuthLayout, Button } from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { api, myTenantsQuery, needsSecondFactor, signOut } from '../api';
import { redeemUrl } from '../host';
import { ownerQuery } from '../session-signal';
import { showSwitch } from './show-switch';

export function TenantPicker() {
  const { t } = useTranslation(['shell', 'auth']);
  const router = useRouter();
  const client = useQueryClient();
  // Whose workspaces these are: read before the page shows, and another person's page is a new one.
  const owner = client.getQueryData(ownerQuery().queryKey);
  const mine = useQuery(myTenantsQuery());
  const [failed, setFailed] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);

  async function open(tenantId: string, host: string) {
    setOpening(tenantId);
    setFailed(false);
    // The way into a workspace is for the person who asked, never for the next one in this tab.
    const own = ownCache(client);
    try {
      const { url } = await api.tenants.handoff({ tenantId });
      if (!own.mine()) return;
      window.location.assign(redeemUrl(url));
    } catch (error) {
      if (!own.mine()) return;
      // No hand-off carries a sign-in without the second factor the workspace, or the person's own
      // authenticator, asks for: they sign in on the workspace's own address.
      if (needsSecondFactor(error)) {
        return window.location.assign(redeemUrl(`https://${host}/login`));
      }
      setFailed(true);
      setOpening(null);
    }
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
        <LanguageSwitch appEnv={showSwitch} />
      </div>
    </AuthLayout>
  );
}
