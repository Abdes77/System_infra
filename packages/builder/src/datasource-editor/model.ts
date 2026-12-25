// What the data source editor decides, apart from the screen: the sources of the draft, a source
// as a form and back, and the draft operations. Pure. A member the editor does not know, and
// whatever nobody touched, goes back exactly as it was read.
import {
  type ConfigDoc,
  DATA_SOURCE_CACHE_DEFAULT,
  type DataSourceBody,
  type DataSourceColumn,
  type DataSourceParam,
  type DraftOp,
  effectiveConfig,
  type JsonObject,
  type LiveObject,
  type LocalizedText,
} from '@erp/config';
import { newId } from '@erp/db/id';
import { fullKey, keyIssue } from '../schema-editor/model.ts';
import type { BuilderApi, DraftState } from '../source.ts';
import { type FormValues, type InputField, inputOf, inputValues } from './OperationInputs.tsx';

export const DATA_SOURCES_FEATURE = 'datasources.core';
export const CONNECTORS_FEATURE = 'connectors.core';

type Connections = NonNullable<BuilderApi['connections']>;
export type Connection = Awaited<ReturnType<Connections['list']>>['items'][number];
export type ConnectorType = Awaited<ReturnType<Connections['types']>>['types'][number];
export type Operation = ConnectorType['operations'][number];

// ---------- the sources of the draft ----------

export interface SourceView {
  id: string;
  key: string;
  body: DataSourceBody;
  /** A template layer holds it: deleted here, it can be restored. */
  template: boolean;
  /** Changed or deleted here against its template: `restore` brings the template's back. */
  restorable: boolean;
  removed: boolean;
}

/** The data sources of the draft by key, with those of a template that are deleted here. */
export function sourcesOf(state: DraftState, objects: readonly LiveObject[]): SourceView[] {
  const entries = new Map(state.doc.objects.map((o) => [o.id, o]));
  const nothing: ConfigDoc = { ...state.doc, objects: [] };
  let below: LiveObject[] = [];
  try {
    below = effectiveConfig({ layers: state.layers, doc: nothing }).objects;
  } catch {
    // An unreadable layer: the draft's issues say so.
  }
  const template = new Map(
    below.flatMap((o) => (o.kind === 'data_source' ? [[o.id, o] as const] : [])),
  );
  const view = (o: { id: string; key: string; body: DataSourceBody }, removed: boolean) => ({
    id: o.id,
    key: o.key,
    body: o.body,
    template: template.has(o.id),
    restorable: template.has(o.id) && entries.get(o.id)?.base !== undefined,
    removed,
  });
  return [
    ...objects.flatMap((o) => (o.kind === 'data_source' ? [view(o, false)] : [])),
    ...[...template.values()].flatMap((o) =>
      entries.get(o.id)?.removed === true ? [view(o, true)] : [],
    ),
  ].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

// ---------- the form ----------

/** An entry of a list with an id of the form's own, which stays when the entry moves. */
export interface Row<T> {
  uid: string;
  value: T;
}
export const rowOf = <T>(value: T): Row<T> => ({ uid: newId(), value });

/** The input as it is being typed: the fields of the operation, or one JSON text. */
export type TypedInput =
  | { as: 'fields'; fields: readonly InputField[]; values: FormValues }
  | { as: 'json'; text: string };

export interface SourceForm {
  name: LocalizedText;
  /** The part of the key after the prefix; only a source that is not published can change it. */
  shortKey: string;
  keyTouched: boolean;
  connectionKey: string;
  operation: string;
  /** The input as it was stored, or as the last readable JSON text gave it. */
  input: JsonObject;
  typed: TypedInput | null;
  params: Row<DataSourceParam>[];
  format: 'json' | 'csv';
  /** Kept while CSV is chosen, for the way back. */
  pointer: string;
  columns: Row<DataSourceColumn>[];
  /** Absent: the server's default. */
  cacheSeconds: number | undefined;
  roles: string[];
}

export const emptyParam = (): DataSourceParam => ({ name: '', type: 'text' });
export const emptyColumn = (): DataSourceColumn => ({
  key: '',
  name: { en: '' },
  type: 'text',
  from: '',
});

export function newForm(): SourceForm {
  return {
    name: { en: '' },
    shortKey: '',
    keyTouched: false,
    connectionKey: '',
    operation: '',
    input: {},
    typed: null,
    params: [],
    format: 'json',
    pointer: '',
    columns: [rowOf(emptyColumn())],
    cacheSeconds: undefined,
    roles: [],
  };
}

export function formOf(key: string, body: DataSourceBody, prefix: string): SourceForm {
  return {
    name: body.name,
    shortKey: key.startsWith(prefix) ? key.slice(prefix.length) : key,
    keyTouched: true,
    connectionKey: body.connectionKey,
    operation: body.operation,
    input: body.input,
    typed: null,
    params: body.params.map(rowOf),
    format: body.rows.format,
    pointer: body.rows.format === 'json' ? body.rows.pointer : '',
    columns: body.columns.map(rowOf),
    cacheSeconds: body.cacheSeconds,
    roles: body.roles ?? [],
  };
}

const isObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function parseObject(text: string): JsonObject | 'invalid_json' | 'not_object' {
  try {
    const value: unknown = JSON.parse(text);
    return isObject(value) ? value : 'not_object';
  } catch {
    return 'invalid_json';
  }
}

/** The input being typed, read; `text` names the mistake of the one JSON text. */
export interface ReadInput {
  input: JsonObject;
  /** By the name of the field. */
  errors: Record<string, string>;
  text?: 'invalid_json' | 'not_object';
}

/** What was typed; a field another operation did not have still shows its stored value. */
const typedValues = (
  form: SourceForm,
  fields: readonly InputField[],
  values: FormValues,
): FormValues => ({ ...inputValues(fields, form.input), ...values });

/** The input the form stands for; `fields` are those of its operation, when they are known. */
export function readInput(form: SourceForm, fields: readonly InputField[] | undefined): ReadInput {
  const { typed, input: stored } = form;
  if (typed?.as === 'json') {
    const input = parseObject(typed.text);
    if (typeof input === 'string') return { input: stored, errors: {}, text: input };
    return fields
      ? inputOf(fields, inputValues(fields, input), { stored: input, params: true })
      : { input, errors: {} };
  }
  if (typed) {
    const known = fields ?? typed.fields;
    return inputOf(known, typedValues(form, known, typed.values), { stored, params: true });
  }
  return fields
    ? inputOf(fields, inputValues(fields, stored), { stored, params: true })
    : { input: stored, errors: {} };
}

/** What the input is drawn as: the operation's fields, or one JSON text while they are unknown. */
export function drawnInput(
  form: SourceForm,
  fields: readonly InputField[] | undefined,
):
  | { as: 'fields'; fields: readonly InputField[]; values: FormValues }
  | { as: 'json'; text: string } {
  const read = readInput(form, fields);
  // A text that is no JSON yet has no fields: it stays until it is readable.
  if (!fields || read.text !== undefined) {
    if (form.typed?.as === 'json') return form.typed;
    return { as: 'json', text: JSON.stringify(read.input, null, 2) };
  }
  if (form.typed?.as === 'fields') {
    return { as: 'fields', fields, values: typedValues(form, fields, form.typed.values) };
  }
  return { as: 'fields', fields, values: inputValues(fields, read.input) };
}

/** The form after the person changed the operation's fields. */
export function withFields(
  form: SourceForm,
  fields: readonly InputField[],
  values: FormValues,
): SourceForm {
  // What a JSON text gave before the fields were known is what the fields now stand on.
  const input = form.typed?.as === 'json' ? readInput(form, undefined).input : form.input;
  return { ...form, input, typed: { as: 'fields', fields, values } };
}

/** The operations a data source can read rows from. */
export const rowOperations = (type: ConnectorType | undefined): Operation[] =>
  (type?.operations ?? []).filter((o) => o.output === 'declared');

/**
 * The form after another connection was chosen. Between two connections of one connector the
 * operation and its inputs stay, and so they do when the old connection is gone; for another
 * connector they start anew, with its operation when it has only one; back at the stored
 * connection they are the stored ones.
 */
export function withConnection(
  form: SourceForm,
  key: string,
  from: ConnectorType | undefined,
  to: ConnectorType | undefined,
  stored: DataSourceBody | null,
): SourceForm {
  const next = { ...form, connectionKey: key };
  const offered = rowOperations(to);
  const stays = !from || from.key === to?.key;
  if (!to || (stays && offered.some((o) => o.key === form.operation))) return next;
  if (stays && from && form.operation !== '') return next;
  if (stored?.connectionKey === key) {
    return { ...next, operation: stored.operation, input: stored.input, typed: null };
  }
  return {
    ...next,
    operation: offered.length === 1 ? (offered[0]?.key ?? '') : '',
    input: {},
    typed: null,
  };
}

/** The form after another operation was chosen; the values of fields of one name stay typed. */
export function withOperation(
  form: SourceForm,
  operation: string,
  stored: DataSourceBody | null,
): SourceForm {
  if (operation === form.operation) return form;
  const own = stored !== null && stored.operation === operation;
  return {
    ...form,
    operation,
    input: own && stored.connectionKey === form.connectionKey ? stored.input : {},
    typed: form.typed?.as === 'fields' ? form.typed : null,
  };
}

/** The body the form stands for, on top of the stored one. */
export function bodyOf(
  form: SourceForm,
  stored: DataSourceBody | null,
  input: JsonObject,
): DataSourceBody {
  const rows = stored?.rows;
  const body: DataSourceBody = {
    ...(stored ?? { kind: 'connector' as const }),
    name: form.name,
    connectionKey: form.connectionKey,
    operation: form.operation,
    input,
    params: form.params.map((r) => r.value),
    rows:
      form.format === 'csv'
        ? rows?.format === 'csv'
          ? rows
          : { format: 'csv' }
        : {
            ...(rows?.format === 'json' ? rows : { format: 'json' as const }),
            pointer: form.pointer,
          },
    columns: form.columns.map((r) => r.value),
  };
  if (form.cacheSeconds === undefined) delete body.cacheSeconds;
  else body.cacheSeconds = form.cacheSeconds;
  if (form.roles.length === 0) delete body.roles;
  else body.roles = form.roles;
  return body;
}

/** Whether two bodies are the same; `bodyOf` keeps the order of the members it was given. */
export const sameBody = (a: DataSourceBody, b: DataSourceBody): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

// ---------- how long an answer is kept ----------

export const CACHE_CHOICES: readonly number[] = [0, 60, 300, 900, 3600];

/** The seconds to offer: the five, and the stored value when it is another one. */
export function cacheChoices(stored: number | undefined): number[] {
  const all = new Set([...CACHE_CHOICES, stored ?? DATA_SOURCE_CACHE_DEFAULT]);
  return [...all].sort((a, b) => a - b);
}

/** The value to keep: the default stays unsaid where it was never said. */
export const cacheOf = (seconds: number, stored: number | undefined): number | undefined =>
  seconds === DATA_SOURCE_CACHE_DEFAULT && stored === undefined ? undefined : seconds;

// ---------- the operations ----------

export { fullKey, keyIssue };

/**
 * Stores the form's body: a new source, or a change. The key of a source changes only while it is
 * not published: it is taken out and added again under its id, so that the pages keep it.
 */
export function saveOps(
  id: string,
  key: string,
  body: DataSourceBody,
  before: { key: string } | null,
): DraftOp[] {
  const add: DraftOp = { op: 'add', object: { id, kind: 'data_source', key, body } };
  if (!before) return [add];
  if (before.key !== key) return [{ op: 'remove', id }, add];
  return [{ op: 'update', id, body }];
}
