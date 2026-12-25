// The Domains tab: add a sending domain, the provider's records with copy buttons, DMARC advice,
// "Check now" and removal (design part 9, 2.27, 2.28 and 4.4).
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
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { api } from '../../../api';
import { loadFresh } from '../../../page-data';
import { CopyButton, ErrorNotice, formatTime, LoadFailed } from './common';

export type EmailDomain = Awaited<ReturnType<typeof api.emailDomains.list>>['items'][number];

export const DOMAINS_KEY = ['email', 'domains'] as const;
const domainsQuery = () => ({ queryKey: DOMAINS_KEY, queryFn: () => api.emailDomains.list() });

/**
 * The client the route's loader put the domains in (the app's): the tab reads them there. Unset
 * (the tab drawn on its own, as in its tests) the tab uses the client around it.
 */
let loadedIn: QueryClient | undefined;

/**
 * The email page's data loader for this tab (TNAV2S04): fresh domains in `client` before the page
 * shows. An error stays in the cache for the tab to draw, except `UNAUTHENTICATED` (`loadFresh`).
 */
export async function loadDomains(client: QueryClient): Promise<void> {
  loadedIn = client;
  await loadFresh(DOMAINS_KEY, () => client.prefetchQuery(domainsQuery()));
}

/** What a person is told to publish when no DMARC record exists (never a stricter policy). */
export const DMARC_SUGGESTION = 'v=DMARC1; p=none';

/**
 * Advice for the verdict of the platform's DMARC check. It never asks to weaken a policy: an
 * enforcing record needs no change, and a monitoring one is only pointed to the next step.
 */
export function DmarcAdvice({ domain }: { domain: EmailDomain }) {
  const { t } = useTranslation('email');
  const verdict = domain.dmarc ?? 'unchecked';
  return (
    <div className="flex flex-col gap-1 text-sm" data-slot="dmarc-advice" data-verdict={verdict}>
      <p className="font-medium">{t('dmarc.heading')}</p>
      <p>{t(`dmarc.${verdict}`, { domain: domain.domain })}</p>
      {verdict === 'missing' ? (
        <p className="flex flex-wrap items-center gap-2">
          <span className="text-xs">{t('dmarc.recordName', { domain: domain.domain })}</span>
          <code dir="ltr" className="break-all font-mono text-xs">
            {DMARC_SUGGESTION}
          </code>
          <CopyButton text={DMARC_SUGGESTION} label={t('dmarc.copy')} />
        </p>
      ) : null}
    </div>
  );
}

/** The provider's records of one domain, each with its status and one copy button. */
export function RecordsTable({ domain }: { domain: EmailDomain }) {
  const { t } = useTranslation('email');
  if (domain.records.length === 0) return <p className="text-sm">{t('domains.noRecords')}</p>;
  const caption = t('domains.recordsHeading', { domain: domain.domain });
  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm font-medium">{caption}</p>
      <Table aria-label={caption} data-slot="email-records">
        <TableHeader>
          <TableRow>
            <TableHead>{t('domains.recordType')}</TableHead>
            <TableHead>{t('domains.recordName')}</TableHead>
            <TableHead>{t('domains.recordValue')}</TableHead>
            <TableHead>{t('domains.recordPriority')}</TableHead>
            <TableHead>{t('domains.recordStatus')}</TableHead>
            <TableHead>{t('domains.recordCopy')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {domain.records.map((r, i) => (
            <TableRow key={`${r.type}-${r.name}-${i}`} data-slot="email-record">
              <TableCell>{r.type}</TableCell>
              <TableCell dir="ltr" className="break-all font-mono text-xs">
                {r.name}
              </TableCell>
              <TableCell dir="ltr" className="break-all font-mono text-xs">
                {r.value}
              </TableCell>
              <TableCell>{r.priority ?? ''}</TableCell>
              <TableCell data-slot="record-status" data-status={r.status}>
                {r.status}
              </TableCell>
              <TableCell>
                <CopyButton
                  text={r.value}
                  label={t('domains.copyRecord', { type: r.type, name: r.name })}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function DomainsTab() {
  const { t, i18n } = useTranslation('email');
  // The shell's page runtime has a query client of its own: the domains are read from the client
  // the loader put them in (no second request). A tab (rule 4): reopened after an error, it asks
  // again (the default `retryOnMount`).
  const runtime = useQueryClient();
  const client = loadedIn ?? runtime;
  const listing = useQuery({ ...domainsQuery(), refetchOnMount: false }, client);
  const [name, setName] = useState('');
  const [failure, setFailure] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [removing, setRemoving] = useState<EmailDomain | null>(null);

  // The senders tab reads the domains from the page runtime's client.
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: DOMAINS_KEY }),
      client === runtime ? undefined : runtime.invalidateQueries({ queryKey: DOMAINS_KEY }),
    ]);
  const add = useMutation({
    mutationFn: (domain: string) => api.emailDomains.add({ domain }),
    onSuccess: (d) => {
      setName('');
      setNotice(t('domains.added', { domain: d.domain }));
    },
    onError: setFailure,
    onSettled: refresh,
  });
  const check = useMutation({
    mutationFn: (domain: string) => api.emailDomains.check({ domain }),
    onSuccess: (d) =>
      setNotice(
        t(d.status === 'verified' ? 'domains.verified' : 'domains.notYet', { domain: d.domain }),
      ),
    onError: setFailure,
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: (domain: string) => api.emailDomains.remove({ domain }),
    onSuccess: (_r, domain) => setNotice(t('domains.removed', { domain })),
    onError: setFailure,
    // Awaited like the other two, so the buttons stay off until the list is read again.
    onSettled: () =>
      Promise.all([refresh(), runtime.invalidateQueries({ queryKey: ['email', 'senders'] })]),
  });
  const busy = add.isPending || check.isPending || remove.isPending;
  const data = listing.data;

  function submit(event: FormEvent) {
    event.preventDefault();
    setFailure(null);
    setNotice(null);
    add.mutate(name.trim());
  }

  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted-foreground">{t('domains.intro')}</p>
      <ErrorNotice error={failure} />
      {notice ? (
        <p role="status" className="text-sm">
          {notice}
        </p>
      ) : null}
      {listing.isError ? <LoadFailed /> : null}
      {!data && !listing.isError ? (
        <p className="text-sm text-muted-foreground">{t('loading')}</p>
      ) : null}

      <form onSubmit={submit} className="flex flex-col gap-3" aria-label={t('domains.addHeading')}>
        <h2 className="text-lg font-medium">{t('domains.addHeading')}</h2>
        <div className="flex flex-col gap-2">
          <Label htmlFor="email-domain-name">{t('domains.domain')}</Label>
          <Input
            id="email-domain-name"
            type="text"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            dir="ltr"
            required
            aria-describedby="email-domain-help"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <p id="email-domain-help" className="text-xs text-muted-foreground">
            {t('domains.domainHelp')}
          </p>
        </div>
        <div>
          <Button type="submit" disabled={busy || name.trim() === ''}>
            {t('domains.add')}
          </Button>
        </div>
      </form>

      {data ? (
        <div className="flex flex-col gap-6">
          <h2 className="text-lg font-medium">
            {t('domains.listHeading', { count: data.items.length, limit: data.limit })}
          </h2>
          {data.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('domains.none')}</p>
          ) : null}
          {data.items.map((d) => (
            <section
              key={d.domain}
              className="flex flex-col gap-3 rounded-lg border p-4"
              data-domain={d.domain}
              aria-label={d.domain}
            >
              <div className="flex flex-wrap items-center gap-3">
                <h3 dir="ltr" className="break-all font-medium">
                  {d.domain}
                </h3>
                <Badge
                  variant={d.status === 'verified' ? 'default' : 'secondary'}
                  data-slot="domain-status"
                  data-status={d.status}
                >
                  {t(`domains.status.${d.status}`)}
                </Badge>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setFailure(null);
                    setNotice(null);
                    check.mutate(d.domain);
                  }}
                >
                  {t('domains.checkNow')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setFailure(null);
                    setNotice(null);
                    setRemoving(d);
                  }}
                >
                  {t('domains.remove')}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {d.checkedAt
                  ? t('domains.checkedAt', { time: formatTime(d.checkedAt, i18n.language) })
                  : t('domains.neverChecked')}
              </p>
              <RecordsTable domain={d} />
              <DmarcAdvice domain={d} />
            </section>
          ))}
        </div>
      ) : null}

      <Dialog open={removing !== null} onOpenChange={(open) => (open ? null : setRemoving(null))}>
        <DialogContent closeLabel={t('common:close')}>
          <DialogHeader>
            <DialogTitle>{t('domains.removeTitle', { domain: removing?.domain })}</DialogTitle>
            <DialogDescription>{t('domains.removeText')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRemoving(null)}>
              {t('cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                if (!removing) return;
                remove.mutate(removing.domain);
                setRemoving(null);
              }}
            >
              {t('domains.remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
