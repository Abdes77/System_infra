// The restore tab of a customer (QU19.7, QU19.8): the queries, the changes and the address.
// `restore-view`, `off-view` and `report-view` draw what they are handed; the run of the address and
// the past runs are `run/`'s. While the customer's feature `tenant_restore` is off, nothing of
// `tenantRestore` is called; a run that was read before stays below as the last answer.
import type { TenantDetail } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import { useCallback, useRef, useState } from 'react';
import { api, errorCode } from '../../../api';
import { useStaffName } from '../../../routes/alerts/queries';
import { PageState, REFUSALS, useMay } from '../../page-parts';
import { useSameStaff } from '../../same-staff';
import { overridesQuery } from '../../tenants/overrides-query';
import { useKeepFocus } from '../keep-focus';
import { validateTenantSearch } from '../tenant-tabs';
import { browserZone } from './moment';
import { OffView } from './off-view';
import { refusedOf } from './refusal';
import { type PreviewRefusal, RestoreView } from './restore-view';
import { PastRuns, RestoreRun } from './run';
import { pastRunsKey } from './run/past';
import { newestRunKey, RestoreSwitch, runHref } from './switch';

const FEATURE = 'tenant_restore';
/** As many entries of the audit log as one reading gives. */
const LOG_READ = 50;

export default function RestoreTab({
  tenantId,
  tenant,
}: {
  tenantId: string;
  tenant: TenantDetail;
}) {
  // Another customer is another page: nothing typed or said is carried over.
  return <Restore key={tenantId} tenantId={tenantId} tenant={tenant} />;
}

function Restore({ tenantId, tenant }: { tenantId: string; tenant: TenantDetail }) {
  const { t } = useTranslation('admin');
  const router = useRouter();
  const mayAllow = useMay('plans.write');
  const [said, setSaid] = useState('');
  const overrides = useQuery({ ...overridesQuery(tenantId), refetchOnMount: 'always' });
  // An answer kept from another tab is not trusted: by it a customer who is switched off would be
  // asked for restores, or one who is allowed would get a row in the audit log.
  const fresh = {
    data: overrides.isFetchedAfterMount ? overrides.data : undefined,
    error: overrides.error,
    isError: overrides.isError,
    refetch: overrides.refetch,
  };
  // The router hands on what the route's `validateSearch` dropped, so it is dropped here once more.
  const { run } = validateTenantSearch(useSearch({ strict: false }));
  const onNavigate = (href: string) => router.history.push(href);
  const navigate = useNavigate();
  const [fill, setFill] = useState<{ at: string } | null>(null);
  const onFilled = useCallback(() => setFill(null), []);
  // The run that was opened on this page, by its id, until it has the focus.
  const wanted = useRef<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  // Switched off by somebody else, the tab loses its form and its list with what had the focus.
  const keepFocus = useKeepFocus();

  return (
    <div
      ref={box}
      {...keepFocus}
      data-care-page="care-page:restore"
      className="flex min-w-0 flex-col gap-4"
    >
      <p className="m-0 max-w-prose text-sm">{t('restore.intro')}</p>
      {/* The region stands before its text comes, so that the text is read out. */}
      <p role="status" aria-live="polite" data-slot="restore-said" className="m-0 text-sm">
        {said}
      </p>
      <PageState query={fresh} loading={t('restore.loading')} failed={t('restore.failed')}>
        {({ features }) => {
          const feature = features.find((f) => f.key === FEATURE);
          const enabled = feature?.enabled === true;
          return (
            <>
              {/* One place for the switch, on and off, so that its question stays. */}
              {mayAllow ? (
                <RestoreSwitch
                  tenantId={tenantId}
                  tenantName={tenant.name}
                  enabled={enabled}
                  inPlan={feature?.inPlan === true}
                  onSaid={setSaid}
                  onNavigate={onNavigate}
                />
              ) : (
                <p data-slot="switch-who" className="m-0 text-sm text-muted-foreground">
                  {t(enabled ? 'restore.switch.whoStops' : 'restore.switch.whoAllows')}
                </p>
              )}
              {enabled ? (
                <Allowed
                  tenantId={tenantId}
                  tenantName={tenant.name}
                  fill={fill}
                  onFilled={onFilled}
                  onSaid={setSaid}
                  onNavigate={onNavigate}
                />
              ) : (
                <SwitchedOff tenantId={tenantId} run={run} onNavigate={onNavigate} />
              )}
              {/* One place for the run, on and off, so that its last answer stays. */}
              {run === undefined ? null : (
                <RestoreRun
                  key={run}
                  runId={run}
                  tenant={tenant}
                  allowed={enabled}
                  wanted={wanted}
                  onSaid={setSaid}
                  onStarted={(runId) => {
                    wanted.current = runId;
                    void navigate({
                      to: '/tenants/$tenantId',
                      params: { tenantId },
                      search: { tab: 'restore', run: runId },
                      resetScroll: false,
                    });
                  }}
                  onUndo={(at) => {
                    setSaid(t('restoreRun.undo.filled'));
                    setFill({ at });
                  }}
                  onNavigate={onNavigate}
                />
              )}
              {enabled ? (
                <PastRuns
                  tenantId={tenantId}
                  opened={run}
                  onOpen={(runId, href) => {
                    if (runId !== run) {
                      wanted.current = runId;
                      return onNavigate(href);
                    }
                    box.current?.querySelector<HTMLElement>('[data-slot="restore-run"]')?.focus();
                  }}
                />
              ) : null}
            </>
          );
        }}
      </PageState>
    </div>
  );
}

function Allowed({
  tenantId,
  tenantName,
  fill,
  onFilled,
  onSaid,
  onNavigate,
}: {
  tenantId: string;
  tenantName: string;
  fill: { at: string } | null;
  onFilled: () => void;
  onSaid: (said: string) => void;
  onNavigate: (href: string) => void;
}) {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const navigate = useNavigate();
  const mayRestore = useMay('tenants.restore');
  const [openRun, setOpenRun] = useState<string>();

  // The form always stands there: it is somebody's from the first thing typed into it.
  const [begun, setBegun] = useState(false);
  const sameStaff = useSameStaff(begun);
  const preview = useMutation({
    mutationFn: async (input: { at: string; reason: string }) => {
      await sameStaff();
      return api.tenantRestore.preview({ tenantId, ...input });
    },
    onSuccess: ({ runId }) => {
      onSaid(t('restore.form.asked'));
      void client.invalidateQueries({ queryKey: newestRunKey(tenantId) });
      void client.invalidateQueries({ queryKey: pastRunsKey(tenantId) });
      void navigate({
        to: '/tenants/$tenantId',
        params: { tenantId },
        search: { tab: 'restore', run: runId },
        replace: true,
        resetScroll: false,
      });
    },
    onError: async (error) => {
      if (reasonOf(error) === 'feature_off') {
        // The tab turns to "switched off", and the sentence stays above it.
        onSaid(t('restore.issue.feature_off'));
        await client.invalidateQueries({ queryKey: ['tenants', 'overrides', tenantId] });
      } else if (reasonOf(error) === 'run_open') {
        // The answer names no run: the newest one is the one that stands in the way.
        const page = await api.tenantRestore.list({ tenantId, limit: 1 }).catch(() => null);
        setOpenRun(page?.rows[0]?.id);
      }
      // After an answer that was lost the server may have begun it: the lists below say so.
      if (!REFUSALS.has(errorCode(error) ?? '')) {
        void client.invalidateQueries({ queryKey: newestRunKey(tenantId) });
        void client.invalidateQueries({ queryKey: pastRunsKey(tenantId) });
      }
    },
  });

  return (
    <RestoreView
      tenantName={tenantName}
      zone={browserZone()}
      mayRestore={mayRestore}
      refusal={refusalOf(preview.error, openRun && runHref(tenantId, openRun), t)}
      onEdit={() => {
        setBegun(true);
        if (preview.isError) preview.reset();
      }}
      onPreview={(input) => {
        setOpenRun(undefined);
        onSaid('');
        return preview.mutateAsync(input).catch(() => {});
      }}
      fill={fill}
      onFilled={onFilled}
      onNavigate={onNavigate}
    />
  );
}

/** The reason of a `CONFLICT` or `FORBIDDEN` answer. */
function reasonOf(error: unknown): unknown {
  return (error as { data?: { reason?: unknown } } | null)?.data?.reason;
}

/** A refused preview: at its field when the form has it, else for the whole form. */
function refusalOf(
  error: unknown,
  openRunHref: string | undefined,
  t: ReturnType<typeof useTranslation<'admin'>>['t'],
): PreviewRefusal {
  if (error === null) return {};
  const { field, code, words } = refusedOf('restore', error, t);
  if (field === 'at' || field === 'reason') return { [field]: words };
  return { form: words, runHref: code === 'run_open' ? openRunHref : undefined };
}

function SwitchedOff({
  tenantId,
  run,
  onNavigate,
}: {
  tenantId: string;
  run: string | undefined;
  onNavigate: (href: string) => void;
}) {
  const mayRead = useMay('audit.read');
  // Read once per opening: each reading leaves its own row in that log.
  const log = useQuery({
    queryKey: ['restore', 'audit', tenantId],
    queryFn: () =>
      api.audit.list({
        tenantId,
        filter: { objectKind: 'tenant_restore_run' },
        limit: LOG_READ,
      }),
    enabled: mayRead,
    gcTime: 0,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnReconnect: false,
  });
  const staffName = useStaffName((log.data?.items ?? []).map((entry) => entry.actorStaffId));
  return (
    <OffView
      log={
        mayRead && errorCode(log.error) !== 'FORBIDDEN'
          ? { data: log.data, isError: log.isError, onRetry: () => void log.refetch() }
          : null
      }
      opened={run}
      staffName={staffName}
      auditHref={`/tenants/${tenantId}?tab=audit`}
      onNavigate={onNavigate}
    />
  );
}
