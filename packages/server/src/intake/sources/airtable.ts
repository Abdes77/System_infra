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
// the cursor holds its last base: if the page now ends elsewhere, bases have moved between the pages
// and one would be missed without a word, so it is `cursor_expired`.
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
// that one should, and never makes a `quota_spent` of refusals: whoever asks for the next page of a
// list waits `maxCalls` times `minIntervalMs` (1 s) first, and after `rate_limited` 30 s, and counts
// the refusals itself. Nothing paces the calls of all connections together.
// `waitMs` is never returned: Airtable names no header that says what is left of a limit.
// What lists cost: `objects` two calls for each base (a Free workspace has 1,000 calls a month).
//
// What changed: `full`. A formula on `LAST_MODIFIED_TIME()` could filter a read, but no page of
// Airtable says that it works inside `filterByFormula`, how exact it is or in which zone; it is blank
// for records never edited, does not move for computed fields and says nothing of deletions. A wrong
// filter loses changes without a word, and a full read costs one call for 100 records. So `since` is
// ignored, every row is given, no filter is built, and `changedAt` is always null.
import type { Json, JsonObject } from '@erp/config';
import { z } from 'zod';
import { airtableFields, airtableRow, sumNotices } from './airtable-cells.ts';
import {
  defineIntakeSource,
  type Outcome,
  SOURCE_LIMITS,
  type SourceErrorCode,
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

// ---------- our own cursors ----------

const objectsPlace = z.strictObject({
  /** Pages given so far. */
  n: z.int().min(1),
  /** The vendor's offset of this page of bases. */
  at: z.string().regex(OFFSET).nullable(),
  /** The bases of that page still to be given; `null`: all of them. */
  left: z.array(z.string().regex(BASE)).min(1).nullable(),
  /** The last base of that page, when another page came after it. */
  last: z.string().regex(BASE).optional(),
});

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
    if (!answer.ok) return failed(answer.code);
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
    const { n = 0, at = null, left = null, last } = place?.value ?? {};

    const answer = await ctx.call('import_bases', at === null ? {} : { offset: at });
    if (!answer.ok) {
      return failed(at !== null && notTaken(answer.status) ? 'cursor_expired' : answer.code);
    }
    const { rows, next, empty } = rowsOf(answer.value);
    // The same place again would be read over and over.
    if ((empty && cursor !== null) || (next !== undefined && next === at)) {
      return failed('bad_answer');
    }
    const end = textOf(rows.at(-1)?.id);
    // A base that left the page has pulled the next one into it, which `left` does not name.
    if (last !== undefined && end !== last) return failed('cursor_expired');

    const counts = new Map<string, number>();
    const count = (code: string): void => {
      counts.set(code, (counts.get(code) ?? 0) + 1);
    };
    // A company can block the integration this way.
    if (cursor === null && rows.length === 0 && next === undefined) count('no_bases');

    const listed = new Map(rows.map((row) => [textOf(row.id), row]));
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

    // A page of bases keeps the last base it had when it was first listed.
    const mark = left === null ? (next === undefined ? undefined : end) : last;
    const after =
      rest.length > 0
        ? { at, left: rest, ...(mark !== undefined && { last: mark }) }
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
    if (!answer.ok) return failed(answer.code);
    const { rows, empty } = rowsOf(answer.value);
    if (empty) return failed('bad_answer');
    const found = rows.find((row) => row.id === table);
    if (found === undefined) return failed('not_found');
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
    if (!answer.ok) {
      if (!notTaken(answer.status)) return failed(answer.code);
      return failed(cursor === null ? 'refused' : 'cursor_expired');
    }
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
});
