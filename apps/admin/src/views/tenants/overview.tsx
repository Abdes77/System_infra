// The overview of a tenant: its addresses, plan, billing state, pinned template version and the
// button that closes it.
import type { TenantDetail } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@erp/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api';

const when = (iso: string | null, lang: string): string =>
  iso ? new Date(iso).toLocaleString(lang) : '';

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function OverviewTab({ tenant, canClose }: { tenant: TenantDetail; canClose: boolean }) {
  const { t, i18n } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const close = useMutation({
    mutationFn: () => api.tenants.close({ tenantId: tenant.id }),
    onSuccess: async () => {
      setConfirm(false);
      await queryClient.invalidateQueries({ queryKey: ['tenants'] });
    },
  });
  const billing = tenant.billing;
  return (
    <div className="flex flex-col gap-6">
      <dl className="grid gap-4 sm:grid-cols-2">
        <Fact label={t('overview.subdomain')}>{tenant.subdomain}</Fact>
        <Fact label={t('overview.hostnames')}>
          <ul className="flex flex-col gap-1">
            {tenant.hostnames.map((host) => (
              <li key={host.hostname}>
                <a
                  href={host.url}
                  target="_blank"
                  rel="noreferrer"
                  className="underline underline-offset-4"
                >
                  {host.hostname}
                </a>
              </li>
            ))}
          </ul>
        </Fact>
        <Fact label={t('overview.plan')}>{tenant.planName || tenant.planKey}</Fact>
        <Fact label={t('overview.billing')}>
          {billing.locked
            ? t('overview.locked')
            : billing.pastDueSince
              ? t('overview.pastDue', { since: when(billing.pastDueSince, i18n.language) })
              : t('overview.paid')}
        </Fact>
        <Fact label={t('overview.template')}>
          {tenant.config && tenant.config.pins.length > 0
            ? tenant.config.pins.map((pin) => `${pin.key} v${pin.version}`).join(', ')
            : t('overview.noTemplate')}
        </Fact>
        <Fact label={t('overview.configVersion')}>{tenant.config?.version ?? ''}</Fact>
        <Fact label={t('overview.created')}>{when(tenant.createdAt, i18n.language)}</Fact>
        {tenant.closedAt ? (
          <Fact label={t('overview.closed')}>{when(tenant.closedAt, i18n.language)}</Fact>
        ) : null}
      </dl>
      {canClose && tenant.status === 'active' ? (
        <Dialog open={confirm} onOpenChange={setConfirm}>
          <DialogTrigger asChild>
            <Button variant="destructive" className="w-fit">
              {t('close.open')}
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('close.title', { name: tenant.name })}</DialogTitle>
              <DialogDescription>{t('close.description')}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirm(false)}>
                {t('close.cancel')}
              </Button>
              <Button
                variant="destructive"
                disabled={close.isPending}
                onClick={() => close.mutate()}
              >
                {t('close.confirm')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
