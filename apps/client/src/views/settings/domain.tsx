// `/settings/domain`: the custom domain of the workspace. The admin enters a domain, sees the DNS
// record to create at their DNS provider, and verifies it; an active domain answers for the
// workspace. Only for a user who holds `customize` in a workspace that has the feature
// `domains.custom`; everyone else gets the not-found page. Data comes only from `api.domains.*`.
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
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
import { type QueryClient, useMutation, useQuery } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { api, errorCode, meQuery, queryClient } from '../../api';
import type { PageMe } from '../../page-chunk';
import { loadFresh } from '../../page-data';
import { NotFound } from '../not-found';

type Domain = Awaited<ReturnType<typeof api.domains.list>>['domains'][number];

const KEY = ['domains'] as const;
const domainsQuery = () => ({ queryKey: KEY, queryFn: () => api.domains.list() });

/**
 * The route's data loader (`pageChunk` calls it once this chunk is in): fresh domains before the
 * page shows, for the user the page lets in (its check, copied) and nobody else (TNAV2S04).
 */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (!(me.features.includes('domains.custom') && me.grants.customize === true)) return;
  await loadFresh(KEY, () => client.prefetchQuery(domainsQuery()));
}

/** The translation key (under `shell:domain.errors`) for what the API refused with. */
function problemOf(error: unknown): string {
  const code = errorCode(error);
  const data = (error as { data?: unknown } | null)?.data as
    | { issues?: { code?: string }[]; reason?: string }
    | undefined;
  if (code === 'CONFLICT' && data?.reason === 'hostname_taken') return 'taken';
  if (code === 'NOT_FOUND') return 'notFound';
  if (code === 'FORBIDDEN') return 'forbidden';
  if (code === 'VALIDATION') {
    const issue = data?.issues?.[0]?.code;
    if (issue === 'invalid') return 'invalid';
    if (issue === 'reserved') return 'reserved';
    if (issue === 'too_many') return 'tooMany';
  }
  return 'generic';
}

const FAILURE_LIMIT_MS = 48 * 60 * 60 * 1000;

/** A date and time in the user's language. */
const when = (language: string, iso: string): string =>
  new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );

type Notice =
  | { kind: 'error'; error: unknown }
  | { kind: 'added' | 'verified' | 'notYet' | 'removed'; hostname: string }
  | null;

function RecordTable({ domain }: { domain: Domain }) {
  const { t } = useTranslation('shell');
  if (!domain.record) return <p className="text-sm">{t('domain.noRecord')}</p>;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm font-medium">{t('domain.recordHeading')}</p>
      <Table aria-label={t('domain.recordHeading')} data-slot="dns-record">
        <TableHeader>
          <TableRow>
            <TableHead>{t('domain.recordType')}</TableHead>
            <TableHead>{t('domain.recordName')}</TableHead>
            <TableHead>{t('domain.recordValue')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell data-slot="record-type">{domain.record.type}</TableCell>
            <TableCell data-slot="record-name" className="break-all font-mono text-xs">
              {domain.record.name}
            </TableCell>
            <TableCell data-slot="record-value" className="break-all font-mono text-xs">
              {domain.record.value}
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>
  );
}

export function DomainPage() {
  const { t, i18n } = useTranslation('shell');
  const me = useQuery(meQuery());
  const allowed =
    me.data?.features.includes('domains.custom') === true && me.data.grants.customize === true;
  // The shell's page runtime has a query client of its own: the domains are read from the app's
  // client, where the loader put them (no second request; an error it met is drawn as it is).
  const client = queryClient;
  const listing = useQuery(
    { ...domainsQuery(), enabled: allowed, refetchOnMount: false, retryOnMount: false },
    client,
  );
  const [notice, setNotice] = useState<Notice>(null);
  const [hostname, setHostname] = useState('');
  const [removing, setRemoving] = useState<Domain | null>(null);

  const refresh = () => client.invalidateQueries({ queryKey: KEY });
  const add = useMutation({
    mutationFn: (name: string) => api.domains.request({ hostname: name }),
    onSuccess: (domain) => {
      setHostname('');
      setNotice({ kind: 'added', hostname: domain.hostname });
    },
    onError: (error) => setNotice({ kind: 'error', error }),
    onSettled: refresh,
  });
  const verify = useMutation({
    mutationFn: (name: string) => api.domains.verify({ hostname: name }),
    onSuccess: (domain) =>
      setNotice({
        kind: domain.status === 'active' ? 'verified' : 'notYet',
        hostname: domain.hostname,
      }),
    onError: (error) => setNotice({ kind: 'error', error }),
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: (name: string) => api.domains.remove({ hostname: name }),
    onSuccess: (result) => setNotice({ kind: 'removed', hostname: result.hostname }),
    onError: (error) => setNotice({ kind: 'error', error }),
    onSettled: refresh,
  });

  if (!me.data) return null;
  if (!allowed) return <NotFound />;

  const data = listing.data;
  const busy = add.isPending || verify.isPending || remove.isPending;

  function submit(event: FormEvent) {
    event.preventDefault();
    setNotice(null);
    add.mutate(hostname.trim());
  }

  return (
    <section className="flex max-w-4xl flex-col gap-6" aria-labelledby="domain-title">
      <div className="flex flex-col gap-1">
        <h1 id="domain-title" className="text-xl font-semibold">
          {t('domain.title')}
        </h1>
        <p className="text-sm text-muted-foreground">{t('domain.intro')}</p>
      </div>

      {notice?.kind === 'error' ? (
        <Alert variant="destructive">
          <AlertDescription>{t(`domain.errors.${problemOf(notice.error)}`)}</AlertDescription>
        </Alert>
      ) : null}
      {notice && notice.kind !== 'error' ? (
        <p role="status" className="text-sm">
          {t(`domain.${notice.kind}`, { hostname: notice.hostname })}
        </p>
      ) : null}
      {listing.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{t('domain.loadFailed')}</AlertDescription>
        </Alert>
      ) : null}
      {!data && !listing.isError ? (
        <p className="text-sm text-muted-foreground">{t('domain.loading')}</p>
      ) : null}

      <form onSubmit={submit} className="flex flex-col gap-3" aria-label={t('domain.addHeading')}>
        <h2 className="text-lg font-medium">{t('domain.addHeading')}</h2>
        <div className="flex flex-col gap-2">
          <Label htmlFor="domain-hostname">{t('domain.hostname')}</Label>
          <Input
            id="domain-hostname"
            type="text"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            dir="ltr"
            required
            aria-describedby="domain-hostname-help"
            value={hostname}
            onChange={(e) => setHostname(e.target.value)}
          />
          <p id="domain-hostname-help" className="text-xs text-muted-foreground">
            {t('domain.hostnameHelp')}
          </p>
        </div>
        <div>
          <Button type="submit" disabled={busy || hostname.trim() === ''}>
            {t('domain.add')}
          </Button>
        </div>
      </form>

      {data ? (
        <div className="flex flex-col gap-4">
          <h2 className="text-lg font-medium">{t('domain.listHeading')}</h2>
          {data.domains.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('domain.none')}</p>
          ) : (
            <Table aria-label={t('domain.listHeading')}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('domain.hostname')}</TableHead>
                  <TableHead>{t('domain.status')}</TableHead>
                  <TableHead>{t('domain.actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.domains.map((d) => (
                  <TableRow key={d.hostname} data-domain={d.hostname}>
                    <TableCell dir="ltr" className="break-all">
                      {d.hostname}
                    </TableCell>
                    <TableCell data-slot="domain-status" data-status={d.status}>
                      {t(`domain.${d.status}`)}
                      {d.expiresAt ? (
                        <p className="text-xs text-muted-foreground" data-slot="domain-expires">
                          {t('domain.expiresAt', { date: when(i18n.language, d.expiresAt) })}
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell className="flex gap-2">
                      {d.status === 'pending' ? (
                        <Button
                          type="button"
                          size="sm"
                          disabled={busy}
                          onClick={() => {
                            setNotice(null);
                            verify.mutate(d.hostname);
                          }}
                        >
                          {t('domain.verify')}
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                          setNotice(null);
                          setRemoving(d);
                        }}
                      >
                        {t('domain.remove')}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {data.domains
            .filter((d) => d.failingSince)
            .map((d) => (
              <Alert key={d.hostname} data-failing-for={d.hostname}>
                <AlertDescription>
                  <strong>{t('domain.failingTitle')}</strong> <span dir="ltr">{d.hostname}</span>{' '}
                  {t('domain.failing', {
                    since: when(i18n.language, d.failingSince as string),
                    until: when(
                      i18n.language,
                      new Date(
                        new Date(d.failingSince as string).getTime() + FAILURE_LIMIT_MS,
                      ).toISOString(),
                    ),
                  })}
                </AlertDescription>
              </Alert>
            ))}
          {data.domains
            .filter((d) => d.status === 'pending')
            .map((d) => (
              <div key={d.hostname} className="flex flex-col gap-1" data-record-for={d.hostname}>
                <p className="text-sm" dir="ltr">
                  {d.hostname}
                </p>
                <RecordTable domain={d} />
              </div>
            ))}
        </div>
      ) : null}

      <Dialog open={removing !== null} onOpenChange={(open) => (open ? null : setRemoving(null))}>
        <DialogContent closeLabel={t('common:close')}>
          <DialogHeader>
            <DialogTitle>{t('domain.removeTitle', { hostname: removing?.hostname })}</DialogTitle>
            <DialogDescription>{t('domain.removeText')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRemoving(null)}>
              {t('domain.cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                if (!removing) return;
                remove.mutate(removing.hostname);
                setRemoving(null);
              }}
            >
              {t('domain.remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
