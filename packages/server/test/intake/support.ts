// What the tests of the intake (track TIMPS1, docs/design/part-40-core.md) share: a workspace with
// the module, calls on it, and its rows as the database holds them. The shared test plan never
// holds `intake.core`, so a workspace of these tests gets the feature here.
import {
  AUDIT_LOG_SOURCE,
  commitChange,
  getTenantDb,
  type JsonObject,
  OUTBOX_SOURCE,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature } from '@erp/db/testing';
import { type ColumnProfile, detectColumns, type SourceTable } from '@erp/intake';
import { zipped } from '../../../intake-files/test/make/archive.ts';
import { parts, rows as rowsOf, texts } from '../../../intake-files/test/make/workbook.ts';
import type { MockStep } from '../../src/adapters/model.ts';
import type { MapAnswer } from '../../src/intake/ai-map-answer.ts';
import {
  type CollectAnswer,
  type Collector,
  type CollectSlice,
  commitInSlice,
} from '../../src/intake/collect.ts';
import { beginObject, endObject, type StagePage, stagePage } from '../../src/intake/stage.ts';
import type { NewRun, RunState } from '../../src/intake/store.ts';
import { change, runChanged, saveProgress, startIntakeRun } from '../../src/intake/store.ts';
import type { TestSession } from '../../src/testing.ts';
import { testApp } from '../../src/testing.ts';
import { sha256Hex } from '../files/support.ts';
import { callAs } from '../isolation/api.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { asMigrator } from '../settings-module/fixtures.ts';

const app = testApp();

/** A workspace on the CRM template with the module and `more` features; nobody has a project. */
export async function intakeWorkspace(more: readonly string[] = []): Promise<Workspace> {
  const ws = await crmWorkspace();
  for (const feature of ['intake.core', ...more]) await grantTenantFeature(ws.tenantId, feature);
  return ws;
}

export interface Reply {
  status: number;
  // biome-ignore lint/suspicious/noExplicitAny: a test asserts what it reads of an answer
  data: any;
}

/** Calls a procedure on the workspace as `who`. */
export const call = (
  ws: { host: string },
  who: TestSession,
  path: string,
  input: unknown = {},
  headers: Record<string, string> = {},
): Promise<Reply> =>
  callAs(app, { host: ws.host, cookie: who.cookie, headers }, path, input) as Promise<Reply>;

/** A refusal as one line: the code, then its reason or its issues as `path:code`. */
export function refusalOf({ status, data }: Reply): string {
  if (status === 200) return 'answered';
  const issues = (data.data?.issues ?? []) as { path: string; code: string }[];
  const why = data.data?.reason ?? issues.map((i) => `${i.path}:${i.code}`).join(' ');
  return why ? `${data.code} ${why}` : String(data.code);
}

/** The answer must be 200; its data. */
export const okOf = (reply: Reply): Reply['data'] => {
  if (reply.status !== 200) throw new Error(`${reply.status}: ${JSON.stringify(reply.data)}`);
  return reply.data;
};

/** One statement on the workspace's rows; `$1` is the tenant's id. */
export const sql = <T = Record<string, unknown>>(
  ws: { tenantId: string },
  text: string,
  params: unknown[] = [],
): Promise<T[]> => asMigrator<T>(ws.tenantId, text, [ws.tenantId, ...params]);

/** Runs `fn` in a write transaction of the workspace, as a job of the intake would. */
export const inChange = <T>(
  ws: { tenantId: string },
  fn: (tx: TenantWriteTx) => Promise<T>,
): Promise<T> =>
  commitChange(getTenantDb(ws.tenantId), {
    actor: { userId: null, staffId: null, requestId: `intake-test:${newId()}` },
    action: 'intaketest.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: fn,
    audit: () => ({}),
    events: () => [{ topic: 'intaketest.written', payload: {} }],
  });

/** A run made as the code makes one, then put into `state`. */
export async function addRun(
  ws: { tenantId: string },
  run: NewRun & { state?: RunState; counts?: JsonObject; cursor?: JsonObject },
): Promise<string> {
  const { state = 'queued', counts = {}, cursor = {}, ...given } = run;
  const id = await inChange(ws, (tx) => startIntakeRun(tx, given));
  const ended = state === 'done' || state === 'failed' || state === 'cancelled';
  await sql(
    ws,
    `update tenant.intake_runs
        set state = $3, counts = $4::jsonb, cursor = $5::jsonb,
            started_at = case when $3 = 'queued' then null else now() end,
            finished_at = case when $6 then now() end
      where tenant_id = $1::uuid and id = $2::uuid`,
    [id, state, JSON.stringify(counts), JSON.stringify(cursor), ended],
  );
  return id;
}

export interface LogRow {
  /** `audit` or `event`. */
  log: string;
  /** The action, or the topic. */
  name: string;
  /** The object's kind and id; null for an event. */
  object: string | null;
  detail: Record<string, unknown>;
}
/**
 * The audit entries and events of the intake in the workspace, oldest first: those `intake.*` and
 * the ones that queue a job of it. With `naming` only those that hold that id.
 */
export const logOf = (ws: { tenantId: string }, naming = ''): Promise<LogRow[]> =>
  sql<LogRow>(
    ws,
    `select log, name, object, detail from (
       select 'audit' as log, a.action as name, a.object_kind || ' ' || a.object_id as object,
              a.detail, a.at, a.id::text as id
         from ${AUDIT_LOG_SOURCE} a where a.tenant_id = $1::uuid and a.action like 'intake.%'
       union all
       select 'event', o.topic, null, o.payload, o.created_at, o.id::text
         from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and (o.topic like 'intake.%' or o.topic like 'job.intake.%')
     ) l
      where $2 = '' or coalesce(object, '') || detail::text like '%' || $2 || '%'
      order by at, log, id`,
    [naming],
  );

/**
 * A made-up collector: reads numbered pages from an array and keeps the next one's number in the
 * run's `progress`, saved in the transaction that writes the page.
 */
export const pagesCollector =
  <P>(source: {
    pages: readonly P[];
    /** Before page `n` (from 0) is read: an answer ends the slice there; it may throw. */
    before?: ((n: number, slice: CollectSlice) => unknown) | undefined;
    write: (tx: TenantWriteTx, page: P, n: number, slice: CollectSlice) => Promise<unknown>;
  }): Collector =>
  async (slice) => {
    const { ctx, run, clock, sliceMs } = slice;
    const at = { projectId: run.projectId, runId: run.id };
    const started = clock();
    let next = Number(slice.progress.next ?? 0);
    for (; next < source.pages.length; next++) {
      const answer = (await source.before?.(next, slice)) as CollectAnswer | undefined;
      if (answer) return answer;
      const n = next;
      await commitInSlice(ctx, {
        ...change(ctx.actor, 'run.page', 'run', run.id),
        authorize: async () => {},
        apply: async (tx) => {
          await source.write(tx, source.pages[n] as P, n, slice);
          await saveProgress(tx, { ...at, progress: { next: n + 1 } });
        },
        audit: () => ({ ...at, page: n }),
        events: () => [runChanged(at.projectId, at.runId, 'running')],
      });
      if (n + 1 < source.pages.length && clock() - started >= sliceMs) {
        return { state: 'again', afterSeconds: 0 };
      }
    }
    return { state: 'done' };
  };

// ---------- files ----------

/** A workbook of texts: each sheet its name and its rows, the header first. */
export const book = (...sheets: [name: string, ...rows: string[][]][]): Uint8Array =>
  zipped(
    parts({
      sheets: sheets.map(([name, ...cells]) => ({
        name,
        rows: rowsOf(...cells.map((row) => texts(...row))),
      })),
    }),
  );

/**
 * Sends a file to a project as a browser does: announced, the bytes put to the link, completed.
 * `sent`: other bytes than the announced ones. Answers the source, and what `complete` said.
 */
export async function upload(
  ws: { host: string },
  who: TestSession,
  projectId: string,
  name: string,
  bytes: Uint8Array,
  sent: Uint8Array = bytes,
): Promise<{ sourceId: string; completed: Reply }> {
  const announced = { projectId, name, size: bytes.byteLength, sha256: sha256Hex(bytes) };
  const { sourceId, upload: link } = okOf(await call(ws, who, 'intake.files.start', announced));
  const put = await app.fetch(
    new Request(new URL(link.url, `https://${ws.host}`), {
      method: link.method,
      headers: link.headers,
      body: sent as BodyInit,
    }),
  );
  await put.arrayBuffer();
  return {
    sourceId,
    completed: await call(ws, who, 'intake.files.complete', { projectId, sourceId }),
  };
}

// ---------- an answer of the model ----------

type AnswerTable = MapAnswer['tables'][number];
type AnswerField = AnswerTable['fields'][number];
/** One field of an answer of the model. */
export const item = (
  column: string,
  fieldKey: string,
  over: Partial<AnswerField> = {},
): AnswerField => ({
  columns: [column],
  join: null,
  to: 'field',
  fieldKey,
  newFieldType: null,
  values: [],
  format: null,
  decimal: null,
  thousands: null,
  currency: null,
  currencyColumn: null,
  part: null,
  separator: null,
  reference: null,
  transform: 'text',
  ...over,
});
/** What the answer says of a table. */
export const about = (source: string, fields: AnswerField[] = [], typeKey: string | null = null) =>
  ({ source, typeKey, newType: null, fields }) satisfies AnswerTable;
/** The whole answer, as the stand-in for the model gives it. */
export const answer = (...tables: AnswerTable[]): MockStep => ({ object: { tables, unsure: [] } });

// ---------- tables ----------

/** Tables by their names: the columns with their cells. */
export type Tables = Record<string, Record<string, string[]>>;

/** A table with its profiles, as the rules and the model's side take it. */
export function profiled(
  name: string,
  cells: Record<string, string[]>,
): { table: SourceTable; profiles: ColumnProfile[] } {
  const lists = Object.values(cells);
  const rows = (lists[0] ?? []).map((_, r) => lists.map((list) => list[r] ?? null));
  const table = { name, columns: Object.keys(cells), rows };
  return { table, profiles: detectColumns(table) };
}

/** The tables of a project as a collect leaves them. */
export async function stageTables(
  ws: { tenantId: string },
  projectId: string,
  tables: Tables,
): Promise<void> {
  for (const [i, [name, cells]] of Object.entries(tables).entries()) {
    const { table, profiles } = profiled(name, cells);
    await sql(
      ws,
      `with rows as (
         insert into tenant.intake_rows (tenant_id, project_id, object_no, row_no, cells)
         select $1::uuid, $2::uuid, $3::int, r.n, r.cells
           from jsonb_array_elements($7::jsonb) with ordinality as r(cells, n))
       insert into tenant.intake_objects
         (tenant_id, project_id, object_no, object_key, name, columns, signature, rows, bytes,
          profiles, state)
       values ($1::uuid, $2::uuid, $3::int, $4, $4, $5::jsonb, '', jsonb_array_length($7::jsonb),
               octet_length(($7::jsonb)::text), $6::jsonb, 'ready')`,
      [
        projectId,
        i + 1,
        name,
        JSON.stringify(table.columns),
        JSON.stringify(profiles),
        JSON.stringify(table.rows),
      ],
    );
  }
}

/** A made-up table: its columns and the pages it is read in. */
export interface MadeUpTable {
  name: string;
  columns: string[];
  pages: (Pick<StagePage, 'readIds' | 'places' | 'changedAt'> & {
    /** The columns known by then, when the table has grown. */
    columns?: string[];
    rows: (string | null)[][];
  })[];
}
/**
 * A made-up collector that stages `tables` as a real one does: each table begun empty, a page with
 * `progress` in one commit, the last one with the end of its table. It stops as `stopped` with the
 * code of a refusal.
 */
export const tablesCollector =
  (source: {
    tables: readonly MadeUpTable[];
    /** Before page `n` of table `t`: an answer ends the slice there; it may throw. */
    before?: (t: number, n: number) => unknown;
    /** After every commit, `beginObject`'s too; it may throw, as a process that dies there. */
    committed?: () => void;
  }): Collector =>
  async ({ ctx, run, progress, limits, clock, sliceMs }) => {
    const at = { projectId: run.projectId, runId: run.id };
    const started = clock();
    let table = Number(progress.table ?? 0);
    let page = Number(progress.page ?? 0);
    let objectKey = String(progress.key ?? '');
    for (; table < source.tables.length; table++, page = 0) {
      const { name, columns, pages } = source.tables[table] as MadeUpTable;
      for (; page < pages.length; page++) {
        const answer = (await source.before?.(table, page)) as CollectAnswer | undefined;
        if (answer) return answer;
        for (let done = page > 0; !done; ) {
          const begun = await beginObject(ctx.db, ctx.actor, { ...at, name, columns, empty: true });
          ({ objectKey, done } = begun);
          source.committed?.();
        }
        const { rows, columns: grown = columns, ...more } = pages[page] as MadeUpTable['pages'][0];
        const last = page + 1 === pages.length;
        const next: JsonObject = last
          ? { table: table + 1 }
          : { table, page: page + 1, key: objectKey };
        class Refused extends Error {}
        try {
          await commitInSlice(ctx, {
            ...change(ctx.actor, 'run.page', 'run', run.id),
            authorize: async () => {},
            apply: async (tx) => {
              const staged = await stagePage(tx, {
                ...at,
                ...more,
                objectKey,
                table: { columns: grown, rows },
                limits,
              });
              if ('refused' in staged) throw new Refused(staged.refused);
              if (last) await endObject(tx, { projectId: at.projectId, objectKey });
              await saveProgress(tx, { ...at, progress: next });
            },
            audit: () => ({ ...at, table, page }),
            events: () => [runChanged(at.projectId, at.runId, 'running')],
          });
        } catch (error) {
          if (error instanceof Refused) return { state: 'stopped', code: error.message };
          throw error;
        }
        source.committed?.();
        if (clock() - started >= sliceMs) return { state: 'again', afterSeconds: 0 };
      }
    }
    return { state: 'done' };
  };
