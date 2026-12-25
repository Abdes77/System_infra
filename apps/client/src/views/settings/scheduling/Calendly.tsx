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
import { useIsMutating, useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { api, errorCode, queryClient } from '../../../api';
import { type OwnWork, ownWork } from '../../../own-api';
import type { PageMe } from '../../../page-chunk';
import {
  calendlyConnections,
  calendlyRefusalKey,
  keyAfterRead,
  mayListConnections,
  type Wanted,
} from './calendly-model';
import { CONTROL, Section } from './fields';

type CalendlyState = Awaited<ReturnType<typeof api.schedule.settings.get>>['calendly'];

/** The key of the Connections page too: one list in the app's cache. */
export const CONNECTIONS_KEY = ['connections'] as const;
export const connectionsQuery = () => ({
  queryKey: CONNECTIONS_KEY,
  queryFn: () => api.connections.list(),
});

const ROOT_ID = 'scheduling-calendly';
const STATE_ID = 'scheduling-calendly-state';
const NOTICE_ID = 'scheduling-calendly-notice';
const DISCONNECT_ID = 'scheduling-calendly-disconnect';

/** One change at a time, also over leaving the page and coming back while it is out. */
const CHANGE = { mutationKey: ['schedule', 'calendly', 'change'] } as const;

type Changed = { state: CalendlyState | null; failed: string | null };

/**
 * One connect or disconnect. A refusal that does not say how it stands (no answer, a 5xx, a busy
 * workspace, connected already) reads the state first: what was wanted and holds counts as done.
 * Given up once the member who began it is not the one signed in (`ownWork`).
 */
async function change({ api, cache }: OwnWork, wanted: Wanted): Promise<Changed> {
  try {
    const state =
      wanted === null
        ? await api.schedule.calendly.disconnect()
        : await api.schedule.calendly.connect({ connectionId: wanted });
    return { state, failed: null };
  } catch (error) {
    const failed = calendlyRefusalKey(error, wanted);
    if (failed === null) {
      const state = await api.schedule.settings.get().then(
        (read) => read.calendly,
        () => null,
      );
      return { state, failed: keyAfterRead(error, wanted, state) };
    }
    if (wanted !== null && errorCode(error) === 'NOT_FOUND') {
      const list = await api.connections.list().catch(() => null);
      if (list) cache.setQueryData(CONNECTIONS_KEY, list);
      // The connection is still there: it is the feature that was switched off meanwhile.
      if (list?.items.some((c) => c.id === wanted)) {
        return { state: null, failed: 'settings.calendly.error.feature_off' };
      }
    }
    return { state: null, failed };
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
  const [work] = useState(ownWork);
  const [chosen, setChosen] = useState('');
  /**
   * How the last change ended (`failed` is a catalog key), and the state it left. It is not shown
   * once the state is another one: a later read, or somebody else's change.
   */
  const [ended, setEnded] = useState<{ failed: string | null; connected: boolean } | null>(null);
  const [asking, setAsking] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);

  const changing = useMutation(
    {
      ...CHANGE,
      // Offline it is tried at once and says so; held back it would be sent after leaving.
      networkMode: 'always',
      mutationFn: (wanted: Wanted) => change(work, wanted),
      onSuccess: ({ state, failed }) => {
        if (state) onState(state);
        setEnded({ failed, connected: (state ?? calendly).connected });
        setFocusId(failed ? NOTICE_ID : STATE_ID);
      },
    },
    queryClient,
  );
  const busy = useIsMutating(CHANGE, queryClient) > 0;
  const run = (wanted: Wanted) => {
    // Asked of the client, so a second press is dropped before the button is drawn as busy.
    if (queryClient.isMutating(CHANGE) > 0) return;
    setEnded(null);
    changing.mutate(wanted);
  };
  const last = ended?.connected === calendly.connected ? ended : null;

  // After every drawing until the state the change left is drawn, and its target with it.
  useEffect(() => {
    const target = focusId && (last || !ended) ? document.getElementById(focusId) : null;
    if (!target) return;
    setFocusId(null);
    // The call is slow: a member who went on typing the hours meanwhile keeps the keyboard there.
    const at = document.activeElement;
    if (at && at !== document.body && !document.getElementById(ROOT_ID)?.contains(at)) return;
    target.focus();
  });

  const { active, inactive } = calendlyConnections(listing.data?.items ?? []);
  const selected = active.find((c) => c.id === chosen)?.id ?? active[0]?.id;

  /** The last check that found it working (`syncedAt`), so not the one that failed since. */
  const checked = () => {
    if (!calendly.syncedAt) {
      return calendly.errorCode ? null : t('settings.calendly.neverChecked');
    }
    const time = new Intl.DateTimeFormat(i18n.language, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(calendly.syncedAt));
    return t(calendly.errorCode ? 'settings.calendly.lastGood' : 'settings.calendly.lastCheck', {
      time,
    });
  };
  const checkedText = calendly.connected ? checked() : null;

  const toConnections = (label: string) => (
    <Link
      to={'/settings/connections' as string}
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
              onClick={() => void listing.refetch().then(() => setFocusId(ROOT_ID))}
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
                <SelectItem key={c.id} value={c.id} className="max-md:min-h-11">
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
      <div id={ROOT_ID} tabIndex={-1} className="flex flex-col items-start gap-2 text-sm">
        {last?.failed ? (
          <Alert id={NOTICE_ID} tabIndex={-1} variant="destructive">
            <AlertDescription>{t(last.failed)}</AlertDescription>
          </Alert>
        ) : null}
        {/* Always there, also for a screen reader (`hidden` would take it away), so what appears
            in it is announced. */}
        <div id={STATE_ID} tabIndex={-1} role="status" className="empty:sr-only">
          {calendly.connected ? (
            <Badge variant="secondary" className="px-2 py-0.5 text-xs font-semibold">
              {t('settings.calendly.connected')}
            </Badge>
          ) : last && !last.failed ? (
            t('settings.calendly.disconnected')
          ) : null}
        </div>
        {calendly.connected ? (
          <>
            {checkedText ? <p className="text-muted-foreground">{checkedText}</p> : null}
            {calendly.errorCode ? (
              <p className="text-[13px] text-destructive">{t('settings.calendly.lastError')}</p>
            ) : null}
            <Button
              id={DISCONNECT_ID}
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
        <DialogContent
          closeLabel={t('common:close')}
          onCloseAutoFocus={(e) => {
            // A dialog without a trigger of its own would leave the keyboard nowhere.
            e.preventDefault();
            (document.getElementById(DISCONNECT_ID) ?? document.getElementById(STATE_ID))?.focus();
          }}
        >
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
