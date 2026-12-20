// The cases of the print permission matrix of part 10A (docs/design/part-10.md section 5, T10A,
// "K2 cases"; 2.15, 2.16, 2.17) and the reference model that says what each of them must give.
// Built like `part-03-oracle.ts`: the model reads the role itself, evaluates its read condition on
// the record values it holds, works out the fields a template reads from the template's own
// description below, and applies the rules of the design as written ("hidden means blank",
// "strict refuses a hidden used field, then a field image that cannot be inlined", "an unreadable
// record is `print_record_missing` on every path"). It uses neither `buildAccessPolicy`, the
// record store, the print walk, the loader nor the formula engine.
//
// The matrix: read rule {allowed, by condition true, by condition false, denied} × field mode
// {visible, hidden, read-only} × path {preview HTML, PDF text, print.value, print.lines,
// print.image, strict}. One role per case gives the printed type and the line type the same read
// rule, and the field mode to the three printed fields: `code` of the printed type (the field, the
// formula), `photo` of the printed type (the image) and `code` of the line type (the column).
import type { AccessRule, ExprNode, FieldDef, RecordTypeDef, SchemaView } from '@erp/records';
import type { RoleDef, TypeRule } from '../../src/index.ts';
import { ALLOW, eq, STORAGES, when } from '../contract/support.ts';

export const READ_RULES = ['allowed', 'by condition true', 'by condition false', 'denied'] as const;
export type ReadRule = (typeof READ_RULES)[number];
export const FIELD_MODES = ['visible', 'hidden', 'read-only'] as const;
export type FieldMode = (typeof FIELD_MODES)[number];
export const PATHS = [
  'preview HTML',
  'PDF text',
  'print.value',
  'print.lines',
  'print.image',
  'strict',
] as const;
export type PrintPath = (typeof PATHS)[number];
export type Storage = (typeof STORAGES)[number];

/** The email of the records the read condition admits; the condition "false" asks for another. */
export const SEEN = 'seen@example.com';
const ELSEWHERE = 'elsewhere@example.com';

// ---------- the schema ----------

const id = (n: number) => `0190da10-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;

/** The printed type and the line type of one storage setting. */
export interface PrintTypes {
  printed: RecordTypeDef;
  line: RecordTypeDef;
}

function typesOf(storage: Storage): PrintTypes {
  const base = storage === 'json' ? 0x100 : 0x200;
  const table = storage === 'table';
  const printedId = id(base);
  const lineId = id(base + 0x80);
  const field = (n: number, key: string, type: FieldDef['type'], extra: Partial<FieldDef> = {}) =>
    ({ id: id(base + n), key, type, ...extra }) as FieldDef;
  const printed: RecordTypeDef = {
    id: printedId,
    key: `print_sheet_${storage}`,
    storage,
    ...(table ? { table: 'rt_sample' } : {}),
    labelFieldId: id(base + 1),
    fields: [
      field(1, 'title', 'text', table ? { column: 'c_text' } : {}),
      field(2, 'code', 'text'),
      field(3, 'email', 'email'),
      field(4, 'photo', 'attachment'),
    ],
  };
  const line: RecordTypeDef = {
    id: lineId,
    key: `print_line_${storage}`,
    storage,
    ...(table ? { table: 'rt_sample' } : {}),
    labelFieldId: id(base + 0x81),
    fields: [
      field(0x81, 'title', 'text', table ? { column: 'c_text' } : {}),
      field(0x82, 'code', 'text'),
      field(0x83, 'email', 'email'),
      field(0x84, 'parent', 'reference', {
        targetTypeId: printedId,
        onDelete: 'clear',
        ...(table ? { column: 'c_uuid' } : {}),
      }),
    ],
  };
  return { printed, line };
}

/** The two types of each storage setting, as one schema. */
export function part10aSchema(): SchemaView {
  return { types: STORAGES.flatMap((s) => [typesOf(s).printed, typesOf(s).line]) };
}

/** The printed type and line type of `storage` in `schema`. */
export function typesIn(schema: SchemaView, storage: Storage): PrintTypes {
  const own = typesOf(storage);
  const find = (t: RecordTypeDef) => {
    const found = schema.types.find((x) => x.id === t.id);
    if (!found) throw new Error(`no type ${t.key}`);
    return found;
  };
  return { printed: find(own.printed), line: find(own.line) };
}

export const fieldOf = (type: RecordTypeDef, key: string): string => {
  const found = type.fields.find((f) => f.key === key);
  if (!found) throw new Error(`type ${type.key} has no field ${key}`);
  return found.id;
};

// ---------- the records ----------

/** Values keyed by field key. */
export type KeyValues = Record<string, string>;
export interface LineFixture {
  values: KeyValues;
  /** Whether the line points at the printed record (else at another record). */
  ofPrinted: boolean;
}
/** The files of `photo` of the printed record, in order: what the scan said of each. */
export const PHOTO_FILES = ['clean', 'infected'] as const;

/** The records of one storage setting, with a marker text in every printed value. */
export interface Fixture {
  printed: KeyValues;
  /** Another record of the printed type: the parent of a decoy line. */
  other: KeyValues;
  lines: LineFixture[];
  /** The text that shows each file of `photo` in a document (its base64), by `PHOTO_FILES`. */
  images: Record<(typeof PHOTO_FILES)[number], string>;
}

export function fixtureOf(storage: Storage, images: Fixture['images']): Fixture {
  return {
    printed: { title: `Printed sheet ${storage}`, code: `pcode${storage}mark`, email: SEEN },
    other: { title: `Other sheet ${storage}`, code: `ocode${storage}mark`, email: SEEN },
    lines: [
      {
        values: { title: `Line one ${storage}`, code: `lcode${storage}one`, email: SEEN },
        ofPrinted: true,
      },
      {
        values: { title: `Line two ${storage}`, code: `lcode${storage}two`, email: SEEN },
        ofPrinted: true,
      },
      {
        values: { title: `Decoy line ${storage}`, code: `dcode${storage}mark`, email: SEEN },
        ofPrinted: false,
      },
    ],
    images,
  };
}

// ---------- the templates ----------

/** A block of a template, by field keys; the test builds the block nodes from it. */
export type TemplateBlock =
  | { type: 'print.field'; field: string }
  | { type: 'print.value'; fn: 'UPPER'; field: string }
  | {
      type: 'print.lines';
      refField: string;
      columns: string[];
      sort: string[];
    }
  | { type: 'print.image'; field: string; index: number };

export const TEMPLATE_NAMES = [
  'field',
  'value',
  'lines',
  'lines by code',
  'image',
  'image not clean',
] as const;
export type TemplateName = (typeof TEMPLATE_NAMES)[number];

/** The body of each template; every one starts with the visible title of the printed record. */
export const TEMPLATES: Record<TemplateName, TemplateBlock[]> = {
  field: [
    { type: 'print.field', field: 'title' },
    { type: 'print.field', field: 'code' },
  ],
  value: [
    { type: 'print.field', field: 'title' },
    { type: 'print.value', fn: 'UPPER', field: 'code' },
  ],
  lines: [
    { type: 'print.field', field: 'title' },
    { type: 'print.lines', refField: 'parent', columns: ['title', 'code'], sort: ['title'] },
  ],
  // Sorted by the printed column: its sort field is the field of the mode.
  'lines by code': [
    { type: 'print.field', field: 'title' },
    { type: 'print.lines', refField: 'parent', columns: ['title'], sort: ['code'] },
  ],
  image: [
    { type: 'print.field', field: 'title' },
    { type: 'print.image', field: 'photo', index: 0 },
  ],
  // `photo` at index 1 holds an infected file.
  'image not clean': [
    { type: 'print.field', field: 'title' },
    { type: 'print.image', field: 'photo', index: 1 },
  ],
};

/** The formula text of a `print.value` block. */
export const formulaText = (b: Extract<TemplateBlock, { type: 'print.value' }>): string =>
  `${b.fn}(${b.field})`;

/** The builds of a path: which template, strict or not; `strict` builds every template. */
export function buildsOf(path: PrintPath): { template: TemplateName; strict: boolean }[] {
  switch (path) {
    case 'preview HTML':
    case 'PDF text':
      return [{ template: 'field', strict: false }];
    case 'print.value':
      return [{ template: 'value', strict: false }];
    case 'print.lines':
      return [{ template: 'lines', strict: false }];
    case 'print.image':
      return [{ template: 'image', strict: false }];
    case 'strict':
      return TEMPLATE_NAMES.map((template) => ({ template, strict: true }));
  }
}

// ---------- the roles ----------

export const ROLE_ID = '0190da10-0000-7000-8000-00000000f001';
/** The fields that take the case's mode: the printed field of each path. */
export const MODED: { type: 'printed' | 'line'; key: string }[] = [
  { type: 'printed', key: 'code' },
  { type: 'printed', key: 'photo' },
  { type: 'line', key: 'code' },
];

/** The one role of a case: the read rule on both types, the mode on the printed fields. */
export function roleOf(types: PrintTypes, read: ReadRule, mode: FieldMode): RoleDef {
  const ruleFor = (type: RecordTypeDef): TypeRule => {
    const email = fieldOf(type, 'email');
    const reads: Record<ReadRule, AccessRule | undefined> = {
      allowed: ALLOW,
      'by condition true': when(eq(email, { value: SEEN })),
      'by condition false': when(eq(email, { value: ELSEWHERE })),
      denied: undefined,
    };
    const rule: TypeRule = {};
    const readRule = reads[read];
    if (readRule) rule.read = readRule;
    if (mode !== 'visible') {
      const which = type.id === types.printed.id ? 'printed' : 'line';
      rule.fields = Object.fromEntries(
        MODED.filter((m) => m.type === which).map((m) => [
          fieldOf(type, m.key),
          mode === 'hidden' ? 'hidden' : 'readonly',
        ]),
      );
    }
    return rule;
  };
  return {
    id: ROLE_ID,
    grants: {},
    rules: { [types.printed.id]: ruleFor(types.printed), [types.line.id]: ruleFor(types.line) },
  };
}

// ---------- the reference model ----------

export type Outcome =
  | { kind: 'record missing' }
  | { kind: 'refused'; code: 'print_hidden_field' | 'print_image_missing'; fieldIds: string[] }
  | {
      kind: 'printed';
      /** Texts the document holds. */
      shown: string[];
      /** Texts it must not hold. */
      blank: string[];
      /** Every field the template reads, ascending. */
      used: string[];
      /** Those of `used` the person may not see, ascending. */
      hidden: string[];
    };

/** A condition of permissions.md §1.5 on values keyed by field id: `eq`, `and`, `or`. */
function holds(node: ExprNode, values: Record<string, string>): boolean {
  const n = node as unknown as Record<string, unknown>;
  if (n.op === 'and') return (n.args as ExprNode[]).every((a) => holds(a, values));
  if (n.op === 'or') return (n.args as ExprNode[]).some((a) => holds(a, values));
  if (n.op === 'eq') {
    const side = (o: unknown): unknown => {
      const x = o as { field?: string; value?: unknown };
      if (typeof x?.field === 'string') return values[x.field] ?? null;
      return x?.value;
    };
    return side(n.left) === side(n.right);
  }
  throw new Error(`the oracle does not know the condition ${String(n.op)}`);
}

function model(roles: RoleDef[]) {
  const byId = (type: RecordTypeDef, values: KeyValues) =>
    Object.fromEntries(Object.entries(values).map(([k, v]) => [fieldOf(type, k), v]));
  /** Whether a role's read rule admits a record of `type` with `values`. */
  const readable = (type: RecordTypeDef, values: KeyValues): boolean =>
    roles.some((role) => {
      const rule = role.rules[type.id]?.read;
      if (!rule?.allow) return false;
      return rule.when === undefined || holds(rule.when.root, byId(type, values));
    });
  /** Hidden when every role that has a rule for the type hides it. */
  const hidden = (type: RecordTypeDef, fieldId: string): boolean => {
    const ruled = roles.filter((r) => r.rules[type.id] !== undefined);
    return ruled.length > 0 && ruled.every((r) => r.rules[type.id]?.fields?.[fieldId] === 'hidden');
  };
  return { readable, hidden };
}

/** What one build of `template` gives for the role on the records of `fixture`. */
export function outcomeOf(
  types: PrintTypes,
  roles: RoleDef[],
  fixture: Fixture,
  template: TemplateName,
  strict: boolean,
): Outcome {
  const { readable, hidden } = model(roles);
  const { printed, line } = types;
  if (!readable(printed, fixture.printed)) return { kind: 'record missing' };

  // The fields the template reads, as (type, field id).
  const used: { type: RecordTypeDef; fieldId: string }[] = [];
  const use = (type: RecordTypeDef, key: string) =>
    used.push({ type, fieldId: fieldOf(type, key) });
  for (const block of TEMPLATES[template]) {
    if (block.type === 'print.field' || block.type === 'print.value') use(printed, block.field);
    else if (block.type === 'print.image') use(printed, block.field);
    else {
      use(line, block.refField);
      for (const k of block.sort) use(line, k);
      for (const k of block.columns) use(line, k);
    }
  }
  const usedIds = [...new Set(used.map((u) => u.fieldId))].sort();
  const hiddenIds = [
    ...new Set(used.filter((u) => hidden(u.type, u.fieldId)).map((u) => u.fieldId)),
  ].sort();
  const seen = (type: RecordTypeDef, key: string) => !hidden(type, fieldOf(type, key));

  if (strict && hiddenIds.length > 0) {
    return { kind: 'refused', code: 'print_hidden_field', fieldIds: hiddenIds };
  }
  const shown: string[] = [];
  const blank: string[] = [];
  const put = (yes: boolean, text: string) => (yes ? shown : blank).push(text);
  for (const block of TEMPLATES[template]) {
    if (block.type === 'print.field') {
      put(seen(printed, block.field), fixture.printed[block.field] ?? '');
    } else if (block.type === 'print.value') {
      const raw = fixture.printed[block.field] ?? '';
      // The formula's own result, and never the raw value it reads.
      put(seen(printed, block.field), raw.toUpperCase());
      blank.push(raw);
    } else if (block.type === 'print.image') {
      const file = PHOTO_FILES[block.index];
      const inlined = seen(printed, block.field) && file === 'clean';
      if (strict && seen(printed, block.field) && file !== undefined && !inlined) {
        return {
          kind: 'refused',
          code: 'print_image_missing',
          fieldIds: [fieldOf(printed, block.field)],
        };
      }
      // The file at the index when it is inlined; no other file of the field, ever.
      for (const f of PHOTO_FILES) put(inlined && f === file, fixture.images[f]);
    } else {
      // The rows of the line type that point at the printed record and that the person may
      // read; of each, the columns the template prints and the person may see.
      for (const l of fixture.lines) {
        const listed = l.ofPrinted && readable(line, l.values);
        for (const key of ['title', 'code']) {
          const text = l.values[key] ?? '';
          put(listed && block.columns.includes(key) && seen(line, key), text);
        }
      }
    }
  }
  // Nothing of the other record reaches the document.
  for (const v of Object.values(fixture.other)) if (v !== SEEN) blank.push(v);
  return { kind: 'printed', shown, blank, used: usedIds, hidden: hiddenIds };
}

// ---------- the cases ----------

export interface Part10aCase {
  title: string;
  storage: Storage;
  read: ReadRule;
  mode: FieldMode;
  path: PrintPath;
  roles: RoleDef[];
  builds: { template: TemplateName; strict: boolean; outcome: Outcome }[];
}

/** Every case of one storage setting: read rule × field mode × path. */
export function part10aCases(types: PrintTypes, storage: Storage, fixture: Fixture): Part10aCase[] {
  const cases: Part10aCase[] = [];
  for (const read of READ_RULES) {
    for (const mode of FIELD_MODES) {
      const roles = [roleOf(types, read, mode)];
      for (const path of PATHS) {
        cases.push({
          title: `read ${read}, field ${mode}, path ${path}, ${storage} storage`,
          storage,
          read,
          mode,
          path,
          roles,
          builds: buildsOf(path).map(({ template, strict }) => ({
            template,
            strict,
            outcome: outcomeOf(types, roles, fixture, template, strict),
          })),
        });
      }
    }
  }
  return cases;
}
