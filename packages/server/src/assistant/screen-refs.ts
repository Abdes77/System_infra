// What every setting of the blocks of a screen refers to. `checkScreen`, `trimScreen` and the
// removal of free text decide with this table what a person may not see, so a setting nobody
// classified would be a leak nobody notices: `test/assistant/screens.test.ts` compares the table
// with the block catalogue in both directions.
import type { ScreenBlockType } from '@erp/api-contract/screen';
import type { Expr, ExprNode, Literal, Operand } from '@erp/records/expr';
import { type FieldTypeKey, SYSTEM_FIELDS } from '@erp/records/model';

/** What a setting is. */
export type ScreenRef =
  /** The record type of its unit: the object that holds the `typeId`. */
  | { is: 'type' }
  /** A field of the unit's type, what it is used for, and the field types the block takes. */
  | {
      is: 'field';
      use: 'column' | 'sort' | 'group' | 'measure' | 'place';
      types?: readonly FieldTypeKey[];
    }
  | { is: 'filter' }
  /** A saved view. No block has such a setting yet. */
  | { is: 'view' }
  | { is: 'record' }
  /** Free text, or a map of language to text. */
  | { is: 'text' }
  /** An id the server makes, never the writer. */
  | { is: 'made'; as: 'tab' | 'variable' }
  /** Never allowed in a screen. */
  | { is: 'refused' }
  /** An enum, a switch or a bounded whole number: nothing can be hidden in it. */
  | { is: 'plain' };

const type: ScreenRef = { is: 'type' };
const filter: ScreenRef = { is: 'filter' };
const text: ScreenRef = { is: 'text' };
const plain: ScreenRef = { is: 'plain' };
type FieldUse = Extract<ScreenRef, { is: 'field' }>['use'];
const field = (use: FieldUse, ...types: FieldTypeKey[]): ScreenRef =>
  types.length > 0 ? { is: 'field', use, types } : { is: 'field', use };

/** Block type to the path of a setting (a list is written `[]`) to what the setting is. */
export const SCREEN_REFS: Record<ScreenBlockType, Readonly<Record<string, ScreenRef>>> = {
  figure: {
    typeId: type,
    filter,
    'measure.fn': plain,
    'measure.field': field('measure'),
    label: text,
    format: plain,
    convertMoney: plain,
    viewId: { is: 'refused' },
  },
  chart: {
    typeId: type,
    filter,
    'groupBy.field': field('group'),
    'groupBy.period': plain,
    'measure.fn': plain,
    'measure.field': field('measure'),
    kind: plain,
    label: text,
    convertMoney: plain,
    viewId: { is: 'refused' },
  },
  list: {
    typeId: type,
    'columns[].field': field('column'),
    'columns[].total': plain,
    filter,
    'sort[].field': field('sort'),
    'sort[].dir': plain,
    pageSize: plain,
    userFilter: plain,
    createLabel: text,
    convertMoney: plain,
    // A view changes what the list asks for, and `callsOf` and the cut judge only what stands here.
    viewId: { is: 'refused' },
  },
  // The catalogue does not hold the field types of a board: `columnFieldId` and `sumFieldId`.
  board: {
    typeId: type,
    columnFieldId: field('group', 'choice'),
    titleFieldId: field('place'),
    'cardFieldIds[]': field('column'),
    filter,
    sumFieldId: field('measure', 'money'),
    pageSize: plain,
    convertMoney: plain,
    viewId: { is: 'refused' },
  },
  calendar: {
    'sources[].typeId': type,
    'sources[].startFieldId': field('place', 'date', 'dateTime'),
    'sources[].endFieldId': field('column', 'date', 'dateTime'),
    'sources[].titleFieldId': field('column'),
    'sources[].colorFieldId': field('column', 'choice'),
    'sources[].filter': filter,
    view: plain,
    weekStart: plain,
    allowMove: plain,
    label: text,
  },
  detail: {
    typeId: type,
    'recordId.value': { is: 'record' },
    // A screen has no page, so no page variables; the name of one could carry text.
    'recordId.var': { is: 'refused' },
    'sections[].title': text,
    'sections[].fields[]': field('column'),
    showPdf: plain,
    // A switch, but a made screen never offers to delete a record.
    showDelete: { is: 'refused' },
  },
  text: { text },
  tabs: {
    'tabs[].id': { is: 'made', as: 'tab' },
    'tabs[].label': text,
    // Free text by its schema, and only a page of the workspace has a use for it.
    'tabs[].feature': { is: 'refused' },
    variable: { is: 'made', as: 'variable' },
  },
};

/** A literal of a filter and the field it is compared with; `null`: with none, so it may be text. */
export interface FilterLiteral {
  value: Literal;
  field: { ref: string; type: FieldTypeKey } | null;
}

/**
 * Every literal of a filter in document order. `typeOf` gives the type of a custom field; system
 * fields are known here. A literal is compared with the operands of the other side of its node: it
 * is listed once for each field there, or once with `null` when there is none. A field `typeOf`
 * does not know gives `null`.
 */
export function filterLiterals(
  expr: Expr,
  typeOf: (ref: string) => FieldTypeKey | undefined,
): FilterLiteral[] {
  const out: FilterLiteral[] = [];
  const fieldOf = (ref: string): FilterLiteral['field'] => {
    const type = Object.hasOwn(SYSTEM_FIELDS, ref)
      ? SYSTEM_FIELDS[ref as keyof typeof SYSTEM_FIELDS].type
      : typeOf(ref);
    return type === undefined ? null : { ref, type };
  };
  const compare = (o: Operand, others: readonly Operand[]) => {
    if (!('value' in o)) return;
    const refs = new Set(others.flatMap((other) => ('field' in other ? [other.field] : [])));
    if (refs.size === 0) out.push({ value: o.value, field: null });
    for (const ref of refs) out.push({ value: o.value, field: fieldOf(ref) });
  };
  const stack: ExprNode[] = [expr.root];
  while (stack.length > 0) {
    const n = stack.pop() as ExprNode;
    if ('args' in n) stack.push(...n.args.toReversed());
    else if (n.op === 'not') stack.push(n.arg);
    else if (n.op === 'empty') compare(n.arg, []);
    else {
      const right = Array.isArray(n.right) ? n.right : [n.right];
      compare(n.left, right);
      for (const o of right) compare(o, [n.left]);
    }
  }
  return out;
}
