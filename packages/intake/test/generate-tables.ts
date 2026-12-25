// The generated tables of KIMP9 (design part 40, 14.3): 1 to 12 columns, 0 to 60 rows, 1 to 4
// tables a proposal. Every other table is headed by the labels of one target of the fixtures and
// filled with cells of the fitting kind, so that a proposal has objects, references and values;
// the others take headers and cells from the pools of generate.ts. Seeded and without a clock.

import {
  applyPlan,
  type Cell,
  type ColumnProfile,
  detectColumns,
  loadDictionary,
  type OpenItem,
  type PlanObject,
  type ProposeHints,
  planIssues,
  planSchema,
  proposePlan,
  type SourceTable,
  type TargetField,
  type TargetType,
  type Transform,
} from '../src/index.ts';
import { TARGETS } from './fixtures/targets.ts';
import {
  cellText,
  createRandom,
  HOSTILE_TEXTS,
  isAppliedRow,
  LONG_TEXTS,
  ODD_NAMES,
  type Random,
  randomTransform,
  readableText,
} from './generate.ts';

/** The tables of one seed and the seeds of the run: 2,000 tables. */
export const TABLES_PER_SEED = 100;
export const TABLE_SEEDS: readonly number[] = Array.from({ length: 20 }, (_, i) => 5001 + i);

export interface GeneratedTables {
  tables: number;
  /** The objects of the proposed plans, their fields and the values read from their rows. */
  objects: number;
  fields: number;
  values: number;
  exceptions: string[];
  badShapes: string[];
}

const MAX_COLUMNS = 12;
const MAX_ROWS = 60;
const APPLIED_ROWS = 10;

const dictionary = loadDictionary(['en', 'sv']);

// ---- what one proposal shares, so that a reference finds its row

interface Spec {
  name: string;
  /** Null: a table of the pools. */
  target: TargetType | null;
  rows: number;
}

/** The own id and the name of row `n` of a type: what a reference to it holds. */
const idOf = (type: string, n: number) => `${type.slice(0, 1).toUpperCase()}-${n + 1}`;
const nameOf = (type: string, n: number) => `${type} ${['Acme', 'Berg', 'Lund'][n % 3]} ${n + 1}`;

// ---- columns of a target

interface Column {
  header: string;
  cell: (row: number) => Cell;
}

function transformOf(random: Random, field: TargetField): Transform {
  const decimal = random.pick(['.', ','] as const);
  const thousands = random.pick([undefined, ' ']);
  const signs = { decimal, ...(thousands !== undefined && { thousands }) };
  switch (field.type) {
    case 'number':
      return { kind: 'number', ...signs };
    case 'money':
      return { kind: 'money', ...signs, currency: { fixed: 'SEK' } };
    case 'date':
      return { kind: 'date', format: random.pick(['yyyy-MM-dd', 'dd/MM/yyyy', 'd MMM yyyy']) };
    case 'dateTime':
      return { kind: 'dateTime', format: 'yyyy-MM-dd HH:mm', zone: 'UTC' };
    case 'boolean':
      return random.chance(0.5)
        ? { kind: 'boolean', trueValues: ['yes'], falseValues: ['no'] }
        : { kind: 'boolean', trueValues: ['ja'], falseValues: ['nej'] };
    case 'choice':
    case 'multiChoice': {
      const labels = (field.options ?? []).map((option) => option.labels[0] as string);
      const map = Object.fromEntries(labels.map((label) => [label, { newOption: label }]));
      return field.type === 'choice'
        ? { kind: 'choice', map, other: 'new' }
        : { kind: 'multiChoice', separator: ';', map, other: 'new' };
    }
    case 'email':
    case 'url':
    case 'phone':
      return { kind: field.type };
    case 'user':
      return { kind: 'user', by: 'email' };
    default:
      return { kind: 'text' };
  }
}

/** Ids or names of rows of the referenced type: those of its table in this proposal, if any. */
function referenceCell(random: Random, type: string, specs: readonly Spec[]) {
  const there = specs.find((spec) => spec.target?.key === type);
  const rows = there === undefined ? MAX_ROWS : there.rows;
  const write = random.chance(0.6) ? idOf : nameOf;
  return (): Cell => (rows === 0 ? '' : write(type, random.below(Math.min(rows, 8))));
}

/** Amounts with two decimals, as a file writes them: all with their mark, or all without. */
function moneyColumn(random: Random) {
  const decimal = random.pick(['.', ',']);
  const mark = random.pick(['', ' kr', ' SEK', ' \u20ac']);
  return (): Cell => {
    if (random.chance(0.03)) return random.pick(HOSTILE_TEXTS);
    const cents = String(random.below(100)).padStart(2, '0');
    return `${random.below(100_000)}${decimal}${cents}${mark}`;
  };
}

function fieldColumn(random: Random, field: TargetField, specs: readonly Spec[], spec: Spec) {
  const type = spec.target?.key ?? '';
  if (field.type === 'reference') return referenceCell(random, field.referenceTo ?? '', specs);
  if (field.key === 'name') return (row: number): Cell => nameOf(type, row);
  if (field.type === 'money') return moneyColumn(random);
  const transform = transformOf(random, field);
  // Most columns are clean, so that their kind is found; a noisy one is damaged and hostile.
  const isNoisy = random.chance(0.15);
  return (): Cell => {
    if (isNoisy) return cellText(random, transform);
    if (random.chance(0.02)) return random.pick(HOSTILE_TEXTS);
    return random.chance(0.05) ? '' : readableText(random, transform);
  };
}

/** A header as a file may write a label: as it is, in capitals, with spaces or a colon. */
function writtenAs(random: Random, label: string): string {
  if (random.chance(0.8)) return label;
  return random.pick([label.toUpperCase(), ` ${label} `, `${label}:`, label.toLowerCase()]);
}

function targetColumns(random: Random, specs: readonly Spec[], spec: Spec): Column[] {
  const target = spec.target as TargetType;
  const language = random.below(2);
  const columns: Column[] = [];
  if (random.chance(0.8)) {
    columns.push({ header: 'ID', cell: (row) => idOf(target.key, row) });
  }
  // The first field and the references nearly always, the others now and then.
  const wanted = target.fields.filter((field, at) =>
    random.chance(at === 0 || field.type === 'reference' ? 0.9 : 0.45),
  );
  for (const field of wanted.length === 0 ? target.fields.slice(0, 1) : wanted) {
    if (columns.length === MAX_COLUMNS) break;
    columns.push({
      header: writtenAs(random, field.labels[language] ?? field.key),
      cell: fieldColumn(random, field, specs, spec),
    });
    if (field.type === 'money' && columns.length < MAX_COLUMNS && random.chance(0.2)) {
      columns.push({ header: 'Currency', cell: () => random.pick(['SEK', 'eur', 'USD']) });
    }
  }
  // Now and then a column no field has, under a header of the pools: a new field when allowed.
  if (columns.length < MAX_COLUMNS && random.chance(0.4)) {
    const transform = randomTransform(random, ['ID']);
    columns.push({ header: poolHeader(random), cell: () => readableText(random, transform) });
  }
  return columns;
}

// ---- columns of the pools

const EMPTY_LOOKING = ['', ' ', '\t\u00a0', '\u200b', '-', '\ufeff'];
/** Several of each normalize to one header. */
const REPEATED = [
  'Name',
  'name ',
  'NAME:',
  '_name_',
  'Email',
  'E-MAIL ',
  'e_mail',
  'Phone',
  'Amount',
  'ID',
  'Status',
  'Column1',
];

function poolHeader(random: Random): string {
  if (random.chance(0.01)) return random.pick(LONG_TEXTS);
  return random.pick(
    random.pick([ODD_NAMES, ODD_NAMES, HOSTILE_TEXTS, EMPTY_LOOKING, REPEATED, REPEATED]),
  );
}

function poolColumns(random: Random): Column[] {
  const headers = Array.from({ length: 1 + random.below(MAX_COLUMNS) }, () => poolHeader(random));
  return headers.map((header) => {
    const transform = randomTransform(random, headers);
    return { header, cell: (): Cell => cellText(random, transform) };
  });
}

// ---- one proposal

/** A table of the pools may have no name, an odd one or that of an earlier table. */
function poolName(random: Random, at: number): string {
  if (random.chance(0.7)) return `Table ${at + 1}`;
  return random.pick(['', 'Table 1', ...ODD_NAMES]);
}

function tableOf(random: Random, specs: readonly Spec[], spec: Spec): SourceTable {
  const columns = spec.target === null ? poolColumns(random) : targetColumns(random, specs, spec);
  return {
    name: spec.name,
    columns: columns.map(({ header }) => header),
    rows: Array.from({ length: spec.rows }, (_, row) => columns.map(({ cell }) => cell(row))),
  };
}

/** `count` tables; those at an even number of the run are headed by a target's labels. */
function generateTables(random: Random, first: number, count: number): SourceTable[] {
  const specs = Array.from({ length: count }, (_, at): Spec => {
    const target = (first + at) % 2 === 0 ? random.pick(TARGETS) : null;
    const name = target === null ? poolName(random, at) : `${target.key} ${at + 1}`;
    return { name, target, rows: random.below(MAX_ROWS + 1) };
  });
  return specs.map((spec) => tableOf(random, specs, spec));
}

/** Each hint absent, valid or broken. */
function generateHints(random: Random): ProposeHints {
  const hint = (good: string, broken: readonly string[]) => {
    if (random.chance(0.15)) return undefined;
    return random.chance(0.2) ? random.pick(broken) : good;
  };
  const defaultCountry = hint(random.pick(['SE', 'US', 'GB']), ['ZZ', 'se', '', '__proto__']);
  const defaultCurrency = hint(random.pick(['SEK', 'EUR']), ['sek', 'XQZ', '', 'constructor']);
  const zone = hint('Europe/Stockholm', ['Mars/Olympus', '', '__proto__']);
  return {
    ...(defaultCountry !== undefined && { defaultCountry }),
    ...(defaultCurrency !== undefined && { defaultCurrency }),
    ...(zone !== undefined && { zone }),
    allowNewFields: random.chance(0.5),
  };
}

// ---- shapes of detection

const KINDS: ReadonlySet<string> = new Set(
  (
    'empty text longText number money date dateTime boolean email phone url choice ' +
    'multiChoice identifier'
  ).split(' '),
);

const isText = (x: unknown) => typeof x === 'string' && x !== '';
const isTexts = (x: unknown) => Array.isArray(x) && x.length > 0 && x.every(isText);

/** The members a format may have. */
const FORMAT_OF: Record<string, (x: unknown) => boolean> = {
  date: isText,
  dateAlternatives: isTexts,
  decimal: (x) => x === '.' || x === ',',
  thousands: isText,
  currency: isText,
  separator: isText,
  trueValues: isTexts,
  falseValues: isTexts,
};
const isFormat = (format: object) =>
  Object.entries(format).every(
    ([key, value]) => Object.hasOwn(FORMAT_OF, key) && FORMAT_OF[key]?.(value),
  );

export const isProfileOf = (table: SourceTable, profiles: readonly ColumnProfile[]) =>
  profiles.length === table.columns.length &&
  profiles.every(
    ({ index, name, filled, distinct, kind, confidence, format, examples }, at) =>
      index === at &&
      name === table.columns[at] &&
      filled >= 0 &&
      filled <= table.rows.length &&
      distinct >= 0 &&
      distinct <= Math.min(filled, 1000) &&
      KINDS.has(kind) &&
      confidence >= 0 &&
      confidence <= 1 &&
      (format === undefined || isFormat(format)) &&
      examples.length <= 5 &&
      examples.every((example) => typeof example === 'string' && example.length <= 80),
  );

const COLUMN_ITEMS: ReadonlySet<string> = new Set([
  'column_unmatched',
  'date_order',
  'reference_unresolved',
]);

/** An open question names a table of the proposal and, unless its type is open, a column of it. */
export const isOpenItemOf = (tables: readonly SourceTable[], item: OpenItem): boolean =>
  tables.some(({ name, columns }) => {
    if (name !== item.table) return false;
    if (item.kind === 'type_unknown') return !('column' in item);
    return COLUMN_ITEMS.has(item.kind) && columns.includes(item.column);
  });

// ---- the run

function propose(tables: readonly SourceTable[], hints: ProposeHints, run: GeneratedTables) {
  const profiled = tables.map((table) => ({ table, profiles: detectColumns(table) }));
  for (const { table, profiles } of profiled) {
    if (!isProfileOf(table, profiles)) run.badShapes.push('a profile of detectColumns');
  }
  const { plan, open } = proposePlan({ tables: profiled, targets: TARGETS, dictionary, hints });
  if (!open.every((item) => isOpenItemOf(tables, item))) {
    run.badShapes.push(`open: ${JSON.stringify(open).slice(0, 300)}`);
  }
  const parsed = planSchema.safeParse(plan);
  if (!parsed.success) run.badShapes.push(`planSchema: ${parsed.error.message.slice(0, 300)}`);
  const errors = planIssues(plan, { tables, targets: TARGETS }).filter((i) => i.level === 'error');
  if (errors.length > 0) run.badShapes.push(`planIssues: ${JSON.stringify(errors).slice(0, 300)}`);
  return plan;
}

function apply(
  object: PlanObject,
  table: SourceTable,
  hints: ProposeHints,
  run: GeneratedTables,
): void {
  run.objects++;
  run.fields += object.fields.length;
  for (const row of table.rows.slice(0, APPLIED_ROWS)) {
    const applied = applyPlan(object, table.columns, row, hints);
    if (!isAppliedRow(applied, object)) {
      run.badShapes.push(`applyPlan: ${JSON.stringify(applied).slice(0, 300)}`);
      continue;
    }
    run.values += Object.keys(applied.values).length;
  }
}

export function runGeneratedTables(count: number, seed: number): GeneratedTables {
  const random = createRandom(seed);
  const run: GeneratedTables = {
    tables: 0,
    objects: 0,
    fields: 0,
    values: 0,
    exceptions: [],
    badShapes: [],
  };
  for (let proposal = 0; run.tables < count; proposal++) {
    const size = Math.min(1 + random.below(4), count - run.tables);
    const tables = generateTables(random, run.tables, size);
    const hints = generateHints(random);
    run.tables += size;
    const found = { exceptions: run.exceptions.length, badShapes: run.badShapes.length };
    try {
      for (const object of propose(tables, hints, run).objects) {
        const table = tables.find(({ name }) => name === object.source);
        if (table === undefined) run.badShapes.push('an object without its table');
        else apply(object, table, hints, run);
      }
    } catch (error) {
      run.exceptions.push(String(error).slice(0, 300));
    }
    // Say where each one came from.
    const at = (text: string) => `seed ${seed} proposal ${proposal}: ${text}`;
    run.exceptions.splice(
      found.exceptions,
      Infinity,
      ...run.exceptions.slice(found.exceptions).map(at),
    );
    run.badShapes.splice(
      found.badShapes,
      Infinity,
      ...run.badShapes.slice(found.badShapes).map(at),
    );
  }
  return run;
}
