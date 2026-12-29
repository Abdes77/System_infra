// The overview of a tenant: its addresses, plan, billing state, pinned template version and the
// buttons that close it, export it and (once closed) delete it.
import type { TenantDetail } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Input,
  Label,
} from '@erp/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { api, errorCode, issuesOf } from '../../api';
import { OpenRefunds } from './refunds';

/** How often the link of a running export is asked for, and for how long at most. */
const EXPORT_POLL_MS = 2_000;
const EXPORT_WAIT_MS = 10 * 60_000;

/**
 * Downloads the archive of a tenant: `tenants.export` starts the export (T11FS07), then
 * `lifecycle.exportLink` is asked every 2 seconds (at most 10 minutes) until the file is ready,
 * and the file is saved through an anchor with the link and the file's name.
 */
async function downloadArchive(tenantId: string, fallbackName: string): Promise<void> {
  const { operationId } = await api.tenants.export({ tenantId });
  const until = Date.now() + EXPORT_WAIT_MS;
  for (;;) {
    try {
      const ready = await api.lifecycle.exportLink({ operationId });
      const link = document.createElement('a');
      link.href = ready.url;
      link.download = ready.fileName || fallbackName;
      document.body.append(link);
      link.click();
      link.remove();
      return;
    } catch (error) {
      const reason = (error as { data?: { reason?: unknown } } | null)?.data?.reason;
      if (errorCode(error) !== 'CONFLICT' || reason !== 'not_ready' || Date.now() >= until) {
        throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, EXPORT_POLL_MS));
  }
}

/**
 * Whether an export or a deletion ended because the system has no storage for it: the `reason` of
 * the answer, or the code of a failed export, which `lifecycle.exportLink` names in `fields`.
 */
function withoutStore(error: unknown): boolean {
  const data = (error as { data?: { reason?: unknown; fields?: unknown } } | null)?.data;
  if (data?.reason === 'no_store') return true;
  const fields = Array.isArray(data?.fields) ? data.fields : [];
  return data?.reason === 'export_failed' && fields.includes('no_store');
}

/** What `tenants.delete` said of the tenant's posted documents: how many, 'unreadable', or nothing. */
function postedDocuments(error: unknown): number | 'unreadable' | null {
  const data = (error as { data?: { reason?: unknown; fields?: unknown } } | null)?.data;
  if (data?.reason === 'posted_unreadable') return 'unreadable';
  if (data?.reason !== 'posted_documents' || !Array.isArray(data.fields)) return null;
  const count = Number(data.fields[0]);
  return Number.isSafeInteger(count) && count > 0 ? count : null;
}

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

/**
 * Why the deletion was refused or waits: advertising money that is not settled, a store that is
 * missing and posted documents (`posted`: how many the system counted) have texts of their own.
 */
function DeletionRefused({
  error,
  tenantId,
  posted,
}: {
  error: unknown;
  tenantId: string;
  posted: number | null;
}) {
  const { t } = useTranslation('admin');
  const reason =
    errorCode(error) === 'CONFLICT'
      ? (error as { data?: { reason?: unknown } }).data?.reason
      : undefined;
  const text = issuesOf(error).some((i) => i.code === 'subdomain_mismatch')
    ? t('delete.mismatch')
    : reason === 'advertising_not_settled'
      ? t('delete.advertisingOpen')
      : reason === 'advertising_refund_open'
        ? t('delete.advertisingRefund')
        : withoutStore(error)
          ? t('delete.refused.no_store')
          : postedDocuments(error) === 'unreadable'
            ? t('delete.refused.posted_unreadable')
            : postedDocuments(error) !== null && posted !== null
              ? t('delete.posted.found', { count: posted })
              : t('delete.failed');
  return (
    <p role="alert" className="text-sm text-destructive">
      {text}
      {reason === 'advertising_refund_open' ? (
        <>
          {' '}
          <Link to="/money/$tenantId" params={{ tenantId }} className="underline">
            {t('delete.advertisingLink')}
          </Link>
        </>
      ) : null}
    </p>
  );
}

export function OverviewTab({
  tenant,
  canClose,
  canSeeRefunds = false,
}: {
  tenant: TenantDetail;
  canClose: boolean;
  canSeeRefunds?: boolean;
}) {
  const { t, i18n } = useTranslation('admin');
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [typed, setTyped] = useState('');
  // The posted documents the system counted, and whether this person has confirmed that number.
  const [posted, setPosted] = useState<{ count: number; confirmed: boolean } | null>(null);
  const close = useMutation({
    mutationFn: () => api.tenants.close({ tenantId: tenant.id }),
    onSuccess: async () => {
      setConfirm(false);
      await queryClient.invalidateQueries({ queryKey: ['tenants'] });
    },
  });
  const exportArchive = useMutation({
    mutationFn: () => downloadArchive(tenant.id, `tenant-${tenant.subdomain}.tar.gz`),
  });
  const remove = useMutation({
    mutationFn: () =>
      api.tenants.delete({
        tenantId: tenant.id,
        confirmSubdomain: typed.trim(),
        ...(posted?.confirmed ? { confirmPostedDocuments: posted.count } : {}),
      }),
    onError: (error) => {
      const count = postedDocuments(error);
      if (typeof count === 'number') setPosted({ count, confirmed: false });
    },
    onSuccess: async () => {
      setConfirmDelete(false);
      queryClient.removeQueries({ queryKey: ['tenants', 'get', tenant.id] });
      await queryClient.invalidateQueries({ queryKey: ['tenants'] });
      await navigate({ to: '/tenants' });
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
          <DialogContent closeLabel={t('common:close')}>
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
      {canClose ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="outline"
            disabled={exportArchive.isPending}
            onClick={() => exportArchive.mutate()}
          >
            {t('export.open')}
          </Button>
          {tenant.status === 'closed' ? (
            <Dialog
              open={confirmDelete}
              onOpenChange={(open) => {
                setConfirmDelete(open);
                if (!open) {
                  setTyped('');
                  setPosted(null);
                  remove.reset();
                }
              }}
            >
              <DialogTrigger asChild>
                <Button variant="destructive">{t('delete.open')}</Button>
              </DialogTrigger>
              <DialogContent closeLabel={t('common:close')}>
                <DialogHeader>
                  <DialogTitle>{t('delete.title', { name: tenant.name })}</DialogTitle>
                  <DialogDescription>{t('delete.description')}</DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="delete-subdomain">
                    {t('delete.confirmLabel', { subdomain: tenant.subdomain })}
                  </Label>
                  <Input
                    id="delete-subdomain"
                    value={typed}
                    autoComplete="off"
                    onChange={(event) => setTyped(event.target.value)}
                  />
                  {remove.isError ? (
                    <DeletionRefused
                      error={remove.error}
                      tenantId={tenant.id}
                      posted={posted?.count ?? null}
                    />
                  ) : null}
                  {posted ? (
                    <div className="flex items-start gap-2">
                      <Checkbox
                        id="delete-posted"
                        checked={posted.confirmed}
                        onCheckedChange={(checked) =>
                          setPosted({ count: posted.count, confirmed: checked === true })
                        }
                      />
                      <Label htmlFor="delete-posted">
                        {t('delete.posted.confirm', { count: posted.count })}
                      </Label>
                    </div>
                  ) : null}
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setConfirmDelete(false)}>
                    {t('delete.cancel')}
                  </Button>
                  <Button
                    variant="destructive"
                    disabled={
                      remove.isPending ||
                      typed.trim() !== tenant.subdomain ||
                      posted?.confirmed === false
                    }
                    onClick={() => remove.mutate()}
                  >
                    {t('delete.confirm')}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          ) : (
            <span className="text-sm text-muted-foreground">{t('delete.closedFirst')}</span>
          )}
          {exportArchive.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {withoutStore(exportArchive.error)
                ? t('export.refused.no_store')
                : t('export.failed')}
            </p>
          ) : null}
        </div>
      ) : null}
      {canSeeRefunds && tenant.status === 'closed' ? <OpenRefunds tenantId={tenant.id} /> : null}
    </div>
  );
}
