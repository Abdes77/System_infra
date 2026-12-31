// What a published block will ask of stored totals (docs/design/part-32.md, 2.3, 2.17 step 1 and
// 4.2): a shape is the type, the date field, the dimensions and the measured fields, or the reason
// the block cannot be planned. Settings come from published configuration and can be old or odd, so
// an extractor reads them defensively and never throws; a publish never fails because of a block.
import { FIELD_TYPES, type RecordTypeDef, type SchemaView } from '@erp/records';
import { parseExpr } from '@erp/records/expr';
import {
  constrainedFields,
  storedTypeIn,
  type TotalsShape,
  type TypeOfField,
} from '@erp/records/rollup-plan';

type Unplannable = Extract<TotalsShape, { unplannable: unknown }>['unplannable'];

/** Turns the settings of one block of a type into shapes; may throw nothing it cannot recover. */
export type ShapesExtractor = (settings: unknown, type: RecordTypeDef) => TotalsShape[];

const extractors = new Map<string, ShapesExtractor>();

/** Registers the extractor of a block type; a later registration for the same type replaces it. */
export function defineTotalsShapes(blockType: string, extract: ShapesExtractor): void {
  extractors.set(blockType, extract);
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const member = (value: Record<string, unknown>, key: string): unknown =>
  Object.hasOwn(value, key) ? value[key] : undefined;

/**
 * The shapes of one block. Unknown block type: none. Settings that are not an object or have no
 * text `typeId`: `settings`; a type the schema does not have: `type`; else the extractor's own
 * result (an extractor that throws anyway gives `settings`).
 */
export function totalsShapesOf(
  node: { type: string; settings: unknown },
  schema: SchemaView,
): TotalsShape[] {
  const extract = extractors.get(node.type);
  if (!extract) return [];
  const settings = node.settings;
  let typeId: unknown;
  try {
    typeId = isObject(settings) ? member(settings, 'typeId') : undefined;
  } catch {
    typeId = undefined;
  }
  if (typeof typeId !== 'string') return [{ typeId: null, unplannable: 'settings' }];
  const type = schema.types.find((t) => t.id === typeId);
  if (!type) return [{ typeId, unplannable: 'type' }];
  try {
    return extract(settings, type);
  } catch {
    return [{ typeId, unplannable: 'settings' }];
  }
}

/** What an extractor collects before it makes the shape. */
interface Wants {
  dateFields: Set<string>;
  dims: Set<string>;
  measures: Set<string>;
}

const wants = (): Wants => ({ dateFields: new Set(), dims: new Set(), measures: new Set() });

const MEASURE_FNS: ReadonlySet<unknown> = new Set(['count', 'sum', 'avg']);
const PERIODS: ReadonlySet<unknown> = new Set(['day', 'week', 'month', 'quarter', 'year']);

const info = (typeOf: TypeOfField, ref: string) => {
  const t = typeOf(ref);
  return t !== undefined && Object.hasOwn(FIELD_TYPES, t) ? { type: t, ...FIELD_TYPES[t] } : null;
};

/** The measure `{ fn, field? }`: its measured field, or the reason. */
function readMeasure(measure: unknown, typeOf: TypeOfField, into: Wants): Unplannable | null {
  if (!isObject(measure)) return 'measure';
  const fn = member(measure, 'fn');
  if (!MEASURE_FNS.has(fn)) return 'measure';
  if (fn === 'count') return null;
  const field = member(measure, 'field');
  if (typeof field !== 'string') return 'measure';
  if (!info(typeOf, field)?.totalable) return 'measure';
  into.measures.add(field);
  return null;
}

/** The optional `filter`: the dimensions and date field its reducible atoms give, or `filter`. */
function readFilter(filter: unknown, typeOf: TypeOfField, into: Wants): Unplannable | null {
  if (filter === undefined) return null;
  let constrained: { sets: string[]; ranges: string[] } | null;
  try {
    constrained = constrainedFields(parseExpr(filter), typeOf);
  } catch {
    return 'filter';
  }
  if (!constrained) return 'filter';
  for (const ref of constrained.sets) {
    const f = info(typeOf, ref);
    if (f?.type === 'date') into.dateFields.add(ref);
    // The store never groups by `id`; a date-time has no exact bucket for one value.
    else if (f?.groupable && ref !== 'id') into.dims.add(ref);
    else return 'filter';
  }
  for (const ref of constrained.ranges) {
    const t = info(typeOf, ref)?.type;
    if (t === 'date' || t === 'dateTime') into.dateFields.add(ref);
    else return 'filter';
  }
  return null;
}

/** The `groupBy` `{ field, period? }` of a chart: a date field or a dimension, or `group`. */
function readGroupBy(groupBy: unknown, typeOf: TypeOfField, into: Wants): Unplannable | null {
  if (!isObject(groupBy)) return 'group';
  const field = member(groupBy, 'field');
  if (typeof field !== 'string') return 'group';
  const f = info(typeOf, field);
  if (!f) return 'group';
  const period = member(groupBy, 'period');
  if (period !== undefined) {
    if (!PERIODS.has(period) || !f.periods) return 'group';
    into.dateFields.add(field);
  } else if (f.type === 'date') {
    into.dateFields.add(field);
  } else if (f.groupable && field !== 'id') {
    into.dims.add(field);
  } else {
    return 'group';
  }
  return null;
}

/** A date range on `fieldId`: it must name a date or date-time field, which is the date field. */
function readDateField(fieldId: unknown, typeOf: TypeOfField, into: Wants): Unplannable | null {
  const t = typeof fieldId === 'string' ? info(typeOf, fieldId)?.type : undefined;
  // Else the block reads nothing (`blockFilter`, `compareNeeds` of the report blocks).
  if (t !== 'date' && t !== 'dateTime') return 'filter';
  into.dateFields.add(fieldId as string);
  return null;
}

/** The shape of what was collected, or the reason the block cannot be planned. */
function shapeOf(type: RecordTypeDef, w: Wants, failed: Unplannable | null): TotalsShape[] {
  if (failed) return [{ typeId: type.id, unplannable: failed }];
  if (w.dateFields.size > 1) return [{ typeId: type.id, unplannable: 'dateFields' }];
  return [
    {
      typeId: type.id,
      dateField: [...w.dateFields][0] ?? null,
      dims: [...w.dims].sort(),
      measures: [...w.measures].sort(),
    },
  ];
}

type Step = (s: Record<string, unknown>, typeOf: TypeOfField, into: Wants) => Unplannable | null;

/** The reasons are tried in the order of the steps: measure, filter, range, groupings. */
function plan(settings: unknown, type: RecordTypeDef, steps: Step[]): TotalsShape[] {
  const w = wants();
  // A computed field reads as unknown here: the block is unplannable and stays live.
  const typeOf = storedTypeIn(type);
  if (!isObject(settings)) return [{ typeId: type.id, unplannable: 'settings' }];
  for (const step of steps) {
    const failed = step(settings, typeOf, w);
    if (failed) return shapeOf(type, w, failed);
  }
  return shapeOf(type, w, null);
}

const measureStep: Step = (s, typeOf, into) => readMeasure(member(s, 'measure'), typeOf, into);
const filterStep: Step = (s, typeOf, into) => readFilter(member(s, 'filter'), typeOf, into);
const groupStep =
  (name: string): Step =>
  (s, typeOf, into) =>
    readGroupBy(member(s, name), typeOf, into);
const optionalGroupStep =
  (name: string): Step =>
  (s, typeOf, into) =>
    member(s, name) === undefined ? null : groupStep(name)(s, typeOf, into);

/** The `measures` of a table: 1 to 10 measures. */
const measuresStep: Step = (s, typeOf, into) => {
  const measures = member(s, 'measures');
  if (!Array.isArray(measures) || measures.length < 1 || measures.length > 10) return 'measure';
  for (const measure of measures) {
    const failed = readMeasure(measure, typeOf, into);
    if (failed) return failed;
  }
  return null;
};

/** The optional `range` of a report block. */
const rangeStep: Step = (s, typeOf, into) => {
  const range = member(s, 'range');
  if (range === undefined) return null;
  return isObject(range) ? readDateField(member(range, 'fieldId'), typeOf, into) : 'filter';
};
/** The date field a comparison always bounds. */
const dateFieldStep: Step = (s, typeOf, into) =>
  readDateField(member(s, 'dateFieldId'), typeOf, into);

// `figure`: a filter and a measure. `chart`: also a group key.
defineTotalsShapes('figure', (settings, type) => plan(settings, type, [measureStep, filterStep]));
defineTotalsShapes('chart', (settings, type) =>
  plan(settings, type, [measureStep, filterStep, groupStep('groupBy')]),
);

// The report blocks. One shape covers all queries of a block: a rollup with both dimensions answers
// the cells, the totals and the foot. `report.list`, `report.params` and `report.export` ask for none.
defineTotalsShapes('report.table', (settings, type) =>
  plan(settings, type, [
    measuresStep,
    filterStep,
    rangeStep,
    groupStep('groupBy'),
    optionalGroupStep('thenBy'),
  ]),
);
defineTotalsShapes('report.pivot', (settings, type) =>
  plan(settings, type, [
    measureStep,
    filterStep,
    rangeStep,
    groupStep('rows'),
    groupStep('columns'),
  ]),
);
defineTotalsShapes('report.chart', (settings, type) =>
  plan(settings, type, [
    measureStep,
    filterStep,
    rangeStep,
    groupStep('groupBy'),
    optionalGroupStep('seriesBy'),
  ]),
);
defineTotalsShapes('report.compare', (settings, type) =>
  plan(settings, type, [measureStep, filterStep, dateFieldStep]),
);
