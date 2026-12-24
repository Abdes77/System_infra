// One object of an import plan applied to one row (design part 40, 14.3): the values of a record
// and what could not be read. The server calls it for every staged row, so what depends only on
// the object and the table's columns is prepared once. It returns for every object that passes
// `planSchema` and any row: what a plan with issues cannot read is an issue or no value.
import type { Cell } from './table.ts';
import { applyTransform, type TransformContext } from './transforms.ts';
import type {
  AppliedRow,
  IntakeValue,
  PlanField,
  PlanObject,
  RowIssue,
  Transform,
} from './types.ts';

/** The longest `value` of an issue, in UTF-16 units. */
const MAX_ISSUE_TEXT = 80;

type ApplyOptions = Pick<TransformContext, 'defaultCountry' | 'defaultCurrency'>;

/** What one field of the object does with a row. */
interface Step {
  /** The key in `values`. */
  to: string;
  /** The column an issue names; only a field of one column has it. */
  column: string | undefined;
  /** The source text in a row. */
  read: (row: readonly Cell[]) => string;
  transform: Transform;
  /** Where the currency cell is, -1 when the table has no such column; null without one. */
  currencyAt: number | null;
  skipsRow: boolean;
}
interface Prepared {
  /** Where the source's own id is; -1 without one. */
  idAt: number;
  steps: Step[];
}

/** Empty for `null`, for a row that is too short and for a column the table does not have. */
const cellAt = (row: readonly Cell[], at: number): string => row[at] ?? '';

function valueKey(to: PlanField['to']): string {
  if ('fieldKey' in to) return to.fieldKey;
  return 'newField' in to ? to.newField.key : 'ownerId';
}

function reader(from: PlanField['from'], positionOf: (name: string) => number): Step['read'] {
  if ('constant' in from) {
    const { constant } = from;
    return () => constant;
  }
  if ('column' in from) {
    const at = positionOf(from.column);
    return (row) => cellAt(row, at);
  }
  const positions = from.columns.map(positionOf);
  const { join } = from;
  return (row) =>
    positions
      .map((at) => cellAt(row, at).trim())
      .filter((text) => text !== '')
      .join(join);
}

function prepare(object: PlanObject, columns: readonly string[]): Prepared {
  const positions = new Map<string, number>();
  columns.forEach((name, at) => {
    if (!positions.has(name)) positions.set(name, at); // a repeated name means its first
  });
  const positionOf = (name: string) => positions.get(name) ?? -1;
  return {
    idAt: object.sourceId === undefined ? -1 : positionOf(object.sourceId),
    steps: object.fields.map(({ to, from, transform, onError }) => ({
      to: valueKey(to),
      column: 'column' in from ? from.column : undefined,
      read: reader(from, positionOf),
      transform,
      currencyAt:
        transform.kind === 'money' && 'column' in transform.currency
          ? positionOf(transform.currency.column)
          : null,
      skipsRow: onError === 'skip_row',
    })),
  };
}

/**
 * By object and by `columns` array, both read as fixed once passed: a change to either after the
 * first call is not seen.
 */
const cache = new WeakMap<PlanObject, WeakMap<readonly string[], Prepared>>();

function preparedFor(object: PlanObject, columns: readonly string[]): Prepared {
  let byColumns = cache.get(object);
  if (byColumns === undefined) {
    byColumns = new WeakMap();
    cache.set(object, byColumns);
  }
  let prepared = byColumns.get(columns);
  if (prepared === undefined) {
    prepared = prepare(object, columns);
    byColumns.set(columns, prepared);
  }
  return prepared;
}

/** At most `MAX_ISSUE_TEXT` units, and never half of a surrogate pair. */
function cut(text: string): string {
  if (text.length <= MAX_ISSUE_TEXT) return text;
  // A code point above U+FFFF at the last place is a pair that the limit would split.
  const split = (text.codePointAt(MAX_ISSUE_TEXT - 1) ?? 0) > 0xffff;
  return text.slice(0, split ? MAX_ISSUE_TEXT - 1 : MAX_ISSUE_TEXT);
}

/**
 * The values `object` takes from a row of a table with these columns, keyed by field key, new
 * field key or `ownerId`, and every issue in the order of the plan. `values` has no prototype.
 *
 * What the object says is prepared at the first call and kept: `object`, all it holds and the
 * `columns` array are read as fixed from then on. Whoever changes a plan passes a copy
 * (`structuredClone`, or what `planSchema` gives), or the answers may still be the old ones.
 */
export function applyPlan(
  object: PlanObject,
  columns: readonly string[],
  row: readonly Cell[],
  options: ApplyOptions = {},
): AppliedRow {
  const { idAt, steps } = preparedFor(object, columns);
  const values = Object.create(null) as Record<string, IntakeValue>;
  const issues: RowIssue[] = [];
  let skip = false;
  for (const { to, column, read, transform, currencyAt, skipsRow } of steps) {
    const context =
      currencyAt === null ? options : { ...options, currencyCell: cellAt(row, currencyAt) };
    const result = applyTransform(transform, read(row), context);
    if (result === null) continue;
    if ('value' in result) {
      values[to] ??= result.value; // of two fields with one key, the first value stays
      continue;
    }
    issues.push({
      to,
      ...(column !== undefined && { column }),
      value: cut(result.text),
      code: result.issue,
    });
    skip ||= skipsRow;
  }
  return { sourceId: cellAt(row, idAt).trim() || null, values, issues, skip };
}
