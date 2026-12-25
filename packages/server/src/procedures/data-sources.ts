// `dataSources.rows` (docs/design/part-09.md 2.40, 2.41, 4.6): rows of an outside system for a
// member who is given the data source. The request path has checked the session, the feature
// `datasources.core` and the quota of calls. Here, on every call and before anything is answered
// from memory: whether the member is given the data source and which body counts (`sourceOf`), the
// params, and that the tenant's connection is there, on and unchanged (`kind.state`). Every refusal
// that has to do with who may see it is the same `NOT_FOUND`; no error names the connection, its
// host, the operation or a value. The call is made with no transaction open.
import {
  DATA_SOURCE_CACHE_DEFAULT,
  type DataSourceBody,
  type DataSourceParam,
  dataSourceKept,
  type EffectiveConfig,
  effectiveConfig,
  previewsDraftSources,
  type ResolvedConfig,
} from '@erp/config';
import { loadAccess, loadConfigInput } from '@erp/config/server';
import { getUserRoleIds } from '@erp/permissions/server';
import { canonicalJson } from '@erp/workflow';
import { PREVIEW_HEADER, previewOptions } from '../context.ts';
import {
  callLeft,
  DATA_SOURCE_ROWS_MAX,
  type DataSourceContext,
  type DataSourceKind,
  dataSourceKind,
  isCalendarDay,
  type LoadedRows,
  type ParamValues,
  sourceRows,
} from '../datasources/index.ts';
import { assertTenantWritable } from '../hosting/writable.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { publishedConfig } from '../workflows/principal.ts';
import { impl } from './base.ts';

interface Source {
  body: DataSourceBody;
  /** The configuration version the body is of; null in a preview, whose rows are never kept. */
  version: number | null;
}

const gives = (config: ResolvedConfig, id: string): boolean =>
  config.dataSources?.some((s) => s.id === id) === true;

/** The live data source `id`, when a holder of `roleIds` is given it. */
function bodyFor(
  effective: EffectiveConfig,
  id: string,
  roleIds: readonly string[],
  features: readonly string[],
): DataSourceBody | null {
  const found = effective.objects.find((o) => o.kind === 'data_source' && o.id === id);
  if (found?.kind !== 'data_source') return null;
  return dataSourceKept(found.body, roleIds, features) ? found.body : null;
}

/**
 * The data source `id` as this request may read it, or null. The resolved configuration must give
 * it: in a preview that is the published one judged with the member's published roles (and those
 * the preview is drawn as), or the draft's for a holder of `config.edit.workflows` and
 * `config.publish` (`previewsDraftSources`, configuration.md §8.3). It is never the only judge: the
 * body the rows are asked with, the draft's or the published one, is judged again here with the
 * roles the member holds in the published version. So a draft, or a role of a draft, gives nobody
 * rows they do not have, and `heldRoleIds` of a preview, which are of its draft, are never used.
 */
async function sourceOf(t: TenantContext, id: string): Promise<Source | null> {
  if (!gives(t.config, id)) return null;
  const tenantId = t.tenant.id;
  const preview = previewOptions(t.headers.get(PREVIEW_HEADER), t.features, t.grants);
  let own = t.config;
  if (preview) {
    // The roles are read now, as the published store of `workflows.ts` reads them.
    const roles = { get: getUserRoleIds, clear: () => {} };
    const access = { tenantId, user: { id: t.user.id }, features: t.features, roles };
    own = (await loadAccess(access)).config;
    if (previewsDraftSources(own.grants)) {
      const draft = effectiveConfig(await loadConfigInput(tenantId, { preview }));
      const body = bodyFor(draft, id, own.heldRoleIds, t.features);
      return body && { body, version: null };
    }
  }
  const published = await publishedConfig(tenantId);
  if (!published) return null;
  // The rule `resolveConfig` gives data sources by, asked of the live body (a publish may have
  // come since the configuration of this request was read).
  const body = bodyFor(published.effective, id, own.heldRoleIds, t.features);
  return body && { body, version: preview ? null : published.version };
}

function fits(type: DataSourceParam['type'], value: string | number | boolean): boolean {
  if (type === 'number') return Number.isFinite(value);
  if (type === 'boolean') return typeof value === 'boolean';
  return typeof value === 'string' && (type === 'text' || isCalendarDay(value));
}

/** Every param of the data source with its value, an absent one as null; or what is wrong. */
function paramsOf(
  body: DataSourceBody,
  given: ParamValues,
): { params: ParamValues } | { issues: { path: string; code: string }[] } {
  const issues = Object.keys(given)
    .filter((name) => !body.params.some((p) => p.name === name))
    .map((name) => ({ path: `params.${name}`, code: 'invalid_param' }));
  const params: Record<string, string | number | boolean | null> = {};
  for (const { name, type, required } of body.params) {
    const value = Object.hasOwn(given, name) ? (given[name] ?? null) : null;
    if (value === null) {
      if (required) issues.push({ path: `params.${name}`, code: 'param_missing' });
    } else if (!fits(type, value)) issues.push({ path: `params.${name}`, code: 'invalid_param' });
    params[name] = value;
  }
  return issues.length > 0 ? { issues } : { params };
}

/**
 * Asks the kind for the rows and counts the call when it left the platform. The tenant's record of the
 * call is written after it, so a tenant whose database takes no write now (a move, `TENANT_MOVING`) is
 * refused first: no call is made and none counted.
 */
async function load(
  t: TenantContext,
  kind: DataSourceKind,
  ctx: DataSourceContext,
): Promise<LoadedRows> {
  await assertTenantWritable(t.db, t.actor);
  // An exception tells not whether the call was made: it counts.
  let left = true;
  try {
    const res = await kind.rows(ctx, DATA_SOURCE_ROWS_MAX);
    left = !('error' in res) || callLeft(res.error);
    return res;
  } finally {
    if (left) t.usage?.add('datasource_calls');
  }
}

export const dataSources = {
  rows: impl.dataSources.rows.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    const source = await sourceOf(t, input.dataSourceId);
    if (source === null) throw errors.NOT_FOUND();
    const { body, version } = source;
    const judged = paramsOf(body, input.params);
    if ('issues' in judged) throw errors.VALIDATION({ data: { issues: judged.issues } });
    const { params } = judged;

    const kind = dataSourceKind(body.kind);
    if (kind === undefined || !t.features.includes(kind.feature)) throw errors.NOT_FOUND();
    /** A connector that is switched off is not there; the rest is told by its code alone. */
    const refused = (code: string) =>
      code === 'connector_off'
        ? errors.NOT_FOUND()
        : errors.VALIDATION({ data: { issues: [{ path: 'dataSource', code }] } });
    const ctx = { db: t.db, actor: t.actor, features: t.features, body, params };
    const now = await kind.state(ctx);
    if ('error' in now) throw refused(now.error);

    const seconds = body.cacheSeconds ?? DATA_SOURCE_CACHE_DEFAULT;
    // No roles in the key: the rows are those of the tenant's connection, whoever asks, and that
    // this member may see them was judged above.
    const key =
      version === null || seconds === 0
        ? null
        : canonicalJson([t.tenant.id, input.dataSourceId, version, now.state, params]);
    const res = await sourceRows().read(key, seconds, () => load(t, kind, ctx));
    if ('error' in res) throw refused(res.error);
    return {
      columns: body.columns.map(({ key, name, type }) => ({ key, name, type })),
      // A column of a data source has no type whose cell is a list (`RowsColumn` `raw` has).
      rows: res.rows as (string | number | boolean | null)[][],
      truncated: res.truncated,
      fetchedAt: res.fetchedAt,
      cached: res.cached,
    };
  }),
};
