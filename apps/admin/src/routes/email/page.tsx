// `/email`: every sending domain of every tenant (filter by status, next page) with the total and
// the count per status, so staff can watch the provider's domain count, and the tenants whose
// external mail is paused, each with "Resume" (asks for a reason). Reading needs `tenants.read`;
// resuming needs `tenants.write`.
import { useTranslation } from '@erp/i18n';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
} from '@erp/ui';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorCode, meQuery } from '../../api';
import { knownStaffId } from '../../staff-session';
import { type EmailDomainStatus, emailDomainsQuery, pausedTenantsQuery } from './queries';

const SELECT =
  'h-9 rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring';
const STATUSES: EmailDomainStatus[] = ['pending', 'verified', 'failed'];

const day = (iso: string | null): string => (iso ? iso.slice(0, 10) : '');

export function EmailPage() {
  const { t } = useTranslation('admin');
  const me = useQuery(meQuery());
  const [status, setStatus] = useState<EmailDomainStatus | undefined>(undefined);
  // The cursors of the pages shown so far: the last one is the page on screen.
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors.at(-1);
  const domains = useQuery({
    ...emailDomainsQuery(status, cursor),
    placeholderData: keepPreviousData,
  });
  const paused = useQuery(pausedTenantsQuery());
  const canWrite = me.data?.permissions.includes('tenants.write') ?? false;
  const data = domains.data;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-xl font-semibold">{t('email.title')}</h1>

      <section className="flex flex-col gap-3" data-slot="email-domains">
        <h2 className="m-0 text-lg font-semibold">{t('email.domains')}</h2>
        <div className="flex flex-wrap items-end gap-4">
          <p role="status" data-slot="email-counts" className="m-0 text-sm">
            {data
              ? t('email.counts', {
                  total: data.byStatus.pending + data.byStatus.verified + data.byStatus.failed,
                  pending: data.byStatus.pending,
                  verified: data.byStatus.verified,
                  failed: data.byStatus.failed,
                })
              : ''}
          </p>
          <label className="flex flex-col gap-1 text-sm">
            {t('email.filter')}
            <select
              aria-label={t('email.filter')}
              className={SELECT}
              value={status ?? ''}
              onChange={(e) => {
                setStatus((e.target.value || undefined) as EmailDomainStatus | undefined);
                setCursors([undefined]);
              }}
            >
              <option value="">{t('email.allStatuses')}</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`email.status.${s}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {domains.isError ? (
          <p role="alert" className="m-0 text-sm text-destructive">
            {t('email.loadFailed')}
          </p>
        ) : null}
        <Table data-slot="email-domain-list">
          <TableHeader>
            <TableRow>
              <TableHead>{t('email.domain')}</TableHead>
              <TableHead>{t('email.tenant')}</TableHead>
              <TableHead>{t('email.statusColumn')}</TableHead>
              <TableHead>{t('email.dmarc')}</TableHead>
              <TableHead>{t('email.created')}</TableHead>
              <TableHead>{t('email.checked')}</TableHead>
              <TableHead>{t('email.failedSince')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(data?.items ?? []).map((d) => (
              <TableRow key={d.domain} data-domain={d.domain}>
                <TableCell>{d.domain}</TableCell>
                <TableCell>{d.tenantName}</TableCell>
                <TableCell>
                  <Badge variant={d.status === 'verified' ? 'default' : 'secondary'}>
                    {t(`email.status.${d.status}`)}
                  </Badge>
                </TableCell>
                <TableCell>
                  {d.dmarc ? t(`email.dmarcValue.${d.dmarc}`, { defaultValue: d.dmarc }) : ''}
                </TableCell>
                <TableCell>{day(d.createdAt)}</TableCell>
                <TableCell>{day(d.checkedAt)}</TableCell>
                <TableCell>{day(d.failedSince)}</TableCell>
              </TableRow>
            ))}
            {data && data.items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-muted-foreground">
                  {t('email.noDomains')}
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={cursors.length <= 1}
            onClick={() => setCursors((list) => list.slice(0, -1))}
          >
            {t('email.previous')}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!data?.nextCursor}
            onClick={() =>
              data?.nextCursor && setCursors((list) => [...list, data.nextCursor ?? undefined])
            }
          >
            {t('email.next')}
          </Button>
        </div>
      </section>

      <section className="flex flex-col gap-3" data-slot="email-paused">
        <h2 className="m-0 text-lg font-semibold">{t('email.paused')}</h2>
        {paused.isError ? (
          <p role="alert" className="m-0 text-sm text-destructive">
            {t('email.loadFailed')}
          </p>
        ) : null}
        <Table data-slot="email-paused-list">
          <TableHeader>
            <TableRow>
              <TableHead>{t('email.tenant')}</TableHead>
              <TableHead>{t('email.pausedAt')}</TableHead>
              <TableHead>{t('email.pausedReason')}</TableHead>
              <TableHead>
                <span className="sr-only">{t('email.actions')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(paused.data?.items ?? []).map((p) => (
              <TableRow key={p.tenantId} data-tenant-id={p.tenantId}>
                <TableCell>{p.tenantName}</TableCell>
                <TableCell>{day(p.pausedAt)}</TableCell>
                <TableCell>
                  {t(`email.reason.${p.pausedReason}`, { defaultValue: p.pausedReason })}
                </TableCell>
                <TableCell>
                  {canWrite ? <ResumeTenant tenantId={p.tenantId} name={p.tenantName} /> : null}
                </TableCell>
              </TableRow>
            ))}
            {paused.data && paused.data.items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="text-center text-muted-foreground">
                  {t('email.noPaused')}
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </section>
    </div>
  );
}

function ResumeTenant({ tenantId, name }: { tenantId: string; name: string }) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  /** Who opened the form: the reason is theirs, whoever is signed in when it is sent. */
  const [typedBy, setTypedBy] = useState<string | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const resume = useMutation({
    mutationFn: () => api.emailOps.resume({ tenantId, reason: reason.trim(), staffId: typedBy }),
    onSuccess: async () => {
      setOpen(false);
      setReason('');
      await queryClient.invalidateQueries({ queryKey: ['email'] });
    },
    onError: (error) => {
      setFailed(true);
      // Somebody else is signed in by now: the page learns who.
      if (errorCode(error) === 'CONFLICT') {
        void queryClient.invalidateQueries({ queryKey: meQuery().queryKey });
      }
    },
  });
  const id = `resume-reason-${tenantId}`;
  return (
    <>
      <Button
        type="button"
        variant="outline"
        aria-label={t('email.resumeFor', { name })}
        onClick={() => {
          setFailed(false);
          setReason('');
          setTypedBy(knownStaffId());
          setOpen(true);
        }}
      >
        {t('email.resume')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={t('common:close')}>
          <DialogHeader>
            <DialogTitle>{t('email.resumeTitle', { name })}</DialogTitle>
            <DialogDescription>{t('email.resumeDescription')}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor={id}>{t('email.reason.label')}</Label>
            <Textarea
              id={id}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
            />
            {failed ? (
              <p role="alert" className="m-0 text-sm text-destructive">
                {t('email.resumeFailed')}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t('email.cancel')}
            </Button>
            <Button
              disabled={reason.trim() === '' || resume.isPending}
              onClick={() => resume.mutate()}
            >
              {t('email.confirmResume')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
