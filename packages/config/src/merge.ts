// The merge of a template object and a tenant's change (design part 4, 2.1, 3.2 and 3.4): the
// patch of an override (only the units the tenant changed), applying it, carrying it over to a new
// version of the object, and a document whose patch entries are shown as whole bodies. Pure and
// browser-safe: no I/O, no clock, and no function changes its arguments.
//
// A unit is what is merged on its own (the unit table of 3.2). Block nodes and options are
// addressed by their ids; order is "after sibling X". Where a body differs in a way its units
// cannot say (an empty `on`, `children: []`, an empty `colors` or `fields`, an option list that is
// there but empty), `diffBody` writes the smallest member that can: the root, `/options`,
// `/colors` or `/rules/<typeId>` whole, so that a patch always gives back the body it came from.
//
// The steps of a workflow (design part 8, 4.3) are units by step id: `/steps/<id>` is the step's
// existence and the whole step. Their order means nothing to the tree, but a patch gives back the
// exact body: a step is changed where it stands, a new one goes after the steps that are there (in
// id order), and where the common steps stand in another order, or a new step stands before an old
// one, `diffBody` writes `/steps` whole.
import { EXPORT_ACTION, GRANT_KEYS, NAMED_ACTIONS_MAX, RULE_ACTIONS } from '@erp/permissions';
import {
  BLOCK_TYPE_PATTERN,
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigLayer,
  type ConfigObject,
  EVENT_PATTERN,
  ID_PATTERN,
  LANGUAGE_PATTERN,
  type LiveObject,
  type MergeStatus,
  type MergeTake,
  type MergeUnit,
  OBJECT_KINDS,
  type ObjectBodies,
  type ObjectKind,
  type ObjectPatch,
  SLOT_PATTERN,
} from './contract.ts';
import { parseConfigDoc } from './format/document.ts';
import { byCodeUnit, isPlain } from './format/issues.ts';
import { migrateConfigDoc } from './format/migrate.ts';
import { actionSchema } from './format/schema.ts';
import { same } from './ops.ts';

type Obj = Record<string, unknown>;

/** What staff may choose for a unit of `rebasePatch`: unit name to `template` or `drop`. */
export type MergeChoices = Record<string, 'template' | 'drop'>;

// ---------- JSON values ----------

/** An own member; never one of the prototype. */
const own = (o: unknown, key: string): unknown =>
  isPlain(o) && Object.hasOwn(o, key) ? o[key] : undefined;

/** Sets a member, also one named `__proto__`. */
function put(o: Obj, key: string, value: unknown): void {
  Object.defineProperty(o, key, { value, enumerable: true, writable: true, configurable: true });
}

/** A deep copy of a JSON value; anything else is returned as it is. */
function clone<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => clone(v)) as T;
  if (isPlain(value)) {
    const out: Obj = {};
    for (const [k, v] of Object.entries(value)) put(out, k, clone(v));
    return out as T;
  }
  return value;
}

/** Writes a copy of `value` (undefined: removes the member). */
function write(o: Obj, key: string, value: unknown): void {
  if (value === undefined) delete o[key];
  else put(o, key, clone(value));
}

const keysOf = (...values: unknown[]): string[] => {
  const keys = new Set<string>();
  for (const v of values) if (isPlain(v)) for (const k of Object.keys(v)) keys.add(k);
  return [...keys].sort(byCodeUnit);
};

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

/** The ids of `a` and `b` (the same ids, in two orders) that stay where they are: a longest common subsequence. */
function unmoved(a: readonly string[], b: readonly string[]): Set<string> {
  if (a.length === b.length && a.every((x, i) => x === b[i])) return new Set(a);
  const n = a.length;
  const m = b.length;
  const table = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  const at = (i: number, j: number): number => (table[i] as Uint32Array)[j] as number;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      (table[i] as Uint32Array)[j] =
        a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const keep = new Set<string>();
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      keep.add(a[i] as string);
      i += 1;
      j += 1;
    } else if (at(i + 1, j) >= at(i, j + 1)) i += 1;
    else j += 1;
  }
  return keep;
}

// ---------- unit paths (3.2, the unit table) ----------

/** How a member of a body is merged. */
type Member = 'whole' | 'text' | 'grants' | 'colors' | 'rules' | 'options' | 'root' | 'steps';
const MEMBERS: Record<ObjectKind, Record<string, Member>> = {
  record_type: {
    name: 'text',
    pluralName: 'text',
    storage: 'whole',
    table: 'whole',
    labelFieldId: 'whole',
    // Part 7, 4.6: the rules of a record type are one unit.
    rules: 'whole',
  },
  field: {
    typeId: 'whole',
    type: 'whole',
    name: 'text',
    order: 'whole',
    required: 'whole',
    indexed: 'whole',
    column: 'whole',
    options: 'options',
    targetTypeId: 'whole',
    unique: 'whole',
    onDelete: 'whole',
    autoNumber: 'whole',
    orgUnitDefault: 'whole',
    // Part 12, 2.12: the tags of a field are one unit.
    tags: 'whole',
    // Part 7, 4.6: each formula member of a field is one unit.
    computed: 'whole',
    defaultValue: 'whole',
    showWhen: 'whole',
  },
  nav_item: {
    label: 'text',
    order: 'whole',
    icon: 'whole',
    parentId: 'whole',
    pageId: 'whole',
    roles: 'whole',
  },
  page: {
    title: 'text',
    params: 'whole',
    vars: 'whole',
    root: 'root',
    roles: 'whole',
    feature: 'whole',
  },
  // Part 12, 2.12: a role's `tagRules` are one unit; a type rule's `tags` are one unit of the rule
  // (`/rules/<typeId>/tags`), and so are its named actions (2.14, `/rules/<typeId>/actions`).
  role: {
    name: 'text',
    grants: 'grants',
    rules: 'rules',
    homePageId: 'whole',
    order: 'whole',
    tagRules: 'whole',
    // Part 20, 2.9: who may hold the role.
    audience: 'whole',
  },
  theme: {
    appName: 'whole',
    shortName: 'whole',
    colors: 'colors',
    logoFileId: 'whole',
    icons: 'whole',
  },
  // Part 8, 4.3: every top-level member of a workflow is one unit, but `steps`: one per step id.
  workflow: {
    name: 'whole',
    description: 'whole',
    enabled: 'whole',
    trigger: 'whole',
    runAs: 'whole',
    start: 'whole',
    steps: 'steps',
  },
  // Part 9 (§2.11): a view's name is a text (a unit per language); every other member one unit.
  view: {
    name: 'text',
    typeId: 'whole',
    filter: 'whole',
    sort: 'whole',
    columns: 'whole',
    groupBy: 'whole',
    thenBy: 'whole',
    measures: 'whole',
    roles: 'whole',
  },
  // Part 9 (§2.12): a data source's name is a text; every other member one unit.
  data_source: {
    name: 'text',
    kind: 'whole',
    connectionKey: 'whole',
    operation: 'whole',
    input: 'whole',
    params: 'whole',
    rows: 'whole',
    columns: 'whole',
    cacheSeconds: 'whole',
    roles: 'whole',
  },
};
const COLOR_KEYS: readonly string[] = ['primary', 'accent'];
/** The members of a type rule that are one unit each (`/rules/<typeId>/<member>`). */
const RULE_UNITS: readonly string[] = [...RULE_ACTIONS, 'tags', 'actions'];
const GRANTS: readonly string[] = GRANT_KEYS;

const memberOf = (kind: ObjectKind, member: string): Member | undefined => {
  const table = Object.hasOwn(MEMBERS, kind) ? MEMBERS[kind] : undefined;
  return table && Object.hasOwn(table, member) ? table[member] : undefined;
};

/** Where a unit path points. `drop`: the member goes when its last key does. */
type PathRef =
  | { at: 'member'; member: string }
  | { at: 'key'; member: string; key: string; drop: boolean }
  | { at: 'rule'; typeId: string }
  | { at: 'ruleKey'; typeId: string; key: string }
  | { at: 'ruleField'; typeId: string; fieldId: string }
  | { at: 'step'; id: string };

/**
 * A unit path of the kind. `strict` (the shape check): only the units of the table, with
 * language tags, grant keys, colour names, rule actions and lower-case UUIDs (rules, step ids)
 * where they belong.
 * Otherwise any member of a body is one unit too, so that `diffBody` can always say a change.
 */
function parsePath(kind: ObjectKind, path: unknown, strict: boolean): PathRef | null {
  if (typeof path !== 'string' || !path.startsWith('/')) return null;
  const [member = '', ...rest] = path.slice(1).split('/');
  if (member === '' || rest.some((s) => s === '')) return null;
  const rule = memberOf(kind, member);
  if (rest.length === 0) {
    if (!strict) return { at: 'member', member };
    return rule === undefined || rule === 'text' || rule === 'grants' || rule === 'rules'
      ? null
      : { at: 'member', member };
  }
  const [a = '', b = '', c = ''] = rest;
  switch (rule) {
    case 'text':
      return rest.length === 1 && (!strict || LANGUAGE_PATTERN.test(a))
        ? { at: 'key', member, key: a, drop: false }
        : null;
    case 'grants':
      return rest.length === 1 && (!strict || GRANTS.includes(a))
        ? { at: 'key', member, key: a, drop: false }
        : null;
    case 'colors':
      return rest.length === 1 && (!strict || COLOR_KEYS.includes(a))
        ? { at: 'key', member, key: a, drop: true }
        : null;
    case 'rules':
      if (strict && !ID_PATTERN.test(a)) return null;
      if (rest.length === 1) return { at: 'rule', typeId: a };
      if (rest.length === 2 && (strict ? RULE_UNITS.includes(b) : b !== 'fields')) {
        return { at: 'ruleKey', typeId: a, key: b };
      }
      if (rest.length === 3 && b === 'fields' && (!strict || ID_PATTERN.test(c))) {
        return { at: 'ruleField', typeId: a, fieldId: c };
      }
      return null;
    case 'steps':
      return rest.length === 1 && (!strict || ID_PATTERN.test(a)) ? { at: 'step', id: a } : null;
    default:
      return null;
  }
}

function getPath(body: unknown, ref: PathRef): unknown {
  switch (ref.at) {
    case 'member':
      return own(body, ref.member);
    case 'key':
      return own(own(body, ref.member), ref.key);
    case 'rule':
      return own(own(body, 'rules'), ref.typeId);
    case 'ruleKey':
      return own(own(own(body, 'rules'), ref.typeId), ref.key);
    case 'ruleField':
      return own(own(own(own(body, 'rules'), ref.typeId), 'fields'), ref.fieldId);
    case 'step':
      return stepIn(own(body, 'steps'), ref.id);
  }
}

/** The step of a list with the id (the first, should there be two); undefined when none. */
function stepIn(steps: unknown, id: string): Obj | undefined {
  if (!Array.isArray(steps)) return undefined;
  return steps.find((s): s is Obj => isPlain(s) && own(s, 'id') === id);
}

/**
 * Writes a step: a step that is there is replaced where it stands, a new one goes after the steps
 * that are there; undefined removes it. A value that is not a step with that id is not written.
 */
function writeStep(body: Obj, id: string, value: unknown): boolean {
  let steps = own(body, 'steps');
  if (steps === undefined) {
    if (value === undefined) return true;
    steps = [];
    put(body, 'steps', steps);
  }
  if (!Array.isArray(steps)) return false;
  const at = steps.findIndex((s) => isPlain(s) && own(s, 'id') === id);
  if (value === undefined) {
    if (at >= 0) steps.splice(at, 1);
    return true;
  }
  if (!isPlain(value) || own(value, 'id') !== id) return false;
  if (at >= 0) steps[at] = clone(value);
  else steps.push(clone(value));
  return true;
}

/** Writes `value` at `key` of the object member `member`, which is made when missing. */
function writeIn(o: Obj, member: string, key: string, value: unknown, drop: boolean): boolean {
  let box = own(o, member);
  if (box === undefined) {
    if (value === undefined) return true;
    box = {};
    put(o, member, box);
  }
  if (!isPlain(box)) return false;
  const had = Object.hasOwn(box, key);
  write(box, key, value);
  if (drop && had && value === undefined && Object.keys(box).length === 0) delete o[member];
  return true;
}

/** Writes `value` at a unit path (undefined: removes it); false when the path cannot be reached. */
function setPath(body: Obj, ref: PathRef, value: unknown): boolean {
  switch (ref.at) {
    case 'member':
      write(body, ref.member, value);
      return true;
    case 'key':
      return writeIn(body, ref.member, ref.key, value, ref.drop);
    case 'rule':
      return writeIn(body, 'rules', ref.typeId, value, false);
    case 'ruleKey': {
      const rule = own(own(body, 'rules'), ref.typeId);
      if (!isPlain(rule)) return false;
      write(rule, ref.key, value);
      return true;
    }
    case 'ruleField': {
      const rule = own(own(body, 'rules'), ref.typeId);
      return isPlain(rule) && writeIn(rule, 'fields', ref.fieldId, value, true);
    }
    case 'step':
      return writeStep(body, ref.id, value);
  }
}

const depthOf = (path: string): number => path.split('/').length;
const byDepthThenPath = (a: string, b: string): number =>
  depthOf(a) - depthOf(b) || byCodeUnit(a, b);

// ---------- block trees ----------

const NODE_OWN = ['type', 'v', 'settings', 'on', 'visibleWhen', 'roles'] as const;

interface Entry {
  node: Obj;
  /** null: the root, or a node out of the tree (`floating`). */
  parent: string | null;
  /** undefined: `children`; otherwise the slot. */
  slot: string | undefined;
  floating: boolean;
}

/** The lists of a node as stored: `children`, then each slot; other values are not lists. */
function childLists(node: Obj): [string | undefined, unknown[]][] {
  const out: [string | undefined, unknown[]][] = [];
  const children = own(node, 'children');
  if (Array.isArray(children)) out.push([undefined, children]);
  const slots = own(node, 'slots');
  if (isPlain(slots)) {
    for (const name of Object.keys(slots)) {
      const list = slots[name];
      if (Array.isArray(list)) out.push([name, list]);
    }
  }
  return out;
}

/** The list `slot` of a node; `create` makes a missing one. Null when the member is not a list. */
function listOf(node: Obj, slot: string | undefined, create: boolean): unknown[] | null {
  if (slot === undefined) {
    let list = own(node, 'children');
    if (list === undefined && create) {
      list = [];
      put(node, 'children', list);
    }
    return Array.isArray(list) ? list : null;
  }
  let slots = own(node, 'slots');
  if (slots === undefined && create) {
    slots = {};
    put(node, 'slots', slots);
  }
  if (!isPlain(slots)) return null;
  let list = own(slots, slot);
  if (list === undefined && create) {
    list = [];
    put(slots, slot, list);
  }
  return Array.isArray(list) ? list : null;
}

/**
 * The block nodes of a tree by id, over the node objects themselves (changes go to the tree).
 * A node that is no object, has no string id or repeats an id is left alone with what it holds.
 */
class Tree {
  readonly entries = new Map<string, Entry>();
  /** The ids, the root first, each node before what it holds, siblings in order. */
  readonly order: string[] = [];
  readonly rootId: string | null;
  private readonly root: Obj | null;

  constructor(root: unknown) {
    this.root = isPlain(root) && typeof root.id === 'string' ? root : null;
    this.rootId = this.root ? (this.root.id as string) : null;
    if (!this.root || this.rootId === null) return;
    const seen = new Set<string>([this.rootId]);
    const stack: [Obj, string | null, string | undefined][] = [[this.root, null, undefined]];
    while (stack.length > 0) {
      const [node, parent, slot] = stack.pop() as [Obj, string | null, string | undefined];
      const id = node.id as string;
      this.entries.set(id, { node, parent, slot, floating: false });
      this.order.push(id);
      const pushed: [Obj, string, string | undefined][] = [];
      for (const [s, list] of childLists(node)) {
        for (const child of list) {
          if (!isPlain(child) || typeof child.id !== 'string' || seen.has(child.id)) continue;
          seen.add(child.id);
          pushed.push([child, id, s]);
        }
      }
      for (let i = pushed.length - 1; i >= 0; i--) stack.push(pushed[i] as [Obj, string, string]);
    }
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }
  get(id: string): Entry | undefined {
    return this.entries.get(id);
  }
  /** The ids of the nodes of a list of `parent`, in order. */
  listIds(parent: string, slot: string | undefined): string[] {
    const node = this.entries.get(parent)?.node;
    const list = node ? listOf(node, slot, false) : null;
    const ids: string[] = [];
    for (const item of list ?? []) {
      if (
        isPlain(item) &&
        typeof item.id === 'string' &&
        this.entries.get(item.id)?.node === item
      ) {
        ids.push(item.id);
      }
    }
    return ids;
  }
  /** The ids of every list of a node. */
  childIds(id: string): string[] {
    const node = this.entries.get(id)?.node;
    if (!node) return [];
    return childLists(node).flatMap(([slot]) => this.listIds(id, slot));
  }
  /** Whether the node hangs from the root. */
  attached(id: string): boolean {
    let at = this.entries.get(id);
    for (let steps = 0; at && steps <= this.entries.size; steps++) {
      if (at.floating) return false;
      if (at.parent === null) return at.node === this.root;
      at = this.entries.get(at.parent);
    }
    return false;
  }
  inList(id: string, parent: string, slot: string | undefined): boolean {
    const e = this.entries.get(id);
    return !!e && !e.floating && e.parent === parent && e.slot === slot;
  }
  /** The place of a node: its parent, slot and the sibling before it. */
  placeOf(id: string): { parent: string; slot?: string; after: string | null } | undefined {
    const e = this.entries.get(id);
    if (!e || e.parent === null) return undefined;
    const list = this.listIds(e.parent, e.slot);
    const i = list.indexOf(id);
    return {
      parent: e.parent,
      ...(e.slot === undefined ? {} : { slot: e.slot }),
      after: i > 0 ? (list[i - 1] as string) : null,
    };
  }
  /** Takes a node, with what it holds, out of its list; `children` left empty goes. */
  detach(id: string): void {
    const e = this.entries.get(id);
    if (!e || e.floating || e.parent === null) return;
    const parent = this.entries.get(e.parent);
    const list = parent ? listOf(parent.node, e.slot, false) : null;
    if (parent && list) {
      const i = list.indexOf(e.node);
      if (i >= 0) list.splice(i, 1);
      if (e.slot === undefined && list.length === 0) delete parent.node.children;
    }
    e.floating = true;
    e.parent = null;
    e.slot = undefined;
  }
  /** Puts a floating node into a list: after `after`, first (null) or last (undefined). */
  insert(id: string, parent: string, slot: string | undefined, after: string | null | undefined) {
    const e = this.entries.get(id);
    const p = this.entries.get(parent);
    if (!e || !p || !e.floating) return false;
    const list = listOf(p.node, slot, after === null || after === undefined);
    if (!list) return false;
    let at = list.length;
    if (after === null) at = 0;
    else if (after !== undefined) {
      const a = this.entries.get(after);
      const i = a ? list.indexOf(a.node) : -1;
      if (i < 0) return false;
      at = i + 1;
    }
    list.splice(at, 0, e.node);
    e.floating = false;
    e.parent = parent;
    e.slot = slot;
    return true;
  }
  /** Removes a node and what it holds. */
  remove(id: string): void {
    this.detach(id);
    const stack = [id];
    while (stack.length > 0) {
      const at = stack.pop() as string;
      const e = this.entries.get(at);
      if (!e) continue;
      this.entries.delete(at);
      for (const [, list] of childLists(e.node)) {
        for (const item of list) {
          if (
            isPlain(item) &&
            typeof item.id === 'string' &&
            this.entries.get(item.id)?.node === item
          )
            stack.push(item.id);
        }
      }
    }
  }
  /** A new floating node. */
  create(id: string, members: Obj): void {
    const node: Obj = { id };
    for (const [k, v] of Object.entries(members)) put(node, k, clone(v));
    this.entries.set(id, { node, parent: null, slot: undefined, floating: true });
  }
  /** The list a node goes to when no ancestor of it is left: the root's children, or its first slot. */
  rootSlot(): string | undefined {
    if (!this.root || Array.isArray(own(this.root, 'children'))) return undefined;
    const slots = own(this.root, 'slots');
    return isPlain(slots) ? Object.keys(slots).sort(byCodeUnit)[0] : undefined;
  }
}

/** The members of a node other than its id and what it holds. */
function ownOf(node: Obj): Obj {
  const out: Obj = {};
  for (const [k, v] of Object.entries(node)) {
    if (k !== 'id' && k !== 'children' && k !== 'slots') put(out, k, clone(v));
  }
  return out;
}

/** `add` of a node patch: the members a node has besides its id and what it holds. */
function addOf(node: Obj): Obj {
  const add: Obj = {};
  for (const k of NODE_OWN) {
    const v = own(node, k);
    if (v !== undefined) put(add, k, clone(v));
  }
  return add;
}

/** Gives a node the members of `members`, keeping its id and what it holds. */
function replaceOwn(node: Obj, members: Obj): void {
  for (const k of Object.keys(node))
    if (k !== 'id' && k !== 'children' && k !== 'slots') delete node[k];
  for (const [k, v] of Object.entries(members)) put(node, k, clone(v));
}

/** The nodes of both trees that moved: another parent or slot, or out of the common order. */
function movedNodes(before: Tree, after: Tree): Set<string> {
  const moved = new Set<string>();
  for (const id of after.order) {
    const a = after.get(id) as Entry;
    const b = before.get(id);
    if (b && a.parent !== null && (b.parent !== a.parent || b.slot !== a.slot)) moved.add(id);
  }
  for (const pid of after.order) {
    for (const [slot] of childLists((after.get(pid) as Entry).node)) {
      const stayed = (tree: Tree) =>
        tree.listIds(pid, slot).filter((id) => {
          const b = before.get(id);
          const a = after.get(id);
          return (
            b && a && b.parent === pid && b.slot === slot && a.parent === pid && a.slot === slot
          );
        });
      const now = stayed(after);
      if (now.length === 0) continue;
      const keep = unmoved(stayed(before), now);
      for (const id of now) if (!keep.has(id)) moved.add(id);
    }
  }
  return moved;
}

// ---------- options ----------

interface Options {
  ids: string[];
  byId: Map<string, Obj>;
}
function optionsOf(list: unknown): Options {
  const out: Options = { ids: [], byId: new Map() };
  for (const o of Array.isArray(list) ? list : []) {
    if (isPlain(o) && typeof o.id === 'string' && !out.byId.has(o.id)) {
      out.ids.push(o.id);
      out.byId.set(o.id, o);
    }
  }
  return out;
}
function movedOptions(before: Options, after: Options): Set<string> {
  const shared = (o: Options, other: Options) => o.ids.filter((id) => other.byId.has(id));
  const now = shared(after, before);
  const keep = unmoved(shared(before, after), now);
  return new Set(now.filter((id) => !keep.has(id)));
}
const optionAfter = (o: Options, id: string): string | null => {
  const i = o.ids.indexOf(id);
  return i > 0 ? (o.ids[i - 1] as string) : null;
};

// ---------- the units a patch touches ----------

type NodePart =
  | 'exist'
  | 'place'
  | 'type'
  | 'settings'
  | 'setting'
  | 'on'
  | 'visibleWhen'
  | 'roles';
type Unit =
  | { type: 'path'; name: string }
  | { type: 'node'; name: string; id: string; part: NodePart; key?: string; add?: boolean }
  | { type: 'option'; name: string; id: string; part: 'exist' | 'label' | 'place'; key?: string };

const nodeUnit = (id: string, part: NodePart, key?: string, add?: boolean): Unit => ({
  type: 'node',
  name:
    part === 'exist'
      ? `node:${id}`
      : key === undefined
        ? `node:${id}/${part}`
        : `node:${id}/${part === 'setting' ? 'settings' : part}/${key}`,
  id,
  part,
  ...(key === undefined ? {} : { key }),
  ...(add === undefined ? {} : { add }),
});
const optionUnit = (id: string, part: 'exist' | 'label' | 'place', key?: string): Unit => ({
  type: 'option',
  name:
    part === 'exist'
      ? `option:${id}`
      : key === undefined
        ? `option:${id}/${part}`
        : `option:${id}/label/${key}`,
  id,
  part,
  ...(key === undefined ? {} : { key }),
});

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

/** The units of one node patch other than its existence and place. */
function changeUnits(id: string, np: Obj): Unit[] {
  const out: Unit[] = [];
  if (np.type !== undefined) out.push(nodeUnit(id, 'type'));
  const s = np.settings;
  if (isPlain(s)) {
    if (Object.hasOwn(s, 'all')) out.push(nodeUnit(id, 'settings'));
    else
      for (const k of keysOf(s.set, Object.fromEntries(strings(s.unset).map((x) => [x, 1])))) {
        out.push(nodeUnit(id, 'setting', k));
      }
  }
  const on = np.on;
  if (isPlain(on)) {
    for (const ev of keysOf(on.set, Object.fromEntries(strings(on.unset).map((x) => [x, 1])))) {
      out.push(nodeUnit(id, 'on', ev));
    }
  }
  if (np.visibleWhen !== undefined) out.push(nodeUnit(id, 'visibleWhen'));
  if (np.roles !== undefined) out.push(nodeUnit(id, 'roles'));
  return out;
}

/** Every unit a patch touches, each once, by name. */
function unitsOf(patch: Obj): Unit[] {
  const out = new Map<string, Unit>();
  const add = (u: Unit) => {
    if (!out.has(u.name)) out.set(u.name, u);
  };
  for (const p of strings(patch.unset)) add({ type: 'path', name: p });
  if (isPlain(patch.set)) for (const p of Object.keys(patch.set)) add({ type: 'path', name: p });
  if (isPlain(patch.nodes)) {
    for (const [id, np] of Object.entries(patch.nodes)) {
      if (np === null) add(nodeUnit(id, 'exist', undefined, false));
      if (!isPlain(np)) continue;
      if (isPlain(np.add)) add(nodeUnit(id, 'exist', undefined, true));
      else if (np.place !== undefined) add(nodeUnit(id, 'place'));
      for (const u of changeUnits(id, np)) add(u);
    }
  }
  if (isPlain(patch.options)) {
    for (const [id, op] of Object.entries(patch.options)) {
      if (op === null) add(optionUnit(id, 'exist'));
      if (!isPlain(op)) continue;
      if (op.add === true) add(optionUnit(id, 'exist'));
      else {
        if (op.place !== undefined) add(optionUnit(id, 'place'));
        for (const lang of keysOf(op.label)) add(optionUnit(id, 'label', lang));
      }
    }
  }
  return [...out.values()].sort((a, b) => byCodeUnit(a.name, b.name));
}

// ---------- applyPatch ----------

type Skip = (unit: string) => void;

function applyPaths(kind: ObjectKind, body: Obj, patch: Obj, skip: Skip): void {
  const ops: { path: string; value: unknown }[] = [];
  for (const path of strings(patch.unset)) ops.push({ path, value: undefined });
  if (isPlain(patch.set)) {
    for (const [path, value] of Object.entries(patch.set)) ops.push({ path, value });
  }
  ops.sort(
    (a, b) =>
      byDepthThenPath(a.path, b.path) ||
      (a.value === undefined ? 0 : 1) - (b.value === undefined ? 0 : 1),
  );
  for (const { path, value } of ops) {
    const ref = parsePath(kind, path, false);
    if (!ref || !setPath(body, ref, value)) skip(path);
  }
}

/** The changes of a node patch to a node that is there (3.2, "changes"). */
function changeNode(id: string, node: Obj, np: Obj, skip: Skip): void {
  if (np.type !== undefined) write(node, 'type', np.type);
  const s = np.settings;
  if (isPlain(s)) {
    if (Object.hasOwn(s, 'all')) {
      write(node, 'v', s.v);
      write(node, 'settings', s.all);
    } else {
      const set = isPlain(s.set) ? s.set : {};
      const unset = strings(s.unset);
      const settings = own(node, 'settings');
      if (!same(own(node, 'v'), s.v) || !isPlain(settings)) {
        for (const k of keysOf(set, Object.fromEntries(unset.map((x) => [x, 1])))) {
          skip(`node:${id}/settings/${k}`);
        }
      } else {
        for (const k of unset) delete settings[k];
        for (const [k, v] of Object.entries(set)) put(settings, k, clone(v));
      }
    }
  }
  const on = np.on;
  if (isPlain(on)) {
    const set = isPlain(on.set) ? on.set : {};
    const unset = strings(on.unset);
    let box = own(node, 'on');
    if (box !== undefined && !isPlain(box)) {
      for (const ev of keysOf(set, Object.fromEntries(unset.map((x) => [x, 1])))) {
        skip(`node:${id}/on/${ev}`);
      }
    } else {
      let removed = false;
      if (isPlain(box)) {
        for (const ev of unset) {
          if (Object.hasOwn(box, ev)) {
            delete box[ev];
            removed = true;
          }
        }
      }
      if (Object.keys(set).length > 0 && !isPlain(box)) {
        box = {};
        put(node, 'on', box);
      }
      if (isPlain(box)) {
        for (const [ev, action] of Object.entries(set)) put(box, ev, clone(action));
        if (removed && Object.keys(box).length === 0) delete node.on;
      }
    }
  }
  if (np.visibleWhen !== undefined) write(node, 'visibleWhen', np.visibleWhen ?? undefined);
  if (np.roles !== undefined) write(node, 'roles', np.roles ?? undefined);
}

interface Place {
  parent: string;
  slot: string | undefined;
  after: string | null;
}
function placeIn(np: unknown): Place | null {
  const p = own(np, 'place');
  if (!isPlain(p) || typeof p.parent !== 'string') return null;
  if (p.slot !== undefined && typeof p.slot !== 'string') return null;
  if (p.after !== null && typeof p.after !== 'string') return null;
  return { parent: p.parent, slot: p.slot as string | undefined, after: p.after as string | null };
}

/** 3.2: remove, change, detach every placed node, then insert the placed nodes in passes. */
function applyNodes(body: Obj, nodes: Obj, skip: Skip): void {
  const tree = new Tree(own(body, 'root'));
  const ids = Object.keys(nodes).sort(byCodeUnit);
  const added = (id: string) => isPlain(own(nodes[id], 'add'));
  const placeUnit = (id: string) => (added(id) ? `node:${id}` : `node:${id}/place`);
  if (tree.rootId === null) {
    for (const u of unitsOf({ nodes })) skip(u.name);
    return;
  }
  // A placed node is detached first: what it holds goes with it, not with a removed ancestor.
  for (const id of ids) {
    if (own(nodes[id], 'place') === undefined || !tree.has(id)) continue;
    if (id === tree.rootId) skip(placeUnit(id));
    else tree.detach(id);
  }
  for (const id of ids) {
    if (nodes[id] !== null) continue;
    if (id === tree.rootId) skip(`node:${id}`);
    else tree.remove(id);
  }
  for (const id of ids) {
    const np = nodes[id];
    if (!isPlain(np)) continue;
    if (isPlain(np.add)) {
      const there = tree.get(id);
      if (there) replaceOwn(there.node, np.add);
      else tree.create(id, np.add);
    }
    const entry = tree.get(id);
    if (!entry) {
      for (const u of changeUnits(id, np)) skip(u.name);
      if (np.place !== undefined) skip(placeUnit(id));
      continue;
    }
    changeNode(id, entry.node, np, skip);
  }
  const waiting = new Map<string, Place>();
  for (const id of ids) {
    if (id === tree.rootId || !tree.has(id) || !tree.get(id)?.floating) continue;
    const place = placeIn(nodes[id]);
    if (place) waiting.set(id, place);
    else skip(placeUnit(id));
  }
  while (waiting.size > 0) {
    let progress = false;
    for (const [id, { parent, slot, after }] of [...waiting]) {
      if (!tree.attached(parent)) continue;
      if (after !== null && !tree.inList(after, parent, slot)) continue;
      waiting.delete(id);
      progress = true;
      if (!tree.insert(id, parent, slot, after)) skip(placeUnit(id));
    }
    if (progress) continue;
    // No pass makes progress: what can never find its sibling goes to the end of its parent.
    const ready = [...waiting].filter(([, p]) => tree.attached(p.parent));
    if (ready.length === 0) break;
    const lost = ready.filter(([, p]) => p.after === null || !waiting.has(p.after));
    for (const [id, { parent, slot }] of lost.length > 0 ? lost : ready) {
      waiting.delete(id);
      skip(placeUnit(id));
      tree.insert(id, parent, slot, undefined);
    }
  }
  for (const id of waiting.keys()) skip(placeUnit(id));
}

/** The same order for options: one list, which is always there to be placed in. */
function applyOptions(body: Obj, options: Obj, skip: Skip): void {
  const ids = Object.keys(options).sort(byCodeUnit);
  const found = own(body, 'options');
  if (found !== undefined && !Array.isArray(found)) {
    for (const u of unitsOf({ options })) skip(u.name);
    return;
  }
  let list = found as unknown[] | undefined;
  const items = optionsOf(list).byId;
  const floating = new Set<string>();
  const takeOut = (id: string) => {
    const i = list ? list.indexOf(items.get(id)) : -1;
    if (list && i >= 0) list.splice(i, 1);
  };
  const placeUnit = (id: string) =>
    own(options[id], 'add') === true ? `option:${id}` : `option:${id}/place`;
  for (const id of ids) {
    if (own(options[id], 'place') === undefined || !items.has(id)) continue;
    takeOut(id);
    floating.add(id);
  }
  for (const id of ids) {
    if (options[id] !== null || !items.has(id)) continue;
    takeOut(id);
    items.delete(id);
  }
  for (const id of ids) {
    const op = options[id];
    if (!isPlain(op)) continue;
    if (op.add === true) {
      const label: Obj = {};
      for (const [lang, text] of Object.entries(isPlain(op.label) ? op.label : {})) {
        if (typeof text === 'string') put(label, lang, text);
      }
      const there = items.get(id);
      if (there) put(there, 'label', label);
      else {
        items.set(id, { id, label });
        floating.add(id);
      }
    } else if (isPlain(op.label)) {
      const option = items.get(id);
      let label = own(option, 'label');
      if (option && label === undefined) {
        label = {};
        put(option, 'label', label);
      }
      for (const [lang, text] of Object.entries(op.label)) {
        if (!isPlain(label) || (text !== null && typeof text !== 'string')) {
          skip(`option:${id}/label/${lang}`);
        } else write(label, lang, text ?? undefined);
      }
    }
    if (!items.has(id) && op.place !== undefined) skip(placeUnit(id));
  }
  const waiting = new Map<string, string | null>();
  for (const id of ids) {
    if (!floating.has(id) || !items.has(id)) continue;
    const place = own(options[id], 'place');
    const after = own(place, 'after');
    if (after === null || typeof after === 'string') waiting.set(id, after);
    else skip(placeUnit(id));
  }
  const insert = (id: string, at: number) => {
    if (!list) {
      list = [];
      put(body, 'options', list);
    }
    list.splice(at, 0, items.get(id));
    floating.delete(id);
  };
  while (waiting.size > 0) {
    let progress = false;
    for (const [id, after] of [...waiting]) {
      const i =
        after === null ? -1 : list && !floating.has(after) ? list.indexOf(items.get(after)) : -2;
      if (i === -2 || (after !== null && i < 0)) continue;
      waiting.delete(id);
      progress = true;
      insert(id, i + 1);
    }
    if (progress) continue;
    const all = [...waiting];
    const lost = all.filter(([, after]) => after === null || !waiting.has(after));
    for (const [id] of lost.length > 0 ? lost : all) {
      waiting.delete(id);
      skip(placeUnit(id));
      insert(id, list ? list.length : 0);
    }
  }
}

/**
 * Applies a patch to a body (3.2). Total: whatever the base, it returns a body and the units
 * that could not be applied (a node or option that is not there, a sibling or parent that is
 * missing, settings written for another `v`); never throws on a patch that passes `isObjectPatch`.
 */
export function applyPatch<K extends ObjectKind>(
  kind: K,
  base: ObjectBodies[K],
  patch: ObjectPatch | null,
): { body: ObjectBodies[K]; skipped: string[] } {
  const body = clone(base) as unknown;
  if (!isPlain(patch)) return { body: body as ObjectBodies[K], skipped: [] };
  const skipped = new Set<string>();
  const skip: Skip = (unit) => skipped.add(unit);
  const p = patch as Obj;
  if (!isPlain(body)) {
    for (const u of unitsOf(p)) skip(u.name);
  } else {
    applyPaths(kind, body, p, skip);
    if (isPlain(p.nodes)) {
      if (kind === 'page') applyNodes(body, p.nodes, skip);
      else for (const u of unitsOf({ nodes: p.nodes })) skip(u.name);
    }
    if (isPlain(p.options)) {
      if (kind === 'field') applyOptions(body, p.options, skip);
      else for (const u of unitsOf({ options: p.options })) skip(u.name);
    }
  }
  return { body: body as ObjectBodies[K], skipped: [...skipped].sort(byCodeUnit) };
}

// ---------- diffBody ----------

/** A patch being written. */
class Draft {
  set: Obj = {};
  unset = new Set<string>();
  nodes: Obj = {};
  options: Obj = {};

  path(path: string, value: unknown): void {
    if (value === undefined) {
      delete this.set[path];
      this.unset.add(path);
    } else {
      this.unset.delete(path);
      put(this.set, path, clone(value));
    }
  }
  /** Drops the paths at or under `path`. */
  dropUnder(path: string): void {
    const under = (p: string) => p === path || p.startsWith(`${path}/`);
    for (const p of Object.keys(this.set)) if (under(p)) delete this.set[p];
    for (const p of [...this.unset]) if (under(p)) this.unset.delete(p);
  }
  patch(): ObjectPatch {
    const out: ObjectPatch = {};
    if (Object.keys(this.set).length > 0) out.set = clone(this.set) as ObjectPatch['set'];
    if (this.unset.size > 0) out.unset = [...this.unset].sort(byCodeUnit);
    if (Object.keys(this.nodes).length > 0) out.nodes = clone(this.nodes) as ObjectPatch['nodes'];
    if (Object.keys(this.options).length > 0) {
      out.options = clone(this.options) as ObjectPatch['options'];
    }
    return out;
  }
}

const plainOrAbsent = (v: unknown): boolean => v === undefined || isPlain(v);

function diffRules(before: unknown, after: unknown, out: Draft): void {
  for (const typeId of keysOf(before, after)) {
    const b = own(before, typeId);
    const a = own(after, typeId);
    if (same(b, a)) continue;
    if (!isPlain(b) || !isPlain(a)) {
      out.path(`/rules/${typeId}`, a);
      continue;
    }
    let whole = false;
    const parts: [string, unknown][] = [];
    for (const key of keysOf(b, a)) {
      const x = own(b, key);
      const y = own(a, key);
      if (same(x, y)) continue;
      if (RULE_UNITS.includes(key)) parts.push([`/rules/${typeId}/${key}`, y]);
      else if (key === 'fields' && plainOrAbsent(x) && plainOrAbsent(y)) {
        for (const fieldId of keysOf(x, y)) {
          if (!same(own(x, fieldId), own(y, fieldId))) {
            parts.push([`/rules/${typeId}/fields/${fieldId}`, own(y, fieldId)]);
          }
        }
      } else whole = true;
    }
    if (whole) out.path(`/rules/${typeId}`, a);
    else for (const [path, value] of parts) out.path(path, value);
  }
}

function diffOptions(before: unknown, after: unknown, out: Draft): void {
  const b = optionsOf(before);
  const a = optionsOf(after);
  const moved = movedOptions(b, a);
  for (const id of a.ids) {
    const ao = a.byId.get(id) as Obj;
    const bo = b.byId.get(id);
    const after = optionAfter(a, id);
    if (!bo) {
      put(out.options, id, { add: true, label: clone(own(ao, 'label') ?? {}), place: { after } });
      continue;
    }
    const op: Obj = {};
    const bl = own(bo, 'label');
    const al = own(ao, 'label');
    if (!same(bl, al)) {
      const label: Obj = {};
      for (const lang of keysOf(bl, al)) {
        if (!same(own(bl, lang), own(al, lang))) put(label, lang, clone(own(al, lang)) ?? null);
      }
      if (Object.keys(label).length > 0) op.label = label;
    }
    if (moved.has(id)) op.place = { after };
    if (Object.keys(op).length > 0) put(out.options, id, op);
  }
  for (const id of b.ids) if (!a.byId.has(id)) put(out.options, id, null);
}

/** The changes of one node that is in both trees. */
function nodeChanges(before: Obj, after: Obj): Obj {
  const np: Obj = {};
  const type = own(after, 'type');
  if (!same(own(before, 'type'), type) && type !== undefined) np.type = clone(type);
  const [bv, av] = [own(before, 'v'), own(after, 'v')];
  const [bs, as] = [own(before, 'settings'), own(after, 'settings')];
  if (!same(bv, av) || !isPlain(bs) || !isPlain(as)) {
    if (!same(bv, av) || !same(bs, as)) np.settings = { v: clone(av), all: clone(as) };
  } else {
    const set: Obj = {};
    const unset: string[] = [];
    for (const k of keysOf(bs, as)) {
      const v = own(as, k);
      if (same(own(bs, k), v)) continue;
      if (v === undefined) unset.push(k);
      else put(set, k, clone(v));
    }
    if (Object.keys(set).length > 0 || unset.length > 0) {
      np.settings = {
        v: av,
        ...(Object.keys(set).length > 0 ? { set } : {}),
        ...(unset.length > 0 ? { unset } : {}),
      };
    }
  }
  const [bo, ao] = [own(before, 'on'), own(after, 'on')];
  if (!same(bo, ao) && plainOrAbsent(bo) && plainOrAbsent(ao)) {
    const set: Obj = {};
    const unset: string[] = [];
    for (const ev of keysOf(bo, ao)) {
      const action = own(ao, ev);
      if (same(own(bo, ev), action)) continue;
      if (action === undefined) unset.push(ev);
      else put(set, ev, clone(action));
    }
    if (Object.keys(set).length > 0 || unset.length > 0) {
      np.on = {
        ...(Object.keys(set).length > 0 ? { set } : {}),
        ...(unset.length > 0 ? { unset } : {}),
      };
    }
  }
  for (const k of ['visibleWhen', 'roles'] as const) {
    const v = own(after, k);
    if (!same(own(before, k), v)) np[k] = v === undefined ? null : clone(v);
  }
  return np;
}

function diffTree(before: Obj, after: Obj, out: Draft): void {
  const b = new Tree(before);
  const a = new Tree(after);
  const moved = movedNodes(b, a);
  for (const id of a.order) {
    const an = (a.get(id) as Entry).node;
    const bn = b.get(id)?.node;
    if (!bn) {
      put(out.nodes, id, { add: addOf(an), place: a.placeOf(id) });
      continue;
    }
    const np = nodeChanges(bn, an);
    if (moved.has(id)) np.place = a.placeOf(id);
    if (Object.keys(np).length > 0) put(out.nodes, id, np);
  }
  for (const id of b.order) {
    const parent = (b.get(id) as Entry).parent;
    if (!a.has(id) && parent !== null && a.has(parent)) put(out.nodes, id, null);
  }
}

/** The steps of a list by id, when every step has an id of its own (a lower-case UUID). */
function stepsById(list: unknown): Map<string, Obj> | null {
  if (!Array.isArray(list)) return null;
  const byId = new Map<string, Obj>();
  for (const step of list) {
    const id = own(step, 'id');
    if (!isPlain(step) || typeof id !== 'string' || !ID_PATTERN.test(id) || byId.has(id)) {
      return null;
    }
    byId.set(id, step);
  }
  return byId;
}

/** A step added or changed is written whole, a step removed is unset; the order is left to `diffBody`. */
function diffSteps(before: Obj[], after: Obj[], out: Draft): void {
  const b = stepsById(before) as Map<string, Obj>;
  const a = stepsById(after) as Map<string, Obj>;
  for (const [id, step] of a) if (!same(b.get(id), step)) out.path(`/steps/${id}`, step);
  for (const id of b.keys()) if (!a.has(id)) out.path(`/steps/${id}`, undefined);
}

function diffMember(kind: ObjectKind, member: string, before: Obj, after: Obj, out: Draft): void {
  const b = own(before, member);
  const a = own(after, member);
  if (same(b, a)) return;
  switch (memberOf(kind, member)) {
    case 'text':
    case 'grants':
    case 'colors':
      if (plainOrAbsent(b) && plainOrAbsent(a)) {
        for (const k of keysOf(b, a)) {
          if (!same(own(b, k), own(a, k))) out.path(`/${member}/${k}`, own(a, k));
        }
        return;
      }
      break;
    case 'rules':
      if (plainOrAbsent(b) && plainOrAbsent(a)) {
        diffRules(b, a, out);
        return;
      }
      break;
    case 'options':
      if ((b === undefined || Array.isArray(b)) && (a === undefined || Array.isArray(a))) {
        diffOptions(b, a, out);
        return;
      }
      break;
    case 'root':
      if (isPlain(b) && isPlain(a) && typeof b.id === 'string' && b.id === a.id) {
        diffTree(b, a, out);
        return;
      }
      break;
    case 'steps':
      if (stepsById(b) && stepsById(a)) {
        diffSteps(b as Obj[], a as Obj[], out);
        return;
      }
      break;
    default:
      break;
  }
  out.path(`/${member}`, a);
}

/**
 * The patch that turns `base` into `edited` (3.2): only the units that differ; null when there
 * is no difference. `applyPatch(kind, base, patch).body` deep-equals `edited`.
 */
export function diffBody<K extends ObjectKind>(
  kind: K,
  base: ObjectBodies[K],
  edited: ObjectBodies[K],
): ObjectPatch | null {
  const before: Obj = isPlain(base) ? base : {};
  const after: Obj = isPlain(edited) ? edited : {};
  const out = new Draft();
  const members = keysOf(before, after);
  for (const m of members) diffMember(kind, m, before, after, out);
  let patch = out.patch();
  const applied = applyPatch(kind, before as unknown as ObjectBodies[K], patch)
    .body as unknown as Obj;
  if (!same(applied, after)) {
    // A difference the units cannot say: the smallest member that can say it, whole.
    for (const m of members) {
      const got = own(applied, m);
      const want = own(after, m);
      if (same(got, want)) continue;
      const rule = memberOf(kind, m);
      if (rule === 'root') out.nodes = {};
      if (rule === 'options') out.options = {};
      if (rule === 'rules' && isPlain(got) && isPlain(want)) {
        for (const typeId of keysOf(got, want)) {
          if (same(own(got, typeId), own(want, typeId))) continue;
          out.dropUnder(`/rules/${typeId}`);
          out.path(`/rules/${typeId}`, own(want, typeId));
        }
        continue;
      }
      out.dropUnder(`/${m}`);
      out.path(`/${m}`, want);
    }
    patch = out.patch();
  }
  return Object.keys(patch).length === 0 ? null : patch;
}

// ---------- rebasePatch ----------

interface Judged {
  unit: Unit;
  status: MergeStatus;
  take: MergeTake;
  setBack?: true;
  base?: unknown;
  template?: unknown;
  tenant?: unknown;
}

/** The three bodies of a rebase, read once. */
class Bodies {
  readonly trees: { from: Tree; to: Tree; tenant: Tree };
  readonly options: { from: Options; to: Options; tenant: Options };
  /** Nodes and options the template moved. */
  readonly movedNodes: Set<string>;
  readonly movedOptions: Set<string>;

  constructor(
    readonly kind: ObjectKind,
    readonly from: Obj,
    readonly to: Obj,
    readonly tenant: Obj,
  ) {
    const page = kind === 'page';
    this.trees = {
      from: new Tree(page ? own(from, 'root') : null),
      to: new Tree(page ? own(to, 'root') : null),
      tenant: new Tree(page ? own(tenant, 'root') : null),
    };
    const field = kind === 'field';
    this.options = {
      from: optionsOf(field ? own(from, 'options') : null),
      to: optionsOf(field ? own(to, 'options') : null),
      tenant: optionsOf(field ? own(tenant, 'options') : null),
    };
    this.movedNodes = movedNodes(this.trees.from, this.trees.to);
    this.movedOptions = movedOptions(this.options.from, this.options.to);
  }

  /** The value of a unit in one of the three bodies; undefined where it does not exist. */
  value(which: 'from' | 'to' | 'tenant', unit: Unit): unknown {
    if (unit.type === 'path') {
      const ref = parsePath(this.kind, unit.name, false);
      return ref ? getPath(this[which], ref) : undefined;
    }
    if (unit.type === 'option') {
      const options = this.options[which];
      const option = options.byId.get(unit.id);
      if (!option) return undefined;
      if (unit.part === 'exist') return option;
      if (unit.part === 'place') return { after: optionAfter(options, unit.id) };
      return own(own(option, 'label'), unit.key ?? '');
    }
    const tree = this.trees[which];
    const node = tree.get(unit.id)?.node;
    if (!node) return undefined;
    switch (unit.part) {
      case 'exist':
        return ownOf(node);
      case 'place':
        return tree.placeOf(unit.id);
      case 'settings':
        return { v: own(node, 'v'), settings: own(node, 'settings') };
      case 'setting':
        return own(own(node, 'settings'), unit.key ?? '');
      case 'on':
        return own(own(node, 'on'), unit.key ?? '');
      default:
        return own(node, unit.part);
    }
  }

  /** Whether the template removed the parent the tenant's body gives the node. */
  parentGone(id: string): boolean {
    const parent = this.trees.tenant.get(id)?.parent;
    return typeof parent === 'string' && this.trees.from.has(parent) && !this.trees.to.has(parent);
  }

  status(unit: Unit): MergeStatus {
    const changed = () => !same(this.value('from', unit), this.value('to', unit));
    if (unit.type === 'path') {
      const ref = parsePath(this.kind, unit.name, false);
      if (ref && (ref.at === 'ruleKey' || ref.at === 'ruleField')) {
        const rule = (body: Obj) => own(own(body, 'rules'), ref.typeId);
        if (isPlain(rule(this.from)) && !isPlain(rule(this.to))) return 'gone';
      }
      // A step the tenant changed that the template removed; a step both removed is `both`.
      if (
        ref?.at === 'step' &&
        this.value('tenant', unit) !== undefined &&
        this.value('from', unit) !== undefined &&
        this.value('to', unit) === undefined
      ) {
        return 'gone';
      }
      return changed() ? 'both' : 'tenant';
    }
    if (unit.type === 'option') {
      const { from, to } = this.options;
      const inTo = to.byId.has(unit.id);
      if (unit.part === 'exist') {
        if (this.options.tenant.byId.has(unit.id)) return inTo ? 'both' : 'tenant';
        return !inTo || changed() || this.movedOptions.has(unit.id) ? 'both' : 'tenant';
      }
      if (from.byId.has(unit.id) && !inTo) return 'gone';
      if (unit.part === 'place') return this.movedOptions.has(unit.id) ? 'both' : 'tenant';
      return changed() ? 'both' : 'tenant';
    }
    const { from, to } = this.trees;
    const inTo = to.has(unit.id);
    if (unit.part === 'exist') {
      if (unit.add) return inTo ? 'both' : this.parentGone(unit.id) ? 'gone' : 'tenant';
      return !inTo || changed() || this.movedNodes.has(unit.id) ? 'both' : 'tenant';
    }
    if (from.has(unit.id) && !inTo) return 'gone';
    if (unit.part === 'place') {
      if (this.parentGone(unit.id)) return 'gone';
      return this.movedNodes.has(unit.id) ? 'both' : 'tenant';
    }
    return changed() ? 'both' : 'tenant';
  }
}

/** Each unit of the patch with its status; settings keys of a node whose `v` changed become one. */
function judge(bodies: Bodies, units: Unit[]): Judged[] {
  const { from, to } = bodies.trees;
  const vChanged = (id: string) => {
    const f = from.get(id)?.node;
    const t = to.get(id)?.node;
    return !!f && !!t && !same(own(f, 'v'), own(t, 'v'));
  };
  const out = new Map<string, Judged>();
  for (const found of units) {
    let unit = found;
    let status: MergeStatus;
    if (unit.type === 'node' && unit.part === 'setting' && vChanged(unit.id)) {
      unit = nodeUnit(unit.id, 'settings');
      status = 'both';
    } else status = bodies.status(unit);
    if (out.has(unit.name)) continue;
    const judged: Judged = { unit, status, take: 'tenant' };
    for (const [member, which] of [
      ['base', 'from'],
      ['template', 'to'],
      ['tenant', 'tenant'],
    ] as const) {
      const v = bodies.value(which, unit);
      if (v !== undefined) judged[member] = clone(v);
    }
    out.set(unit.name, judged);
  }
  return [...out.values()].sort((a, b) => byCodeUnit(a.unit.name, b.unit.name));
}

const refuseChoices = (): ConfigFormatError =>
  new ConfigFormatError([{ path: 'choices', code: 'invalid_shape' }]);

function applyChoices(units: Judged[], choices: unknown): void {
  if (choices === undefined) return;
  if (!isPlain(choices)) throw refuseChoices();
  const byName = new Map(units.map((u) => [u.unit.name, u]));
  for (const [name, choice] of Object.entries(choices)) {
    const u = byName.get(name);
    if (!u) throw refuseChoices();
    if (choice === 'template' && (u.status === 'tenant' || u.status === 'both'))
      u.take = 'template';
    else if (choice === 'drop' && u.status === 'gone') u.take = 'drop';
    else throw refuseChoices();
  }
}

/** Sets one unit of a node to its value in the tenant's node. */
function takeNodeUnit(node: Obj, unit: Unit, mine: Obj): void {
  if (unit.type !== 'node') return;
  const key = unit.key ?? '';
  switch (unit.part) {
    case 'type':
    case 'visibleWhen':
    case 'roles':
      write(node, unit.part, own(mine, unit.part));
      return;
    case 'settings':
      write(node, 'v', own(mine, 'v'));
      write(node, 'settings', own(mine, 'settings'));
      return;
    case 'setting':
      writeIn(node, 'settings', key, own(own(mine, 'settings'), key), false);
      return;
    case 'on':
      writeIn(node, 'on', key, own(own(mine, 'on'), key), true);
      return;
    default:
      return;
  }
}

/** The tenant's nodes in the merged tree (3.4); of `units` those that take the tenant's value. */
function mergeNodes(bodies: Bodies, merged: Obj, units: Judged[]): void {
  const kept = units.filter((u) => u.take === 'tenant');
  const { from, to, tenant } = bodies.trees;
  const tree = new Tree(own(merged, 'root'));
  const rootId = tree.rootId;
  if (rootId === null) return;
  const byNode = new Map<string, Unit[]>();
  for (const { unit } of kept) {
    if (unit.type === 'node') byNode.set(unit.id, [...(byNode.get(unit.id) ?? []), unit]);
  }
  const mineOf = (id: string) => tenant.get(id)?.node;
  // The tenant's values on nodes the template kept.
  for (const [id, units] of byNode) {
    const node = tree.get(id)?.node;
    const mine = mineOf(id);
    if (!node || !mine) continue;
    for (const u of units) {
      if (u.type === 'node' && u.part === 'exist' && u.add) replaceOwn(node, addOf(mine));
      else takeNodeUnit(node, u, mine);
    }
  }
  // Removed by the template, changed by the tenant: added again, with what it held under it.
  const again = new Set<string>();
  for (const [id, units] of byNode) {
    if (
      from.has(id) &&
      !to.has(id) &&
      tenant.has(id) &&
      units.some((u) => u.type === 'node' && u.part !== 'exist')
    ) {
      again.add(id);
    }
  }
  const walk = [...again];
  while (walk.length > 0) {
    for (const child of tenant.childIds(walk.pop() as string)) {
      if (from.has(child) && !to.has(child) && !again.has(child)) {
        again.add(child);
        walk.push(child);
      }
    }
  }
  const toPlace = new Set<string>(again);
  for (const id of again) {
    const node = ownOf((from.get(id) as Entry).node);
    const mine = mineOf(id) as Obj;
    for (const u of byNode.get(id) ?? []) takeNodeUnit(node, u, mine);
    // Without `roles` or `visibleWhen` a node is there for everyone: one that comes back never
    // loses the tenant's, not even when staff dropped that unit.
    for (const part of ['roles', 'visibleWhen'] as const) {
      const limit = own(mine, part);
      if (limit !== undefined) write(node, part, limit);
    }
    tree.create(id, node);
  }
  for (const [id, units] of byNode) {
    const mine = mineOf(id);
    if (!mine || id === rootId) continue;
    for (const u of units) {
      if (u.type !== 'node') continue;
      if (u.part === 'exist' && u.add) {
        if (!tree.has(id)) tree.create(id, addOf(mine));
        toPlace.add(id);
      }
      if (u.part === 'place' && tree.has(id)) toPlace.add(id);
    }
  }
  // What the tenant changed and the template moved under a node the tenant removed is not lost:
  // it goes where the tenant's body has it.
  for (const [id, units] of byNode) {
    if (!tree.has(id) || !units.some((u) => u.type === 'node' && u.part === 'exist' && !u.add)) {
      continue;
    }
    const walk = tree.childIds(id);
    while (walk.length > 0) {
      const at = walk.pop() as string;
      if (byNode.has(at) && tenant.has(at)) toPlace.add(at);
      else walk.push(...tree.childIds(at));
    }
  }
  for (const id of toPlace) tree.detach(id);
  for (const [id, units] of byNode) {
    const removed = units.some((u) => u.type === 'node' && u.part === 'exist' && !u.add);
    if (removed && id !== rootId && tree.has(id) && !toPlace.has(id)) tree.remove(id);
  }
  placeAsTenant(tree, tenant, toPlace);
}

/**
 * Puts the nodes of `toPlace` where the tenant's body has them, in the tenant's order: under the
 * same parent after the nearest earlier sibling that is there (first when none is); when the
 * parent is not there, at the end of the nearest ancestor that is (the root when none is).
 */
function placeAsTenant(tree: Tree, tenant: Tree, toPlace: Set<string>): void {
  const rootId = tree.rootId as string;
  const rank = new Map(tenant.order.map((id, i) => [id, i]));
  const byRank = (a: string, b: string) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0);
  const waiting = new Set(
    [...toPlace].filter((id) => tenant.has(id) && tree.has(id) && id !== rootId).sort(byRank),
  );
  const target = (id: string): { parent: string; slot: string | undefined; end: boolean } => {
    let parent = tenant.get(id)?.parent ?? null;
    let slot = tenant.get(id)?.slot;
    let end = false;
    while (parent !== null && !tree.has(parent)) {
      slot = tenant.get(parent)?.slot;
      parent = tenant.get(parent)?.parent ?? null;
      end = true;
    }
    return parent === null
      ? { parent: rootId, slot: tree.rootSlot(), end: true }
      : { parent, slot, end };
  };
  let rounds = 4 * (tenant.order.length + toPlace.size) + 8;
  while (waiting.size > 0 && rounds-- > 0) {
    let progress = false;
    for (const id of [...waiting]) {
      const { parent, slot, end } = target(id);
      if (!tree.attached(parent)) continue;
      let after: string | null | undefined;
      if (!end) {
        const mine = tenant.get(id) as Entry;
        const siblings = tenant.listIds(mine.parent as string, mine.slot);
        let wait = false;
        after = null;
        for (let j = siblings.indexOf(id) - 1; j >= 0; j--) {
          const z = siblings[j] as string;
          if (waiting.has(z)) {
            wait = true;
            break;
          }
          if (tree.inList(z, parent, slot)) {
            after = z;
            break;
          }
        }
        if (wait) continue;
      }
      waiting.delete(id);
      progress = true;
      tree.insert(id, parent, slot, after);
    }
    if (progress) continue;
    // The parent hangs under a node that waits (the template moved it there): it goes where the
    // tenant's body has it first.
    const first = [...waiting].sort(byRank)[0] as string;
    const { parent } = target(first);
    tree.detach(parent);
    waiting.add(parent);
    const sorted = [...waiting].sort(byRank);
    waiting.clear();
    for (const id of sorted) waiting.add(id);
  }
}

/** The tenant's options in the merged list (3.4). */
function mergeOptions(bodies: Bodies, merged: Obj, kept: Judged[]): void {
  const found = own(merged, 'options');
  if (found !== undefined && !Array.isArray(found)) return;
  let list = found as unknown[] | undefined;
  const { from, to, tenant } = bodies.options;
  const items = optionsOf(list).byId;
  const byOption = new Map<string, Unit[]>();
  for (const { unit } of kept) {
    if (unit.type === 'option') byOption.set(unit.id, [...(byOption.get(unit.id) ?? []), unit]);
  }
  const takeLabel = (option: Obj, units: Unit[], mine: Obj) => {
    for (const u of units) {
      if (u.type === 'option' && u.part === 'label') {
        writeIn(option, 'label', u.key ?? '', own(own(mine, 'label'), u.key ?? ''), false);
      }
    }
  };
  const takeOut = (id: string) => {
    const i = list ? list.indexOf(items.get(id)) : -1;
    if (list && i >= 0) list.splice(i, 1);
  };
  const toPlace = new Set<string>();
  for (const [id, units] of byOption) {
    const mine = tenant.byId.get(id);
    const option = items.get(id);
    const added =
      !!mine && !from.byId.has(id) && units.some((u) => u.type === 'option' && u.part === 'exist');
    if (added && mine) {
      if (option) put(option, 'label', clone(own(mine, 'label')));
      else items.set(id, clone(mine));
      toPlace.add(id);
    } else if (option && mine) {
      takeLabel(option, units, mine);
      if (units.some((u) => u.type === 'option' && u.part === 'place')) toPlace.add(id);
    } else if (option && units.some((u) => u.type === 'option' && u.part === 'exist')) {
      takeOut(id);
      items.delete(id);
    } else if (!option && mine && from.byId.has(id) && !to.byId.has(id)) {
      // Removed by the template, changed by the tenant: added again whole.
      const again = clone(from.byId.get(id) as Obj);
      takeLabel(again, units, mine);
      items.set(id, again);
      toPlace.add(id);
    }
  }
  for (const id of toPlace) takeOut(id);
  for (const id of tenant.ids) {
    if (!toPlace.has(id)) continue;
    if (!list) {
      list = [];
      put(merged, 'options', list);
    }
    let at = 0;
    for (let j = tenant.ids.indexOf(id) - 1; j >= 0; j--) {
      const i = list.indexOf(items.get(tenant.ids[j] as string));
      if (i >= 0) {
        at = i + 1;
        break;
      }
    }
    list.splice(at, 0, items.get(id));
  }
}

/**
 * The value a dropped unit of a type rule gets when the rule comes back for another unit: never
 * wider than the tenant's, whatever the tenant had. An absent action allows nothing. An absent
 * field entry is visible and editable, so a field is hidden. An absent tag restricts nothing, so
 * every tag the tenant's or else the template's rule named is hidden (a map that is not well
 * formed is kept: it gives nothing). An absent `export` is the role's `read`, so it is refused;
 * the other named actions allow nothing when absent.
 */
function narrowest(bodies: Bodies, ref: PathRef): unknown {
  if (ref.at === 'ruleField') return 'hidden';
  if (ref.at !== 'ruleKey') return undefined;
  if (ref.key === 'actions') return { [EXPORT_ACTION]: { allow: false } };
  if (ref.key !== 'tags') return undefined;
  const tags = getPath(bodies.tenant, ref) ?? getPath(bodies.from, ref);
  if (!isPlain(tags)) return clone(tags);
  const out: Obj = {};
  for (const [tag, access] of Object.entries(tags)) {
    put(out, tag, access === 'readonly' ? 'hidden' : clone(access));
  }
  return out;
}

// ---------- a merged role gives no more than both sides ----------

/** The unit of the role's own tag rules. */
const TAG_RULES = '/tagRules';

/** What one body of a role says about one type: its rule and the role's own tag rules. */
interface RoleSide {
  rule: unknown;
  tagRules: unknown;
}
const sideOf = (body: Obj, typeId: string): RoleSide => ({
  rule: getPath(body, { at: 'rule', typeId }),
  tagRules: own(body, 'tagRules'),
});

/** A tag map as the policy reads it: null when it is not well formed (the role then gives nothing). */
function tagMapOf(v: unknown): Obj | null {
  if (v === undefined) return {};
  return isPlain(v) && Object.values(v).every((x) => x === 'hidden' || x === 'readonly') ? v : null;
}
const levelOf = (access: unknown): number =>
  access === 'hidden' ? 2 : access === 'readonly' ? 1 : 0;

/** A side read once: the effective rule of each action, and how a field with a tag is marked. */
interface Rights {
  action(key: string): unknown;
  named: string[];
  fields: Obj;
  tag(key: string): number;
  tagKeys: string[];
}
/** Null when the side gives nothing for the type. */
function rightsOf(side: RoleSide): Rights | null {
  const { rule } = side;
  if (!isPlain(rule)) return null;
  const [tags, tagRules] = [tagMapOf(own(rule, 'tags')), tagMapOf(side.tagRules)];
  if (tags === null || tagRules === null) return null;
  const found = own(rule, 'actions');
  const actions =
    found === undefined
      ? {}
      : isPlain(found) && Object.keys(found).length <= NAMED_ACTIONS_MAX
        ? found
        : null;
  const fields = own(rule, 'fields');
  return {
    action: (key) => {
      if (RULE_ACTIONS.some((a) => a === key)) return own(rule, key);
      if (actions === null) return undefined;
      return key === EXPORT_ACTION && own(actions, key) === undefined
        ? own(rule, 'read')
        : own(actions, key);
    },
    named: [...new Set([EXPORT_ACTION, ...Object.keys(actions ?? {})])],
    fields: isPlain(fields) ? fields : {},
    tag: (key) => Math.max(levelOf(own(tags, key)), levelOf(own(tagRules, key))),
    tagKeys: keysOf(tags, tagRules),
  };
}

const allows = (rule: unknown): boolean => own(rule, 'allow') === true;
/** Whether `a` surely reaches no record `b` does not: it reaches none, `b` all, or they are equal. */
const within = (a: unknown, b: unknown): boolean =>
  !allows(a) ||
  (allows(b) && ((own(b, 'when') === undefined && own(b, 'via') === undefined) || same(a, b)));

/**
 * Whether `result` may give more for the type than every one of `sides` gives by itself: an action
 * on a record, or a field seen or written there. Units of a rule are merged one by one, but they
 * lean on each other: an update and a named action need `read`, an absent `export` is `read`, a
 * field is marked by its entry or by a tag. So each thing the result allows must be allowed by one
 * side with all it leans on. Which field carries which tag is not known here: a side covers a field
 * when it does for every choice of tags. In doubt the answer is true.
 */
function exceeds(result: RoleSide, sides: readonly RoleSide[]): boolean {
  if (sides.some((s) => same(s.rule, result.rule) && same(s.tagRules, result.tagRules))) {
    return false;
  }
  const got = rightsOf(result);
  if (got === null) return false;
  const by = sides.map(rightsOf).filter((r): r is Rights => r !== null);
  const read = got.action('read');
  const reads = allows(read);
  /** The sides that allow the action wherever the result does. */
  const covering = (key: string): Rights[] =>
    by.filter(
      (s) =>
        within(got.action(key), s.action(key)) &&
        (key === 'create' || within(read, s.action('read'))),
    );
  for (const key of new Set([...RULE_ACTIONS, ...got.named])) {
    if (!allows(got.action(key)) || (key !== 'create' && !reads)) continue;
    const covers = covering(key);
    if (covers.length === 0) return true;
    // `read` shows fields, `create` and `update` write them.
    const least = key === 'read' ? 2 : key === 'create' || key === 'update' ? 1 : 0;
    if (least === 0) continue;
    const marked = (fields: Obj, id: string) => levelOf(own(fields, id)) >= least;
    // The empty id stands for every field without an entry.
    for (const id of ['', ...keysOf(got.fields, ...covers.map((s) => s.fields))]) {
      if (marked(got.fields, id)) continue;
      const covered = covers.some(
        (s) =>
          !marked(s.fields, id) &&
          s.tagKeys.every((tag) => s.tag(tag) < least || got.tag(tag) >= least),
      );
      if (!covered) return true;
    }
  }
  return false;
}

/**
 * The rule of a merged role: for every type, field and action nobody has more than the tenant's
 * body or the template's gave. Where the units, taken one by one, may give more (`exceeds`), they
 * cannot be told apart: the tenant's rule of the type is kept whole, and the type's rule is a unit
 * of its own (status `both`), which staff see and may give to the template. When the role's tag
 * rules are what makes it more, those are the tenant's too. `units` is what the units say now;
 * a choice that could not be followed is taken back there and marked `setBack`. `whole`: the names
 * of such units staff gave to the template.
 */
function capRole(bodies: Bodies, merged: Obj, units: Judged[], whole: ReadonlySet<string>): void {
  const { to, tenant } = bodies;
  const rule = (typeId: string): PathRef => ({ at: 'rule', typeId });
  const unitOf = (typeId: string) => `/rules/${typeId}`;
  const types = keysOf(own(tenant, 'rules'), own(to, 'rules'));
  const ofType = (typeId: string) =>
    units.filter((u) => {
      const ref = u.unit.type === 'path' ? parsePath('role', u.unit.name, false) : null;
      return !!ref && 'typeId' in ref && ref.typeId === typeId;
    });
  /** The unit of that name, added when the patch does not touch it. */
  const unit = (name: string): Judged => {
    const found = units.find((u) => u.unit.name === name);
    if (found) return found;
    const added: Judged = { unit: { type: 'path', name }, status: 'both', take: 'tenant' };
    for (const [member, which] of [
      ['base', 'from'],
      ['template', 'to'],
      ['tenant', 'tenant'],
    ] as const) {
      const v = bodies.value(which, added.unit);
      if (v !== undefined) added[member] = clone(v);
    }
    units.push(added);
    return added;
  };
  const toTenant = (u: Judged) => {
    if (u.take !== 'tenant') u.setBack = true;
    u.take = 'tenant';
  };
  if (whole.has(TAG_RULES)) unit(TAG_RULES).take = 'template';
  for (const typeId of types) {
    if (!whole.has(unitOf(typeId))) continue;
    setPath(merged, rule(typeId), getPath(to, rule(typeId)));
    unit(unitOf(typeId));
    for (const u of ofType(typeId)) u.take = u.status === 'gone' ? 'drop' : 'template';
  }
  const before = clone(merged);
  const more = (typeId: string) =>
    exceeds(sideOf(merged, typeId), [sideOf(tenant, typeId), sideOf(to, typeId)]);
  /** The types whose rule becomes the tenant's; `tags`: those the role's tag rules make more. */
  const cap = () => {
    const kept: string[] = [];
    const tags: string[] = [];
    for (const typeId of types) {
      if (!more(typeId)) continue;
      // A rule the template removed is the tenant's already, or narrower: only the tags are left.
      if (isPlain(getPath(to, rule(typeId)))) {
        setPath(merged, rule(typeId), getPath(tenant, rule(typeId)));
        kept.push(typeId);
      }
      if (more(typeId)) tags.push(typeId);
    }
    return { kept, tags };
  };
  let { kept, tags } = cap();
  if (tags.length > 0) {
    // With the tenant's tag rules too, the tenant's rule is exactly what the tenant had, and one
    // the template removed is that or narrower. The types that
    // asked for it are units as well, so that staff can give rule and tag rules away together.
    const asked = tags;
    for (const typeId of types) {
      setPath(merged, rule(typeId), getPath(before, rule(typeId)));
    }
    write(merged, 'tagRules', own(tenant, 'tagRules'));
    ({ kept } = cap());
    toTenant(unit(TAG_RULES));
    for (const typeId of asked) unit(unitOf(typeId));
  }
  for (const typeId of kept) {
    unit(unitOf(typeId));
    for (const u of ofType(typeId)) toTenant(u);
  }
  // What is still not covered cannot be said by a rule: it gives nothing. No input is known that
  // gets here, and nobody proved that none does; this guard is the only thing between a later change
  // of `exceeds` or `narrowest` and a wider role.
  for (const typeId of types) if (more(typeId)) setPath(merged, rule(typeId), undefined);
  units.sort((a, b) => byCodeUnit(a.unit.name, b.unit.name));
}

/**
 * The choices without those for a whole rule (`/rules/<typeId>`) or the role's tag rules that the
 * patch does not touch as such; their names go into `whole`. `capRole` shows such a unit when the
 * others, with the choices made for them, cannot be told apart. The answer is taken for every type
 * a side has a rule for, shown before or not: other choices may have changed what is shown.
 */
function takeWhole(
  bodies: Bodies,
  units: Judged[],
  choices: MergeChoices | undefined,
  whole: Set<string>,
): MergeChoices | undefined {
  if (!isPlain(choices)) return choices;
  const named = new Set(units.map((u) => u.unit.name));
  const rest: MergeChoices = {};
  for (const [name, choice] of Object.entries(choices) as [string, 'template' | 'drop'][]) {
    const ref = parsePath('role', name, false);
    const may =
      !named.has(name) &&
      choice === 'template' &&
      (ref?.at === 'rule' || name === TAG_RULES) &&
      (['tenant', 'to'] as const).some(
        (which) => ref !== null && getPath(bodies[which], ref) !== undefined,
      );
    if (may) whole.add(name);
    else put(rest as Obj, name, choice);
  }
  return rest;
}

/**
 * Rewrites a patch written on `from` so that it applies to `to` (3.4). Every unit the patch
 * touches gets a status (`tenant`, `both`, `gone`), whose value it takes, and its values in
 * `from`, `to` and the tenant's body. Without choices nothing the tenant changed is lost.
 * A role gives no more than the tenant's body or the template's gave (`capRole`): where its units
 * cannot be told apart, the type's rule (or the role's `tagRules`) is a unit too.
 * Throws `ConfigFormatError` (`choices`, `invalid_shape`) for a choice that names no unit or that
 * the unit's status does not allow.
 */
export function rebasePatch<K extends ObjectKind>(
  kind: K,
  from: ObjectBodies[K],
  to: ObjectBodies[K],
  patch: ObjectPatch | null,
  choices?: MergeChoices,
): { patch: ObjectPatch | null; units: MergeUnit[] } {
  const before: Obj = isPlain(from) ? from : {};
  const after: Obj = isPlain(to) ? to : {};
  const p: Obj = isPlain(patch) ? patch : {};
  const tenant = applyPatch(kind, before as unknown as ObjectBodies[K], p as ObjectPatch)
    .body as unknown as Obj;
  const bodies = new Bodies(kind, before, after, isPlain(tenant) ? tenant : {});
  const units = judge(bodies, unitsOf(p));
  const whole = new Set<string>();
  if (kind === 'role') choices = takeWhole(bodies, units, choices, whole);
  applyChoices(units, choices);
  const kept = units.filter((u) => u.take === 'tenant');
  const merged = clone(after);
  // Paths; a rule the template removed is added again whole, with the tenant's changes.
  const again = new Map<string, Obj>();
  for (const { unit, status } of [...kept].sort((a, b) =>
    byDepthThenPath(a.unit.name, b.unit.name),
  )) {
    if (unit.type !== 'path') continue;
    const ref = parsePath(kind, unit.name, false);
    if (!ref) continue;
    if (status === 'gone' && (ref.at === 'ruleKey' || ref.at === 'ruleField')) {
      const holder = again.get(ref.typeId) ?? {
        rules: { [ref.typeId]: clone(getPath(before, { at: 'rule', typeId: ref.typeId })) },
      };
      setPath(holder, ref, getPath(bodies.tenant, ref));
      again.set(ref.typeId, holder);
    } else setPath(merged, ref, getPath(bodies.tenant, ref));
  }
  // A unit of such a rule that staff dropped goes with the template's removal. The rule stands for
  // the other units, so the dropped one gets the narrowest value there is: neither its old value
  // nor its absence, which for a field, a tag and the export means "allowed".
  for (const { unit, take } of units) {
    if (take !== 'drop' || unit.type !== 'path') continue;
    const ref = parsePath(kind, unit.name, false);
    const holder = ref && (ref.at === 'ruleKey' || ref.at === 'ruleField') && again.get(ref.typeId);
    if (ref && holder) setPath(holder, ref, narrowest(bodies, ref));
  }
  for (const [typeId, holder] of again) {
    setPath(merged, { at: 'rule', typeId }, getPath(holder, { at: 'rule', typeId }));
  }
  if (kind === 'role') capRole(bodies, merged, units, whole);
  if (kind === 'page') mergeNodes(bodies, merged, units);
  if (kind === 'field') mergeOptions(bodies, merged, kept);
  return {
    patch: diffBody(
      kind,
      after as unknown as ObjectBodies[K],
      merged as unknown as ObjectBodies[K],
    ),
    units: units.map(({ unit, status, take, setBack, base, template, tenant: mine }) => ({
      unit: unit.name,
      status,
      take,
      ...(setBack ? { setBack } : {}),
      ...(base === undefined ? {} : { base: base as MergeUnit['base'] }),
      ...(template === undefined ? {} : { template: template as MergeUnit['template'] }),
      ...(mine === undefined ? {} : { tenant: mine as MergeUnit['tenant'] }),
    })),
  };
}

// ---------- materialize ----------

/**
 * The tenant document with every patch entry as `{ id, kind, key, rev, base, body }`: the patch
 * applied to the live object of the layers below. A patch entry with no live object of its kind
 * below, and every other entry, is kept as it is.
 */
export function materialize(layers: readonly ConfigLayer[], doc: unknown): ConfigDoc {
  if (doc === undefined || doc === null)
    return { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] };
  const below = new Map<string, LiveObject>();
  for (const layer of layers) {
    for (const entry of parseConfigDoc(layer.doc).objects) {
      if (entry.removed === true) below.delete(entry.id);
      else below.set(entry.id, entry);
    }
  }
  const read = migrateConfigDoc(doc) as unknown as Obj;
  const objects = Array.isArray(read.objects) ? read.objects : [];
  return {
    schemaVersion: read.schemaVersion as number,
    objects: objects.map((entry): ConfigObject => {
      const isPatch =
        isPlain(entry) &&
        Object.hasOwn(entry, 'patch') &&
        !Object.hasOwn(entry, 'body') &&
        entry.removed === undefined;
      const live = isPatch && typeof entry.id === 'string' ? below.get(entry.id) : undefined;
      if (!isPatch || !live || live.kind !== entry.kind) return clone(entry) as ConfigObject;
      const body = applyPatch(live.kind, live.body, entry.patch as ObjectPatch).body;
      return {
        id: entry.id,
        kind: entry.kind,
        key: entry.key,
        rev: entry.rev,
        ...(entry.base === undefined ? {} : { base: clone(entry.base) }),
        body,
      } as ConfigObject;
    }),
  };
}

// ---------- isObjectPatch ----------

const onlyKeys = (o: Obj, keys: readonly string[]): boolean =>
  Object.keys(o).every((k) => keys.includes(k));
const isId = (v: unknown): boolean => typeof v === 'string' && ID_PATTERN.test(v);
const isVersion = (v: unknown): boolean => typeof v === 'number' && Number.isInteger(v) && v >= 1;
const isJsonObject = (v: unknown): boolean => isPlain(v) && isJson(v);
const isRoleList = (v: unknown): boolean =>
  Array.isArray(v) && v.length > 0 && v.every(isId) && new Set(v).size === v.length;
const isEvents = (v: unknown): boolean =>
  isPlain(v) &&
  Object.entries(v).every(([ev, a]) => EVENT_PATTERN.test(ev) && actionSchema.safeParse(a).success);
const isStrings = (v: unknown, ok: (s: string) => boolean): boolean =>
  Array.isArray(v) && v.every((x) => typeof x === 'string' && ok(x));
const isBlockType = (v: unknown): boolean => typeof v === 'string' && BLOCK_TYPE_PATTERN.test(v);

const NODE_PATCH_MEMBERS = ['add', 'place', 'type', 'settings', 'on', 'visibleWhen', 'roles'];
const ADD_MEMBERS = ['type', 'v', 'settings', 'on', 'visibleWhen', 'roles'];

function isNodeAdd(add: unknown): boolean {
  return (
    isPlain(add) &&
    onlyKeys(add, ADD_MEMBERS) &&
    isBlockType(add.type) &&
    isVersion(add.v) &&
    isJsonObject(add.settings) &&
    (add.on === undefined || isEvents(add.on)) &&
    (add.visibleWhen === undefined || isJsonObject(add.visibleWhen)) &&
    (add.roles === undefined || isRoleList(add.roles))
  );
}

function isNodeSettings(s: unknown): boolean {
  if (!isPlain(s) || !isVersion(s.v)) return false;
  if (Object.hasOwn(s, 'all')) return onlyKeys(s, ['v', 'all']) && isJsonObject(s.all);
  return (
    onlyKeys(s, ['v', 'set', 'unset']) &&
    (s.set === undefined || isJsonObject(s.set)) &&
    (s.unset === undefined || isStrings(s.unset, () => true))
  );
}

function isNodePatch(np: unknown): boolean {
  if (!isPlain(np) || !onlyKeys(np, NODE_PATCH_MEMBERS)) return false;
  const { add, place, type, settings, on, visibleWhen, roles } = np;
  if (add !== undefined && !isNodeAdd(add)) return false;
  if (place !== undefined) {
    if (!isPlain(place) || !onlyKeys(place, ['parent', 'slot', 'after'])) return false;
    if (!isId(place.parent) || !(place.after === null || isId(place.after))) return false;
    if (
      place.slot !== undefined &&
      !(typeof place.slot === 'string' && SLOT_PATTERN.test(place.slot))
    )
      return false;
  }
  if (type !== undefined && !isBlockType(type)) return false;
  if (settings !== undefined && !isNodeSettings(settings)) return false;
  if (on !== undefined) {
    if (!isPlain(on) || !onlyKeys(on, ['set', 'unset'])) return false;
    if (on.set !== undefined && !isEvents(on.set)) return false;
    if (on.unset !== undefined && !isStrings(on.unset, (s) => EVENT_PATTERN.test(s))) return false;
  }
  if (visibleWhen !== undefined && visibleWhen !== null && !isJsonObject(visibleWhen)) return false;
  return roles === undefined || roles === null || isRoleList(roles);
}

function isOptionPatch(op: unknown): boolean {
  if (!isPlain(op) || !onlyKeys(op, ['add', 'label', 'place'])) return false;
  if (op.add !== undefined && op.add !== true) return false;
  if (
    op.label !== undefined &&
    !(
      isPlain(op.label) &&
      Object.entries(op.label).every(
        ([lang, text]) =>
          LANGUAGE_PATTERN.test(lang) && (text === null || typeof text === 'string'),
      )
    )
  )
    return false;
  const place = op.place;
  return (
    place === undefined ||
    (isPlain(place) &&
      onlyKeys(place, ['after']) &&
      (place.after === null || typeof place.after === 'string'))
  );
}

/**
 * The shape of a patch of `kind` (3.2): exactly the members of `ObjectPatch`, `NodePatch` and
 * `OptionPatch`, unit paths that exist for the kind, block node, step and object ids as lower-case
 * UUIDs (option ids are any string, as in a field body), values that are JSON; the value of a
 * `/steps/<id>` is an object whose `id` is that id.
 */
export function isObjectPatch(kind: ObjectKind, value: unknown): value is ObjectPatch {
  if (!OBJECT_KINDS.includes(kind) || !isPlain(value)) return false;
  if (!onlyKeys(value, ['set', 'unset', 'nodes', 'options'])) return false;
  const { set, unset, nodes, options } = value;
  if (set !== undefined) {
    if (!isPlain(set)) return false;
    for (const [path, v] of Object.entries(set)) {
      const ref = parsePath(kind, path, true);
      if (!ref || !isJson(v)) return false;
      // A step is written whole, with the id its path names.
      if (ref.at === 'step' && !(isPlain(v) && own(v, 'id') === ref.id)) return false;
    }
  }
  if (unset !== undefined && !isStrings(unset, (p) => parsePath(kind, p, true) !== null))
    return false;
  if (nodes !== undefined) {
    if (kind !== 'page' || !isPlain(nodes)) return false;
    for (const [id, np] of Object.entries(nodes)) {
      if (!ID_PATTERN.test(id) || (np !== null && !isNodePatch(np))) return false;
    }
  }
  if (options !== undefined) {
    if (kind !== 'field' || !isPlain(options)) return false;
    for (const op of Object.values(options)) if (op !== null && !isOptionPatch(op)) return false;
  }
  return true;
}
