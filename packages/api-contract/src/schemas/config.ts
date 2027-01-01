// Zod forms of the configuration types of `@erp/config` and `@erp/permissions`
// (docs/contracts/configuration.md §1, §2, §5 to §7). Shapes only: `applyOps` and the stores judge
// the content and answer with their own issues. `test/types.ts` proves at compile time that each
// one matches its TypeScript type.
import {
  ACTION_KINDS,
  type BlockNode,
  DATA_SOURCE_COLUMN_TYPES,
  DATA_SOURCE_PARAM_TYPES,
  dataSourceObjectBodySchema,
  type Json,
  OBJECT_KINDS,
  PARAM_TYPES,
  type ResolvedNavItem,
  VERSION_SOURCES,
  VIEW_PERIODS,
  viewObjectBodySchema,
  workflowObjectBodySchema,
} from '@erp/config';
import { GRANT_KEYS, ROLE_VARIABLES, VIA_BRANCHES_MAX } from '@erp/permissions';
import type { Expr } from '@erp/records/expr';
import { BRANCH_ACTIONS } from '@erp/records/model';
import { z } from 'zod';
import {
  COMPARE_OPS,
  exprSchema,
  fieldTypeKeySchema,
  LIST_OPS,
  literalSchema,
  operandSchema,
  storageKindSchema,
  varNameSchema,
} from './records.ts';

/** Language to text; `en` is always present. */
export const localizedTextSchema = z.record(z.string(), z.string());

export const jsonSchema: z.ZodType<Json, Json> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonSchema),
    z.record(z.string(), jsonSchema),
  ]),
);
export const jsonObjectSchema = z.record(z.string(), jsonSchema);

// ---------- permissions ----------

export const grantKeySchema = z.enum(GRANT_KEYS);
/** The grants of a user: every key. */
export const grantsSchema = z.record(grantKeySchema, z.boolean());
/** The grants of a role: only `true` ones need a key. */
export const roleGrantsSchema = z.partialRecord(grantKeySchema, z.boolean());

/** The names of the role variables (design part 12, 2.7), which only a role condition may name. */
const ROLE_VARIABLE_NAMES = ROLE_VARIABLES.map((v) => v.name) as [string, ...string[]];
const roleOperandSchema = z.union([
  z.object({ field: z.string() }),
  z.object({ value: literalSchema }),
  z.object({ var: z.union([varNameSchema, z.enum(ROLE_VARIABLE_NAMES)]) }),
]);
const roleExprNodeSchema: z.ZodType = z.lazy(() =>
  z.union([
    z.object({ op: z.enum(['and', 'or']), args: z.array(roleExprNodeSchema) }),
    z.object({ op: z.literal('not'), arg: roleExprNodeSchema }),
    z.object({ op: z.enum(COMPARE_OPS), left: roleOperandSchema, right: roleOperandSchema }),
    z.object({ op: z.enum(LIST_OPS), left: roleOperandSchema, right: z.array(roleOperandSchema) }),
    z.object({ op: z.literal('empty'), arg: roleOperandSchema }),
  ]),
);
/**
 * A role condition (configuration.md §2.8): an expression whose operands may also name the five
 * role variables; where each may stand is judged by `parseRoleCondition` when the draft is
 * checked. Filters and every other condition keep `exprSchema`. Typed as `Expr`, which is how
 * `@erp/permissions` types a role's `when` (`RoleRules`); a role variable is replaced before the
 * expression is ever evaluated.
 */
export const roleConditionSchema = z.object({
  v: z.literal(1),
  root: roleExprNodeSchema,
}) as unknown as z.ZodType<Expr, Expr>;
/**
 * A role's rule for one action (permissions.md §1.3): `via` lists 1 to 20 link fields, each
 * `{ field }` or `{ field, action }` (strict, so nothing of a link rule is dropped on the way to
 * the store). `action` is what the holder must be allowed to do with the linked record: `read`
 * (the same as leaving it out) or `update`.
 */
export const roleAccessRuleSchema = z.object({
  allow: z.boolean(),
  when: roleConditionSchema.optional(),
  via: z
    .array(z.strictObject({ field: z.string(), action: z.enum(BRANCH_ACTIONS).optional() }))
    .min(1)
    .max(VIA_BRANCHES_MAX)
    .optional(),
});
export const typeRuleSchema = z.object({
  read: roleAccessRuleSchema.optional(),
  create: roleAccessRuleSchema.optional(),
  update: roleAccessRuleSchema.optional(),
  delete: roleAccessRuleSchema.optional(),
  fields: z.record(z.string(), z.enum(['hidden', 'readonly'])).optional(),
  // Part 12 (configuration.md §2.8): the tag rules of the type, judged by `@erp/config`.
  tags: z.record(z.string(), z.enum(['hidden', 'readonly'])).optional(),
  // Part 12 (configuration.md §2.8): the named actions of the type, judged by `@erp/config`.
  actions: z.record(z.string(), roleAccessRuleSchema).optional(),
});
export const roleRulesSchema = z.record(z.string(), typeRuleSchema);

// ---------- bodies (configuration.md §2) ----------

export const recordTypeBodySchema = z.object({
  name: localizedTextSchema,
  pluralName: localizedTextSchema,
  storage: storageKindSchema,
  table: z.string().optional(),
  labelFieldId: z.string().optional(),
  /** Part 7 (configuration.md §2.2): formulas a record must satisfy to be saved. */
  rules: z
    .array(
      z.object({
        id: z.string(),
        check: z.string(),
        message: localizedTextSchema,
        fieldId: z.string().optional(),
      }),
    )
    .optional(),
});
export const fieldOptionSchema = z.object({ id: z.string(), label: localizedTextSchema });
/** `autoNumber` of a field (configuration.md §2.3); its limits are judged by `@erp/config`. */
export const autoNumberSchema = z.object({
  prefix: z.string().optional(),
  digits: z.number().optional(),
  // Part 7 (configuration.md §2.3): the number patterns.
  pattern: z.string().optional(),
  dateFieldId: z.string().optional(),
  perFieldId: z.string().optional(),
  // Part 15 (configuration.md §2.3): when the number is taken.
  at: z.enum(['create', 'post']).optional(),
});
/**
 * Every member of configuration.md §2.3, so that a body read with `builder.draftGet` comes back
 * whole through `builder.draftApply` (`test/body-members.test.ts`).
 */
export const fieldBodySchema = z.object({
  typeId: z.string(),
  type: fieldTypeKeySchema,
  name: localizedTextSchema,
  order: z.number(),
  required: z.boolean().optional(),
  indexed: z.boolean().optional(),
  column: z.string().optional(),
  options: z.array(fieldOptionSchema).optional(),
  targetTypeId: z.string().optional(),
  // Part 3 (configuration.md §2.3).
  unique: z.boolean().optional(),
  onDelete: z.enum(['clear', 'block', 'cascade']).optional(),
  autoNumber: autoNumberSchema.optional(),
  orgUnitDefault: z.literal('creator').optional(),
  // Part 7 (configuration.md §2.3): the formulas of a field.
  computed: z.object({ formula: z.string(), stored: z.boolean().optional() }).optional(),
  defaultValue: z.object({ formula: z.string() }).optional(),
  showWhen: z.object({ formula: z.string() }).optional(),
  // Part 12 (configuration.md §2.3): the classification tags of a field.
  tags: z.array(z.string()).optional(),
});
export const navItemBodySchema = z.object({
  label: localizedTextSchema,
  order: z.number(),
  icon: z.string().optional(),
  parentId: z.string().optional(),
  pageId: z.string().optional(),
  roles: z.array(z.string()).optional(),
});
export const paramTypeSchema = z.enum(PARAM_TYPES);
export const pageParamSchema = z.object({
  name: z.string(),
  type: paramTypeSchema,
  required: z.boolean().optional(),
});
export const pageVariableSchema = z.object({
  name: z.string(),
  type: paramTypeSchema,
  initial: z.union([z.string(), z.number(), z.boolean()]).optional(),
});

const operandMap = z.record(z.string(), operandSchema);
export const actionKindSchema = z.enum(ACTION_KINDS);
const openPageSchema = z.object({
  do: z.literal('openPage'),
  pageId: z.string(),
  params: operandMap.optional(),
});
const openDrawerSchema = z.object({
  do: z.literal('openDrawer'),
  pageId: z.string(),
  params: operandMap.optional(),
});
const openModalSchema = z.object({
  do: z.literal('openModal'),
  pageId: z.string(),
  params: operandMap.optional(),
});
const setVariableSchema = z.object({
  do: z.literal('setVariable'),
  name: z.string(),
  value: operandSchema,
});
export const actionSchema = z.union([
  openPageSchema,
  openDrawerSchema,
  z.object({ do: z.literal('createRecord'), typeId: z.string(), values: operandMap }),
  z.object({
    do: z.literal('updateRecord'),
    typeId: z.string(),
    id: operandSchema,
    values: operandMap,
  }),
  setVariableSchema,
  openModalSchema,
  z.object({
    do: z.literal('runWorkflow'),
    workflowId: z.string(),
    recordId: operandSchema.optional(),
  }),
  z.object({
    do: z.literal('runOperation'),
    operation: z.string(),
    args: operandMap.optional(),
    ask: z.array(z.string()).optional(),
    // biome-ignore lint/suspicious/noThenProperty: `then` is the member of the format that names what follows an operation (part-60 4.4)
    then: z
      .union([openPageSchema, openDrawerSchema, openModalSchema, setVariableSchema])
      .optional(),
  }),
]);

export const blockNodeSchema: z.ZodType<BlockNode, BlockNode> = z.lazy(() =>
  z.object({
    id: z.string(),
    type: z.string(),
    v: z.number(),
    settings: jsonObjectSchema,
    on: z.record(z.string(), actionSchema).optional(),
    visibleWhen: exprSchema.optional(),
    roles: z.array(z.string()).optional(),
    children: z.array(blockNodeSchema).optional(),
    slots: z.record(z.string(), z.array(blockNodeSchema)).optional(),
  }),
);
export const pageBodySchema = z.object({
  title: localizedTextSchema,
  params: z.array(pageParamSchema),
  vars: z.array(pageVariableSchema),
  root: blockNodeSchema,
  roles: z.array(z.string()).optional(),
  feature: z.string().optional(),
});
export const roleBodySchema = z.object({
  name: localizedTextSchema,
  grants: roleGrantsSchema,
  rules: roleRulesSchema,
  homePageId: z.string().optional(),
  order: z.number().optional(),
  // Part 12 (configuration.md §2.8): the role's tag rules, judged by `@erp/config`.
  tagRules: z.record(z.string(), z.enum(['hidden', 'readonly'])).optional(),
  // Part 20 (configuration.md §2.8): absent means members.
  audience: z.enum(['members', 'portal']).optional(),
});
/** Format 2 (configuration.md §2.9). */
export const themeBodySchema = z.object({
  appName: z.string().optional(),
  shortName: z.string().optional(),
  colors: z.object({ primary: z.string().optional(), accent: z.string().optional() }).optional(),
  logoFileId: z.string().optional(),
  icons: z
    .object({ s192: z.string(), s512: z.string(), maskable512: z.string().optional() })
    .optional(),
});
/**
 * Part 8 (configuration.md §2.10): the body of a workflow, the strict schema `@erp/config` takes
 * from `@erp/workflow` (this package may not import that one).
 */
export const workflowBodySchema = workflowObjectBodySchema;
/**
 * Part 9 (configuration.md §2.11): the body of a view, the strict schema of `@erp/config`.
 */
export const viewBodySchema = viewObjectBodySchema;
/**
 * Part 9 (configuration.md §2.12): the body of a data source, the strict schema of `@erp/config`.
 */
export const dataSourceBodySchema = dataSourceObjectBodySchema;
/**
 * The first form that accepts a body gives it. The strict forms of the workflow, the view and the
 * data source come before the theme's, whose members are all optional and would strip such a body
 * to `{}`.
 */
export const objectBodySchema = z.union([
  recordTypeBodySchema,
  fieldBodySchema,
  navItemBodySchema,
  pageBodySchema,
  roleBodySchema,
  workflowBodySchema,
  viewBodySchema,
  dataSourceBodySchema,
  themeBodySchema,
]);

// ---------- documents (configuration.md §1) ----------

export const objectKindSchema = z.enum(OBJECT_KINDS);
export const baseRefSchema = z.object({ layer: z.string(), rev: z.number().int() });

const kinds = {
  record_type: recordTypeBodySchema,
  field: fieldBodySchema,
  nav_item: navItemBodySchema,
  page: pageBodySchema,
  role: roleBodySchema,
  theme: themeBodySchema,
  workflow: workflowBodySchema,
  view: viewBodySchema,
  data_source: dataSourceBodySchema,
} as const;
const live = <K extends keyof typeof kinds>(kind: K) =>
  z.object({
    id: z.string(),
    kind: z.literal(kind),
    key: z.string(),
    rev: z.number().int(),
    base: baseRefSchema.optional(),
    body: kinds[kind],
  });
const fresh = <K extends keyof typeof kinds>(kind: K) =>
  z.object({ id: z.string(), kind: z.literal(kind), key: z.string(), body: kinds[kind] });

export const liveObjectSchema = z.discriminatedUnion('kind', [
  live('record_type'),
  live('field'),
  live('nav_item'),
  live('page'),
  live('role'),
  live('theme'),
  live('workflow'),
  live('view'),
  live('data_source'),
]);
export const tombstoneSchema = z.object({
  id: z.string(),
  kind: objectKindSchema,
  key: z.string(),
  rev: z.number().int(),
  base: baseRefSchema,
  removed: z.literal(true),
});
export const configObjectSchema = z.union([tombstoneSchema, liveObjectSchema]);
export const configDocSchema = z.object({
  schemaVersion: z.number().int(),
  objects: z.array(configObjectSchema),
});
export const pinSchema = z.object({ templateId: z.string(), version: z.number().int() });

// ---------- draft operations (configuration.md §6) ----------

export const newObjectSchema = z.discriminatedUnion('kind', [
  fresh('record_type'),
  fresh('field'),
  fresh('nav_item'),
  fresh('page'),
  fresh('role'),
  fresh('theme'),
  fresh('workflow'),
  fresh('view'),
  fresh('data_source'),
]);
export const draftOpSchema = z.union([
  z.object({ op: z.literal('add'), object: newObjectSchema }),
  z.object({ op: z.literal('update'), id: z.string(), body: objectBodySchema }),
  z.object({ op: z.literal('remove'), id: z.string() }),
  z.object({ op: z.literal('restore'), id: z.string() }),
]);

// ---------- issues ----------

/** `ValidationIssue` of `@erp/db` and `ConfigIssue`: `path` and `code` say what was refused. */
export const issueSchema = z.object({
  path: z.string(),
  code: z.string(),
  message: z.string().optional(),
  /** The record type rule that refused a save (`rule_failed`, `rule_error`). */
  ruleId: z.string().optional(),
  /** The field a role opens (`exceeds_own_rights` with the message `field_opened`). */
  fieldId: z.string().optional(),
  /** The current `peopleKey` of the two leads (`inbox_leads_strangers`, `inbox_leads_changed`). */
  peopleKey: z.string().optional(),
});

// ---------- resolveConfig (configuration.md §5) ----------

export const resolvedAccessSchema = z.union([
  z.object({ allow: z.literal(false) }),
  z.object({
    allow: z.literal(true),
    when: exprSchema.optional(),
    opaque: z.literal(true).optional(),
  }),
]);
export const resolvedFieldSchema = fieldBodySchema.extend({
  id: z.string(),
  key: z.string(),
  readonly: z.boolean(),
  /** A preview only: a field only the draft has, drawn empty (configuration.md §8.3). */
  unpublished: z.literal(true).optional(),
  /** `reference` and `multiReference`: what a delete of the target does (records.md §6.10). */
  onDelete: z.enum(['clear', 'block', 'cascade']).optional(),
});
export const resolvedRecordTypeSchema = recordTypeBodySchema.extend({
  id: z.string(),
  key: z.string(),
  fields: z.array(resolvedFieldSchema),
  access: z.object({
    read: resolvedAccessSchema,
    create: resolvedAccessSchema,
    update: resolvedAccessSchema,
    delete: resolvedAccessSchema,
    /** Only when a held role has named actions for the type; absent: as `read` (§5.8). */
    export: resolvedAccessSchema.optional(),
  }),
});
export const resolvedNavItemSchema: z.ZodType<ResolvedNavItem, ResolvedNavItem> = z.lazy(() =>
  z.object({
    id: z.string(),
    key: z.string(),
    label: localizedTextSchema,
    icon: z.string().optional(),
    pageId: z.string().optional(),
    children: z.array(resolvedNavItemSchema),
  }),
);
export const resolvedPageSchema = z.object({
  id: z.string(),
  key: z.string(),
  title: localizedTextSchema,
  params: z.array(pageParamSchema),
  vars: z.array(pageVariableSchema),
  root: blockNodeSchema,
});
export const resolvedRoleSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: localizedTextSchema,
  // On a portal role only (configuration.md §5.9).
  audience: z.literal('portal').optional(),
});
/** Part 9: a grouping of a view, `RecordGroupBy` of `@erp/blocks`. */
const resolvedViewGroupSchema = z.object({
  field: z.string(),
  period: z.enum(VIEW_PERIODS).optional(),
});
/**
 * Part 9 (configuration.md §5.11): a view kept for the user, its body as stored without `roles`.
 * Shapes only: what is kept is decided by `resolveConfig`.
 */
export const resolvedViewSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: localizedTextSchema,
  typeId: z.string(),
  filter: exprSchema.optional(),
  sort: z.array(z.object({ field: z.string(), dir: z.enum(['asc', 'desc']) })).optional(),
  columns: z.array(z.string()).optional(),
  groupBy: resolvedViewGroupSchema.optional(),
  thenBy: resolvedViewGroupSchema.optional(),
  measures: z
    .array(
      z.union([
        z.object({ fn: z.literal('count') }),
        z.object({ fn: z.enum(['sum', 'avg']), field: z.string() }),
      ]),
    )
    .optional(),
});
/**
 * Part 9 (configuration.md §5.12): a data source kept for the user: what a block asks for rows with
 * and shows them by. No connection, operation, input or `from`: `resolveConfig` gives none, and
 * this form would strip them.
 */
export const resolvedDataSourceSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: localizedTextSchema,
  params: z.array(
    z.object({
      name: z.string(),
      type: z.enum(DATA_SOURCE_PARAM_TYPES),
      required: z.boolean().optional(),
    }),
  ),
  columns: z.array(
    z.object({
      key: z.string(),
      name: localizedTextSchema,
      type: z.enum(DATA_SOURCE_COLUMN_TYPES),
    }),
  ),
});
export const resolvedConfigSchema = z.object({
  recordTypes: z.array(resolvedRecordTypeSchema),
  navigation: z.array(resolvedNavItemSchema),
  pages: z.array(resolvedPageSchema),
  roles: z.array(resolvedRoleSchema),
  heldRoleIds: z.array(z.string()),
  grants: grantsSchema,
  homePageId: z.string().optional(),
  views: z.array(resolvedViewSchema).optional(),
  dataSources: z.array(resolvedDataSourceSchema).optional(),
});

// ---------- versions and the draft (configuration.md §7) ----------

export const versionInfoSchema = z.object({
  version: z.number().int(),
  source: z.enum(VERSION_SOURCES),
  note: z.string().nullable(),
  pins: z.array(pinSchema),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
});
export const draftViewSchema = z.object({
  open: z.boolean(),
  baseVersion: z.number().int(),
  pins: z.array(pinSchema),
  doc: configDocSchema,
  rev: z.number().int(),
  updatedBy: z.string().nullable(),
  updatedAt: z.string().nullable(),
  issues: z.array(issueSchema),
  limits: z
    .object({
      objects: z.number().int().positive(),
      rolesPerItem: z.number().int().positive(),
      pageNodes: z.number().int().positive(),
      navDepth: z.number().int().positive(),
    })
    .optional(),
});
/** A pinned template version with its document, for the builder (configuration.md §7.11). */
export const configLayerSchema = pinSchema.extend({ doc: configDocSchema });
