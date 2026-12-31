// The source `airtable` (docs/design/part-40-sources.md section 4; autobuild/SPEC.md Q40.267 to
// Q40.270): every table of every base the person allowed, as tables of text cells. The connector
// (connectors/types/airtable.ts) makes the requests; the columns and cells are airtable-cells.ts;
// here is which tables there are and how one is read to its end. A base whose tables cannot be listed
// is left out and counted, so that it hides no other; only what is about the whole connection, and a
// refusal of the list of bases, ends the list. So a list with no table and only such counts is not
// "nothing to import": every base may have refused (a sign-in without the right to read schemas).
// What cannot be read whole ends with a code.
//
// The list of objects. Every page asks for its page of bases again. When that page had a next one,
// the cursor holds a hash of the ids of its bases: if they are others now, bases have moved between the
// pages and one would be missed without a word, so it is `cursor_expired`. Its last base alone does
// not tell: another one may have taken the place of one that was given.
//
// Reading. The cursor of `read` is the vendor's offset, unchanged. Without a sort or a view the order
// of records is arbitrary, so nothing here rests on an order: no place is counted and no last row
// compared, and a stopped read goes on only with the vendor's offset, whose iterator holds the order.
// An offset that is not taken any more (422 or 400) is `cursor_expired`: the object is read anew,
// from nothing; a place of our own is never made up. A record that comes twice is handed on twice,
// as is a table listed twice: the caller stores by id and by key. That an offset gives the same page twice, and
// takes another page size, is not documented. So a caller whose read was stopped after the runner
// lowered the size starts again from nothing but KEEPS `read.size`, only a fixed number of times for
// one object: at the full size it would meet the same page again.
//
// What a 403 means. Airtable answers 403, not 404, for a base or table that is gone. In `fields` and
// `read` it is `not_allowed`, "gone, or no longer yours to read", of this object only: a caller of many
// tables goes on with the next. Only `signed_out`, `connection_off`, `rate_limited` and `quota_spent`
// are about the whole connection.
//
// The pace holds for `read` only, and for each object read, not for the connection: the runner keeps
// the pages of one read `minIntervalMs` apart, so one object read at a time makes at most 2 calls a
// second: under the 5 a second per base, the 15 of all calls the terms call excessive, and the 2 a
// second a Team workspace is slowed to once its month is spent. Objects read side by side add up, and
// nothing makes the next object wait: whoever reads reads one object of a connection at a time, with
// `minIntervalMs` between two. `objects`, `fields` and `files` go through `askSource`, which neither waits nor says
// that one should, and never counts refusals: whoever asks for the next page of a list waits `maxCalls`
// times `minIntervalMs` (1 s) first, and after `rate_limited` 30 s, and counts the refusals itself. A
// month that is spent says `quota_spent` at once, in a list as in a read, and waiting does not help. Nothing paces the calls of all connections together.
// `waitMs` is never returned: Airtable names no header that says what is left of a limit.
// What lists cost: `objects` two calls for each base (a Free workspace has 1,000 calls a month);
// `files` those and, for the tables with attachments, as many calls as reading them once more.
//
// The list of files. Every attachment of every table, at most two calls a page; its place holds ids
// and offsets only. It goes through the bases as `objects` does. A table that cannot be listed is
// left out and counted, so that it hides no other. A page that is too large or does not come in time
// is asked again with half the records; a table whose offset is not taken is read again from its
// first page, so a file may be listed twice, under the same id. An id is `<base>:<table>:<record>:
// <attachment>`; the link of an attachment ends after 2 hours, so its bytes need the record again.
// Known limit: `n` counts the pages of all tables together, so a table that is read one record a page
// can use it up, and the list then ends with `bad_answer`.
//
// What changed: `full`. A formula on `LAST_MODIFIED_TIME()` could filter a read, but no page of
// Airtable says that it works inside `filterByFormula`, how exact it is or in which zone; it is blank
// for records never edited, does not move for computed fields and says nothing of deletions. A wrong
// filter loses changes without a word, and a full read costs one call for 100 records. So `since` is
// ignored, every row is given, no filter is built, and `changedAt` is always null.
import type { Json, JsonObject } from '@erp/config';
import { z } from 'zod';
import { sha256Hex } from '../../hash.ts';
import { airtableFields, airtableRow, attachmentsOf, sumNotices } from './airtable-cells.ts';
import {
  type CallOutcome,
  defineIntakeSource,
  type Outcome,
  SOURCE_LIMITS,
  type SourceContext,
  type SourceErrorCode,
  type SourceFile,
  type SourceNotice,
  type SourceObject,
} from './define.ts';

/** The most records of a page. */
const PAGE = 100;
/** The most pages of the list of objects. */
const OBJECT_PAGES = 20_000;
/** What is about the whole connection, and not about the one base that was asked for. */
const OF_THE_CONNECTION: ReadonlySet<SourceErrorCode> = new Set<SourceErrorCode>([
  'signed_out',
  'connection_off',
  'rate_limited',
  'quota_spent',
]);

// The patterns of the connector.
const BASE = /^app[A-Za-z0-9]{1,60}$/;
const OBJECT_KEY = /^(app[A-Za-z0-9]{1,60}):(tbl[A-Za-z0-9]{1,60})$/;
const OFFSET = /^[!-z|~]{1,4096}$/;

type Failure = Extract<Outcome<never>, { ok: false }>;
const failed = (code: Failure['code']): Failure => ({ ok: false, code });
const good = <T>(value: T): Outcome<T> => ({ ok: true, value });

/** What the connector hands on of a list; `empty`: the answer had no body. */
interface Rows {
  rows: JsonObject[];
  next?: string;
  empty?: true;
}
const rowsOf = (value: Record<string, Json>): Rows => value as unknown as Rows;
const textOf = (value: Json | undefined): string => (typeof value === 'string' ? value : '');

/** A used offset the vendor does not take. */
const notTaken = (status: number | undefined): boolean => status === 422 || status === 400;

/**
 * The code of a refused call that carried this offset, `null` for none. The connector reads the
 * vendor's word for a dead offset without knowing the request. Only a call with an offset can have
 * lost it: told `cursor_expired` of any other, a caller would start the same question again and again.
 */
function refusalOf({ code, status }: Extract<CallOutcome, { ok: false }>, offset: string | null) {
  if (!notTaken(status)) return failed(code);
  return failed(offset === null ? 'refused' : 'cursor_expired');
}

// ---------- our own cursors ----------

const objectsPlace = z.strictObject({
  /** Pages given so far. */
  n: z.int().min(1),
  /** The vendor's offset of this page of bases. */
  at: z.string().regex(OFFSET).nullable(),
  /** The bases of that page still to be given; `null`: all of them. */
  left: z.array(z.string().regex(BASE)).min(1).nullable(),
  /** `setOf` the bases of that page, when another page came after it. */
  page: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
});

/** Which bases a page holds, in whatever order, as a text of one length. */
const setOf = (ids: Iterable<string>): string => sha256Hex([...new Set(ids)].sort().join());

/** A cursor as it was written here; anything else is `cursor_expired`, and is read anew. */
function placeIn<T>(schema: z.ZodType<T>, cursor: string): Outcome<T> {
  try {
    const place = schema.safeParse(JSON.parse(cursor));
    if (place.success) return good(place.data);
  } catch {
    // Not JSON, so not ours.
  }
  return failed('cursor_expired');
}

/**
 * The cursor after a page of a list of our own, `given` pages having come before it. The runner
 * refuses only the place just used, so the count ends a list whose offsets take turns. The text is
 * measured as it is written: no count of ids stands in for that.
 */
function cursorAfter(place: object | null, given: number, most: number): Outcome<string | null> {
  if (place === null) return good(null);
  const n = given + 1;
  const text = JSON.stringify({ n, ...place });
  return n > most || text.length > SOURCE_LIMITS.cursorChars ? failed('bad_answer') : good(text);
}

// ---------- the source ----------

/** The notice of a base left out for this code; `unavailable` may pass, so it is told apart. */
function leftOut(code: SourceErrorCode): string {
  if (code === 'too_large') return 'base_too_large';
  return code === 'unavailable' ? 'base_unavailable' : 'base_not_readable';
}

const noticeList = (counts: ReadonlyMap<string, number>): SourceNotice[] =>
  [...counts].map(([code, count]) => ({ code, count }));

// ---------- the list of files ----------

/** The most pages of the list of files, over all tables together. */
const FILE_PAGES = 200_000;
/** Times a table is started before an offset that keeps dying leaves it out. */
const STARTS = 3;
/** The most characters of an id that the runner takes; a longer one would end the whole list. */
const ID_CHARS = 500;

const TABLE = /^tbl[A-Za-z0-9]{1,60}$/;
/** Every id `airtableFields` takes, not only `fld…`: a narrower pattern would refuse our own cursor. */
const FIELD_ID = /^[^:]{1,200}$/;

const filesPlace = z
  .strictObject({
    ...objectsPlace.shape,
    /** The bases of the page of bases still to be given; `[]`: no base comes after this one. */
    left: z.array(z.string().regex(BASE)).nullable(),
    /** The base that is being listed, and of it the tables still to come, then the current one. */
    base: z.string().regex(BASE).nullable(),
    tables: z.array(z.string().regex(TABLE)),
    table: z.string().regex(TABLE).nullable(),
    /** The attachment fields of the table; `null`: not asked yet. */
    fields: z.array(z.string().regex(FIELD_ID)).min(1).nullable(),
    /** The vendor's offset of the table. */
    row: z.string().regex(OFFSET).nullable(),
    size: z.int().min(1).max(PAGE),
    /** Times the table was started again. */
    tries: z
      .int()
      .min(0)
      .max(STARTS - 1),
  })
  // Nothing else is ever written.
  .refine(
    (p) =>
      (p.base === null) === (p.table === null) &&
      (p.table !== null || p.tables.length === 0) &&
      (p.fields === null || p.table !== null) &&
      (p.row === null || p.fields !== null) &&
      (p.base !== null || p.left === null || p.left.length > 0),
  );

type FilesPlace = Omit<z.infer<typeof filesPlace>, 'n'>;
interface FilesStep {
  items: SourceFile[];
  place: FilesPlace | null;
  notices: SourceNotice[];
}

const NO_TABLE = {
  base: null,
  tables: [],
  table: null,
  fields: null,
  row: null,
  size: PAGE,
  tries: 0,
};

/** Past the current table: the next one of the base, else the next base, else the end. */
function pastTable(place: FilesPlace): FilesPlace | null {
  const [table, ...tables] = place.tables;
  if (table !== undefined) return { ...place, ...NO_TABLE, base: place.base, table, tables };
  return place.left?.length === 0 ? null : { ...place, ...NO_TABLE };
}

/** The notice of a table left out for this code; as for a base, `unavailable` may pass. */
function tableLeftOut(code: SourceErrorCode): string {
  if (code === 'too_large') return 'table_too_large';
  return code === 'unavailable' ? 'table_unavailable' : 'table_not_readable';
}

/** The attachment fields of a table of `import_tables`; `null` when its fields are no list. */
function attachmentFields(table: JsonObject | undefined): { ids: string[]; broken: number } | null {
  const fields = table?.fields;
  if (!Array.isArray(fields)) return null;
  const ids: string[] = [];
  let broken = 0;
  for (const field of fields) {
    const { type, id } = (field ?? {}) as JsonObject;
    // A lookup of attachments is not one: its files are those of another record.
    if (type !== 'multipleAttachments') continue;
    if (typeof id === 'string' && FIELD_ID.test(id)) ids.push(id);
    else broken += 1;
  }
  return { ids, broken };
}

/**
 * The next base, asked as the list of objects asks it, so that both leave out and count the same,
 * and of its tables those with attachment fields. It gives no file.
 */
async function nextBase(ctx: SourceContext, from: FilesPlace | null): Promise<Outcome<FilesStep>> {
  let schema: JsonObject[] = [];
  const watched: SourceContext = {
    ...ctx,
    async call(operation, input) {
      const answer = await ctx.call(operation, input);
      if (operation === 'import_tables' && answer.ok) schema = rowsOf(answer.value).rows;
      return answer;
    },
  };
  const cursor =
    from === null ? null : JSON.stringify({ n: 1, at: from.at, left: from.left, page: from.page });
  const listed = await airtable.objects(watched, { cursor, params: {} });
  if (!listed.ok) return listed;

  const notices = [...(listed.value.notices ?? [])];
  const tables: string[] = [];
  let base: string | null = null;
  for (const { key } of listed.value.items) {
    const [, of = '', table = ''] = OBJECT_KEY.exec(key) ?? [];
    base = of;
    const found = attachmentFields(schema.find((row) => row.id === table));
    if (found === null) notices.push({ code: 'table_not_readable', count: 1 });
    else {
      if (found.broken > 0) notices.push({ code: 'field_broken', count: found.broken });
      if (found.ids.length > 0) tables.push(table);
    }
  }

  // Where the list of objects goes on is where the next base is.
  const after: Pick<z.infer<typeof objectsPlace>, 'at' | 'left' | 'page'> = listed.value.cursor ===
  null
    ? { at: null, left: [] }
    : JSON.parse(listed.value.cursor);
  const { at, left, page } = after;
  const bases = { at, left, ...(page !== undefined && { page }) };
  return good({
    items: [],
    place: pastTable({ ...bases, ...NO_TABLE, base, tables }),
    // By code only: a base may have 1,000 tables, and a page no more notices than that.
    notices: sumNotices(notices),
  });
}

/** One page of the current table; before its first one, the ids of its attachment fields. */
async function filesOfTable(
  ctx: SourceContext,
  place: FilesPlace,
  base: string,
  table: string,
): Promise<Outcome<FilesStep>> {
  const object = `${base}:${table}`;
  const step = (next: FilesPlace | null): Outcome<FilesStep> =>
    good({ items: [], place: next, notices: [] });
  const without = (code: string): Outcome<FilesStep> =>
    good({ items: [], place: pastTable(place), notices: [{ code, object, count: 1 }] });

  let { fields } = place;
  if (fields === null) {
    const schema = await ctx.call('import_tables', { base });
    if (!schema.ok) {
      if (OF_THE_CONNECTION.has(schema.code)) return failed(schema.code);
      return without(tableLeftOut(schema.code));
    }
    const found = rowsOf(schema.value).rows.find((row) => row.id === table);
    fields = attachmentFields(found)?.ids ?? [];
    // Gone from its base, or without the fields it had a moment ago.
    if (fields.length === 0) return without('table_not_readable');
  }

  const { row, size, tries } = place;
  const answer = await ctx.call('import_page', {
    base,
    table,
    size,
    ...(row !== null && { offset: row }),
  });
  const here = { ...place, fields };
  const smaller = () => step({ ...here, size: Math.floor(size / 2), tries: 0 });
  if (!answer.ok) {
    if (OF_THE_CONNECTION.has(answer.code)) return failed(answer.code);
    const { code, status } = answer;
    // Without a status the answer did not come.
    const heavy = code === 'too_large' || (code === 'unavailable' && status === undefined);
    if (heavy && size > 1) return smaller();
    if (row !== null && notTaken(status) && tries < STARTS - 1) {
      return step({ ...here, row: null, tries: tries + 1 });
    }
    return without(tableLeftOut(code));
  }

  const { rows, next = null, empty } = rowsOf(answer.value);
  // Never the end of a table.
  if (empty || rows.length > size || (next !== null && next === row)) {
    return without('table_not_readable');
  }
  const items: SourceFile[] = [];
  let broken = 0;
  for (const record of rows) {
    const read = airtableRow(record, []);
    if (read === null) return without('table_not_readable');
    const found = attachmentsOf(record, fields);
    broken += found.broken;
    for (const file of found.files) {
      const id = `${object}:${read.id}:${file.id}`;
      if (id.length > ID_CHARS) broken += 1;
      else items.push({ id, name: file.name, size: file.size, object, recordId: read.id });
    }
  }
  const over = items.length - SOURCE_LIMITS.pageRows;
  if (over > 0 && rows.length > 1) return smaller();

  const notices: SourceNotice[] = [];
  if (broken > 0) notices.push({ code: 'file_broken', object, count: broken });
  if (over > 0) notices.push({ code: 'files_left_out', object, count: over });
  return good({
    items: items.slice(0, SOURCE_LIMITS.pageRows),
    place: next === null ? pastTable(here) : { ...here, row: next },
    notices,
  });
}

export const airtable = defineIntakeSource({
  key: 'airtable',
  feature: 'intake.airtable',
  // Airtable's terms forbid the pasted token of the connector `airtable` without its permission, so
  // that entry has a feature key of its own (`intake.airtable_token`).
  connectors: ['airtable_signin', 'airtable'],
  kind: 'sheet',
  operations: ['import_account', 'import_bases', 'import_tables', 'import_page'],
  params: [],
  pace: { minIntervalMs: 500, pageSize: PAGE, maxCalls: 2, timeoutMs: 6_000 },

  async account(ctx) {
    const answer = await ctx.call('import_account', {});
    if (!answer.ok) return refusalOf(answer, null);
    // The e-mail address would need a scope more.
    return good({ id: textOf(answer.value.id), label: null });
  },

  /**
   * One base a page, so two calls: the page of bases again, since no name of the customer may stand
   * in a cursor (V7), and the tables of one of them.
   */
  async objects(ctx, { cursor }) {
    const place = cursor === null ? null : placeIn(objectsPlace, cursor);
    if (place !== null && !place.ok) return place;
    const { n = 0, at = null, left = null, page } = place?.value ?? {};

    const answer = await ctx.call('import_bases', at === null ? {} : { offset: at });
    if (!answer.ok) return refusalOf(answer, at);
    const { rows, next, empty } = rowsOf(answer.value);
    // The same place again would be read over and over.
    if ((empty && cursor !== null) || (next !== undefined && next === at)) {
      return failed('bad_answer');
    }
    const listed = new Map(rows.map((row) => [textOf(row.id), row]));
    // A base that left the page has pulled another one into it, which `left` does not name.
    if (page !== undefined && setOf(listed.keys()) !== page) return failed('cursor_expired');

    const counts = new Map<string, number>();
    const count = (code: string): void => {
      counts.set(code, (counts.get(code) ?? 0) + 1);
    };
    // A company can block the integration this way.
    if (cursor === null && rows.length === 0 && next === undefined) count('no_bases');

    const bases = (left ?? [...listed.keys()]).filter((id) => {
      const base = listed.get(id);
      if (base === undefined) count('base_gone');
      else if (base.permissionLevel === 'none') count('base_not_readable');
      else return true;
      return false;
    });

    const items: SourceObject[] = [];
    const [base, ...rest] = bases;
    if (base !== undefined) {
      const tables = await ctx.call('import_tables', { base });
      const schema = tables.ok ? rowsOf(tables.value) : null;
      if (!tables.ok) {
        if (OF_THE_CONNECTION.has(tables.code)) return failed(tables.code);
        count(leftOut(tables.code));
      } else if (schema === null || schema.empty) count('base_not_readable');
      // More tables than a page of a list may hold.
      else if (schema.rows.length > SOURCE_LIMITS.pageRows) count('base_too_large');
      else {
        const name = textOf(listed.get(base)?.name);
        for (const table of schema.rows) {
          items.push({
            key: `${base}:${textOf(table.id)}`,
            label: `${name}: ${textOf(table.name)}`.slice(0, SOURCE_LIMITS.cellChars),
            idField: 'id',
            count: null,
            changes: 'full',
          });
        }
      }
    }

    // A page of bases keeps the hash it had when it was first listed.
    const first = left === null && next !== undefined;
    const mark = first ? setOf(listed.keys()) : page;
    const after =
      rest.length > 0
        ? { at, left: rest, ...(mark !== undefined && { page: mark }) }
        : next === undefined
          ? null
          : { at: next, left: null };
    const following = cursorAfter(after, n, OBJECT_PAGES);
    if (!following.ok) return following;
    return good({
      items,
      cursor: following.value,
      ...(counts.size > 0 && { notices: noticeList(counts) }),
    });
  },

  /** All tables of a base come in one answer, so one page. */
  async fields(ctx, { object, cursor }) {
    const [, base, table] = OBJECT_KEY.exec(object) ?? [];
    if (base === undefined) return failed('not_found');
    if (cursor !== null) return failed('cursor_expired');
    const answer = await ctx.call('import_tables', { base });
    if (!answer.ok) return refusalOf(answer, null);
    const { rows, empty } = rowsOf(answer.value);
    if (empty) return failed('bad_answer');
    const found = rows.find((row) => row.id === table);
    if (found === undefined) return failed('not_found');
    // The two columns of our own would look like a table without any.
    if (!Array.isArray(found.fields)) return failed('bad_answer');
    const { fields, notices } = airtableFields(base, found, rows);
    return good({ items: fields, cursor: null, ...(notices.length > 0 && { notices }) });
  },

  async read(ctx, { object, fields, cursor, size }) {
    const [, base, table] = OBJECT_KEY.exec(object) ?? [];
    if (base === undefined || table === undefined) return failed('not_found');
    // No offset of the vendor, such as a cursor of another question: the object is read anew.
    if (cursor !== null && !OFFSET.test(cursor)) return failed('cursor_expired');
    const wanted = Math.min(size, PAGE);
    const answer = await ctx.call('import_page', {
      base,
      table,
      size: wanted,
      ...(cursor !== null && { offset: cursor }),
    });
    if (!answer.ok) return refusalOf(answer, cursor);
    const { rows, next = null, empty } = rowsOf(answer.value);
    // Without a body, after a first page, the rest would be missing from a read that looks whole.
    if ((empty && cursor !== null) || rows.length > wanted) return failed('bad_answer');

    const read = [];
    for (const record of rows) {
      const row = airtableRow(record, fields);
      if (row === null) return failed('bad_answer');
      read.push(row);
    }
    const notices = sumNotices(read.flatMap((row) => row.notices));
    return good({
      table: {
        name: object,
        columns: fields.map((field) => field.column),
        rows: read.map((row) => row.cells),
      },
      ids: read.map((row) => row.id),
      // No member of an answer tells when a record was changed.
      changedAt: read.map(() => null),
      // A page without records that goes on is one; the runner counts those.
      cursor: next,
      ...(notices.length > 0 && { notices }),
    });
  },

  /** Every attachment of every table: a base, or a page of one of its tables. */
  async files(ctx, { cursor }) {
    const place = cursor === null ? null : placeIn(filesPlace, cursor);
    if (place !== null && !place.ok) return place;
    const { n, ...from } = place?.value ?? { n: 0, at: null, left: null, ...NO_TABLE };

    const { base, table } = from;
    const done =
      base !== null && table !== null
        ? await filesOfTable(ctx, from, base, table)
        : await nextBase(ctx, cursor === null ? null : from);
    if (!done.ok) return done;
    const { items, notices } = done.value;
    const following = cursorAfter(done.value.place, n, FILE_PAGES);
    if (!following.ok) return following;
    return good({
      items,
      cursor: following.value,
      ...(notices.length > 0 && { notices }),
    });
  },
});
