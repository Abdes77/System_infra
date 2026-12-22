// The format rules of one document (configuration.md §4.1) and `parseConfigDoc` (§11.3).
// Browser-safe.
import { parseRoleCondition } from '@erp/permissions';
import { parseExpr } from '@erp/records/expr';
import {
  BLOCK_TYPE_PATTERN,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigIssue,
  ID_PATTERN,
  KEY_PATTERN,
  OBJECT_KINDS,
  type ObjectKind,
  PAGE_DEPTH_MAX,
  SLOT_PATTERN,
} from '../contract.ts';
import { isObjectPatch } from '../merge.ts';
import { IssueList, isPlain } from './issues.ts';
import { migrateConfigDoc } from './migrate.ts';
import {
  actionSchema,
  bodySchemas,
  entryHeadSchema,
  eventNameSchema,
  idSchema,
  pageHeadSchema,
  roleList,
} from './schema.ts';

type Add = (code: ConfigIssue['code']) => void;

/** Whether a value is JSON: finite numbers, strings, booleans, null, arrays, plain objects. */
function isJson(value: unknown): boolean {
  const stack: unknown[] = [value];
  const seen = new Set<unknown>();
  while (stack.length > 0) {
    const v = stack.pop();
    if (v === null || typeof v === 'string' || typeof v === 'boolean') continue;
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) return false;
      continue;
    }
    if (typeof v !== 'object' || seen.has(v)) return false;
    seen.add(v);
    if (Array.isArray(v)) stack.push(...v);
    else {
      const proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) return false;
      stack.push(...Object.values(v));
    }
  }
  return true;
}

function conditionOk(expr: unknown): boolean {
  try {
    parseExpr(expr);
    return true;
  } catch {
    return false;
  }
}

/** The child nodes of a node as stored: `children` and every slot, only the object entries. */
function childLists(node: Record<string, unknown>): unknown[][] {
  const lists: unknown[][] = [];
  if (Array.isArray(node.children)) lists.push(node.children);
  if (isPlain(node.slots))
    for (const v of Object.values(node.slots)) if (Array.isArray(v)) lists.push(v);
  return lists;
}

/** §2.6: whether the tree is deeper than 12; walks no deeper than needed. The node count is a fair-use limit (§6.7). */
function treeTooLarge(root: unknown): boolean {
  const stack: [unknown, number][] = [[root, 1]];
  while (stack.length > 0) {
    const [node, depth] = stack.pop() as [unknown, number];
    if (!isPlain(node)) continue;
    if (depth > PAGE_DEPTH_MAX) return true;
    for (const list of childLists(node)) for (const child of list) stack.push([child, depth + 1]);
  }
  return false;
}

const NODE_MEMBERS = new Set([
  'id',
  'type',
  'v',
  'settings',
  'on',
  'visibleWhen',
  'roles',
  'children',
  'slots',
]);

/** §2.6, §2.7: one block node and, below it, its children; at most 12 deep when called. */
function checkNode(node: unknown, vars: Set<string>, ids: Set<string>, add: Add): void {
  if (!isPlain(node)) {
    add('invalid_shape');
    return;
  }
  if (Object.keys(node).some((k) => !NODE_MEMBERS.has(k))) add('invalid_shape');
  if (!idSchema.safeParse(node.id).success) add('invalid_shape');
  else if (ids.has(node.id as string)) add('duplicate_id');
  else ids.add(node.id as string);
  if (typeof node.type !== 'string' || !BLOCK_TYPE_PATTERN.test(node.type)) add('invalid_shape');
  if (typeof node.v !== 'number' || !Number.isInteger(node.v) || node.v < 1) add('invalid_shape');
  if (!isPlain(node.settings) || !isJson(node.settings)) add('invalid_shape');
  if (node.on !== undefined) {
    if (!isPlain(node.on)) add('invalid_shape');
    else {
      for (const [event, action] of Object.entries(node.on)) {
        const parsed = actionSchema.safeParse(action);
        if (!eventNameSchema.safeParse(event).success || !parsed.success) add('invalid_shape');
        else if (parsed.data.do === 'setVariable' && !vars.has(parsed.data.name))
          add('invalid_shape');
      }
    }
  }
  if (node.roles !== undefined && !roleList.safeParse(node.roles).success) add('invalid_shape');
  if (node.visibleWhen !== undefined) {
    if (!isPlain(node.visibleWhen)) add('invalid_shape');
    else if (!conditionOk(node.visibleWhen)) add('invalid_condition');
  }
  if (node.children !== undefined && node.slots !== undefined) add('invalid_shape');
  if (node.children !== undefined && !Array.isArray(node.children)) add('invalid_shape');
  if (node.slots !== undefined) {
    if (!isPlain(node.slots)) add('invalid_shape');
    else {
      for (const [name, list] of Object.entries(node.slots)) {
        if (!SLOT_PATTERN.test(name) || !Array.isArray(list)) add('invalid_shape');
      }
    }
  }
  for (const list of childLists(node)) for (const child of list) checkNode(child, vars, ids, add);
}

function pageIssues(body: unknown, add: Add): void {
  if (!pageHeadSchema.safeParse(body).success) add('invalid_shape');
  if (!isPlain(body)) return;
  if (!isPlain(body.root)) {
    add('invalid_shape');
    return;
  }
  if (treeTooLarge(body.root)) {
    add('too_large');
    return;
  }
  const vars = new Set<string>();
  if (Array.isArray(body.vars)) {
    for (const v of body.vars) if (isPlain(v) && typeof v.name === 'string') vars.add(v.name);
  }
  checkNode(body.root, vars, new Set(), add);
}

/** §2.8: a role condition, its role variables included (design part 12, 2.7). */
function roleConditionOk(when: unknown): boolean {
  try {
    parseRoleCondition(when);
    return true;
  } catch {
    return false;
  }
}

function roleConditions(body: Record<string, unknown>, add: Add): void {
  for (const rule of Object.values(body.rules as Record<string, Record<string, unknown>>)) {
    for (const part of Object.values(rule)) {
      if (
        isPlain(part) &&
        'allow' in part &&
        part.when !== undefined &&
        !roleConditionOk(part.when)
      ) {
        add('invalid_condition');
      }
    }
  }
}

function bodyIssues(kind: ObjectKind, body: unknown, add: Add): void {
  if (kind === 'page') {
    pageIssues(body, add);
    return;
  }
  if (!bodySchemas[kind].safeParse(body).success) {
    add('invalid_shape');
    return;
  }
  if (kind === 'role') roleConditions(body as Record<string, unknown>, add);
  // Part 9 (§4.1): a view's `filter` is an expression `parseExpr` accepts, as a `visibleWhen`.
  if (kind === 'view') {
    const { filter } = body as Record<string, unknown>;
    if (filter !== undefined && !conditionOk(filter)) add('invalid_condition');
  }
}

const ENTRY_MEMBERS = new Set(['id', 'kind', 'key', 'rev', 'base', 'removed', 'body', 'patch']);

/** §1.2 to §1.5, §2: one entry whose `id` is a valid one that no earlier entry has. */
function entryIssues(entry: Record<string, unknown>, add: Add): void {
  const head = entryHeadSchema.safeParse(entry);
  if (!head.success || Object.keys(entry).some((k) => !ENTRY_MEMBERS.has(k))) add('invalid_shape');
  if (typeof entry.key === 'string' && !KEY_PATTERN.test(entry.key)) add('invalid_key');
  const tombstone = entry.removed === true;
  if (tombstone) {
    if (entry.base === undefined || 'body' in entry || 'patch' in entry) add('invalid_shape');
    return;
  }
  if ('patch' in entry) {
    // A patch entry (format 2): `base`, the patch and no body; the patch has the shape of its kind.
    if (entry.base === undefined || 'body' in entry || entry.removed !== undefined) {
      add('invalid_shape');
    }
    const kind = entry.kind as ObjectKind;
    if (!OBJECT_KINDS.includes(kind) || !isObjectPatch(kind, entry.patch)) add('invalid_shape');
    return;
  }
  if (entry.body === undefined) {
    add('invalid_shape');
    return;
  }
  if (entry.removed !== undefined) add('invalid_shape');
  const kind = entry.kind as ObjectKind;
  if (OBJECT_KINDS.includes(kind)) bodyIssues(kind, entry.body, add);
}

/** configuration.md §4.1: every issue of a document of the current format, sorted. */
export function documentIssues(doc: Record<string, unknown>): ConfigIssue[] {
  const issues = new IssueList();
  if (Object.keys(doc).some((k) => k !== 'schemaVersion' && k !== 'objects')) {
    issues.add('objects', 'invalid_shape');
  }
  const objects = doc.objects;
  if (!Array.isArray(objects)) {
    issues.add('objects', 'invalid_shape');
    return issues.toArray();
  }
  const seen = new Set<string>();
  objects.forEach((entry: unknown, index) => {
    if (!isPlain(entry) || typeof entry.id !== 'string' || !ID_PATTERN.test(entry.id)) {
      issues.add(`objects.${index}`, 'invalid_id');
      return;
    }
    const path = `objects.${entry.id}`;
    if (seen.has(entry.id)) {
      issues.add(path, 'duplicate_id');
      return;
    }
    seen.add(entry.id);
    entryIssues(entry, (code) => issues.add(path, code));
  });
  return issues.toArray();
}

/** The current form of each document `keepParsed` was given, once it passed the rules of §4.1. */
const kept = new WeakMap<object, ConfigDoc | null>();

/**
 * Names a document that never changes (a published template version, §9.1): `parseConfigDoc` checks
 * it once and then answers the same document again. One that fails is checked, and throws, each
 * time. Never for a document that is still written to: a later change of it would not be checked.
 */
export function keepParsed(doc: unknown): void {
  if (isPlain(doc) && !kept.has(doc)) kept.set(doc, null);
}

/**
 * configuration.md §11.3: `migrateConfigDoc`, then the format rules of §4.1. Throws
 * `ConfigFormatError`; the input is never changed.
 */
export function parseConfigDoc(input: unknown): ConfigDoc {
  const known = isPlain(input) ? kept.get(input) : undefined;
  if (known) return known;
  const doc = migrateConfigDoc(input);
  const issues = documentIssues(doc as unknown as Record<string, unknown>);
  if (issues.length > 0) throw new ConfigFormatError(issues);
  if (known === null) {
    kept.set(input as object, doc);
    kept.set(doc, doc);
  }
  return doc;
}
