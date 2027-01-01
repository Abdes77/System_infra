// The page of own domains, for each surface that has some: the workspace (`domain.tsx`) and the
// customer portal (`portal-domain.tsx`). The admin enters a domain, sees the DNS record to create at
// their DNS provider, and verifies it. Only for a user who holds the surface's grant in a company
// that has its feature; everyone else gets the not-found page and nothing is read. What differs is
// the `DomainSurface`; both APIs have the same shapes and refusals.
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
import { useReturnFocus } from '@erp/ui/page-parts';
import { problemOf } from '@erp/ui/problem';
import { type QueryClient, useMutation, useQuery } from '@tanstack/react-query';
import { type ComponentType, type FormEvent, useEffect, useRef, useState } from 'react';
import { type api, errorCode, meQuery, queryClient } from '../../api';
import type { PageMe } from '../../page-chunk';
import { loadFresh } from '../../page-data';
import { NotFound } from '../not-found';
import { type PageState, PageStateView } from './parts/PageFrame';

type Domain = Awaited<ReturnType<typeof api.domains.list>>['domains'][number];
type Call = 'request' | 'verify' | 'remove';

export type DomainSurface = {
  feature: string;
  grant: keyof PageMe['grants'];
  queryKey: readonly [string];
  api: Pick<typeof api.domains, 'list' | Call>;
  /** The catalog namespace and the prefix in it: every surface has all the keys asked here. */
  namespace: string;
  prefix: string;
  /** The id of the title. */
  titleId: string;
  /** The text (under `errors`) for `NOT_FOUND` of a call; "no longer exists" when left out. */
  notFound?: Partial<Record<Call, string>>;
  /**
   * The list loads and fails as on the newer settings pages, with "Try again"; without it the texts
   * `loading` and `loadFailed` stand above the form.
   */
  retry?: boolean;
  /** What stands under the title, and above the list of own names. */
  Head?: ComponentType;
  Beside?: ComponentType;
};

/** The keys (under `errors`) for what the API refused with, on every surface. */
export const DOMAIN_PROBLEMS = {
  'CONFLICT:hostname_taken': 'taken',
  'CONFLICT:hostname_proof': 'proof',
  NOT_FOUND: 'notFound',
  FORBIDDEN: 'forbidden',
  'VALIDATION:invalid': 'invalid',
  'VALIDATION:reserved': 'reserved',
  'VALIDATION:too_many': 'tooMany',
} as const;

/** The key for a refused call: a surface may have its own text for the `NOT_FOUND` of a call. */
function problemKey(error: unknown, call: Call, { notFound }: DomainSurface): string {
  const { key } = problemOf(error, DOMAIN_PROBLEMS);
  return key === DOMAIN_PROBLEMS.NOT_FOUND ? (notFound?.[call] ?? key) : key;
}

const FAILURE_LIMIT_MS = 48 * 60 * 60 * 1000;

/** A date and time in the user's language. */
const when = (language: string, iso: string): string =>
  new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );

type Notice =
  | { kind: 'error'; error: unknown; call: Call }
  | { kind: 'added' | 'verified' | 'notYet' | 'removed'; hostname: string }
  | null;

/** The texts of a surface, by their key under its prefix. */
type Say = (key: string, values?: Record<string, unknown>) => string;

/** The record a refused request asks for first (`CONFLICT` `hostname_proof`); null for any other. */
function proofOf(error: unknown): Domain['record'] {
  const data = (error as { data?: { reason?: unknown; record?: Domain['record'] } } | null)?.data;
  return data?.reason === 'hostname_proof' ? (data.record ?? null) : null;
}

function RecordTable({ record, t }: { record: Domain['record']; t: Say }) {
  if (!record) return <p className="text-sm">{t('noRecord')}</p>;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm font-medium">{t('recordHeading')}</p>
      <Table aria-label={t('recordHeading')} data-slot="dns-record">
        <TableHeader>
          <TableRow>
            <TableHead>{t('recordType')}</TableHead>
            <TableHead>{t('recordName')}</TableHead>
            <TableHead>{t('recordValue')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell data-slot="record-type">{record.type}</TableCell>
            <TableCell
              data-slot="record-name"
              className="break-all font-mono text-xs max-sm:whitespace-normal"
            >
              {record.name}
            </TableCell>
            <TableCell
              data-slot="record-value"
              className="break-all font-mono text-xs max-sm:whitespace-normal"
            >
              {record.value}
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>
  );
}

/** The page of `surface`, and its route's data loader. */
export function domainPage(surface: DomainSurface) {
  const { queryKey, namespace, prefix, titleId, Head, Beside } = surface;
  const domainsQuery = () => ({ queryKey, queryFn: () => surface.api.list() });
  const allowedFor = (me: PageMe): boolean =>
    me.features.includes(surface.feature) && me.grants[surface.grant] === true;

  /**
   * `pageChunk` calls it once the page's chunk is in: fresh domains before the page shows, for the
   * user the page lets in and nobody else (TNAV2S04).
   */
  async function loadData(me: PageMe, client: QueryClient): Promise<void> {
    if (!allowedFor(me)) return;
    await loadFresh(queryKey, () => client.prefetchQuery(domainsQuery()));
  }

  function DomainPage() {
    const { t: translate, i18n } = useTranslation(namespace);
    const t: Say = (key, values) => translate(`${prefix}.${key}`, values ?? {});
    // The shell's page runtime has a query client of its own: `me` and the domains are read from the
    // app's client, where the loader put them (no second request; an error it met is drawn as it is).
    const client = queryClient;
    const me = useQuery(meQuery(), client);
    const allowed = me.data !== undefined && allowedFor(me.data);
    const listing = useQuery(
      { ...domainsQuery(), enabled: allowed, refetchOnMount: false, retryOnMount: false },
      client,
    );
    const [notice, setNotice] = useState<Notice>(null);
    const [hostname, setHostname] = useState('');
    const [removing, setRemoving] = useState<Domain | null>(null);
    const said = useRef<HTMLDivElement>(null);
    const returnFocus = useReturnFocus(() => said.current);
    // The pressed button is disabled while the call runs and may be gone after it: the focus that was
    // lost with it goes to what is said.
    useEffect(() => {
      const at = document.activeElement;
      if (notice && (!at || at === document.body)) said.current?.focus();
    }, [notice]);

    const refresh = () => client.invalidateQueries({ queryKey });
    const add = useMutation({
      mutationFn: (name: string) => surface.api.request({ hostname: name }),
      onSuccess: (domain) => {
        setHostname('');
        setNotice({ kind: 'added', hostname: domain.hostname });
      },
      onError: (error) => setNotice({ kind: 'error', error, call: 'request' }),
      onSettled: refresh,
    });
    const verify = useMutation({
      mutationFn: (name: string) => surface.api.verify({ hostname: name }),
      onSuccess: (domain) =>
        setNotice({
          kind: domain.status === 'active' ? 'verified' : 'notYet',
          hostname: domain.hostname,
        }),
      onError: (error) => setNotice({ kind: 'error', error, call: 'verify' }),
      onSettled: refresh,
    });
    const remove = useMutation({
      mutationFn: (name: string) => surface.api.remove({ hostname: name }),
      // The row goes first: the question may still be closing when the answer comes, and its closing
      // must find either the button it was opened with or what is said.
      onSettled: async (result, error) => {
        await refresh();
        if (result) setNotice({ kind: 'removed', hostname: result.hostname });
        else setNotice({ kind: 'error', error, call: 'remove' });
      },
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

    const list = data ? (
      <div className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">{t('listHeading')}</h2>
        {Beside ? <Beside /> : null}
        {data.domains.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('none')}</p>
        ) : (
          <Table aria-label={t('listHeading')}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('hostname')}</TableHead>
                <TableHead>{t('status')}</TableHead>
                <TableHead>{t('actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.domains.map((d) => (
                <TableRow key={d.hostname} data-domain={d.hostname}>
                  <TableCell className="break-all max-sm:whitespace-normal">
                    <bdi dir="ltr">{d.hostname}</bdi>
                  </TableCell>
                  <TableCell
                    data-slot="domain-status"
                    data-status={d.status}
                    className="whitespace-normal"
                  >
                    {t(d.status)}
                    {d.expiresAt ? (
                      <p className="text-xs text-muted-foreground" data-slot="domain-expires">
                        {t('expiresAt', { date: when(i18n.language, d.expiresAt) })}
                      </p>
                    ) : null}
                  </TableCell>
                  <TableCell className="flex gap-2 max-sm:flex-col">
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
                        {t('verify')}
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
                      {t('remove')}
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
                <strong>{t('failingTitle')}</strong> <bdi dir="ltr">{d.hostname}</bdi>{' '}
                {t('failing', {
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
              <p className="text-sm break-all">
                <bdi dir="ltr">{d.hostname}</bdi>
              </p>
              <RecordTable record={d.record} t={t} />
            </div>
          ))}
      </div>
    ) : null;
    const state: PageState = data
      ? { kind: 'ready' }
      : listing.isError
        ? { kind: 'error', onRetry: () => void listing.refetch(), text: t('loadFailed') }
        : { kind: 'loading' };

    return (
      <section className="flex max-w-4xl flex-col gap-6" aria-labelledby={titleId}>
        <div className="flex flex-col gap-1">
          <h1 id={titleId} className="text-xl font-semibold">
            {t('title')}
          </h1>
          <p className="text-sm text-muted-foreground">{t('intro')}</p>
        </div>
        {Head ? <Head /> : null}

        <div
          ref={said}
          tabIndex={-1}
          data-slot="domain-said"
          className="rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 empty:hidden"
        >
          {notice?.kind === 'error' ? (
            <Alert variant="destructive">
              <AlertDescription>
                {errorCode(notice.error) === 'TENANT_READ_ONLY'
                  ? translate('billing:readOnly.refused')
                  : t(`errors.${problemKey(notice.error, notice.call, surface)}`)}
              </AlertDescription>
            </Alert>
          ) : null}
          {notice?.kind === 'error' && proofOf(notice.error) ? (
            <div className="mt-3" data-slot="domain-proof">
              <RecordTable record={proofOf(notice.error)} t={t} />
            </div>
          ) : null}
          {notice && notice.kind !== 'error' ? (
            <p role="status" className="text-sm">
              {t(notice.kind, { hostname: notice.hostname })}
            </p>
          ) : null}
        </div>
        {listing.isError && (data || !surface.retry) ? (
          <Alert variant="destructive">
            <AlertDescription>{t('loadFailed')}</AlertDescription>
          </Alert>
        ) : null}
        {!data && !listing.isError && !surface.retry ? (
          <p className="text-sm text-muted-foreground">{t('loading')}</p>
        ) : null}

        <form onSubmit={submit} className="flex flex-col gap-3" aria-label={t('addHeading')}>
          <h2 className="text-lg font-medium">{t('addHeading')}</h2>
          <div className="flex flex-col gap-2">
            <Label htmlFor="domain-hostname">{t('hostname')}</Label>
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
              {t('hostnameHelp')}
            </p>
          </div>
          <div>
            <Button type="submit" disabled={busy || hostname.trim() === ''}>
              {t('add')}
            </Button>
          </div>
        </form>

        {surface.retry ? <PageStateView state={state}>{list}</PageStateView> : list}

        <Dialog open={removing !== null} onOpenChange={(open) => (open ? null : setRemoving(null))}>
          <DialogContent
            closeLabel={translate('common:close')}
            className="bg-card"
            {...returnFocus}
          >
            <DialogHeader className="px-6 sm:ps-0">
              <DialogTitle className="leading-snug wrap-anywhere">
                {t('removeTitle', { hostname: removing?.hostname })}
              </DialogTitle>
              <DialogDescription>{t('removeText')}</DialogDescription>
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
                  remove.mutate(removing.hostname);
                  setRemoving(null);
                }}
              >
                {t('remove')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </section>
    );
  }

  return { DomainPage, loadData };
}
