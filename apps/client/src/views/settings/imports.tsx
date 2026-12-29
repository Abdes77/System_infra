// `/settings/imports` (autobuild/SPEC.md QU06.14, QU06.15): the imports that run on a schedule,
// what became of their last runs, why one stopped, and running, pausing, resuming, taking over and
// deleting them. Who may open it stands in `data-in-access.ts`; everyone else gets the not-found
// page. A change writes with its owner's rights: whoever resumes one becomes the owner.
import { TABLE_HEAD_CLASS } from '@erp/blocks';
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
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { type QueryClient, useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import {
  api,
  configQuery,
  errorCode,
  limitsRefusalOf,
  limitsTextKey,
  meQuery,
  queryClient,
} from '../../api';
import type { PageMe } from '../../page-chunk';
import { loadFresh } from '../../page-data';
import { NotFound } from '../not-found';
import { importsPage, pageAllowed } from './data-in-access';
import {
  connectionsQuery,
  namesQuery,
  ownerIds,
  SCHEDULES_KEY,
  type Schedule,
  schedulesQuery,
} from './imports/queries';
import { reasonOf } from './imports/reasons';
import { ScheduleDrawer } from './imports/ScheduleDrawer';
import { type ScheduleAction, ScheduleRow } from './imports/ScheduleRow';
import { unseenOf } from './imports/unseen';
import { usePhone } from './parts/controls';
import { PageFrame, type PageState } from './parts/PageFrame';
import { conflictReason, issuesOf } from './parts/problem';
import { useReturnFocus } from './parts/return-focus';

const CONNECTORS = 'connectors.core';

/** The route's data loader: what the page shows, before it shows, for who may open it. */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (!pageAllowed(importsPage, me)) return;
  await Promise.all([
    loadFresh(SCHEDULES_KEY, () => client.prefetchQuery(schedulesQuery())),
    loadFresh(configQuery().queryKey, () => client.prefetchQuery(configQuery())),
    me.features.includes(CONNECTORS)
      ? loadFresh(connectionsQuery().queryKey, () => client.prefetchQuery(connectionsQuery()))
      : undefined,
  ]);
  const listed = client.getQueryData<{ items: Schedule[] }>(SCHEDULES_KEY);
  if (listed && listed.items.length > 0) {
    await client.prefetchQuery(namesQuery(ownerIds(listed.items)));
  }
}

/** The refusals that speak of the rights an import is judged with. */
const RIGHTS: ReadonlySet<string> = new Set([
  'unknown_type',
  'unknown_field',
  'field_readonly',
  'forbidden',
]);

/** The catalog key of a refused action, by its code; the server's words are never shown. */
export function refusalKey(error: unknown, action: ScheduleAction): string {
  const [issue] = issuesOf(error);
  if (issue) {
    if (issue.code === 'rate_limited' || issue.code === 'paused') return `errors.${issue.code}`;
    // Judged with the rights of whoever asks, not of the person the import ran for until now.
    if ((action === 'resume' || action === 'takeOver') && RIGHTS.has(issue.code)) {
      return `errors.yours.${issue.code}`;
    }
    return reasonOf(issue.code).text;
  }
  if (conflictReason(error) === 'version') return 'errors.version';
  if (conflictReason(error) === 'connection') return reasonOf('connection_changed').text;
  const code = errorCode(error);
  if (code === 'NOT_FOUND') return 'errors.notFound';
  if (code === 'FORBIDDEN') return 'errors.forbidden';
  if (code === 'TENANT_READ_ONLY') return 'billing:readOnly.refused';
  const limit = limitsRefusalOf(error);
  return limit && limit.code !== 'QUOTA_EXCEEDED' ? limitsTextKey(limit) : 'errors.general';
}

type Change = { action: ScheduleAction; schedule: Schedule };
type Asking = { action: 'remove' | 'takeOver'; id: string; name: string };
type Notice = { kind: 'done' | 'error'; text: string } | null;

function send({ action, schedule }: Change): Promise<unknown> {
  const { id, version } = schedule;
  switch (action) {
    case 'runNow':
      return api.importSchedules.runNow({ id });
    case 'pause':
      return api.importSchedules.pause({ id });
    case 'resume':
    case 'takeOver':
      return api.importSchedules.resume({ id, expectedVersion: version });
    case 'remove':
      return api.importSchedules.remove({ id });
  }
}

export function ImportsPage() {
  const { t } = useTranslation(['imports', 'datasources']);
  const me = useQuery(meQuery(), queryClient);
  const allowed = me.data !== undefined && pageAllowed(importsPage, me.data);
  const listing = useQuery(
    {
      ...schedulesQuery(),
      enabled: allowed,
      refetchOnMount: false,
      retryOnMount: false,
      // Read again when the tab is shown: an import may have run meanwhile. Nothing polls.
      refetchOnWindowFocus: 'always',
    },
    queryClient,
  );
  const config = useQuery({ ...configQuery(), enabled: allowed }, queryClient);
  const connections = useQuery(
    {
      ...connectionsQuery(),
      enabled: allowed && me.data?.features.includes(CONNECTORS) === true,
      refetchOnMount: false,
      retryOnMount: false,
    },
    queryClient,
  );
  const items = listing.data?.items;
  const owners = ownerIds(items ?? []);
  const names = useQuery(
    {
      ...namesQuery(owners),
      enabled: allowed && owners.length > 0,
      refetchOnMount: false,
      retryOnMount: false,
    },
    queryClient,
  );
  const phone = usePhone();
  const [opened, setOpened] = useState<string | null>(null);
  // Kept after closing, so the dialog keeps its words while it goes.
  const [asking, setAsking] = useState<Asking | null>(null);
  const [asked, setAsked] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  // Kept after closing, so the drawer keeps what it shows while it goes; `n` starts it anew.
  const [editing, setEditing] = useState<{ schedule: Schedule | null; n: number } | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const noticeBox = useRef<HTMLDivElement>(null);
  const returnFocus = useReturnFocus();
  /** The confirmed action took the dialog's opener away. */
  const done = useRef(false);

  useEffect(() => {
    // An open dialog keeps the focus; it hands it over when it closes.
    if (notice && !asked) noticeBox.current?.focus();
  }, [notice, asked]);

  const change = useMutation({
    mutationFn: send,
    onSuccess: async (_answer, { action, schedule }) => {
      await queryClient.invalidateQueries({ queryKey: SCHEDULES_KEY, exact: true });
      done.current = true;
      setAsked(false);
      setNotice({ kind: 'done', text: t(`done.${action}`, { name: schedule.name }) });
    },
    onError: async (error, { action }) => {
      // Said after the list is read again, so that what is said and what is shown agree.
      await queryClient.invalidateQueries({ queryKey: SCHEDULES_KEY, exact: true });
      const said = t(refusalKey(error, action));
      if (action === 'remove' || action === 'takeOver') setRefused(said);
      else setNotice({ kind: 'error', text: said });
    },
  });

  if (!me.data) return null;
  if (!allowed) return <NotFound />;

  const edit = (schedule: Schedule | null) => {
    setNotice(null);
    setEditing((e) => ({ schedule, n: (e?.n ?? 0) + 1 }));
    setEditorOpen(true);
  };
  const addButton = (
    <Button type="button" onClick={() => edit(null)}>
      {t('editor.add')}
    </Button>
  );

  const resolved = config.data?.config;
  const state: PageState =
    items && resolved
      ? items.length === 0
        ? { kind: 'empty', text: t('empty'), action: addButton }
        : { kind: 'ready' }
      : (listing.isError && !items) || (config.isError && !resolved)
        ? {
            kind: 'error',
            text: t('loadFailed'),
            onRetry: () => {
              void listing.refetch();
              void config.refetch();
            },
          }
        : { kind: 'loading' };

  const act = (action: ScheduleAction, schedule: Schedule) => {
    if (change.isPending) return;
    setNotice(null);
    setRefused(null);
    if (action === 'remove' || action === 'takeOver') {
      done.current = false;
      setAsking({ action, id: schedule.id, name: schedule.name });
      setAsked(true);
    } else change.mutate({ action, schedule });
  };

  // The row as it is now: after a refusal the list was read again.
  const target = items?.find((s) => s.id === asking?.id);
  const blocked =
    asking?.action === 'takeOver' &&
    target !== undefined &&
    resolved !== undefined &&
    unseenOf(target, resolved).any;
  // Deleted by someone else while the dialog asks (the list is read again when the tab is shown).
  const gone = asked && items !== undefined && !target && refused === null && !change.isPending;

  const row = (s: Schedule, known: NonNullable<typeof resolved>) => (
    <ScheduleRow
      key={s.id}
      schedule={s}
      config={known}
      unseen={unseenOf(s, known)}
      from={connections.data?.items.find((c) => c.id === s.connectionId)?.name ?? t('aConnection')}
      ownerName={names.data?.[s.ownerUserId]}
      mine={s.ownerUserId === me.data.user.id}
      csv={me.data.features.includes('records.csv')}
      phone={phone}
      open={opened === s.id}
      busy={change.isPending}
      onToggle={() => setOpened((o) => (o === s.id ? null : s.id))}
      onAction={(action) => act(action, s)}
      onEdit={() => edit(s)}
    />
  );

  const columns = ['name', 'from', 'into', 'when', 'next', 'state', 'result'] as const;
  const reading = listing.isFetching;

  return (
    <div data-slot="imports-page">
      <PageFrame
        title={t('title')}
        help={t('help')}
        action={
          items ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                aria-disabled={reading || undefined}
                className="aria-disabled:opacity-50"
                onClick={() => {
                  if (!reading) void listing.refetch();
                }}
              >
                {t('refresh')}
              </Button>
              {resolved ? addButton : null}
            </div>
          ) : undefined
        }
        state={state}
      >
        {items && resolved ? (
          <div className="flex flex-col gap-3">
            {listing.isError ? (
              <Alert variant="destructive">
                <AlertDescription>{t('refreshFailed')}</AlertDescription>
              </Alert>
            ) : null}
            {phone ? (
              <ul className="flex flex-col gap-2.5">{items.map((s) => row(s, resolved))}</ul>
            ) : (
              <div className="overflow-hidden rounded-xl border bg-card text-card-foreground">
                <Table aria-label={t('title')}>
                  <TableHeader>
                    <TableRow>
                      {columns.map((c) => (
                        <TableHead key={c} className={TABLE_HEAD_CLASS}>
                          {t(`columns.${c}`)}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>{items.map((s) => row(s, resolved))}</TableBody>
                </Table>
              </div>
            )}
          </div>
        ) : null}
      </PageFrame>

      <div ref={noticeBox} tabIndex={-1} className="mt-4 max-w-[936px] outline-none wrap-anywhere">
        {notice?.kind === 'done' ? (
          <p role="status" className="text-sm">
            {notice.text}
          </p>
        ) : null}
        {notice?.kind === 'error' ? (
          <Alert variant="destructive">
            <AlertDescription>{notice.text}</AlertDescription>
          </Alert>
        ) : null}
      </div>

      {editing && resolved ? (
        <ScheduleDrawer
          key={editing.n}
          open={editorOpen}
          schedule={editing.schedule}
          config={resolved}
          me={me.data.user.id}
          connectors={me.data.features.includes(CONNECTORS)}
          onClose={() => setEditorOpen(false)}
          onSaved={(name, how) => {
            setEditorOpen(false);
            setNotice({ kind: 'done', text: t(`editor.saved.${how}`, { name }) });
          }}
        />
      ) : null}

      <Dialog
        open={asked}
        onOpenChange={(open) => {
          if (!open && !change.isPending) setAsked(false);
        }}
      >
        <DialogContent
          closeLabel={t('common:close')}
          className="bg-card"
          onOpenAutoFocus={returnFocus.onOpenAutoFocus}
          onCloseAutoFocus={(event) => {
            if (done.current) event.preventDefault();
            else returnFocus.onCloseAutoFocus(event);
            // Also when the opener went with its row, or with what may still be done.
            const at = document.activeElement;
            if (done.current || at === null || at === document.body) noticeBox.current?.focus();
          }}
        >
          <DialogHeader className="px-6 sm:ps-0">
            <DialogTitle className="leading-snug wrap-anywhere">
              {t(`ask.${asking?.action ?? 'remove'}.title`, { name: target?.name ?? asking?.name })}
            </DialogTitle>
            <DialogDescription>{t(`ask.${asking?.action ?? 'remove'}.text`)}</DialogDescription>
          </DialogHeader>
          {blocked ? <p className="text-sm">{t('noTakeOver')}</p> : null}
          {gone ? <p className="text-sm">{t('errors.notFound')}</p> : null}
          {refused !== null ? (
            <Alert variant="destructive">
              <AlertDescription>{refused}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              aria-disabled={change.isPending || undefined}
              className="aria-disabled:opacity-50"
              onClick={() => {
                if (!change.isPending) setAsked(false);
              }}
            >
              {t('common:cancel')}
            </Button>
            {target && !blocked ? (
              <Button
                type="button"
                variant={asking?.action === 'remove' ? 'destructive' : 'default'}
                aria-disabled={change.isPending || undefined}
                className="aria-disabled:opacity-50"
                onClick={() => {
                  if (change.isPending || !asking) return;
                  setRefused(null);
                  change.mutate({ action: asking.action, schedule: target });
                }}
              >
                {t(asking?.action === 'remove' ? 'delete' : 'takeOver')}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
