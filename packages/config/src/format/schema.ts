// Zod schemas of the configuration format (docs/contracts/configuration.md §1, §2): the document,
// each object kind, its entry, pages and block nodes. Browser-safe. Nothing here reads
// `settings`: it is opaque (§2.6). Conditions (`when`, `visibleWhen`) are only required to be
// objects here; `parseExpr` judges them in `document.ts`.

import { PART_NAME_PATTERN } from '@erp/module-registry/names';
import {
  GRANT_KEYS,
  NAMED_ACTION_PATTERN,
  NAMED_ACTIONS_MAX,
  RULE_ACTIONS,
  VIA_BRANCHES_MAX,
} from '@erp/permissions';
import {
  BRANCH_ACTIONS,
  FIELD_TAGS_MAX,
  FIELD_TYPE_KEYS,
  SYSTEM_FIELDS,
  TAG_PATTERN,
} from '@erp/records/model';
import { workflowBodySchema } from '@erp/workflow';
import { z } from 'zod';
import {
  DATA_SOURCE_CACHE_MAX,
  DATA_SOURCE_COLUMN_TYPES,
  DATA_SOURCE_COLUMNS_MAX,
  DATA_SOURCE_INPUT_MAX_BYTES,
  DATA_SOURCE_PARAM_TYPES,
  DATA_SOURCE_PARAMS_MAX,
  DATA_SOURCE_PATH_MAX,
  type DataSourceBody,
  EVENT_PATTERN,
  FEATURE_PATTERN,
  ICON_PATTERN,
  ID_PATTERN,
  KEY_PATTERN,
  LANGUAGE_PATTERN,
  NAME_PATTERN,
  OBJECT_KINDS,
  OPERATION_ARGS_MAX,
  PAGE_PARAMS_MAX,
  PAGE_VARS_MAX,
  TAG_RULES_MAX,
  TEXT_MAX,
  VIEW_COLUMNS_MAX,
  VIEW_MEASURES_MAX,
  VIEW_PERIODS,
  VIEW_SORT_MAX,
  type ViewBody,
  type WorkflowBody,
} from '../contract.ts';
import { isJson, isPlain } from './issues.ts';

/** A lower-case UUID (§1.3). */
export const idSchema = z.string().regex(ID_PATTERN);
const positiveInt = z.number().int().positive();

/** §2.1: language to text; `en` is always there; 1 to 200 characters each. */
export const localizedTextSchema = z
  .record(z.string(), z.string())
  .refine(
    (t) =>
      Object.hasOwn(t, 'en') &&
      Object.entries(t).every(
        ([lang, text]) =>
          LANGUAGE_PATTERN.test(lang) && text.length > 0 && [...text].length <= TEXT_MAX,
      ),
  );

/** A list of role ids (§2.4): 1 or more different ones; the length is a fair-use limit (§6.7). */
export const roleList = z
  .array(idSchema)
  .min(1)
  .refine((l) => new Set(l).size === l.length);

// ---------- operands and actions (§2.7) ----------

const VAR_NAME = /^(user\.id|now|today|(page|vars)\.[A-Za-z][A-Za-z0-9_]{0,63})$/;
const money = z.strictObject({
  amount: z.number().refine(Number.isSafeInteger),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
/** An operand of records.md §4.2. */
export const operandSchema = z.union([
  z.strictObject({ field: z.string() }),
  z.strictObject({ value: z.union([z.string(), z.number(), z.boolean(), money]) }),
  z.strictObject({ var: z.string().regex(VAR_NAME) }),
]);
const paramKey = z.string().regex(NAME_PATTERN);
const operands = <K extends z.ZodType<string>>(keys: K) => z.record(keys, operandSchema);

const operandsByName = operands(paramKey);
/** The args of an operation: at most 40, and every own member stands under a name. */
const operationArgs = z
  .custom<z.input<typeof operandsByName>>((args) => {
    if (!isPlain(args)) return false;
    const names = Object.keys(args);
    return names.length <= OPERATION_ARGS_MAX && names.every((name) => NAME_PATTERN.test(name));
  })
  .pipe(operandsByName);

const openPageSchema = z.strictObject({
  do: z.literal('openPage'),
  pageId: idSchema,
  params: operands(paramKey).optional(),
});
const openDrawerSchema = z.strictObject({
  do: z.literal('openDrawer'),
  pageId: idSchema,
  params: operands(paramKey).optional(),
});
const openModalSchema = z.strictObject({
  do: z.literal('openModal'),
  pageId: idSchema,
  params: operands(paramKey).optional(),
});
const setVariableSchema = z.strictObject({
  do: z.literal('setVariable'),
  name: z.string(),
  value: operandSchema,
});

/** One of the eight actions; `setVariable` is checked against the page's variables elsewhere. */
export const actionSchema = z.discriminatedUnion('do', [
  openPageSchema,
  openDrawerSchema,
  z.strictObject({
    do: z.literal('createRecord'),
    typeId: idSchema,
    values: operands(idSchema),
  }),
  z.strictObject({
    do: z.literal('updateRecord'),
    typeId: idSchema,
    id: operandSchema,
    values: operands(idSchema),
  }),
  setVariableSchema,
  openModalSchema,
  z.strictObject({
    do: z.literal('runWorkflow'),
    workflowId: idSchema,
    recordId: operandSchema.optional(),
  }),
  // Part 60: the operation is checked for form only; what it names belongs to the code.
  z.strictObject({
    do: z.literal('runOperation'),
    operation: z.string().regex(PART_NAME_PATTERN),
    args: operationArgs.optional(),
    ask: z
      .array(paramKey)
      .min(1)
      .max(OPERATION_ARGS_MAX)
      .refine((names) => new Set(names).size === names.length)
      .optional(),
    // biome-ignore lint/suspicious/noThenProperty: `then` is the member of the format that names what follows an operation (part-60 4.4)
    then: z
      .discriminatedUnion('do', [
        openPageSchema,
        openDrawerSchema,
        openModalSchema,
        setVariableSchema,
      ])
      .optional(),
  }),
]);

export const eventNameSchema = z.string().regex(EVENT_PATTERN);

// ---------- bodies (§2.2 to §2.8) ----------

/** The longest text of a formula (docs/design/part-07.md 4.6). */
export const FORMULA_TEXT_MAX = 4000;
/** The most rules of a record type (docs/design/part-07.md 4.6). */
export const RULES_MAX = 50;
/** The longest number pattern of `autoNumber` (docs/design/part-07.md 2.27). */
export const NUMBER_PATTERN_MAX = 60;
/** The text of a formula; what it means is judged by the schema rule (records.md §3.2). */
const formulaSchema = z.string().min(1).max(FORMULA_TEXT_MAX);

export const recordTypeBodySchema = z.strictObject({
  name: localizedTextSchema,
  pluralName: localizedTextSchema,
  storage: z.enum(['json', 'table']),
  table: z.string().optional(),
  labelFieldId: idSchema.optional(),
  rules: z
    .array(
      z.strictObject({
        id: idSchema,
        check: formulaSchema,
        message: localizedTextSchema,
        fieldId: idSchema.optional(),
      }),
    )
    .max(RULES_MAX)
    .optional(),
});

export const fieldBodySchema = z.strictObject({
  typeId: idSchema,
  type: z.enum(FIELD_TYPE_KEYS),
  name: localizedTextSchema,
  order: z.number(),
  required: z.boolean().optional(),
  indexed: z.boolean().optional(),
  column: z.string().optional(),
  options: z.array(z.strictObject({ id: z.string(), label: localizedTextSchema })).optional(),
  targetTypeId: idSchema.optional(),
  unique: z.boolean().optional(),
  onDelete: z.enum(['clear', 'block', 'cascade']).optional(),
  autoNumber: z
    .strictObject({
      prefix: z.string().max(20).optional(),
      digits: z.number().int().min(1).max(12).optional(),
      pattern: z.string().max(NUMBER_PATTERN_MAX).optional(),
      dateFieldId: idSchema.optional(),
      perFieldId: idSchema.optional(),
      at: z.enum(['create', 'post']).optional(),
    })
    .optional(),
  computed: z.strictObject({ formula: formulaSchema, stored: z.boolean().optional() }).optional(),
  defaultValue: z.strictObject({ formula: formulaSchema }).optional(),
  showWhen: z.strictObject({ formula: formulaSchema }).optional(),
  orgUnitDefault: z.literal('creator').optional(),
  // docs/design/part-12.md 2.12: 1 to FIELD_TAGS_MAX classification tags, each once.
  tags: z
    .array(z.string().regex(TAG_PATTERN))
    .min(1)
    .max(FIELD_TAGS_MAX)
    .refine((tags) => new Set(tags).size === tags.length)
    .optional(),
});

export const navItemBodySchema = z.strictObject({
  label: localizedTextSchema,
  order: z.number(),
  icon: z.string().regex(ICON_PATTERN).optional(),
  parentId: idSchema.optional(),
  pageId: idSchema.optional(),
  roles: roleList.optional(),
});

const isRealDate = (s: string): boolean => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(2000, mo - 1, d));
  t.setUTCFullYear(y);
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
};
/** Whether `v` is a value of the page parameter type (§2.5). */
export function fitsParamType(type: string, v: unknown): boolean {
  switch (type) {
    case 'text':
      return typeof v === 'string';
    case 'number':
      return typeof v === 'number' && Number.isFinite(v);
    case 'boolean':
      return typeof v === 'boolean';
    case 'date':
      return typeof v === 'string' && isRealDate(v);
    case 'id':
      return typeof v === 'string' && ID_PATTERN.test(v);
    default:
      return false;
  }
}

const paramType = z.enum(['text', 'number', 'boolean', 'date', 'id']);
const uniqueNames = (list: { name: string }[]) =>
  new Set(list.map((x) => x.name)).size === list.length;

/** The members of a page body other than `root`, whose tree `document.ts` walks. */
export const pageHeadSchema = z.strictObject({
  title: localizedTextSchema,
  params: z
    .array(
      z.strictObject({
        name: z.string().regex(NAME_PATTERN),
        type: paramType,
        required: z.boolean().optional(),
      }),
    )
    .max(PAGE_PARAMS_MAX)
    .refine(uniqueNames),
  vars: z
    .array(
      z
        .strictObject({
          name: z.string().regex(NAME_PATTERN),
          type: paramType,
          initial: z.union([z.string(), z.number(), z.boolean()]).optional(),
        })
        .refine((v) => v.initial === undefined || fitsParamType(v.type, v.initial)),
    )
    .max(PAGE_VARS_MAX)
    .refine(uniqueNames),
  root: z.unknown(),
  roles: roleList.optional(),
  feature: z.string().regex(FEATURE_PATTERN).optional(),
});

/**
 * A role's rule for one action (§2.8). `when` is judged by `parseRoleCondition` in `document.ts`;
 * `via` (design part 12, 2.9) lists 1 to 20 link fields, each `{ field }` or `{ field, action }`,
 * which the stack checks against the rule's record type (`stack.ts`). `action` says what the
 * holder must be allowed to do with the linked record for the link to count: `read` (the same as
 * leaving it out) or `update`.
 */
const accessRule = z.strictObject({
  allow: z.boolean(),
  when: z.custom<Record<string, unknown>>(isPlain).optional(),
  via: z
    .array(z.strictObject({ field: idSchema, action: z.enum(BRANCH_ACTIONS).optional() }))
    .min(1)
    .max(VIA_BRANCHES_MAX)
    .optional(),
});
/**
 * Tag rules (design part 12, 2.12): at most `TAG_RULES_MAX` entries, each a tag of `TAG_PATTERN`
 * to `hidden` or `readonly`. Used for a role's `tagRules` and a type rule's `tags`.
 */
const tagRuleMap = z
  .record(z.string().regex(TAG_PATTERN), z.enum(['hidden', 'readonly']))
  .refine((m) => Object.keys(m).length <= TAG_RULES_MAX);
/**
 * Named actions (design part 12, 2.14): at most `NAMED_ACTIONS_MAX` keys matching
 * `NAMED_ACTION_PATTERN`, none of the four `RULE_ACTIONS`, each an access rule as the four.
 */
const namedActions = z
  .record(z.string().regex(NAMED_ACTION_PATTERN), accessRule)
  .refine(
    (m) =>
      Object.keys(m).length <= NAMED_ACTIONS_MAX &&
      Object.keys(m).every((k) => !(RULE_ACTIONS as readonly string[]).includes(k)),
  );
const typeRule = z.strictObject({
  read: accessRule.optional(),
  create: accessRule.optional(),
  update: accessRule.optional(),
  delete: accessRule.optional(),
  fields: z.record(idSchema, z.enum(['hidden', 'readonly'])).optional(),
  tags: tagRuleMap.optional(),
  actions: namedActions.optional(),
});
export const roleBodySchema = z.strictObject({
  name: localizedTextSchema,
  grants: z.strictObject(Object.fromEntries(GRANT_KEYS.map((k) => [k, z.boolean().optional()]))),
  rules: z.record(idSchema, typeRule),
  homePageId: idSchema.optional(),
  order: z.number().refine(Number.isFinite).optional(),
  tagRules: tagRuleMap.optional(),
  audience: z.enum(['members', 'portal']).optional(),
});

/** A text of `min` to `max` characters (code points, as §2.1 counts). */
const textOf = (min: number, max: number) =>
  z.string().refine((t) => [...t].length >= min && [...t].length <= max);
const COLOR_PATTERN = /^#[0-9a-f]{6}$/;
/** §2.9: the theme (format 2). */
export const themeBodySchema = z.strictObject({
  appName: textOf(1, 60).optional(),
  shortName: textOf(1, 12).optional(),
  colors: z
    .strictObject({
      primary: z.string().regex(COLOR_PATTERN).optional(),
      accent: z.string().regex(COLOR_PATTERN).optional(),
    })
    .optional(),
  logoFileId: idSchema.optional(),
  icons: z
    .strictObject({ s192: idSchema, s512: idSchema, maskable512: idSchema.optional() })
    .optional(),
});

/**
 * §2.10: the body of a workflow (part 8), `workflowBodySchema` of `@erp/workflow`. Exported from
 * the package index so that a package that may not import `@erp/workflow` (`@erp/api-contract`)
 * checks the same shape. Typed with its input too: the schema has no transform, so what it accepts
 * is a `WorkflowBody` (the API's input types are read from it).
 */
export const workflowObjectBodySchema = workflowBodySchema as z.ZodType<WorkflowBody, WorkflowBody>;

/** §2.11: a field a view names, a lower-case UUID or the name of a system field (records.md §2.5). */
const viewFieldSchema = z
  .string()
  .refine((f) => ID_PATTERN.test(f) || Object.hasOwn(SYSTEM_FIELDS, f));
const viewGroupBySchema = z.strictObject({
  field: viewFieldSchema,
  period: z.enum(VIEW_PERIODS).optional(),
});
/**
 * §2.11 (part 9): the body of a view. `filter` is only required to be an object here (a record, so
 * that the API's JSON description can say it); `parseExpr` judges it in `document.ts`
 * (`invalid_condition`). `sort` holds 1 to 3 entries on different fields (records.md
 * `SORT_KEYS_MAX`), `columns` 1 to 50 different fields, `measures` 1 to 10 (records.md
 * `MEASURES_MAX`); `thenBy` only with `groupBy`.
 */
export const viewBodySchema = z
  .strictObject({
    name: localizedTextSchema,
    typeId: idSchema,
    filter: z.record(z.string(), z.unknown()).optional(),
    sort: z
      .array(z.strictObject({ field: viewFieldSchema, dir: z.enum(['asc', 'desc']) }))
      .min(1)
      .max(VIEW_SORT_MAX)
      .refine((l) => new Set(l.map((s) => s.field)).size === l.length)
      .optional(),
    columns: z
      .array(viewFieldSchema)
      .min(1)
      .max(VIEW_COLUMNS_MAX)
      .refine((l) => new Set(l).size === l.length)
      .optional(),
    groupBy: viewGroupBySchema.optional(),
    thenBy: viewGroupBySchema.optional(),
    measures: z
      .array(
        z.union([
          z.strictObject({ fn: z.literal('count') }),
          z.strictObject({ fn: z.enum(['sum', 'avg']), field: viewFieldSchema }),
        ]),
      )
      .min(1)
      .max(VIEW_MEASURES_MAX)
      .optional(),
    roles: roleList.optional(),
  })
  .refine((b) => b.thenBy === undefined || b.groupBy !== undefined);
/**
 * §2.11: `viewBodySchema` typed as `ViewBody`, exported from the package index so that
 * `@erp/api-contract` checks the same shape. It has no transform, so what it accepts is a
 * `ViewBody` (its `filter` an object that `parseExpr` judges where the document is read).
 */
export const viewObjectBodySchema = viewBodySchema as unknown as z.ZodType<ViewBody, ViewBody>;

/** Whether a value is JSON of at most `max` bytes; false when it is nested too deep to be written. */
function jsonWithin(value: unknown, max: number): boolean {
  if (!isJson(value)) return false;
  try {
    return new TextEncoder().encode(JSON.stringify(value)).length <= max;
  } catch {
    return false;
  }
}
const dataSourceNameSchema = z.string().regex(KEY_PATTERN);
/**
 * §2.12 (part 9): the body of a data source. What its members say to each other (a placeholder
 * without a param, a pointer that is none, two columns with one key) is judged on the live object
 * in `stack.ts` (`invalid_data_source`).
 */
export const dataSourceBodySchema = z.strictObject({
  name: localizedTextSchema,
  kind: z.literal('connector'),
  connectionKey: dataSourceNameSchema,
  operation: dataSourceNameSchema,
  // Judged as it stands: `z.record` leaves out a member `__proto__` before a refinement sees it.
  // Not `z.custom`, which has no JSON Schema.
  input: z
    .unknown()
    .refine((input) => isPlain(input) && jsonWithin(input, DATA_SOURCE_INPUT_MAX_BYTES)),
  params: z
    .array(
      z.strictObject({
        name: dataSourceNameSchema,
        type: z.enum(DATA_SOURCE_PARAM_TYPES),
        required: z.boolean().optional(),
      }),
    )
    .max(DATA_SOURCE_PARAMS_MAX)
    .refine((l) => new Set(l.map((p) => p.name)).size === l.length),
  rows: z.discriminatedUnion('format', [
    z.strictObject({ format: z.literal('json'), pointer: z.string().max(DATA_SOURCE_PATH_MAX) }),
    z.strictObject({ format: z.literal('csv') }),
  ]),
  columns: z
    .array(
      z.strictObject({
        key: dataSourceNameSchema,
        name: localizedTextSchema,
        type: z.enum(DATA_SOURCE_COLUMN_TYPES),
        from: z.string().max(DATA_SOURCE_PATH_MAX),
      }),
    )
    .min(1)
    .max(DATA_SOURCE_COLUMNS_MAX),
  cacheSeconds: z.number().int().min(0).max(DATA_SOURCE_CACHE_MAX).optional(),
  roles: roleList.optional(),
});
/**
 * §2.12: `dataSourceBodySchema` typed as `DataSourceBody`, exported from the package index as
 * `viewObjectBodySchema` is. It has no transform, and `input` is JSON, so what it accepts is a
 * `DataSourceBody`.
 */
export const dataSourceObjectBodySchema = dataSourceBodySchema as unknown as z.ZodType<
  DataSourceBody,
  DataSourceBody
>;

/** The bodies of the kinds that are checked by one schema alone; a page also walks its tree. */
export const bodySchemas = {
  record_type: recordTypeBodySchema,
  field: fieldBodySchema,
  nav_item: navItemBodySchema,
  role: roleBodySchema,
  theme: themeBodySchema,
  workflow: workflowObjectBodySchema,
  view: viewBodySchema,
  data_source: dataSourceBodySchema,
} as const;

// ---------- the entry and the document (§1.1, §1.2) ----------

export const baseRefSchema = z.strictObject({ layer: idSchema, rev: positiveInt });

/** The members of an entry of any kind; the body is checked by its kind. */
export const entryHeadSchema = z.strictObject({
  id: idSchema,
  kind: z.enum(OBJECT_KINDS),
  key: z.string(),
  rev: positiveInt,
  base: baseRefSchema.optional(),
  removed: z.literal(true).optional(),
  body: z.unknown().optional(),
  /** Format 2, a tenant override stored as a patch; its shape is `isObjectPatch` of its kind. */
  patch: z.unknown().optional(),
});

/** The members of a document, before its entries are read one by one. */
export const configDocShape = z.strictObject({
  schemaVersion: z.number().int(),
  objects: z.array(z.unknown()),
});
