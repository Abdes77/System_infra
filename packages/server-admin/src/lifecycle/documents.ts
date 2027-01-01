// The posted financial documents of a tenant that is deleted (track T15D, step S5a; the law makes the
// customer keep them, docs/REQUIREMENTS.md section 9). Before anything of the tenant is removed, every
// posted and reversed document stands in the ops store, readable without the app, or the deletion
// ends `failed` with nothing removed. `delete.ts` calls three functions of this file:
//   keepDocuments       the phase `documents`: writes the files, resumable after any stop;
//   documentsUnchanged  inside the transaction that ends the tenant's writes: whether the database still
//                       holds exactly what was written. A no undoes the closing, and the documents are
//                       written once more as a whole (DOCUMENT_PASSES in all);
//   countPosted         how many there are, for the question `tenants.delete` asks staff.
//
// The tables come from the registry of the typed tables alone (`TYPED_TABLES` of `@erp/records`): a
// table with `document`, and its children by `parent`. A new document table is kept without a line here;
// it needs the index of migration 1518 on its own table. A draft and its lines are no document that has to
// be kept, and are not written.
//
// Two kinds of files, each per table and UTC month of `posted_at`, in the order (posted_at, id), named
// `<YYYY-MM>-<table>-deletion-<operation>[-pass<n>][-p<n>]`:
//   documentfiles  `.tar.gz`: the stored files (`tenant.document_renders`), an entry
//                  `<document id>/<kind of file>.<pdf|xml|bin>` each, its size and SHA-256 compared with the row
//                  before it is written. Its `rows` is the number of files in it. The files go first, so
//                  a document is written after its files were found whole.
//   documents      `.jsonl.gz`: first one line about the file itself, not counted in `rows` (`headOf`: the
//                  tenant's companies, and what the fields are called, as a value in `extra` is keyed by the
//                  field's id), then one line per document (`DocumentSource.line`): the row whole, the rows
//                  of its child tables whole but the removed ones, and which files it has.
// A file that has reached DOCUMENT_FILE_BYTES goes on in `-p2`, `-p3`, for a finished file is read back whole.
//
// The years count from the end of the year after the one of the posting (`countedFrom`): the law counts
// from the end of the financial year, which ends in the year after the posting at the latest.
//
// A file that is not in the object store, or is not the one that was stored, ends the deletion
// (`document_file_missing`, `document_file_altered`), as do stored files without an object store
// (`no_file_store`); the ids of the documents, never a value of them, stand in its progress. A store that does not
// answer throws: the tick tries again. A finished file that is not what the cursor counted, or not what the
// registry says, ends the deletion too (`documents_incomplete`): the last look compares the database
// with the cursor, so the files have to be those of the cursor. One case is no loss: an earlier deletion of
// the tenant ended its writes with everything written, and failed later. Its files are in that one's bundles, which the certificate
// names too, so a missing file made before that line becomes the entry `<document id>/<kind>.earlier.json`.
//
// A file that is lost for good (step S5b): the writing stops at the first missing or altered file, and the phase
// looks through all stored files of the posted documents instead (`lookAtAll`; nothing is written, given up or
// removed), so that staff hear once how many are missing and how many altered. They ask for the deletion with
// `acceptLostFiles`: a reason and that number. For that request alone, and for no more files than that (one
// more, and it looks again and ends with the new numbers), a missing file becomes the entry `<document id>/<kind>.missing.json`, and an altered one is
// kept with the bytes it has now, `<kind>.altered.json` beside it: what the row says of the file, what was found,
// and the reason. Each still counts as one file of the pass, so the last look compares as ever; how many
// were given up (`lost`) stands in the progress and with each bundle in the certificate. It covers nothing
// else: a store that does not answer, `no_file_store` and `documents_incomplete` stop as without it. A
// deletion that staff took over with another word, or with none, writes its documents anew (`underNewWord`).
import { createHash } from 'node:crypto';
import { authDb, getTenantDb, type TenantReadTx } from '@erp/db';
import { countPostedDocuments } from '@erp/records';
import { TYPED_TABLES, type TypedTableDef } from '@erp/records/model';
import { objectStore } from '@erp/server/adapters';
import { publishedObjects } from '../restore/roles.ts';
import { type LostFilesAccepted, removalBegunSql } from './operations.ts';
import { BUNDLE_KIND, type OpsStore } from './ops-store.ts';
import {
  correctExpiry,
  expiresAfter,
  IDENT,
  leaveRetainedFile,
  monthOf,
  newRetainedFile,
  type RetainedFile,
  type RetainedFileCursor,
  RetainedMismatchError,
  type RetainedPosition,
  type RetainedRow,
  writeRetainedFile,
} from './retained.ts';
import { tarEnd, tarEntryPieces } from './tar.ts';

/** Documents of a page. */
export const DOCUMENT_PAGE = 20;
/** The stored files of a page end after this many bytes; one document's are never split. */
export const DOCUMENT_PAGE_BYTES = 16 * 1024 * 1024;
/** The size at which a file goes on in a next part. */
export const DOCUMENT_FILE_BYTES = 256 * 1024 * 1024;
/** How often the documents are written as a whole before the deletion fails. */
export const DOCUMENT_PASSES = 3;
/** The document ids an operation's progress names at most. */
const NAMED_MAX = 20;

/** The deletion failed: the database never held what had just been written. */
export const DOCUMENTS_INCOMPLETE = 'documents_incomplete';
export const DOCUMENT_FILE_MISSING = 'document_file_missing';
export const DOCUMENT_FILE_ALTERED = 'document_file_altered';
export const NO_FILE_STORE = 'no_file_store';
type DocumentsProblem =
  | typeof DOCUMENTS_INCOMPLETE
  | typeof DOCUMENT_FILE_MISSING
  | typeof DOCUMENT_FILE_ALTERED
  | typeof NO_FILE_STORE;

/** The documents of one table: how many, and the sum of their versions, which every change raises. */
interface KeptTable {
  documents: number;
  versions: number;
}

/** Where the phase stands: plain JSON, kept in the deletion's cursor. */
export interface DocumentsCursor {
  /** Which writing of the whole this is, from 1. */
  pass: number;
  step: 'files' | 'documents' | 'done';
  /** The index of the document table being read. */
  table: number;
  /** The last document in a finished file. */
  after: RetainedPosition | null;
  /** The month and the part of the last file begun. */
  month: string | null;
  part: number;
  file: RetainedFileCursor | null;
  /** What this pass wrote. */
  files: number;
  tables: Record<string, KeptTable>;
  /** Of `files`, those that are not what was stored, of the pass and of the file being written. */
  lost?: number;
  fileLost?: number;
  /** By whose word they were given up. */
  accepted?: LostFilesAccepted | null;
  /** The look through all stored files, from the first that may not be given up on. */
  look?: FilesLook | null;
  /** Why the deletion failed, and which documents it is about; of a lost file also what the look found. */
  problem?: { code: DocumentsProblem; documents: string[]; files?: FilesFound };
}

/** What a look through the stored files found. */
interface FilesFound {
  missing: number;
  altered: number;
  /** How many it looked for: all of the posted documents, without those an earlier deletion has kept. */
  inAll: number;
}

interface FilesLook extends FilesFound {
  code: typeof DOCUMENT_FILE_MISSING | typeof DOCUMENT_FILE_ALTERED;
  /** The word it began under; another request begins anew. */
  accepted: LostFilesAccepted | null;
  /** The index of the document table and the last document looked at. */
  table: number;
  after: RetainedPosition | null;
  /** The first documents with such a file. */
  documents: string[];
}

export const newDocuments = (pass = 1): DocumentsCursor => ({
  pass,
  step: 'files',
  table: 0,
  after: null,
  month: null,
  part: 1,
  file: null,
  files: 0,
  tables: {},
  lost: 0,
  fileLost: 0,
  accepted: null,
  look: null,
});

/** Counts and ids of the phase for the operation's progress: no value of a document. */
export function documentsProgress(c: DocumentsCursor | null): Record<string, unknown> {
  if (!c) return {};
  let documents = 0;
  for (const t of Object.values(c.tables)) documents += t.documents;
  if (documents === 0 && c.files === 0 && !c.problem && !c.look) return {};
  const lost = c.lost ?? 0;
  const found = c.problem?.files;
  return {
    documentsKept: documents,
    documentFilesKept: c.files - lost,
    ...(lost > 0 ? { documentFilesLost: lost } : {}),
    ...(c.pass > 1 ? { documentsPass: c.pass } : {}),
    ...(c.look ? { documentFilesLookedAt: c.look.inAll } : {}),
    ...(c.problem ? { documentsProblem: c.problem.code, documentIds: c.problem.documents } : {}),
    ...(found
      ? {
          documentFilesMissing: found.missing,
          documentFilesAltered: found.altered,
          documentFilesInAll: found.inAll,
        }
      : {}),
  };
}

// ---------- the tables ----------

interface DocumentSource {
  table: string;
  children: readonly TypedTableDef[];
  /** `tenant."<table>"`. */
  relation: string;
  /** The JSON of document `d`, in SQL. */
  line: string;
}

/** The name in its bundle of the stored file `r`, a row of `tenant.document_renders`, in SQL. */
const ENTRY_SQL = `r.document_id::text || '/' || r.kind || case r.content_type
  when 'application/pdf' then '.pdf' when 'application/xml' then '.xml' when 'text/xml' then '.xml'
  else '.bin' end`;

const named = (name: string): string => {
  if (!IDENT.test(name)) throw new TypeError(`documents: "${name}" is no name`);
  return name;
};

/** The document tables of a registry with their children. */
export function documentSources(tables: readonly TypedTableDef[]): DocumentSource[] {
  return tables
    .filter((t) => t.document)
    .map(({ table }) => {
      const children = tables.filter((t) => t.parent?.table === table);
      const rows = children.map((child) => {
        const order = Object.hasOwn(child.columns, 'position') ? 'c."position", c.id' : 'c.id';
        return `'${named(child.table)}', (select coalesce(jsonb_agg(to_jsonb(c) order by ${order}), '[]')
           from tenant."${child.table}" c
          where c.tenant_id = d.tenant_id and c."${named(child.parent?.column ?? '')}" = d.id
            and c.deleted_at is null)`;
      });
      return {
        table: named(table),
        children,
        relation: `tenant."${table}"`,
        line: `jsonb_build_object('document', to_jsonb(d),
          'children', jsonb_build_object(${rows.join(', ')}),
          'files', (select coalesce(jsonb_agg(jsonb_build_object('kind', r.kind,
                      'fileName', f.name, 'contentType', r.content_type, 'bytes', r.bytes,
                      'sha256', r.sha256, 'entry', ${ENTRY_SQL}) order by r.kind), '[]')
             from tenant.document_renders r
             left join tenant.file_objects f on f.tenant_id = r.tenant_id and f.id = r.file_id
            where r.tenant_id = d.tenant_id and r.document_id = d.id))`,
      };
    });
}

const SOURCES: readonly DocumentSource[] = documentSources(TYPED_TABLES);

/** How many posted and reversed documents the tenant has; throws without a clear answer. */
export async function countPosted(tenantId: string): Promise<number> {
  const n: unknown = await getTenantDb(tenantId, 'admin').read(countPostedDocuments);
  if (!Number.isSafeInteger(n)) throw new Error('posted documents: no count');
  return n as number;
}

// ---------- reading ----------

type Period = { from: string; to: string } | null;

const HAS_FILES = `exists (select 1 from tenant.document_renders r
  where r.tenant_id = d.tenant_id and r.document_id = d.id)`;

/**
 * Reads of the next `limit` posted documents of `source` (as `d`, in (posted_at, id) order, after
 * `after`, of one month with `period`) what `columns` names, `join` adding rows to each. With the
 * step `files` only documents that have a stored file.
 */
async function readDocuments<T extends Record<string, unknown>>(
  tenantId: string,
  source: DocumentSource,
  step: DocumentsCursor['step'],
  period: Period,
  after: RetainedPosition | null,
  limit: number,
  columns: string,
  join = '',
): Promise<(T & { at: string; id: string })[]> {
  return getTenantDb(tenantId, 'admin').read(async (tx) => {
    // `to_jsonb` writes times in the session's zone: UTC, as every time is stored.
    await tx.query(`select set_config('TimeZone', 'UTC', true)`);
    return tx.query<T & { at: string; id: string }>(
      `select to_char(d.posted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at,
              d.id::text as id, ${columns}
         from (select * from ${source.relation} d
                where d.tenant_id = $1::uuid and d.status <> 'draft'
                  and ($2::timestamptz is null or d.posted_at >= $2::timestamptz)
                  and ($3::timestamptz is null or d.posted_at < $3::timestamptz)
                  and ($4::timestamptz is null or (d.posted_at, d.id) > ($4::timestamptz, $5::uuid))
                  ${step === 'files' ? `and ${HAS_FILES}` : ''}
                order by d.posted_at, d.id limit $6) d
         ${join}
        order by d.posted_at, d.id${join ? ', r.kind' : ''}`,
      [
        tenantId,
        period?.from ?? null,
        period?.to ?? null,
        after?.at ?? null,
        after?.id ?? null,
        limit,
      ],
    );
  });
}

/**
 * The first line of a `documents` file. The labels are those of the published configuration; null
 * when its format cannot be read or its tables are not there, which stops no deletion. Any other failure
 * (the database, a template version that is gone) throws like the rest of the phase.
 */
async function headOf(tenantId: string, source: DocumentSource): Promise<Uint8Array> {
  const db = getTenantDb(tenantId, 'admin');
  const [row] = await db.read(async (tx) => {
    await tx.query(`select set_config('TimeZone', 'UTC', true)`);
    return tx.query<{ entities: string }>(
      `select coalesce(jsonb_agg(to_jsonb(e) order by e.id), '[]')::text as entities
         from tenant.legal_entities e where e.tenant_id = $1::uuid`,
      [tenantId],
    );
  });
  const published = await publishedObjects(db);
  const tables = [source.table, ...source.children.map((t) => t.table)];
  const types = published?.objects.flatMap((type) =>
    type.kind === 'record_type' && tables.includes(type.body.table ?? '')
      ? [
          {
            id: type.id,
            key: type.key,
            table: type.body.table,
            name: type.body.name,
            fields: published.objects.flatMap((f) =>
              f.kind === 'field' && f.body.typeId === type.id
                ? [
                    {
                      id: f.id,
                      key: f.key,
                      type: f.body.type,
                      name: f.body.name,
                      ...(f.body.column ? { column: f.body.column } : {}),
                      ...(f.body.options ? { options: f.body.options } : {}),
                    },
                  ]
                : [],
            ),
          },
        ]
      : [],
  );
  const about = JSON.stringify({ format: 'posted-documents', version: 1, table: source.table });
  // The companies as the database wrote them: no number goes through JavaScript.
  return Buffer.from(
    `${about.slice(0, -1)},"types":${JSON.stringify(types ?? null)},"legalEntities":${row?.entities ?? '[]'}}\n`,
    'utf8',
  );
}

/** A stored file as its row says it is. */
type RenderRow = {
  kind: string;
  entry: string;
  file_id: string;
  content_type: string;
  bytes: number;
  sha256: string;
  made: number;
};
type Render = RenderRow & RetainedPosition;

/**
 * The last line of an earlier deletion of the tenant that failed after everything was written and compared:
 * the mark alone comes before that last look, `filesRemoved` after it and before the first object goes.
 */
interface EarlierLine {
  operationId: string;
  at: number;
  /** The files that it, and any before it, gave up: their bundles say of each what was found. */
  lost: number;
}

async function earlierLine(tenantId: string, operationId: string): Promise<EarlierLine | null> {
  const [row] = await authDb('admin').query<{ id: string; at: string; lost: number }>(
    `select o.id::text as id, o.cursor->>'removalStartedAt' as at,
            (sum(coalesce((o.cursor->'documents'->>'lost')::int, 0)) over ())::int as lost
       from platform.tenant_operations o
      where o.tenant_id = $1::uuid and o.id <> $2::uuid and o.state = 'failed'
        and ${removalBegunSql('o')} and o.cursor->'documents'->>'step' = 'done'
        and o.cursor->>'removalStartedAt' is not null and o.cursor->>'filesRemoved' is not null
      order by 2 desc limit 1`,
    [tenantId, operationId],
  );
  return row ? { operationId: row.id, at: Date.parse(row.at), lost: Number(row.lost) } : null;
}

/** Stops the phase for good: `run` of `delete.ts` ends the deletion with its code. */
class DocumentsStop extends Error {
  constructor(
    readonly code: DocumentsProblem,
    readonly documents: string[],
  ) {
    super(code);
  }
}

/** A stored file that may not be given up: `keepDocuments` looks through all of them before it ends. */
class FaultyFile extends Error {
  constructor(readonly code: FilesLook['code']) {
    super(code);
  }
}

type Earlier = () => Promise<EarlierLine | null>;

/**
 * The next stored files of `source` after `after`, of one month with `period`: whole documents only, for
 * the position is the document's.
 */
async function readRenders(
  { tenantId, options = {} }: KeepDocumentsInput,
  source: DocumentSource,
  period: Period,
  after: RetainedPosition | null,
): Promise<Render[]> {
  const rows = await readDocuments<RenderRow>(
    tenantId,
    source,
    'files',
    period,
    after,
    options.page ?? DOCUMENT_PAGE,
    `r.kind, ${ENTRY_SQL} as entry, r.file_id::text as file_id, r.content_type, r.bytes, r.sha256,
     floor(extract(epoch from r.created_at) * 1000)::float8 as made`,
    'join tenant.document_renders r on r.tenant_id = $1::uuid and r.document_id = d.id',
  );
  let bytes = 0;
  const end = rows.findIndex((r, i) => {
    if (bytes >= (options.pageBytes ?? DOCUMENT_PAGE_BYTES) && r.id !== rows[i - 1]?.id)
      return true;
    bytes += Number(r.bytes);
    return false;
  });
  return end < 0 ? rows : rows.slice(0, end);
}

interface Look {
  is: 'whole' | 'altered' | 'missing' | 'earlier';
  data: Uint8Array | null;
  stored: { bytes: number; sha256: string };
  found?: { bytes: number; sha256: string };
  /** `earlier`: the deletion that has it in its bundle. */
  before?: EarlierLine;
}

/** Reads the stored file `r` whole and compares it with its row. A store without an answer throws. */
async function lookAt(tenantId: string, r: Render, earlier: Earlier): Promise<Look> {
  const objects = objectStore();
  if (!objects) throw new DocumentsStop(NO_FILE_STORE, [r.id]);
  const stored = { bytes: Number(r.bytes), sha256: r.sha256 };
  const data = await objects.read({ tenantId, fileId: r.file_id });
  if (!data) {
    // Asked before anything is given up: an earlier deletion may have the file, and removed it after that.
    const before = await earlier();
    return before && Number(r.made) < before.at
      ? { is: 'earlier', data, stored, before }
      : { is: 'missing', data, stored };
  }
  const found = {
    bytes: data.byteLength,
    sha256: createHash('sha256').update(data).digest('hex'),
  };
  const whole = found.bytes === stored.bytes && found.sha256 === stored.sha256;
  return { is: whole ? 'whole' : 'altered', data, stored, found };
}

/**
 * The tar entries of `rows`; outside any transaction, for each file is read from the store whole. `lost`: how
 * many of them are not what was stored; `accepted` allows `left` of them.
 */
async function entriesOf(
  tenantId: string,
  rows: readonly Render[],
  accepted: LostFilesAccepted | null,
  left: number,
  earlier: Earlier,
): Promise<{ entries: RetainedRow[]; lost: number }> {
  const out: RetainedRow[] = [];
  let lost = 0;
  for (const r of rows) {
    const add = (name: string, data: Uint8Array) =>
      out.push({
        line: '',
        at: r.at,
        id: r.id,
        pieces: tarEntryPieces(name, [data], Math.floor(Number(r.made) / 1000)),
      });
    const note = (what: 'earlier' | 'missing' | 'altered', says: Record<string, unknown>) =>
      add(
        `${r.id}/${r.kind}.${what}.json`,
        Buffer.from(
          `${JSON.stringify({ entry: r.entry, contentType: r.content_type, ...says })}\n`,
        ),
      );
    const { is, data, stored, found, before } = await lookAt(tenantId, r, earlier);
    if (data) add(r.entry, data);
    if (is === 'earlier') {
      note('earlier', {
        operation: before?.operationId,
        ...stored,
        ...(before?.lost ? { lost: before.lost } : {}),
      });
    } else if (is !== 'whole') {
      if (!accepted || lost >= left) {
        throw new FaultyFile(is === 'missing' ? DOCUMENT_FILE_MISSING : DOCUMENT_FILE_ALTERED);
      }
      lost += 1;
      note(is, { expected: stored, ...(found ? { found } : {}), reason: accepted.reason });
    }
  }
  return { entries: out, lost };
}

// ---------- the phase ----------

/** Test seams; every one defaults to the real thing. */
export interface DocumentsOptions {
  /** Documents of a page; default DOCUMENT_PAGE. */
  page?: number;
  /** Bytes of the stored files of a page; default DOCUMENT_PAGE_BYTES. */
  pageBytes?: number;
  /** The size at which a file goes on in a next part; default DOCUMENT_FILE_BYTES. */
  fileBytes?: number;
}

export interface KeepDocumentsInput {
  store: OpsStore;
  tenantId: string;
  operationId: string;
  /** The years the tenant's retained files are kept. */
  years: number;
  /** Changed in place. */
  cursor: DocumentsCursor;
  /** What staff said of files that are lost for good, with the request this deletion runs for; absent: nothing. */
  accepted?: LostFilesAccepted | null;
  room(): boolean;
  save(): Promise<void>;
  /**
   * A file that is finished and registered, before the save that lets the cursor forget it; `lost`: how many
   * of the stored files in it are not what was stored.
   */
  registered(file: RetainedFile, lost: number): void;
  options?: DocumentsOptions;
}

/** From when the years of a document posted at `iso` count: the end of the year after it. */
export const countedFrom = (iso: string): string =>
  new Date(Date.UTC(new Date(iso).getUTCFullYear() + 2, 0, 1)).toISOString();

/** Writes the file `cursor.file`, or what of it this slice has room for; true when it is finished. */
async function writeFile(
  input: KeepDocumentsInput,
  source: DocumentSource,
  file: RetainedFileCursor,
  earlier: Earlier,
): Promise<boolean> {
  const { cursor: c, tenantId, options = {} } = input;
  const files = c.step === 'files';
  const period = { from: file.periodFrom, to: file.periodTo };
  const page = options.page ?? DOCUMENT_PAGE;
  // What the page being written adds; counted with the save that keeps its position.
  let adds = { files: 0, lost: 0, documents: 0, versions: 0 };

  const readFiles = async (after: RetainedPosition | null): Promise<RetainedRow[]> => {
    const taken = await readRenders(input, source, period, after);
    const accepted = input.accepted ?? null;
    const left = (accepted?.files ?? 0) - (c.lost ?? 0);
    const { entries, lost } = await entriesOf(tenantId, taken, accepted, left, earlier);
    adds = { files: taken.length, lost, documents: 0, versions: 0 };
    return entries;
  };
  const readLines = async (after: RetainedPosition | null): Promise<RetainedRow[]> => {
    const rows = await readDocuments<{ line: string; version: number }>(
      tenantId,
      source,
      'documents',
      period,
      after,
      page,
      `(${source.line})::text as line, d.version`,
    );
    const versions = rows.reduce((sum, r) => sum + Number(r.version), 0);
    adds = { files: 0, lost: 0, documents: rows.length, versions };
    return rows;
  };

  /** The file is finished and is not the one that was written: staff ask again, under a new name. */
  const notWhole = () => {
    c.file = null;
    return new DocumentsStop(DOCUMENTS_INCOMPLETE, []);
  };
  const answer = await writeRetainedFile({
    store: input.store,
    tenantId,
    file,
    room: input.room,
    maxBytes: options.fileBytes ?? DOCUMENT_FILE_BYTES,
    ...(files
      ? { readPage: readFiles, tail: tarEnd }
      : { readPage: readLines, head: () => headOf(tenantId, source) }),
    save: async (next) => {
      c.file = next;
      c.files += adds.files;
      if (adds.lost > 0) {
        c.lost = (c.lost ?? 0) + adds.lost;
        c.fileLost = (c.fileLost ?? 0) + adds.lost;
        c.accepted = input.accepted;
      }
      const kept = c.tables[source.table] ?? { documents: 0, versions: 0 };
      if (adds.documents > 0) {
        c.tables[source.table] = {
          documents: kept.documents + adds.documents,
          versions: kept.versions + adds.versions,
        };
      }
      adds = { files: 0, lost: 0, documents: 0, versions: 0 };
      await input.save();
    },
  }).catch((error: unknown) => {
    throw error instanceof RetainedMismatchError ? notWhole() : error;
  });
  if ('more' in answer) return false;
  // Its rows are the cursor's (`registerRetainedFile`); a file cut short or of another holder has other bytes.
  if (answer.done.bytes !== c.file?.writer?.bytes) throw notWhole();
  await correctExpiry(tenantId, answer.done);
  input.registered(answer.done, c.fileLost ?? 0);
  c.after = c.file.after ?? c.after;
  c.file = null;
  c.fileLost = 0;
  await input.save();
  return true;
}

/**
 * Whether what was given up, or the look under way, is of another word than `accepted`. `delete.ts` asks it
 * once more before the line, which a deletion that waited there comes to without a look at its documents.
 */
export function ofAnotherWord(
  c: DocumentsCursor,
  accepted: LostFilesAccepted | null | undefined,
): boolean {
  if (!c.lost && !c.look) return false;
  const under = c.look ? c.look.accepted : c.accepted;
  return (
    accepted?.reason !== under?.reason ||
    accepted?.files !== under?.files ||
    accepted?.by !== under?.by
  );
}

/**
 * A deletion that waited can be taken over by a later request. What was given up for an earlier one is not
 * given up for it: another word, or none, and all is written once more, under names of its own.
 */
async function underNewWord(input: KeepDocumentsInput): Promise<void> {
  const { cursor: c } = input;
  if (!ofAnotherWord(c, input.accepted)) return;
  // Nothing given up yet, only looked: the new word decides about the file it stopped at.
  c.look = null;
  if (c.lost) {
    if (c.file) await leaveRetainedFile(input.store, input.tenantId, c.file);
    Object.assign(c, newDocuments(c.pass + 1));
  }
  await input.save();
}

/**
 * Looks through every stored file of the posted documents, from where `cursor.look` stands, and ends the
 * deletion with what it found: `more` when the slice ended first. It starts at the first document, for a store
 * that lost one file may have lost those written before it too. It ends the deletion also when it finds none
 * (the file was put back meanwhile): staff ask again, and nothing goes round and round.
 */
async function lookAtAll(
  input: KeepDocumentsInput,
  look: FilesLook,
  earlier: Earlier,
): Promise<'more' | { failed: DocumentsProblem }> {
  const { cursor: c } = input;
  while (look.table < SOURCES.length) {
    if (!input.room()) return 'more';
    const rows = await readRenders(input, SOURCES[look.table] as DocumentSource, null, look.after);
    let { missing, altered, inAll } = look;
    const documents = new Set(look.documents);
    for (const r of rows) {
      if (!r.at) throw new DocumentsStop(DOCUMENTS_INCOMPLETE, [r.id]);
      const { is } = await lookAt(input.tenantId, r, earlier);
      if (is === 'earlier') continue;
      inAll += 1;
      if (is === 'whole') continue;
      if (is === 'missing') missing += 1;
      else altered += 1;
      if (documents.size < NAMED_MAX) documents.add(r.id);
    }
    const last = rows.at(-1);
    Object.assign(look, { missing, altered, inAll, documents: [...documents] });
    if (last) look.after = { at: last.at, id: last.id };
    else Object.assign(look, { table: look.table + 1, after: null });
    await input.save();
  }
  const { missing, altered, inAll, documents } = look;
  const code =
    missing > 0 ? DOCUMENT_FILE_MISSING : altered > 0 ? DOCUMENT_FILE_ALTERED : look.code;
  c.look = null;
  c.problem = { code, documents, files: { missing, altered, inAll } };
  await input.save();
  return { failed: code };
}

/**
 * Writes the posted documents of the tenant, from where `cursor` stands: `done` when all are written and
 * registered, `more` when the slice ended first, else the code the deletion fails with.
 */
export async function keepDocuments(
  input: KeepDocumentsInput,
): Promise<'done' | 'more' | { failed: DocumentsProblem }> {
  const { cursor: c, tenantId } = input;
  let found: Promise<EarlierLine | null> | undefined;
  const earlier: Earlier = () => {
    found ??= earlierLine(tenantId, input.operationId);
    return found;
  };
  await underNewWord(input);
  try {
    if (c.look) return await lookAtAll(input, c.look, earlier);
    while (c.step !== 'done') {
      if (!input.room()) return 'more';
      const source = SOURCES[c.table];
      if (!source) {
        c.step = c.step === 'files' ? 'documents' : 'done';
        Object.assign(c, { table: 0, after: null, month: null, part: 1 });
        await input.save();
        continue;
      }
      if (c.file) {
        if (!(await writeFile(input, source, c.file, earlier))) return 'more';
        continue;
      }
      const [first] = await readDocuments(tenantId, source, c.step, null, c.after, 1, '1 as one');
      if (!first) {
        Object.assign(c, { table: c.table + 1, after: null, month: null, part: 1 });
        await input.save();
        continue;
      }
      // Only the database's owner can write one without a time. It is in no month, so in no file.
      if (!first.at) throw new DocumentsStop(DOCUMENTS_INCOMPLETE, [first.id]);
      const month = monthOf(first.at);
      c.part = c.month === month.name ? c.part + 1 : 1;
      c.month = month.name;
      const from = countedFrom(first.at);
      const suffix = `${c.pass > 1 ? `-pass${c.pass}` : ''}${c.part > 1 ? `-p${c.part}` : ''}`;
      c.file = newRetainedFile({
        tenantId,
        kind: c.step === 'files' ? BUNDLE_KIND : 'documents',
        name: `${month.name}-${source.table}-deletion-${input.operationId}${suffix}`,
        source: 'deletion',
        periodFrom: month.from,
        periodTo: month.to,
        expiresAt: expiresAfter(from, input.years),
        countedFrom: from,
        after: c.after,
      });
    }
    return 'done';
  } catch (error) {
    if (error instanceof FaultyFile) {
      c.look = {
        code: error.code,
        accepted: input.accepted ?? null,
        table: 0,
        after: null,
        missing: 0,
        altered: 0,
        inAll: 0,
        documents: [],
      };
      await input.save();
      return keepDocuments(input);
    }
    if (!(error instanceof DocumentsStop)) throw error;
    c.look = null;
    c.problem = { code: error.code, documents: error.documents };
    await input.save();
    return { failed: error.code };
  }
}

/**
 * Whether the tenant's database holds exactly the documents that `kept` wrote, as they were then: every
 * table's posted and reversed documents by number and versions, and their stored files by number. (No file
 * can be stored for anything else: `storeDocumentFile` refuses it.) `tx` is the
 * transaction in which nobody can write for the tenant any more.
 */
export async function documentsUnchanged(
  tx: Pick<TenantReadTx, 'query' | 'tenantId'>,
  kept: DocumentsCursor,
): Promise<boolean> {
  if (kept.step !== 'done') return false;
  const rows = await tx.query<{ what: string; n: string; versions: string }>(
    [
      `select '' as what, count(*)::text as n, '0' as versions
         from tenant.document_renders r where r.tenant_id = $1::uuid and (${SOURCES.map(
           ({ relation }) =>
             `exists (select 1 from ${relation} d where d.tenant_id = r.tenant_id
                         and d.id = r.document_id and d.status <> 'draft')`,
         ).join(' or ')})`,
      ...SOURCES.map(
        ({ table, relation }) =>
          `select '${table}', count(*)::text, coalesce(sum(version), 0)::text
             from ${relation} where tenant_id = $1::uuid and status <> 'draft'`,
      ),
    ].join(' union all '),
    [tx.tenantId],
  );
  // A table that gave no row is no answer.
  if (rows.length !== SOURCES.length + 1) return false;
  return rows.every(({ what, n, versions }) => {
    if (what === '') return Number(n) === kept.files;
    const own = kept.tables[what] ?? { documents: 0, versions: 0 };
    return Number(n) === own.documents && Number(versions) === own.versions;
  });
}
