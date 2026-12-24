// The run that the address of the restore tab names: its state and, once the server has counted,
// its report. It reads again while the run is open. TUI19S09 owns this folder from here on: the
// phases, start, cancel and the past runs are its work.
import type { RestoreRunDetail } from '@erp/api-contract-admin';
import { type ConfigDoc, type ConfigLayer, effectiveConfig } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { useEffect } from 'react';
import { api, errorCode, tenantQuery } from '../../../../api';
import { PageState, useMay } from '../../../page-parts';
import { bothZones, browserZone } from '../moment';
import { RestoreReport } from '../report-view';
import { isFeatureOff, newestRunKey } from '../switch';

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

export function RestoreRun({ runId }: { runId: string }) {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['restore', 'run', runId],
    queryFn: () => api.tenantRestore.get({ runId }),
    gcTime: 0,
    refetchInterval: ({ state }) =>
      REFUSED.has(errorCode(state.error) ?? '') || (state.data && STILL.has(state.data.state))
        ? false
        : AGAIN_MS,
  });
  const run = query.data;
  const ended = run && STILL.has(run.state) ? run.tenantId : null;
  // The switch waits for the newest run to end: it is read again when this one has.
  useEffect(() => {
    if (ended !== null) void client.invalidateQueries({ queryKey: newestRunKey(ended) });
  }, [ended, client]);
  // Somebody switched restoring off since: the customer is read again, and the tab says so.
  const { tenantId } = useParams({ strict: false });
  const off = isFeatureOff(query.error);
  useEffect(() => {
    if (off) void client.invalidateQueries({ queryKey: ['tenants', 'overrides', tenantId] });
  }, [off, tenantId, client]);

  return (
    <section data-slot="restore-run" className="flex min-w-0 flex-col gap-3">
      <PageState query={query} loading={t('restore.run.loading')} failed={t('restore.run.failed')}>
        {(data) => <Run run={data} />}
      </PageState>
      {/* A later read that fails leaves the last answer drawn, which is said. */}
      {query.data !== undefined && query.isError ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('restore.run.old')}
        </p>
      ) : null}
    </section>
  );
}

function Run({ run }: { run: RestoreRunDetail }) {
  const { t } = useTranslation('admin');
  const { tenantId } = useParams({ strict: false });
  if (run.tenantId !== tenantId) {
    return (
      <p role="alert" className="m-0 text-sm">
        {t('restore.run.otherCustomer')}
      </p>
    );
  }
  const zone = browserZone();
  const moment = bothZones(run.at, zone);
  const counted = run.state === 'done' || (!run.dryRun && COUNTED.has(run.state));
  return (
    <>
      <h2 className="m-0 text-base font-bold">
        {t(run.dryRun ? 'restore.run.preview' : 'restore.run.real')}
      </h2>
      <p className="m-0 text-sm">
        {t('restore.run.moment', { local: moment.local, zone, utc: moment.utc })}
      </p>
      <p className="m-0 text-sm wrap-anywhere">{t('restore.run.reason', { reason: run.reason })}</p>
      <p role="status" data-slot="run-state" className="m-0 text-sm font-semibold">
        {t(`restore.run.state.${run.state}`)}
      </p>
      {run.errorCode === null ? null : (
        <p className="m-0 text-sm text-destructive">
          {t('restore.run.code', { code: run.errorCode })}
        </p>
      )}
      {run.dryRun && run.state === 'done' ? (
        <p className="m-0 text-sm">{t('restore.run.nothingChanged')}</p>
      ) : null}
      {counted ? <Report run={run} /> : null}
    </>
  );
}

/** The report with the names of the customer's members and, for who may, of its record types. */
function Report({ run }: { run: RestoreRunDetail }) {
  const { i18n } = useTranslation('admin');
  const mayConfig = useMay('config.edit');
  const tenant = useQuery(tenantQuery(run.tenantId));
  const records = (run.report as { records?: object } | null)?.records;
  const config = useQuery({
    queryKey: ['restore', 'types', run.tenantId],
    queryFn: () => api.tenantConfig.draftGet({ tenantId: run.tenantId }),
    enabled: mayConfig && records !== undefined && Object.keys(records).length > 0,
  });
  return (
    <RestoreReport
      run={run}
      members={tenant.data?.members ?? []}
      typeNames={typeNamesOf(config.data, i18n.language)}
    />
  );
}

/** The names of the record types of a draft over its layers; none when they cannot be read. */
function typeNamesOf(answer: unknown, language: string): Record<string, string> {
  const found = answer as { draft?: { doc?: ConfigDoc }; layers?: ConfigLayer[] } | undefined;
  const names: Record<string, string> = {};
  if (!found?.draft?.doc || !found.layers) return names;
  try {
    for (const object of effectiveConfig({ layers: found.layers, doc: found.draft.doc }).objects) {
      if (object.kind !== 'record_type') continue;
      const name = text(object.body.pluralName, language) || text(object.body.name, language);
      if (name !== '') names[object.id] = name;
    }
  } catch {
    // A configuration that cannot be read leaves the ids.
  }
  return names;
}
