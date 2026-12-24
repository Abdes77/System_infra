// The Calendly section of Settings, Scheduling (TUI17S15b, QU17.24): connect through a connection
// that exists, see how it stands, disconnect. The key of Calendly is never asked for here. Nothing
// here reads or writes the hours being typed or their version: a change only replaces the
// `calendly` part of the settings (`onState`).
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@erp/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { api, errorCode, queryClient } from '../../../api';
import type { PageMe } from '../../../page-chunk';
import { calendlyConnections, calendlyRefusalKey, mayListConnections } from './calendly-model';
import { CONTROL, Section } from './fields';
import { refusalTextKey } from './model';

type CalendlyState = Awaited<ReturnType<typeof api.schedule.settings.get>>['calendly'];

/** The key of the Connections page too: one list in the app's cache. */
export const CONNECTIONS_KEY = ['connections'] as const;
export const connectionsQuery = () => ({
  queryKey: CONNECTIONS_KEY,
  queryFn: () => api.connections.list(),
});

const STATE_ID = 'scheduling-calendly-state';
const NOTICE_ID = 'scheduling-calendly-notice';

type Changed = { state: CalendlyState | null; failed: string | null };

/**
 * One connect or disconnect. A refusal that names no cause (also a lost answer, a 5xx or a busy
 * workspace) reads the state first: what was wanted and holds counts as done.
 */
async function change(run: () => Promise<CalendlyState>, wanted: boolean): Promise<Changed> {
  try {
    return { state: await run(), failed: null };
  } catch (error) {
    const key = calendlyRefusalKey(error);
    // Connected by somebody else: the state is read, so the section shows it.
    const read =
      key === null || errorCode(error) === 'CONFLICT'
        ? await api.schedule.settings.get().catch(() => null)
        : null;
    const state = read?.calendly ?? null;
    if (key !== null) return { state, failed: key };
    return { state, failed: state?.connected === wanted ? null : refusalTextKey(errorCode(error)) };
  }
}

export function Calendly({
  me,
  calendly,
  onState,
}: {
  me: PageMe;
  calendly: CalendlyState;
  onState(state: CalendlyState): void;
}) {
  const { t, i18n } = useTranslation('meetings');
  const listable = mayListConnections(me);
  const listing = useQuery(
    {
      ...connectionsQuery(),
      enabled: listable && !calendly.connected,
      refetchOnMount: false,
      retryOnMount: false,
    },
    queryClient,
  );
  const [chosen, setChosen] = useState('');
  const [failed, setFailed] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [focusId, setFocusId] = useState<{ id: string } | null>(null);
  /** Drops a second press at once, before the button is drawn as busy. */
  const running = useRef(false);

  useEffect(() => {
    if (focusId) document.getElementById(focusId.id)?.focus();
  }, [focusId]);

  const changing = useMutation(
    {
      mutationFn: ({ connectionId }: { connectionId: string | null }) =>
        connectionId === null
          ? change(() => api.schedule.calendly.disconnect(), false)
          : change(() => api.schedule.calendly.connect({ connectionId }), true),
      onSuccess: (result) => {
        if (result.state) onState(result.state);
        setFailed(result.failed);
        const gone = result.failed === 'settings.calendly.error.NOT_FOUND';
        if (gone && listable) void listing.refetch();
        setFocusId({ id: result.failed ? NOTICE_ID : STATE_ID });
      },
      onSettled: () => {
        running.current = false;
      },
    },
    queryClient,
  );
  const busy = changing.isPending;
  const run = (connectionId: string | null) => {
    if (running.current) return;
    running.current = true;
    setFailed(null);
    changing.mutate({ connectionId });
  };

  const { active, inactive } = calendlyConnections(listing.data?.items ?? []);
  const selected = active.find((c) => c.id === chosen)?.id ?? active[0]?.id;

  const checked = () => {
    if (!calendly.syncedAt) return t('settings.calendly.neverChecked');
    const at = new Date(calendly.syncedAt);
    return t('settings.calendly.lastCheck', {
      time: new Intl.DateTimeFormat(i18n.language, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(at),
    });
  };

  const toConnections = (label: string) => (
    <Link
      to="/settings/connections"
      className="inline-flex items-center font-medium underline underline-offset-4 max-md:min-h-11"
    >
      {label}
    </Link>
  );

  /** Not connected: what is missing, or the choice of a connection. */
  const connect = () => {
    if (!me.features.includes('connectors.core')) {
      return <p>{t('settings.calendly.connectorsOff')}</p>;
    }
    if (!listable) return <p>{t('settings.calendly.noRight')}</p>;
    if (!listing.data) {
      return listing.isError && !listing.isFetching ? (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-col items-start gap-2">
            <span>{t('loadFailed')}</span>
            <Button
              type="button"
              variant="outline"
              className="max-md:h-11"
              onClick={() => void listing.refetch()}
            >
              {t('tryAgain')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <p role="status" className="text-muted-foreground">
          {t('loading')}
        </p>
      );
    }
    if (selected === undefined) {
      return (
        <>
          <p>{t(inactive ? 'settings.calendly.inactive' : 'settings.calendly.none')}</p>
          {toConnections(t(inactive ? 'settings.calendly.open' : 'settings.calendly.add'))}
        </>
      );
    }
    return (
      <div className="flex w-full flex-col gap-2">
        <Label htmlFor="scheduling-calendly-connection">{t('settings.calendly.connection')}</Label>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={selected} onValueChange={setChosen} disabled={busy}>
            <SelectTrigger
              id="scheduling-calendly-connection"
              className="min-w-0 max-w-full max-md:w-full max-md:data-[size=default]:h-11 md:min-w-60"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {active.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {/* Not `disabled`, so the focus stays on it; `run` drops a second press. */}
          <Button
            type="button"
            className={`${CONTROL} aria-disabled:opacity-50 max-md:w-full`}
            aria-disabled={busy}
            aria-busy={busy}
            onClick={() => run(selected)}
          >
            {t('settings.calendly.connect')}
          </Button>
        </div>
      </div>
    );
  };

  return (
    <Section
      name="calendly"
      title={t('settings.calendly.title')}
      intro={t('settings.calendly.intro')}
    >
      <div className="flex flex-col items-start gap-2 text-sm">
        {failed ? (
          <Alert id={NOTICE_ID} tabIndex={-1} variant="destructive">
            <AlertDescription>{t(failed)}</AlertDescription>
          </Alert>
        ) : null}
        {/* Always drawn, so "Connected" is announced when it appears. */}
        <div id={STATE_ID} tabIndex={-1} role="status" className="empty:hidden">
          {calendly.connected ? (
            <Badge variant="secondary" className="px-2 py-0.5 text-xs font-semibold">
              {t('settings.calendly.connected')}
            </Badge>
          ) : null}
        </div>
        {calendly.connected ? (
          <>
            <p className="text-muted-foreground">{checked()}</p>
            {calendly.errorCode ? (
              <p className="text-[13px] text-destructive">{t('settings.calendly.lastError')}</p>
            ) : null}
            <Button
              type="button"
              variant="outline"
              className={`${CONTROL} aria-disabled:opacity-50`}
              aria-disabled={busy}
              aria-busy={busy}
              onClick={() => (busy ? undefined : setAsking(true))}
            >
              {t('settings.calendly.disconnect')}
            </Button>
          </>
        ) : (
          connect()
        )}
      </div>

      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent closeLabel={t('common:close')}>
          <DialogHeader>
            <DialogTitle>{t('settings.calendly.disconnectTitle')}</DialogTitle>
            <DialogDescription>{t('settings.calendly.disconnectText')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="max-md:h-11"
              onClick={() => setAsking(false)}
            >
              {t('settings.calendly.keep')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="max-md:h-11"
              onClick={() => {
                setAsking(false);
                run(null);
              }}
            >
              {t('settings.calendly.disconnect')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Section>
  );
}
