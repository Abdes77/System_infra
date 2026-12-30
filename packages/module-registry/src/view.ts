// A named read of a module (design part 60, 4.1). Its columns use the field types of records, so
// that one set of cells, filters and pickers serves both. It is served by `views.<module>.<name>`.
import { FIELD_TYPE_KEYS, type FieldTypeKey } from '@erp/records/model';
import {
  checkFields,
  checkKey,
  checkMembers,
  checkOneOf,
  checkRecord,
  MEMBER_PATTERN,
  type PartFields,
  partName,
  refuse,
} from './check.ts';

const MAX_COLUMNS = 40;
const CHOICE_TYPES: readonly FieldTypeKey[] = ['choice', 'multiChoice'];

export interface ViewColumn {
  readonly type: FieldTypeKey;
  readonly labelKey: string;
  /** Only where the server can sort by it. */
  readonly sort?: true;
  /** Only where the server can filter by it. */
  readonly filter?: true;
  /** The values of a `choice` or `multiChoice` column, and of no other. */
  readonly options?: readonly {
    readonly value: string;
    readonly labelKey: string;
    readonly tone?: 'neutral' | 'good' | 'warn' | 'bad';
  }[];
}

type Columns = Readonly<Record<string, ViewColumn>>;
/** What a view without params has. */
type NoFields = Readonly<Record<never, never>>;
/** `rows` is a list, `one` the figures or the state of one thing. */
type ViewKind = 'rows' | 'one';

/** A declared view: frozen, with the two names that code makes. */
export interface ModuleViewSpec<
  C extends Columns = Columns,
  P extends PartFields = PartFields,
  K extends ViewKind = ViewKind,
> {
  readonly module: string;
  readonly name: string;
  /** `<module>.<name>`: how a page names it. */
  readonly fullName: string;
  /** `views.<module>.<name>`: the procedure that serves it. */
  readonly procedure: string;
  readonly kind: K;
  readonly labelKey: string;
  readonly columns: C;
  /** The column that names a row. */
  readonly title: string;
  /** Empty when the view takes none. */
  readonly params: P;
  readonly defaultSort?: { readonly column: string; readonly dir: 'asc' | 'desc' };
  /** No longer served: a page that names it draws "not available". The name stays taken. */
  readonly retired?: true;
}

function checkColumn(part: string, name: string, column: ViewColumn): ViewColumn {
  if (!MEMBER_PATTERN.test(name)) refuse(`${part}: "${name}" is not the name of a column.`);
  const what = `column "${name}"`;
  checkRecord(part, what, column);
  checkMembers(part, what, column, ['type', 'labelKey', 'sort', 'filter', 'options']);
  if (!FIELD_TYPE_KEYS.includes(column.type)) {
    refuse(`${part}: "${String(column.type)}" of ${what} is not a field type.`);
  }
  checkKey(part, `labelKey of ${what}`, column.labelKey);
  checkOneOf(part, `sort of ${what}`, column.sort, [true]);
  checkOneOf(part, `filter of ${what}`, column.filter, [true]);
  if (!CHOICE_TYPES.includes(column.type)) {
    if (column.options !== undefined) {
      refuse(`${part}: ${what} has options, which only a choice column may have.`);
    }
    return Object.freeze({ ...column });
  }
  if (column.options === undefined || column.options.length === 0) {
    refuse(`${part}: the choice ${what} needs options.`);
  }
  const values = new Set<string>();
  for (const option of column.options) {
    const { value, labelKey, tone } = option;
    if (typeof value !== 'string' || value === '') {
      refuse(`${part}: an option of ${what} needs a value.`);
    }
    if (values.has(value)) refuse(`${part}: ${what} lists the option "${value}" twice.`);
    values.add(value);
    checkMembers(part, `option "${value}" of ${what}`, option, ['value', 'labelKey', 'tone']);
    checkKey(part, `labelKey of option "${value}" of ${what}`, labelKey);
    checkOneOf(part, `tone of option "${value}" of ${what}`, tone, [
      'neutral',
      'good',
      'warn',
      'bad',
    ]);
  }
  const options = Object.freeze(column.options.map((option) => Object.freeze({ ...option })));
  return Object.freeze({ ...column, options });
}

/** Declares a view. Throws a `ModulePartError` on a broken rule. */
export function defineView<
  const C extends Columns,
  const P extends PartFields = NoFields,
  const K extends ViewKind = ViewKind,
>(spec: {
  readonly module: string;
  readonly name: string;
  readonly kind: K;
  readonly labelKey: string;
  /** 1 to 40 columns by name. */
  readonly columns: C;
  readonly title: NoInfer<keyof C & string>;
  readonly params?: P;
  readonly defaultSort?: {
    readonly column: NoInfer<keyof C & string>;
    readonly dir: 'asc' | 'desc';
  };
  readonly retired?: true;
}): ModuleViewSpec<C, P, K> {
  const part = partName(spec.module, spec.name);
  if (spec.kind === undefined) refuse(`${part}: kind is missing.`);
  checkOneOf(part, 'kind', spec.kind, ['rows', 'one']);
  checkKey(part, 'labelKey', spec.labelKey);
  checkOneOf(part, 'retired', spec.retired, [true]);

  checkRecord(part, 'columns', spec.columns);
  const entries = Object.entries(spec.columns);
  if (entries.length === 0) refuse(`${part}: a view needs at least one column.`);
  if (entries.length > MAX_COLUMNS) {
    refuse(`${part}: a view has at most ${MAX_COLUMNS} columns, not ${entries.length}.`);
  }
  const columns = Object.freeze(
    Object.fromEntries(entries.map(([name, column]) => [name, checkColumn(part, name, column)])),
  ) as C;
  if (!Object.hasOwn(columns, spec.title)) {
    refuse(`${part}: title names "${String(spec.title)}", which is not a column.`);
  }
  const { defaultSort } = spec;
  if (defaultSort !== undefined) {
    if (!Object.hasOwn(columns, defaultSort.column)) {
      refuse(`${part}: defaultSort names "${String(defaultSort.column)}", which is not a column.`);
    }
    if (columns[defaultSort.column]?.sort !== true) {
      refuse(`${part}: defaultSort names "${defaultSort.column}", a column without sort.`);
    }
    if (defaultSort.dir === undefined) refuse(`${part}: defaultSort needs dir.`);
    checkOneOf(part, 'dir of defaultSort', defaultSort.dir, ['asc', 'desc']);
  }

  return Object.freeze({
    module: spec.module,
    name: spec.name,
    fullName: part,
    procedure: `views.${part}`,
    kind: spec.kind,
    labelKey: spec.labelKey,
    columns,
    title: spec.title,
    params: checkFields(part, 'param', spec.params ?? ({} as P)),
    ...(defaultSort && { defaultSort: Object.freeze({ ...defaultSort }) }),
    ...(spec.retired && { retired: spec.retired }),
  });
}
