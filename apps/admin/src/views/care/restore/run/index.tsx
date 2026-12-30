// The run that the address of the restore tab names (QU19.8): the reading, the calls and what they
// answer; `run-view.tsx` draws it. It is read again while the run is open. When restoring is switched
// off meanwhile, the last answer stays on screen and says so, and nothing is read or sent any more.
import type { RestoreRunDetail, TenantDetail } from '@erp/api-contract-admin';
import { type ConfigDoc, type ConfigLayer, effectiveConfig } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { api, errorCode, issuesOf, tenantQuery } from '../../../../api';
import { useStaffName } from '../../../../routes/alerts/queries';
import { conflictReason, PageState, useMay } from '../../../page-parts';
import { useSameStaff } from '../../../same-staff';
import { useKeepFocus } from '../../keep-focus';
import { browserZone } from '../moment';
import { refusedOf } from '../refusal';
import { accessToReview, asksDeleted, asksFiles, deletedOf, namesConfig } from '../report-read';
import { RestoreReport } from '../report-view';
import { isFeatureOff, newestRunKey, runHref } from '../switch';
import { pastRunsKey } from './past';
import { CANCELLABLE } from './phases';
import { RunView } from './run-view';
import type { StartInput, StartRefusal } from './start-view';
import type { T } from './why';

export { PastRuns } from './past';

/** How often an open run is read again. */
const AGAIN_MS = 3000;
/** In these states nothing moves without somebody. */
const STILL: ReadonlySet<string> = new Set(['done', 'failed', 'cancelled', 'needs_command']);
/** A run that is refused so is refused again: it is not asked for by a timer. */
const REFUSED: ReadonlySet<string> = new Set([
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION',
  'UNAUTHENTICATED',
]);
/** The states in which a real run has counted everything; a preview has when it is done. */
const COUNTED: ReadonlySet<string> = new Set([
  'staging',
  'swapping',
  'auth',
  'finishing',
  'needs_command',
  'done',
]);
/** The states of a real run in which its data is exchanged or was a moment ago. */
const EXCHANGING: ReadonlySet<string> = new Set(['swapping', 'auth', 'finishing']);

export interface RestoreRunProps {
  runId: string;
  tenant: TenantDetail;
  /** Whether restoring is allowed for the customer, as the tab last read it. */
  allowed: boolean;
  /** The run whose opening was asked for on this page: it takes the focus once. */
  wanted: RefObject<string | null>;
  onSaid: (said: string) => void;
  /** Opens the run that was just started. */
  onStarted: (runId: string) => void;
  /** Fills the form with a moment. */
  onUndo: (at: string) => void;
  onNavigate: (href: string) => void;
}

export function RestoreRun(props: RestoreRunProps) {
  const { runId, tenant, allowed, wanted, onSaid } = props;
  const tenantId = tenant.id;
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const mayRestore = useMay('tenants.restore');
  const [asking, setAsking] = useState<'cancel' | 'start' | null>(null);
  const [refused, setRefused] = useState<'exchanging' | 'tooLate' | null>(null);
  const [openRun, setOpenRun] = useState<string>();
  const key = ['restore', 'run', runId];
  /** The customer is read again: the tab then says that restoring is switched off. */
  const readCustomer = () =>
    client.invalidateQueries({ queryKey: ['tenants', 'overrides', tenantId] });
  const readRuns = () => {
    void client.invalidateQueries({ queryKey: newestRunKey(tenantId) });
    void client.invalidateQueries({ queryKey: pastRunsKey(tenantId) });
  };

  const sameStaff = useSameStaff(asking !== null);
  const cancel = useMutation({
    mutationFn: async () => {
      await sameStaff();
      return api.tenantRestore.cancel({ runId });
    },
    onSuccess: async ({ state }) => {
      // A read that is under way began before: its answer would be the older one.
      await client.cancelQueries({ queryKey: key });
      client.setQueryData<RestoreRunDetail>(key, (now) => (now ? { ...now, state } : now));
      setAsking(null);
      void client.invalidateQueries({ queryKey: key });
    },
    onError: async (error) => {
      if (isFeatureOff(error)) {
        setAsking(null);
        return void readCustomer();
      }
      // Also after an answer that was lost: the server may have cancelled the run.
      const { data: now, isError } = await query.refetch();
      if (issuesOf(error).some((issue) => issue.code === 'not_cancellable')) {
        const late = !isError && now && !now.dryRun && EXCHANGING.has(now.state);
        setRefused(late ? 'exchanging' : 'tooLate');
        setAsking(null);
      } else if (!isError && now && !CANCELLABLE.has(now.state)) {
        setAsking(null);
      }
    },
  });
  const cancelOff = isFeatureOff(cancel.error);

  const query = useQuery({
    queryKey: key,
    queryFn: () => api.tenantRestore.get({ runId }),
    enabled: allowed && !cancelOff,
    gcTime: 0,
    refetchInterval: ({ state }) =>
      REFUSED.has(errorCode(state.error) ?? '') || (state.data && STILL.has(state.data.state))
        ? false
        : AGAIN_MS,
  });
  const run = query.data;
  const off = !allowed || cancelOff || isFeatureOff(query.error);

  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const start = useMutation({
    mutationFn: async (input: StartInput) => {
      await sameStaff();
      return api.tenantRestore.start({ previewRunId: runId, ...input });
    },
    onSuccess: ({ runId: started }) => {
      readRuns();
      // Whoever went to another page or tab in the meantime stays there.
      if (!alive.current) return;
      onSaid(t('restoreRun.start.said', { name: tenant.name }));
      props.onStarted(started);
    },
    onError: async (error) => {
      if (isFeatureOff(error)) {
        setAsking(null);
        onSaid(t('restore.issue.feature_off'));
        return void readCustomer();
      }
      if (conflictReason(error) === 'run_open') {
        // The answer names no run: the newest one is the one that stands in the way.
        const page = await api.tenantRestore.list({ tenantId, limit: 1 }).catch(() => null);
        setOpenRun(page?.rows[0]?.id);
      }
      // The subdomain on the page may be an older one.
      if (issuesOf(error).some((issue) => issue.code === 'subdomain_mismatch')) {
        void client.invalidateQueries({ queryKey: tenantQuery(tenantId).queryKey });
      }
      // Also after an answer that was lost: the server may have begun the restore.
      if (errorCode(error) !== 'VALIDATION') readRuns();
    },
  });

  // The other lists of runs follow this one: the switch waits for the newest run to end.
  const state = run?.tenantId === tenantId ? run.state : undefined;
  const before = useRef(state);
  useEffect(() => {
    const was = before.current;
    before.current = state;
    if (state === undefined) return;
    if (was !== undefined && was !== state) {
      void client.invalidateQueries({ queryKey: pastRunsKey(tenantId) });
    }
    if (STILL.has(state)) void client.invalidateQueries({ queryKey: newestRunKey(tenantId) });
  }, [state, tenantId, client]);
  // Somebody switched restoring off since: the customer is read again, and the tab says so.
  const readOff = isFeatureOff(query.error);
  useEffect(() => {
    if (readOff) void client.invalidateQueries({ queryKey: ['tenants', 'overrides', tenantId] });
  }, [readOff, tenantId, client]);
  // A question that went away with it does not come back by itself when restoring is allowed again.
  useEffect(() => {
    if (off) setAsking(null);
  }, [off]);
  // From here on the tab knows; when restoring is allowed again, the run is read again.
  const forget = cancel.reset;
  useEffect(() => {
    if (!allowed) forget();
  }, [allowed, forget]);

  const section = useRef<HTMLElement>(null);
  const keepFocus = useKeepFocus();
  useEffect(() => {
    if (wanted.current !== runId) return;
    wanted.current = null;
    section.current?.focus();
  }, [wanted, runId]);

  const asker = useStaffName([run?.requestedBy ?? null]);
  const counted = run !== undefined && hasReport(run);
  const typeNames = useConfigNames(
    tenantId,
    run?.tenantId === tenantId && (counted || run.state === 'failed') && namesConfig(run.report),
  );
  // Switched off before the run was ever read: the tab says all there is to say.
  if (!allowed && run === undefined) return null;
  // Switched off since: the answer to that is a refusal, and the run that was read stays as it was.
  const shown = readOff && run !== undefined ? { ...query, isError: false } : query;
  const refusedRead = REFUSED.has(errorCode(query.error) ?? '');
  const readAgain =
    !allowed || !(cancelOff || refusedRead || run?.state === 'needs_command')
      ? null
      : () => {
          // Without the refusal of the cancel the run is read again by itself.
          if (cancelOff) cancel.reset();
          else void query.refetch();
        };

  return (
    <section
      ref={section}
      {...keepFocus}
      data-slot="restore-run"
      aria-label={t('restore.run.real')}
      tabIndex={-1}
      className="flex min-w-0 flex-col gap-3 outline-none"
    >
      <PageState
        query={shown}
        ownNotice
        loading={t('restore.run.loading')}
        failed={t('restore.run.failed')}
      >
        {(data) =>
          data.tenantId !== tenantId ? (
            <p role="alert" className="m-0 text-sm">
              {t('restore.run.otherCustomer')}
            </p>
          ) : (
            <RunView
              run={data}
              tenantName={tenant.name}
              zone={browserZone()}
              members={tenant.members}
              typeNames={typeNames}
              asker={asker(data.requestedBy)}
              mayRestore={mayRestore}
              readAt={new Date(query.dataUpdatedAt).toISOString()}
              stale={off || query.isError}
              off={off}
              onReadAgain={readAgain}
              cancel={{
                open: asking === 'cancel',
                busy: cancel.isPending,
                problem: problemOf(cancel.error),
                refused: refused === null ? '' : t(`restoreRun.cancel.${tooLate(data.state)}`),
                onOpen: () => {
                  cancel.reset();
                  setRefused(null);
                  setAsking('cancel');
                },
                onClose: () => setAsking(null),
                onConfirm: () => cancel.mutate(),
              }}
              start={{
                subdomain: tenant.subdomain,
                open: asking === 'start',
                busy: start.isPending,
                refusal: refusalOf(
                  start.error,
                  data.report,
                  openRun && runHref(tenantId, openRun),
                  t,
                ),
                onOpen: () => {
                  start.reset();
                  onSaid('');
                  setOpenRun(undefined);
                  setAsking('start');
                },
                onClose: () => setAsking(null),
                onEdit: () => {
                  if (start.isError) start.reset();
                },
                onConfirm: (input) => start.mutate(input),
                onNavigate: props.onNavigate,
              }}
              onUndo={mayRestore ? props.onUndo : null}
              report={
                hasReport(data) ? (
                  <RestoreReport run={data} members={tenant.members} typeNames={typeNames} />
                ) : null
              }
            />
          )
        }
      </PageState>
    </section>
  );

  /** The exchange that was under way ends while its sentence stands. */
  function tooLate(now: RestoreRunDetail['state']) {
    return refused === 'exchanging' && EXCHANGING.has(now) ? 'exchanging' : 'tooLate';
  }

  function problemOf(error: unknown): string | undefined {
    return error === null ? undefined : refusedOf('restoreRun', error, t).words;
  }
}

/** Whether everything was counted: a report before that is half of one. */
const hasReport = (run: RestoreRunDetail): boolean =>
  run.state === 'done' || (!run.dryRun && COUNTED.has(run.state));

/** A refused start: at its field when the question has it, else for the whole question. */
function refusalOf(
  error: unknown,
  report: unknown,
  openRunHref: string | undefined,
  t: T,
): StartRefusal {
  if (error === null || isFeatureOff(error)) return {};
  const { field, code, words } = refusedOf('restoreRun', error, t);
  const deleted = deletedOf(report);
  switch (field) {
    case null:
      return { form: words, runHref: code === 'run_open' ? openRunHref : undefined };
    case 'previewRunId':
    case 'at':
      return { preview: words };
    case 'confirmSubdomain':
      return { subdomain: words };
    case 'confirmAccessChanges':
      if (accessToReview(report).length > 0) return { access: words };
      break;
    case 'keepDeleted':
    case 'confirmDeleted':
      if (deleted !== null && (asksDeleted(deleted) || asksFiles(deleted))) {
        return { deleted: words };
      }
      break;
  }
  // Never "look at the field" where the page has none.
  return { form: t('restoreRun.issue.notShown', { code }) };
}

/** The names of the customer's record types, roles, pages and so on, for who may read them. */
function useConfigNames(tenantId: string, wanted: boolean): Record<string, string> {
  const { i18n } = useTranslation('admin');
  const mayConfig = useMay('config.edit');
  const config = useQuery({
    queryKey: ['restore', 'types', tenantId],
    queryFn: () => api.tenantConfig.draftGet({ tenantId }),
    enabled: mayConfig && wanted,
  });
  return namesOf(config.data, i18n.language);
}

/** The names of the objects of a draft over its layers; none when they cannot be read. */
function namesOf(answer: unknown, language: string): Record<string, string> {
  const found = answer as { draft?: { doc?: ConfigDoc }; layers?: ConfigLayer[] } | undefined;
  const names: Record<string, string> = {};
  if (!found?.draft?.doc || !found.layers) return names;
  try {
    for (const { id, body } of effectiveConfig({ layers: found.layers, doc: found.draft.doc })
      .objects) {
      const of = body as { pluralName?: unknown; name?: unknown; title?: unknown; label?: unknown };
      const name = [of.pluralName, of.name, of.title, of.label]
        .map((words) => text(words as Parameters<typeof text>[0], language))
        .find((words) => words !== '');
      if (name) names[id] = name;
    }
  } catch {
    // A configuration that cannot be read leaves the ids.
  }
  return names;
}
