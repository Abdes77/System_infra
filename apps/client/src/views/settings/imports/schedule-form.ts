// What the editor of a scheduled import decides, apart from the screen (autobuild/SPEC.md
// QU06.16): a schedule as a form and back, what may be chosen, and where an issue of the server
// stands. Pure. What is sent holds the members of the contract and nothing of the form's own.
import type { ImportDefinition, ImportScheduleDefinition } from '@erp/api-contract';
import { type emptyValues, inputOf, inputValues } from '@erp/builder/operation-inputs';
import { FIELD_TYPES } from '@erp/records/model';
import type { api } from '../../../api';
import type { Schedule } from './queries';
import { reasonOf } from './reasons';
import type { ReaderConfig } from './unseen';

export type Connection = Awaited<ReturnType<typeof api.connections.list>>['items'][number];
export type ConnectorType = Awaited<ReturnType<typeof api.connections.types>>['types'][number];
export type Operation = ConnectorType['operations'][number];
export type RecordType = ReaderConfig['recordTypes'][number];
export type Field = RecordType['fields'][number];
type Values = ReturnType<typeof emptyValues>;
type Every = ImportScheduleDefinition['schedule']['every'];

/** One entry of the mapping as it is being typed. */
export interface MapRow {
  /** Of the form's own: it stays with the entry when another one is removed. */
  uid: string;
  from: string;
  /** Empty, a field's id, or a money field's id with `:currency`. */
  target: string;
}

export interface Form {
  name: string;
  connectionId: string;
  operation: string;
  /** The inputs as typed; null while nothing was changed against the stored ones. */
  values: Values | null;
  format: 'json' | 'csv';
  pointer: string;
  typeId: string;
  rows: MapRow[];
  matchFieldId: string;
  every: Every;
  /** The minute of an hourly schedule. */
  minute: string;
  /** `HH:MM` of the others. */
  time: string;
  weekday: string;
  monthDay: string;
  timeZone: string;
}

export const rowOf = (uid: string, from = '', target = ''): MapRow => ({ uid, from, target });

export function emptyForm(timeZone: string, uid: string): Form {
  return {
    name: '',
    connectionId: '',
    operation: '',
    values: null,
    format: 'json',
    pointer: '',
    typeId: '',
    rows: [rowOf(uid)],
    matchFieldId: '',
    every: 'day',
    minute: '0',
    time: '06:00',
    weekday: '1',
    monthDay: '1',
    timeZone,
  };
}

const two = (n: number) => String(n).padStart(2, '0');

export const targetOf = (fieldId: string, part?: 'currency'): string =>
  part ? `${fieldId}:${part}` : fieldId;

export function formOf(s: Schedule, uid: () => string): Form {
  const { every, minute, hour, weekday, monthDay, timeZone } = s.schedule;
  return {
    name: s.name,
    connectionId: s.connectionId,
    operation: s.operation,
    values: null,
    format: s.rows.format,
    pointer: s.rows.format === 'json' ? s.rows.pointer : '',
    typeId: s.typeId,
    rows: s.mapping.map((m) => rowOf(uid(), m.from, targetOf(m.fieldId, m.part))),
    matchFieldId: s.matchFieldId ?? '',
    every,
    minute: String(minute),
    time: every === 'hour' ? '06:00' : `${two(hour ?? 0)}:${two(minute)}`,
    weekday: String(weekday ?? 1),
    monthDay: String(monthDay ?? 1),
    timeZone,
  };
}

/** Whether two values of JSON are the same, whatever the order of their members. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (k) =>
        Object.hasOwn(b, k) &&
        same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
    )
  );
}

const bare = (form: Form) => ({
  ...form,
  rows: form.rows.map(({ from, target }) => ({ from, target })),
});
export const sameForm = (a: Form, b: Form): boolean => same(bare(a), bare(b));

/** The operations that can give an import its rows. */
export const rowOperations = (type: ConnectorType | undefined): Operation[] =>
  (type?.operations ?? []).filter((o) => o.output === 'declared');

/** The stored inputs the form stands on: those of the stored schedule's own connection and call. */
export const storedInput = (form: Form, stored: Schedule | null): Schedule['input'] =>
  stored && stored.connectionId === form.connectionId && stored.operation === form.operation
    ? stored.input
    : {};

/** What the inputs' boxes show. */
export const shownValues = (
  form: Form,
  stored: Schedule | null,
  fields: Operation['input'],
): Values => form.values ?? inputValues(fields, storedInput(form, stored));

/** The form after the person typed into the inputs. */
export function withValues(
  form: Form,
  stored: Schedule | null,
  fields: Operation['input'],
  values: Values,
): Form {
  const untouched = same(values, inputValues(fields, storedInput(form, stored)));
  return { ...form, values: untouched ? null : values };
}

/**
 * The form after another connection was chosen. Between two connections of one connector the
 * operation and its inputs stay; else they start anew, with the operation when there is one only.
 */
export function withConnection(
  form: Form,
  connectionId: string,
  stored: Schedule | null,
  from: ConnectorType | undefined,
  to: ConnectorType | undefined,
): Form {
  const offered = rowOperations(to);
  const kept = offered.find((o) => o.key === form.operation);
  // Without `from` the connection is gone: another one takes its place.
  if (kept && (!from || from.key === to?.key)) {
    const values = shownValues(form, stored, kept.input);
    return withValues({ ...form, connectionId }, stored, kept.input, values);
  }
  if (stored?.connectionId === connectionId) {
    return { ...form, connectionId, operation: stored.operation, values: null };
  }
  const only = offered.length === 1 ? (offered[0]?.key ?? '') : '';
  return { ...form, connectionId, operation: only, values: null };
}

/** The form after another operation was chosen; the values of inputs of one name stay typed. */
export function withOperation(
  form: Form,
  operation: string,
  stored: Schedule | null,
  fields: Operation['input'] | undefined,
): Form {
  const own = stored?.connectionId === form.connectionId && stored.operation === operation;
  const values = own ? null : fields ? shownValues(form, stored, fields) : form.values;
  return { ...form, operation, values };
}

// ---------- the fields ----------

/** Whether an import can fill the field; the server judges again. */
export const fillable = (f: Field): boolean =>
  f.type !== 'attachment' && !f.computed && !f.autoNumber && !f.readonly && f.unpublished !== true;

/** The fields a row can be matched by: mapped, usable and indexed (`matchFieldOf`). */
export function matchChoices(type: RecordType | undefined, rows: readonly MapRow[]): Field[] {
  if (!type?.access.read.allow) return [];
  const mapped = new Set(rows.map((r) => r.target));
  return type.fields.filter(
    (f) =>
      mapped.has(f.id) &&
      fillable(f) &&
      f.indexed === true &&
      FIELD_TYPES[f.type].ops.includes('in'),
  );
}

/** The form after the mapping changed: a match field that is no longer mapped goes with it. */
export function withRows(form: Form, rows: MapRow[]): Form {
  const mapped = rows.some((r) => r.target === form.matchFieldId);
  return { ...form, rows, matchFieldId: mapped ? form.matchFieldId : '' };
}

// ---------- the form to what is sent ----------

/** Where something is wrong: a place of the form, and the catalog key of what to say there. */
export type Errors = Record<string, string>;

export interface Built<T> {
  value: T;
  errors: Errors;
  /** By the name of an input: a code of `inputOf`. */
  inputs: Record<string, string>;
}

export const hasErrors = (b: Pick<Built<unknown>, 'errors' | 'inputs'>): boolean =>
  Object.keys(b.errors).length + Object.keys(b.inputs).length > 0;

const REQUIRED = 'imports:editor.required';

/** What the import does, as `preview` takes it. */
export function definitionOf(
  form: Form,
  stored: Schedule | null,
  fields: Operation['input'] | undefined,
): Built<ImportDefinition> {
  const errors: Errors = {};
  let inputs: Record<string, string> = {};
  const kept = storedInput(form, stored);
  let input = kept;
  if (fields) {
    const read = inputOf(fields, shownValues(form, stored, fields), { stored: kept });
    input = read.input;
    inputs = read.errors;
  }
  if (form.connectionId === '') errors.connectionId = REQUIRED;
  if (form.operation === '') errors.operation = REQUIRED;
  if (form.typeId === '') errors.typeId = REQUIRED;
  const mapping = form.rows.map((r) => {
    if (r.target === '') errors[`mapping.${r.uid}.field`] = REQUIRED;
    const [fieldId = '', part] = r.target.split(':');
    return { from: r.from, fieldId, ...(part ? { part: 'currency' as const } : {}) };
  });
  const value: ImportDefinition = {
    connectionId: form.connectionId,
    operation: form.operation,
    input,
    rows: form.format === 'csv' ? { format: 'csv' } : { format: 'json', pointer: form.pointer },
    mapping,
    typeId: form.typeId,
    ...(form.matchFieldId ? { matchFieldId: form.matchFieldId } : {}),
  };
  return { value, errors, inputs };
}

const whole = (text: string): number => (/^\d{1,4}$/.test(text) ? Number(text) : Number.NaN);

/** The parts each kind of schedule needs, and no other; null when one cannot be read. */
export function scheduleOf(form: Form): ImportScheduleDefinition['schedule'] | null {
  const { every, timeZone } = form;
  if (every === 'hour') {
    const minute = whole(form.minute);
    return minute <= 59 ? { every, minute, timeZone } : null;
  }
  const at = /^(\d\d):(\d\d)/.exec(form.time);
  if (!at) return null;
  const time = { every, hour: Number(at[1]), minute: Number(at[2]), timeZone };
  if (every === 'week') {
    return { ...time, weekday: Number(form.weekday) as 1 | 2 | 3 | 4 | 5 | 6 | 7 };
  }
  return every === 'month' ? { ...time, monthDay: Number(form.monthDay) } : time;
}

/** The whole definition, as `create` and `update` take it. */
export function scheduleDefinitionOf(
  form: Form,
  stored: Schedule | null,
  fields: Operation['input'] | undefined,
): Built<ImportScheduleDefinition> {
  const built = definitionOf(form, stored, fields);
  const errors = { ...built.errors };
  const name = form.name.trim();
  if (name === '') errors.name = REQUIRED;
  const schedule = scheduleOf(form);
  if (!schedule) errors.schedule = 'imports:reason.invalid_schedule.text';
  const value = {
    name,
    ...built.value,
    schedule: schedule ?? { every: form.every, minute: 0, timeZone: form.timeZone },
  };
  return { value, errors, inputs: built.inputs };
}

/** A stored schedule's definition alone, without what the platform keeps beside it. */
export const storedDefinition = (s: Schedule): ImportScheduleDefinition => ({
  name: s.name,
  connectionId: s.connectionId,
  operation: s.operation,
  input: s.input,
  rows: s.rows,
  mapping: s.mapping,
  typeId: s.typeId,
  ...(s.matchFieldId === undefined ? {} : { matchFieldId: s.matchFieldId }),
  schedule: s.schedule,
});

// ---------- the issues of the server ----------

export interface Placed {
  errors: Errors;
  inputs: Record<string, string>;
  /** Why the call for a preview gave no rows. */
  reason: string | null;
  /** Keys of what belongs to no field. */
  general: string[];
}

/** Judged with the rights of whoever asks here, so the words speak of them. */
const YOURS: ReadonlySet<string> = new Set([
  'unknown_type',
  'unknown_field',
  'field_readonly',
  'forbidden',
]);
const textOf = (code: string) =>
  YOURS.has(code) ? `imports:errors.yours.${code}` : reasonOf(code).text;

/** Each issue at its place; `rows` of the form that was sent gives `mapping.<i>` its entry. */
export function placeIssues(
  issues: readonly { path: string; code: string }[],
  rows: readonly MapRow[],
): Placed {
  const placed: Placed = { errors: {}, inputs: {}, reason: null, general: [] };
  for (const { path, code } of issues) {
    const [head, at = '', member] = path.split('.');
    const entry = head === 'mapping' ? rows[Number(at)] : undefined;
    if (head === 'id' && code === 'limit_reached') {
      placed.general.push('imports:editor.limit');
    } else if (head === 'feature') {
      placed.general.push('imports:editor.featureOff');
    } else if (head === 'rows' && code !== 'pointer_invalid') {
      placed.reason = code;
    } else if (entry) {
      const place = member === 'from' ? 'from' : 'field';
      placed.errors[`mapping.${entry.uid}.${place}`] ??= textOf(code);
    } else if (head === 'input') {
      if (at) placed.inputs[at] = code;
      else placed.errors.input = textOf(code);
    } else if (
      head === 'connectionId' ||
      head === 'operation' ||
      head === 'rows' ||
      head === 'typeId' ||
      head === 'matchFieldId' ||
      head === 'schedule' ||
      head === 'name'
    ) {
      placed.errors[head] ??= textOf(code);
    } else placed.general.push(textOf(code));
  }
  return placed;
}

// ---------- another's change ----------

/** The parts of the form that are read again together. */
export const GROUPS = {
  name: ['name'],
  source: ['connectionId', 'operation', 'values'],
  answer: ['format', 'pointer'],
  target: ['typeId', 'rows', 'matchFieldId'],
  when: ['every', 'minute', 'time', 'weekday', 'monthDay', 'timeZone'],
} as const satisfies Record<string, readonly (keyof Form)[]>;
export type Group = keyof typeof GROUPS;

const part = (form: Form, group: Group) => {
  const seen = bare(form);
  return GROUPS[group].map((k) => seen[k]);
};

/**
 * The form on top of a newer stored one: what the person did not change takes the new values, what
 * they changed stays. `differs` names the changed parts whose stored value is another one.
 */
export function rebase(
  form: Form,
  was: Form,
  now: Form,
  inputsChanged: boolean,
): { form: Form; differs: Group[] } {
  const next = { ...now };
  const differs: Group[] = [];
  for (const group of Object.keys(GROUPS) as Group[]) {
    if (same(part(form, group), part(was, group))) continue;
    for (const k of GROUPS[group]) Object.assign(next, { [k]: form[k] });
    if (!same(part(form, group), part(now, group)) || (group === 'source' && inputsChanged)) {
      differs.push(group);
    }
  }
  return { form: next, differs };
}
