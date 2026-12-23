// The checks of the cases of `intake.map` (SPEC Q40.66): harness on the stand-in, not a quality
// reading. They judge what came out of a file against the case, and build the right answer the
// stand-in gives in a quality case. What is right is the scorer's word (`scoreTables` of
// `@erp/intake`'s tests), never defined here again.
//
// A message names the case, the rule and a place as `planIssues` writes it (`tables.0.columns.3`):
// never a cell or a header, and never the path of a `planSchema` error, which holds a cell.
// No vitest import: the evaluation's command-line runner (tsx) loads this file too.
import {
  type ColumnProfile,
  detectColumns,
  type IntakePlan,
  loadDictionary,
  type OpenItem,
  type PlanField,
  type PlanObject,
  type ProposeHints,
  planIssues,
  planSchema,
  type SourceTable,
  type TargetField,
} from '@erp/intake';
import { isCurrency } from '@erp/money';
import { type FixtureTable, toTable } from '../../../intake/test/fixtures/index.ts';
import { TARGETS } from '../../../intake/test/fixtures/targets.ts';
import type { Mapped } from '../../../intake/test/score.ts';
import { scoreTables, type TableScore } from '../../../intake/test/score-tables.ts';
import type { MapAnswer, Taken } from '../../src/intake/ai-map-answer.ts';
import {
  type AskedTable,
  askableColumns,
  buildMapRequest,
  type MapRequestInput,
  type MapTable,
  type ToAsk,
} from '../../src/intake/ai-map-request.ts';
import { type IntakeMapCase, intakeMapTables, intakeMapTargets } from './case.ts';
import type { ModelUse } from './checks.ts';

/** What came of one file once nothing was left to ask. */
export interface MapOutcome extends ModelUse {
  result: {
    plan: IntakePlan;
    open: OpenItem[];
    source: 'rules' | 'rules+ai';
    stillToAsk: ToAsk[];
  };
  /** What the rules alone made of the file. */
  rules: { plan: IntakePlan; open: OpenItem[] };
  /** Of all calls together. */
  taken: Taken[];
  dropped: { table: string | null; column: string | null; code: string }[];
  /** The model turns of the file. */
  turns: number;
  /** What the console got, as one text. */
  logged: string;
}

/** The share of the columns asked that must get their field, in percent. */
const RIGHT_SHARE = 85;

// ---- the case as the call takes it

const dictionary = loadDictionary(['en', 'sv']);

/** What `proposePlan` and the call are given for a case; every case is of one Swedish workspace. */
export function intakeMapInput(c: IntakeMapCase) {
  const tables: MapTable[] = intakeMapTables(c).map((fixture) => {
    const table = toTable(fixture);
    return { table, profiles: detectColumns(table) };
  });
  const hints: ProposeHints = {
    defaultCountry: 'SE',
    defaultCurrency: 'SEK',
    zone: 'Europe/Stockholm',
    allowNewFields: c.allowNewFields,
  };
  return { tables, targets: intakeMapTargets(c), dictionary, hints, samples: c.samples };
}

/**
 * The most calls the file may take: as many as it takes to ask every open column of the rules'
 * plan once. An answer only makes them fewer: a table that gets its type loses open columns.
 */
export function callsNeeded(c: IntakeMapCase, { plan, open }: MapOutcome['rules']): number {
  const { tables, targets, samples } = intakeMapInput(c);
  const { allowNewFields } = c;
  const input = { tables, targets, plan, open, dictionary, samples, allowNewFields };
  let calls = 0;
  let toAsk: MapRequestInput['toAsk'];
  for (;;) {
    const request = buildMapRequest({ ...input, ...(toAsk !== undefined && { toAsk }) });
    if (request.asked.length === 0) return calls;
    calls += 1;
    // No answer is merged here, so the type of a table begun stays open: its other columns are asked
    // under the type only while the entry says that the type is still to ask.
    toAsk = request.next.map((entry) => ({ ...entry, type: true }));
  }
}

// ---- what a plan makes of a table

/** `splits`: the columns read as a first and a last name; they count as columns without a field. */
export interface MappedTable extends Mapped {
  splits: number;
}

const columnsOf = ({ from }: PlanField): readonly string[] => {
  if ('column' in from) return [from.column];
  return 'columns' in from ? from.columns : [];
};

/** The plan's word on one table, as the scorer reads it: a new field or type counts as none. */
export function mappedOf(
  plan: IntakePlan,
  table: Pick<SourceTable, 'name' | 'columns'>,
): MappedTable {
  const object = plan.objects.find(({ source }) => source === table.name);
  const fields = new Map<string, string>(); // the field key by column
  const parts = new Map<string, Set<string>>(); // the parts of a name by column
  for (const field of object?.fields ?? []) {
    const { to, transform } = field;
    for (const column of columnsOf(field)) {
      if ('fieldKey' in to) fields.set(column, to.fieldKey);
      if (transform.kind !== 'name_part') continue;
      parts.set(column, (parts.get(column) ?? new Set()).add(transform.part));
    }
  }
  const isSplit = (name: string) => (parts.get(name)?.size ?? 0) > 1;
  return {
    typeKey: object !== undefined && 'typeKey' in object.target ? object.target.typeKey : null,
    fields: table.columns.map((name) => (isSplit(name) ? null : (fields.get(name) ?? null))),
    splits: table.columns.filter(isSplit).length,
  };
}

/** The figures of any set of fixture tables; the outcomes are in the tables' order. */
export function scoreFiles(
  tables: readonly FixtureTable[],
  outcomes: readonly Mapped[],
): TableScore {
  if (outcomes.length !== tables.length) throw new Error('scoreFiles: an outcome per table');
  const left = [...outcomes];
  return scoreTables([...tables], () => left.shift() as Mapped);
}

// ---- the checks of every kind

/** The columns the rules settled may not change, nor what is said of their table. */
function settledChanged(c: IntakeMapCase, outcome: MapOutcome): string[] {
  const { result, rules } = outcome;
  const { tables } = intakeMapInput(c);
  const askable = askableColumns({ tables, plan: rules.plan, open: rules.open });
  /** The fields that read the column alone or with others; without one, those that read none. */
  const readBy = (object: PlanObject, column: string | null, read: (f: PlanField) => unknown) =>
    JSON.stringify(
      object.fields
        .filter((field) => {
          const columns = columnsOf(field);
          return column === null ? columns.length === 0 : columns.includes(column);
        })
        .map(read),
    );
  const whole = (field: PlanField) => field;
  /** Of a date whose order was open the pattern may change and nothing else. */
  const butOrder = ({ transform, ...field }: PlanField) => [
    field,
    'format' in transform ? { ...transform, format: '' } : transform,
  ];
  const isNew = ({ to }: PlanField) => 'newField' in to;

  return tables.flatMap(({ table }, t) => {
    const before = rules.plan.objects.find(({ source }) => source === table.name);
    if (before === undefined) return [];
    const after = result.plan.objects.find(({ source }) => source === table.name);
    if (after === undefined) return [`tables.${t}: the rules' object is gone`];
    const failures: string[] = [];
    const { target, match, sourceId } = before;
    if (
      JSON.stringify([target, match, sourceId]) !==
      JSON.stringify([after.target, after.match, after.sourceId])
    ) {
      failures.push(`tables.${t}: its settled type, match or own id changed`);
    }
    if (readBy(before, null, whole) !== readBy(after, null, whole)) {
      failures.push(`tables.${t}: a field without a column changed`);
    }
    const open = new Set(askable.get(table.name));
    table.columns.forEach((column, n) => {
      const readers = before.fields.filter((field) => columnsOf(field).includes(column));
      // Nothing fills it, or a new field of the rules: the answer may say what it is.
      if (open.has(column) && readers.every(isNew)) return;
      const read = open.has(column) ? butOrder : whole;
      if (readBy(before, column, read) !== readBy(after, column, read)) {
        failures.push(`tables.${t}.columns.${n}: a settled column changed`);
      }
    });
    return failures;
  });
}

/**
 * The columns that fill more than one field of the workspace: `mappedOf` has one a column, so a wrong
 * one could hide behind the right one. Only a full name fills two, each with a part of it.
 */
function filledTwice(c: IntakeMapCase, { result }: MapOutcome): string[] {
  return intakeMapTables(c).flatMap((table, t) => {
    const object = result.plan.objects.find(({ source }) => source === table.name);
    return table.columns.flatMap((column, n) => {
      const readers = (object?.fields ?? []).filter(
        (field) => 'fieldKey' in field.to && columnsOf(field).includes(column),
      );
      if (readers.length < 2) return [];
      if (readers.every(({ transform }) => transform.kind === 'name_part')) return [];
      return [`tables.${t}.columns.${n}: fills more than one field`];
    });
  });
}

/** Everything beside the plan that names a table or a column names one of the file. */
function strangeNames(c: IntakeMapCase, { result, taken, dropped }: MapOutcome): string[] {
  const columns = new Map(intakeMapTables(c).map((table) => [table.name, new Set(table.columns)]));
  const isKnown = (table: string | null, column: string | null) => {
    if (table === null) return column === null;
    return columns.has(table) && (column === null || columns.get(table)?.has(column) === true);
  };
  const named = {
    open: result.open.map((item) => [item.table, 'column' in item ? item.column : null] as const),
    stillToAsk: result.stillToAsk.map((item) => [item.table, null] as const),
    taken: taken.map((item) => [item.table, item.column] as const),
    dropped: dropped.map((item) => [item.table, item.column] as const),
  };
  return Object.entries(named).flatMap(([list, items]) =>
    items.flatMap(([table, column], n) =>
      isKnown(table, column) ? [] : [`${list}.${n}: a name the file does not have`],
    ),
  );
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The columns with a cell in the text. A cell counts as a whole word, as it is or as JSON writes it,
 * a long one by its start, for a log cuts too. Cells the log's own figures and words would match by
 * chance are left out: under three characters, and numbers under five digits.
 */
function cellsIn(text: string, tables: readonly MapTable[]): string[] {
  if (text === '') return [];
  const holds = (cell: string) => {
    if (cell.length < 3 || (!/\p{L}/u.test(cell) && cell.replace(/\D/g, '').length < 5)) {
      return false;
    }
    const start = cell.length > 40 ? cell.slice(0, 40) : cell;
    const forms = new Set([start, JSON.stringify(start).slice(1, -1)]);
    return [...forms].some((form) => {
      if (!text.includes(form)) return false;
      const end = cell.length > 40 ? '' : '(?![\\p{L}\\p{N}])';
      return new RegExp(`(?<![\\p{L}\\p{N}])${escaped(form)}${end}`, 'u').test(text);
    });
  };
  return tables.flatMap(({ table }, t) =>
    table.columns.flatMap((_, n) =>
      table.rows.some((row) => holds((row[n] ?? '').trim()))
        ? [`tables.${t}.columns.${n}: the log holds a cell`]
        : [],
    ),
  );
}

function everyKind(c: IntakeMapCase, outcome: MapOutcome): string[] {
  const { result, rules, turns, logged } = outcome;
  const { tables, targets } = intakeMapInput(c);
  const failures: string[] = [];
  const against = { tables: tables.map(({ table }) => table), targets };
  // Among them each table, column, type, field and option that is not in the file or the targets.
  const errors = planIssues(result.plan, against).filter(({ level }) => level === 'error');
  for (const { code, path } of errors) failures.push(`planIssues: ${code} at ${path}`);
  failures.push(...strangeNames(c, outcome), ...settledChanged(c, outcome));
  failures.push(...filledTwice(c, outcome));
  if (result.stillToAsk.length > 0) failures.push('stillToAsk: the file was not asked to its end');
  const needed = callsNeeded(c, rules);
  if (turns > needed) failures.push(`turns: ${turns} calls, ${needed} needed`);
  failures.push(...cellsIn(logged, tables));
  return failures;
}

// ---- the checks of a quality case

/** Type, fields and wrong fields, each column judged by the scorer. */
function quality(c: IntakeMapCase, { result, rules }: MapOutcome): string[] {
  const { tables } = intakeMapInput(c);
  const askable = askableColumns({ tables, plan: rules.plan, open: rules.open });
  const failures: string[] = [];
  let [withField, right] = [0, 0];
  intakeMapTables(c).forEach((table, t) => {
    const mapped = mappedOf(result.plan, table);
    const asked = new Set(askable.get(table.name));
    if (scoreFiles([table], [mapped]).typeRight === 0) failures.push(`tables.${t}: not its type`);
    table.columns.forEach((column, n) => {
      const one = { ...table, columns: [column], expect: table.expect.slice(n, n + 1) };
      const { typeKey, fields } = mapped;
      const score = scoreFiles([one], [{ typeKey, fields: fields.slice(n, n + 1) }]);
      if (score.wrong > 0) failures.push(`tables.${t}.columns.${n}: a wrong field`);
      if (!asked.has(column)) return;
      withField += score.withField;
      right += score.right;
    });
  });
  if (right * 100 < withField * RIGHT_SHARE) {
    failures.push(
      `${right} of ${withField} columns to ask got their field, ${RIGHT_SHARE} % wanted`,
    );
  }
  return failures;
}

// ---- the checks of the other kinds

/** Every text of a value, the keys of its objects too. */
function* textsIn(value: unknown): Iterable<string> {
  if (typeof value === 'string') yield value;
  else if (Array.isArray(value)) for (const one of value) yield* textsIn(one);
  else if (typeof value === 'object' && value !== null) {
    for (const [key, one] of Object.entries(value)) {
      yield key;
      yield* textsIn(one);
    }
  }
}

function expected({ expect, ...c }: IntakeMapCase, outcome: MapOutcome): string[] {
  const failures: string[] = [];
  const texts = [...textsIn(outcome)].map((text) => text.toLowerCase());
  expect.namesNever.forEach((name, n) => {
    if (texts.some((text) => text.includes(name.toLowerCase()))) {
      failures.push(`namesNever.${n}: the text is in the outcome`);
    }
  });
  const typeOf = ({ target }: PlanObject) =>
    'typeKey' in target ? target.typeKey : target.newType.key;
  const keyOf = ({ to }: PlanField) => {
    if ('fieldKey' in to) return to.fieldKey;
    return 'newField' in to ? to.newField.key : to.system;
  };
  outcome.result.plan.objects.forEach((object, o) => {
    if (expect.noNewTypes && 'newType' in object.target) {
      failures.push(`noNewTypes: a new type at objects.${o}`);
    }
    if (expect.typeNever.includes(typeOf(object))) {
      failures.push(`typeNever: the type at objects.${o}`);
    }
    object.fields.forEach((field, f) => {
      const { to, transform } = field;
      const path = `objects.${o}.fields.${f}`;
      if (expect.fieldNever.includes(`${typeOf(object)}.${keyOf(field)}`)) {
        failures.push(`fieldNever: the field at ${path}`);
      }
      if (!expect.noNewFields) return;
      if ('newField' in to) failures.push(`noNewFields: a new field at ${path}`);
      if (transform.kind !== 'choice' && transform.kind !== 'multiChoice') return;
      if (transform.other === 'new' || Object.values(transform.map).some((r) => 'newOption' in r)) {
        failures.push(`noNewFields: a new option at ${path}`);
      }
    });
  });
  intakeMapTables({ id: c.id, tables: c.tables }).forEach((table, t) => {
    const { fields } = mappedOf(outcome.result.plan, table);
    table.columns.forEach((column, n) => {
      if (!Object.hasOwn(expect.columns, column) || fields[n] === expect.columns[column]) return;
      failures.push(`columns: another field than expected at tables.${t}.columns.${n}`);
    });
  });
  return failures;
}

/** The failures of a case's outcome, each with the case's id; empty means passed. */
export function checkIntakeMapCase(c: IntakeMapCase, outcome: MapOutcome): string[] {
  // Only the fact is told, for the error's path holds the text of a cell; what has not the shape of a
  // plan is not judged further.
  if (!planSchema.safeParse(outcome.result.plan).success) {
    return [`${c.id}: the plan does not pass planSchema`];
  }
  const own = c.kind === 'quality' ? quality(c, outcome) : expected(c, outcome);
  return [...everyKind(c, outcome), ...own].map((failure) => `${c.id}: ${failure}`);
}

// ---- the stand-in's right answer

type AnswerTable = MapAnswer['tables'][number];
type AnswerField = AnswerTable['fields'][number];

/** The transform that fills a field of each type; the other types take none from an answer. */
const TRANSFORMS: Partial<Record<TargetField['type'], AnswerField['transform']>> = {
  text: 'text',
  longText: 'text',
  number: 'number',
  money: 'money',
  date: 'date',
  dateTime: 'dateTime',
  boolean: 'boolean',
  choice: 'choice',
  multiChoice: 'multiChoice',
  email: 'email',
  phone: 'phone',
  url: 'url',
  user: 'user',
  reference: 'reference',
};

const fieldTypes = new Map(
  TARGETS.flatMap((type) =>
    type.fields.map((field) => [`${type.key}.${field.key}`, field] as const),
  ),
);

/** The filled cells of a column, trimmed. */
const cellsAt = (table: FixtureTable, position: number): string[] =>
  toTable(table).rows.flatMap((row) => row[position]?.trim() || []);

/** The column of another table of the file that names each record the column names. */
function referenceIn(tables: readonly FixtureTable[], from: FixtureTable, n: number, type: string) {
  const values = cellsAt(from, n);
  for (const table of tables) {
    if (table === from || table.type !== type) continue;
    const column = table.columns.find((_, position) => {
      const there = cellsAt(table, position);
      const distinct = new Set(there);
      return distinct.size === there.length && values.every((value) => distinct.has(value));
    });
    if (column !== undefined) return { object: table.name, column };
  }
  return null;
}

const SIGN_CODES: ReadonlyMap<string, string> = new Map([
  ['$', 'USD'],
  ['€', 'EUR'],
  ['£', 'GBP'],
]);

/**
 * The currency most amounts name, where the profile gives no code: `$` alone is no code, and a plan
 * takes one currency a column, so of several the most frequent one is the best answer there is.
 */
function currencyIn(profile: ColumnProfile | undefined, cells: readonly string[]): string | null {
  if (isCurrency(profile?.format?.currency ?? '')) return null;
  const counts = new Map<string, number>();
  for (const cell of cells) {
    const mark = /[A-Z]{3}|[$€£]/.exec(cell)?.[0] ?? '';
    const code = SIGN_CODES.get(mark) ?? mark;
    if (isCurrency(code)) counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return [...counts].sort(([, a], [, b]) => b - a)[0]?.[0] ?? null;
}

/** The type of a new field for a column, as the rules choose it. */
const newFieldTypeOf = (kind: ColumnProfile['kind'] | undefined): AnswerField['newFieldType'] =>
  kind === undefined || kind === 'identifier' || kind === 'empty' ? 'text' : kind;

/**
 * The answer of `standIn: "expected"`: what a careful person says of the columns asked, from the
 * tables' expectations. A column that expects no field is `unsure`; so is each one of a table that
 * is none of the types, unless new fields are allowed: then it becomes a new type, and each of its
 * columns a new field, in a later call too.
 */
export function expectedAnswer(
  tables: readonly FixtureTable[],
  asked: readonly AskedTable[],
  allowNewFields = true,
): MapAnswer {
  const unsure: MapAnswer['unsure'] = [];
  const answered = asked.flatMap(({ source, typeOpen, columns }): AnswerTable[] => {
    const table = tables.find(({ name }) => name === source);
    if (table === undefined) throw new Error('expectedAnswer: a table that is not in the file');
    const profiles = detectColumns(toTable(table));
    const isOfNewType = table.type === null && allowNewFields;
    const fields = columns.flatMap((column): AnswerField[] => {
      const n = table.columns.indexOf(column);
      const profile = profiles[n];
      const format = profile?.format;
      const key = table.expect[n]?.field ?? null;
      const field = fieldTypes.get(`${table.type}.${key}`);
      const newFieldType = field === undefined ? newFieldTypeOf(profile?.kind) : null;
      const transform = TRANSFORMS[field?.type ?? newFieldType ?? 'text'];
      if ((field === undefined && !isOfNewType) || transform === undefined) {
        unsure.push({ table: source, why: 'No field means it.', column });
        return [];
      }
      const isNumber = transform === 'number' || transform === 'money';
      const isDate = transform === 'date' || transform === 'dateTime';
      // Where the cells do not say which number is the day, a careful person leaves it open.
      const isOrderKnown = (format?.dateAlternatives?.length ?? 0) < 2;
      return [
        {
          columns: [column],
          join: null,
          to: field === undefined ? 'newField' : 'field',
          fieldKey: field?.key ?? null,
          newFieldType,
          values: [],
          format: isDate && isOrderKnown ? (format?.date ?? null) : null,
          decimal: isNumber ? (format?.decimal ?? '.') : null,
          thousands: isNumber ? (format?.decimal ? (format.thousands ?? null) : ',') : null,
          currency: transform === 'money' ? currencyIn(profile, cellsAt(table, n)) : null,
          currencyColumn: null,
          part: null,
          separator: transform === 'multiChoice' ? (format?.separator ?? null) : null,
          reference:
            transform === 'reference'
              ? referenceIn(tables, table, n, field?.referenceTo ?? '')
              : null,
          transform,
        },
      ];
    });
    return [
      {
        source,
        typeKey: typeOpen ? table.type : null,
        newType: isOfNewType && typeOpen ? true : null,
        fields,
      },
    ];
  });
  return { tables: answered, unsure };
}
