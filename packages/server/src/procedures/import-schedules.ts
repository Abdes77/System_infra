// `importSchedules` (docs/design/part-09.md 2.43, 4.6): a tenant's scheduled imports of an outside
// system's rows. The request path has checked the session, the feature `imports.scheduled` and the
// grant `config.edit.workflows`. Who becomes the owner, what is judged and what a support session
// may not do is in `../import-schedules/store.ts`.
//
// `preview` gives the first rows of such an import, as it would read them; the request path has
// checked the quota of calls too. The definition is judged with the person's own rights before
// anything leaves (`definitionIssues`), and nothing is stored. No error names the connection, its
// host, the status or a cell. The call is made with no transaction open.
import { IMPORT_PREVIEW_ROWS } from '@erp/api-contract';
import { readConnection } from '../connectors/index.ts';
import { PREVIEW_HEADER, previewOptions } from '../context.ts';
import {
  type ConnectorRowsInput,
  type ConnectorRowsResult,
  callLeft,
  connectorRows,
} from '../datasources/index.ts';
import { definitionIssues, importTypeOf } from '../import-schedules/definition.ts';
import { importCells, importColumns } from '../import-schedules/map.ts';
import {
  createSchedule,
  ImportScheduleConflictError,
  listSchedules,
  pauseSchedule,
  removeSchedule,
  resumeSchedule,
  runScheduleNow,
  updateSchedule,
} from '../import-schedules/store.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';
import { mapped } from './records.ts';

registerShellEntries({
  key: 'imports',
  place: 'settings',
  labelKey: 'imports:menu',
  icon: 'download',
  opens: { route: '/settings/imports' },
  feature: 'imports.scheduled',
  right: 'config.edit.workflows',
  order: 92,
});

/**
 * Refuses a request that is a builder preview, `live` or not. Its policy is the person's published
 * one made read-only or cut to the roles it is drawn as (configuration.md §8.3), and a definition
 * is judged with the whole of the person's own rights.
 */
function refuseInPreview(t: TenantContext, errors: { FORBIDDEN: () => Error }): void {
  if (previewOptions(t.headers.get(PREVIEW_HEADER), t.features, t.grants) !== null) {
    throw errors.FORBIDDEN();
  }
}

type Raise = { FORBIDDEN: () => Error; CONFLICT: (o: { data: { reason: string } }) => Error };

/** Runs a change of a schedule, refused in a preview, and answers the store's refusals. */
async function changing<T>(
  context: Parameters<typeof tenantContext>[0],
  errors: Raise & Record<string, unknown>,
  run: (t: TenantContext) => Promise<T>,
): Promise<T> {
  const t = tenantContext(context);
  refuseInPreview(t, errors);
  try {
    return await mapped(errors, () => run(t));
  } catch (error) {
    if (!(error instanceof ImportScheduleConflictError)) throw error;
    throw errors.CONFLICT({ data: { reason: error.reason } });
  }
}

/** `connectorRows`, counted when the call left the platform. */
async function countedRows(t: TenantContext, c: ConnectorRowsInput): Promise<ConnectorRowsResult> {
  // An exception tells not whether the call was made: it counts.
  let left = true;
  try {
    const res = await connectorRows(t.db, t.actor, c);
    left = res.ok || callLeft(res.code);
    return res;
  } finally {
    if (left) t.usage?.add('datasource_calls');
  }
}

export const importSchedules = {
  list: impl.importSchedules.list.handler(async ({ context }) => ({
    items: await listSchedules(tenantContext(context).db),
  })),

  create: impl.importSchedules.create.handler(({ context, input, errors }) =>
    changing(context, errors, (t) => createSchedule(t, input)),
  ),

  update: impl.importSchedules.update.handler(({ context, input, errors }) =>
    changing(context, errors, (t) => updateSchedule(t, input)),
  ),

  pause: impl.importSchedules.pause.handler(({ context, input, errors }) =>
    changing(context, errors, (t) => pauseSchedule(t, input.id)),
  ),

  resume: impl.importSchedules.resume.handler(({ context, input, errors }) =>
    changing(context, errors, (t) => resumeSchedule(t, input)),
  ),

  remove: impl.importSchedules.remove.handler(({ context, input, errors }) =>
    changing(context, errors, async (t) => {
      await removeSchedule(t, input.id);
      return { ok: true as const };
    }),
  ),

  runNow: impl.importSchedules.runNow.handler(({ context, input, errors }) =>
    changing(context, errors, async (t) => {
      await runScheduleNow(t, input.id);
      return { ok: true as const };
    }),
  ),

  preview: impl.importSchedules.preview.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    refuseInPreview(t, errors);
    const refused = (issues: { path: string; code: string }[]) =>
      errors.VALIDATION({ data: { issues } });

    const connection = await readConnection(t.db, input.connectionId);
    const issues = definitionIssues(t, connection, input);
    const known = importTypeOf(t, input.typeId);
    if (issues.length > 0 || !known) throw refused(issues);

    const { columns, fields } = importColumns(known.type, input.mapping);
    const res = await countedRows(t, {
      connectionId: input.connectionId,
      operation: input.operation,
      input: input.input,
      rows: input.rows,
      columns,
      maxRows: IMPORT_PREVIEW_ROWS,
      source: 'import',
      features: t.features,
    });
    if (!res.ok) throw refused([{ path: 'rows', code: res.code }]);
    return {
      columns: input.mapping.map(({ fieldId, part }) => ({ fieldId, ...(part ? { part } : {}) })),
      rows: importCells(res.rows, fields),
      truncated: res.truncated,
    };
  }),
};
