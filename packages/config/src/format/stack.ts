// Layers, the live objects of a stack and the rules on a stack (configuration.md §3.2 to §3.6,
// §4.2, §4.4). Pure and browser-safe. A patch entry (format 2) is applied to the body live below
// it; when it does not apply cleanly the body below stays live, unpatched (`stale_patch`).
import { FORMULA_ISSUE_CODES } from '@erp/formula';
import {
  expandTagRules,
  hasUnexpandedTags,
  parseRoleCondition,
  type RoleDef,
  RoleVarsError,
  RULE_ACTIONS,
} from '@erp/permissions';
import { type Expr, ExprError, evaluate, parseExpr, type Scope } from '@erp/records/expr';
import {
  FIELD_TYPES,
  type FieldDef,
  type FieldTypeKey,
  type RecordRuleDef,
  type RecordTypeDef,
  type SchemaView,
  SYSTEM_FIELDS,
  schemaIssues,
  typedTable,
  withComputedTags,
} from '@erp/records/model';
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  type ConfigIssue,
  type ConfigIssueCode,
  type ConfigObject,
  type ConfigStack,
  type DataSourceBody,
  type DataSourceIssueMessage,
  type EffectiveConfig,
  type FieldBody,
  type LiveObject,
  OBJECT_KINDS,
  type ObjectKind,
  type PatchEntry,
  type RecordRuleBody,
  type RecordTypeBody,
  type RoleBody,
  TENANT_KEY_PREFIX,
  VIEW_ISSUE_MESSAGES,
  type ViewIssueMessage,
} from '../contract.ts';
import { isJsonPointer, paramNames } from '../data-source.ts';
import { applyPatch } from '../merge.ts';
import { isMemberRole, isPortalRole, type RoleAudience } from '../portal.ts';
import { workflowFormulaIssues } from '../workflow-check.ts';
import { documentIssues, parseConfigDoc } from './document.ts';
import { byCodeUnit, IssueList, isPatchEntry } from './issues.ts';
import { refsOf, viewFieldRefs } from './refs.ts';

const isLive = (o: ConfigObject): o is LiveObject => o.removed !== true;

/** An object that is live in a stack and the layer its entry came from; null: the tenant document. */
interface Placed {
  object: LiveObject;
  layer: string | null;
}
interface ReadDoc {
  layer: string | null;
  doc: ConfigDoc;
}

/** §3.5: every document of a stack through `parseConfigDoc`, lowest layer first, tenant last. */
function readDocs(stack: ConfigStack): ReadDoc[] {
  const docs: ReadDoc[] = stack.layers.map((l) => ({
    layer: l.templateId,
    doc: parseConfigDoc(l.doc),
  }));
  docs.push({ layer: null, doc: parseConfigDoc(stack.doc) });
  return docs;
}

/**
 * §3.2: the live object a patch entry makes of the object `l` live below it, or null when it
 * does not apply: no object below or one of another kind, a unit `applyPatch` skips, or a body
 * that fails the format of its kind (§4.1). Never a half-applied body.
 */
export function patchedObject(entry: PatchEntry, l: LiveObject | undefined): LiveObject | null {
  if (!l || l.kind !== entry.kind) return null;
  const { body, skipped } = applyPatch(l.kind, l.body, entry.patch);
  if (skipped.length > 0) return null;
  const object = {
    id: entry.id,
    kind: entry.kind,
    key: entry.key,
    rev: entry.rev,
    base: entry.base,
    body,
  } as LiveObject;
  const issues = documentIssues({ schemaVersion: CONFIG_SCHEMA_VERSION, objects: [object] });
  return issues.length === 0 ? object : null;
}

/**
 * §3.2: lay one document over the live objects below it. A patch entry that does not apply
 * leaves the object below live as it is and is passed to `stale`.
 */
function lay(
  below: Map<string, Placed>,
  { layer, doc }: ReadDoc,
  stale?: (entry: PatchEntry) => void,
): void {
  for (const entry of doc.objects as unknown[] as (ConfigObject | PatchEntry)[]) {
    if (isPatchEntry(entry)) {
      const object = patchedObject(entry, below.get(entry.id)?.object);
      if (object) below.set(entry.id, { object, layer });
      else stale?.(entry);
    } else if (isLive(entry)) below.set(entry.id, { object: entry, layer });
    else below.delete(entry.id);
  }
}

const kindRank = (kind: ObjectKind): number => OBJECT_KINDS.indexOf(kind);
const byKindThenId = (a: LiveObject, b: LiveObject): number =>
  kindRank(a.kind) - kindRank(b.kind) || byCodeUnit(a.id, b.id);

function liveOf(docs: ReadDoc[]): Map<string, Placed> {
  const live = new Map<string, Placed>();
  for (const doc of docs) lay(live, doc);
  return live;
}

const sortedLive = (live: Map<string, Placed>): LiveObject[] =>
  [...live.values()].map((p) => p.object).sort(byKindThenId);

/** configuration.md §3.5: the live objects of a stack. */
export function effectiveConfig(stack: ConfigStack): EffectiveConfig {
  return { objects: sortedLive(liveOf(readDocs(stack))) };
}

// ---------- readers (§3.6) ----------

const ofKind = <K extends ObjectKind>(
  effective: EffectiveConfig,
  kind: K,
): Extract<LiveObject, { kind: K }>[] =>
  effective.objects.filter((o): o is Extract<LiveObject, { kind: K }> => o.kind === kind);

const byOrderThenId = (
  a: { id: string; body: { order: number } },
  b: { id: string; body: { order: number } },
): number => a.body.order - b.body.order || byCodeUnit(a.id, b.id);

function fieldDef(object: Extract<LiveObject, { kind: 'field' }>): FieldDef {
  const b: FieldBody = object.body;
  return {
    id: object.id,
    key: object.key,
    type: b.type,
    ...(b.required === undefined ? {} : { required: b.required }),
    ...(b.indexed === undefined ? {} : { indexed: b.indexed }),
    ...(b.column === undefined ? {} : { column: b.column }),
    ...(b.options === undefined ? {} : { options: b.options.map((o) => ({ id: o.id })) }),
    ...(b.targetTypeId === undefined ? {} : { targetTypeId: b.targetTypeId }),
    ...(b.unique === undefined ? {} : { unique: b.unique }),
    ...(b.onDelete === undefined ? {} : { onDelete: b.onDelete }),
    ...(b.autoNumber === undefined ? {} : { autoNumber: { ...b.autoNumber } }),
    ...(b.computed === undefined ? {} : { computed: { ...b.computed } }),
    ...(b.defaultValue === undefined ? {} : { defaultValue: { ...b.defaultValue } }),
    ...(b.showWhen === undefined ? {} : { showWhen: { ...b.showWhen } }),
    ...(b.orgUnitDefault === undefined ? {} : { orgUnitDefault: b.orgUnitDefault }),
    // A plain field's effective tags are its own, sorted; `withComputedTags` adds the union of
    // what a computed field reads (docs/design/part-12.md 2.12).
    ...(b.tags === undefined || b.tags.length === 0 ? {} : { tags: [...new Set(b.tags)].sort() }),
  };
}

/** A rule of a record type as `RecordTypeDef.rules` takes it: the members it has, nothing more. */
const ruleDef = (r: RecordRuleBody): RecordRuleDef => ({
  id: r.id,
  check: r.check,
  message: { ...r.message },
  ...(r.fieldId === undefined ? {} : { fieldId: r.fieldId }),
});

/** configuration.md §3.6: the record types and fields as the record store takes them. */
export function toSchemaView(effective: EffectiveConfig): SchemaView {
  const fields = ofKind(effective, 'field').sort(byOrderThenId);
  const types = ofKind(effective, 'record_type').sort(
    (a, b) => byCodeUnit(a.key, b.key) || byCodeUnit(a.id, b.id),
  );
  // A computed field carries the tags of what its formula reads; a schema without any tag (or
  // without a computed field) is not planned for it (K3).
  return withComputedTags({
    types: types.map((t): RecordTypeDef => {
      const b: RecordTypeBody = t.body;
      return {
        id: t.id,
        key: t.key,
        storage: b.storage,
        ...(b.table === undefined ? {} : { table: b.table }),
        ...(b.labelFieldId === undefined ? {} : { labelFieldId: b.labelFieldId }),
        fields: fields.filter((f) => f.body.typeId === t.id).map(fieldDef),
        ...(b.rules === undefined ? {} : { rules: b.rules.map(ruleDef) }),
      };
    }),
  });
}

/**
 * The definition of a live role as stored: `{ id, grants, rules }`, with `tagRules` when the body
 * has them. Not for a policy: `expandRoles` (as `rolesOf` does) expands the tag rules first. A
 * portal role has no grant, whatever its stored body says (§2.8).
 */
export const storedRoleDef = (id: string, body: RoleBody): RoleDef => ({
  id,
  grants: isMemberRole(body) ? body.grants : {},
  rules: body.rules,
  ...(body.tagRules === undefined ? {} : { tagRules: body.tagRules }),
});

/**
 * Roles with their tag rules expanded (permissions.md §1.4; design part 12, 2.12). `schemaOf`
 * gives the schema of the stack the roles are live in; it is asked only when a role carries a
 * tag rule. A role without one is returned as stored.
 */
export function expandRoles(stored: RoleDef[], schemaOf: () => SchemaView): RoleDef[] {
  return stored.some(hasUnexpandedTags) ? expandTagRules(stored, schemaOf()) : stored;
}

/** Whether somebody of `audience` may hold a role; anything but the three known values: nobody. */
const isOfAudience = (body: RoleBody, audience: RoleAudience | 'any'): boolean =>
  audience === 'any' ||
  (audience === 'members' && isMemberRole(body)) ||
  (audience === 'portal' && isPortalRole(body));

/**
 * configuration.md §3.6: the roles with these ids as `buildAccessPolicy` takes them, their tag
 * rules (`tagRules`, a type rule's `tags`) expanded with `toSchemaView(effective)`, the schema of
 * the same stack (design part 12, 2.12). A caller that has that schema already may hand it over
 * as `schemaOf`, which must give `toSchemaView` of this same `effective`.
 *
 * Only roles of `audience` are given (design part 20, 2.10). The default, `members`, makes every
 * policy built for a member safe: the id of a portal role gives a member nothing. `portal` is for a
 * person of the customer portal; `any` compares roles and builds no policy for a holder.
 */
export function rolesOf(
  effective: EffectiveConfig,
  roleIds: readonly string[],
  schemaOf: () => SchemaView = () => toSchemaView(effective),
  audience: RoleAudience | 'any' = 'members',
): RoleDef[] {
  const wanted = new Set(roleIds);
  const stored = ofKind(effective, 'role')
    .filter((r) => wanted.has(r.id) && isOfAudience(r.body, audience))
    .sort((a, b) => byCodeUnit(a.id, b.id))
    .map((r) => storedRoleDef(r.id, r.body));
  return expandRoles(stored, schemaOf);
}

// ---------- permanence (§4.4) ----------

/** The permanent things in which two entries under one id differ; only `kind_changed` when the kind does. */
function permanentChanges(
  before: { kind: ObjectKind; key: string; body?: unknown },
  after: { kind: ObjectKind; key: string; body?: unknown },
): ConfigIssueCode[] {
  if (before.kind !== after.kind) return ['kind_changed'];
  const codes: ConfigIssueCode[] = [];
  if (before.key !== after.key) codes.push('key_changed');
  if (before.body === undefined || after.body === undefined) return codes;
  if (before.kind === 'field') {
    const [a, b] = [before.body as FieldBody, after.body as FieldBody];
    if (a.type !== b.type || a.typeId !== b.typeId) codes.push('type_changed');
    if (a.column !== b.column) codes.push('storage_changed');
  } else if (before.kind === 'record_type') {
    const [a, b] = [before.body as RecordTypeBody, after.body as RecordTypeBody];
    if (a.storage !== b.storage || a.table !== b.table) codes.push('storage_changed');
  } else if (before.kind === 'role') {
    // The meaning, not the member: a role without `audience` is a members' role.
    const [a, b] = [before.body as RoleBody, after.body as RoleBody];
    if (isPortalRole(a) !== isPortalRole(b)) codes.push('audience_changed');
  }
  return codes;
}

/** configuration.md §4.4: what a new stack changes that is permanent. */
export function changeIssues(before: ConfigStack, after: ConfigStack): ConfigIssue[] {
  const was = new Map(effectiveConfig(before).objects.map((o) => [o.id, o]));
  const issues = new IssueList();
  for (const now of effectiveConfig(after).objects) {
    const old = was.get(now.id);
    if (!old) continue;
    for (const code of permanentChanges(old, now)) issues.add(`objects.${now.id}`, code);
  }
  return issues.toArray();
}

// ---------- soundness (§4.2) ----------

/** The scope of a rule check: the result of a check never depends on it (§4.2). */
const CHECK_SCOPE: Scope = { user: { id: null }, now: '1970-01-01T00:00:00.000Z' };

/**
 * Whether an entry is a live record type on a table whose types only a template brings (`mapAll`,
 * records.md §1.5): the module's code relies on the template's fields and rules there.
 */
const onTemplateTable = (entry: ConfigObject): boolean =>
  isLive(entry) &&
  entry.kind === 'record_type' &&
  entry.body.table !== undefined &&
  typedTable(entry.body.table)?.mapAll === true;

function entryIssues(docs: ReadDoc[], issues: IssueList): void {
  const below = new Map<string, Placed>();
  const names: string[] = [];
  for (const doc of docs) {
    const tenant = doc.layer === null;
    for (const entry of doc.doc.objects as unknown[] as (ConfigObject | PatchEntry)[]) {
      const path = `objects.${entry.id}`;
      const l = below.get(entry.id);
      const base = entry.base;
      if (l && (!base || base.layer !== l.layer)) issues.add(path, 'invalid_base');
      if (base && !names.includes(base.layer)) issues.add(path, 'invalid_base');
      if (l && base) {
        // A patch entry is judged by the object it makes; one that does not apply by its head.
        const after = isPatchEntry(entry) ? (patchedObject(entry, l.object) ?? entry) : entry;
        for (const code of permanentChanges(l.object, after)) issues.add(path, code);
      }
      const reserved = entry.key.startsWith(TENANT_KEY_PREFIX);
      if (!tenant ? reserved : !base && !reserved) issues.add(path, 'reserved_key');
      if (tenant && !l && !isPatchEntry(entry) && onTemplateTable(entry)) {
        issues.add(path, 'invalid_storage');
      }
    }
    lay(below, doc, (entry) => {
      // A patch entry over an object of another kind is `kind_changed` above, not stale.
      const l = below.get(entry.id);
      if (!l || l.object.kind === entry.kind) issues.add(`objects.${entry.id}`, 'stale_patch');
    });
    if (doc.layer !== null) names.push(doc.layer);
  }
}

function duplicateKeys(live: LiveObject[], issues: IssueList): void {
  const groups = new Map<string, string[]>();
  for (const o of live) {
    const scope = o.kind === 'field' ? o.body.typeId : '';
    const key = JSON.stringify([o.kind, scope, o.key]);
    groups.set(key, [...(groups.get(key) ?? []), o.id]);
  }
  for (const ids of groups.values()) {
    for (const id of ids.sort(byCodeUnit).slice(1)) issues.add(`objects.${id}`, 'duplicate_key');
  }
}

const SCHEMA_CODES = new Set<string>([
  'invalid_storage',
  'invalid_column',
  'invalid_options',
  'invalid_target',
  'invalid_label',
  'invalid_setting',
  // The formulas of fields and record types (records.md §3.2, docs/design/part-07.md 4.6).
  'invalid_formula',
  'formula_type',
  'formula_cycle',
  'too_many_formulas',
  'needs_index',
]);

/**
 * The object a schema issue names: `types.<t>.fields.<f>` and any member under it
 * (`.computed`, `.defaultValue`, `.showWhen`, `.autoNumber`) is the field `f`; `types.<t>` and
 * `types.<t>.rules.<r>` are the record type `t`. A path of another form names its last segment,
 * so no issue is ever dropped.
 */
function schemaIssueObject(path: string): string {
  const parts = path.split('.');
  if (parts[0] === 'types' && parts.length >= 2) {
    if (parts.length >= 4 && parts[2] === 'fields') return parts[3] as string;
    if (parts.length === 2 || (parts.length === 4 && parts[2] === 'rules')) {
      return parts[1] as string;
    }
  }
  return parts[parts.length - 1] as string;
}

function schemaRules(schema: SchemaView, issues: IssueList): void {
  for (const issue of schemaIssues(schema)) {
    if (!SCHEMA_CODES.has(issue.code)) continue;
    issues.add(`objects.${schemaIssueObject(issue.path)}`, issue.code as ConfigIssueCode);
  }
}

/** Format 2: a stack has at most one live theme; each but the one with the smallest id is reported. */
function themeRules(live: LiveObject[], issues: IssueList): void {
  const themes = live
    .filter((o) => o.kind === 'theme')
    .map((o) => o.id)
    .sort(byCodeUnit);
  for (const id of themes.slice(1)) issues.add(`objects.${id}`, 'duplicate_theme');
}

/** §4.2: a live portal role holds no grant (design part 20, 2.9); `false` says nothing. */
function audienceRules(live: LiveObject[], issues: IssueList): void {
  for (const o of live) {
    if (o.kind !== 'role' || !isPortalRole(o.body)) continue;
    if (Object.values(o.body.grants).includes(true)) {
      issues.add(`objects.${o.id}`, 'portal_role_grant');
    }
  }
}

function referenceRules(live: LiveObject[], issues: IssueList): void {
  const byId = new Map(live.map((o) => [o.id, o]));
  for (const o of live) {
    const { refs } = refsOf(o);
    for (const ref of refs) {
      const target = byId.get(ref.id);
      const ok =
        target?.kind === ref.kind &&
        (ref.inType === undefined ||
          (target.kind === 'field' && target.body.typeId === ref.inType));
      if (!ok) issues.add(`objects.${o.id}`, 'missing_ref');
    }
  }
}

function nestingRules(live: LiveObject[], issues: IssueList): void {
  const items = new Map<string, string | undefined>();
  for (const o of live) if (o.kind === 'nav_item') items.set(o.id, o.body.parentId);
  for (const id of items.keys()) {
    const seen = new Set<string>([id]);
    let at = items.get(id);
    while (at !== undefined && items.has(at)) {
      if (at === id) {
        issues.add(`objects.${id}`, 'invalid_nesting');
        break;
      }
      if (seen.has(at)) break;
      seen.add(at);
      at = items.get(at);
    }
  }
}

/**
 * §4.2: whether a condition is refused when checked as `evaluate` checks it (records.md §4.6) on a
 * record of `type` without values, in a scope of no consequence. `parse` gives the expression: a
 * role's `when` after `parseRoleCondition`, a view's filter after `parseExpr`.
 */
function conditionRefused(parse: () => Expr, type: RecordTypeDef): boolean {
  try {
    evaluate(parse(), { type, row: { values: {} } }, CHECK_SCOPE);
    return false;
  } catch (error) {
    if (!(error instanceof ExprError) && !(error instanceof RoleVarsError)) throw error;
    return true;
  }
}

/** The field types a link rule may go through (design part 12, 2.9). */
const LINK_TYPES: ReadonlySet<string> = new Set(['reference', 'multiReference']);

/**
 * §4.2, §2.8: the `when` of a rule of a live record type, after `parseRoleCondition` gave each role
 * variable a placeholder id, is checked as `evaluate` checks it; each `via` entry names a
 * `reference` or `multiReference` field of the rule's own type whose target is a live record type
 * (design part 12, 2.9). A `via` field that is no field of the type is `missing_ref` (`refs.ts`).
 */
function conditionRules(live: LiveObject[], schema: SchemaView, issues: IssueList): void {
  const types = new Map(schema.types.map((t) => [t.id, t]));
  for (const o of live) {
    if (o.kind !== 'role') continue;
    for (const [typeId, rule] of Object.entries(o.body.rules)) {
      const type = types.get(typeId);
      if (!type) continue;
      // The four actions and the named actions (design part 12, 2.14) are rules alike.
      const rules = [
        ...RULE_ACTIONS.map((action) => rule[action]),
        ...Object.values(rule.actions ?? {}),
      ];
      for (const r of rules) {
        const when = r?.when;
        if (when && conditionRefused(() => parseRoleCondition(when), type)) {
          issues.add(`objects.${o.id}`, 'invalid_condition');
        }
        for (const { field } of r?.via ?? []) {
          const def = type.fields.find((f) => f.id === field);
          if (!def) continue;
          const target = def.targetTypeId;
          if (!LINK_TYPES.has(def.type) || target === undefined || !types.has(target)) {
            issues.add(`objects.${o.id}`, 'invalid_condition');
          }
        }
      }
    }
  }
}

const FORMULA_CODES = new Set<string>(FORMULA_ISSUE_CODES);

/** The code at the workflow of an issue of `workflowIssues` (design 4.3, `stack.ts`). */
const workflowCode = (code: string): ConfigIssueCode =>
  FORMULA_CODES.has(code)
    ? 'invalid_formula'
    : code === 'start_missing'
      ? code
      : 'invalid_workflow';

/**
 * Part 8 (design 2.24, 4.3): what is wrong with each live workflow, at `objects.<id>`. A formula
 * issue (a name the tree does not know included) is `invalid_formula`, every other issue of
 * `workflowIssues` `invalid_workflow` but `start_missing` (also with no steps); `run_as_required`
 * for a schedule or incoming call that does not run as a role; `trigger_needs_type` for a record
 * trigger whose type is not live (that is a `missing_ref` too).
 */
function workflowRules(live: LiveObject[], schema: SchemaView, issues: IssueList): void {
  const types = new Set(schema.types.map((t) => t.id));
  for (const o of live) {
    if (o.kind !== 'workflow') continue;
    const path = `objects.${o.id}`;
    const { trigger, runAs, start } = o.body;
    if ((trigger.kind === 'schedule' || trigger.kind === 'webhook') && runAs.kind !== 'role') {
      issues.add(path, 'run_as_required');
    }
    if (trigger.kind === 'record' && !types.has(trigger.typeId)) {
      issues.add(path, 'trigger_needs_type');
    }
    if (start === undefined) issues.add(path, 'start_missing');
    for (const issue of workflowFormulaIssues(schema, o.body)) {
      issues.add(path, workflowCode(issue.code));
    }
  }
}

/**
 * Part 9 (§4.2, design 4.5): what is wrong with each live view whose record type is live, at
 * `objects.<id>`. Its filter is checked as a role's `when` is (`invalid_condition`). `invalid_view`
 * applies the rules of the record store (`records.list`, `records.totals`) to the type of each
 * field the view names (a live field's `type`, a system field's of `SYSTEM_FIELDS`) with the flags
 * of `FIELD_TYPES`; its `message` is the first of `VIEW_ISSUE_MESSAGES` found, in that order. A
 * field that is not live is `missing_ref` (`refs.ts`) and judged by nothing here.
 */
function viewRules(live: LiveObject[], schema: SchemaView, issues: IssueList): void {
  const types = new Map(schema.types.map((t) => [t.id, t]));
  const fields = new Map<string, FieldBody>();
  for (const o of live) if (o.kind === 'field') fields.set(o.id, o.body);
  for (const o of live) {
    if (o.kind !== 'view') continue;
    const type = types.get(o.body.typeId);
    if (!type) continue;
    const path = `objects.${o.id}`;
    const { filter, groupBy, measures } = o.body;
    if (filter !== undefined && conditionRefused(() => parseExpr(filter), type)) {
      issues.add(path, 'invalid_condition');
    }
    const refs = viewFieldRefs(o.body).filter((r) => r.place !== 'filter');
    /** The type of a field of the view's record type; undefined for any other name. */
    const typeOf = (field: string): FieldTypeKey | undefined => {
      if (Object.hasOwn(SYSTEM_FIELDS, field)) {
        return SYSTEM_FIELDS[field as keyof typeof SYSTEM_FIELDS].type;
      }
      const body = fields.get(field);
      return body?.typeId === type.id ? body.type : undefined;
    };
    const found: ViewIssueMessage[] = [];
    if (refs.some((r) => fields.has(r.field) && fields.get(r.field)?.typeId !== type.id)) {
      found.push('field_of_other_type');
    }
    for (const r of refs) {
      const t = typeOf(r.field);
      if (t === undefined) continue;
      const info = FIELD_TYPES[t];
      if (r.place === 'measures' && !info.totalable) found.push('measure_needs_number');
      if (r.place === 'groupBy' || r.place === 'thenBy') {
        const ok = r.period === undefined ? info.groupable && r.field !== 'id' : info.periods;
        if (!ok) found.push('not_groupable');
      }
      if (r.place === 'sort' && !info.sortable && r.field !== 'id') found.push('not_sortable');
    }
    if (groupBy !== undefined && measures === undefined) found.push('group_without_measure');
    const order: readonly ViewIssueMessage[] = VIEW_ISSUE_MESSAGES;
    found.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    for (const message of found) issues.add(path, 'invalid_view', message);
  }
}

/**
 * §4.2 (part 9): the first rule the body of a data source breaks, in the order of
 * `DATA_SOURCE_ISSUE_MESSAGES`; undefined for a sound one.
 */
function dataSourceIssue(body: DataSourceBody): DataSourceIssueMessage | undefined {
  const { input, params, rows, columns } = body;
  const names = new Set(params.map((p) => p.name));
  for (const name of paramNames(input)) if (!names.has(name)) return 'param_unknown';
  const pointersOk =
    rows.format === 'json'
      ? isJsonPointer(rows.pointer) && columns.every((c) => isJsonPointer(c.from))
      : columns.every((c) => c.from !== '');
  if (!pointersOk) return 'pointer_invalid';
  if (new Set(columns.map((c) => c.key)).size !== columns.length) return 'duplicate_column';
  return undefined;
}

/** Part 9 (§4.2): what is wrong with each live data source, patched ones included. */
function dataSourceRules(live: LiveObject[], issues: IssueList): void {
  for (const o of live) {
    if (o.kind !== 'data_source') continue;
    const message = dataSourceIssue(o.body);
    if (message !== undefined) issues.add(`objects.${o.id}`, 'invalid_data_source', message);
  }
}

/** configuration.md §4.2: what is wrong with a stack; empty for a sound one. */
export function stackIssues(stack: ConfigStack): ConfigIssue[] {
  const docs = readDocs(stack);
  const issues = new IssueList();
  entryIssues(docs, issues);
  const live = sortedLive(liveOf(docs));
  const schema = toSchemaView({ objects: live });
  duplicateKeys(live, issues);
  themeRules(live, issues);
  audienceRules(live, issues);
  schemaRules(schema, issues);
  referenceRules(live, issues);
  nestingRules(live, issues);
  conditionRules(live, schema, issues);
  workflowRules(live, schema, issues);
  viewRules(live, schema, issues);
  dataSourceRules(live, issues);
  return issues.toArray();
}
