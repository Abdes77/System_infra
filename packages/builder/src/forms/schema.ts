// What the settings form reads of a JSON Schema (the output of `settingsJsonSchema`): which
// widget a node gets, its label, and the value a new list item starts with. Pure.
export type Schema = { [key: string]: unknown };
export type Path = ReadonlyArray<string | number>;

export type WidgetKind =
  | 'text'
  | 'number'
  | 'switch'
  | 'select'
  | 'localizedText'
  | 'markdown'
  | 'longText'
  | 'recordType'
  | 'dataSource'
  | 'field'
  | 'fieldList'
  | 'recordPanelList'
  | 'page'
  | 'view'
  | 'expression'
  | 'operand'
  | 'operandMap'
  | 'union'
  | 'action'
  | 'object'
  | 'list'
  | 'json';

const isSchema = (v: unknown): v is Schema =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const schemasOf = (v: unknown): Schema[] => (Array.isArray(v) ? v.filter(isSchema) : []);

export function typeOf(schema: Schema): string | undefined {
  return typeof schema.type === 'string' ? schema.type : undefined;
}

/** An object of text values keyed by language: a `LocalizedText`. */
export function isLanguageMap(schema: Schema): boolean {
  const more = schema.additionalProperties;
  return (
    typeOf(schema) === 'object' &&
    !isSchema(schema.properties) &&
    isSchema(more) &&
    typeOf(more) === 'string'
  );
}

/** The branches of a union of single-property objects, as the operand editor offers them. */
export function operandBranches(schema: Schema): { kind: string; schema: Schema }[] | undefined {
  const branches = schemasOf(schema.anyOf ?? schema.oneOf);
  if (branches.length < 2) return undefined;
  const out: { kind: string; schema: Schema }[] = [];
  for (const b of branches) {
    const props = isSchema(b.properties) ? Object.entries(b.properties) : [];
    const [only] = props;
    if (typeOf(b) !== 'object' || props.length !== 1 || !only || !isSchema(only[1]))
      return undefined;
    out.push({ kind: only[0], schema: only[1] });
  }
  return out;
}

/** The operand every value of a map by name is (the params of a module): its schema. */
export function operandMapOf(schema: Schema): Schema | undefined {
  const values = schema.additionalProperties;
  return typeOf(schema) === 'object' &&
    !isSchema(schema.properties) &&
    isSchema(values) &&
    operandBranches(values)
    ? values
    : undefined;
}

/** A union of objects told apart by the text of one member (`by`), such as `kind`. */
export interface Union {
  by: string;
  /** Each text the member may have with the branch it stands for; a branch may have several. */
  kinds: { kind: string; schema: Schema }[];
}

/** The texts a `const` or an `enum` of texts allows; none for any other schema. */
function textsOf(schema: Schema | undefined): string[] {
  const all = Array.isArray(schema?.enum) ? schema.enum : [schema?.const];
  return all.every((v): v is string => typeof v === 'string') ? all : [];
}

/** The kinds of a union whose branches share a member that names them, no text twice. */
export function unionOf(schema: Schema): Union | undefined {
  const all = schema.anyOf ?? schema.oneOf;
  const branches = schemasOf(all);
  const [first] = branches;
  if (!first || branches.length < 2 || branches.length !== (all as unknown[]).length)
    return undefined;
  if (!branches.every((b) => typeOf(b) === 'object')) return undefined;
  for (const { name: by } of propertiesOf(first)) {
    const texts = branches.map((b) => textsOf(memberOf(b, by)));
    const kinds = branches.flatMap((b, i) =>
      (texts[i] as string[]).map((kind) => ({ kind, schema: b })),
    );
    if (texts.every((t) => t.length > 0) && new Set(kinds.map((k) => k.kind)).size === kinds.length)
      return { by, kinds };
  }
  return undefined;
}

/**
 * The value of a union with another kind chosen: what a new one of that kind starts with, and the
 * members of the old value the new kind has too, where both kinds edit them with the same widget.
 */
export function withKind(
  union: Union,
  value: Record<string, unknown>,
  kind: string,
): Record<string, unknown> {
  const { by, kinds } = union;
  const to = kinds.find((k) => k.kind === kind);
  if (!to) return value;
  const from = kinds.find((k) => k.kind === value[by]);
  // One branch for both kinds: nothing but the name changes.
  if (from?.schema === to.schema) return { ...value, [by]: kind };
  const out = defaultValueOf(to.schema) as Record<string, unknown>;
  for (const p of propertiesOf(to.schema)) {
    if (value[p.name] === undefined) continue;
    const before = from && memberOf(from.schema, p.name);
    if (!before || widgetOf(before) === widgetOf(p.schema)) out[p.name] = value[p.name];
  }
  return { ...out, [by]: kind };
}

export function itemsOf(schema: Schema): Schema | undefined {
  return isSchema(schema.items) ? schema.items : undefined;
}

/** The widget of a schema node: the `x-widget` hint where it fits the type, else the type. */
export function widgetOf(schema: Schema): WidgetKind {
  const hint = typeof schema['x-widget'] === 'string' ? schema['x-widget'] : undefined;
  const type = typeOf(schema);
  const items = itemsOf(schema);
  if (hint === 'recordType' && type === 'string') return 'recordType';
  // A data source (a text), the values of its parameters (an object) or its columns (a list).
  if (hint === 'dataSource') return 'dataSource';
  if (hint === 'page' && type === 'string') return 'page';
  if (hint === 'view' && type === 'string') return 'view';
  if (hint === 'field' && type === 'string') return 'field';
  if (hint === 'field' && type === 'array' && items && typeOf(items) === 'string')
    return 'fieldList';
  if (hint === 'expression') return 'expression';
  if (hint === 'action') return 'action';
  if (hint === 'operand' && operandBranches(schema)) return 'operand';
  if (hint === 'markdown' && isLanguageMap(schema)) return 'markdown';
  // Markdown in one language: a text of several lines.
  if (hint === 'markdown' && type === 'string') return 'longText';
  if (
    Array.isArray(schema.enum) &&
    (schema.enum.every((v) => typeof v === 'string') ||
      schema.enum.every((v) => typeof v === 'number'))
  )
    return 'select';
  if (type === 'string') return 'text';
  if (type === 'number' || type === 'integer') return 'number';
  if (type === 'boolean') return 'switch';
  if (isLanguageMap(schema)) return 'localizedText';
  if (type === 'object' && isSchema(schema.properties)) return 'object';
  if (operandMapOf(schema)) return 'operandMap';
  if (type === 'array' && items) {
    if (items['x-widget'] === 'field' && typeOf(items) === 'string') return 'fieldList';
    if (items['x-widget'] === 'recordPanel' && typeOf(items) === 'string') return 'recordPanelList';
    return 'list';
  }
  if (operandBranches(schema)) return 'operand';
  if (unionOf(schema)) return 'union';
  return 'json';
}

/** The properties of an object schema with whether each is required. */
export function propertiesOf(
  schema: Schema,
): { name: string; schema: Schema; required: boolean }[] {
  const props = isSchema(schema.properties) ? schema.properties : {};
  const required = new Set(
    Array.isArray(schema.required) ? schema.required.filter((r) => typeof r === 'string') : [],
  );
  return Object.entries(props)
    .filter((e): e is [string, Schema] => isSchema(e[1]))
    .map(([name, s]) => ({ name, schema: s, required: required.has(name) }));
}

/** One property of an object schema. */
export function memberOf(schema: Schema, name: string): Schema | undefined {
  return propertiesOf(schema).find((p) => p.name === name)?.schema;
}

/** The value a new item or a newly chosen branch starts with: defaults, else the emptiest valid-looking value. */
export function defaultValueOf(schema: Schema): unknown {
  if (schema.default !== undefined) return structuredClone(schema.default);
  switch (widgetOf(schema)) {
    case 'object': {
      const out: Record<string, unknown> = {};
      for (const p of propertiesOf(schema)) {
        if (p.required || p.schema.default !== undefined) out[p.name] = defaultValueOf(p.schema);
      }
      return out;
    }
    case 'list':
    case 'fieldList':
    case 'recordPanelList':
      return [];
    case 'localizedText':
    case 'markdown':
    case 'operandMap':
      return {};
    case 'number':
      return typeof schema.minimum === 'number' ? schema.minimum : 0;
    case 'switch':
      return false;
    case 'select':
      return (schema.enum as (string | number)[])[0];
    case 'operand': {
      const first = operandBranches(schema)?.[0];
      return first ? { [first.kind]: defaultValueOf(first.schema) } : {};
    }
    case 'union': {
      const union = unionOf(schema);
      return union ? withKind(union, {}, union.kinds[0]?.kind ?? '') : {};
    }
    default:
      return typeOf(schema) === 'string' || widgetOf(schema) !== 'json' ? '' : null;
  }
}

/** The settings a new block starts with: required properties and defaults. */
export function emptySettings(schema: Schema): Record<string, unknown> {
  return (defaultValueOf(schema) as Record<string, unknown>) ?? {};
}

export function pathKey(path: Path): string {
  return path.join('.');
}

/** The last part of `records:list.settings.typeId`: the property's name in the catalog. */
export function labelTail(schema: Schema): string | undefined {
  const key = schema['x-label'];
  return typeof key === 'string' ? key.split('.').pop() : undefined;
}
