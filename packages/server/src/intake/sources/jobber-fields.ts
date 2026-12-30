// What a row of Jobber means: the columns of each object and, from a row of Jobber's answer, the
// cells. Pure: it calls nothing and holds no state. The names are those of the reports of TIMPVJS01
// and TIMPVJS02; none was confirmed on a current page of Jobber's.
//
// Cells, labels and columns are untrusted text for whoever shows or exports them: a cell is exactly
// what was read, a formula, markup, a direction mark or a `javascript:` address included.
//
// Nothing goes missing without a word: a member of another kind than expected is written as its text,
// and what cannot be written is counted in a notice (`noticesOf`). A notice never names the column of
// a custom field, which is a name a person typed at Jobber.
//
// A custom value names its definition by its label only (F31). It is placed by its kind and that
// label, never by the column, which `joinFields` may rename; one that could belong to two of the
// saved fields is not guessed. A definition renamed, added or cut after the fields were saved cannot
// be seen here.
import type { Json, JsonObject } from '@erp/config';
import type { Cell } from '@erp/intake';
import { cellOf, choiceCell, cleanText, hasOption, isoTime } from './cells.ts';
import { SOURCE_LIMITS, type SourceField, type SourceNotice } from './define.ts';

export type CustomKind = 'TEXT' | 'NUMERIC' | 'TRUE_FALSE' | 'AREA' | 'DROPDOWN' | 'LINK';

type Type = SourceField['type'];

/** A standard column: its field and where its value stands in a row. */
interface Column {
  field: SourceField;
  path: readonly string[];
  /** The member this column is one part of, as `amounts`. */
  of?: string;
  /** 'main' and 'all' of a list of e-mails or phones; 'ids' and 'labels' of a nested list. */
  list?: 'main' | 'all' | 'ids' | 'labels';
  /** The member of an item of an e-mail or phone list that holds the value. */
  item?: string;
}

// ---------- the columns ----------

function column(
  name: string,
  type: Type,
  path: readonly string[] = [name],
  more: Partial<SourceField> = {},
): Column {
  return { field: { key: name, column: name, label: name, custom: false, type, ...more }, path };
}
const columns = (type: Type, ...names: string[]): Column[] =>
  names.map((name) => column(name, type));
/** The parts of a member, as `billingAddress_city`. */
const parts = (of: string, type: Type, ...names: string[]): Column[] =>
  names.map((name) => ({ ...column(`${of}_${name}`, type, [of, name]), of }));
const link = (name: string, object: string): Column =>
  column(name, 'reference', [name, 'id'], { refersTo: object });
const choice = (name: string, ...values: string[]): Column =>
  column(name, 'choice', [name], { options: values.map((value) => ({ value, label: value })) });
/** A list of e-mails or phones: the main value and the whole list. */
const contacts = (name: string, type: Type, item: string): Column[] => [
  { ...column(name, type), list: 'main', item },
  { ...column(`${name}_all`, 'longText', [name]), list: 'all' },
];
const id = column('id', 'text');
const address = (of: string): Column[] =>
  parts(of, 'text', 'street1', 'street2', 'city', 'province', 'postalCode', 'country');
const times = (...names: string[]): Column[] => columns('dateTime', ...names);

interface Shape {
  changes: 'since' | 'full';
  customFields: boolean;
  columns: readonly Column[];
  /** The sums of `totalCount` the document of the object asks for. */
  notes?: true;
  lines?: true;
}

const SHAPES: ReadonlyMap<string, Shape> = new Map<string, Shape>([
  [
    'clients',
    {
      changes: 'since',
      customFields: true,
      columns: [
        id,
        ...columns('boolean', 'isCompany'),
        ...columns(
          'text',
          'companyName',
          'title',
          'firstName',
          'lastName',
          'name',
          'secondaryName',
        ),
        ...contacts('emails', 'email', 'address'),
        ...contacts('phones', 'phone', 'number'),
        ...address('billingAddress'),
        ...columns('boolean', 'isLead', 'isArchived'),
        column('balance', 'money'),
        { ...column('tags', 'text'), list: 'labels' },
        ...times('createdAt', 'updatedAt'),
        column('jobberWebUri', 'url'),
      ],
    },
  ],
  [
    'properties',
    {
      changes: 'full',
      customFields: true,
      columns: [
        id,
        link('client', 'clients'),
        column('name', 'text'),
        ...address('address'),
        column('isBillingAddress', 'boolean'),
      ],
    },
  ],
  [
    'requests',
    {
      changes: 'since',
      customFields: false,
      notes: true,
      columns: [
        id,
        column('title', 'text'),
        choice(
          'requestStatus',
          'new',
          'unscheduled',
          'upcoming',
          'today',
          'overdue',
          'assessment_completed',
          'completed',
          'converted',
          'archived',
          'needs_approval',
        ),
        column('source', 'text'),
        link('client', 'clients'),
        link('property', 'properties'),
        ...columns('text', 'contactName', 'companyName'),
        column('email', 'email'),
        column('phone', 'phone'),
        ...times('createdAt', 'updatedAt'),
      ],
    },
  ],
  [
    'quotes',
    {
      changes: 'since',
      customFields: true,
      notes: true,
      columns: [
        id,
        ...columns('text', 'quoteNumber', 'title'),
        column('message', 'longText'),
        choice(
          'quoteStatus',
          'draft',
          'awaiting_response',
          'changes_requested',
          'approved',
          'converted',
          'archived',
        ),
        link('client', 'clients'),
        link('property', 'properties'),
        link('request', 'requests'),
        ...parts(
          'amounts',
          'money',
          'subtotal',
          'discountAmount',
          'taxAmount',
          'depositAmount',
          'total',
        ),
        ...parts('discount', 'number', 'rate'),
        ...parts('discount', 'text', 'type'),
        ...times('sentAt', 'createdAt', 'updatedAt'),
      ],
    },
  ],
  [
    'quote_lines',
    {
      changes: 'full',
      customFields: false,
      columns: [
        id,
        link('quote', 'quotes'),
        column('name', 'text'),
        column('description', 'longText'),
        column('quantity', 'number'),
        ...columns('money', 'unitPrice', 'totalPrice'),
        column('category', 'text'),
        ...columns('boolean', 'taxable', 'optional', 'recommended', 'textOnly'),
      ],
    },
  ],
  [
    'jobs',
    {
      changes: 'since',
      customFields: true,
      notes: true,
      lines: true,
      columns: [
        id,
        column('jobNumber', 'number'),
        column('title', 'text'),
        column('instructions', 'longText'),
        choice(
          'jobStatus',
          'requires_invoicing',
          'archived',
          'late',
          'today',
          'upcoming',
          'action_required',
          'on_hold',
          'unscheduled',
          'active',
        ),
        choice('jobType', 'ONE_OFF', 'RECURRING'),
        choice('billingType', 'FIXED_PRICE', 'VISIT_BASED'),
        link('client', 'clients'),
        link('property', 'properties'),
        link('quote', 'quotes'),
        link('request', 'requests'),
        ...times('startAt', 'endAt', 'completedAt'),
        column('total', 'money'),
        ...times('createdAt', 'updatedAt'),
      ],
    },
  ],
  [
    'visits',
    {
      changes: 'full',
      customFields: false,
      notes: true,
      lines: true,
      columns: [
        id,
        column('title', 'text'),
        column('instructions', 'longText'),
        ...times('startAt', 'endAt'),
        ...columns('boolean', 'allDay', 'isComplete'),
        ...times('completedAt'),
        choice('visitStatus', 'ACTIVE', 'COMPLETED', 'LATE', 'TODAY', 'UNSCHEDULED', 'UPCOMING'),
        link('job', 'jobs'),
        link('client', 'clients'),
        link('property', 'properties'),
        link('invoice', 'invoices'),
        { ...column('assignedUsers', 'user'), list: 'ids' },
        ...times('createdAt'),
      ],
    },
  ],
  [
    'invoices',
    {
      changes: 'since',
      customFields: true,
      notes: true,
      lines: true,
      columns: [
        id,
        ...columns('text', 'invoiceNumber', 'subject'),
        column('message', 'longText'),
        choice(
          'invoiceStatus',
          'draft',
          'awaiting_payment',
          'paid',
          'past_due',
          'bad_debt',
          'voided',
        ),
        ...times('issuedDate', 'dueDate', 'receivedDate'),
        link('client', 'clients'),
        { ...column('jobs', 'reference', ['jobs'], { refersTo: 'jobs' }), list: 'ids' },
        ...parts(
          'amounts',
          'money',
          'subtotal',
          'discountAmount',
          'taxAmount',
          'depositAmount',
          'tipsTotal',
          'paymentsTotal',
          'invoiceBalance',
          'total',
        ),
        ...times('createdAt', 'updatedAt'),
      ],
    },
  ],
  [
    'users',
    {
      changes: 'full',
      customFields: false,
      columns: [
        id,
        ...parts('name', 'text', 'first', 'last', 'full'),
        column('email', 'email', ['email', 'raw']),
        column('phone', 'phone', ['phone', 'raw']),
        choice('status', 'ACTIVATED', 'DEACTIVATED'),
        ...columns('boolean', 'isAccountOwner', 'isAccountAdmin'),
      ],
    },
  ],
  [
    'client_notes',
    {
      changes: 'full',
      customFields: false,
      columns: [
        id,
        link('client', 'clients'),
        column('message', 'longText'),
        ...times('createdAt'),
      ],
    },
  ],
]);

/** The objects, in reading order. */
export const OBJECTS: ReadonlyMap<string, { changes: 'since' | 'full'; customFields: boolean }> =
  new Map([...SHAPES].map(([key, { changes, customFields }]) => [key, { changes, customFields }]));

export function standardFields(object: string): SourceField[] {
  return (SHAPES.get(object)?.columns ?? []).map(({ field }) => ({
    ...field,
    ...(field.options !== undefined && { options: field.options.map((o) => ({ ...o })) }),
  }));
}

// ---------- values ----------

const isObject = (value: unknown): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (of: unknown, name: string): Json | undefined =>
  isObject(of) && Object.hasOwn(of, name) ? of[name] : undefined;

/** `cellOf`, but a number JSON reads as infinite is written rather than lost. */
const cellIn = (value: unknown): Cell =>
  typeof value === 'number' && !Number.isFinite(value) ? String(value) : cellOf(value);

/** The value at a path; a member on the way that is no object is itself the value. */
function at(row: unknown, path: readonly string[]): unknown {
  let value = row;
  for (const name of path) {
    if (!isObject(value)) return value;
    value = own(value, name);
  }
  return value;
}

/**
 * A nested list as text: what it holds, whether something that is there was left out (`left`), and
 * whether it names anything (`named`): an entry of a real list gave a value, or the list goes on.
 */
function nested(
  value: unknown,
  list: 'ids' | 'labels',
): { cell: Cell; left: boolean; named: boolean } {
  // By GraphQL's own rule one hidden entry can make a whole list `null`.
  if (value === null) return { cell: null, left: true, named: false };
  if (value === undefined || (Array.isArray(value) && value.length === 0)) {
    return { cell: null, left: false, named: false };
  }
  const next = own(own(value, 'pageInfo'), 'hasNextPage');
  const goesOn = next !== undefined && next !== null && next !== false;
  const nodes = own(value, 'nodes');
  if (nodes === null) return { cell: null, left: true, named: goesOn };
  if (!Array.isArray(nodes)) {
    // No list at all, or an object in the place of its entries: written as its text, which in a
    // column of ids must not split into two of them.
    let cell = cellIn(nodes === undefined ? value : nodes);
    const split = cell?.includes('|') === true;
    if (split) cell = list === 'ids' ? null : (cell as string).replaceAll('|', '/');
    return { cell, left: goesOn || (split && list === 'ids'), named: goesOn };
  }
  let left = goesOn;
  let named = goesOn;
  const texts: string[] = [];
  for (const node of nodes) {
    const member = isObject(node) ? own(node, list === 'ids' ? 'id' : 'label') : node;
    const text = cellIn(member);
    // Jobber writes `null` for an entry the app may not read.
    if (text === null) {
      left = true;
      continue;
    }
    named = true;
    if (list === 'labels') texts.push(text.replaceAll('|', '/'));
    else if (text.includes('|')) left = true;
    else texts.push(text);
  }
  return { cell: texts.join('|') || null, left, named };
}

/** The value marked as primary, else the first item that has one. */
function mainOf(value: unknown, item: string): Cell {
  if (!Array.isArray(value)) return cellIn(value);
  let first: Cell = null;
  for (const one of value) {
    const text = cellIn(isObject(one) ? own(one, item) : one);
    if (text === null) continue;
    if (own(one, 'primary') === true) return text;
    first ??= text;
  }
  return first;
}

/** A part that holds a number: text in the place of its parent would stand in the wrong column. */
const isAmount = ({ field }: Column): boolean => field.type === 'money' || field.type === 'number';

function standardCell(one: Column, row: unknown): Cell {
  const { field, path, of, list, item = '' } = one;
  if (of !== undefined && isAmount(one)) {
    const parent = own(row, of);
    if (parent !== undefined && !isObject(parent)) return null;
  }
  const value = at(row, path);
  if (list === 'main') return mainOf(value, item);
  if (list === 'all') return Array.isArray(value) && value.length === 0 ? null : cellIn(value);
  if (list !== undefined) return nested(value, list).cell;
  if (field.type === 'dateTime') return isoTime(value) ?? cellIn(value);
  // A link (or `email { raw }`) without the member asked for: its text, since no column shows it.
  if (value === undefined && path.length > 1 && path[0] === field.key) {
    return cellIn(own(row, field.key));
  }
  return cellIn(value);
}

export function changedAtOf(object: string, row: JsonObject): string | null {
  return SHAPES.get(object)?.changes === 'since' ? isoTime(own(row, 'updatedAt')) : null;
}

// ---------- custom fields ----------

/** A part of a custom value: the column it goes to and the member that holds it. */
interface Part {
  /** The slot of the column: the kind, and for an area the side. */
  slot: string;
  type: Type;
  path: readonly string[];
  /** Behind the label, and behind the key and the column. */
  side?: 'length' | 'width';
}

const single = (kind: CustomKind, type: Type, member: string): readonly Part[] => [
  { slot: kind, type, path: [member] },
];

const KINDS: ReadonlyMap<CustomKind, readonly Part[]> = new Map<CustomKind, readonly Part[]>([
  ['TEXT', single('TEXT', 'text', 'valueText')],
  ['NUMERIC', single('NUMERIC', 'number', 'valueNumeric')],
  ['TRUE_FALSE', single('TRUE_FALSE', 'boolean', 'valueTrueFalse')],
  ['DROPDOWN', single('DROPDOWN', 'choice', 'valueDropdown')],
  [
    'AREA',
    (['length', 'width'] as const).map((side) => ({
      slot: `AREA_${side}`,
      type: 'number' as const,
      path: ['valueArea', side],
      side,
    })),
  ],
  // Its value is not asked for.
  ['LINK', [{ slot: 'LINK', type: 'url', path: [] }]],
]);

const TYPENAMES: ReadonlyMap<unknown, CustomKind> = new Map<unknown, CustomKind>([
  ['CustomFieldText', 'TEXT'],
  ['CustomFieldNumeric', 'NUMERIC'],
  ['CustomFieldTrueFalse', 'TRUE_FALSE'],
  ['CustomFieldDropdown', 'DROPDOWN'],
  ['CustomFieldArea', 'AREA'],
  ['CustomFieldLink', 'LINK'],
]);

/** The label of a field, made the same way from a definition and from a value. */
function labelOf(name: unknown, unit: unknown, side: Part['side']): string {
  const bare = cellIn(name) ?? '';
  const measure = side ?? cellIn(unit);
  return cleanText(measure === null ? bare : `${bare} (${measure})`);
}

export function customFieldsOf(
  object: string,
  kind: CustomKind,
  definitions: readonly JsonObject[],
): SourceField[] {
  const made = KINDS.get(kind);
  if (made === undefined || SHAPES.get(object)?.customFields !== true) return [];
  if (!Array.isArray(definitions)) return [];
  return definitions.flatMap((definition: unknown) => {
    const key = cleanText(cellIn(own(definition, 'id')) ?? '');
    // Without an id there is no field. Its values count as unplaced, unless another definition of
    // that name has a field: they fall to that one.
    if (key === '') return [];
    // Such a number would be read as a side of an area: one value would stand in two columns. Its own
    // values go the way of those without an id.
    if (kind === 'NUMERIC' && /_(length|width)$/.test(key)) return [];
    const name = cellIn(own(definition, 'name')) ?? '';
    const unit = kind === 'NUMERIC' ? own(definition, 'unit') : null;
    const given = own(definition, 'dropdownOptions');
    const options = (Array.isArray(given) ? given : []).flatMap((option: unknown) => {
      const value = cellIn(option);
      return value === null ? [] : [{ value, label: value.replaceAll('|', '/') }];
    });
    return made.map(({ type, side }) => ({
      key: side === undefined ? key : `${key}_${side}`,
      column: side === undefined ? name : `${name}_${side}`,
      label: labelOf(name, unit, side),
      custom: true,
      type,
      ...(kind === 'DROPDOWN' && { options }),
    }));
  });
}

/** The slot of a saved custom field; `null` for one this file did not make. */
function slotOf({ type, key }: SourceField): string | null {
  switch (type) {
    case 'text':
      return 'TEXT';
    case 'number':
      if (key.endsWith('_length')) return 'AREA_length';
      return key.endsWith('_width') ? 'AREA_width' : 'NUMERIC';
    case 'boolean':
      return 'TRUE_FALSE';
    case 'choice':
      return 'DROPDOWN';
    case 'url':
      return 'LINK';
    default:
      return null;
  }
}

/** The saved custom fields of one slot and label: more than one key, and no value can be placed. */
interface Target {
  key: string;
  two: boolean;
  options: SourceField['options'];
  indexes: number[];
}

interface Placed {
  cells: [Target, Cell][];
  unplaced: number;
  notRead: number;
  unknown: number;
  unsure: number;
}

/**
 * The kind of which a definition may be missing: `joinFields` cuts the list at
 * `SOURCE_LIMITS.fields`, so only the kind of the last saved field can have lost one.
 */
function cutKindOf(fields: readonly SourceField[]): string | null {
  const last = fields.at(-1);
  if (fields.length < SOURCE_LIMITS.fields || last?.custom !== true) return null;
  return slotOf(last)?.replace(/_(length|width)$/, '') ?? null;
}

/** The custom values of a row, each with its saved field; the fields are looked at once. */
function placerOf(fields: readonly SourceField[]): (row: unknown) => Placed {
  const slots = new Map<string, Map<string, Target>>();
  fields.forEach((field, i) => {
    const slot = field.custom ? slotOf(field) : null;
    if (slot === null) return;
    const labels = slots.get(slot) ?? new Map<string, Target>();
    slots.set(slot, labels);
    const label = cleanText(field.label);
    const found = labels.get(label);
    if (found === undefined) {
      labels.set(label, { key: field.key, two: false, options: field.options, indexes: [i] });
    } else {
      found.indexes.push(i);
      found.two ||= found.key !== field.key;
    }
  });

  const cut = cutKindOf(fields);

  return (row) => {
    const placed: Placed = { cells: [], unplaced: 0, notRead: 0, unknown: 0, unsure: 0 };
    const values = own(row, 'customFields');
    if (values === undefined) return placed;
    if (values === null) {
      placed.notRead = 1;
      return placed;
    }
    if (!Array.isArray(values)) {
      placed.unplaced = 1;
      return placed;
    }
    const found: {
      value: JsonObject;
      kind: CustomKind;
      targets: [Part, Target][];
      lost: boolean;
    }[] = [];
    const claims = new Map<Target, number>();
    for (const value of values as readonly unknown[]) {
      const kind = TYPENAMES.get(own(value, '__typename'));
      if (!isObject(value) || kind === undefined || kind === 'LINK') {
        placed.notRead += 1;
        continue;
      }
      let targets: [Part, Target][] = [];
      let lost = false;
      let two = false;
      for (const part of KINDS.get(kind) ?? []) {
        const unit = kind === 'NUMERIC' ? own(value, 'unit') : null;
        const target = slots.get(part.slot)?.get(labelOf(own(value, 'label'), unit, part.side));
        // Also when only one side of an area was saved (`joinFields` keeps 500 fields).
        if (target === undefined || target.two) lost = true;
        else targets.push([part, target]);
        two ||= target?.two === true;
      }
      // Of two areas of one name the second was cut between its sides: whose width it is cannot be
      // told either, though only one width was saved.
      if (two) targets = [];
      for (const [, target] of targets) claims.set(target, (claims.get(target) ?? 0) + 1);
      found.push({ value, kind, targets, lost });
    }
    for (const { value, kind, targets, lost } of found) {
      let unplaced = lost;
      // What stands in the place of both sides of an area is written in both columns.
      const sides = own(value, 'valueArea');
      let missing = kind === 'AREA' && sides !== null && !isObject(sides);
      for (const [part, target] of targets) {
        // Two values for one field: which of them it holds cannot be told.
        if (claims.get(target) !== 1) {
          unplaced = true;
          continue;
        }
        const member = at(value, part.path);
        if (member === undefined) missing = true;
        let cell = cellIn(member);
        if (part.type === 'choice' && cell !== null) {
          if (hasOption(target.options, cell)) cell = choiceCell(cell, target.options);
          else placed.unknown += 1;
        }
        placed.cells.push([target, cell]);
      }
      if (unplaced) placed.unplaced += 1;
      else {
        if (missing) placed.notRead += 1;
        if (kind === cut) placed.unsure += 1;
      }
    }
    return placed;
  };
}

// ---------- rows ----------

/** The standard columns of an object by their keys. */
const columnsBy = (object: string): ReadonlyMap<string, Column> =>
  new Map((SHAPES.get(object)?.columns ?? []).map((one) => [one.field.key, one]));

/** The cells of a row, one for each saved field; the fields are looked at once. */
export function cellsOf(
  object: string,
  fields: readonly SourceField[],
): (row: JsonObject) => Cell[] {
  const known = columnsBy(object);
  const readers = fields.map((field) => {
    if (field.custom) return null;
    return known.get(field.key) ?? { field, path: [field.key] };
  });
  const place = SHAPES.get(object)?.customFields === true ? placerOf(fields) : null;
  return (row) => {
    const cells = readers.map((reader) => (reader === null ? null : standardCell(reader, row)));
    for (const [{ indexes }, cell] of place?.(row).cells ?? []) {
      for (const i of indexes) cells[i] = cell;
    }
    return cells;
  };
}

/** A sum that stays a safe whole number: the runner refuses a whole page over one bad count. */
const sum = (a: number, b: number): number => Math.min(a + b, Number.MAX_SAFE_INTEGER);

/** A `totalCount` that is asked for and cannot be read counts as one. */
function totalOf(row: unknown, list: string): number {
  const count = own(own(row, list), 'totalCount');
  return Number.isSafeInteger(count) && (count as number) >= 0 ? (count as number) : 1;
}

/** What the cells of these rows leave out or could not place, counted. */
export function noticesOf(
  object: string,
  fields: readonly SourceField[],
  rows: readonly JsonObject[],
): SourceNotice[] {
  const shape = SHAPES.get(object);
  if (shape === undefined) return [];
  const saved = new Map(fields.filter((field) => !field.custom).map((field) => [field.key, field]));
  const counts = new Map<string, SourceNotice>();
  const count = (code: string, by: number, key?: string): void => {
    if (by <= 0) return;
    const name = key === undefined ? undefined : saved.get(key)?.column;
    const place = JSON.stringify([code, name ?? null]);
    const notice = counts.get(place);
    if (notice !== undefined) notice.count = sum(notice.count, by);
    else
      counts.set(place, { code, object, ...(name !== undefined && { column: name }), count: by });
  };
  const lists = shape.columns.filter((one) => one.list === 'ids' || one.list === 'labels');
  const choices = shape.columns.filter(
    (one) => one.field.type === 'choice' && saved.has(one.field.key),
  );
  const parents = new Map<string, Column[]>();
  for (const one of shape.columns) {
    if (one.of === undefined) continue;
    const found = parents.get(one.of);
    if (found === undefined) parents.set(one.of, [one]);
    else found.push(one);
  }
  const place = shape.customFields ? placerOf(fields) : null;
  let named = false;
  for (const row of rows) {
    for (const { field, list } of lists) {
      const read = nested(own(row, field.key), list as 'ids' | 'labels');
      if (read.left) count('list_cut', 1, field.key);
      if (field.key === 'assignedUsers' && read.named) named = true;
    }
    for (const [of, group] of parents) {
      const parent = own(row, of);
      if (parent === undefined || parent === null) continue;
      const unread = isObject(parent)
        ? group.every(({ path }) => own(parent, path[1] as string) === undefined)
        : group.some(isAmount);
      if (unread) count('value_not_read', 1, group[0]?.field.key);
    }
    for (const one of choices) {
      const cell = standardCell(one, row);
      if (cell !== null && !hasOption(one.field.options, cell)) {
        count('unknown_choice', 1, one.field.key);
      }
    }
    if (shape.notes) count('notes_not_read', totalOf(row, 'notes'));
    if (shape.lines) count('lines_not_read', totalOf(row, 'lineItems'));
    if (place !== null) {
      const { unplaced, notRead, unknown, unsure } = place(row);
      count('custom_value_unplaced', unplaced);
      count('custom_value_not_read', notRead);
      count('unknown_choice', unknown);
      count('custom_value_unsure', unsure);
    }
  }
  if (object === 'visits' && !named) count('assigned_users_unseen', rows.length, 'assignedUsers');
  return [...counts.values()];
}
