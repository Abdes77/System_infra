// TPERFS01 (QPERF.1): the API's body forms know every member of the strict body forms of
// `@erp/config`, one level of nested objects included, so that nothing a `builder.draftGet` read
// gives is dropped on its way back through `builder.draftApply`. A full body of every kind (every
// member set) comes back unchanged from `draftOpSchema` (`update`: the first-match union
// `objectBodySchema`) and `newObjectSchema` (`add`), and a field from `resolvedFieldSchema`
// (`config.resolve`).
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import * as strict from '../../config/src/format/schema.ts';
import { schemas } from '../src/index.ts';

const id = (n: number): string => `0190f12c-7e5f-7000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const FIELD = id(2);
const ROLE = id(3);
const PAGE = id(4);

type Def = { type: string; [k: string]: unknown };
const defOf = (s: unknown): Def => (s as { _zod: { def: Def } })._zod.def;

/** The schema under optional, nullable, default, lazy, array and record wrappers. */
function unwrap(s: unknown): unknown {
  let at = s;
  for (let i = 0; i < 20; i += 1) {
    const def = defOf(at);
    if (def.type === 'optional' || def.type === 'nullable' || def.type === 'default') {
      at = def.innerType;
    } else if (def.type === 'lazy') at = (def.getter as () => unknown)();
    else if (def.type === 'array') at = def.element;
    else if (def.type === 'record') at = def.valueType;
    else return at;
  }
  return at;
}
const shapeOf = (s: unknown): Record<string, unknown> | null => {
  const def = defOf(s);
  return def.type === 'object' ? (def.shape as Record<string, unknown>) : null;
};
/** The keys a record of enum keys may hold (a role's grants); null for any other schema. */
const recordKeys = (s: unknown): string[] | null => {
  let at = s;
  while (['optional', 'nullable'].includes(defOf(at).type)) at = defOf(at).innerType;
  const def = defOf(at);
  if (def.type !== 'record') return null;
  const key = defOf(def.keyType);
  return key.type === 'enum' ? Object.keys(key.entries as Record<string, unknown>) : null;
};

/**
 * The member paths of `strictForm` that `apiForm` does not name, down to `depth` levels of nested
 * objects (through lists and records).
 */
function missing(strictForm: unknown, apiForm: unknown, depth: number, at = ''): string[] {
  const want = shapeOf(unwrap(strictForm));
  if (!want) return [];
  const have = shapeOf(unwrap(apiForm));
  if (!have) {
    const keys = recordKeys(apiForm);
    return keys
      ? Object.keys(want)
          .filter((k) => !keys.includes(k))
          .map((k) => `${at}${k}`)
      : [at];
  }
  const out: string[] = [];
  for (const [key, member] of Object.entries(want)) {
    if (!Object.hasOwn(have, key)) out.push(`${at}${key}`);
    else if (depth > 0) out.push(...missing(member, have[key], depth - 1, `${at}${key}.`));
  }
  return out;
}

describe('the member comparison', () => {
  it('finds a member the API form lacks, nested ones included', async () => {
    const { z: zod } = await import('zod');
    const s = zod.strictObject({ a: zod.string(), n: zod.object({ b: zod.number() }).optional() });
    const api = zod.object({ n: zod.array(zod.object({})).optional() });
    expect(missing(s, api, 1)).toEqual(['a', 'n.b']);
  });
});

const KINDS = [
  ['record_type', strict.recordTypeBodySchema, schemas.recordTypeBodySchema],
  ['field', strict.fieldBodySchema, schemas.fieldBodySchema],
  ['nav_item', strict.navItemBodySchema, schemas.navItemBodySchema],
  ['page', strict.pageHeadSchema, schemas.pageBodySchema],
  ['role', strict.roleBodySchema, schemas.roleBodySchema],
  ['theme', strict.themeBodySchema, schemas.themeBodySchema],
] as const;

describe('the API body forms', () => {
  // A role's action rule sits two levels down (`rules` → type rule → `read`).
  it.each(KINDS)('%s names every member of the strict form of @erp/config', (_k, s, api) => {
    expect(missing(s, api, 2)).toEqual([]);
  });
});

const option = (n: number) => ({ id: `opt_${n}`, label: { en: `Option ${n}`, fr: `Choix ${n}` } });
/** Every member set; the content need not be sound (the schemas judge shapes only). */
const fullField = {
  typeId: TYPE,
  type: 'text' as const,
  name: { en: 'Number', de: 'Nummer' },
  order: 30,
  required: true,
  indexed: true,
  column: 'number',
  options: [option(1), option(2)],
  targetTypeId: TYPE,
  unique: true,
  onDelete: 'block' as const,
  autoNumber: {
    prefix: 'INV-',
    digits: 6,
    pattern: '{YYYY}-{####}',
    dateFieldId: FIELD,
    perFieldId: FIELD,
    at: 'post' as const,
  },
  orgUnitDefault: 'creator' as const,
  computed: { formula: 'amount * 2', stored: true },
  defaultValue: { formula: 'TODAY()' },
  showWhen: { formula: 'amount > 0' },
  tags: ['financial', 'payroll'],
};
const condition = {
  v: 1,
  root: { op: 'eq', left: { field: FIELD }, right: { var: 'user.id' } },
};
const FULL = {
  record_type: {
    name: { en: 'Invoice' },
    pluralName: { en: 'Invoices' },
    storage: 'table',
    table: 'invoices',
    labelFieldId: FIELD,
    rules: [{ id: id(5), check: 'amount >= 0', message: { en: 'Not negative' }, fieldId: FIELD }],
  },
  field: fullField,
  nav_item: {
    label: { en: 'Invoices' },
    order: 10,
    icon: 'file',
    parentId: id(20),
    pageId: PAGE,
    roles: [ROLE],
  },
  page: {
    title: { en: 'Invoices' },
    params: [{ name: 'recordId', type: 'id', required: true }],
    vars: [{ name: 'tab', type: 'text', initial: 'open' }],
    root: {
      id: id(30),
      type: 'list',
      v: 1,
      settings: { typeId: TYPE, pageSize: 25 },
      on: { create: { do: 'openPage', pageId: PAGE, params: { recordId: { field: 'id' } } } },
      visibleWhen: condition,
      roles: [ROLE],
      children: [{ id: id(31), type: 'text', v: 2, settings: {} }],
    },
    roles: [ROLE],
    feature: 'invoices.list',
  },
  role: {
    name: { en: 'Clerk' },
    grants: { customize: true },
    rules: {
      [TYPE]: {
        read: { allow: true, when: condition, via: [{ field: FIELD }] },
        create: { allow: true },
        update: { allow: true, when: condition },
        delete: { allow: false },
        fields: { [FIELD]: 'readonly' },
        tags: { financial: 'hidden' },
        actions: { export: { allow: false } },
      },
    },
    homePageId: PAGE,
    order: 20,
    tagRules: { personal: 'readonly' },
    audience: 'members',
  },
  theme: {
    appName: 'Invoices',
    shortName: 'Inv',
    colors: { primary: '#112233', accent: '#445566' },
    logoFileId: id(40),
    icons: { s192: id(41), s512: id(42), maskable512: id(43) },
  },
  workflow: {
    name: { en: 'Follow up' },
    description: { en: 'Tells the clerks' },
    enabled: true,
    trigger: { kind: 'record', typeId: TYPE, on: ['updated'], fields: [FIELD] },
    runAs: { kind: 'role', roleId: ROLE },
    start: id(50),
    steps: [{ id: id(50), type: 'notify', to: { roles: [ROLE] }, title: { en: '{record}' } }],
  },
} as const;

/** The strict form of each kind, for the proof that each full body sets every member. */
const STRICT: Record<keyof typeof FULL, z.ZodType> = {
  record_type: strict.recordTypeBodySchema,
  field: strict.fieldBodySchema,
  nav_item: strict.navItemBodySchema,
  page: strict.pageHeadSchema,
  role: strict.roleBodySchema,
  theme: strict.themeBodySchema,
  workflow: strict.workflowObjectBodySchema,
};

describe('a full body of every kind', () => {
  const kinds = Object.keys(FULL) as (keyof typeof FULL)[];

  it.each(kinds)('%s sets every member of its strict form', (kind) => {
    const body = FULL[kind];
    expect(() => STRICT[kind].parse(body)).not.toThrow();
    const s = shapeOf(STRICT[kind]);
    if (s) expect(Object.keys(body).sort()).toEqual(Object.keys(s).sort());
  });

  it.each(kinds)('%s comes back unchanged from update and add', (kind) => {
    const body = FULL[kind];
    const update = schemas.draftOpSchema.parse({ op: 'update', id: id(60), body });
    expect(update).toEqual({ op: 'update', id: id(60), body });
    const object = { id: id(61), kind, key: `x_${kind}`, body };
    expect(schemas.newObjectSchema.parse(object)).toEqual(object);
    expect(schemas.draftOpSchema.parse({ op: 'add', object })).toEqual({ op: 'add', object });
    // As an object of a document (`draftGet`).
    const live = { ...object, rev: 3, base: { layer: id(62), rev: 2 } };
    expect(schemas.configObjectSchema.parse(live)).toEqual(live);
  });
});

describe('a field body', () => {
  it('fieldBodySchema keeps every member', () => {
    expect(schemas.fieldBodySchema.parse(fullField)).toEqual(fullField);
  });

  it.each([
    ['unique', { unique: false }],
    ['onDelete', { onDelete: 'cascade' }],
    ['autoNumber, prefix only', { autoNumber: { prefix: 'N' } }],
    ['autoNumber, digits only', { autoNumber: { digits: 12 } }],
    ['autoNumber, empty', { autoNumber: {} }],
  ])('fieldBodySchema keeps %s alone', (_label, extra) => {
    const body = { typeId: TYPE, type: 'reference', name: { en: 'Link' }, order: 1, ...extra };
    expect(schemas.fieldBodySchema.parse(body)).toEqual(body);
  });

  it('resolvedFieldSchema (config.resolve) keeps unique, onDelete and autoNumber', () => {
    const resolved = { ...fullField, id: FIELD, key: 'x_number', readonly: false };
    const out = schemas.resolvedFieldSchema.parse(resolved);
    expect(out).toEqual(resolved);
    expect(out).toMatchObject({
      unique: true,
      onDelete: 'block',
      autoNumber: { prefix: 'INV-', digits: 6 },
    });
  });

  it('resolvedRecordTypeSchema keeps the `export` answer, and its absence (§5.8)', () => {
    const access = {
      read: { allow: true },
      create: { allow: false },
      update: { allow: true, when: condition },
      delete: { allow: false },
    };
    const type = { ...FULL.record_type, id: TYPE, key: 'x_invoice', fields: [], access };
    expect(schemas.resolvedRecordTypeSchema.parse(type)).toEqual(type);
    for (const answer of [
      { allow: false },
      { allow: true, when: condition },
      { allow: true, opaque: true },
    ]) {
      const named = { ...type, access: { ...access, export: answer } };
      expect(schemas.resolvedRecordTypeSchema.parse(named)).toEqual(named);
    }
  });

  it('the draft view and a template layer keep the three', () => {
    const object = { id: FIELD, kind: 'field', key: 'x_number', rev: 1, body: fullField };
    const doc = { schemaVersion: 2, objects: [object] };
    const view = {
      open: true,
      baseVersion: 1,
      pins: [],
      doc,
      rev: 1,
      updatedBy: null,
      updatedAt: null,
      issues: [],
    };
    expect(schemas.draftViewSchema.parse(view)).toEqual(view);
    const layer = { templateId: id(70), version: 1, doc };
    expect(schemas.configLayerSchema.parse(layer)).toEqual(layer);
  });
});
