// Draft operations and the rebase of a draft (docs/contracts/configuration.md §6, §7.8, §7.9).
// Pure and browser-safe. With `target.patches` (storage 2) an `update` of an object live below is
// stored as a patch entry: the units in which the body differs from the body below (§6.2).
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigIssueCode,
  type ConfigObject,
  DRAFT_OPS_MAX,
  type DraftOp,
  type DraftTarget,
  ID_PATTERN,
  type LiveObject,
  type ObjectBody,
  type PatchEntry,
  TENANT_KEY_PREFIX,
} from './contract.ts';
import { documentIssues, parseConfigDoc } from './format/document.ts';
import { byCodeUnit, isPatchEntry, isPlain } from './format/issues.ts';
import { patchedObject } from './format/stack.ts';
import { CONFIG_LIMIT_KEYS, type ConfigLimits, DEFAULT_CONFIG_LIMITS } from './limits.ts';
import { diffBody } from './merge.ts';

/** Owner `template`: no size limit (§6.7). */
const NO_LIMITS: ConfigLimits = {
  objects: Number.POSITIVE_INFINITY,
  rolesPerItem: Number.POSITIVE_INFINITY,
  pageNodes: Number.POSITIVE_INFINITY,
  navDepth: Number.POSITIVE_INFINITY,
};

const EMPTY: ConfigDoc = { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] };

function fail(path: string, code: ConfigIssueCode): never {
  throw new ConfigFormatError([{ path, code }]);
}

const sorted = (entries: Iterable<ConfigObject>): ConfigDoc => ({
  schemaVersion: CONFIG_SCHEMA_VERSION,
  objects: [...entries].sort((a, b) => byCodeUnit(a.id, b.id)),
});

const readDoc = (input: unknown): ConfigDoc =>
  input === undefined || input === null ? structuredClone(EMPTY) : parseConfigDoc(input);

/** §3.2: the live objects of the layers alone, each with the template it came from. */
export function liveBelow(
  layers: DraftTarget['layers'],
): Map<string, { object: LiveObject; layer: string }> {
  const live = new Map<string, { object: LiveObject; layer: string }>();
  for (const layer of layers) {
    for (const entry of parseConfigDoc(layer.doc).objects) {
      if (entry.removed === true) live.delete(entry.id);
      else live.set(entry.id, { object: entry, layer: layer.templateId });
    }
  }
  return live;
}

/** An entry with its whole body: a patch entry has the body it makes of the object below, or none. */
function wholeOf(
  entry: ConfigObject,
  below: Map<string, { object: LiveObject; layer: string }>,
): ConfigObject | null {
  const stored = entry as ConfigObject | PatchEntry;
  if (!isPatchEntry(stored)) return entry;
  return patchedObject(stored, below.get(stored.id)?.object);
}

/**
 * §6.2 with `patches`: the patch entry that stores `whole` (an override of `live`), or null when
 * the body is the body below. A patch that would not give the body back exactly (which `diffBody`
 * promises, law L1) is never stored: the whole body is, so a draft never loses an edit.
 */
function patchOf(
  whole: LiveObject,
  live: { object: LiveObject; layer: string },
): PatchEntry | LiveObject | null {
  const patch = diffBody(live.object.kind, live.object.body, whole.body as never);
  if (patch === null) return null;
  const entry: PatchEntry = {
    id: whole.id,
    kind: whole.kind,
    key: whole.key,
    rev: whole.rev,
    base: { layer: live.layer, rev: live.object.rev },
    patch,
  };
  const back = patchedObject(entry, live.object);
  return back && same(back.body, whole.body) ? entry : whole;
}

const hasOnly = (x: Record<string, unknown>, members: string[]): boolean =>
  Object.keys(x).every((k) => members.includes(k));

/** §6.7: whether the operation has one of the four forms. */
function wellFormed(op: unknown): op is DraftOp {
  if (!isPlain(op)) return false;
  if (op.op === 'add') {
    const o = op.object;
    return (
      hasOnly(op, ['op', 'object']) &&
      isPlain(o) &&
      hasOnly(o, ['id', 'kind', 'key', 'body']) &&
      typeof o.id === 'string' &&
      typeof o.kind === 'string' &&
      typeof o.key === 'string' &&
      o.body !== undefined
    );
  }
  if (op.op === 'update') {
    return hasOnly(op, ['op', 'id', 'body']) && typeof op.id === 'string' && op.body !== undefined;
  }
  if (op.op === 'remove' || op.op === 'restore') {
    return hasOnly(op, ['op', 'id']) && typeof op.id === 'string';
  }
  return false;
}

/** The order in which §6.7 reports what §4.1 says about the entry an operation writes. */
const ENTRY_CODES: ConfigIssueCode[] = [
  'invalid_shape',
  'duplicate_id',
  'invalid_key',
  'invalid_condition',
  'too_large',
];

/** The length of each `roles` list of a page body: the page's own and its nodes'. */
function longestRoleList(body: Record<string, unknown>): number {
  let longest = Array.isArray(body.roles) ? body.roles.length : 0;
  const stack: unknown[] = [body.root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!isPlain(node)) continue;
    if (Array.isArray(node.roles)) longest = Math.max(longest, node.roles.length);
    if (Array.isArray(node.children)) stack.push(...node.children);
    if (isPlain(node.slots)) {
      for (const list of Object.values(node.slots)) if (Array.isArray(list)) stack.push(...list);
    }
  }
  return longest;
}

/** The number of block nodes of a page body. */
function nodeCount(body: Record<string, unknown>): number {
  let count = 0;
  const stack: unknown[] = [body.root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!isPlain(node)) continue;
    count += 1;
    if (Array.isArray(node.children)) stack.push(...node.children);
    if (isPlain(node.slots)) {
      for (const list of Object.values(node.slots)) if (Array.isArray(list)) stack.push(...list);
    }
  }
  return count;
}

/**
 * The levels the navigation item `id` and the items under it would take, the item without a
 * parent being level 1, among the live items `parents` (id to parent id).
 */
function navLevels(parents: Map<string, string | undefined>, id: string): number {
  let above = 0;
  const seen = new Set<string>([id]);
  for (let at = parents.get(id); at !== undefined && parents.has(at) && !seen.has(at); ) {
    seen.add(at);
    above += 1;
    at = parents.get(at);
  }
  const children = new Map<string, string[]>();
  for (const [child, parent] of parents) {
    if (parent === undefined) continue;
    // Appended in place: copying the list per child would make many siblings cost n².
    const list = children.get(parent);
    if (list) list.push(child);
    else children.set(parent, [child]);
  }
  let height = 1;
  let level = [id];
  const visited = new Set<string>([id]);
  while (level.length > 0) {
    const next: string[] = [];
    for (const at of level) {
      for (const child of children.get(at) ?? []) {
        if (!visited.has(child)) {
          visited.add(child);
          next.push(child);
        }
      }
    }
    if (next.length > 0) height += 1;
    level = next;
  }
  return above + height;
}

/**
 * configuration.md §6: the draft document after the operations, in ascending order of `id`.
 * Throws a `ConfigFormatError` with one issue; nothing is applied then.
 */
export function applyOps(target: DraftTarget, ops: readonly DraftOp[]): ConfigDoc {
  if (!Array.isArray(ops) || ops.length === 0 || ops.length > DRAFT_OPS_MAX) {
    fail('ops', 'out_of_range');
  }
  const limits: ConfigLimits =
    target.owner === 'tenant' ? (target.limits ?? DEFAULT_CONFIG_LIMITS) : NO_LIMITS;
  const base = new Map(readDoc(target.base).objects.map((o) => [o.id, o]));
  const below = liveBelow(target.layers);
  const entries = new Map<string, ConfigObject>(readDoc(target.doc).objects.map((o) => [o.id, o]));

  /** §6.6. */
  const revOf = (id: string): number => (base.get(id)?.rev ?? 0) + 1;

  ops.forEach((op: unknown, index) => {
    const path = `ops.${index}`;
    const refuse: (code: ConfigIssueCode) => never = (code) => fail(path, code);
    if (!wellFormed(op)) refuse('invalid_shape');
    if (op.op === 'add' && !ID_PATTERN.test(op.object.id)) refuse('invalid_id');

    /** §6.7: `too_large` naming the limit that the operation goes over. */
    const tooLarge = (member: keyof ConfigLimits): never => {
      throw new ConfigFormatError([
        {
          path,
          code: 'too_large',
          message: `${CONFIG_LIMIT_KEYS[member]}: more than ${limits[member]}`,
        },
      ]);
    };

    /** §6.7: the body of the entry against the roles, nodes and levels limits. */
    const fairUse = (entry: ConfigObject): void => {
      if (!('body' in entry) || !isPlain(entry.body)) return;
      const body = entry.body as Record<string, unknown>;
      if (entry.kind === 'page') {
        if (longestRoleList(body) > limits.rolesPerItem) tooLarge('rolesPerItem');
        if (nodeCount(body) > limits.pageNodes) tooLarge('pageNodes');
      } else if (entry.kind === 'nav_item') {
        if (Array.isArray(body.roles) && body.roles.length > limits.rolesPerItem) {
          tooLarge('rolesPerItem');
        }
        const parents = new Map<string, string | undefined>();
        for (const [id, live] of below) {
          const mine = entries.get(id);
          if (mine === undefined && live.object.kind === 'nav_item') {
            parents.set(id, live.object.body.parentId);
          }
        }
        for (const [id, mine] of entries) {
          if (mine.kind !== 'nav_item' || mine.removed === true) continue;
          // A patch entry that does not apply leaves the object below live, unpatched (§3.2).
          const shown = wholeOf(mine, below) ?? below.get(id)?.object;
          if (shown && shown.removed !== true && shown.kind === 'nav_item') {
            parents.set(id, shown.body.parentId);
          }
        }
        parents.set(entry.id, body.parentId as string | undefined);
        if (navLevels(parents, entry.id) > limits.navDepth) tooLarge('navDepth');
      }
    };

    /** §6.5: the entry must pass §4.1 for its kind and have a key of its owner. */
    const check = (entry: ConfigObject): void => {
      const own = `objects.${entry.id}`;
      const issues = documentIssues({
        schemaVersion: CONFIG_SCHEMA_VERSION,
        objects: [entry],
      }).filter((i) => i.path === own);
      const code = ENTRY_CODES.find((c) => issues.some((i) => i.code === c));
      if (code !== undefined) refuse(code);
      if (issues.length > 0) refuse(issues[0]?.code as ConfigIssueCode);
      if (entry.base === undefined) {
        const tenantKey = entry.key.startsWith(TENANT_KEY_PREFIX);
        if (tenantKey !== (target.owner === 'tenant')) refuse('reserved_key');
      }
      if (entry.removed !== true) fairUse(entry);
      if (!entries.has(entry.id) && entries.size >= limits.objects) tooLarge('objects');
    };
    const write = (entry: ConfigObject): void => {
      check(entry);
      entries.set(entry.id, entry);
    };
    /**
     * §6.2: an override with its whole body. With `patches` it is checked as a whole (the same
     * refusals as without) and stored as a patch on the object below; a null difference deletes
     * the entry, so the object follows the template again.
     */
    const override = (whole: LiveObject, live: { object: LiveObject; layer: string }): void => {
      if (!target.patches || whole.kind !== live.object.kind) {
        write(whole);
        return;
      }
      check(whole);
      const stored = patchOf(whole, live);
      if (stored === null) entries.delete(whole.id);
      else entries.set(whole.id, stored as ConfigObject);
    };

    if (op.op === 'add') {
      const { id, kind, key, body } = structuredClone(op.object);
      if (entries.has(id) || below.has(id)) refuse('duplicate_id');
      write({ id, kind, key, rev: revOf(id), body } as ConfigObject);
      return;
    }
    const { id } = op;
    const existing = entries.get(id);
    const live = below.get(id);
    const baseRef = live ? { layer: live.layer, rev: live.object.rev } : undefined;
    if (op.op === 'update') {
      const body = structuredClone(op.body) as ObjectBody;
      if (existing && existing.removed !== true) {
        const { patch: _patch, ...head } = existing as ConfigObject & { patch?: unknown };
        const whole = { ...head, rev: revOf(id), body } as LiveObject;
        // An own object or an orphan: the body is replaced, as without `patches`.
        if (live) override(whole, live);
        else write(whole);
        return;
      }
      if (existing || !live || !baseRef) refuse('not_found');
      const { kind, key } = live.object;
      override({ id, kind, key, rev: revOf(id), base: baseRef, body } as LiveObject, live);
      return;
    }
    if (op.op === 'remove') {
      if (live && baseRef) {
        if (existing?.removed === true) refuse('not_found');
        const { kind, key } = existing ?? live.object;
        write({
          id,
          kind,
          key,
          rev: revOf(id),
          base: existing?.base ?? baseRef,
          removed: true,
        });
        return;
      }
      if (existing && existing.removed !== true) {
        entries.delete(id);
        return;
      }
      refuse('not_found');
    }
    // restore
    if (existing?.base === undefined) refuse('not_found');
    entries.delete(id);
  });
  return sorted(entries.values());
}

/** Structural equality of two JSON values, whatever the order of the members. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  }
  if (isPlain(a) && isPlain(b)) {
    const keys = Object.keys(a).filter((k) => a[k] !== undefined);
    const other = Object.keys(b).filter((k) => b[k] !== undefined);
    return (
      keys.length === other.length && keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]))
    );
  }
  return false;
}

/**
 * configuration.md §7.8, §7.9: the draft moved from one base document to another. What the draft
 * did not touch comes from the new base; what it touched stays exactly as the draft has it.
 */
export function rebaseDraft(oldBase: unknown, newBase: unknown, draft: unknown): ConfigDoc {
  const index = (doc: ConfigDoc) =>
    new Map<string, ConfigObject>(doc.objects.map((o) => [o.id, o]));
  const [before, after, mine] = [oldBase, newBase, draft].map((d) => index(readDoc(d)));
  const ids = new Set([...(before?.keys() ?? []), ...(mine?.keys() ?? [])]);
  for (const id of after?.keys() ?? []) ids.add(id);
  const result: ConfigObject[] = [];
  for (const id of ids) {
    const touched = !same(mine?.get(id), before?.get(id));
    const entry = touched ? mine?.get(id) : after?.get(id);
    if (entry) result.push(structuredClone(entry));
  }
  return sorted(result);
}
