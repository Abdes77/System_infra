// The size of one tool result of the chat as a whole (`./clip.ts` cuts single texts only). A result
// is measured as the model gets it: the UTF-8 bytes of its JSON, at most `MAX_RESULT_BYTES`. What
// does not fit is left out in whole parts (rows, values, groups, fields, options), so the result
// stays JSON, and a `note` beside the data says what is missing and how to ask for it. Nothing here
// reads data or decides rights: it only leaves out parts of what the store or the caller's
// configuration already gave.
import type { TotalsResult } from '@erp/records';
import type { ModelToolResult } from '../adapters/model.ts';
import { cutAt, MAX_TEXT } from './clip.ts';
import { failure } from './parts.ts';

/**
 * The most bytes of one tool result. Measured on the CRM template (25 December 2026): its whole
 * schema is 15,125 bytes; a page of 50 rows with every field filled is 21,000 to 48,000, and up to
 * 248,000 with long texts. So a workspace twice the template keeps its schema whole, and a full page
 * of a wide type is cut to about 35 rows. A step has at most four results.
 */
export const MAX_RESULT_BYTES = 32_000;
/** Kept free for the note and the members around a cut list; a cursor is measured by itself. */
const NOTE_ROOM = 1_000;
const ROOM = MAX_RESULT_BYTES - NOTE_ROOM;

const sizeOf = (value: unknown): number => Buffer.byteLength(JSON.stringify(value) ?? '');
const fits = (value: unknown): boolean => sizeOf(value) <= MAX_RESULT_BYTES;

/** How many of the first items fit in `room` bytes, each with its comma. */
function fitting(items: readonly unknown[], room = ROOM): number {
  let used = 0;
  for (const [at, item] of items.entries()) {
    used += sizeOf(item) + 1;
    if (used > room) return at;
  }
  return items.length;
}

// ---------- list_records ----------

export interface ShownRow {
  id: string;
  values: Record<string, unknown>;
}
export interface ShownPage<R> {
  rows: R[];
  nextCursor: string | null;
}

/**
 * The largest cursor given. The store's cursor holds the sort values of the last row, so its size
 * follows the data; one that would leave too little room for the row is left out, and the note says so.
 */
const MAX_CURSOR_BYTES = ROOM / 2;

/** A row that is too large alone: the first of its values that fit, and how many are missing. */
function cutRow<R extends ShownRow>(row: R, room: number): R & { valuesLeftOut: number } {
  const entries = Object.entries(row.values);
  const free = room - sizeOf({ ...row, values: {} });
  const values: [string, unknown][] = [];
  let used = 0;
  // A value that is too large alone is passed over, so it does not hide the ones after it.
  for (const entry of entries) {
    const size = sizeOf(entry) + 1;
    if (used + size > free) continue;
    used += size;
    values.push(entry);
  }
  return {
    ...row,
    values: Object.fromEntries(values),
    valuesLeftOut: entries.length - values.length,
  };
}

/**
 * A page of rows that fits. `read` reads the page with at most `limit` rows; a page that is too
 * large with its cursor is read again with the number that fitted, so that the cursor given is the store's own and
 * goes on after the last row the model has. `rows` are the page's rows, `output` is what the model is
 * given. `cut`: `rows` when the rest can be read with the cursor, `lost` when values, or the cursor
 * itself, were left out.
 */
export async function boundedPage<R extends ShownRow, P extends ShownPage<R>>(
  limit: number,
  read: (limit: number) => Promise<P>,
): Promise<{ page: P; output: object; cut: 'rows' | 'lost' | null }> {
  let asked = limit;
  for (;;) {
    const page = await read(asked);
    const { rows, nextCursor } = page;
    const cursorFits = sizeOf(nextCursor) <= MAX_CURSOR_BYTES;
    const room = cursorFits ? ROOM - sizeOf(nextCursor) : ROOM;
    const kept = fitting(rows, room);
    if (kept >= rows.length && !cursorFits) {
      const note =
        'More rows follow, but the place to go on from is too long to give: sort by another field, or ask for less with a filter.';
      return { page, output: { rows, note }, cut: 'lost' };
    }
    if (kept >= rows.length) {
      const note =
        'The answer was cut to fit: more rows follow than are shown here. Go on with nextCursor, or ask for less with a filter or with fieldIds.';
      return {
        page,
        output: { rows, nextCursor, ...(asked < limit && nextCursor ? { note } : {}) },
        cut: asked < limit && nextCursor ? 'rows' : null,
      };
    }
    if (asked <= 1 || rows.length <= 1) {
      const next = cursorFits
        ? 'nextCursor goes on with the next record.'
        : 'More rows follow, but the place to go on from is too long to give: sort by another field.';
      const note = `The answer was cut to fit: only one record is shown, without all of its values (valuesLeftOut says how many are missing). Name the fields you need in fieldIds. ${next}`;
      const shown = rows.slice(0, 1).map((row) => cutRow(row, room));
      const output = { rows: shown, ...(cursorFits ? { nextCursor } : {}), note };
      return { page, output, cut: 'lost' };
    }
    // Fewer each time, so this ends; a row may have grown between two reads.
    asked = Math.max(1, Math.min(kept, asked - 1));
  }
}

// ---------- totals ----------

/** Totals with the first groups that fit. */
export function boundedTotals(totals: TotalsResult): object {
  if (fits(totals)) return totals;
  const { groups } = totals;
  const kept = fitting(groups);
  const note = `The answer was cut to fit: it shows the first ${kept} of ${totals.truncated ? 'more than ' : ''}${groups.length} groups, so do not add them up. Ask for less: a filter, a longer period, or no thenBy; for the whole sum leave out groupBy.`;
  return { ...totals, groups: groups.slice(0, kept), truncated: true, note };
}

// ---------- describe_schema ----------

export interface SchemaOption {
  id: string;
}
export interface SchemaField {
  id: string;
  options?: readonly SchemaOption[];
}
export interface SchemaType {
  id: string;
  fields: readonly SchemaField[];
}
/** What `describe_schema` may be asked: all, some types, some fields, and where a cut list goes on. */
export interface SchemaAsk {
  typeIds?: string[] | undefined;
  fieldIds?: string[] | undefined;
  skip?: number | undefined;
}

/** The first items from `skip` on that fit, and what tells the model to go on. */
function pageOf<T>(all: readonly T[], skip: number, what: string, room = ROOM) {
  if (skip > 0 && skip >= all.length) {
    return { items: [], more: {}, says: ` skip is past the end: there are ${all.length} ${what}.` };
  }
  const rest = all.slice(skip);
  // An item that is too large alone is left to `boundedResult`.
  const items = rest.slice(0, Math.max(1, fitting(rest, room)));
  const next = skip + items.length;
  const more = next < all.length;
  return {
    items,
    more: more ? { nextSkip: next } : {},
    says: more
      ? ` These are ${what} ${skip + 1} to ${next} of ${all.length}: for the next ones make the same call with skip ${next}.`
      : '',
  };
}

const withoutOptions = (field: SchemaField): object => {
  const { options, ...rest } = field;
  return options ? { ...rest, optionCount: options.length } : rest;
};

/**
 * The record types the user can read, as much as fits. When all of it does not, the options are
 * left out first, then the fields (of several types) or the later fields (of one). `skip` counts in
 * the list that is cut: types, the fields of one type, or the options of one field.
 */
export function boundedSchema(types: readonly SchemaType[], ask: SchemaAsk): object {
  const { typeIds, fieldIds, skip = 0 } = ask;
  let chosen = typeIds ? types.filter((t) => typeIds.includes(t.id)) : [...types];
  if (fieldIds) {
    chosen = chosen
      .map((t) => ({ ...t, fields: t.fields.filter((f) => fieldIds.includes(f.id)) }))
      .filter((t) => t.fields.length > 0);
  }
  const whole = { recordTypes: chosen };
  if (skip === 0 && fits(whole)) return whole;
  const cut = 'The answer was cut to fit: ';

  const [type] = chosen;
  if (chosen.length === 1 && type) {
    const [field] = type.fields;
    if (type.fields.length === 1 && field?.options) {
      const room = ROOM - sizeOf({ ...type, fields: [{ ...field, options: [] }] });
      const { items, more, says } = pageOf(field.options, skip, 'options', room);
      const shown = { ...type, fields: [{ ...field, options: items }] };
      return { recordTypes: [shown], ...more, note: `${cut}one field with some options.${says}` };
    }
    const room = ROOM - sizeOf({ ...type, fields: [] });
    const fields = type.fields.map(withoutOptions);
    const { items, more, says } = pageOf(fields, skip, 'fields', room);
    const note = `${cut}choice options are left out (optionCount says how many); for the options of a field name it in fieldIds.${says}`;
    return { recordTypes: [{ ...type, fields: items }], ...more, note };
  }

  const bare = {
    recordTypes: chosen.map((t) => ({ ...t, fields: t.fields.map(withoutOptions) })),
    note: `${cut}choice options are left out (optionCount says how many). For the options name the types in typeIds or the fields in fieldIds.`,
  };
  if (skip === 0 && fits(bare)) return bare;
  const names = chosen.map(({ fields, ...rest }) => ({ ...rest, fieldCount: fields.length }));
  const { items, more, says } = pageOf(names, skip, 'record types');
  const note = `${cut}the fields are left out (fieldCount says how many). For the fields name the few types you need in typeIds.${says}`;
  return { recordTypes: items, ...more, note };
}

// ---------- every result ----------

/**
 * The last word on every tool result: one that is still too large becomes a short error. A refusal
 * keeps its code and message and loses its issues.
 */
export function boundedResult(result: ModelToolResult): ModelToolResult {
  if (fits(result.output)) return result;
  if (result.isError) {
    const { error, message } = result.output as { error?: unknown; message?: unknown };
    const whole = String(message ?? '');
    const said = whole.length > MAX_TEXT ? whole.slice(0, cutAt(whole)) : whole;
    const output = failure(
      String(error ?? 'failed').slice(0, 100),
      `${said} (the details were too long and are left out)`,
    );
    return { ...result, output };
  }
  const output = failure(
    'result_too_large',
    'the answer was too large to show, nothing of it is given: ask for less, with a filter, fewer fields or one record type',
  );
  return { ...result, output, isError: true };
}
