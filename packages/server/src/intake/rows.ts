// What a staged row becomes (docs/design/part-40-core.md C8, C10 to C14, 5.3 and 5.4 "prepareRow";
// autobuild/SPEC.md Q40.130 to Q40.132): the cells T06C reads, or why it is left out. Preview and load
// both go through `prepareRow`, so what a person sees before the import is what is written.
//
//   const ctx = await rowContext({ ... });               once a slice, with the rights of now
//   await writeKeys(tx, ctx, object, page);              each row's own key, in pages
//   await markDuplicates(tx, ctx, object, page);         after the last page of `writeKeys`
//   await loadRows(ctx, object, rows);                   all that a page of rows looks up, in bulk
//   prepareRow(ctx, object, row, pass, action);          no statement, as often as needed
//
// A cell of the source that looks like the id of a record is a text or a key of the source like any
// other: a record is found through a staged row or a link of this project only. Issues, codes and
// counts hold no value of a row.
import { createHash } from 'node:crypto';
import type { TenantDb, TenantReadTx, TenantWriteTx } from '@erp/db';
import {
  type AppliedRow,
  applyPlan,
  type Cell,
  type IntakePlan,
  type IntakeValue,
  loadOrder,
  type PlanField,
  type PlanObject,
} from '@erp/intake';
import {
  type AccessPolicy,
  type FieldDef,
  GET_MANY_IDS_MAX,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
} from '@erp/records';
import { listTenantMembers } from '../auth/members.ts';
import { normalizeEmailKey } from '../inbox/leads-resolve.ts';
import {
  columnsOf,
  IMPORT_MAX_BYTES,
  LIST_SEPARATOR,
  neutralise,
  policyOf,
} from '../procedures/csv-import.ts';
import type { ProjectOptions } from './store.ts';
import { targetsFor } from './targets.ts';

// ---------- shapes ----------

/** A staged row as the check, the load and the settling read it. */
export interface IntakeRow {
  rowNo: number;
  /** What `writeKeys` gave it. */
  sourceKey: string;
  cells: readonly Cell[];
  /** `intake_rows.reason`: only `duplicate_source_id` of `markDuplicates` counts here. */
  reason?: string | null;
}

export interface PreparedRow {
  /** By the column of T06C's file: exactly the columns of the row's header, but for `id`. Empty for a skip. */
  cells: Record<string, string>;
  /** The columns this pass could fill and that are not in the header for this row, sorted. */
  leftOut: string[];
  /** At most `ISSUES_MAX`, never a value. `column` is the source's, where the field has only one. */
  issues: { field: string; column?: string; code: string }[];
  /** Every column whose value was dropped for an issue, sorted. */
  dropped: string[];
  /** The keys of the fields an update would empty. */
  clears: string[];
  /** Why the row is not imported. */
  skip?: string;
}

/** The record an earlier import made of a row. */
export interface RowLink {
  typeId: string;
  recordId: string;
  recordVersion: number;
  /** Null: nobody knows what was written last, so the row is written again. */
  contentHash: string | null;
}

/** The most issues a row keeps (`intake_rows_issues_check`). */
export const ISSUES_MAX = 20;

/** The code of a row whose source id stands again further down. */
export const DUPLICATE = 'duplicate_source_id';

type Reads = Pick<TenantDb, 'read'>;
type Action = 'create' | 'update';

/** What a field of the plan does, prepared once. */
interface Step {
  /** The key in `AppliedRow.values`, and what an issue calls the field. */
  key: string;
  field: PlanField;
  /** Null: nothing of it is written, see `why`. */
  def: FieldDef | null;
  /** `new`: the workspace has no such field yet; `owner`: kept on the link (C13); `locked`: no right. */
  why: 'new' | 'owner' | 'locked' | null;
  /** The columns of T06C's file it fills. */
  columns: string[];
  /** A reference to the own table: pass 2 writes it. */
  later: boolean;
}
interface Table {
  object: PlanObject;
  /** Null, without columns: no such table is ready. Links of an earlier import may still name it. */
  no: number | null;
  columns: string[];
  /** Null: a type the workspace does not have, or not for this person. */
  type: RecordTypeDef | null;
  mayUpdate: boolean;
  steps: Step[];
}
/** A staged row a reference leads to. */
interface Target {
  sourceKey: string;
  outcome: string | null;
  result: string | null;
  recordId: string | null;
}
/** All that the rows of one page look up. */
interface Page {
  table: Table;
  applied: Map<IntakeRow, AppliedRow>;
  /** By `keyOf` of the table, the way and the key: the first two rows it names. */
  targets: Map<string, Target[]>;
  /** By `keyOf` of the table and the row's key. */
  links: Map<string, RowLink>;
  /** By `keyOf` of the type and the id: the records the person can read. */
  records: Map<string, { version: number }>;
}
export interface RowContext {
  readonly db: Reads;
  readonly projectId: string;
  readonly store: Pick<RecordStore, 'getMany'>;
  readonly options: Pick<ProjectOptions, 'defaultCountry' | 'defaultCurrency'>;
  /** The rows have ids of the vendor (`read_id`). */
  readonly connected: boolean;
  readonly tables: ReadonlyMap<string, Table>;
  readonly listMembers: () => Promise<readonly { userId: string; email: string }[]>;
  /** The user ids by address; null until a page needs them. */
  members: Map<string, string> | null;
  page: Page | null;
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
/** One key of several texts, whatever stands in them. */
const keyOf = (...parts: (string | number)[]): string => JSON.stringify(parts);

// ---------- the context ----------

function stepsOf(
  object: PlanObject,
  type: RecordTypeDef | null,
  writable: ReadonlySet<string>,
  later: ReadonlySet<string>,
): Step[] {
  return object.fields.map((field): Step => {
    const { to } = field;
    const none = { field, def: null, columns: [], later: false };
    if ('system' in to) return { ...none, key: to.system, why: 'owner' };
    if ('newField' in to) return { ...none, key: to.newField.key, why: 'new' };
    const key = to.fieldKey;
    const def = writable.has(key) ? (type?.fields.find((f) => f.key === key) ?? null) : null;
    if (def === null) return { ...none, key, why: 'locked' };
    const columns = columnsOf([def]).map(({ header }) => header);
    return { key, field, def, why: null, columns, later: later.has(key) };
  });
}

/**
 * What the rows of a plan are prepared with, for one slice: the tables of the project that are ready,
 * and the types and fields as the person may write them now. `plan` and `options` are read as fixed.
 * For a caller inside a transaction `db` may be `{ read: (fn) => fn(tx) }`.
 */
export async function rowContext(input: {
  db: Reads;
  projectId: string;
  plan: IntakePlan;
  options: RowContext['options'];
  /** The person's: their store, and what it was made with. */
  access: { store: Pick<RecordStore, 'getMany'>; schema: SchemaView; policy: AccessPolicy };
  /** Default: the members of the workspace. */
  members?: RowContext['listMembers'];
}): Promise<RowContext> {
  const { db, projectId, plan, options, access } = input;
  const { schema, policy, store } = access;
  const [staged, tenantId] = await db.read(async (tx) => [
    await tx.query<{ kind: string; key: string | null; no: number; columns: string[] }>(
      `select p.source_kind as kind, o.object_key as key, o.object_no as no, o.columns
         from tenant.intake_projects p
         left join tenant.intake_objects o
           on o.tenant_id = p.tenant_id and o.project_id = p.id and o.state = 'ready'
        where p.tenant_id = $1::uuid and p.id = $2::uuid`,
      [tx.tenantId, projectId],
    ),
    tx.tenantId,
  ]);
  const byKey = new Map(staged.map((object) => [object.key, object]));
  // The labels are all it takes from the configuration, and nothing here reads one.
  const targets = new Map(
    targetsFor({ schema, policy, config: { recordTypes: [] } }).map((t) => [t.key, t]),
  );
  const { later } = loadOrder(plan);
  const tables = plan.objects.map((object): Table => {
    const at = byKey.get(object.source);
    const target = 'typeKey' in object.target ? targets.get(object.target.typeKey) : undefined;
    const type = target ? (schema.types.find(({ key }) => key === target.key) ?? null) : null;
    const writable = new Set(target?.fields.filter((f) => f.writable).map((f) => f.key));
    const own = new Set(later.filter((l) => l.object === object.source).map((l) => l.field));
    return {
      object,
      no: at?.no ?? null,
      columns: at?.columns ?? [],
      type,
      mayUpdate: type !== null && policyOf(policy, type.id)?.update.allow === true,
      steps: stepsOf(object, type, writable, own),
    };
  });
  return {
    db,
    projectId,
    store,
    options,
    connected: staged[0]?.kind === 'connector',
    tables: new Map(tables.map((table) => [table.object.source, table])),
    listMembers: input.members ?? (() => listTenantMembers(tenantId)),
    members: null,
    page: null,
  };
}

function tableOf(ctx: RowContext, object: Pick<PlanObject, 'source'>): Table {
  const table = ctx.tables.get(object.source);
  if (!table) throw new TypeError('rows: the plan of this context has no such table');
  return table;
}

// ---------- the key of a row (C12) ----------

/** An id longer than this is kept as its hash. */
const ID_MAX = 200;
const keyOfId = (id: string): string => (id.length > ID_MAX ? `s:${sha256(id)}` : `i:${id}`);

/** A row is the same as another when its cells are; empty ones at the end do not count. */
function hashOfCells(cells: readonly Cell[]): string {
  const texts = cells.map((cell) => cell ?? '');
  while (texts.at(-1) === '') texts.pop();
  return sha256(JSON.stringify(texts));
}

/** What a reference by a column compares; null for an empty cell, which nothing can name. */
function hashOfKey(text: string): string | null {
  const form = text.trim().toLowerCase().replace(/\s+/g, ' ');
  return form === '' ? null : sha256(form);
}

/** The places of the columns by which references of the plan name rows of this table. */
function namedBy(ctx: RowContext, { object: { source }, columns }: Table): number[] {
  const places = new Set<number>();
  for (const { steps } of ctx.tables.values()) {
    for (const { field } of steps) {
      const { transform } = field;
      if (transform.kind !== 'reference' || transform.object !== source) continue;
      if (transform.by !== 'sourceId') places.add(columns.indexOf(transform.by.column));
    }
  }
  places.delete(-1);
  return [...places];
}

/** The rows after `after` (0 to begin with), at most `limit`. */
export interface RowsPage {
  after: number;
  limit: number;
}
const OWN = 'r.tenant_id = $1::uuid and r.project_id = $2::uuid and r.object_no = $3::int';

/**
 * Runs `fn` with plans that never sort, then puts the setting back for the rest of the transaction, as
 * `forLookups` does for the totals of `@erp/records`.
 *
 * The planner often takes a workspace for one with hardly any rows, since it has seen none of a new
 * project yet, and then prefers whichever index seems a trifle cheaper: a walk through all rows of a
 * table for every key. So each key is asked for as a range in the order of the one index that has it,
 * which leaves only that index; and rows are changed by their primary key, as the conflict of an insert.
 */
async function inIndexOrder<T>(tx: TenantReadTx, fn: () => Promise<T>): Promise<T> {
  const [before] = await tx.query<{ sort: string }>(
    `select s.sort, set_config('enable_sort', 'off', true)
       from (select current_setting('enable_sort') as sort offset 0) s`,
  );
  const answer = await fn();
  await tx.query(`select set_config('enable_sort', $1, true)`, [before?.sort ?? 'on']);
  return answer;
}

/**
 * Gives a page of rows their `source_key`, and writes the hashes by which references find them
 * (`intake_keys`, whose `column_no` counts the table's columns from 0). The pages go from the first row
 * to the last: equal rows without an id are counted in that order. `identical` of them stood before in
 * the table. `last` is null when that was the last page. Earlier keys are cleared by the caller.
 */
export async function writeKeys(
  tx: TenantWriteTx,
  ctx: RowContext,
  object: PlanObject,
  { after, limit }: RowsPage,
): Promise<{ last: number | null; identical: number }> {
  const table = tableOf(ctx, object);
  if (table.no === null) return { last: null, identical: 0 };
  const own = [tx.tenantId, ctx.projectId, table.no];
  const rows = await tx.query<{ rowNo: number; cells: Cell[]; readId: string | null }>(
    `select r.row_no as "rowNo", r.cells, r.read_id as "readId" from tenant.intake_rows r
      where ${OWN} and r.row_no > $4::int order by r.row_no limit $5::int for update`,
    [...own, after, limit],
  );
  const first = rows[0];
  if (!first) return { last: null, identical: 0 };

  const idAt = object.sourceId === undefined ? -1 : table.columns.indexOf(object.sourceId);
  const named = rows.map(({ cells, readId }) => {
    if (ctx.connected && readId !== null) return { key: readId };
    const id = (cells[idAt] ?? '').trim();
    return id === '' ? { hash: hashOfCells(cells) } : { key: keyOfId(id) };
  });
  const seen = new Map<string, number>();
  for (const { hash } of named) if (hash !== undefined) seen.set(hash, 0);
  if (seen.size > 0) {
    // Between the two texts stands, in every collation, each key of the hash and no other: up to the
    // number they are equally long and of letters and digits, and the number has at most ten digits.
    // Given whole and not put together there, since the index is not used for a text made in SQL.
    const hashes = [...seen.keys()];
    const before = await inIndexOrder(tx, () =>
      tx.query<{ hash: string; n: number }>(
        `select h.hash, (select count(*)::int from (
                select r.row_no from tenant.intake_rows r
                 where ${OWN} and r.source_key >= h.least and r.source_key <= h.most
                 order by r.source_key offset 0) s where s.row_no < $7::int) as n
         from unnest($4::text[], $5::text[], $6::text[]) as h(hash, least, most)`,
        [
          ...own,
          hashes,
          hashes.map((hash) => `h:${hash}:0`),
          hashes.map((hash) => `h:${hash}:99999999999`),
          first.rowNo,
        ],
      ),
    );
    for (const { hash, n } of before) seen.set(hash, n);
  }
  let identical = 0;
  const keys = named.map(({ key, hash }) => {
    if (hash === undefined) return key;
    const n = (seen.get(hash) ?? 0) + 1;
    seen.set(hash, n);
    if (n > 1) identical += 1;
    return `h:${hash}:${n}`;
  });
  // Every row is there and locked, so none is inserted.
  await tx.query(
    `insert into tenant.intake_rows
            (tenant_id, project_id, object_no, row_no, cells, source_key)
     select $1::uuid, $2::uuid, $3::int, k.row_no, '[]', k.key
       from unnest($4::int[], $5::text[]) as k(row_no, key)
     on conflict (tenant_id, project_id, object_no, row_no) do update
       set source_key = excluded.source_key`,
    [...own, rows.map(({ rowNo }) => rowNo), keys],
  );

  const entries = namedBy(ctx, table).flatMap((column) =>
    rows.flatMap(({ rowNo, cells }) => {
      const hash = hashOfKey(cells[column] ?? '');
      return hash === null ? [] : [{ column, hash, rowNo }];
    }),
  );
  if (entries.length > 0) {
    await tx.query(
      `insert into tenant.intake_keys
              (tenant_id, project_id, object_no, column_no, key_hash, row_no)
       select $1::uuid, $2::uuid, $3::int, k.column_no, k.key_hash, k.row_no
         from unnest($4::int[], $5::text[], $6::int[]) as k(column_no, key_hash, row_no)
       on conflict do nothing`,
      [
        ...own,
        entries.map(({ column }) => column),
        entries.map(({ hash }) => hash),
        entries.map(({ rowNo }) => rowNo),
      ],
    );
  }
  return { last: rows.length < limit ? null : (rows.at(-1)?.rowNo ?? null), identical };
}

/**
 * Of the rows with one source id only the last is imported: marks the others of a page as skipped,
 * `marked` of them. Only once every page of the table has its keys. `last` as in `writeKeys`.
 */
export async function markDuplicates(
  tx: TenantWriteTx,
  ctx: RowContext,
  object: PlanObject,
  { after, limit }: RowsPage,
): Promise<{ last: number | null; marked: number }> {
  const { no } = tableOf(ctx, object);
  if (no === null) return { last: null, marked: 0 };
  const own = [tx.tenantId, ctx.projectId, no];
  const rows = await tx.query<{ rowNo: number; key: string | null }>(
    `select r.row_no as "rowNo", r.source_key as key from tenant.intake_rows r
      where ${OWN} and r.row_no > $4::int order by r.row_no limit $5::int for update`,
    [...own, after, limit],
  );
  const last = rows.at(-1)?.rowNo ?? null;
  const keys = [...new Set(rows.flatMap(({ key }) => key ?? []))];
  const kept = await inIndexOrder(tx, () =>
    tx.query<{ key: string; rowNo: number }>(
      `select k.key, (select max(s.row_no) from (
              select r.row_no from tenant.intake_rows r
               where ${OWN} and r.source_key >= k.key and r.source_key <= k.key
               order by r.source_key offset 0) s) as "rowNo"
       from unnest($4::text[]) as k(key)`,
      [...own, keys],
    ),
  );
  const lastOf = new Map(kept.map(({ key, rowNo }) => [key, rowNo]));
  const lost = rows.filter(({ rowNo, key }) => key !== null && rowNo < (lastOf.get(key) ?? 0));
  if (lost.length > 0) {
    await tx.query(
      `insert into tenant.intake_rows
              (tenant_id, project_id, object_no, row_no, cells, outcome, reason)
       select $1::uuid, $2::uuid, $3::int, k.row_no, '[]', 'skip', '${DUPLICATE}'
         from unnest($4::int[]) as k(row_no)
       on conflict (tenant_id, project_id, object_no, row_no) do update
         set outcome = excluded.outcome, reason = excluded.reason, record_id = null`,
      [...own, lost.map(({ rowNo }) => rowNo)],
    );
  }
  return { last: rows.length < limit ? null : last, marked: lost.length };
}

// ---------- what a page of rows looks up ----------

/** A reference of a row, as `Page.targets` knows it; null when its key can name nothing. */
function wantedOf(
  ctx: RowContext,
  { field: { transform } }: Step,
  value: IntakeValue | undefined,
): { target: Table; column: number | null; key: string; at: string } | null {
  if (transform.kind !== 'reference') return null;
  if (typeof value !== 'object' || !('reference' in value)) return null;
  const target = ctx.tables.get(transform.object);
  if (!target) return null;
  const { source } = target.object;
  if (transform.by === 'sourceId') {
    const key = keyOfId(value.reference.key);
    return { target, column: null, key, at: keyOf(source, key) };
  }
  const column = target.columns.indexOf(transform.by.column);
  const key = hashOfKey(value.reference.key);
  if (column < 0 || key === null) return null;
  return { target, column, key, at: keyOf(source, column, key) };
}

type Wanted = NonNullable<ReturnType<typeof wantedOf>>;
type Found = Target & { no: number; column: number | null; key: string };
const TARGET = `r.source_key as "sourceKey", r.outcome, r.result, r.record_id::text as "recordId"`;

/**
 * The staged rows the references name, by `Wanted.at`; a duplicate that is not imported is none. Here
 * and in `linksOf` the row of a key is the first one from there on, compared afterwards.
 */
async function targetsOf(
  tx: TenantReadTx,
  projectId: string,
  wanted: readonly Wanted[],
): Promise<Map<string, Target[]>> {
  const staged = wanted.filter(({ target }) => target.no !== null);
  const byId = staged.filter(({ column }) => column === null);
  const byColumn = staged.filter(({ column }) => column !== null);
  const at = [tx.tenantId, projectId];
  const found: Found[] = [];
  if (byId.length > 0) {
    found.push(
      ...(await tx.query<Found & Record<string, unknown>>(
        `select w.object_no as no, null::int as "column", w.key, r.*
           from unnest($3::int[], $4::text[]) as w(object_no, key)
          cross join lateral (
            select ${TARGET} from tenant.intake_rows r
             where r.tenant_id = $1::uuid and r.project_id = $2::uuid
               and r.object_no = w.object_no and r.source_key >= w.key
               and r.reason is distinct from '${DUPLICATE}'
             order by r.source_key limit 1) r
          where r."sourceKey" = w.key`,
        [...at, byId.map(({ target }) => target.no), byId.map(({ key }) => key)],
      )),
    );
  }
  if (byColumn.length > 0) {
    found.push(
      ...(await tx.query<Found & Record<string, unknown>>(
        `select w.object_no as no, w.column_no as "column", w.key,
                r."sourceKey", r.outcome, r.result, r."recordId"
           from unnest($3::int[], $4::int[], $5::text[]) as w(object_no, column_no, key)
          cross join lateral (
            select r.*
              from tenant.intake_keys k
             cross join lateral (
               select ${TARGET}, r.reason, r.row_no from tenant.intake_rows r
                where r.tenant_id = $1::uuid and r.project_id = $2::uuid
                  and r.object_no = w.object_no and r.row_no >= k.row_no
                order by r.row_no limit 1) r
             where k.tenant_id = $1::uuid and k.project_id = $2::uuid
               and k.object_no = w.object_no and k.column_no = w.column_no and k.key_hash = w.key
               and r.row_no = k.row_no and r.reason is distinct from '${DUPLICATE}'
             order by k.row_no limit 2) r`,
        [
          ...at,
          byColumn.map(({ target }) => target.no),
          byColumn.map(({ column }) => column),
          byColumn.map(({ key }) => key),
        ],
      )),
    );
  }
  const names = new Map(staged.map((w) => [keyOf(w.target.no ?? 0, w.column ?? -1, w.key), w.at]));
  const targets = new Map<string, Target[]>();
  for (const { no, column, key, ...target } of found) {
    const name = names.get(keyOf(no, column ?? -1, key));
    if (name === undefined) continue;
    const list = targets.get(name);
    if (list) list.push(target);
    else targets.set(name, [target]);
  }
  return targets;
}

/** The links of these rows of the project's tables, by `keyOf` of the table and the row's key. */
async function linksOf(
  tx: TenantReadTx,
  projectId: string,
  rows: ReadonlyMap<string, readonly [source: string, sourceKey: string]>,
): Promise<Map<string, RowLink>> {
  if (rows.size === 0) return new Map();
  const asked = [...rows.values()];
  const found = await tx.query<
    RowLink & Record<string, unknown> & { source: string; sourceKey: string }
  >(
    `select w.source_object as source, w.source_key as "sourceKey", l."typeId", l."recordId",
            l."recordVersion", l."contentHash"
       from unnest($3::text[], $4::text[]) as w(source_object, source_key)
      cross join lateral (
        select l.source_key as key, l.type_id::text as "typeId", l.record_id::text as "recordId",
               l.record_version as "recordVersion", l.content_hash as "contentHash"
          from tenant.intake_links l
         where l.tenant_id = $1::uuid and l.project_id = $2::uuid
           and l.source_object = w.source_object and l.source_key >= w.source_key
         order by l.source_key limit 1) l
      where l.key = w.source_key`,
    [tx.tenantId, projectId, asked.map(([source]) => source), asked.map(([, key]) => key)],
  );
  return new Map(
    found.map(({ source, sourceKey, ...link }) => [keyOf(source, sourceKey), link] as const),
  );
}

/** The record of the row is not there yet, but this import will make it. */
const isPlanned = ({ outcome, result }: Target): boolean =>
  result === null && (outcome === null || outcome === 'create');

/**
 * Reads what `prepareRow` needs for these rows of `object`, in place of what an earlier call read: the
 * rows and links their references lead to, their own links, and the records of both as the person may
 * read them. The statements do not grow with the rows, but for `getMany`, one for
 * `GET_MANY_IDS_MAX` records of a type. At most a few thousand rows a call.
 */
export async function loadRows(
  ctx: RowContext,
  object: PlanObject,
  rows: readonly IntakeRow[],
): Promise<void> {
  const table = tableOf(ctx, object);
  ctx.page = null;
  const applied = new Map(
    rows.map((row) => [row, applyPlan(table.object, table.columns, row.cells, ctx.options)]),
  );
  const steps = table.steps.filter(({ def }) => def !== null);
  const byEmail = ({ field: { transform } }: Step) =>
    transform.kind === 'user' && transform.by === 'email';
  if (ctx.members === null && steps.some(byEmail)) {
    // Kept only once it was read whole: after an error the next call asks again.
    const members = new Map<string, string>();
    for (const { userId, email } of await ctx.listMembers()) {
      const key = normalizeEmailKey(email);
      if (key !== null) members.set(key, userId);
    }
    ctx.members = members;
  }
  const wanted = new Map<string, Wanted>();
  for (const { values } of applied.values()) {
    for (const step of steps) {
      const one = wantedOf(ctx, step, values[step.key]);
      if (one !== null) wanted.set(one.at, one);
    }
  }
  const { source } = table.object;
  const named = new Map<string, readonly [string, string]>();
  const name = (of: string, sourceKey: string) => named.set(keyOf(of, sourceKey), [of, sourceKey]);
  for (const { sourceKey } of rows) name(source, sourceKey);
  const { targets, links } = await ctx.db.read((tx) =>
    inIndexOrder(tx, async () => {
      const targets = await targetsOf(tx, ctx.projectId, [...wanted.values()]);
      for (const { target, column, key, at } of wanted.values()) {
        if (column === null) name(target.object.source, key);
        for (const { sourceKey } of targets.get(at) ?? []) name(target.object.source, sourceKey);
      }
      return { targets, links: await linksOf(tx, ctx.projectId, named) };
    }),
  );

  // Only records of the type the table fills now: any other is not what the plan means.
  const ids = new Map<string, Set<string>>();
  const ask = (type: RecordTypeDef | null, id: string | null) => {
    if (type === null || id === null) return;
    const of = ids.get(type.id);
    if (of) of.add(id);
    else ids.set(type.id, new Set([id]));
  };
  for (const [key, link] of links) {
    const of = tableOf(ctx, { source: named.get(key)?.[0] ?? '' });
    if (of.type?.id === link.typeId) ask(of.type, link.recordId);
  }
  for (const { target, at } of wanted.values()) {
    for (const row of targets.get(at) ?? []) if (!isPlanned(row)) ask(target.type, row.recordId);
  }
  const records = new Map<string, { version: number }>();
  for (const [typeId, of] of ids) {
    const all = [...of];
    for (let from = 0; from < all.length; from += GET_MANY_IDS_MAX) {
      const page = await ctx.store.getMany(typeId, all.slice(from, from + GET_MANY_IDS_MAX));
      for (const { id, version } of page) records.set(keyOf(typeId, id), { version });
    }
  }
  ctx.page = { table, applied, targets, links, records };
}

/** The page `loadRows` read last, which must hold the row. */
function pageOf(ctx: RowContext, object: PlanObject, row: IntakeRow): [Page, AppliedRow] {
  const { page } = ctx;
  const applied = page?.applied.get(row);
  if (!page || !applied || page.table.object.source !== object.source) {
    throw new TypeError('rows: loadRows was not called with this row');
  }
  return [page, applied];
}

/**
 * The record an earlier import made of a loaded row, and that record as the person can read it now:
 * null when it is gone, not theirs to read or of another type than the plan's, without telling which.
 */
export function linkedOf(
  ctx: RowContext,
  object: PlanObject,
  row: IntakeRow,
): { link: RowLink | null; record: { version: number } | null } {
  const [{ links, records }] = pageOf(ctx, object, row);
  const link = links.get(keyOf(object.source, row.sourceKey)) ?? null;
  const record = link && records.get(keyOf(link.typeId, link.recordId));
  return { link, record: record ?? null };
}

// ---------- one row ----------

/** A value as the texts of its columns, or the code of why it cannot be written. */
type Texts = { texts: string[] } | { code: string };
const refuse = (code: string): Texts => ({ code });
const textOf = (text: string): Texts => ({ texts: [neutralise(text)] });

/** Digits only, never `1e-7`; as many as it takes to read the same number again. */
function plainNumber(value: number): string {
  const [digits = '', exponent] = String(value).split('e-');
  if (exponent === undefined) return digits;
  const [whole = '', fraction = ''] = digits.replace('-', '').split('.');
  return `${value < 0 ? '-' : ''}0.${'0'.repeat(Number(exponent) - 1)}${whole}${fraction}`;
}

/** The id of the record a reference means, or why there is none (5.4). */
function referenceOf(ctx: RowContext, page: Page, step: Step, value: IntakeValue): Texts {
  const wanted = wantedOf(ctx, step, value);
  if (wanted === null) return refuse('reference_not_found');
  const { target, column, key, at } = wanted;
  const { source } = target.object;
  const [row, second] = page.targets.get(at) ?? [];
  if (second !== undefined) return refuse('ambiguous_reference');
  if (!row && column !== null) return refuse('reference_not_found');
  const link = page.links.get(keyOf(source, row ? row.sourceKey : key));
  if (!row && !link) return refuse('reference_not_found');

  const typeId = target.type?.id;
  if (typeId === undefined) return refuse('reference_not_imported');
  const exists = (id: string) => page.records.has(keyOf(typeId, id));
  // A row that is skipped now, for example as `changed_here`, still has the record of its link.
  if (link && (!row || link.typeId === typeId)) {
    return exists(link.recordId) ? { texts: [link.recordId] } : refuse('reference_gone');
  }
  if (!row || link || row.outcome === 'skip' || row.result === 'skipped') {
    return refuse('reference_not_imported');
  }
  if (row.recordId === null) {
    // A cell that quietly lost its reference would be worse than a run that stops.
    throw new Error('rows: a reference to a row that has no record id yet');
  }
  if (isPlanned(row) || exists(row.recordId)) return { texts: [row.recordId] };
  return refuse('reference_gone');
}

function textsOf(
  ctx: RowContext,
  page: Page,
  step: Step & { def: FieldDef },
  value: IntakeValue,
): Texts {
  if (typeof value === 'string') return textOf(value);
  if (typeof value === 'number') return { texts: [plainNumber(value)] };
  if (typeof value === 'boolean') return { texts: [String(value)] };
  if (Array.isArray(value)) return textOf(value.join(LIST_SEPARATOR));
  if ('amount' in value) return { texts: [String(value.amount), value.currency] };
  if ('reference' in value) return referenceOf(ctx, page, step, value);
  if ('user' in value) {
    const { by, key } = value.user;
    // By the source's own id only TIMPC knows who is meant.
    const userId = by === 'email' ? ctx.members?.get(key) : undefined;
    return userId === undefined ? refuse('unknown_person') : { texts: [userId] };
  }
  const refs = 'option' in value ? [value.option] : value.options;
  const ids: string[] = [];
  for (const ref of refs) {
    if ('newOption' in ref) return refuse('needs_option');
    if (!step.def.options?.some(({ id }) => id === ref.optionId)) return refuse('unknown_option');
    ids.push(ref.optionId);
  }
  return textOf(ids.join(LIST_SEPARATOR));
}

/** The UTF-8 bytes of a row's cells: what `IMPORT_MAX_BYTES` is held against, for a batch too. */
export const bytesOfCells = ({ cells }: Pick<PreparedRow, 'cells'>): number =>
  Object.values(cells).reduce((sum, cell) => sum + Buffer.byteLength(cell, 'utf8'), 0);

const skipped = (code: string, more: Partial<PreparedRow> = {}): PreparedRow => ({
  issues: [],
  dropped: [],
  ...more,
  cells: {},
  leftOut: [],
  clears: [],
  skip: code,
});

/**
 * The cells of a row that `loadRows` read. `pass` 1 is the row without its references to its own
 * table, `pass` 2 these alone, as a second write of the record. `action` says what the row is, in both
 * passes: `update` when it has a link, else `create`.
 *
 * - Empty cells (C10): a new record gets no column for an empty or dropped value of a field with a
 *   default, so that the default is given. An update empties the field, and keeps it when the value
 *   was dropped. In pass 2 a new record holds nothing there but its default: no cells, nothing to write.
 * - No hash, no lost default: while the link has no hash nobody knows whether the cell was empty when
 *   the record got its default, so an update leaves such a field as it is. Not in pass 2: there the
 *   link is the one pass 1 has just written, and its hash says nothing of the file before.
 * - Pass 2 needs the right to update the type; without it each reference is dropped as `forbidden`.
 * - Of several issues of fields with `skip_row` the first one is the reason.
 */
export function prepareRow(
  ctx: RowContext,
  object: PlanObject,
  row: IntakeRow,
  pass: 1 | 2,
  action: Action,
): PreparedRow {
  const [page, applied] = pageOf(ctx, object, row);
  const { table } = page;
  if (row.reason === DUPLICATE) return skipped(DUPLICATE);
  if (table.type === null) {
    return skipped('newType' in table.object.target ? 'needs_new' : 'forbidden');
  }
  const { link } = linkedOf(ctx, object, row);
  if (link && link.typeId !== table.type.id) return skipped('linked_other_type');
  const isUnknown = link !== null && link.contentHash === null;

  const cells: Record<string, string> = {};
  const leftOut: string[] = [];
  const issues: PreparedRow['issues'] = [];
  const dropped: string[] = [];
  const clears: string[] = [];
  let skip: string | undefined;
  const found = new Map(applied.issues.map((issue) => [issue.to, issue.code as string]));
  for (const step of table.steps) {
    if (step.later !== (pass === 2)) continue;
    const { key, field, def, why, columns } = step;
    const value = applied.values[key];
    let texts: string[] | null = null;
    let code = found.get(key);
    if (code === undefined && value !== undefined) {
      if (why === 'owner') code = 'owner_kept_for_later';
      else if (why === 'locked') code = 'field_not_writable';
      else if (pass === 2 && !table.mayUpdate) code = 'forbidden';
      else if (def !== null) {
        const read = textsOf(ctx, page, { ...step, def }, value);
        if ('texts' in read) texts = read.texts;
        else code = read.code;
      }
    }
    if (code !== undefined) {
      const { from, onError } = field;
      issues.push({ field: key, ...('column' in from && { column: from.column }), code });
      // The owner is not lost: the link keeps it (C13).
      if (onError === 'skip_row' && code !== 'owner_kept_for_later') skip ??= code;
      dropped.push(...columns);
    }
    if (def === null) continue;
    if (texts !== null) {
      for (const [i, column] of columns.entries()) cells[column] = texts[i] ?? '';
      continue;
    }
    const hasDefault = def.defaultValue !== undefined;
    const isLeftOut =
      action === 'create'
        ? pass === 2 || hasDefault
        : code !== undefined || (pass === 1 ? isUnknown && hasDefault : !table.mayUpdate);
    if (isLeftOut) {
      leftOut.push(...columns);
      continue;
    }
    for (const column of columns) cells[column] = '';
    if (action === 'update') clears.push(key);
  }
  const told = { issues: issues.slice(0, ISSUES_MAX), dropped: dropped.sort() };
  if (skip === undefined && bytesOfCells({ cells }) > IMPORT_MAX_BYTES) skip = 'row_too_large';
  if (skip !== undefined) return skipped(skip, told);
  return { cells, leftOut: leftOut.sort(), ...told, clears };
}

// ---------- what a row is ----------

/**
 * What a link remembers of the row it was written from (C11). Both passes are prepared with the action
 * `create`, whatever the row is: an update hands over an empty cell that a create leaves out, so the
 * same file again would else be an update that clears the default. `later` is null for a table without
 * references to itself. The dropped columns count, because a create says the same for a dropped value
 * and an empty cell, and an update does not. The hash of a row whose pass 2 was dropped or refused is
 * not kept: then a parent that comes later is written.
 */
export function contentHash(
  projectId: string,
  asCreate: PreparedRow,
  later: PreparedRow | null,
): string {
  const partOf = ({ cells, dropped }: PreparedRow) => [
    Object.entries(cells).sort(([a], [b]) => (a < b ? -1 : 1)),
    dropped,
  ];
  return sha256(JSON.stringify([projectId, partOf(asCreate), later && partOf(later)]));
}

/** The `contentHash` of a loaded row, prepared as it has to be for that: as a create, in both passes. */
export function hashOfRow(ctx: RowContext, object: PlanObject, row: IntakeRow): string {
  const hasLater = tableOf(ctx, object).steps.some(({ later }) => later);
  return contentHash(
    ctx.projectId,
    prepareRow(ctx, object, row, 1, 'create'),
    hasLater ? prepareRow(ctx, object, row, 2, 'create') : null,
  );
}

/**
 * What the import does with a row (C11). `prepared` is the row as the update or create it would be,
 * `later` its pass 2, whose `skip_row` skips the row too; `link` and `record` are those of `linkedOf`;
 * `hash` is its `hashOfRow`.
 */
export function outcomeOf(input: {
  prepared: PreparedRow;
  later?: PreparedRow | null;
  link: RowLink | null;
  record: { version: number } | null;
  hash: string;
  onChangedHere: ProjectOptions['onChangedHere'];
}): { outcome: 'create' | 'update' | 'unchanged' | 'skip'; reason?: string } {
  const { prepared, later, link, record, hash, onChangedHere } = input;
  const reason = prepared.skip ?? later?.skip;
  if (reason !== undefined) return { outcome: 'skip', reason };
  if (link === null) return { outcome: 'create' };
  if (record === null) return { outcome: 'skip', reason: 'record_gone' };
  if (link.contentHash === hash) return { outcome: 'unchanged' };
  if (record.version !== link.recordVersion && onChangedHere !== 'overwrite') {
    return { outcome: 'skip', reason: 'changed_here' };
  }
  return { outcome: 'update' };
}
