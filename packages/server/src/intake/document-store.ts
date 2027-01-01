// The two tables of an uploaded document (track TIMPU; migration 4050;
// docs/design/part-40-documents.md section 3, autobuild/CORRECTIONS.md 7): the only file that reads
// or writes the rows of `intake_documents` and `intake_document_parts`. Only deleting has other
// places too: the sweep (`deleteRows`) and the restore hook `intake.stop`.
//
// - Whose a project is, is not asked here: the caller comes from `ownProject`. Every statement
//   names the project beside the source, so the source of another project is as unknown as none.
// - A writer holds the project's row (`touch`, `ownProjectForUpdate`), as every writer of the intake.
// - Nothing here makes a document again that was deleted: an erasure or a restore may take the rows
//   away between two slices of a reading, and its next write is then refused with `NotFoundError`.
// - The rows hold text of the customer's document. No error here names any of it.
import {
  type JsonObject,
  type Row,
  type SqlRunner,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import type {
  DocFormat,
  DocLine,
  DocNotice,
  DocNoticeCode,
  DocPage,
  DocResume,
  FoundTable,
} from '@erp/intake-docs';
import { NotFoundError } from '@erp/records';
import type { AiRoute } from '../adapters/model.ts';
import type { ReadResult } from './documents/extract.ts';
import {
  type Estimate,
  type ExtractState,
  type HiddenPage,
  type HiddenText,
  LIMITS,
  type Notices,
  type SendSetting,
} from './documents/types.ts';

// ---------- shapes ----------

/** Which document. */
export interface DocumentAt {
  projectId: string;
  sourceId: string;
}

/** A found table without its rows, which stand in `intake_rows`. */
export interface TableHead {
  number: number;
  name: string;
  columns: string[];
  page: number;
}
/** A notice of the reader without its `detail`, which is never stored. */
export interface PartNotice {
  code: DocNoticeCode;
  page?: number;
  count?: number;
}
/** What a call of the reader gave, or a piece of it (`partsOf`). */
export interface DocumentPart {
  pages: DocPage[];
  lines: DocLine[];
  tables: TableHead[];
  notices: PartNotice[];
}

/**
 * How far the writing of the reader's last answer got: the first part of that answer, and of its
 * tables the table (from 0) and the row that are next. How many of its parts are written, the parts
 * themselves say.
 */
export type DocumentPosition = { part: number; table: number; row: number };
/** The staged table of a found table (`f<number>`) or of an extracted one (`t<n>`). */
export type DocumentObjects = Record<string, { objectNo: number; columns: string[] }>;
/** What the person agreed to. */
export type Confirmed = {
  token: string;
  pages: number[];
  setting: SendSetting;
  route: AiRoute;
  tokens: number;
};
/** What became of the reading: numbers and codes, no text. */
export interface DocumentOutcome {
  unread: ReadResult['unread'];
  unused: number[];
  hidden: Omit<HiddenText, 'pages'> & { pages: Omit<HiddenPage, 'detail'>[] };
  notices: Notices;
}

export interface StoredDocument extends DocumentAt {
  /** Of the bytes that were read; `resume` is of no use for others. */
  sha256: string;
  format: DocFormat;
  /** From where the reader goes on; null before its first answer is written, and at the end. */
  resume: DocResume | null;
  /** Null when all that the reader gave is written; with `resume` null too, the document is read. */
  position: DocumentPosition | null;
  objects: DocumentObjects;
  estimate: Estimate | null;
  confirmation: (Confirmed & { by: string; at: Date }) | null;
  state: ExtractState | null;
  /** Goes up with every stored state. */
  stateNo: number;
  outcome: DocumentOutcome | null;
  createdAt: Date;
}

// ---------- limits ----------

/**
 * The most lines of one part. The largest answer of the reader, 500,000 lines, takes 1.3 s in one
 * row, and 3.1 s with a box for each line: too near to the 5 s of a transaction on a slower
 * database. A fifth of it takes well under 1 s.
 */
export const PART_LINES = 100_000;
/** Bytes of a `resume` as JSON, as the reader keeps to them. */
export const RESUME_MAX_BYTES = 16_384;
/** Tables of one document that `objects` may name. */
export const OBJECTS_MAX = 100;

// ---------- JSON ----------

/**
 * `value` as JSON that a `jsonb` takes: U+FFFD for the character NUL and for a half of a surrogate
 * pair, in names too. One character for one, because the places of a document count characters.
 */
const jsonOf = (value: unknown): string =>
  // The last branch steps over any other escape, a backslash of the text itself among them.
  JSON.stringify(value).replace(/\\(?:u0000|ud[89a-f][0-9a-f]{2}|.)/g, (escaped) =>
    escaped.length > 2 ? '\ufffd' : escaped,
  );

/** The same with a limit in bytes: `too_large` at `path`. */
function boundedJson(path: string, value: unknown, max: number): string {
  const json = jsonOf(value);
  if (Buffer.byteLength(json) > max) throw new ValidationError([{ path, code: 'too_large' }]);
  return json;
}

/** `value` as it comes back from the database. */
export const asStored = <T>(value: T): T => JSON.parse(jsonOf(value)) as T;

// ---------- parts ----------

/** An answer of the reader as the parts it is stored in, at least one: each fits a transaction. */
export function partsOf(read: {
  pages: readonly DocPage[];
  lines: readonly DocLine[];
  tables: readonly FoundTable[];
  notices: readonly DocNotice[];
}): DocumentPart[] {
  const first: DocumentPart = {
    pages: [...read.pages],
    lines: read.lines.slice(0, PART_LINES),
    tables: read.tables.map(({ number, table, page }) => ({
      number,
      name: table.name,
      columns: table.columns,
      page,
    })),
    notices: read.notices.map(({ code, page, count }) => ({
      code,
      ...(page === undefined ? {} : { page }),
      ...(count === undefined ? {} : { count }),
    })),
  };
  const parts = [first];
  for (let from = PART_LINES; from < read.lines.length; from += PART_LINES) {
    const lines = read.lines.slice(from, from + PART_LINES);
    parts.push({ pages: [], lines, tables: [], notices: [] });
  }
  return parts;
}

/** Writes part `partNo` (from 1 through the document), once. */
export async function addPart(
  tx: TenantWriteTx,
  { projectId, sourceId }: DocumentAt,
  partNo: number,
  part: DocumentPart,
): Promise<void> {
  const added = await tx.query(
    `insert into tenant.intake_document_parts
       (tenant_id, source_id, part_no, project_id, pages, lines, tables, notices)
     select d.tenant_id, d.source_id, $4::int, d.project_id, $5::jsonb, $6::jsonb, $7::jsonb, $8::jsonb
       from tenant.intake_documents d
      where d.tenant_id = $1::uuid and d.source_id = $2::uuid and d.project_id = $3::uuid
     returning 1`,
    [
      ...[tx.tenantId, sourceId, projectId, partNo],
      ...[part.pages, part.lines, part.tables, part.notices].map(jsonOf),
    ],
  );
  if (added.length === 0) throw new NotFoundError();
}

/** Whether a line with anything but white space is left outside of the tables. */
export async function hasLines(
  tx: TenantWriteTx,
  { projectId, sourceId }: DocumentAt,
): Promise<boolean> {
  const left = await tx.query(
    `select 1 from tenant.intake_document_parts
      where tenant_id = $1::uuid and source_id = $2::uuid and project_id = $3::uuid
        and jsonb_path_exists(lines, '$[*].text ? (@ like_regex "\\\\S")') limit 1`,
    [tx.tenantId, sourceId, projectId],
  );
  return left.length > 0;
}

/** Takes the text out of every part; its pages, heads of tables and notices stay. */
export async function emptyLines(
  tx: TenantWriteTx,
  { projectId, sourceId }: DocumentAt,
): Promise<void> {
  await tx.query(
    `update tenant.intake_document_parts set lines = '[]'
      where tenant_id = $1::uuid and source_id = $2::uuid and project_id = $3::uuid
        and lines <> '[]'`,
    [tx.tenantId, sourceId, projectId],
  );
}

// ---------- the document ----------

/** Begins a document from its first page; what an earlier reading of the source left goes. */
export async function beginDocument(
  tx: TenantWriteTx,
  { projectId, sourceId, sha256, format }: DocumentAt & { sha256: string; format: DocFormat },
): Promise<void> {
  await deleteDocuments(tx, { projectId, sourceId });
  const start: DocumentPosition = { part: 1, table: 0, row: 0 };
  // From the source: one that was removed meanwhile, or is of another project, gets no document.
  const begun = await tx.query(
    `insert into tenant.intake_documents
       (tenant_id, source_id, project_id, sha256, format, position)
     select s.tenant_id, s.id, s.project_id, $4, $5, $6::jsonb
       from tenant.intake_sources s
      where s.tenant_id = $1::uuid and s.id = $2::uuid and s.project_id = $3::uuid
     returning 1`,
    [tx.tenantId, sourceId, projectId, sha256, format, jsonOf(start)],
  );
  if (begun.length === 0) throw new NotFoundError();
}

/** What a reading notes in the row of its document; what is not given stays. */
export interface DocumentChange {
  resume?: DocResume | null;
  position?: DocumentPosition | null;
  objects?: DocumentObjects;
  estimate?: Estimate | null;
  outcome?: ReadResultOutcome | null;
}
/** The outcome as `readPieces` tells it: the reader's own words in it (`detail`) are not stored. */
export type ReadResultOutcome = Omit<DocumentOutcome, 'hidden'> & { hidden: HiddenText };

const outcomeOf = ({ unread, unused, hidden, notices }: ReadResultOutcome): DocumentOutcome => ({
  unread,
  unused,
  hidden: { ...hidden, pages: hidden.pages.map(({ detail: _, ...page }) => page) },
  notices,
});

/** Each column of a `DocumentChange` as the JSON it is stored as. */
const COLUMNS: {
  [K in keyof DocumentChange]-?: (value: NonNullable<DocumentChange[K]>) => string;
} = {
  resume: (value) => boundedJson('resume', value, RESUME_MAX_BYTES),
  position: jsonOf,
  objects: (value) => {
    if (Object.keys(value).length > OBJECTS_MAX) {
      throw new ValidationError([{ path: 'objects', code: 'too_many' }]);
    }
    return jsonOf(value);
  },
  estimate: jsonOf,
  outcome: (value) => jsonOf(outcomeOf(value)),
};

export async function saveDocument(
  tx: TenantWriteTx,
  { projectId, sourceId }: DocumentAt,
  change: DocumentChange,
): Promise<void> {
  const params: unknown[] = [tx.tenantId, sourceId, projectId];
  const sets = (Object.keys(COLUMNS) as (keyof DocumentChange)[]).flatMap((column) => {
    const value = change[column];
    if (value === undefined) return [];
    const json = COLUMNS[column] as (value: unknown) => string;
    params.push(value === null ? null : json(value));
    return [`${column} = $${params.length}::jsonb`];
  });
  if (sets.length === 0) return;
  const saved = await tx.query(
    `update tenant.intake_documents set ${sets.join(', ')}
      where tenant_id = $1::uuid and source_id = $2::uuid and project_id = $3::uuid returning 1`,
    params,
  );
  if (saved.length === 0) throw new NotFoundError();
}

/**
 * Stores the state that follows the one of number `stateNo` and answers its number; null, and
 * nothing is stored, when another state came in between.
 */
export async function saveDocumentState(
  tx: TenantWriteTx,
  { projectId, sourceId }: DocumentAt,
  state: ExtractState,
  stateNo: number,
): Promise<number | null> {
  const json = boundedJson('state', state, LIMITS.stateBytes);
  const [saved] = await tx.query<{ no: number }>(
    `update tenant.intake_documents set state = $4::jsonb, state_no = state_no + 1
      where tenant_id = $1::uuid and source_id = $2::uuid and project_id = $3::uuid
        and state_no = $5::int
      returning state_no as no`,
    [tx.tenantId, sourceId, projectId, json, stateNo],
  );
  if (saved) return saved.no;
  if (await documentOf(tx, { projectId, sourceId })) return null;
  throw new NotFoundError();
}

/** Notes who agreed to which reading, now; the confirmation before it is replaced. */
export async function confirmDocument(
  tx: TenantWriteTx,
  { projectId, sourceId }: DocumentAt,
  userId: string,
  confirmed: Confirmed,
): Promise<void> {
  const noted = await tx.query(
    `update tenant.intake_documents
        set confirmed_by = $4::uuid, confirmed_at = now(), confirmed = $5::jsonb
      where tenant_id = $1::uuid and source_id = $2::uuid and project_id = $3::uuid returning 1`,
    [tx.tenantId, sourceId, projectId, userId, jsonOf(confirmed)],
  );
  if (noted.length === 0) throw new NotFoundError();
}

/** Deletes one document with its parts, or without `at` every one of the workspace. */
export async function deleteDocuments(tx: TenantWriteTx, at?: DocumentAt): Promise<void> {
  for (const table of ['intake_document_parts', 'intake_documents']) {
    await tx.query(
      `delete from tenant.${table}
        where tenant_id = $1::uuid
          ${at ? 'and source_id = $2::uuid and project_id = $3::uuid' : ''}`,
      at ? [tx.tenantId, at.sourceId, at.projectId] : [tx.tenantId],
    );
  }
}

// ---------- reading ----------

type Tx = SqlRunner & { tenantId: string };

/** The row as `to_jsonb` gives it. */
interface DocumentRow extends JsonObject {
  source_id: string;
  project_id: string;
  sha256: string;
  confirmed_by: string | null;
  confirmed_at: string | null;
  state_no: number;
  created_at: string;
}

function documentIn(row: DocumentRow): StoredDocument {
  const json = row as unknown as Pick<
    StoredDocument,
    'format' | 'resume' | 'position' | 'objects' | 'estimate' | 'state' | 'outcome'
  > & { confirmed: Confirmed | null };
  const { confirmed_by: by, confirmed_at: at } = row;
  return {
    projectId: row.project_id,
    sourceId: row.source_id,
    sha256: row.sha256,
    format: json.format,
    resume: json.resume,
    position: json.position,
    objects: json.objects,
    estimate: json.estimate,
    confirmation:
      json.confirmed && by !== null && at !== null
        ? { ...json.confirmed, by, at: new Date(at) }
        : null,
    state: json.state,
    stateNo: row.state_no,
    outcome: json.outcome,
    createdAt: new Date(row.created_at),
  };
}

const DOCUMENT = `select to_jsonb(d) as document from tenant.intake_documents d
  where d.tenant_id = $1::uuid and d.source_id = $2::uuid and d.project_id = $3::uuid`;

/** The document without its parts; null when the source has none. */
export async function documentOf(
  tx: Tx,
  { projectId, sourceId }: DocumentAt,
): Promise<StoredDocument | null> {
  const [row] = await tx.query<Row & { document: DocumentRow }>(DOCUMENT, [
    tx.tenantId,
    sourceId,
    projectId,
  ]);
  return row ? documentIn(row.document) : null;
}

/**
 * The document with its parts in order, up to 5,000,000 characters. One statement, so that the parts
 * are always those of this document, whatever is deleted or begun anew meanwhile.
 */
export async function documentWithParts(
  tx: Tx,
  { projectId, sourceId }: DocumentAt,
): Promise<{ document: StoredDocument; parts: DocumentPart[] } | null> {
  const [first, ...rest] = await tx.query<Row & DocumentPart & { document: DocumentRow | null }>(
    `select 0 as part_no, d.document, null::jsonb as pages, null::jsonb as lines,
            null::jsonb as tables, null::jsonb as notices
       from (${DOCUMENT}) d
     union all
     select part_no, null, pages, lines, tables, notices from tenant.intake_document_parts
      where tenant_id = $1::uuid and source_id = $2::uuid and project_id = $3::uuid
      order by part_no`,
    [tx.tenantId, sourceId, projectId],
  );
  if (!first?.document) return null;
  return {
    document: documentIn(first.document),
    parts: rest.map(({ pages, lines, tables, notices }) => ({ pages, lines, tables, notices })),
  };
}

/** A part without its lines: only how many, the number of the last one and their characters. */
export type PartSoFar = Omit<DocumentPart, 'lines'> & {
  lines: number;
  lastLine: number;
  chars: number;
};

/** The document with what is written of it so far, in one statement for the same reason. */
export async function documentSoFar(
  tx: Tx,
  { projectId, sourceId }: DocumentAt,
): Promise<{ document: StoredDocument; parts: PartSoFar[] } | null> {
  const [first, ...rest] = await tx.query<Row & PartSoFar & { document: DocumentRow | null }>(
    `select 0 as part_no, d.document, null::jsonb as pages, null::jsonb as tables,
            null::jsonb as notices, 0 as lines, 0 as "lastLine", 0::float8 as chars
       from (${DOCUMENT}) d
     union all
     select part_no, null, pages, tables, notices, jsonb_array_length(lines),
            coalesce((lines->-1->>'line')::int, 0),
            (select coalesce(sum(length(l->>'text')), 0)::float8 from jsonb_array_elements(lines) l)
       from tenant.intake_document_parts
      where tenant_id = $1::uuid and source_id = $2::uuid and project_id = $3::uuid
      order by part_no`,
    [tx.tenantId, sourceId, projectId],
  );
  if (!first?.document) return null;
  return {
    document: documentIn(first.document),
    parts: rest.map(
      ({ pages, tables, notices, lines, lastLine, chars }): PartSoFar => ({
        pages,
        tables,
        notices,
        lines,
        lastLine,
        chars,
      }),
    ),
  };
}

/** The document itself and how many parts it has: what another writer cannot leave as it was. */
export async function documentMark(
  tx: Tx,
  at: DocumentAt,
): Promise<{ document: StoredDocument | null; parts: number }> {
  const document = await documentOf(tx, at);
  const [row] = await tx.query<{ parts: number }>(
    `select count(*)::int as parts from tenant.intake_document_parts
      where tenant_id = $1::uuid and source_id = $2::uuid and project_id = $3::uuid`,
    [tx.tenantId, at.sourceId, at.projectId],
  );
  return { document, parts: row?.parts ?? 0 };
}

/** The numbers of the tables that the documents of the project's sources but `sourceId` fill. */
export const documentTables = async (
  tx: Tx,
  { projectId, sourceId }: DocumentAt,
): Promise<number[]> =>
  (
    await tx.query<{ no: number }>(
      `select (o.value->>'objectNo')::int as no
         from tenant.intake_documents d cross join lateral jsonb_each(d.objects) o
        where d.tenant_id = $1::uuid and d.project_id = $2::uuid and d.source_id <> $3::uuid`,
      [tx.tenantId, projectId, sourceId],
    )
  ).map(({ no }) => no);
