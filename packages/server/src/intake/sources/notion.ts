// The source `notion` (autobuild/SPEC.md Q40.277 to Q40.280): the tables a person shared, read row by
// row. The lists are in notion-lists.ts, the windows of a query in notion-window.ts, columns and cells
// in notion-cells.ts; this file asks one page of rows and puts it together.
//
// One question is one page. A wide table is asked in up to three groups of columns, each a query of its
// own with its own cursor of the vendor, and a row is handed on only when every group showed the same
// row, unchanged, in the same place. What the calls left over allow fills values the vendor cuts at 25.
//
// The place is kept, and nothing handed on, in four cases; each moves something in the cursor, so none
// goes on for ever: pages that differ (`differ`, or a smaller `most`), a query that is too heavy for the
// vendor (`most`, with a wait), and a cut value that cannot be had now (`tries`, with a wait).
import type { Json, JsonObject } from '@erp/config';
import { z } from 'zod';
import { cleanText } from './cells.ts';
import {
  defineIntakeSource,
  type Outcome,
  type ReadQuery,
  SOURCE_LIMITS,
  type SourceContext,
  type SourceErrorCode,
  type SourceField,
  type SourceNotice,
  type SourcePage,
} from './define.ts';
import {
  fill,
  type Gap,
  isFieldKey,
  type NotionResult,
  type NotionRow,
  NotionShapeError,
  propertiesOf,
  rowOf,
  sumNotices,
  timeOf,
} from './notion-cells.ts';
import { groupsOf, uuidOf } from './notion-ids.ts';
import { account, codeOf, fields, isNext, objects, users, vendorCursor } from './notion-lists.ts';
import { minuteOf, type Place, step } from './notion-window.ts';

/** The most calls of a question. */
const CALLS = 4;
/** The most rows of a page, by the vendor. */
const PAGE = 100;
/** Three cursors of 2,048 characters and the rest of a place. */
const CURSOR_CHARS = 8_000;
/** The wait after a query that was too heavy, and after a cut value that could not be had. */
const WAIT_MS = 30_000;
/** Good pages in a row after which a lowered size doubles. */
const GOOD = 10;
/** How often the groups of one page may differ before the read ends. */
const DIFFER = 10;
/** How often one page is asked again for a cut value the vendor cannot give now. */
const TRIES = 2;
/**
 * The most characters the cells of a page may have together, as for Pipedrive. An answer holds 4 MB,
 * but an option chosen by its id stands for its saved label, in every row.
 */
const PAGE_CHARS = 64_000_000;
/** With so many columns asked for besides the title, and none answered, the question was not heard. */
const UNHEARD = 3;

const failed = (code: SourceErrorCode) => ({ ok: false, code }) as const;

const isObject = (value: unknown): value is Record<string, Json> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const half = (size: number): number => Math.max(1, Math.floor(size / 2));

// ---------- our cursor ----------

const minute = z.string().refine((text) => minuteOf(text) === text);
const upTo = (most: number, least = 0) => z.int().min(least).max(most);

/** The place of notion-window.ts, with one cursor of the vendor for each group of columns. */
const placeShape = z
  .strictObject({
    w: minute.nullable(),
    t: minute.nullable(),
    c: z.array(vendorCursor).min(1).nullable(),
    held: z.int().min(0),
    /** No page asks for more rows than this; not there while the size asked for is fine. */
    most: upTo(PAGE, 1).optional(),
    /** Good pages in a row since `most` was set. */
    good: upTo(GOOD - 1).optional(),
    /** Tries of this page that a cut value ended; stays at the last while none can be had. */
    tries: upTo(TRIES, 1).optional(),
    /** How often the groups of this page differed. */
    differ: upTo(DIFFER - 1, 1).optional(),
  })
  .refine(({ w, t, c }) => t === null || (c !== null && (w === null || t >= w)));
type ReadPlace = z.infer<typeof placeShape>;

const START: ReadPlace = { w: null, t: null, c: null, held: 0 };

/** The place of a cursor of ours; null for any other text. */
function placeIn(cursor: string, groups: number): ReadPlace | null {
  if (cursor.length > CURSOR_CHARS) return null;
  try {
    const { data } = placeShape.safeParse(JSON.parse(cursor));
    return data !== undefined && (data.c === null || data.c.length === groups) ? data : null;
  } catch {
    // Not JSON, so not ours.
    return null;
  }
}

// ---------- the groups of a page ----------

/** What tells one result from another, and one state of it from the next. */
interface Mark {
  id: string;
  created: string;
  all: string;
}

/** What one group of columns answered. */
interface Part {
  rows: Json[];
  marks: Mark[];
  next: string | null;
  capped: boolean;
  empty: boolean;
}

/** The marks of the results; null when one of them is not whole, or an id comes twice. */
function marksOf(rows: readonly Json[]): Mark[] | null {
  const marks: Mark[] = [];
  const ids = new Set<string>();
  for (const [at, row] of rows.entries()) {
    if (!isObject(row)) return null;
    const created = timeOf(row.created_time);
    const edited = timeOf(row.last_edited_time);
    // As the runner cleans it: two ids must not become one there.
    const given = typeof row.id === 'string' ? (uuidOf(row.id) ?? cleanText(row.id)) : '';
    if (created === null) return null;
    if (row.object === 'page' && (given === '' || edited === null)) return null;
    // A result of another kind may have no id: then its place tells it.
    const id = given === '' ? `#${at}` : given;
    if (ids.has(id)) return null;
    ids.add(id);
    marks.push({ id, created, all: JSON.stringify([row.object ?? null, id, created, edited]) });
  }
  return marks;
}

/** One query of a group, read; `used` is the cursor it was asked with. */
function partOf(value: Record<string, Json>, used: string | undefined): Part | null {
  const { rows, next = null, capped, empty } = value;
  if (!Array.isArray(rows) || !isNext(next)) return null;
  // The place just used would be read without end.
  if (used !== undefined && next === used) return null;
  const marks = marksOf(rows);
  return marks && { rows, marks, next, capped: capped === true, empty: empty === true };
}

interface Asked {
  parts: Part[];
  size: number;
  /** The size was halved for this page. */
  halved: boolean;
}

/** Every answer of a page of rows: `stay` keeps the place, with what changes in it. */
type Refused = { code: SourceErrorCode } | { stay: Partial<ReadPlace>; waitMs?: number };

/** The page of every group, all with one size. */
async function askGroups(
  ctx: SourceContext,
  input: JsonObject,
  groups: readonly string[][],
  place: ReadPlace,
  asked: number,
): Promise<Asked | Refused> {
  let size = asked;
  let halved = false;
  const parts: Part[] = [];
  for (const [i, ids] of groups.entries()) {
    const cursor = place.c?.[i];
    const ask = () =>
      ctx.call('import_page', {
        ...input,
        properties: ids.join(','),
        size,
        ...(cursor !== undefined && { cursor }),
      });
    let answer = await ask();
    // The vendor's advice for a query that takes too long: fewer rows.
    if (!answer.ok && answer.status === 503 && i === 0 && size > 1) {
      size = half(size);
      halved = true;
      answer = await ask();
    }
    if (!answer.ok) {
      const code = codeOf(answer, cursor !== undefined);
      const again = halved && i === 0 && code === 'unavailable';
      if ((answer.status === 503 || again) && size > 1) {
        return { stay: { most: half(size), good: 0 }, waitMs: WAIT_MS };
      }
      return { code };
    }
    const part = partOf(answer.value, cursor);
    if (part === null) return { code: 'bad_answer' };
    parts.push(part);
  }
  return { parts, size, halved };
}

/** With how many results all pages begin alike. */
function commonOf(parts: readonly Part[]): number {
  const shortest = Math.min(...parts.map(({ marks }) => marks.length));
  const [first, ...others] = parts;
  for (let i = 0; i < shortest; i += 1) {
    const mark = first?.marks[i]?.all;
    if (others.some(({ marks }) => marks[i]?.all !== mark)) return i;
  }
  return shortest;
}

interface Taken {
  /** So many of the first results are handed on. */
  hand: number;
  next: Place<string[]> | null;
  gone: number;
  /** The groups agreed in everything. */
  agreed: boolean;
}

/** What is handed on of the pages of all groups, and where the read goes on. */
function takeOf({ parts, size }: Asked, place: ReadPlace): Taken | Refused {
  const [first] = parts;
  if (first === undefined) return { code: 'refused' };
  const lengths = parts.map(({ marks }) => marks.length);
  const [shortest, longest] = [Math.min(...lengths), Math.max(...lengths)];
  const common = commonOf(parts);
  const created = first.marks.slice(0, common).map((mark) => mark.created);
  const cursors = parts.flatMap(({ next }) => (next === null ? [] : [next]));
  const agreed =
    common === longest &&
    (cursors.length === 0 || cursors.length === parts.length) &&
    parts.every(({ capped }) => capped === first.capped);
  if (agreed) {
    const next = cursors.length === 0 ? null : cursors;
    const taken = step(place, { created, next, capped: first.capped });
    return 'stop' in taken ? { code: taken.stop } : { ...taken, agreed };
  }

  // What they all begin with is sure. All behind it comes again in a new query.
  if (common > 0) {
    const taken = step(place, { created, next: null, capped: true });
    if (!('stop' in taken)) return { ...taken, agreed };
  }
  const most = Math.max(1, shortest);
  if (common === shortest && shortest < longest && most < size) return { stay: { most, good: 0 } };
  const differ = (place.differ ?? 0) + 1;
  return differ < DIFFER ? { stay: { differ } } : { code: 'refused' };
}

/** The size of the pages to come: it doubles after ten good pages, up to the size asked for. */
function paceOf(place: ReadPlace, page: Asked, agreed: boolean, asked: number) {
  const most = page.halved ? page.size : place.most;
  if (most === undefined || most >= asked) return {};
  const good = page.halved || !agreed ? 0 : (place.good ?? 0) + 1;
  if (good < GOOD) return { most, good };
  return most * 2 >= asked ? {} : { most: most * 2, good: 0 };
}

// ---------- cut values ----------

type Items = { items: Json[] } | { left: true } | { out: true } | { code: SourceErrorCode };

/** All values of one property of one page, as far as the calls go. */
async function itemsOf(
  ctx: SourceContext,
  page: string,
  gap: Gap,
  callsLeft: () => number,
): Promise<Items> {
  const items: Json[] = [];
  let cursor: string | undefined;
  while (callsLeft() > 0) {
    const answer = await ctx.call('import_values', {
      page,
      property: gap.property,
      ...(cursor !== undefined && { cursor }),
    });
    if (!answer.ok) {
      const code = codeOf(answer, cursor !== undefined);
      if (code === 'signed_out' || code === 'connection_off' || code === 'rate_limited') {
        return { code };
      }
      return code === 'unavailable' ? { out: true } : { left: true };
    }
    const { rows, next = null, capped, empty, item = null, rollup = null } = answer.value;
    // An answer that is good and still not the list. The items of a rollup are its values only when
    // it says `array`; of any other they are links or raw values.
    if (!Array.isArray(rows) || empty === true || capped === true || item !== null) break;
    if (rollup !== (gap.kind === 'rollup' ? 'array' : null)) break;
    // More was promised and none came: the list grew shorter meanwhile, and what was read of it before
    // is neither the old one nor the new.
    if (cursor !== undefined && next === null && rows.length === 0) break;
    items.push(...rows);
    if (next === null) return { items };
    if (typeof next !== 'string' || next === cursor) break;
    cursor = next;
  }
  return { left: true };
}

interface Filled {
  rows: NotionRow[];
  tries: number | undefined;
}

/**
 * The rows with as many cut values whole as the calls left allow: the sure ones first, then by row and
 * by column. A value that cannot be had now keeps the page back twice; after that it stays cut, and the
 * pages behind it wait no more until a value comes.
 */
async function fillRows(
  ctx: SourceContext,
  given: readonly NotionRow[],
  tries: number | undefined,
  callsLeft: () => number,
): Promise<Filled | Refused> {
  const rows = [...given];
  const gaps = given.flatMap((row, at) => {
    const page = uuidOf(row.id);
    // Another id could not stand in an address.
    return page === null ? [] : row.gaps.map((gap) => ({ at, page, gap }));
  });
  gaps.sort(
    (a, b) => Number(b.gap.sure) - Number(a.gap.sure) || a.at - b.at || a.gap.at - b.gap.at,
  );
  let came = false;
  let out = false;
  for (const { at, page, gap } of gaps) {
    if (callsLeft() <= 0) break;
    const values = await itemsOf(ctx, page, gap, callsLeft);
    if ('code' in values) return values;
    if ('out' in values) {
      if ((tries ?? 0) < TRIES) return { stay: { tries: (tries ?? 0) + 1 }, waitMs: WAIT_MS };
      out = true;
    }
    if (!('items' in values)) continue;
    came = true;
    rows[at] = fill(rows[at] as NotionRow, gap, values.items, true);
  }
  // Also after the third try: with a column that never answers, no later page waits.
  return { rows, tries: tries === TRIES && (out || !came) ? TRIES : undefined };
}

// ---------- notices ----------

/**
 * The columns that did not come, one notice for each field made of one; null when nothing came but
 * the title although three or more others were asked for: then the vendor did not hear the question.
 */
function missingOf(
  rows: readonly NotionRow[],
  results: readonly Json[],
  fieldList: readonly SourceField[],
): SourceNotice[] | null {
  if (rows.length === 0) return [];
  const asked = new Set(propertiesOf(fieldList));
  /** The title is known by its type only: its id is the vendor's affair. */
  const titles = new Set<string>();
  const others = new Set<string>();
  for (const result of results) {
    const properties = isObject(result) && isObject(result.properties) ? result.properties : {};
    for (const property of Object.values(properties)) {
      if (!isObject(property) || typeof property.id !== 'string') continue;
      if (property.type === 'title') titles.add(property.id);
      else if (asked.has(property.id)) others.add(property.id);
    }
  }
  const askedTitles = [...titles].filter((id) => asked.has(id)).length;
  // Without any title in the answer, one of those asked for is it.
  const besides = asked.size - (titles.size === 0 ? 1 : askedTitles);
  if (besides >= UNHEARD && others.size === 0) return null;

  const lacking = new Map<string, number>();
  for (const id of rows.flatMap((row) => row.missing)) {
    lacking.set(id, (lacking.get(id) ?? 0) + 1);
  }
  return fieldList.flatMap((field) => {
    const [id] = propertiesOf([field]);
    const count = id === undefined ? undefined : lacking.get(id);
    return count === undefined ? [] : [{ code: 'column_missing', column: field.column, count }];
  });
}

/**
 * The sums of the notices, at most as many as a page may have: with more, the codes with the most
 * columns lose the columns and keep the count.
 */
function noticesOf(object: string, notices: readonly SourceNotice[]): SourceNotice[] {
  let sums = sumNotices(notices.map((notice) => ({ ...notice, object })));
  while (sums.length > SOURCE_LIMITS.pageRows) {
    const times = new Map<string, number>();
    for (const { code, column } of sums) {
      if (column !== undefined) times.set(code, (times.get(code) ?? 0) + 1);
    }
    const [most] = [...times].sort((a, b) => b[1] - a[1]);
    if (most === undefined) break;
    sums = sumNotices(
      sums.map(({ column, ...notice }) =>
        column === undefined || notice.code === most[0] ? notice : { ...notice, column },
      ),
    );
  }
  return sums;
}

// ---------- one page ----------

/** The results that are handed on, each put together from all groups. */
function resultsOf(
  parts: readonly Part[],
  hand: number,
  fieldList: readonly SourceField[],
): NotionResult[] | { code: SourceErrorCode } {
  const results: NotionResult[] = [];
  let chars = 0;
  try {
    for (let i = 0; i < hand; i += 1) {
      const pages = parts.map(({ rows }) => rows[i]);
      const result = rowOf(pages, fieldList);
      results.push(result);
      if (result.kind !== 'row') continue;
      for (const cell of result.cells) chars += cell?.length ?? 0;
      // Counted as the rows are made, before they fill the memory; the runner asks for fewer.
      if (chars > PAGE_CHARS) return { code: 'too_large' };
    }
    return results;
  } catch (error) {
    if (error instanceof NotionShapeError) return { code: 'bad_answer' };
    throw error;
  }
}

async function read(own: SourceContext, q: ReadQuery): Promise<Outcome<SourcePage>> {
  const table = uuidOf(q.object);
  if (table === null) return failed('not_found');
  if (!q.fields.every(({ key }) => isFieldKey(key))) return failed('refused');
  const { groups, left } = groupsOf(propertiesOf(q.fields));
  if (groups.length === 0 || left.length > 0) return failed('refused');
  const place = q.cursor === null ? START : placeIn(q.cursor, groups.length);
  if (place === null) return failed('cursor_expired');
  // The vendor compares minutes.
  const since = q.since === null ? null : minuteOf(q.since.at);
  if (q.since !== null && since === null) return failed('refused');

  let callsLeft = CALLS;
  const ctx: SourceContext = {
    ...own,
    call(operation, input) {
      callsLeft -= 1;
      return own.call(operation, input);
    },
  };
  const page = (
    rows: readonly NotionRow[],
    cursor: ReadPlace | null,
    more: Partial<SourcePage> = {},
  ): Outcome<SourcePage> => ({
    ok: true,
    value: {
      table: {
        name: q.object,
        columns: q.fields.map((field) => field.column),
        rows: rows.map((row) => row.cells),
      },
      ids: rows.map((row) => row.id),
      changedAt: rows.map((row) => row.changedAt),
      cursor: cursor && JSON.stringify(cursor),
      ...more,
    },
  });
  /** Nothing is handed on: a refusal, or the same place again with what was learnt. */
  const without = (refused: Refused, learnt: Partial<ReadPlace> = {}): Outcome<SourcePage> => {
    if ('code' in refused) return failed(refused.code);
    const { stay, waitMs } = refused;
    return page([], { ...place, ...learnt, ...stay }, { ...(waitMs !== undefined && { waitMs }) });
  };

  const input = {
    data_source: table,
    ...(since !== null && { edited_from: since }),
    ...(place.w !== null && { created_from: place.w }),
  };
  const most = Math.min(q.size, PAGE);
  const asked = await askGroups(ctx, input, groups, place, Math.min(most, place.most ?? most));
  if (!('parts' in asked)) return without(asked);
  const { parts } = asked;
  if (parts.some(({ empty }) => empty)) {
    // An answer without a body says "no rows" only where nothing was said before.
    const none = q.cursor === null && parts.every(({ empty }) => empty);
    return none ? page([], null) : failed('bad_answer');
  }
  const learnt = asked.halved ? { most: asked.size, good: 0 } : {};
  const taken = takeOf(asked, place);
  if (!('hand' in taken)) return without(taken, learnt);
  const { hand, next, gone, agreed } = taken;

  const results = resultsOf(parts, hand, q.fields);
  if ('code' in results) return failed(results.code);
  const rows = results.filter((result) => result.kind === 'row');
  const shown = parts.flatMap((part) =>
    part.rows.slice(0, hand).filter((_, i) => results[i]?.kind === 'row'),
  );
  const missing = missingOf(rows, shown, q.fields);
  if (missing === null) return failed('bad_answer');
  const filled = await fillRows(ctx, rows, place.tries, () => callsLeft);
  // Groups that agreed count anew, also when a cut value keeps the place.
  if (!('rows' in filled)) {
    return without(filled, { ...learnt, ...(agreed && { differ: undefined }) });
  }

  const { tries } = filled;
  const deleted = results.flatMap((result) => (result.kind === 'deleted' ? [result.id] : []));
  const others = results.filter((result) => result.kind === 'other').length;
  const notices = noticesOf(q.object, [
    ...(gone > 0 ? [{ code: 'rows_gone', count: gone }] : []),
    ...(others > 0 ? [{ code: 'not_a_row', count: others }] : []),
    ...missing,
    ...filled.rows.flatMap((row) => row.notices),
  ]);
  return page(
    filled.rows,
    next && {
      ...next,
      ...paceOf(place, asked, agreed, most),
      ...(tries !== undefined && { tries }),
    },
    { ...(deleted.length > 0 && { deleted }), ...(notices.length > 0 && { notices }) },
  );
}

// ---------- the source ----------

export const notion = defineIntakeSource({
  key: 'notion',
  feature: 'intake.notion',
  connectors: ['notion'],
  kind: 'sheet',
  operations: [
    'import_account',
    'import_search',
    'import_database',
    'import_data_source',
    'import_page',
    'import_values',
    'import_users',
  ],
  params: [],
  // About three queries a second on every plan.
  pace: { minIntervalMs: 350, pageSize: PAGE, maxCalls: CALLS, timeoutMs: 3_000 },
  account,
  objects,
  fields,
  users,
  read,
});
