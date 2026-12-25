// The workspace of the tests of `dataSources.rows` (T09FS03): a CRM workspace of the file's own with
// the features on, data sources published in it, connections to the outside system of `support.ts`,
// and an app whose usage writes are kept here.
import type {
  ConfigObject,
  DataSourceBody,
  DraftOp,
  JsonObject,
  ResolvedDataSource,
} from '@erp/config';
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import type { UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache } from '@erp/permissions/server';
import type { AppDeps } from '../../src/app.ts';
import { createConnection } from '../../src/connectors/index.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';
import { HOST, tag } from './support.ts';

export const FEATURES_ON = {
  'datasources.core': true,
  'connectors.core': true,
  'connectors.http': true,
};
export const actor = { userId: null, staffId: null, requestId: 'data-sources-test' };

export const KEY = `planted_connection_${tag()}`;

/** A body on the connection `KEY`: `GET /items`, the list `items`, the column `number`. */
export const sourceBody = (over: Partial<DataSourceBody> = {}): DataSourceBody => ({
  name: { en: 'Orders' },
  kind: 'connector',
  connectionKey: KEY,
  operation: 'request',
  input: { method: 'GET', path: '/items' },
  params: [],
  rows: { format: 'json', pointer: '/items' },
  columns: [{ key: 'number', name: { en: 'Number' }, type: 'text', from: '/number' }],
  ...over,
});
export const sourceObject = (id: string, over: Partial<DataSourceBody> = {}): ConfigObject => ({
  id,
  kind: 'data_source',
  key: `x_source_${id.slice(-12)}`,
  rev: 1,
  body: sourceBody(over),
});
export const roleObject = (id: string, grants: Record<string, true> = {}): ConfigObject => ({
  id,
  kind: 'role',
  key: `x_role_${id.slice(-12)}`,
  rev: 1,
  body: { name: { en: 'Role' }, grants, rules: {} },
});

export interface RowsData {
  columns: unknown[];
  rows: unknown[][];
  truncated: boolean;
  fetchedAt: string;
  cached: boolean;
}
export interface RowsReply {
  status: number;
  data: RowsData;
  /** The body as sent and the headers, one per line. */
  text: string;
  headers: string;
}

export interface App {
  /** Every item the app's requests counted. */
  usage: UsageItem[];
  /** The sum of a metric over them. */
  counted(metric: string): number;
  rows(
    who: Member,
    dataSourceId: string,
    params?: unknown,
    headers?: Record<string, string>,
  ): Promise<RowsReply>;
  /** The data sources `config.resolved` gives. */
  given(who: Member, headers?: Record<string, string>): Promise<ResolvedDataSource[]>;
}

export interface SourceWorkspace {
  ws: Workspace;
  /** A new app; it reads the tenant's features, limits and stage as they are now. */
  app(deps?: AppDeps): App;
  /** An `http` connection with a bearer token, `KEY` unless told otherwise. */
  connect(over?: {
    id?: string;
    key?: string;
    host?: string;
    settings?: JsonObject;
    secrets?: Record<string, string>;
  }): Promise<string>;
  /** Puts operations into the draft, opening one if there is none. */
  draft(ops: DraftOp[]): Promise<void>;
  /** Puts operations into the draft and publishes it. */
  publish(ops: DraftOp[]): Promise<void>;
}

export async function sourceWorkspace(
  objects: ConfigObject[],
  features: Record<string, boolean> = FEATURES_ON,
): Promise<SourceWorkspace> {
  const ws = await crmWorkspace('standard', objects);
  await overrideFeatures(ws.tenantId, features);
  const draft = async (ops: DraftOp[]) => {
    const before = await getDraft(ws.db);
    return applyDraftOps(ws.db, actor, { expectedRev: before?.rev ?? 0, ops });
  };
  return {
    ws,
    app(deps = {}) {
      const usage: UsageItem[] = [];
      // The roles are read on every request; the tenant's state once per app.
      const app = testApp({
        roles: createRoleCache({ ttlMs: 0 }),
        now: () => 0,
        usage: async (batch) => {
          usage.push(...batch);
        },
        ...deps,
      });
      return {
        usage,
        counted: (metric) =>
          usage.filter((i) => i.metric === metric).reduce((sum, i) => sum + i.value, 0),
        async rows(who, dataSourceId, params, headers = {}) {
          const res = await app.fetch(
            new Request(`https://${ws.host}/api/rpc/dataSources/rows`, {
              method: 'POST',
              headers: {
                origin: `https://${ws.host}`,
                cookie: who.session.cookie,
                'content-type': 'application/json',
                ...headers,
              },
              body: JSON.stringify({
                json: { dataSourceId, ...(params === undefined ? {} : { params }) },
              }),
            }),
          );
          const text = await res.text();
          return {
            status: res.status,
            data: (JSON.parse(text) as { json: RowsData }).json,
            text,
            headers: [...res.headers].map(([n, v]) => `${n}: ${v}`).join('\n'),
          };
        },
        async given(who, headers = {}) {
          const res = await app.fetch(
            new Request(`https://${ws.host}/api/rpc/config/resolved`, {
              method: 'POST',
              headers: {
                origin: `https://${ws.host}`,
                cookie: who.session.cookie,
                'content-type': 'application/json',
                ...headers,
              },
              body: '{}',
            }),
          );
          if (res.status !== 200) throw new Error(`config.resolved: ${res.status}`);
          const answer = (await res.json()) as {
            json: { config: { dataSources?: ResolvedDataSource[] } };
          };
          return answer.json.config.dataSources ?? [];
        },
      };
    },
    async connect(over = {}) {
      const id = over.id ?? newId();
      await createConnection(
        ws.db,
        actor,
        {
          id,
          key: over.key ?? KEY,
          name: 'Outside',
          connector: 'http',
          settings: over.settings ?? {
            baseUrl: `https://${over.host ?? HOST}/v1`,
            auth: 'bearer',
          },
          secrets: over.secrets ?? { token: `tok-planted-${tag()}` },
        },
        { features: ['connectors.http'] },
      );
      return id;
    },
    async draft(ops) {
      await draft(ops);
    },
    async publish(ops) {
      const view = await draft(ops);
      await publish(ws.db, actor, { baseVersion: view.baseVersion, expectedRev: view.rev });
    },
  };
}

/** The issues of a `VALIDATION` answer. */
export const issuesOf = (reply: RowsReply): unknown =>
  (reply.data as unknown as { code?: string; data?: { issues?: unknown } }).data?.issues;

/** One statement on the workspace's own rows, as the owner of the tables. */
export async function onRows(
  tenantId: string,
  sql: string,
  params: unknown[] = [],
): Promise<Record<string, unknown>[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(sql, [tenantId, ...params]);
    await c.query('commit');
    return rows;
  });
}
