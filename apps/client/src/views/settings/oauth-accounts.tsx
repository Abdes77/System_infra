// The connected account of a connection on `/settings/connections` (TUI06S14a, autobuild/SPEC.md
// QU06.18, QU06.19): what `connections.oauth.status` says of it, the button that starts the sign-in
// at the vendor, and what the page says when the browser comes back from there. The server decides
// everything; this only shows it. A refusal or a failure is a text of ours chosen by its code, and
// no code is ever printed. `AccountState` is drawn only with the feature `connectors.oauth`.
import { useTranslation } from '@erp/i18n';
import { ownCache } from '@erp/runtime';
import { Alert, AlertDescription, Button } from '@erp/ui';
import { useMutation, useQueries, useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { api, queryClient } from '../../api';
import { goTo } from '../../outgoing';
import { issuesOf } from './parts/problem';

type Status = Awaited<ReturnType<typeof api.connections.oauth.status>>;
type Translate = ReturnType<typeof useTranslation>['t'];

/** Under `['connections']`, so every change of the connections reads the statuses again. */
const statusQuery = (id: string) => ({
  queryKey: ['connections', 'oauth', id] as const,
  queryFn: () => api.connections.oauth.status({ connectionId: id }),
  refetchOnMount: 'always' as const,
});

/** How old a sign-in may be for `oauth=ok` to be believed. */
const JUST_NOW_MS = 10 * 60_000;

/** The refusals of `start` that have a text of their own. */
const START_CODES: ReadonlySet<string> = new Set([
  'oauth_not_configured',
  'connection_disabled',
  'connector_off',
  'oauth_off',
  'oauth_flow',
  'secrets_unavailable',
  'oauth_state_limit',
]);

/** The codes of a failed return that have a text of their own. */
const RETURN_CODES: ReadonlySet<string> = new Set([
  'oauth_not_signed_in',
  'oauth_wrong_user',
  'oauth_no_grant',
  'tenant_locked',
  'connector_off',
  'oauth_state_invalid',
  'oauth_bad_code',
  'oauth_off',
  'oauth_not_configured',
  'connection_missing',
  'connection_disabled',
  'secrets_unavailable',
  'oauth_vendor_error',
  'oauth_error',
  'oauth_access_denied',
]);

const REASON_CODES: ReadonlySet<string> = new Set([
  'oauth_no_refresh_token',
  'oauth_refresh_failed',
  'oauth_bad_answer',
  'oauth_not_connected',
  'oauth_refresh_busy',
  'oauth_not_configured',
  'secrets_unavailable',
]);

/** The errors a token endpoint answers (RFC 6749 5.2), stored as `oauth_<error>`. */
const REFUSED_CODES: ReadonlySet<string> = new Set([
  'oauth_invalid_grant',
  'oauth_invalid_client',
  'oauth_invalid_request',
  'oauth_invalid_scope',
  'oauth_unauthorized_client',
  'oauth_unsupported_grant_type',
  'oauth_vendor_error',
  // The vendor refused every renewal for a day, with a code that says nothing we know.
  'oauth_refresh_refused',
]);

/** The codes of the outgoing-call gate (`EgressErrorCode`): all one text. */
const GATE_CODES: ReadonlySet<string> = new Set([
  'scheme',
  'credentials_in_url',
  'ip_literal',
  'port',
  'host_not_allowed',
  'host_blocked',
  'self_host',
  'dns_failed',
  'address_not_public',
  'header_not_allowed',
  'secret_unknown',
  'body_too_large',
  'response_too_large',
  'timeout',
  'connect_failed',
  'tls',
  'too_many_redirects',
]);

function reasonText(t: Translate, code: string, vendor: string): string {
  const values = { vendor, product: t('common:brand') };
  if (REASON_CODES.has(code)) return t(`oauth.reason.${code}`, values);
  if (REFUSED_CODES.has(code)) return t('oauth.reason.refused', values);
  if (GATE_CODES.has(code)) return t('oauth.reason.unreachable', values);
  return t('errors.generic');
}

function format(iso: string, language: string, options: Intl.DateTimeFormatOptions): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(language, options).format(date);
}

/** Whether the browser may be sent to an address: only an `https:` one. */
function isHttps(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Starts the sign-in at the vendor and sends the browser there; works once. */
function ConnectButton({ id, label, name }: { id: string; label: string; name: string }) {
  const { t } = useTranslation('connectors');
  const busy = useRef(false);
  const [opening, setOpening] = useState(false);
  const stop = () => {
    busy.current = false;
    setOpening(false);
  };
  const start = useMutation({
    mutationFn: () => api.connections.oauth.start({ connectionId: id }),
    onMutate: () => ownCache(queryClient),
    onSuccess: ({ url }, _none, cache) => {
      // Somebody else signed in meanwhile: their browser is not sent to a sign-in they did not begin.
      if (!cache.mine()) return;
      if (!isHttps(url) || !goTo(url)) stop();
    },
    onError: stop,
  });
  // "Back" from the vendor may bring the page back as it was left.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      busy.current = false;
      setOpening(false);
    };
    window.addEventListener('pageshow', restored);
    return () => window.removeEventListener('pageshow', restored);
  }, []);

  const code = issuesOf(start.error).find((i) => i.path === 'connectionId')?.code;
  const refused = start.isError || (start.data !== undefined && !isHttps(start.data.url));
  const text = opening ? t('oauth.opening') : label;
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="self-start aria-disabled:opacity-50"
        aria-disabled={opening}
        aria-label={`${text}: ${name}`}
        onClick={() => {
          if (busy.current) return;
          busy.current = true;
          setOpening(true);
          start.reset();
          start.mutate();
        }}
      >
        {text}
      </Button>
      {refused ? (
        <p role="alert" className="text-xs text-destructive">
          {code !== undefined && START_CODES.has(code)
            ? t(`oauth.start.${code}`, { product: t('common:brand') })
            : t('errors.generic')}
        </p>
      ) : null}
    </>
  );
}

/** The words and the button of a status that says `oauth: true`. */
function Account({
  status,
  id,
  name,
  vendor,
}: {
  status: Status;
  id: string;
  name: string;
  vendor: string;
}) {
  const { t, i18n } = useTranslation('connectors');
  const failed = status.refreshFailedAt !== null;
  const ahead = status.expiresAt !== null && new Date(status.expiresAt).getTime() > Date.now();
  // A token without an end stays usable whatever the last renewal said.
  const access = status.connected && (status.expiresAt === null || ahead);
  const code = status.flow === 'code';
  const lost = (failed && !access) || (!status.connected && status.connectedAt !== null);
  // Client credentials whose first token was refused: there was never a connection to lose.
  const never = !code && status.connectedAt === null;
  const reason =
    status.refreshFailedCode === null ? null : reasonText(t, status.refreshFailedCode, vendor);

  if (lost && !never) {
    return (
      <>
        <p className="text-destructive">{t('oauth.account.lost', { vendor })}</p>
        {reason !== null ? <p className="text-muted-foreground">{reason}</p> : null}
        {code ? <ConnectButton id={id} name={name} label={t('oauth.again')} /> : null}
      </>
    );
  }
  if (status.connected && status.connectedAt !== null) {
    const day = format(status.connectedAt, i18n.language, { dateStyle: 'medium' });
    // The access still runs, but its renewal was refused: a new sign-in is the sure way. Only the
    // mark after a day of unclear refusals (`oauth_refresh_refused`) may still go by itself.
    const refused = code && failed && ahead;
    const until =
      failed && ahead && status.expiresAt !== null ? (
        <p className="text-muted-foreground">
          {t('oauth.account.until', {
            time: format(status.expiresAt, i18n.language, {
              dateStyle: 'short',
              timeStyle: 'short',
            }),
          })}
        </p>
      ) : null;
    // The vendor does not answer (never beside a refusal): nothing a person could do about it.
    if (status.unreachableSince) {
      const since = format(status.unreachableSince, i18n.language, { dateStyle: 'medium' });
      return <p>{t('oauth.account.unreachable', { vendor, day: since })}</p>;
    }
    if (refused) {
      return (
        <>
          <p>{t('oauth.account.sinceRefused', { day })}</p>
          {reason !== null ? <p className="text-muted-foreground">{reason}</p> : null}
          {until}
          <ConnectButton id={id} name={name} label={t('oauth.again')} />
        </>
      );
    }
    return (
      <>
        <p>{t('oauth.account.since', { day })}</p>
        {until}
      </>
    );
  }
  return (
    <>
      <p>{t('oauth.account.none')}</p>
      {!code && reason !== null ? <p className="text-muted-foreground">{reason}</p> : null}
      {code ? (
        <ConnectButton id={id} name={name} label={t('oauth.connect', { vendor })} />
      ) : reason === null ? (
        <p className="text-muted-foreground">{t('oauth.account.byItself')}</p>
      ) : null}
    </>
  );
}

const BOX = 'mt-1 flex w-64 flex-col gap-1 text-xs font-normal whitespace-normal';

/** The account of one connection; nothing for a connector without OAuth. */
export function AccountState({ id, name, vendor }: { id: string; name: string; vendor: string }) {
  const { t } = useTranslation('connectors');
  const status = useQuery(statusQuery(id), queryClient);
  if (status.data === undefined) {
    // `errorUpdateCount` keeps the failure, and its button, on screen while it is read again.
    if (status.errorUpdateCount === 0) {
      return (
        <div className={BOX} data-slot="account-state">
          <p className="text-muted-foreground">{t('oauth.loading')}</p>
        </div>
      );
    }
    return (
      <div className={BOX} data-slot="account-state">
        <p role="alert" className="text-destructive">
          {t('oauth.loadFailed')}
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="self-start aria-disabled:opacity-50"
          aria-disabled={status.isFetching}
          aria-label={`${t('oauth.retry')}: ${name}`}
          onClick={() => {
            if (!status.isFetching) void status.refetch();
          }}
        >
          {t('oauth.retry')}
        </Button>
      </div>
    );
  }
  if (!status.data.oauth) return null;
  return (
    <div className={BOX} data-slot="account-state">
      <Account status={status.data} id={id} name={name} vendor={vendor} />
    </div>
  );
}

type Return = { ok: true } | { ok: false; code: string };

/**
 * The browser came back from a vendor: takes `oauth` and `code` out of the address (other
 * parameters stay) and says what happened. Anybody can write that address, so `oauth=ok` claims a
 * connection only when a status shows one made in the last ten minutes. The statuses are read only
 * with `statuses` (the feature `connectors.oauth`).
 */
export function useOAuthReturn({
  allowed,
  statuses,
  connections,
  listFailed,
  vendorOf,
}: {
  /** Whether the page lets the user in; the address is left alone otherwise. */
  allowed: boolean;
  statuses: boolean;
  connections: readonly { id: string; connector: string }[] | undefined;
  listFailed: boolean;
  vendorOf: (connector: string) => string;
}): ReactNode {
  const { t } = useTranslation('connectors');
  const [back, setBack] = useState<Return | null>(null);
  // What `oauth=ok` came to, decided once: a later read of the statuses does not change it.
  const [said, setSaid] = useState<{ connector: string | null } | null>(null);
  useEffect(() => {
    if (!allowed) return;
    const url = new URL(window.location.href);
    const oauth = url.searchParams.get('oauth');
    if (oauth === null) return;
    const code = url.searchParams.get('code') ?? '';
    url.searchParams.delete('oauth');
    url.searchParams.delete('code');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    if (oauth === 'ok') setBack({ ok: true });
    else if (oauth === 'failed') setBack({ ok: false, code });
  }, [allowed]);

  const asked = back?.ok === true && said === null && statuses;
  const read = useQueries(
    { queries: asked ? (connections ?? []).map((c) => statusQuery(c.id)) : [] },
    queryClient,
  );

  if (back === null) return null;
  if (!back.ok) {
    return (
      <Alert variant="destructive" data-slot="oauth-return">
        <AlertDescription>
          {RETURN_CODES.has(back.code)
            ? t(`oauth.failed.${back.code}`, { product: t('common:brand') })
            : t('errors.generic')}
        </AlertDescription>
      </Alert>
    );
  }
  if (said === null) {
    let connector: string | null = null;
    if (asked && !listFailed) {
      // Not said before the statuses are in: the sentence would change under the reader's eyes.
      if (connections === undefined || read.some((q) => q.isFetching)) return null;
      let newest = 0;
      read.forEach((q, i) => {
        // Only the flow a person comes back from; client credentials connect by themselves.
        const mine = q.data?.connected === true && q.data.flow === 'code';
        const at = mine ? Date.parse(q.data?.connectedAt ?? '') : Number.NaN;
        // Either way round: the clock of this device may be a little off.
        if (Math.abs(Date.now() - at) <= JUST_NOW_MS && at > newest) {
          newest = at;
          connector = connections[i]?.connector ?? null;
        }
      });
    }
    setSaid({ connector });
    return null;
  }
  return (
    <p role="status" className="text-sm" data-slot="oauth-return">
      {said.connector === null
        ? t('oauth.finished')
        : t('oauth.connectedTo', { vendor: vendorOf(said.connector) })}
    </p>
  );
}
