// The data source kind `connector`: rows of an operation of one of the tenant's connections, which
// the body names by its key.
import type { JsonObject } from '@erp/config';
import { connectionPin, readConnectionByKey, usableConnection } from '../connectors/index.ts';
import type { DataSourceContext, DataSourceKind } from './kinds.ts';
import { connectorRows, ParamValueError, substituteParams } from './rows.ts';

const connectionOf = async (ctx: DataSourceContext) =>
  usableConnection(await readConnectionByKey(ctx.db, ctx.body.connectionKey), ctx.features);

export const connectorKind: DataSourceKind = {
  kind: 'connector',
  feature: 'datasources.core',

  async state(ctx) {
    const found = await connectionOf(ctx);
    if ('refusal' in found) return { error: found.refusal };
    return { state: `${found.connection.id}:${connectionPin(found.connection)}` };
  },

  async rows(ctx, maxRows) {
    let input: JsonObject;
    try {
      input = substituteParams(ctx.body.input, ctx.params);
    } catch (error) {
      if (error instanceof ParamValueError) return { error: 'invalid_param' };
      throw error;
    }
    const found = await connectionOf(ctx);
    if ('refusal' in found) return { error: found.refusal };
    const res = await connectorRows(ctx.db, ctx.actor, {
      connectionId: found.connection.id,
      operation: ctx.body.operation,
      input,
      rows: ctx.body.rows,
      columns: ctx.body.columns,
      maxRows,
      source: 'datasource',
      features: ctx.features,
    });
    if (res.ok) return { rows: res.rows, truncated: res.truncated };
    return { error: res.code, ...(res.status === undefined ? {} : { status: res.status }) };
  },
};
