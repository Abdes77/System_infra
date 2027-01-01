// Writing what a source holds into staging (docs/design/part-40-core.md sections 3, 5.1 and 10;
// autobuild/SPEC.md Q40.106, Q40.115): the one way for every collector, of files, of a connected
// platform and of documents. A table is begun (`beginObject`), filled page by page (`stagePage`)
// and ended (`endObject`); only then may it be proposed, previewed and loaded.
//
// - A page is written in the caller's transaction, which also saves how far the reading has come
//   (`saveProgress`, `saveCursor`): a run that breaks off never writes a page twice or leaves one out.
// - Every function locks the project first and works only for a run that is active.
// - The columns `rows` and `bytes` of a table follow every page, so the limits of the project are
//   asked without counting its rows. `bytes` is the size of `cells` and `places` as the database
//   writes them as text.
// - A table whose rows are being emptied is `stale`, as one whose rows count no more: if the run
//   ends in between, nothing loads half a table and the sweep deletes the rest.
// - Audit entries, events and errors hold ids, numbers and counts: no cell, no name.
import { createHash } from 'node:crypto';
import { intakeLimitsOf } from '@erp/config';
import {
  type Actor,
  commitChange,
  type Json,
  type JsonObject,
  type Row,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import {
  type Cell,
  detectColumns,
  type SourceTable,
  signatureHash,
  tableSignature,
} from '@erp/intake';
import { NotFoundError } from '@erp/records';
import {
  change,
  deleteRows,
  IntakeConflictError,
  type IntakeObject,
  progressOf,
  projectChanged,
  REPLACED_SHOWN,
  type ReplacedTable,
  replacedIn,
  saveProgress,
  touchStaging,
} from './store.ts';

/** The most rows of one `stagePage`. */
export const STAGE_PAGE_ROWS = 5000;
/** The most old rows and keys one commit of `beginObject` deletes. */
export const EMPTY_ROWS = 20_000;
/** The rows `endObject` looks at to say what each column holds. */
const PROFILE_ROWS = 1000;
/** The most characters of a key and of a name, as the check of the table counts them. */
const NAME_MAX = 200;

// ---------- texts ----------

/**
 * `text` as `jsonb` takes it: without the character NUL, and with U+FFFD for a half of a surrogate
 * pair. The library types of ES2023 do not know `toWellFormed`.
 */
export const cleanText = (text: string): string =>
  (text.replaceAll('\0', '') as string & { toWellFormed(): string }).toWellFormed();

/** `value` with every text in it clean, the names of its members too. */
function cleanJson(value: Json): Json {
  if (typeof value === 'string') return cleanText(value);
  if (Array.isArray(value)) return value.map(cleanJson);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, member]) => [cleanText(name), cleanJson(member)]),
  );
}

export const cut = (text: string, length: number): string =>
  text.length <= length ? text : [...text].slice(0, length).join('');

/**
 * The key of the table called `name`: the name itself where it fits. One that is too long or loses
 * a character ends in its hash, so that two names never become one key. The key of a key is itself.
 *
 * `__proto__` too: the counts of a run are objects by these keys, and both zod and the serializer of
 * the API leave such a member out without a word, so the rows of that table would be told nowhere.
 */
function keyOf(name: string): string {
  const clean = cleanText(name);
  if (name === '') throw new ValidationError([{ path: 'name', code: 'invalid_name' }]);
  if (clean === name && cut(name, NAME_MAX) === name && name !== '__proto__') return name;
  // By its UTF-16 units: in UTF-8 every half of a surrogate pair is the same sign.
  const hash = createHash('sha256').update(Buffer.from(name, 'utf16le')).digest('hex');
  const end = ` #${hash.slice(0, 16)}`;
  return cut(clean, NAME_MAX - end.length) + end;
}

/** A name as a person sees it: clean, and as long as its column holds; the key when nothing is left. */
const shownName = (name: string, key: string): string => cut(cleanText(name), NAME_MAX) || key;

/**
 * The column names, clean; one that is empty or the same as an earlier one after that is named as
 * the readers name it (`column_<n>`, `<name>_2`). A name depends on the earlier ones only, so a
 * table that grows at its end keeps its names.
 */
function columnsOf(names: readonly string[]): string[] {
  const taken = new Set<string>();
  return names.map((name, i) => {
    const clean = cleanText(name);
    const base = clean.trim() === '' ? `column_${i + 1}` : clean;
    let unique = base;
    for (let n = 2; taken.has(unique); n++) unique = `${base}_${n}`;
    taken.add(unique);
    return unique;
  });
}

const startsWith = (columns: readonly string[], start: readonly string[]): boolean =>
  start.every((name, i) => columns[i] === name);

const refuseColumns = (): never => {
  throw new ValidationError([{ path: 'columns', code: 'columns_changed' }]);
};

// ---------- which table of the project it is ----------

interface Known {
  objectNo: number;
  key: string;
  name: string;
  signature: string;
  rows: number;
  bytes: number;
  /** Whether it comes from the very file the new table does (2), from one of the same name (1), or not (0). */
  near: number;
  /** Its columns; null where `near` is 0, when nobody asks for them. */
  columns: string[] | null;
}
/** The tables of the project, seen from a table of the file `sourceId`. */
const knownIn = (
  tx: TenantReadTx | TenantWriteTx,
  projectId: string,
  sourceId?: string,
): Promise<Known[]> =>
  tx.query<Known & Row>(
    `select o.object_no as "objectNo", o.object_key as key, o.name, o.signature, o.rows,
            o.bytes::float8 as bytes, n.near, case when n.near > 0 then o.columns end as columns
       from tenant.intake_objects o
       left join tenant.intake_sources s
         on s.tenant_id = o.tenant_id and s.project_id = o.project_id and s.id = o.source_id
       left join tenant.intake_sources mine
         on mine.tenant_id = o.tenant_id and mine.project_id = o.project_id and mine.id = $3::uuid
      cross join lateral (
        select case when s.id = mine.id then 2 when s.name = mine.name then 1 else 0 end as near) n
      where o.tenant_id = $1::uuid and o.project_id = $2::uuid`,
    [tx.tenantId, projectId, sourceId ?? null],
  );

/** Whether at least half of `old` are among `columns`, each name compared as the signature does. */
function holdsHalf(columns: readonly string[], old: readonly string[]): boolean {
  const nameOf = (column: string) => tableSignature({ columns: [column] });
  const left = new Map<string, number>();
  for (const name of columns.map(nameOf)) left.set(name, (left.get(name) ?? 0) + 1);
  let shared = 0;
  for (const name of old.map(nameOf)) {
    const n = left.get(name) ?? 0;
    if (n === 0) continue;
    left.set(name, n - 1);
    shared++;
  }
  return 2 * shared >= old.length;
}

/** Of several tables that could be `key`: from the nearest file, then that key itself, then the oldest. */
const nearest = (tables: readonly Known[], key: string): Known | undefined =>
  tables.toSorted(
    (a, b) =>
      b.near - a.near || Number(b.key === key) - Number(a.key === key) || a.objectNo - b.objectNo,
  )[0];

interface Sought {
  key: string;
  columns: readonly string[];
  signature: string;
  bySignature: boolean;
  taken: readonly string[];
}
interface Found {
  key: string;
  /** The table it replaces, with what `bySignature` found it by. */
  known: Known | undefined;
  by?: ReplacedTable['by'];
  /** Whether the key is one of `<name>_2`, `<name>_3`, given to a table whose own name was another's. */
  isNumbered: boolean;
}
/**
 * The key a table goes by in a project that holds `all`, and the table that has it already. A key
 * of `taken` is never the answer. A caller that names its keys gets its own, or the next number.
 *
 * With `bySignature` a name alone makes no two tables one. Asked in this order, among the table of
 * that name and those numbered after it:
 * 1. one with the same columns;
 * 2. one from a file of the same name, when the new table has at least half of its columns;
 * 3. for a name the project does not know, the one table with the same columns, whatever its name;
 * 4. none: a new table, under its name or the next number that is free.
 * Of several the one from the same file wins, then from a file of the same name, then the one whose
 * key is the name itself, then the oldest. So a table that was begun is found again when its reading
 * was cut before that was noted.
 */
function placeOf(all: readonly Known[], table: Sought): Found {
  const taken = new Set(table.taken.map(keyOf));
  const named = (n: number) => (n === 1 ? table.key : keyOf(`${table.key}_${n}`));
  const at = (key: string) => all.find((known) => known.key === key);
  if (!table.bySignature) {
    let n = 1;
    while (taken.has(named(n))) n++;
    return { key: named(n), known: at(named(n)), isNumbered: n > 1 };
  }

  const byKey = new Map(all.map((known) => [known.key, known]));
  const shown = new Set(all.map(({ name }) => name));
  const alike: Known[] = [];
  let free = 0;
  // Behind the first free number too: one given while a table was shown under a lower number stays
  // when that table is called otherwise. Each table keeps at most two numbers from being free. When
  // the name itself is free, the project does not know it, and nothing is numbered after it.
  for (let n = 1; free === 0 || (free > 1 && n <= 2 * all.length + 1); n++) {
    const key = named(n);
    const known = byKey.get(key);
    if (known && !taken.has(key)) alike.push(known);
    // A number is also not free while a table is shown under it.
    if (free === 0 && !known && !taken.has(key) && !(n > 1 && shown.has(key))) free = n;
  }
  const found = (known: Known, by: ReplacedTable['by'], isNumbered: boolean): Found => ({
    key: known.key,
    known,
    by,
    isNumbered,
  });
  const hasColumns = ({ signature }: Known) => signature === table.signature;
  const same = nearest(alike.filter(hasColumns), table.key);
  if (same) return found(same, 'signature', same.key !== table.key);
  const corrected = nearest(
    alike.filter(({ columns }) => columns !== null && holdsHalf(table.columns, columns)),
    table.key,
  );
  if (corrected) return found(corrected, 'file_name', corrected.key !== table.key);
  if (!at(table.key)) {
    // None when there are two.
    const [like, second] = all.filter(hasColumns);
    if (like && !second && !taken.has(like.key)) return found(like, 'signature', false);
  }
  return { key: named(free), known: undefined, isNumbered: free > 1 };
}

const signatureOf = (columns: readonly string[]): string =>
  signatureHash(tableSignature({ columns: [...columns] }));

/** A table as its reader found it. */
type FoundTable = Pick<SourceTable, 'name' | 'columns'>;

/**
 * `taken` for the table `at` of a file: the keys this collect has taken, and the names of the tables
 * that come after it in the file, which are theirs.
 */
export const takenAt = (
  tables: readonly FoundTable[],
  at: number,
  taken: readonly string[],
): string[] => [...taken, ...tables.slice(at + 1).map(({ name }) => name)];

/** The keys of the tables with these numbers. */
export const keysOf = async (
  tx: TenantReadTx | TenantWriteTx,
  projectId: string,
  objectNos: readonly number[],
): Promise<string[]> =>
  (await knownIn(tx, projectId))
    .filter(({ objectNo }) => objectNos.includes(objectNo))
    .map(({ key }) => key);

export interface Size {
  rows: number;
  bytes: number;
}

/**
 * What the project holds, and for each of `tables` what it replaces when they are begun one after
 * the other with `bySignature` and `takenAt` from the file `sourceId`: what `beginObject` will do,
 * without doing it.
 */
export async function replacedBy(
  tx: TenantReadTx | TenantWriteTx,
  projectId: string,
  tables: readonly FoundTable[],
  given: readonly string[],
  sourceId?: string,
): Promise<{ held: Size; replaced: Size[] }> {
  const all = await knownIn(tx, projectId, sourceId);
  const held = { rows: 0, bytes: 0 };
  for (const { rows, bytes } of all) {
    held.rows += rows;
    held.bytes += bytes;
  }
  const taken = [...given];
  let last = Math.max(0, ...all.map(({ objectNo }) => objectNo));
  const replaced = tables.map((table, i): Size => {
    const columns = columnsOf(table.columns);
    const signature = signatureOf(columns);
    const { key, known, isNumbered } = placeOf(all, {
      key: keyOf(table.name),
      columns,
      signature,
      bySignature: true,
      taken: takenAt(tables, i, taken),
    });
    taken.push(key);
    const now = {
      name: isNumbered ? key : shownName(table.name, keyOf(table.name)),
      columns,
      signature,
      near: sourceId === undefined ? 0 : 2,
    };
    if (!known) {
      all.push({ objectNo: ++last, key, rows: 0, bytes: 0, ...now });
      return { rows: 0, bytes: 0 };
    }
    Object.assign(known, now);
    return { rows: known.rows, bytes: known.bytes };
  });
  return { held, replaced };
}

// ---------- the table ----------

/** A table of the project as this file works with it. */
type Staged = Pick<IntakeObject, 'key' | 'name' | 'columns' | 'rows' | 'state'> & {
  objectNo: number;
};
const OBJECT = `select object_no as "objectNo", object_key as key, name, columns, rows, state
  from tenant.intake_objects where tenant_id = $1::uuid and project_id = $2::uuid`;

const objectOf = async (
  tx: TenantWriteTx,
  projectId: string,
  key: string,
): Promise<Staged | undefined> =>
  (await tx.query<Staged>(`${OBJECT} and object_key = $3`, [tx.tenantId, projectId, key]))[0];

/**
 * A number no table of the project has or had, as far as anything still names it: the ledger finds
 * a staged row by its number, and the sweep keeps rows and ledger longer than a table.
 */
async function nextObjectNo(tx: TenantWriteTx, projectId: string): Promise<number> {
  const [row] = await tx.query<{ next: number }>(
    `select 1 + greatest(0,
       (select max(object_no) from tenant.intake_objects
         where tenant_id = $1::uuid and project_id = $2::uuid),
       (select max(object_no) from tenant.intake_rows
         where tenant_id = $1::uuid and project_id = $2::uuid),
       (select max(w.object_no) from tenant.intake_writes w
          join tenant.intake_runs r on r.tenant_id = w.tenant_id and r.id = w.run_id
         where w.tenant_id = $1::uuid and r.project_id = $2::uuid)) as next`,
    [tx.tenantId, projectId],
  );
  return (row as { next: number }).next;
}

export interface BeginObject {
  projectId: string;
  /** The active run that reads. */
  runId: string;
  /** The key the caller knows the table by; without one its name. */
  objectKey?: string | undefined;
  name: string;
  columns: readonly string[];
  /**
   * For the reader of tables alone: which table it is follows from its name, its columns and the name
   * of its file (`placeOf`), so that the file of December replaces the one of November and two
   * workbooks with a `Sheet1` stay two tables. The run notes what is replaced (`Replaced`).
   */
  bySignature?: boolean | undefined;
  /**
   * The keys no answer may be, for a reader of several tables: those its collect has taken, and the
   * names of tables still to come (`takenAt`). A table whose own name is among them gets a new key.
   */
  taken?: readonly string[] | undefined;
  /** The uploaded file the table comes from. */
  sourceId?: string | undefined;
  /** Whether the rows it holds go first. Those of a `stale` table always go. */
  empty: boolean;
}

/**
 * Notes in the run that it begins a table, in the commit that begins it: a `known` one is replaced,
 * named once with the rows it had before the collect, unless the collect made it itself.
 */
async function noteBegun(
  tx: TenantWriteTx,
  run: { projectId: string; runId: string },
  objectNo: number,
  known?: ReplacedTable & { isGoingOn: boolean },
): Promise<void> {
  const progress = await progressOf(tx, run.runId);
  const save = (more: JsonObject) =>
    saveProgress(tx, { ...run, progress: { ...progress, ...more } });
  if (!known) {
    // Numbers only go up: every table from this one on is the collect's own.
    if (progress.firstNew === undefined) await save({ firstNew: objectNo });
    return;
  }
  if (objectNo >= Number(progress.firstNew ?? Number.POSITIVE_INFINITY)) return;
  const { isGoingOn, ...table } = known;
  const { tables, more } = replacedIn(progress);
  const noted = tables.find((t) => t.objectNo === objectNo);
  if (noted) {
    // Its new columns stand there already, so by now it is always found by them.
    if (isGoingOn || noted.by === table.by) return;
    noted.by = table.by;
  } else if (more.includes(objectNo)) return;
  else if (tables.length < REPLACED_SHOWN) tables.push({ objectNo, ...table });
  else more.push(objectNo);
  await save({ replaced: { tables, more } });
}

/**
 * Finds or makes a table and opens it for `stagePage`. `done: false`: more old rows are left than
 * one commit deletes, call again with the same. Use the key it answers from then on. A table that
 * keeps its rows keeps its columns too; `columns` may only name more of them at the end.
 */
export async function beginObject(
  db: TenantDb,
  actor: Actor,
  { projectId, runId, ...given }: BeginObject,
): Promise<{ objectKey: string; objectNo: number; done: boolean }> {
  const ownKey = keyOf(given.objectKey ?? given.name);
  const bySignature = given.bySignature ?? false;
  const columns = columnsOf(given.columns);
  const signature = signatureOf(columns);
  const { deleted: _, ...begun } = await commitChange(db, {
    ...change(actor, 'table.begin', 'run', runId),
    authorize: async () => {},
    apply: async (tx) => {
      await touchStaging(tx, projectId, runId);
      const at = [tx.tenantId, projectId];
      const { key, known, by, isNumbered } = placeOf(await knownIn(tx, projectId, given.sourceId), {
        key: ownKey,
        columns,
        signature,
        bySignature,
        taken: given.taken ?? [],
      });
      // Two tables of one name are shown under two; a caller that names its key names it as it likes.
      const name = bySignature && isNumbered ? key : shownName(given.name, ownKey);
      const found = await objectOf(tx, projectId, key);
      if (!found) {
        const objectNo = await nextObjectNo(tx, projectId);
        if (bySignature) await noteBegun(tx, { projectId, runId }, objectNo);
        await tx.query(
          `insert into tenant.intake_objects (tenant_id, project_id, object_no, object_key, name,
                  source_id, columns, signature, profiles, state)
           values ($1::uuid, $2::uuid, $3::int, $4, $5, $6::uuid, $7::jsonb, $8, '[]', 'staging')`,
          [...at, objectNo, key, name, given.sourceId ?? null, JSON.stringify(columns), signature],
        );
        return { objectKey: key, objectNo, done: true, deleted: 0 };
      }

      const { objectNo } = found;
      if (by) {
        const rowsBefore = found.state === 'ready' ? found.rows : 0;
        await noteBegun(tx, { projectId, runId }, objectNo, {
          table: key,
          by,
          rowsBefore,
          rowsAfter: 0,
          isGoingOn: known?.near === 2,
        });
      }
      const empties = given.empty || found.state === 'stale';
      let deleted = 0;
      if (empties) {
        const own = 't.project_id = $3::uuid and t.object_no = $4::int';
        const rows = [projectId, objectNo];
        deleted = await deleteRows(tx, 'intake_rows', own, rows, EMPTY_ROWS);
        deleted += await deleteRows(tx, 'intake_keys', own, rows, EMPTY_ROWS - deleted);
        if (deleted === EMPTY_ROWS) {
          await tx.query(
            `update tenant.intake_objects set state = 'stale'
              where tenant_id = $1::uuid and project_id = $2::uuid and object_no = $3::int`,
            [...at, objectNo],
          );
          return { objectKey: found.key, objectNo, done: false, deleted };
        }
      }
      let kept = columns;
      if (!empties && found.rows > 0 && !startsWith(columns, found.columns)) {
        // Begun again with the columns it had before it grew.
        kept = startsWith(found.columns, columns) ? found.columns : refuseColumns();
      }
      await tx.query(
        `update tenant.intake_objects
            set state = 'staging', name = $4, columns = $5::jsonb, signature = $6, level = null,
                source_id = case when $8 then $7::uuid else coalesce($7::uuid, source_id) end,
                rows = case when $8 then 0 else rows end,
                bytes = case when $8 then 0 else bytes end,
                profiles = '[]'
          where tenant_id = $1::uuid and project_id = $2::uuid and object_no = $3::int`,
        [
          ...at,
          objectNo,
          name,
          JSON.stringify(kept),
          signatureOf(kept),
          given.sourceId ?? null,
          empties,
        ],
      );
      return { objectKey: found.key, objectNo, done: true, deleted };
    },
    audit: ({ objectNo, done, deleted }) => ({ projectId, runId, objectNo, done, deleted }),
    events: () => [projectChanged(projectId)],
  });
  return begun;
}

// ---------- its rows ----------

/** Where a document says a value stands; never the value. */
export interface CellPlace {
  place: unknown;
  from: string;
  unsure?: boolean;
}

export interface StagePage {
  projectId: string;
  /** The active run that reads. */
  runId: string;
  objectKey: string;
  /** The columns read so far and the rows of this page; a row may end before the columns do. */
  table: Pick<SourceTable, 'columns' | 'rows'>;
  /**
   * The id of each row at the source, in the form of `source_key`: a row whose id is there already
   * replaces that one in its place. Null: every row is a new one (files and documents).
   */
  readIds: readonly string[] | null;
  /** When the source says each row changed: a time in ISO 8601 with its offset, or null. */
  changedAt?: readonly (string | null)[] | null | undefined;
  /** For each row null, or where its cells were read from, in their order. */
  places?: readonly (readonly (CellPlace | null)[] | null)[] | null | undefined;
  /** The workspace's resolved limits. */
  limits: Readonly<Record<string, number>>;
}

export type StagedPage =
  /** The rows and bytes the table holds now, and how many cells of the page lost a character. */
  | { rows: number; bytes: number; cleaned: number }
  /** The project would hold more than its limits allow: nothing of the page is written. */
  | { refused: 'too_many_rows' | 'too_many_bytes' };

const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d(:?\d\d)?)$/;

/** Throws when a member of the page does not fit the others: an error of the collector. */
function checkPage({ table: { columns, rows }, readIds, changedAt, places }: StagePage): void {
  const fail = (rule: string): never => {
    throw new TypeError(`stagePage: ${rule}`);
  };
  if (rows.length > STAGE_PAGE_ROWS) fail(`more than ${STAGE_PAGE_ROWS} rows`);
  for (const [name, list] of Object.entries({ readIds, changedAt, places })) {
    if (list && list.length !== rows.length) fail(`${name} has not one member for each row`);
  }
  const long = [...rows, ...(places ?? [])].some((row) => row && row.length > columns.length);
  if (long) fail('a row is longer than the columns');
  if (readIds?.some((id) => id === '' || cleanText(id) !== id)) fail('a read id is no text');
  if (changedAt?.some((at) => at !== null && !TIME.test(at))) fail('changedAt holds no time');
}

interface Line {
  cells: Cell[];
  cleaned: number;
  places: string | null;
  readId: string | null;
  changedAt: string | null;
}

/** The rows of the page as they are stored, each id once: the last row in the place of the first. */
function linesOf({ table, readIds, changedAt, places }: StagePage): Line[] {
  const lines = new Map<string | number, Line>();
  for (const [i, row] of table.rows.entries()) {
    let cleaned = 0;
    const cells = row.map((cell) => {
      if (cell === null) return null;
      const text = cleanText(cell);
      if (text !== cell) cleaned++;
      return text;
    });
    const where = places?.[i];
    const readId = readIds?.[i] ?? null;
    lines.set(readId ?? i, {
      cells,
      cleaned,
      places: where ? JSON.stringify(where) : null,
      readId,
      changedAt: changedAt?.[i] ?? null,
    });
  }
  return [...lines.values()];
}

/**
 * The bytes a row without places adds to `bytes` of its table (`SIZE`): the text of a `jsonb` is that
 * of `JSON.stringify` with a space behind each comma between two cells.
 */
export const rowBytes = (cells: readonly Cell[]): number =>
  Buffer.byteLength(JSON.stringify(cells.map((cell) => cell && cleanText(cell)))) +
  Math.max(0, cells.length - 1);

/** The bytes of a row in `bytes` of its table. */
const SIZE = 'octet_length(cells::text) + coalesce(octet_length(places::text), 0)';

/**
 * Writes one page of a table in the caller's transaction, at most `STAGE_PAGE_ROWS` rows in one
 * statement: a page has to be small enough for the limit of a transaction. The table must be
 * `staging`, else `object_ready` or `object_stale`: then it was marked out of date while it was
 * read, and has to be begun and read again.
 */
export async function stagePage(tx: TenantWriteTx, page: StagePage): Promise<StagedPage> {
  checkPage(page);
  const { projectId } = page;
  await touchStaging(tx, projectId, page.runId);
  const object = await objectOf(tx, projectId, keyOf(page.objectKey));
  if (!object) throw new NotFoundError();
  if (object.state !== 'staging') throw new IntakeConflictError(`object_${object.state}`);
  const columns = columnsOf(page.table.columns);
  if (!startsWith(columns, object.columns)) refuseColumns();

  const lines = linesOf(page);
  const own = 'tenant_id = $1::uuid and project_id = $2::uuid and object_no = $3::int';
  const at = [tx.tenantId, projectId, object.objectNo];
  const old = page.readIds
    ? await tx.query<{ readId: string; rowNo: number; size: number }>(
        `select read_id as "readId", row_no as "rowNo", ${SIZE} as size
           from tenant.intake_rows where ${own} and read_id = any($4::text[])`,
        [...at, lines.map((line) => line.readId)],
      )
    : [];
  const oldBytes = old.reduce((sum, row) => sum + row.size, 0);
  const added = lines.length - old.length;

  const [held] = await tx.query<{ rows: number; bytes: number; last: number }>(
    `select coalesce(sum(rows), 0)::float8 as rows, coalesce(sum(bytes), 0)::float8 as bytes,
            (select coalesce(max(row_no), 0) from tenant.intake_rows where ${own}) as last
       from tenant.intake_objects where tenant_id = $1::uuid and project_id = $2::uuid`,
    at,
  );
  const { rows: heldRows, bytes: heldBytes, last } = held as NonNullable<typeof held>;
  const limits = intakeLimitsOf(page.limits);
  if (heldRows + added > limits.rows) return { refused: 'too_many_rows' };

  const rowNos = new Map(old.map((row) => [row.readId, row.rowNo]));
  let next = last;
  // Measured and written in one statement, so that a page over the limit leaves nothing behind.
  const [written] = await tx.query<{ bytes: number; fits: boolean }>(
    `with given as materialized (
       select row_no, cells::jsonb as cells, places::jsonb as places, read_id,
              changed_at::timestamptz as changed_at
         from unnest($4::int[], $5::text[], $6::text[], $7::text[], $8::text[])
              as g(row_no, cells, places, read_id, changed_at)),
     size as materialized (
       select bytes, bytes <= $9::float8 as fits
         from (select coalesce(sum(${SIZE}), 0)::float8 as bytes from given) s),
     written as (
       insert into tenant.intake_rows as r
              (tenant_id, project_id, object_no, row_no, cells, places, read_id, source_changed_at)
       select $1::uuid, $2::uuid, $3::int, g.row_no, g.cells, g.places, g.read_id, g.changed_at
         from given g cross join size where size.fits
       on conflict (tenant_id, project_id, object_no, row_no) do update
         set cells = excluded.cells, places = excluded.places,
             source_changed_at = excluded.source_changed_at,
             source_key = null, outcome = null, reason = null, issues = '[]', record_id = null,
             result = null)
     select bytes, fits from size`,
    [
      ...at,
      lines.map(({ readId }) => (readId === null ? undefined : rowNos.get(readId)) ?? ++next),
      lines.map((line) => JSON.stringify(line.cells)),
      lines.map((line) => line.places),
      lines.map((line) => line.readId),
      lines.map((line) => line.changedAt),
      limits.stagedBytes - (heldBytes - oldBytes),
    ],
  );
  const { bytes, fits } = written as NonNullable<typeof written>;
  if (!fits) return { refused: 'too_many_bytes' };

  const [now] = await tx.query<{ rows: number; bytes: number }>(
    `update tenant.intake_objects
        set columns = $4::jsonb, rows = rows + $5::int, bytes = bytes + $6::bigint
      where ${own} returning rows, bytes::float8 as bytes`,
    [...at, JSON.stringify(columns), added, bytes - oldBytes],
  );
  return {
    ...(now as NonNullable<typeof now>),
    cleaned: lines.reduce((sum, line) => sum + line.cleaned, 0),
  };
}

/**
 * Ends a table in the caller's transaction: says what its columns hold and makes it `ready`. A
 * table that is not `staging` stays as it is, and the answer names its state: a `stale` one was
 * marked out of date while it was read (its rows may be gone already) and has to be read again.
 */
export async function endObject(
  tx: TenantWriteTx,
  { projectId, objectKey }: { projectId: string; objectKey: string },
): Promise<{ state: 'ready' | 'stale'; rows: number }> {
  await touchStaging(tx, projectId);
  const object = await objectOf(tx, projectId, keyOf(objectKey));
  if (!object) throw new NotFoundError();
  const { objectNo, name, columns, rows, state } = object;
  if (state !== 'staging') return { state, rows };
  const own = 'tenant_id = $1::uuid and project_id = $2::uuid and object_no = $3::int';
  const at = [tx.tenantId, projectId, objectNo];
  const first = await tx.query<{ cells: Cell[] }>(
    `select cells from tenant.intake_rows where ${own} order by row_no limit ${PROFILE_ROWS}`,
    at,
  );
  const profiles = detectColumns({ name, columns, rows: first.map((row) => row.cells) });
  await tx.query(
    `update tenant.intake_objects set state = 'ready', profiles = $4::jsonb, signature = $5
      where ${own}`,
    [...at, JSON.stringify(profiles), signatureOf(columns)],
  );
  return { state: 'ready', rows };
}

// ---------- what a connected source says about itself ----------

/** Fields, pipelines and users of the old system, its files, and the ids of rows that are gone. */
export type SourceInfoKind = 'fields' | 'pipelines' | 'users' | 'files' | 'deleted';

/**
 * Writes page `seq` of what the source says of `kind`, in place of the same page read before.
 * `object` is the key of the table it is about, or the empty text.
 */
export async function addSourceInfo(
  tx: TenantWriteTx,
  info: {
    projectId: string;
    runId: string;
    kind: SourceInfoKind;
    object: string;
    seq: number;
    items: readonly (JsonObject | string)[];
  },
): Promise<void> {
  await touchStaging(tx, info.projectId, info.runId);
  await tx.query(
    `insert into tenant.intake_source_info
            (tenant_id, project_id, kind, object, seq, items, run_id)
     values ($1::uuid, $2::uuid, $3, $4, $5::int, $6::jsonb, $7::uuid)
     on conflict (tenant_id, project_id, kind, object, seq) do update
       set items = excluded.items, run_id = excluded.run_id, created_at = now()`,
    [
      tx.tenantId,
      info.projectId,
      info.kind,
      info.object === '' ? '' : keyOf(info.object),
      info.seq,
      JSON.stringify(info.items.map(cleanJson)),
      info.runId,
    ],
  );
}
