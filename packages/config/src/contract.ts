// Types, constants and error classes of docs/contracts/configuration.md. The document is the
// specification; this file is its TypeScript form. Implementing steps may add members, never
// rename or remove one. Safe for the browser: it imports types only, and nothing of `@erp/db`
// (the server-side types are in `server/contract.ts`).
import type { FieldAccess, Grants, RoleGrants, RoleRules, RuleAction } from '@erp/permissions';

/**
 * The grant keys a role's `grants` may name (§2.8), as `@erp/permissions` defines them: part of
 * the configuration format, so a package that edits configurations (the builder) reads them here.
 * From the sub-path `contract`: the package index also loads the role variables, which the client
 * shell does not need.
 */
export {
  CONFIG_EDIT_GRANT_KEYS,
  CONFIG_GRANT_KEYS,
  GRANT_KEYS,
  type GrantKey,
  type Grants,
} from '@erp/permissions/contract';

import type { IndustryPack } from '@erp/industry-packs';
import type { Expr, Operand } from '@erp/records/expr';
import type { FieldTypeKey, StorageKind } from '@erp/records/model';
import type { WorkflowBody } from '@erp/workflow';
import type { ConfigLimits } from './limits.ts';
import type { RoleAudience } from './portal.ts';

// ---------- documents and objects (configuration.md §1) ----------

/** The format every document is written in; older ones are migrated when read (§11). */
export const CONFIG_SCHEMA_VERSION = 2;
/**
 * `workflow` since part 8 (§1.2, §2.10), `view` (§2.11) and `data_source` (§2.12) since part 9:
 * format 2 gained each kind without a new version.
 */
export const OBJECT_KINDS = [
  'record_type',
  'field',
  'nav_item',
  'page',
  'role',
  'theme',
  'workflow',
  'view',
  'data_source',
] as const;
export type ObjectKind = (typeof OBJECT_KINDS)[number];

/** Ids of objects, block nodes and references: a lower-case UUID. */
export const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Short keys of objects. */
export const KEY_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
/** Keys that start with it belong to tenants; a template object never has one (§1.4). */
export const TENANT_KEY_PREFIX = 'x_';
/** Page parameters and variables: the names of `page.<name>` and `vars.<name>` (records.md §4.2). */
export const NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
/** Language tags of a `LocalizedText`. */
export const LANGUAGE_PATTERN = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
export const BLOCK_TYPE_PATTERN = /^[a-z][A-Za-z0-9_.-]{0,63}$/;
export const EVENT_PATTERN = /^[a-z][A-Za-z0-9]{0,39}$/;
export const SLOT_PATTERN = /^[a-z][A-Za-z0-9_-]{0,39}$/;
export const ICON_PATTERN = /^[a-z][a-z0-9-]{0,39}$/;
export const FEATURE_PATTERN = /^[a-z][a-z0-9_.]{0,39}$/;

/** @deprecated A fair-use limit per plan now (`config.objects`, configuration.md §6.7); nothing enforces this. */
export const CONFIG_OBJECTS_MAX = 2000;
export const TEXT_MAX = 200;
/** @deprecated A fair-use limit per plan now (`config.rolesPerItem`, §6.7); nothing enforces this. */
export const ROLE_LIST_MAX = 20;
export const PAGE_PARAMS_MAX = 20;
export const PAGE_VARS_MAX = 50;
/** @deprecated A fair-use limit per plan now (`config.pageNodes`, §6.7); nothing enforces this. */
export const PAGE_NODES_MAX = 500;
export const PAGE_DEPTH_MAX = 12;
/** @deprecated A fair-use limit per plan now (`config.navDepth`, §6.7); nothing enforces this. */
export const NAV_DEPTH_MAX = 4;
/** The most pins of a tenant (§3.1); as many versions as one query for layers takes. */
export const PINS_MAX = 40;
export const DRAFT_OPS_MAX = 200;
export const NOTE_MAX = 500;

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

/** Language to text; `en` is always present (§2.1). */
export type LocalizedText = Record<string, string>;

// ---------- bodies (configuration.md §2) ----------

export interface RecordTypeBody {
  name: LocalizedText;
  pluralName: LocalizedText;
  storage: StorageKind;
  /** `table` storage only. */
  table?: string;
  /** A field of this type whose value labels a record. */
  labelFieldId?: string;
  /** Formulas a record must satisfy to be saved, at most 50; `RecordTypeDef.rules`. */
  rules?: RecordRuleBody[];
}
/** A rule of a record type (docs/design/part-07.md 4.6): `check` is a boolean formula. */
export interface RecordRuleBody {
  /** A lower-case UUID, unique within the type. */
  id: string;
  check: string;
  /** Shown when the rule does not hold. */
  message: LocalizedText;
  /** The field the message is shown at. */
  fieldId?: string;
}
export interface FieldOption {
  id: string;
  label: LocalizedText;
}
export interface FieldBody {
  /** The record type the field belongs to; never changes. */
  typeId: string;
  /** Never changes. */
  type: FieldTypeKey;
  name: LocalizedText;
  /** Fields of a type are listed by `order`, then by id. */
  order: number;
  required?: boolean;
  indexed?: boolean;
  /** `table` storage only. */
  column?: string;
  /** `choice` and `multiChoice`: the options in their order. */
  options?: FieldOption[];
  /** `reference` and `multiReference`: the record type the value points to. */
  targetTypeId?: string;
  /** No two live records hold the same value (records.md §3.1); `FieldDef.unique`. */
  unique?: boolean;
  /** `reference` and `multiReference`: what deleting the target does; `FieldDef.onDelete`. */
  onDelete?: 'clear' | 'block' | 'cascade';
  /**
   * `text`: the store numbers new records; `FieldDef.autoNumber`. `pattern`, `dateFieldId` and
   * `perFieldId` are the number patterns of docs/design/part-07.md 2.27; `at: 'post'` numbers a
   * document when it is posted (docs/design/part-15.md D8).
   */
  autoNumber?: {
    prefix?: string;
    digits?: number;
    pattern?: string;
    dateFieldId?: string;
    perFieldId?: string;
    at?: 'create' | 'post';
  };
  /** The value is computed by a formula; `FieldDef.computed` (docs/design/part-07.md 2.20, 2.21). */
  computed?: { formula: string; stored?: boolean };
  /** A formula that gives the value of a new record that has none; `FieldDef.defaultValue`. */
  defaultValue?: { formula: string };
  /** A boolean formula: the field is shown when it is true; `FieldDef.showWhen`. */
  showWhen?: { formula: string };
  /** `orgUnit` only: an empty value on create is the creator's primary unit; `FieldDef.orgUnitDefault`. */
  orgUnitDefault?: 'creator';
  /**
   * Classification tags, 1 to `FIELD_TAGS_MAX`, each `TAG_PATTERN` and each once; built in
   * `personal`, `financial`, `secret` or the tenant's own (docs/design/part-12.md 2.12).
   */
  tags?: string[];
}
export interface NavItemBody {
  label: LocalizedText;
  /** Siblings are listed by `order`, then by id. */
  order: number;
  icon?: string;
  /** The item this one sits under; absent at the top level. */
  parentId?: string;
  /** The page the item opens; absent on a group. */
  pageId?: string;
  /** Limited to these roles; absent: for everyone. */
  roles?: string[];
}

export const PARAM_TYPES = ['text', 'number', 'boolean', 'date', 'id'] as const;
export type ParamType = (typeof PARAM_TYPES)[number];
/** Arrives in the query string; `page.<name>` in expressions. */
export interface PageParam {
  name: string;
  type: ParamType;
  required?: boolean;
}
/** State of an open page; `vars.<name>` in expressions. */
export interface PageVariable {
  name: string;
  type: ParamType;
  /** A value of `type`; without it the variable starts as null. */
  initial?: string | number | boolean;
}

export const ACTION_KINDS = [
  'openPage',
  'openDrawer',
  'createRecord',
  'updateRecord',
  'setVariable',
  'openModal',
  'runWorkflow',
] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];
/** What an event of a block does (R40): one of seven, never code. */
export type Action =
  | { do: 'openPage'; pageId: string; params?: Record<string, Operand> }
  | { do: 'openDrawer'; pageId: string; params?: Record<string, Operand> }
  | { do: 'createRecord'; typeId: string; values: Record<string, Operand> }
  | { do: 'updateRecord'; typeId: string; id: Operand; values: Record<string, Operand> }
  | { do: 'setVariable'; name: string; value: Operand }
  /** Format 2: a page shown as a modal; the members of `openDrawer`. */
  | { do: 'openModal'; pageId: string; params?: Record<string, Operand> }
  /** Part 8: starts a workflow (the engine, track T08E, runs it); an older client ignores it. */
  | { do: 'runWorkflow'; workflowId: string; recordId?: Operand };

export interface BlockNode {
  /** Unique within the page. */
  id: string;
  /** A block type; not checked against any registry here. */
  type: string;
  /** The version of the block type the settings were written for. */
  v: number;
  /**
   * Opaque: never compared or migrated by `@erp/config`; `resolveConfig` only removes the parts
   * that name a field hidden from the user (configuration.md §5.9).
   */
  settings: JsonObject;
  /** Event name to action. */
  on?: Record<string, Action>;
  /** Display condition; only its shape is checked (`parseExpr`). */
  visibleWhen?: Expr;
  /** Format 2: shown only to these roles (1 or more different role ids); absent: everyone. */
  roles?: string[];
  children?: BlockNode[];
  slots?: Record<string, BlockNode[]>;
}
export interface PageBody {
  title: LocalizedText;
  params: PageParam[];
  vars: PageVariable[];
  root: BlockNode;
  /** Limited to these roles; absent: for everyone. */
  roles?: string[];
  /** A feature key; a tenant without the feature does not have the page. */
  feature?: string;
}
/** `{ id: <object id>, grants, rules }` is the `RoleDef` of permissions.md §1.1. */
export interface RoleBody {
  name: LocalizedText;
  grants: RoleGrants;
  rules: RoleRules;
  /** Format 2: the page the role's app opens on. */
  homePageId?: string;
  /** Format 2: roles are listed by `order` (absent counts as 0), then by id. */
  order?: number;
  /**
   * Tag rules of every type the role has a rule for (§2.8; permissions.md §1.4; design part 12,
   * 2.12): at most `TAG_RULES_MAX`, keyed by a tag of `TAG_PATTERN`. A type rule may carry its own
   * `tags` of the same shape. `rolesOf` expands both with the schema of the same stack.
   */
  tagRules?: Record<string, FieldAccess>;
  /**
   * Who may hold the role (§2.8; design part 20, 2.9): absent means `members`. A `portal` role is
   * held only by people of the tenant's customer portal and gives no grant. Permanent once the role
   * is published (§4.4).
   */
  audience?: RoleAudience;
}
/** The most entries of a role's `tagRules` and of a type rule's `tags` (§2.8). */
export const TAG_RULES_MAX = 20;
/** Format 2 (§2.9): the look of the tenant's app; a stack has at most one live theme. */
export interface ThemeBody {
  /** 1 to 60 characters. */
  appName?: string;
  /** 1 to 12 characters. */
  shortName?: string;
  /** Each `^#[0-9a-f]{6}$`. */
  colors?: { primary?: string; accent?: string };
  /** A file id: a lower-case UUID. */
  logoFileId?: string;
  /** File ids of the app icons, each a lower-case UUID. */
  icons?: { s192: string; s512: string; maskable512?: string };
}

/**
 * Part 8 (§2.10): a workflow is a configuration object; its body is `WorkflowBody` of
 * `@erp/workflow`, the format of `docs/WORKFLOWS.md`, shape checked by `workflowBodySchema`.
 */
export type { WorkflowBody } from '@erp/workflow';

/**
 * Part 9 (§2.11): a field a view names: the id of a field (a lower-case UUID) or the name of a
 * system field (`SYSTEM_FIELDS` of `@erp/records/model`: `id`, `ownerId`, `createdAt`, ...), as
 * `FieldRef` of `@erp/blocks` is.
 */
export type ViewFieldName = string;
/** At most this many columns in a view. */
export const VIEW_COLUMNS_MAX = 50;
/** At most this many sort keys: `SORT_KEYS_MAX` of records.md (not exported by `@erp/records/model`). */
export const VIEW_SORT_MAX = 3;
/** At most this many measures: `MEASURES_MAX` of records.md (not exported by `@erp/records/model`). */
export const VIEW_MEASURES_MAX = 10;
/** The shape of `RecordSort` of `@erp/blocks` (this package may not import that one). */
export interface ViewSort {
  field: ViewFieldName;
  dir: 'asc' | 'desc';
}
/** The periods a grouping by a date or date-time may take (`Period` of `@erp/blocks`). */
export const VIEW_PERIODS = ['day', 'week', 'month', 'quarter', 'year'] as const;
export type ViewPeriod = (typeof VIEW_PERIODS)[number];
/** The shape of `RecordGroupBy` of `@erp/blocks`. */
export interface ViewGroupBy {
  field: ViewFieldName;
  period?: ViewPeriod;
}
/** The shape of `RecordMeasure` of `@erp/blocks`. */
export type ViewMeasure = { fn: 'count' } | { fn: 'sum' | 'avg'; field: ViewFieldName };
/**
 * Part 9 (§2.11, design 2.34): a saved query over one record type, the `records.list` and
 * `records.totals` queries of `@erp/blocks` with an expression of version 1 as `filter`.
 */
export interface ViewBody {
  name: LocalizedText;
  /** The record type the view reads. */
  typeId: string;
  filter?: Expr;
  /** 1 to 3 entries on different fields. */
  sort?: ViewSort[];
  /** 1 to 50 different fields, in the order they are shown. */
  columns?: ViewFieldName[];
  groupBy?: ViewGroupBy;
  /** Only with `groupBy`. */
  thenBy?: ViewGroupBy;
  /** 1 to 10. */
  measures?: ViewMeasure[];
  /** Limited to these roles; absent: for everyone. */
  roles?: string[];
}

/** Part 9 (§2.12): the types a param of a data source may have. */
export const DATA_SOURCE_PARAM_TYPES = ['text', 'number', 'boolean', 'date'] as const;
/** The types a column of a data source may have. */
export const DATA_SOURCE_COLUMN_TYPES = ['text', 'number', 'boolean', 'date', 'datetime'] as const;
/** At most this many params in a data source. */
export const DATA_SOURCE_PARAMS_MAX = 10;
/** At most this many columns in a data source. */
export const DATA_SOURCE_COLUMNS_MAX = 50;
/** At most this many characters in the `pointer` of the rows and in the `from` of a column. */
export const DATA_SOURCE_PATH_MAX = 200;
/** The `input` of a data source is at most this many bytes as JSON. */
export const DATA_SOURCE_INPUT_MAX_BYTES = 16_384;
/** The longest time rows may be kept, in seconds. */
export const DATA_SOURCE_CACHE_MAX = 3_600;
/** How long rows are kept, in seconds, when `cacheSeconds` is absent. */
export const DATA_SOURCE_CACHE_DEFAULT = 60;
/** A value the reader gives; `{{param:<name>}}` in `input` stands for it. */
export interface DataSourceParam {
  /** `KEY_PATTERN`; different in each param. */
  name: string;
  type: (typeof DATA_SOURCE_PARAM_TYPES)[number];
  required?: boolean;
}
export interface DataSourceColumn {
  /** `KEY_PATTERN`. */
  key: string;
  name: LocalizedText;
  type: (typeof DATA_SOURCE_COLUMN_TYPES)[number];
  /** Where the value stands: a JSON pointer inside a row (`json`), the name of a header (`csv`). */
  from: string;
}
/** How rows are read from the answer: the list at a JSON pointer, or the lines of a CSV file. */
export type DataSourceRows = { format: 'json'; pointer: string } | { format: 'csv' };
/**
 * Part 9 (§2.12, design 2.39): rows of an outside system through a connection. The connection is
 * named by its key, so a template can carry a data source and each tenant makes the connection.
 */
export interface DataSourceBody {
  name: LocalizedText;
  kind: 'connector';
  /** The key of a connection of the tenant. */
  connectionKey: string;
  /** An operation of that connection's connector. */
  operation: string;
  /** What the operation is called with; its texts may hold `{{param:<name>}}`. */
  input: JsonObject;
  /** 0 to 10. */
  params: DataSourceParam[];
  rows: DataSourceRows;
  /** 1 to 50. */
  columns: DataSourceColumn[];
  /** 0 to 3,600; absent: `DATA_SOURCE_CACHE_DEFAULT`. */
  cacheSeconds?: number;
  /** Limited to these roles; absent: for everyone. */
  roles?: string[];
}

export interface ObjectBodies {
  record_type: RecordTypeBody;
  field: FieldBody;
  nav_item: NavItemBody;
  page: PageBody;
  role: RoleBody;
  theme: ThemeBody;
  workflow: WorkflowBody;
  view: ViewBody;
  data_source: DataSourceBody;
}
export type ObjectBody = ObjectBodies[ObjectKind];

/** On an override or tombstone: the template object it replaces and that object's `rev` then. */
export interface BaseRef {
  /** The `templateId` of the layer. */
  layer: string;
  rev: number;
}
export type LiveObject<K extends ObjectKind = ObjectKind> = {
  [P in K]: {
    id: string;
    kind: P;
    key: string;
    rev: number;
    base?: BaseRef;
    removed?: never;
    body: ObjectBodies[P];
  };
}[K];
/** Hides the object of a lower layer; it has no body. */
export interface Tombstone {
  id: string;
  kind: ObjectKind;
  key: string;
  rev: number;
  base: BaseRef;
  removed: true;
  body?: never;
}
export type ConfigObject = LiveObject | Tombstone;
/**
 * Format 2, tenant documents only (§1.2): an override stored as the units the tenant changed
 * (`patch`) instead of a whole body. The overlay applies it to the body live below (§3.2); it has
 * that object's `kind` and `key`. A document as stored may hold it among its `objects`; a reader
 * that can meet one tells it apart with `isPatchEntry` (it has `patch` and no `body`), and
 * `materialize` turns it into a `LiveObject`. Kept out of the `ConfigObject` union so that every
 * reader of a template document or of a materialized one keeps its two forms.
 */
export interface PatchEntry {
  id: string;
  kind: ObjectKind;
  key: string;
  rev: number;
  base: BaseRef;
  removed?: never;
  body?: never;
  patch: ObjectPatch;
}
/** An entry of a document as stored: one of `ConfigObject`, or in a tenant document a `PatchEntry`. */
export type StoredObject = ConfigObject | PatchEntry;
export interface ConfigDoc {
  schemaVersion: number;
  objects: ConfigObject[];
}

// ---------- patches (design part 4, 3.2 and 3.4; types only) ----------

/**
 * The changes of an override against the body below it. A unit path is a JSON pointer
 * (`/name/en`, `/grants/<key>`). Stored as the `patch` of a `PatchEntry` (format 2, §1.2).
 */
export interface ObjectPatch {
  /** Unit path to its new value. */
  set?: Record<string, Json>;
  /** Unit paths removed. */
  unset?: string[];
  /** Pages: block node id to removed (null) or its changes. */
  nodes?: Record<string, null | NodePatch>;
  /** Fields: option id to removed (null) or its changes. */
  options?: Record<string, null | OptionPatch>;
}
export interface NodePatch {
  add?: {
    type: string;
    v: number;
    settings: JsonObject;
    on?: Record<string, Action>;
    visibleWhen?: Expr;
    roles?: string[];
  };
  /** Only on an added or moved node; `after` is the sibling before it, null for the first. */
  place?: { parent: string; slot?: string; after: string | null };
  type?: string;
  settings?:
    | { v: number; set?: Record<string, Json>; unset?: string[] }
    | { v: number; all: JsonObject };
  on?: { set?: Record<string, Action>; unset?: string[] };
  visibleWhen?: Expr | null;
  roles?: string[] | null;
}
export interface OptionPatch {
  add?: true;
  label?: Record<string, string | null>;
  place?: { after: string | null };
}
/** At an upgrade: who changed a unit of a patch override. */
export type MergeStatus = 'tenant' | 'both' | 'gone';
/** Whose value a unit takes. */
export type MergeTake = 'tenant' | 'template' | 'drop';
/** One unit of a merged override, with the three versions staff see. */
export interface MergeUnit {
  /** The path, or `node:<id>`, `node:<id>/place`, `option:<id>`, … */
  unit: string;
  status: MergeStatus;
  take: MergeTake;
  /** Staff chose otherwise, but the choice alone would give a role more than both sides had. */
  setBack?: true;
  base?: Json;
  template?: Json;
  tenant?: Json;
}

// ---------- layers (configuration.md §3) ----------

export interface Pin {
  templateId: string;
  version: number;
}
/** A pinned template version with its document as stored (any known `schemaVersion`). */
export interface ConfigLayer extends Pin {
  doc: unknown;
}
/** The kinds of a layer, in the order in which they stand (§3.1). */
export const LAYER_KINDS = ['base', 'module', 'pack'] as const;
export type LayerKind = (typeof LAYER_KINDS)[number];
/** The lists of a pack that can be the options of a field (§3.7). */
export const PACK_LISTS = ['unit.classes', 'unit.states'] as const;
export type PackList = (typeof PACK_LISTS)[number];
/** To whom a role of a module is given when the module is added (design part 48, D5). */
export type ModuleRoleFor = 'admins' | 'choose' | 'portal';
/** The members of `module.json` (design part 48, 10.3): what a module says of its layer. */
export interface ModuleFile {
  /** The id of its template, a lower-case UUID. */
  id: string;
  /** Permanent, as `rank` and the entries of `types` are. */
  key: string;
  name: LocalizedText;
  /** Where its layer stands among those of the modules, the lowest first. */
  rank: number;
  /** Module key to the least version this module needs of it. */
  requires: Record<string, number>;
  /** The feature keys that make it work. */
  features: string[];
  /** Every role object of the layer. */
  roles: { id: string; for: ModuleRoleFor }[];
  /**
   * What is there only while other modules are: the id of an object, the id of a block node, or
   * `<role id>:<type id>` for one rule of a role, to the keys of the modules that must all be there.
   */
  when: Record<string, string[]>;
  /** Id of a record type to its neutral key. */
  types: Record<string, string>;
  /** Id of a field to the list of the packs that gives its options. */
  options: Record<string, PackList>;
  /** Neutral type key to the key of the type's field that holds a class, or null without one. */
  extensible: Record<string, { class: string | null }>;
  /** Tables of its own whose rows count as data at a rollback (§7.15). */
  tables: string[];
}
/** What a published version of a module says; `words`: a text of its layer holds `$t(words:`. */
export type LayerManifest = ModuleFile & { words: boolean };
/** What a published version of a base says, when it says anything; `when` as in `ModuleFile`. */
export interface BaseManifest {
  when: Record<string, string[]>;
  words: boolean;
}
/** A pinned template version as it was published: what `composeLayers` takes (§3.7). */
export interface RawLayer extends ConfigLayer {
  kind: LayerKind;
  key: string;
  /** Of a module always, of a base when it has one, of a pack null. */
  manifest: LayerManifest | BaseManifest | null;
  /** Of a pack its document, else null. */
  pack: IndustryPack | null;
}
/** A layer whose `doc` is the document of the pin (§3.7), composed for one list of pins. */
export type ComposedLayer = RawLayer;
/** A pin and what decides its place (§3.1); `rank` of a module, else null. */
export interface LayerRef extends Pin {
  kind: LayerKind;
  key: string;
  rank: number | null;
}
/** The layers lowest first and the tenant's document as stored; a template alone has an empty one. */
export interface ConfigStack {
  layers: readonly ConfigLayer[];
  doc: unknown;
}
export interface ConfigInput extends ConfigStack {
  /** The feature keys that are on for the tenant. */
  features: readonly string[];
}
/** What the layers give, the same for every user: the live objects by kind, then by id (§3.5). */
export interface EffectiveConfig {
  objects: LiveObject[];
}

// ---------- issues and errors (configuration.md §4) ----------

export const CONFIG_ISSUE_CODES = [
  // one document (§4.1)
  'invalid_shape',
  'unsupported_version',
  'invalid_id',
  'duplicate_id',
  'invalid_key',
  'invalid_condition',
  'too_large',
  // a stack (§4.2), with the codes of records.md §3.2 and §3.3
  'invalid_base',
  'reserved_key',
  'duplicate_key',
  'missing_ref',
  'invalid_nesting',
  'invalid_storage',
  'invalid_column',
  'invalid_options',
  'invalid_target',
  'invalid_label',
  'invalid_setting',
  'kind_changed',
  'key_changed',
  'type_changed',
  'storage_changed',
  'duplicate_theme',
  // a role's audience (§4.2, §4.4, design part 20, 2.9)
  'portal_role_grant',
  'audience_changed',
  // a live workflow (§4.2, part 8)
  'invalid_formula',
  'invalid_workflow',
  'run_as_required',
  'start_missing',
  'trigger_needs_type',
  // a live view (§4.2, part 9); `message` says which rule
  'invalid_view',
  // a live data source (§4.2, part 9); `message` says which rule
  'invalid_data_source',
  // a patch entry that does not apply to the object live below it (§3.2, §4.2)
  'stale_patch',
  // operations and store inputs (§6, §7, §9, §10)
  'not_found',
  'out_of_range',
  'too_long',
  'unknown_version',
  'unknown_template_version',
  'not_pinned',
  'not_newer',
  // the pins of a tenant (§7.16) and the targets of a change of them (§10.1), part 48
  'invalid_order',
  'two_bases',
  'already_pinned',
  'not_a_pack',
  'pin_removed',
  'older_version',
  // a rollback that would hide what a module or a pack holds (§7.15)
  'layer_has_data',
  // a module without another one it needs (§10.4)
  'requires',
  // a draft operation on something the tenant's features do not open (`builder.draftApply`)
  'feature_off',
  // the builder's check of a publish or a rollback (part 8, design 2.25, 4.3)
  'run_as_exceeds',
  'too_many_active',
  // the formulas of record types and fields (§4.2, records.md §3.2, docs/design/part-07.md 4.6)
  'formula_type',
  'formula_cycle',
  'too_many_formulas',
  'needs_index',
] as const;
export type ConfigIssueCode = (typeof CONFIG_ISSUE_CODES)[number];
/**
 * The `message` of an `invalid_view` (§4.2, part 9), in the order the rules are checked: the
 * first one found is the one reported.
 */
export const VIEW_ISSUE_MESSAGES = [
  'field_of_other_type',
  'measure_needs_number',
  'not_groupable',
  'not_sortable',
  'group_without_measure',
] as const;
export type ViewIssueMessage = (typeof VIEW_ISSUE_MESSAGES)[number];
/** The `message` of an `invalid_data_source` (§4.2, part 9), in the order the rules are checked. */
export const DATA_SOURCE_ISSUE_MESSAGES = [
  'param_unknown',
  'pointer_invalid',
  'duplicate_column',
] as const;
export type DataSourceIssueMessage = (typeof DATA_SOURCE_ISSUE_MESSAGES)[number];
/** The same shape as `ValidationIssue` of `@erp/db`; the stores pass them on in a `ValidationError`. */
export interface ConfigIssue {
  path: string;
  code: ConfigIssueCode;
  message?: string;
}
/** Thrown by the pure functions; the browser cannot load the classes of `@erp/db`. */
export class ConfigFormatError extends Error {
  readonly code = 'CONFIG_FORMAT';
  constructor(
    readonly issues: ConfigIssue[],
    message = 'invalid configuration',
  ) {
    super(message);
    this.name = 'ConfigFormatError';
  }
}
export type ConfigConflictReason = 'draft_rev' | 'stale_base' | 'no_draft' | 'not_provisioned';
/** A write that was based on a state that is no longer the current one (§7). */
export class ConfigConflictError extends Error {
  readonly code = 'CONFLICT';
  constructor(
    readonly reason: ConfigConflictReason,
    message = `configuration conflict: ${reason}`,
  ) {
    super(message);
    this.name = 'ConfigConflictError';
  }
}

// ---------- resolveConfig (configuration.md §5) ----------

/**
 * `opaque`: allowed under a condition the browser is not given, so the server alone decides: it
 * names a field hidden from this user, the rule carries link rules (`via`), or a held role's
 * condition names a role variable (configuration.md §5.8).
 */
export type ResolvedAccess = { allow: false } | { allow: true; when?: Expr; opaque?: true };
/**
 * Assignable to `FieldDef` of `@erp/records/model`. `unpublished`: only in the configuration a
 * preview draws, a field only the draft has (configuration.md §8.3): the record store does not
 * know it, so it is drawn empty and never named in a record call. In the configuration of the portal
 * (§5.13) `computed.formula`, like the `check` of a rule, is the empty text.
 */
export type ResolvedField = FieldBody & {
  id: string;
  key: string;
  readonly: boolean;
  unpublished?: true;
};
/** Assignable to `RecordTypeDef` of `@erp/records/model`. */
export type ResolvedRecordType = RecordTypeBody & {
  id: string;
  key: string;
  fields: ResolvedField[];
  access: Record<RuleAction, ResolvedAccess> & { export?: ResolvedAccess };
};
export interface ResolvedNavItem {
  id: string;
  key: string;
  label: LocalizedText;
  icon?: string;
  pageId?: string;
  children: ResolvedNavItem[];
}
export interface ResolvedPage {
  id: string;
  key: string;
  title: LocalizedText;
  params: PageParam[];
  vars: PageVariable[];
  root: BlockNode;
}
export interface ResolvedRole {
  id: string;
  key: string;
  name: LocalizedText;
  /** On a portal role only (§5.9): a list of roles for members leaves such a role out. */
  audience?: 'portal';
}
/**
 * Part 9 (§5.11, design 2.35, 2.36): a view kept for one user, its body as stored without `roles`.
 * A block that names it asks the runtime for the `records.list` or `records.totals` query it holds.
 */
export interface ResolvedView {
  id: string;
  key: string;
  name: LocalizedText;
  typeId: string;
  filter?: Expr;
  sort?: ViewSort[];
  columns?: ViewFieldName[];
  groupBy?: ViewGroupBy;
  thenBy?: ViewGroupBy;
  measures?: ViewMeasure[];
}
/**
 * Part 9 (§5.12, design 2.39): a data source kept for one user. It never holds the connection, the
 * operation, the input, how the rows are read (`rows`, a column's `from`), how long they are kept
 * or the roles; the server reads those from the published body when it is asked for rows.
 */
export interface ResolvedDataSource {
  id: string;
  key: string;
  name: LocalizedText;
  params: DataSourceParam[];
  columns: Omit<DataSourceColumn, 'from'>[];
}
/** What one user sees; the only form of a configuration the server sends to the browser. */
export interface ResolvedConfig {
  recordTypes: ResolvedRecordType[];
  /** The top-level items; each holds its children. */
  navigation: ResolvedNavItem[];
  pages: ResolvedPage[];
  /** Every role of the tenant, without its rules. */
  roles: ResolvedRole[];
  /** The ids of the roles the user holds, ascending. */
  heldRoleIds: string[];
  grants: Grants;
  /** The home page of the first held role (by `order`, key, id) that names a page in `pages`. */
  homePageId?: string;
  /**
   * §5.11: the views kept for this user (`views.core` on, a held role when it has `roles`, its
   * record type kept, every field it names one of that type's `fields` or a system field), by key,
   * then id; absent when none is kept.
   */
  views?: ResolvedView[];
  /**
   * §5.12: the data sources kept for this user (`datasources.core` on, a held role when it has
   * `roles`), by key, then id; absent when none is kept.
   */
  dataSources?: ResolvedDataSource[];
}

// ---------- draft operations (configuration.md §6) ----------

export type NewObject = {
  [K in ObjectKind]: { id: string; kind: K; key: string; body: ObjectBodies[K] };
}[ObjectKind];
export type DraftOp =
  | { op: 'add'; object: NewObject }
  | { op: 'update'; id: string; body: ObjectBody }
  | { op: 'remove'; id: string }
  | { op: 'restore'; id: string };
/** The document a list of operations is applied to. */
export interface DraftTarget {
  /** `tenant`: the document on top of `layers`. `template`: a template document, `layers` empty. */
  owner: 'tenant' | 'template';
  layers: readonly ConfigLayer[];
  /** The document of the version the draft is based on; the empty document when there is none. */
  base: unknown;
  /** The draft as it is before the operations. */
  doc: unknown;
  /** The fair-use limits of the tenant's plan (§6.7); absent: the defaults. Only owner `tenant` is limited. */
  limits?: ConfigLimits;
  /**
   * Storage 2 (§6.2): `update` of an object live below writes a patch entry (the units in which
   * the body differs from the body below), and a null difference deletes the entry. Absent:
   * whole bodies, as before.
   */
  patches?: boolean;
}

/**
 * Part 13 (design 2.29, 4.4): what a request for proposed draft operations is about — pages,
 * data (record types and fields), workflows, or anything the caller may change.
 */
export const BUILDER_FOCUSES = ['page', 'data', 'workflow', 'any'] as const;
export type BuilderFocus = (typeof BUILDER_FOCUSES)[number];

// ---------- versions (configuration.md §7) ----------

export const VERSION_SOURCES = ['provision', 'publish', 'rollback', 'upgrade'] as const;
export type VersionSource = (typeof VERSION_SOURCES)[number];

// ---------- upgrade (configuration.md §10) ----------

/** What a tenant runs now. */
export interface UpgradeCurrent extends ConfigStack {
  /** The document of the open draft, when one is open. */
  draft?: unknown;
}
/**
 * `merged`: a patch override whose template object changed; the patch is rebased onto the new
 * version unit by unit (design part 4, 3.4).
 */
export type ChangeKind = 'added' | 'changed' | 'removed' | 'kept' | 'merged';
export type KeptReason = 'overridden' | 'hidden' | 'extended';
/** One row of the change list: one object of the current or the target template version. */
export interface ChangeItem {
  id: string;
  kind: ObjectKind;
  key: string;
  change: ChangeKind;
  /** With `kept`, and only then. */
  reason?: KeptReason;
  /** The object's `rev` in the current template version; absent when it is new. */
  fromRev?: number;
  /** Its `rev` in the target; absent when the target no longer has it. */
  toRev?: number;
  /** With an open draft: it holds its own entry for the object, or dropped the published one. */
  draft?: 'kept' | 'restored';
  /** With `merged`, and only then: every unit the tenant's patch touches, in code-unit order. */
  units?: MergeUnit[];
}
/**
 * Staff's choices at an upgrade (design part 4, 3.4): by object id of a `merged` item, by unit,
 * `template` (give the tenant's change up; units `tenant` and `both`) or `drop` (units `gone`).
 * A unit without a choice takes its default, which keeps what the tenant changed.
 */
export type UpgradeChoices = Record<string, Record<string, 'template' | 'drop'>>;
export interface UpgradePlan {
  from: Pin;
  to: Pin;
  /** The tenant's pins after the upgrade. */
  pins: Pin[];
  items: ChangeItem[];
  /** The tenant's document after the upgrade. */
  doc: ConfigDoc;
  /** Empty, or the upgrade is refused for this tenant. */
  issues: ConfigIssue[];
  /** The open draft rebased onto the upgraded version; null without an open draft. */
  draft: ConfigDoc | null;
  /** The issues the rebased draft will show; they refuse nothing. */
  draftIssues: ConfigIssue[];
}

/** One change of a tenant's pins (§10.1): a layer more, a newer version of one, or a pack made the active one. */
export type LayerTarget =
  | { do: 'add' | 'upgrade'; layer: LayerRef }
  | { do: 'activate'; templateId: string };
/** What a module of the new pins needs and does not find: missing, or older than `version`. */
export interface MissingModule {
  /** The key of the module that needs. */
  module: string;
  /** The key of the module it needs. */
  needs: string;
  /** The least version of it. */
  version: number;
}
/** The plan of one or several targets at once (§10.1): one new version for all of them. */
export interface LayersPlan extends Omit<UpgradePlan, 'from'> {
  /** The pin of the first target's template before the change; null when that target adds it. */
  from: Pin | null;
  targets: LayerTarget[];
  /** The layers the tenant did not have, in the order of the new pins. */
  added: LayerRef[];
  /** Empty, or `issues` has a `requires` for each module named here. */
  requires: MissingModule[];
  /** The ids of the roles that are live before and after and give more after, ascending. */
  widened: string[];
}
