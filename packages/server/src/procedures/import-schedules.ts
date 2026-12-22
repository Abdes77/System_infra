// `importSchedules.preview` (docs/design/part-09.md 2.43, 4.6): the first rows of an import of an
// outside system's rows, as it would read them. The request path has checked the session, the
// feature `imports.scheduled`, the grant `config.edit.workflows` and the quota of calls. The
// definition is judged with the person's own rights before anything leaves (`definitionIssues`), and
// nothing is stored. No error names the connection, its host, the status or a cell. The call is made
// with no transaction open.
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
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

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
