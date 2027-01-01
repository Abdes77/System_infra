// The overview of a tenant: its addresses, plan, billing state, pinned template version and the
// buttons that close it, export it and (once closed) open it again (./reopen.tsx) or delete it.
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
import { conflictReason, REFUSALS } from '../page-parts';
import { TOUCH } from '../touch';
import { endWords, keptLines } from './billing-facts';
import { OpenRefunds } from './refunds';
import { ReopenTenant } from './reopen';

/**
 * As the dialogs of `page-parts.tsx`: controls a finger can use on a phone, and it scrolls in itself. The small
 * cross of the shared part is left out; "Cancel" and Escape close it.
 */
const DIALOG = `max-h-[calc(100dvh-2rem)] overflow-y-auto ${TOUCH}`;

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
 * Whether an export ended because the system has no storage for it: the `reason` of the answer, or
 * the code of a failed export, which `lifecycle.exportLink` names in `fields`.
 */
function withoutStore(error: unknown): boolean {
  const data = (error as { data?: { reason?: unknown; fields?: unknown } } | null)?.data;
  if (data?.reason === 'no_store') return true;
  const fields = Array.isArray(data?.fields) ? data.fields : [];
  return data?.reason === 'export_failed' && fields.includes('no_store');
}

/** The conflicts of `tenants.delete` that have words of their own (`delete.refused`). */
const NOT_DELETED = new Set([
  'document_file_altered',
  'document_file_missing',
  'documents_incomplete',
  'no_file_store',
  'no_store',
  'not_closed',
  'operation_open',
  'posted_unreadable',
  'restore_open',
  'stripe_cancel_failed',
  'tenant_gone',
]);

/** The conflicts of `tenants.close` that have words of their own (`close.refused`). */
const NOT_CLOSED = new Set([
  'stripe_no_answer',
  'stripe_refused',
  'stripe_not_found',
  'subscription_changed',
]);

/** What is said of a closing that failed. */
function closingProblem(error: unknown): string {
  const reason = conflictReason(error);
  return reason !== null && NOT_CLOSED.has(reason) ? `close.refused.${reason}` : 'close.failed';
}

/**
 * What is said of a deletion that did not answer "done": the refusal in words, that nothing happened
 * when the call was not taken at all, and else that it is not certain: it may have stopped half-way,
 * or go on by itself.
 */
function deletionProblem(error: unknown): string {
  const issues = issuesOf(error).map((issue) => issue.code);
  if (issues.includes('subdomain_mismatch')) return 'delete.mismatch';
  const reason = issues.includes('not_closed') ? 'not_closed' : conflictReason(error);
  if (reason !== null && NOT_DELETED.has(reason)) return `delete.refused.${reason}`;
  // Without a number to confirm; nothing is removed before it is.
  if (reason === 'posted_documents') return 'delete.failed';
  const code = errorCode(error) ?? '';
  if (code === 'NOT_FOUND') return 'delete.refused.tenant_gone';
  return code !== 'CONFLICT' && REFUSALS.has(code) ? 'delete.failed' : 'delete.unsure';
}

/** The subscription a refused deletion names in `fields`. */
const namedSubscription = (error: unknown): unknown =>
  (error as { data?: { fields?: unknown[] } } | null)?.data?.fields?.[0];

/** What `tenants.delete` said of the tenant's posted documents: how many, 'unreadable', or nothing. */
function postedDocuments(error: unknown): number | 'unreadable' | null {
  const data = (error as { data?: { reason?: unknown; fields?: unknown } } | null)?.data;
  if (data?.reason === 'posted_unreadable') return 'unreadable';
  if (data?.reason !== 'posted_documents' || !Array.isArray(data.fields)) return null;
  const count = Number(data.fields[0]);
  return Number.isSafeInteger(count) && count > 0 ? count : null;
}

/** What a deletion that met lost files says of them in `fields`, after the operation's id. */
function filesFound(error: unknown): { missing: number; altered: number; files: number } | null {
  const data = (error as { data?: { reason?: unknown; fields?: unknown } } | null)?.data;
  if (data?.reason !== 'document_file_missing' && data?.reason !== 'document_file_altered') {
    return null;
  }
  const [, ...counts] = Array.isArray(data.fields) ? data.fields.map(Number) : [];
  if (counts.length !== 3 || !counts.every((n) => Number.isSafeInteger(n) && n >= 0)) return null;
  const [missing = 0, altered = 0, files = 0] = counts;
  return { missing, altered, files };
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
 * Why the deletion was refused or waits: advertising money that is not settled and posted documents
 * (`posted`: how many the system counted) have texts of their own, all else is `deletionProblem`.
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
  const text =
    reason === 'advertising_not_settled'
      ? t('delete.advertisingOpen')
      : reason === 'advertising_refund_open'
        ? t('delete.advertisingRefund')
        : posted !== null && postedDocuments(error) !== null
          ? t('delete.posted.found', { count: posted })
          : t(deletionProblem(error), { subscription: namedSubscription(error) });
  const found = filesFound(error);
  return (
    <p role="alert" className="text-sm text-destructive">
      {text}
      {found ? ` ${t('delete.refused.files_found', found)}` : null}
      {found && found.files > 0 && found.missing === found.files
        ? ` ${t('delete.refused.files_all_missing')}`
        : null}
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
  canSetTrialEnd = false,
  canSeeRefunds = false,
}: {
  tenant: TenantDetail;
  canClose: boolean;
  /** `billing.override`: may set a trial's end, which opening a closed trial again needs. */
  canSetTrialEnd?: boolean;
  canSeeRefunds?: boolean;
}) {
  const { t, i18n } = useTranslation('admin');
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [typed, setTyped] = useState('');
  const [said, setSaid] = useState('');
  // The posted documents the system counted, and whether this person has confirmed that number.
  const [posted, setPosted] = useState<{ count: number; confirmed: boolean } | null>(null);
  const close = useMutation({
    mutationFn: () => api.tenants.close({ tenantId: tenant.id }),
    onSuccess: async () => {
      setConfirm(false);
      setSaid('');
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
  const leaveDelete = () => {
    setConfirmDelete(false);
    setTyped('');
    setPosted(null);
    if (!remove.isError) return;
    // A refused or failed deletion tells of a newer state: opened again meanwhile, or half removed.
    remove.reset();
    void queryClient.invalidateQueries({ queryKey: ['tenants'] });
  };
  const billing = tenant.billing;
  const date = (iso: string) => when(iso, i18n.language);
  const ending = endWords(billing.subscription, {
    shut: billing.locked,
    debt: billing.pastDueSince !== null,
    closed: tenant.status === 'closed',
  });
  const overdue = billing.pastDueSince
    ? t('overview.pastDue', { since: date(billing.pastDueSince) })
    : null;
  const data = keptLines(billing.keep, t, date);
  /** Asked when the dialog is drawn: a day that has passed has nothing left to say. */
  const keptUntil = billing.keep?.until;
  const stillKept = keptUntil && Date.parse(keptUntil) > Date.now() ? keptUntil : null;
  /** Its refunds wait for the deletion too; the server answers for a shut one from S04b on. */
  const gone =
    tenant.status === 'closed' || (billing.locked && billing.subscription?.ended === true);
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
          {ending ? (
            <>
              <span className="block">
                {/* The last paid day of a closed one can be to come: it is over, not "ended on". */}
                {t(
                  tenant.status === 'closed' && ending.key === 'ended'
                    ? 'overview.endedClosed'
                    : `overview.${ending.key}`,
                  { date: ending.at ? date(ending.at) : '' },
                )}
              </span>
              {/* A debt from after the end shuts nothing; it keeps its own line. */}
              {overdue ? <span className="block">{overdue}</span> : null}
            </>
          ) : billing.locked && billing.pastDueSince ? (
            // A closed workspace is locked too, whether it owes something or not.
            t('overview.locked')
          ) : (
            (overdue ?? t('overview.paid'))
          )}
        </Fact>
        {data.length > 0 ? (
          <Fact label={t('overview.data')}>
            {data.map((line) => (
              <span key={line} className="block">
                {line}
              </span>
            ))}
          </Fact>
        ) : null}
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
          <DialogContent showCloseButton={false} className={DIALOG}>
            <DialogHeader>
              <DialogTitle>{t('close.title', { name: tenant.name })}</DialogTitle>
              <DialogDescription>{t('close.description')}</DialogDescription>
            </DialogHeader>
            <p className="m-0 text-sm" data-slot="close-payment">
              {t('close.payment')}
            </p>
            {close.isError ? (
              <p role="alert" className="text-sm text-destructive">
                {t(closingProblem(close.error), { subscription: namedSubscription(close.error) })}
              </p>
            ) : null}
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
        <>
          <ReopenTenant
            tenant={tenant}
            canSetTrialEnd={canSetTrialEnd}
            onSaved={(subscription, shut) => {
              // One that stays shut is over: its sentence says all that `after` would say again.
              if (shut) return setSaid(t('reopen.saidShut'));
              const open = t('reopen.said');
              setSaid(subscription ? `${open} ${t(`reopen.after.${subscription}`)}` : open);
            }}
          />
          {/* Drawn also while empty, so that a screen reader says what appears in it. */}
          <p
            role="status"
            data-slot="overview-said"
            className={said === '' ? 'sr-only' : 'm-0 text-sm'}
          >
            {said}
          </p>
        </>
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
              onOpenChange={(open) => (open ? setConfirmDelete(true) : leaveDelete())}
            >
              <DialogTrigger asChild>
                <Button variant="destructive">{t('delete.open')}</Button>
              </DialogTrigger>
              <DialogContent showCloseButton={false} className={DIALOG}>
                <DialogHeader>
                  <DialogTitle>{t('delete.title', { name: tenant.name })}</DialogTitle>
                  {/* The day belongs to what a screen reader says when the dialog opens. */}
                  <DialogDescription>
                    {stillKept ? (
                      <span
                        className="mb-2 block font-semibold text-foreground"
                        data-slot="delete-kept"
                      >
                        {t('delete.keptUntil', { date: date(stillKept) })}
                      </span>
                    ) : null}
                    {t('delete.description')}
                  </DialogDescription>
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
                  <Button variant="outline" onClick={leaveDelete}>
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
      {canSeeRefunds && gone ? <OpenRefunds tenantId={tenant.id} /> : null}
    </div>
  );
}
