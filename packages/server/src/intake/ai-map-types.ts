// The type of a table the rules did not know, when the model says it (SPEC Q40.63): the rules map
// that table as if they had known, and only then `mergeProposal` fills what is still open.
//
// - Of the answer only the choice is read. The type's key is the target's own string; a new type is
//   named after the table. No text of the model gets in.
// - The rules run for the settled tables alone; the other objects stay the same objects.
// - A type whose object the plan cannot take is dropped alone, and its table stays open.
// - It is pure: no input is changed.
import {
  type Dictionary,
  type IntakePlan,
  loadOrder,
  type OpenItem,
  type PlanField,
  type PlanIssueCode,
  type PlanObject,
  type ProposeHints,
  planIssues,
  planSchema,
  proposePlan,
  type SourceTable,
  type TargetField,
  type TargetType,
} from '@erp/intake';
import {
  type DropCode,
  type Dropped,
  type MapAnswer,
  newFieldFor,
  type Taken,
} from './ai-map-answer.ts';
import type { AskedTable, MapTable } from './ai-map-request.ts';
import { entryOf } from './ai-map-util.ts';

interface SettleOptions {
  asked: readonly AskedTable[];
  dictionary: Dictionary;
  hints?: ProposeHints;
}
export interface SettleResult {
  plan: IntakePlan;
  open: OpenItem[];
  taken: Taken[];
  dropped: Dropped[];
}

/** A table whose type the answer settles. */
interface Settled {
  table: MapTable;
  /** Its place in the file. */
  position: number;
  typeKey: string;
  /** The label of the type when it is a new one. */
  newLabel?: string;
}

/** The first of each name, with its place in the file. */
function byName(tables: readonly MapTable[]): Map<string, { table: MapTable; position: number }> {
  const out = new Map<string, { table: MapTable; position: number }>();
  tables.forEach((table, position) => {
    if (!out.has(table.table.name)) out.set(table.table.name, { table, position });
  });
  return out;
}

/** A key for a new type that no target, reference of a target or object of the plan has. */
function typeKeys(plan: IntakePlan, targets: readonly TargetType[]) {
  const taken = new Map<string, TargetField>();
  const take = (key: string) =>
    taken.set(key, {
      key,
      labels: [],
      type: 'text',
      required: false,
      writable: true,
      indexed: false,
    });
  for (const { key, fields } of targets) {
    take(key);
    // A type the caller may not see is still named by the references to it.
    for (const { referenceTo } of fields) if (referenceTo !== undefined) take(referenceTo);
  }
  for (const { target } of plan.objects) {
    take('typeKey' in target ? target.typeKey : target.newType.key);
  }
  // A type is named as a new field is: its label cut, its key from that, the next free one.
  return (name: string, position: number): { key: string; label: string } => {
    const column = { name, position, profile: undefined };
    const empty: PlanObject = {
      source: '',
      target: { typeKey: '' },
      match: { by: 'link' },
      fields: [],
    };
    const to = newFieldFor('text', column, empty, { version: 1, objects: [] }, taken);
    const { key, label } = 'newField' in to ? to.newField : { key: '', label: '' };
    take(key);
    // A name of blanks alone stays as it is: a type has a label.
    return { key, label: label || name.slice(0, 200) };
  };
}

/** Which types the answer settles, and why the others it gives are dropped. */
function choicesOf(
  plan: IntakePlan,
  answer: MapAnswer,
  targets: readonly TargetType[],
  tables: ReadonlyMap<string, { table: MapTable; position: number }>,
  { asked, hints }: SettleOptions,
): { settled: Settled[]; dropped: Dropped[] } {
  const typeOpen = new Set(asked.flatMap((one) => (one.typeOpen ? [one.source] : [])));
  const planned = new Set(plan.objects.map(({ source }) => source));
  const offered = new Map(targets.map((target) => [target.key, target]));
  const newKey = typeKeys(plan, targets);
  const seen = new Set<string>();
  const settled: Settled[] = [];
  const dropped: Dropped[] = [];

  for (const { source, typeKey, newType } of answer.tables) {
    if (seen.has(source)) continue;
    seen.add(source);
    const found = tables.get(source);
    const name = found?.table.table.name;
    const isOpen = name !== undefined && typeOpen.has(name) && !planned.has(name);
    const isNew = newType === true;
    // An item about the columns of a table gives neither.
    if (!isOpen && typeKey === null && !isNew) continue;
    const refuse = (code: DropCode) => dropped.push({ table: name ?? null, column: null, code });
    const target = typeKey === null || typeKey === '' ? undefined : offered.get(typeKey);
    if (found === undefined || name === undefined) refuse('unknown_table');
    else if (planned.has(name)) refuse('type_settled');
    else if (!isOpen) refuse('not_asked');
    else if ((typeKey !== null) === isNew) refuse('type_unclear');
    else if (isNew && hints?.allowNewFields !== true) refuse('new_type_not_allowed');
    else if (isNew) {
      const { key, label } = newKey(name, found.position);
      settled.push({ ...found, typeKey: key, newLabel: label });
    } else if (target === undefined) refuse('unknown_type');
    else settled.push({ ...found, typeKey: target.key });
  }
  return { settled: settled.sort((a, b) => a.position - b.position), dropped };
}

/**
 * The object with every new field's key free: one that another object of the type gives another
 * type or label gets the next free number.
 */
function withFreeKeys(
  object: PlanObject,
  plan: IntakePlan,
  { table }: MapTable,
  target: TargetType | undefined,
): PlanObject {
  const scope = JSON.stringify(object.target);
  const others = new Map<string, { type: string; label: string }>();
  for (const one of plan.objects) {
    if (JSON.stringify(one.target) !== scope) continue;
    for (const { to } of one.fields) {
      if ('newField' in to) others.set(to.newField.key, to.newField);
    }
  }
  const known = new Map(target?.fields.map((field) => [field.key, field]));
  const fields = [...object.fields];
  fields.forEach((field, at) => {
    const { to, from } = field;
    if (!('newField' in to) || !('column' in from)) return;
    const other = others.get(to.newField.key);
    if (other === undefined) return;
    if (other.type === to.newField.type && other.label === to.newField.label) return;
    const column = {
      name: from.column,
      position: table.columns.indexOf(from.column),
      profile: undefined,
    };
    const rest = { ...object, fields: fields.filter((_, n) => n !== at) };
    fields[at] = { ...field, to: newFieldFor(to.newField.type, column, rest, plan, known) };
  });
  return { ...object, fields };
}

/** How often each error occurs. Not where: the places move when an object goes in. */
function errorsOf(
  plan: IntakePlan,
  tables: readonly MapTable[],
  targets: readonly TargetType[],
): Map<PlanIssueCode, number> {
  const counts = new Map<PlanIssueCode, number>();
  const against = { tables: tables.map(({ table }) => table), targets };
  for (const { code, level } of planIssues(plan, against)) {
    if (level === 'error') counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return counts;
}

/** The plan with the object at its table's place in the file, or why it cannot take it. */
function insert(
  plan: IntakePlan,
  object: PlanObject,
  tables: readonly MapTable[],
  targets: readonly TargetType[],
  positions: ReadonlyMap<string, { position: number }>,
): IntakePlan | DropCode {
  const positionOf = (source: string) => positions.get(source)?.position ?? tables.length;
  const own = positionOf(object.source);
  const after = plan.objects.findIndex(({ source }) => positionOf(source) > own);
  const at = after === -1 ? plan.objects.length : after;
  const next: IntakePlan = { version: 1, objects: plan.objects.toSpliced(at, 0, object) };
  // Only the fact is read: the error's `path` holds texts of cells.
  if (!planSchema.safeParse(next).success) return 'too_large';
  const before = errorsOf(plan, tables, targets);
  for (const [code, count] of errorsOf(next, tables, targets)) {
    if (count > (before.get(code) ?? 0)) return code === 'too_large' ? 'too_large' : 'invalid_plan';
  }
  return next;
}

/** The texts of a column as the rules read them: trimmed, blank ones left out. */
function* textsOf({ rows }: SourceTable, position: number): Iterable<string> {
  for (const row of rows) {
    const cell = row?.[position];
    const text = typeof cell === 'string' ? cell.trim() : '';
    if (text !== '') yield text;
  }
}

/** Whether a column has no text twice, by table and position: each is read once a run. */
type Distinct = Map<SourceTable, Map<number, boolean>>;

function isDistinct(known: Distinct, table: SourceTable, position: number): boolean {
  const own = entryOf(known, table, () => new Map<number, boolean>());
  let distinct = own.get(position);
  if (distinct === undefined) {
    distinct = true;
    const seen = new Set<string>();
    for (const text of textsOf(table, position)) {
      distinct = !seen.has(text);
      if (!distinct) break; // most columns end here, after a few rows
      seen.add(text);
    }
    own.set(position, distinct);
  }
  return distinct;
}

/**
 * Whether a column of the table has every one of the values and no text twice. The values are
 * looked for first: that keeps nothing of a column of 100,000 other texts.
 */
function hasColumnWith(table: SourceTable, values: ReadonlySet<string>, known: Distinct): boolean {
  const first = new Set(table.columns);
  return table.columns.some((name, position) => {
    if (name === '' || !first.delete(name)) return false;
    const left = new Set(values);
    for (const text of textsOf(table, position)) {
      if (left.size === 0) break;
      left.delete(text);
    }
    return left.size === 0 && isDistinct(known, table, position);
  });
}

/**
 * Whether a reference of a settled table could as well mean a table that has its object already.
 * The rules saw the settled tables alone. In the whole file they make no reference when two tables
 * of the type have every value: `1` to `3` may be customers or suppliers.
 */
function isDoubtful(
  { table }: MapTable,
  { from, transform }: PlanField,
  typeKey: string | undefined,
  plan: IntakePlan,
  tables: ReadonlyMap<string, { table: MapTable }>,
  known: Distinct,
): boolean {
  if (transform.kind !== 'reference' || !('column' in from)) return false;
  const others = plan.objects.flatMap(({ source, target }) => {
    const other = 'typeKey' in target && target.typeKey === typeKey && tables.get(source);
    return other ? [other.table.table] : [];
  });
  if (others.length === 0) return false;
  const values = new Set(textsOf(table, table.columns.indexOf(from.column)));
  return others.some((other) => hasColumnWith(other, values, known));
}

/** What the rules leave open of a table, with the references that were not taken. */
function openLeft(
  { table }: MapTable,
  open: readonly OpenItem[],
  lost: readonly PlanField[],
): OpenItem[] {
  const own = open.filter((item) => item.table === table.name);
  if (lost.length === 0) return own;
  const items = [
    ...own,
    ...lost.flatMap(({ from }): OpenItem[] =>
      'column' in from
        ? [{ kind: 'reference_unresolved', table: table.name, column: from.column }]
        : [],
    ),
  ];
  const at = (item: OpenItem) => ('column' in item ? table.columns.indexOf(item.column) : -1);
  return items.sort((a, b) => at(a) - at(b));
}

/**
 * The open items in the order of the tables: a settled table has what the rules left open of it in
 * the place of its `type_unknown`.
 */
function openAfter(
  open: readonly OpenItem[],
  gained: ReadonlyMap<string, readonly OpenItem[]>,
  tables: ReadonlyMap<string, unknown>,
): OpenItem[] {
  if (gained.size === 0) return [...open];
  const items = new Map<string, OpenItem[]>([...tables.keys()].map((name) => [name, []]));
  for (const item of open) {
    const own = items.get(item.table);
    if (own === undefined) items.set(item.table, [item]);
    else own.push(item);
  }
  for (const [table, found] of gained) {
    const own = items.get(table) ?? [];
    const at = own.findIndex(({ kind }) => kind === 'type_unknown');
    items.set(table, at === -1 ? [...own, ...found] : own.toSpliced(at, 1, ...found));
  }
  return [...items.values()].flat();
}

/**
 * Takes the types the answer gives to tables that were asked for one, and maps those tables by the
 * rules. The fields of the answer are not read: `mergeProposal` takes them, on this result.
 */
export function settleTypes(
  plan: IntakePlan,
  open: readonly OpenItem[],
  answer: MapAnswer,
  targets: readonly TargetType[],
  tables: readonly MapTable[],
  options: SettleOptions,
): SettleResult {
  const positions = byName(tables);
  const { settled, dropped } = choicesOf(plan, answer, targets, positions, options);
  if (settled.length === 0) return { plan, open: [...open], taken: [], dropped };

  const made: TargetType[] = settled.flatMap(({ typeKey, newLabel }) =>
    newLabel === undefined ? [] : [{ key: typeKey, labels: [newLabel], fields: [] }],
  );
  const { dictionary, hints } = options;
  const proposed = proposePlan({
    tables: settled.map(({ table }) => table),
    targets: [...targets, ...made],
    dictionary,
    ...(hints !== undefined && { hints }),
    // `fromEntries`: a table may be called `__proto__`.
    types: Object.fromEntries(settled.map(({ table, typeKey }) => [table.table.name, typeKey])),
  });

  const objects = new Map(proposed.plan.objects.map((object) => [object.source, object]));
  // A referenced object goes in before the one that refers to it.
  const order = loadOrder(proposed.plan).levels.flat();
  const chosen = new Map(settled.map((one) => [one.table.table.name, one]));
  const rest = [...chosen.keys()].filter((name) => !objects.has(name));
  let next = plan;
  const known: Distinct = new Map();
  const gained = new Map<string, OpenItem[]>();
  const codes = new Map<string, DropCode>();
  // The rules make no object of a table without a name, and none past the limit of a plan.
  for (const name of rest) codes.set(name, name === '' ? 'invalid_plan' : 'too_large');
  for (const source of order) {
    const object = objects.get(source);
    const one = chosen.get(source);
    if (object === undefined || one === undefined) continue;
    const { typeKey, newLabel, table } = one;
    const lost = object.fields.filter(
      (field) =>
        field.transform.kind === 'reference' &&
        (codes.has(field.transform.object) ||
          isDoubtful(
            table,
            field,
            chosen.get(field.transform.object)?.typeKey,
            plan,
            positions,
            known,
          )),
    );
    const whole: PlanObject = {
      ...object,
      ...(newLabel !== undefined && { target: { newType: { key: typeKey, label: newLabel } } }),
      fields: object.fields.filter((field) => !lost.includes(field)),
    };
    const target = newLabel === undefined ? targets.find(({ key }) => key === typeKey) : undefined;
    const inserted = insert(
      next,
      withFreeKeys(whole, next, table, target),
      tables,
      targets,
      positions,
    );
    if (typeof inserted === 'string') {
      codes.set(source, inserted);
      continue;
    }
    next = inserted;
    gained.set(source, openLeft(table, proposed.open, lost));
  }

  const taken: Taken[] = [];
  for (const name of chosen.keys()) {
    const code = codes.get(name);
    if (code === undefined) taken.push({ table: name, column: null });
    else dropped.push({ table: name, column: null, code });
  }
  return { plan: next, open: openAfter(open, gained, positions), taken, dropped };
}
