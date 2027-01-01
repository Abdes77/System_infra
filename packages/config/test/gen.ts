// A seeded generator for the merge laws (T04S14, design part 4, 3.2): bodies of every kind,
// edits of them that reach every row of the unit table, random patches of the right shape, and
// the readings of a patch the laws need, written here again on their own rather than taken from
// `merge.ts`: the units a patch touches, what each of them depends on (L3), where the tenant's
// value of a unit is in a body (L4), and which row of the unit table a patch reaches.
import { GRANT_KEYS, RULE_ACTIONS } from '@erp/permissions';
import type { MergeUnit, ObjectKind, ObjectPatch } from '../src/index.ts';

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const own = (o: unknown, k: string): unknown =>
  isObj(o) && Object.hasOwn(o, k) ? o[k] : undefined;

// ---------- randomness ----------

/** mulberry32: small, fast and the same on every machine. */
export class Rng {
  private state: number;
  constructor(seed: number) {
    this.state = seed >>> 0;
  }
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(n: number): number {
    return Math.floor(this.next() * n);
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  pick<T>(list: readonly T[]): T {
    return list[this.int(list.length)] as T;
  }
  /** A lower-case UUID of version 7. */
  id(): string {
    let hex = '';
    for (let i = 0; i < 32; i++) hex += this.int(16).toString(16);
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-7${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`;
  }
}

/** A number for a seed from a text. */
export function hashOf(text: string): number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ (c.codePointAt(0) as number), 16777619);
  return h >>> 0;
}

// ---------- JSON helpers ----------

export const copy = <T>(v: T): T => structuredClone(v);

/** Freezes a value and everything in it: a function that changes its arguments throws. */
export function deepFreeze<T>(v: T): T {
  if (typeof v === 'object' && v !== null && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const x of Object.values(v)) deepFreeze(x);
  }
  return v;
}

/** JSON with members in order, undefined members left out: equal texts are deep-equal values. */
export function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => canon(x)).join(',')}]`;
  if (isObj(v)) {
    const keys = Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
  }
  return v === undefined ? 'undefined' : JSON.stringify(v);
}

/** The value at a JSON pointer; in a list, a segment names the item with that `id` (a step). */
export function atPointer(body: unknown, path: string): unknown {
  let at = body;
  for (const seg of path.split('/').slice(1)) {
    at = Array.isArray(at) ? at.find((x) => own(x, 'id') === seg) : own(at, seg);
  }
  return at;
}

// ---------- block trees, as the format has them ----------

export interface At {
  node: Obj;
  parent: string | null;
  slot: string | undefined;
  depth: number;
}
export function indexTree(root: unknown): Map<string, At> {
  const out = new Map<string, At>();
  const visit = (node: unknown, parent: string | null, slot: string | undefined, depth: number) => {
    if (!isObj(node) || typeof node.id !== 'string' || out.has(node.id)) return;
    out.set(node.id, { node, parent, slot, depth });
    for (const c of Array.isArray(node.children) ? node.children : []) {
      visit(c, node.id, undefined, depth + 1);
    }
    for (const [s, list] of Object.entries(isObj(node.slots) ? node.slots : {})) {
      for (const c of Array.isArray(list) ? list : []) visit(c, node.id, s, depth + 1);
    }
  };
  visit(root, null, undefined, 1);
  return out;
}
/** The list of `parent` that `slot` names. */
export function listIn(parent: Obj, slot: string | undefined): Obj[] {
  const list = slot === undefined ? parent.children : own(parent.slots, slot);
  return Array.isArray(list) ? (list as Obj[]) : [];
}
const idsIn = (parent: Obj, slot: string | undefined): string[] =>
  listIn(parent, slot).map((n) => n.id as string);
function subtree(node: Obj): Set<string> {
  const ids = new Set<string>();
  const visit = (n: Obj) => {
    ids.add(n.id as string);
    for (const c of listIn(n, undefined)) visit(c);
    for (const s of Object.keys(isObj(n.slots) ? n.slots : {}))
      for (const c of listIn(n, s)) visit(c);
  };
  visit(node);
  return ids;
}
const ownMembers = (node: Obj): Obj => {
  const { id: _i, children: _c, slots: _s, ...rest } = node;
  return rest;
};

// ---------- bodies ----------

const LANGS = ['fr', 'de', 'pt-BR', 'nl'];
const WORDS = [
  'alpha',
  'beta',
  'gamma',
  'delta',
  'north',
  'south',
  'river',
  'stone',
  'cloud',
  'ember',
];
const LEAF_TYPES = ['text', 'button', 'list', 'figure', 'record_detail'];
const SLOT_NAMES = ['all', 'admin', 'open', 'closed', 'later'];
const SETTING_KEYS = ['text', 'label', 'columns', 'layout', 'size', 'typeId'];
const EVENTS = ['click', 'rowClick', 'change', 'submit'];
const ICONS = ['home', 'inbox', 'settings', 'users', 'chart-bar'];
const FIELD_TYPES = ['choice', 'multiChoice', 'choice', 'reference', 'text', 'number'];

const word = (rng: Rng) => `${rng.pick(WORDS)} ${rng.int(100)}`;
function text(rng: Rng): Obj {
  const t: Obj = { en: word(rng) };
  for (const lang of LANGS) if (rng.chance(0.3)) t[lang] = word(rng);
  return t;
}
/** The audiences a role may name (§2.8). */
const AUDIENCES = ['members', 'portal'] as const;
const roleList = (rng: Rng): string[] => Array.from({ length: 1 + rng.int(3) }, () => rng.id());
const expr = (rng: Rng): Obj => ({
  v: 1,
  root: { op: 'eq', left: { field: rng.id() }, right: { value: rng.pick(WORDS) } },
});
function action(rng: Rng): Obj {
  switch (rng.int(4)) {
    case 0:
      return { do: 'openPage', pageId: rng.id() };
    case 1:
      return { do: 'openModal', pageId: rng.id(), params: { id: { field: 'id' } } };
    case 2: {
      const then = { do: 'openDrawer', pageId: rng.id() };
      return {
        do: 'runOperation',
        operation: `members.${rng.pick(WORDS)}`,
        ...(rng.chance(0.5) ? { args: { [rng.pick(WORDS)]: { value: word(rng) } } } : {}),
        ...(rng.chance(0.5) ? { ask: [rng.pick(WORDS)] } : {}),
        ...(rng.chance(0.5) ? { then } : {}),
      };
    }
    default:
      return { do: 'createRecord', typeId: rng.id(), values: { [rng.id()]: { value: word(rng) } } };
  }
}
function value(rng: Rng): unknown {
  switch (rng.int(6)) {
    case 0:
      return word(rng);
    case 1:
      return rng.int(1000);
    case 2:
      return rng.chance(0.5);
    case 3:
      return { en: word(rng) };
    case 4:
      return [rng.id(), rng.id()].slice(0, 1 + rng.int(2));
    default:
      return { size: rng.int(10), nested: { on: rng.chance(0.5) } };
  }
}
function settings(rng: Rng): Obj {
  const s: Obj = {};
  for (let i = 1 + rng.int(3); i > 0; i--) s[rng.pick(SETTING_KEYS)] = value(rng);
  return s;
}
function genNode(rng: Rng, depth: number, budget: { n: number }, container = false): Obj {
  let type = rng.pick(LEAF_TYPES);
  if (container || (depth < 4 && budget.n > 0 && rng.chance(0.45))) {
    type = rng.chance(0.6) ? 'container' : 'tabs';
  }
  const node: Obj = { id: rng.id(), type, v: 1 + rng.int(2), settings: settings(rng) };
  if (rng.chance(0.3)) {
    node.on = Object.fromEntries([[rng.pick(EVENTS), action(rng)]]);
    if (rng.chance(0.4)) (node.on as Obj)[rng.pick(EVENTS)] = action(rng);
  }
  if (rng.chance(0.2)) node.visibleWhen = expr(rng);
  if (rng.chance(0.2)) node.roles = roleList(rng);
  const kids = () => {
    const list: Obj[] = [];
    for (let k = rng.int(4); k > 0 && budget.n > 0; k--) {
      budget.n -= 1;
      list.push(genNode(rng, depth + 1, budget));
    }
    return list;
  };
  if (type === 'container') {
    const list = kids();
    if (list.length > 0) node.children = list;
  } else if (type === 'tabs') {
    const slots: Obj = {};
    for (const name of SLOT_NAMES.slice(0, 1 + rng.int(3))) slots[name] = kids();
    node.slots = slots;
  }
  return node;
}
function color(rng: Rng): string {
  let hex = '#';
  for (let i = 0; i < 6; i++) hex += rng.int(16).toString(16);
  return hex;
}
function rule(rng: Rng): Obj {
  const r: Obj = {};
  for (const a of RULE_ACTIONS) {
    if (rng.chance(0.5))
      r[a] = rng.chance(0.3) ? { allow: true, when: expr(rng) } : { allow: rng.chance(0.7) };
  }
  if (rng.chance(0.5)) {
    r.fields = Object.fromEntries(
      Array.from({ length: 1 + rng.int(2) }, () => [rng.id(), rng.pick(['hidden', 'readonly'])]),
    );
  }
  if (Object.keys(r).length === 0) r.read = { allow: true };
  return r;
}
function option(rng: Rng, taken: Set<string>): Obj {
  let id = rng.chance(0.5) ? rng.id() : `${rng.pick(WORDS).slice(0, 4)}${rng.int(100)}`;
  while (taken.has(id)) id = rng.id();
  taken.add(id);
  return { id, label: text(rng) };
}

// ---------- workflows (part 8): valid trees `workflowBodySchema` accepts ----------
//
// A body is a tree, as in packages/workflow/test/gen.ts: `start` names the first step and every
// other step hangs on one member (`next`, `approved`, `rejected`) of one step. No formula is
// written and `runAs` is always a role, so what a stack check says of a body depends on each unit
// alone. A tenant's edit (no focus) may change anything and keeps the tree valid; the template's
// edit (a focus from `focusOf`) changes the content of any step, but changes the tree only where
// the tenant did not: then an upgrade, which takes each step whole from one side, is a valid tree
// too. With `conflicts` the template may also remove a step the tenant changed (`gone`).

const TIME_ZONES = ['UTC', 'Europe/Stockholm', 'America/New_York', 'Asia/Tokyo'];
const INPUT_NAMES = ['email', 'amount', 'title', 'due'];
/** The unit paths of a workflow written whole: every top-level member but `steps`. */
const WORKFLOW_MEMBERS = ['/name', '/description', '/enabled', '/trigger', '/runAs', '/start'];
/** The members of a step type that name the next steps. */
const BRANCHES: Record<string, string[]> = {
  notify: ['next'],
  wait: ['next'],
  approval: ['approved', 'rejected'],
};
const STEP_KINDS = Object.keys(BRANCHES);

function wfTrigger(rng: Rng): Obj {
  switch (rng.int(4)) {
    case 0:
      return {
        kind: 'record',
        typeId: rng.id(),
        on: rng.pick([['created'], ['updated'], ['created', 'updated'], ['deleted']]),
        ...(rng.chance(0.4) ? { fields: [rng.id()] } : {}),
      };
    case 1: {
      const every = rng.pick(['hour', 'day', 'week', 'month']);
      return {
        kind: 'schedule',
        every,
        minute: rng.int(60),
        ...(every === 'hour' ? {} : { hour: rng.int(24) }),
        ...(every === 'week' ? { weekday: 1 + rng.int(7) } : {}),
        ...(every === 'month' ? { monthDay: 1 + rng.int(28) } : {}),
        timeZone: rng.pick(TIME_ZONES),
      };
    }
    case 2:
      return {
        kind: 'button',
        ...(rng.chance(0.6) ? { typeId: rng.id() } : {}),
        ...(rng.chance(0.5) ? { roles: roleList(rng) } : {}),
      };
    default:
      return {
        kind: 'webhook',
        inputs: INPUT_NAMES.filter(() => rng.chance(0.4)).map((name) => ({
          name,
          type: rng.pick(['text', 'number', 'boolean', 'date']),
        })),
      };
  }
}
const wfRunAs = (rng: Rng): Obj => ({ kind: 'role', roleId: rng.id() });

/** What a step of the type holds besides its id, name and the steps it names. */
function wfContent(rng: Rng, type: string): Obj {
  switch (type) {
    case 'notify':
      return {
        type,
        to: { roles: roleList(rng) },
        title: text(rng),
        ...(rng.chance(0.4) ? { body: text(rng) } : {}),
      };
    case 'wait':
      return { type, hours: 1 + rng.int(48) };
    default:
      return {
        type,
        approvers: { roles: roleList(rng) },
        mode: rng.pick(['any', 'all']),
        title: text(rng),
        ...(rng.chance(0.4) ? { dueHours: 1 + rng.int(72) } : {}),
      };
  }
}
const wfStep = (rng: Rng, type = rng.pick(STEP_KINDS)): Obj => ({
  id: rng.id(),
  ...(rng.chance(0.3) ? { name: text(rng) } : {}),
  ...wfContent(rng, type),
});
/** The steps a step names. */
const targetsOf = (step: Obj): string[] =>
  (BRANCHES[step.type as string] ?? [])
    .map((m) => step[m])
    .filter((t): t is string => typeof t === 'string');
/** The step and member that name `id`. */
function parentOf(steps: Obj[], id: string): { step: Obj; member: string } | undefined {
  for (const step of steps) {
    for (const member of BRANCHES[step.type as string] ?? []) {
      if (step[member] === id) return { step, member };
    }
  }
  return undefined;
}
/** Puts a step in the list: mostly last, sometimes anywhere (`/steps` is then written whole). */
function insertStep(rng: Rng, steps: Obj[], step: Obj): void {
  if (rng.chance(0.85)) steps.push(step);
  else steps.splice(rng.int(steps.length + 1), 0, step);
}
/** Ids a template edit may not change the tree at (the steps the tenant touched); none for a tenant. */
type Mine = (id: string) => boolean;

/** A new step on a free member of a step that is not the tenant's. */
function addLeaf(rng: Rng, b: Obj, mine: Mine): void {
  const steps = b.steps as Obj[];
  const free = steps.flatMap((step) =>
    mine(step.id as string)
      ? []
      : (BRANCHES[step.type as string] ?? [])
          .filter((m) => step[m] === undefined)
          .map((member) => ({ step, member })),
  );
  if (free.length === 0 || steps.length >= 30) return;
  const { step, member } = rng.pick(free);
  const leaf = wfStep(rng);
  step[member] = leaf.id;
  insertStep(rng, steps, leaf);
}
/** Removes a step that names no step, other than the first, with the member that names it. */
function removeLeaf(rng: Rng, b: Obj, mine: Mine, wanted: string[]): void {
  const steps = b.steps as Obj[];
  const leaves = steps.filter((step) => {
    const id = step.id as string;
    const parent = parentOf(steps, id);
    return (
      id !== b.start &&
      targetsOf(step).length === 0 &&
      parent !== undefined &&
      !mine(id) &&
      !mine(parent.step.id as string)
    );
  });
  const preferred = leaves.filter((l) => wanted.includes(l.id as string));
  const pool = preferred.length > 0 && rng.chance(0.8) ? preferred : leaves;
  if (pool.length === 0) return;
  const leaf = rng.pick(pool);
  const parent = parentOf(steps, leaf.id as string);
  if (parent) delete parent.step[parent.member];
  steps.splice(steps.indexOf(leaf), 1);
}
/** A new first step that goes on to the one that was first: `/start` changes. */
function insertFirst(rng: Rng, b: Obj): void {
  const first: Obj = { ...wfStep(rng, rng.pick(['notify', 'wait'])), next: b.start };
  b.start = first.id;
  insertStep(rng, b.steps as Obj[], first);
}
/** Removes the first step when it names exactly one step, which becomes the first. */
function removeFirst(b: Obj, mine: Mine): void {
  const steps = b.steps as Obj[];
  const first = steps.find((s) => s.id === b.start);
  const targets = first ? targetsOf(first) : [];
  if (!first || targets.length !== 1 || mine(first.id as string)) return;
  b.start = targets[0];
  steps.splice(steps.indexOf(first), 1);
}
/** New content for a step: its id, type and the steps it names stay. */
function changeStep(rng: Rng, b: Obj, wanted: string[]): void {
  const steps = b.steps as Obj[];
  const id = prefer(
    rng,
    steps.map((s) => s.id as string),
    wanted,
  ) as string;
  const at = steps.findIndex((s) => s.id === id);
  const step = steps[at] as Obj;
  const kept: Obj = {};
  for (const m of BRANCHES[step.type as string] ?? []) if (step[m] !== undefined) kept[m] = step[m];
  const name = rng.chance(0.5) ? step.name : rng.chance(0.5) ? text(rng) : undefined;
  steps[at] = {
    id,
    ...(name === undefined ? {} : { name }),
    ...wfContent(rng, step.type as string),
    ...kept,
  };
}
/** Two steps change places in the list: only `/steps` whole can say it. */
function swapSteps(rng: Rng, b: Obj): void {
  const steps = b.steps as Obj[];
  if (steps.length < 2) return;
  const i = rng.int(steps.length);
  const j = (i + 1 + rng.int(steps.length - 1)) % steps.length;
  [steps[i], steps[j]] = [steps[j] as Obj, steps[i] as Obj];
}

function editWorkflow(rng: Rng, b: Obj, focus: Focus): void {
  b.steps = [...(b.steps as Obj[])];
  const template = focus.template;
  const touched = new Set(focus.steps);
  // The template changes the tree only where the tenant did not (unless `conflicts`).
  const mine: Mine = (id) => template && !focus.conflicts && touched.has(id);
  const tree = !template || focus.conflicts || !focus.wholeSteps;
  const first = !template || focus.conflicts || (!focus.start && !focus.wholeSteps);
  const r = rng.int(12);
  if (r === 0) editText(rng, b.name as Obj);
  else if (r === 1) toggle(rng, b, 'description', () => text(rng));
  else if (r === 2) b.enabled = !b.enabled;
  else if (r === 3) b.trigger = wfTrigger(rng);
  else if (r === 4) b.runAs = wfRunAs(rng);
  else if (r === 5 || r === 6) changeStep(rng, b, focus.steps);
  else if (r === 7 && tree) addLeaf(rng, b, mine);
  else if (r === 8 && tree) removeLeaf(rng, b, mine, focus.conflicts ? focus.steps : []);
  else if (r === 9 && first) {
    if (rng.chance(0.6)) insertFirst(rng, b);
    else removeFirst(b, mine);
  } else if (r === 10) swapSteps(rng, b);
  else if (template && focus.conflicts && tree) removeLeaf(rng, b, mine, focus.steps);
  else changeStep(rng, b, focus.steps);
}

// ---------- views (part 9): bodies `viewBodySchema` accepts ----------

/** The unit paths of a view written whole: every member but `name`. */
const VIEW_MEMBERS = [
  '/typeId',
  '/filter',
  '/sort',
  '/columns',
  '/groupBy',
  '/thenBy',
  '/measures',
  '/roles',
];
const SYSTEM_NAMES = ['id', 'ownerId', 'createdAt', 'updatedAt', 'version'];
const PERIODS = ['day', 'week', 'month', 'quarter', 'year'];
const viewField = (rng: Rng): string => (rng.chance(0.2) ? rng.pick(SYSTEM_NAMES) : rng.id());
function viewFields(rng: Rng, n: number): string[] {
  const out = new Set<string>();
  while (out.size < n) out.add(viewField(rng));
  return [...out];
}
const viewSort = (rng: Rng): Obj[] =>
  viewFields(rng, 1 + rng.int(3)).map((field) => ({ field, dir: rng.pick(['asc', 'desc']) }));
const viewGroup = (rng: Rng): Obj => ({
  field: viewField(rng),
  ...(rng.chance(0.4) ? { period: rng.pick(PERIODS) } : {}),
});
const viewMeasures = (rng: Rng): Obj[] =>
  Array.from({ length: 1 + rng.int(3) }, () =>
    rng.chance(0.3) ? { fn: 'count' } : { fn: rng.pick(['sum', 'avg']), field: viewField(rng) },
  );

/**
 * One edit of a view. `groupBy` is changed or added, never removed, so no edit, and no merge of
 * two edits, leaves a `thenBy` without its `groupBy` (the format refuses that body).
 */
function editView(rng: Rng, b: Obj): void {
  const r = rng.int(9);
  if (r === 0) editText(rng, b.name as Obj);
  else if (r === 1) b.typeId = rng.id();
  else if (r === 2) toggle(rng, b, 'filter', () => expr(rng));
  else if (r === 3) toggle(rng, b, 'sort', () => viewSort(rng));
  else if (r === 4) toggle(rng, b, 'columns', () => viewFields(rng, 1 + rng.int(5)));
  else if (r === 5 || (r === 6 && b.groupBy === undefined)) b.groupBy = viewGroup(rng);
  else if (r === 6) toggle(rng, b, 'thenBy', () => viewGroup(rng));
  else if (r === 7) toggle(rng, b, 'measures', () => viewMeasures(rng));
  else toggle(rng, b, 'roles', () => roleList(rng));
}

// ---------- data sources (T09F): bodies `dataSourceBodySchema` accepts ----------

/** The unit paths of a data source written whole: every member but `name`. */
const SOURCE_MEMBERS = [
  '/kind',
  '/connectionKey',
  '/operation',
  '/input',
  '/params',
  '/rows',
  '/columns',
  '/cacheSeconds',
  '/roles',
];
/** Different short keys, in the order of `WORDS` from a random start. */
function shortKeys(rng: Rng, n: number): string[] {
  const start = rng.int(WORDS.length);
  return Array.from({ length: n }, (_, i) => String(WORDS[(start + i) % WORDS.length]));
}
const sourceKey = (rng: Rng): string => `${rng.pick(WORDS)}_${rng.int(100)}`;
const sourceInput = (rng: Rng): Obj => ({ path: `/${word(rng)}`, query: settings(rng) });
const sourceParams = (rng: Rng): Obj[] =>
  shortKeys(rng, rng.int(4)).map((name) => ({
    name,
    type: rng.pick(['text', 'number', 'boolean', 'date']),
    ...(rng.chance(0.4) ? { required: rng.chance(0.5) } : {}),
  }));
const sourceRows = (rng: Rng): Obj =>
  rng.chance(0.3) ? { format: 'csv' } : { format: 'json', pointer: `/${rng.pick(WORDS)}` };
const sourceColumns = (rng: Rng): Obj[] =>
  shortKeys(rng, 1 + rng.int(4)).map((key) => ({
    key,
    name: text(rng),
    type: rng.pick(['text', 'number', 'boolean', 'date', 'datetime']),
    from: `/${rng.pick(WORDS)}`,
  }));

/** One edit of a data source; `kind` has one value, so no edit changes it. */
function editDataSource(rng: Rng, b: Obj): void {
  const r = rng.int(9);
  if (r === 0) editText(rng, b.name as Obj);
  else if (r === 1) b.connectionKey = sourceKey(rng);
  else if (r === 2) b.operation = sourceKey(rng);
  else if (r === 3) b.input = sourceInput(rng);
  else if (r === 4) b.params = sourceParams(rng);
  else if (r === 5) b.rows = sourceRows(rng);
  else if (r === 6) b.columns = sourceColumns(rng);
  else if (r === 7) toggle(rng, b, 'cacheSeconds', () => rng.int(3601));
  else toggle(rng, b, 'roles', () => roleList(rng));
}

/** A body of the kind that the format accepts. */
export function genBody(kind: ObjectKind, rng: Rng): Obj {
  switch (kind) {
    case 'record_type': {
      const table = rng.chance(0.3);
      return {
        name: text(rng),
        pluralName: text(rng),
        storage: table ? 'table' : 'json',
        ...(table ? { table: `t_${rng.int(100)}` } : {}),
        ...(rng.chance(0.6) ? { labelFieldId: rng.id() } : {}),
      };
    }
    case 'field': {
      const type = rng.pick(FIELD_TYPES);
      const taken = new Set<string>();
      return {
        typeId: rng.id(),
        type,
        name: text(rng),
        order: rng.int(100),
        ...(rng.chance(0.5) ? { required: rng.chance(0.5) } : {}),
        ...(rng.chance(0.5) ? { indexed: rng.chance(0.5) } : {}),
        ...(type.endsWith('hoice')
          ? { options: Array.from({ length: 1 + rng.int(5) }, () => option(rng, taken)) }
          : {}),
        ...(type === 'reference' || rng.chance(0.2) ? { targetTypeId: rng.id() } : {}),
      };
    }
    case 'nav_item':
      return {
        label: text(rng),
        order: rng.int(100),
        ...(rng.chance(0.6) ? { icon: rng.pick(ICONS) } : {}),
        ...(rng.chance(0.4) ? { parentId: rng.id() } : {}),
        ...(rng.chance(0.6) ? { pageId: rng.id() } : {}),
        ...(rng.chance(0.4) ? { roles: roleList(rng) } : {}),
      };
    case 'page':
      return {
        title: text(rng),
        params: rng.chance(0.5) ? [] : [{ name: 'id', type: 'id', required: true }],
        vars: rng.chance(0.5) ? [] : [{ name: 'tab', type: 'text', initial: 'all' }],
        root: genNode(rng, 1, { n: 3 + rng.int(10) }, true),
        ...(rng.chance(0.3) ? { roles: roleList(rng) } : {}),
        ...(rng.chance(0.3) ? { feature: rng.pick(['crm.deals', 'apps.tickets']) } : {}),
      };
    case 'role': {
      const grants: Obj = {};
      for (const k of GRANT_KEYS) if (rng.chance(0.3)) grants[k] = rng.chance(0.7);
      const rules: Obj = {};
      for (let i = 1 + rng.int(3); i > 0; i--) rules[rng.id()] = rule(rng);
      return {
        name: text(rng),
        grants,
        rules,
        ...(rng.chance(0.5) ? { homePageId: rng.id() } : {}),
        ...(rng.chance(0.5) ? { order: rng.int(50) } : {}),
        ...(rng.chance(0.5) ? { audience: rng.pick(AUDIENCES) } : {}),
      };
    }
    case 'theme': {
      const colors: Obj = {};
      if (rng.chance(0.7)) colors.primary = color(rng);
      if (rng.chance(0.7)) colors.accent = color(rng);
      return {
        ...(rng.chance(0.7) ? { appName: `App ${word(rng)}` } : {}),
        ...(rng.chance(0.6) ? { shortName: rng.pick(WORDS) } : {}),
        ...(Object.keys(colors).length > 0 ? { colors } : {}),
        ...(rng.chance(0.5) ? { logoFileId: rng.id() } : {}),
        ...(rng.chance(0.5)
          ? {
              icons: {
                s192: rng.id(),
                s512: rng.id(),
                ...(rng.chance(0.5) ? { maskable512: rng.id() } : {}),
              },
            }
          : {}),
      };
    }
    case 'workflow': {
      const first = wfStep(rng);
      const b: Obj = {
        name: text(rng),
        ...(rng.chance(0.4) ? { description: text(rng) } : {}),
        enabled: rng.chance(0.5),
        trigger: wfTrigger(rng),
        runAs: wfRunAs(rng),
        start: first.id,
        steps: [first],
      };
      for (let n = rng.int(6); n > 0; n--) addLeaf(rng, b, () => false);
      return b;
    }
    case 'view': {
      const grouped = rng.chance(0.5);
      return {
        name: text(rng),
        typeId: rng.id(),
        ...(rng.chance(0.5) ? { filter: expr(rng) } : {}),
        ...(rng.chance(0.5) ? { sort: viewSort(rng) } : {}),
        ...(rng.chance(0.6) ? { columns: viewFields(rng, 1 + rng.int(5)) } : {}),
        ...(grouped ? { groupBy: viewGroup(rng) } : {}),
        ...(grouped && rng.chance(0.5) ? { thenBy: viewGroup(rng) } : {}),
        ...(rng.chance(0.5) ? { measures: viewMeasures(rng) } : {}),
        ...(rng.chance(0.4) ? { roles: roleList(rng) } : {}),
      };
    }
    case 'data_source':
      return {
        name: text(rng),
        kind: 'connector',
        connectionKey: sourceKey(rng),
        operation: sourceKey(rng),
        input: sourceInput(rng),
        params: sourceParams(rng),
        rows: sourceRows(rng),
        columns: sourceColumns(rng),
        ...(rng.chance(0.5) ? { cacheSeconds: rng.int(3601) } : {}),
        ...(rng.chance(0.4) ? { roles: roleList(rng) } : {}),
      };
  }
}

// ---------- edits ----------

/** What a second edit leans towards: the nodes, options and rules the first one touched. */
export interface Focus {
  nodes: string[];
  options: string[];
  rules: string[];
  /** Workflows: the steps the first edit touched; whether it wrote `/start`, or `/steps` whole. */
  steps: string[];
  start: boolean;
  wholeSteps: boolean;
  /** The second edit is the template's (set by `focusOf`). */
  template: boolean;
  /** The template may also change the tree where the tenant did (a workflow step can be `gone`). */
  conflicts?: boolean;
}
const NO_FOCUS: Focus = {
  nodes: [],
  options: [],
  rules: [],
  steps: [],
  start: false,
  wholeSteps: false,
  template: false,
};

/** The ids a patch touches, for a template edit that meets the tenant's. */
export function focusOf(patch: ObjectPatch | null): Focus {
  if (!patch) return { ...NO_FOCUS, template: true };
  const nodes = new Set(Object.keys(patch.nodes ?? {}));
  for (const np of Object.values(patch.nodes ?? {})) if (np?.place) nodes.add(np.place.parent);
  const rules = new Set<string>();
  const steps = new Set<string>();
  const paths = [...Object.keys(patch.set ?? {}), ...(patch.unset ?? [])];
  for (const p of paths) {
    const m = /^\/rules\/([^/]+)/.exec(p);
    if (m) rules.add(m[1] as string);
    const s = /^\/steps\/([^/]+)$/.exec(p);
    if (s) steps.add(s[1] as string);
  }
  return {
    nodes: [...nodes],
    options: Object.keys(patch.options ?? {}),
    rules: [...rules],
    steps: [...steps],
    start: paths.includes('/start'),
    wholeSteps: paths.includes('/steps'),
    template: true,
  };
}

function editText(rng: Rng, t: Obj): void {
  const extra = Object.keys(t).filter((l) => l !== 'en');
  const r = rng.int(3);
  if (r === 0) t.en = word(rng);
  else if (r === 1 || extra.length === 0) t[rng.pick(LANGS)] = word(rng);
  else delete t[rng.pick(extra)];
}
/** Sets, changes or removes an optional member. */
function toggle(rng: Rng, o: Obj, key: string, make: () => unknown): void {
  if (o[key] !== undefined && rng.chance(0.4)) delete o[key];
  else o[key] = make();
}
const prefer = (rng: Rng, all: string[], focus: string[]): string | undefined => {
  const near = focus.filter((x) => all.includes(x));
  if (near.length > 0 && rng.chance(0.65)) return rng.pick(near);
  return all.length > 0 ? rng.pick(all) : undefined;
};

function editField(rng: Rng, b: Obj, focus: Focus): void {
  const options = Array.isArray(b.options) ? (b.options as Obj[]) : undefined;
  const r = rng.int(options ? 12 : 6);
  if (r === 0) editText(rng, b.name as Obj);
  else if (r === 1) b.order = rng.int(100);
  else if (r === 2) toggle(rng, b, 'required', () => rng.chance(0.5));
  else if (r === 3) toggle(rng, b, 'indexed', () => rng.chance(0.5));
  else if (r === 4) toggle(rng, b, 'targetTypeId', () => rng.id());
  else if (r === 5 && options) {
    // An empty list or none at all: only `/options` whole can say it.
    if (rng.chance(0.5)) b.options = [];
    else delete b.options;
  } else if (r === 5) b.options = [option(rng, new Set())];
  else if (options) {
    const ids = options.map((o) => o.id as string);
    const id = prefer(rng, ids, focus.options);
    const at = ids.indexOf(id as string);
    const op = rng.int(4);
    if (op === 0 || at < 0)
      options.splice(rng.int(options.length + 1), 0, option(rng, new Set(ids)));
    else if (op === 1) options.splice(at, 1);
    else if (op === 2) editText(rng, (options[at] as Obj).label as Obj);
    else {
      const [moved] = options.splice(at, 1);
      options.splice(rng.int(options.length + 1), 0, moved as Obj);
    }
  }
}

function editRole(rng: Rng, b: Obj, focus: Focus): void {
  const rules = b.rules as Obj;
  const typeId = prefer(rng, Object.keys(rules), focus.rules);
  const r = rng.int(10);
  if (r === 0) editText(rng, b.name as Obj);
  else if (r === 9) toggle(rng, b, 'audience', () => rng.pick(AUDIENCES));
  else if (r === 1) toggle(rng, b.grants as Obj, rng.pick(GRANT_KEYS), () => rng.chance(0.6));
  else if (r === 2) rules[rng.id()] = rule(rng);
  else if (r === 3 && typeId) delete rules[typeId];
  else if (r === 4) toggle(rng, b, 'homePageId', () => rng.id());
  else if (r === 5) toggle(rng, b, 'order', () => rng.int(50));
  else if (typeId) {
    const target = rules[typeId] as Obj;
    if (r === 6) toggle(rng, target, rng.pick(RULE_ACTIONS), () => ({ allow: rng.chance(0.5) }));
    else {
      const fields = (target.fields ?? {}) as Obj;
      const known = Object.keys(fields);
      const fieldId = known.length > 0 && rng.chance(0.6) ? rng.pick(known) : rng.id();
      toggle(rng, fields, fieldId, () => rng.pick(['hidden', 'readonly']));
      if (Object.keys(fields).length > 0) target.fields = fields;
      else if (rng.chance(0.97)) delete target.fields;
      else target.fields = {};
    }
  } else rules[rng.id()] = rule(rng);
}

function editTheme(rng: Rng, b: Obj): void {
  const r = rng.int(6);
  if (r === 0) toggle(rng, b, 'appName', () => `App ${word(rng)}`);
  else if (r === 1) toggle(rng, b, 'shortName', () => rng.pick(WORDS));
  else if (r === 2 || r === 3) {
    const colors = (b.colors ?? {}) as Obj;
    toggle(rng, colors, r === 2 ? 'primary' : 'accent', () => color(rng));
    if (Object.keys(colors).length > 0) b.colors = colors;
    else if (rng.chance(0.95)) delete b.colors;
    else b.colors = {};
  } else if (r === 4) toggle(rng, b, 'logoFileId', () => rng.id());
  else toggle(rng, b, 'icons', () => ({ s192: rng.id(), s512: rng.id() }));
}

/** Takes a node out of its list; `children` left empty goes, as the page editor does it. */
function takeOut(tree: Map<string, At>, id: string): void {
  const at = tree.get(id) as At;
  const parent = (tree.get(at.parent as string) as At).node;
  const list = listIn(parent, at.slot);
  list.splice(
    list.findIndex((n) => n.id === id),
    1,
  );
  if (at.slot === undefined && list.length === 0) delete parent.children;
}
/** A list of a node to put a node in: a slot (maybe a new one) of a node with slots, else `children`. */
function listToFill(rng: Rng, node: Obj): { slot: string | undefined; list: Obj[] } {
  if (isObj(node.slots)) {
    const slots = node.slots as Obj;
    const names = Object.keys(slots);
    const slot = names.length === 0 || rng.chance(0.2) ? rng.pick(SLOT_NAMES) : rng.pick(names);
    if (!Array.isArray(slots[slot])) slots[slot] = [];
    return { slot, list: slots[slot] as Obj[] };
  }
  if (!Array.isArray(node.children)) node.children = [];
  return { slot: undefined, list: node.children as Obj[] };
}

function editPage(rng: Rng, b: Obj, focus: Focus): void {
  const tree = indexTree(b.root);
  const ids = [...tree.keys()];
  const rootId = (b.root as Obj).id as string;
  const others = ids.filter((id) => id !== rootId);
  const pickNode = (all: string[]) => prefer(rng, all, focus.nodes);
  const holders = ids.filter((id) => {
    const n = (tree.get(id) as At).node;
    return (
      n.type === 'container' ||
      n.type === 'tabs' ||
      n.children !== undefined ||
      n.slots !== undefined
    );
  });
  const focused = focus.nodes.filter((id) => tree.has(id));
  if (focused.length > 0 && rng.chance(0.12)) {
    // a new version of a block the tenant touched
    const node = (tree.get(rng.pick(focused)) as At).node;
    node.v = (node.v as number) + 1;
    (node.settings as Obj)[rng.pick(SETTING_KEYS)] = value(rng);
    return;
  }
  if (others.length > 0 && rng.chance(0.08)) {
    const id = pickNode(others) as string;
    const at = tree.get(id) as At;
    const parent = (tree.get(at.parent as string) as At).node;
    const list = listIn(parent, at.slot);
    const i = list.findIndex((n) => n.id === id);
    const inner = [
      ...listIn(at.node, undefined),
      ...Object.keys(isObj(at.node.slots) ? at.node.slots : {}).flatMap((s) => listIn(at.node, s)),
    ];
    if (inner.length > 0 && rng.chance(0.5)) {
      // unwrap: what the node holds moves up to its place, and the node goes
      list.splice(i, 1, ...inner);
      if (at.slot === undefined && list.length === 0) delete parent.children;
    } else {
      // wrap: the node and the one after it move into a new container at their place
      const wrapped = list.splice(i, rng.chance(0.5) ? 2 : 1);
      list.splice(i, 0, {
        id: rng.id(),
        type: 'container',
        v: 1,
        settings: settings(rng),
        children: wrapped,
      });
    }
    return;
  }
  const r = rng.int(100);
  if (r < 14) {
    // add a node (sometimes one that holds another)
    const parent = (tree.get(rng.pick(holders.length > 0 ? holders : [rootId])) as At).node;
    const { list } = listToFill(rng, parent);
    list.splice(rng.int(list.length + 1), 0, genNode(rng, 6, { n: rng.int(2) }));
  } else if (r < 26 && others.length > 0) {
    // remove a node, or the node above it
    let id = pickNode(others) as string;
    const above = (tree.get(id) as At).parent;
    if (above && above !== rootId && rng.chance(0.3)) id = above;
    takeOut(tree, id);
  } else if (r < 34) {
    // reorder a list
    const lists: Obj[][] = [];
    for (const { node } of tree.values()) {
      if (Array.isArray(node.children) && node.children.length > 1)
        lists.push(node.children as Obj[]);
      for (const l of Object.values(isObj(node.slots) ? node.slots : {})) {
        if (Array.isArray(l) && l.length > 1) lists.push(l as Obj[]);
      }
    }
    if (lists.length > 0) {
      const list = rng.pick(lists);
      const [moved] = list.splice(rng.int(list.length), 1);
      list.splice(rng.int(list.length + 1), 0, moved as Obj);
    }
  } else if (r < 44 && others.length > 0) {
    // move a node under another parent (or another slot)
    const id = pickNode(others) as string;
    const inside = subtree((tree.get(id) as At).node);
    const targets = (holders.length > 0 ? holders : [rootId]).filter(
      (t) => !inside.has(t) && (tree.get(t) as At).depth < 7,
    );
    if (targets.length > 0) {
      const moved = (tree.get(id) as At).node;
      takeOut(tree, id);
      const { list } = listToFill(rng, (tree.get(rng.pick(targets)) as At).node);
      list.splice(rng.int(list.length + 1), 0, moved);
    }
  } else {
    const node = (tree.get(pickNode(ids) as string) as At).node;
    if (r < 50)
      node.type = rng.pick([...LEAF_TYPES, 'container', 'tabs'].filter((t) => t !== node.type));
    else if (r < 62) {
      const s = node.settings as Obj;
      const key = rng.pick(SETTING_KEYS);
      if (s[key] !== undefined && rng.chance(0.3)) delete s[key];
      else s[key] = value(rng);
    } else if (r < 67) {
      node.v = (node.v as number) + 1;
      (node.settings as Obj)[rng.pick(SETTING_KEYS)] = value(rng);
    } else if (r < 75) {
      const on = (node.on ?? {}) as Obj;
      const known = Object.keys(on);
      if (known.length > 0 && rng.chance(0.4)) delete on[rng.pick(known)];
      else on[rng.pick(EVENTS)] = action(rng);
      if (Object.keys(on).length > 0 || rng.chance(0.03)) node.on = on;
      else delete node.on;
    } else if (r < 80) toggle(rng, node, 'visibleWhen', () => expr(rng));
    else if (r < 85) toggle(rng, node, 'roles', () => roleList(rng));
    else if (r < 88) editText(rng, b.title as Obj);
    else if (r < 90)
      b.params = b.params && (b.params as unknown[]).length > 0 ? [] : [{ name: 'id', type: 'id' }];
    else if (r < 92)
      b.vars = (b.vars as unknown[]).length > 0 ? [] : [{ name: 'tab', type: 'text' }];
    else if (r < 94) toggle(rng, b, 'roles', () => roleList(rng));
    else if (r < 96)
      toggle(rng, b, 'feature', () => rng.pick(['crm.deals', 'apps.tickets', 'apps.desk']));
    else if (r < 98) {
      // a root with another id: the tree is replaced whole
      b.root = rng.chance(0.5)
        ? { id: rng.id(), type: 'container', v: 1, settings: {}, children: [b.root] }
        : genNode(rng, 1, { n: 2 }, true);
    } else if (node.children === undefined && node.slots === undefined && rng.chance(0.5)) {
      node.children = []; // a shape no unit can say: the root whole
    } else node.on = {};
  }
}

/** The body after 1 to `steps` random edits; it leans towards `focus`. */
export function edit(kind: ObjectKind, body: Obj, rng: Rng, steps = 3, focus = NO_FOCUS): Obj {
  const b = copy(body);
  for (let i = 1 + rng.int(steps); i > 0; i--) {
    switch (kind) {
      case 'record_type': {
        const r = rng.int(5);
        if (r === 0) editText(rng, b.name as Obj);
        else if (r === 1) editText(rng, b.pluralName as Obj);
        else if (r === 2 || r === 3) toggle(rng, b, 'labelFieldId', () => rng.id());
        else if (b.storage === 'table') b.table = `t_${rng.int(100)}`;
        else editText(rng, b.name as Obj);
        break;
      }
      case 'field':
        editField(rng, b, focus);
        break;
      case 'nav_item': {
        const r = rng.int(6);
        if (r === 0) editText(rng, b.label as Obj);
        else if (r === 1) b.order = rng.int(100);
        else if (r === 2) toggle(rng, b, 'icon', () => rng.pick(ICONS));
        else if (r === 3) toggle(rng, b, 'parentId', () => rng.id());
        else if (r === 4) toggle(rng, b, 'pageId', () => rng.id());
        else toggle(rng, b, 'roles', () => roleList(rng));
        break;
      }
      case 'page':
        editPage(rng, b, focus);
        break;
      case 'role':
        editRole(rng, b, focus);
        break;
      case 'theme':
        editTheme(rng, b);
        break;
      case 'workflow':
        editWorkflow(rng, b, focus);
        break;
      case 'view':
        editView(rng, b);
        break;
      case 'data_source':
        editDataSource(rng, b);
        break;
    }
  }
  return b;
}

// ---------- random patches of the right shape (L5) ----------

function unitPath(kind: ObjectKind, rng: Rng, base: Obj): string {
  const lang = () => rng.pick(['en', ...LANGS]);
  const known = (o: unknown) => Object.keys(isObj(o) ? o : {});
  switch (kind) {
    case 'record_type':
      return rng.pick([
        `/name/${lang()}`,
        `/pluralName/${lang()}`,
        '/storage',
        '/table',
        '/labelFieldId',
      ]);
    case 'field':
      return rng.pick([
        `/name/${lang()}`,
        '/order',
        '/required',
        '/indexed',
        '/targetTypeId',
        '/typeId',
        '/type',
        '/column',
        '/options',
      ]);
    case 'nav_item':
      return rng.pick([`/label/${lang()}`, '/order', '/icon', '/parentId', '/pageId', '/roles']);
    case 'page':
      return rng.pick([`/title/${lang()}`, '/params', '/vars', '/roles', '/feature', '/root']);
    case 'role': {
      const typeId =
        rng.chance(0.6) && known(base.rules).length > 0 ? rng.pick(known(base.rules)) : rng.id();
      return rng.pick([
        `/name/${lang()}`,
        `/grants/${rng.pick(GRANT_KEYS)}`,
        `/rules/${typeId}`,
        `/rules/${typeId}/${rng.pick(RULE_ACTIONS)}`,
        `/rules/${typeId}/fields/${rng.id()}`,
        '/homePageId',
        '/order',
        '/audience',
      ]);
    }
    case 'theme':
      return rng.pick([
        '/appName',
        '/shortName',
        '/colors/primary',
        '/colors/accent',
        '/colors',
        '/logoFileId',
        '/icons',
      ]);
    case 'workflow': {
      if (rng.chance(0.4)) return rng.pick([...WORKFLOW_MEMBERS, '/steps']);
      const ids = Array.isArray(base.steps) ? (base.steps as Obj[]).map((x) => String(x.id)) : [];
      return `/steps/${ids.length > 0 && rng.chance(0.7) ? rng.pick(ids) : rng.id()}`;
    }
    case 'view':
      return rng.pick([`/name/${lang()}`, ...VIEW_MEMBERS]);
    case 'data_source':
      return rng.pick([`/name/${lang()}`, ...SOURCE_MEMBERS]);
  }
}

/** A value for a unit path: a step with the id of its path, or any JSON value. */
function unitValue(kind: ObjectKind, rng: Rng, path: string): unknown {
  const step = kind === 'workflow' ? /^\/steps\/([^/]+)$/.exec(path) : null;
  if (!step) return value(rng);
  return rng.chance(0.7) ? { ...wfStep(rng), id: step[1] } : { id: step[1], odd: value(rng) };
}

/** A patch that passes the shape check and points at what is (and is not) in `base`. */
export function randomPatch(kind: ObjectKind, rng: Rng, base: Obj): ObjectPatch {
  const p: Obj = {};
  const set: Obj = {};
  for (let i = rng.int(4); i > 0; i--) {
    const path = unitPath(kind, rng, base);
    set[path] = unitValue(kind, rng, path);
  }
  if (Object.keys(set).length > 0) p.set = set;
  if (rng.chance(0.5))
    p.unset = Array.from({ length: 1 + rng.int(2) }, () => unitPath(kind, rng, base));
  if (kind === 'page') {
    const ids = [...indexTree(base.root).keys()];
    const anyId = () => (ids.length > 0 && rng.chance(0.7) ? rng.pick(ids) : rng.id());
    const nodes: Obj = {};
    for (let i = rng.int(5); i > 0; i--) {
      const id = anyId();
      if (rng.chance(0.2)) {
        nodes[id] = null;
        continue;
      }
      const np: Obj = {};
      if (rng.chance(0.3))
        np.add = {
          type: rng.pick(LEAF_TYPES),
          v: 1 + rng.int(3),
          settings: settings(rng),
          ...(rng.chance(0.3) ? { on: { click: action(rng) } } : {}),
        };
      if (rng.chance(0.5)) {
        np.place = {
          parent: rng.chance(0.1) ? id : anyId(),
          ...(rng.chance(0.3) ? { slot: rng.pick(SLOT_NAMES) } : {}),
          after: rng.chance(0.3) ? null : anyId(),
        };
      }
      if (rng.chance(0.2)) np.type = rng.pick(LEAF_TYPES);
      if (rng.chance(0.3)) {
        np.settings = rng.chance(0.3)
          ? { v: 1 + rng.int(3), all: settings(rng) }
          : {
              v: 1 + rng.int(2),
              set: settings(rng),
              ...(rng.chance(0.5) ? { unset: [rng.pick(SETTING_KEYS)] } : {}),
            };
      }
      if (rng.chance(0.2))
        np.on = { set: { [rng.pick(EVENTS)]: action(rng) }, unset: [rng.pick(EVENTS)] };
      if (rng.chance(0.1)) np.visibleWhen = rng.chance(0.5) ? null : expr(rng);
      if (rng.chance(0.1)) np.roles = rng.chance(0.5) ? null : roleList(rng);
      nodes[id] = np;
    }
    if (Object.keys(nodes).length > 0) p.nodes = nodes;
  }
  if (kind === 'field') {
    const ids = Array.isArray(base.options) ? (base.options as Obj[]).map((o) => String(o.id)) : [];
    const anyId = () => (ids.length > 0 && rng.chance(0.7) ? rng.pick(ids) : `o${rng.int(50)}`);
    const options: Obj = {};
    for (let i = rng.int(4); i > 0; i--) {
      const id = anyId();
      if (rng.chance(0.2)) {
        options[id] = null;
        continue;
      }
      const op: Obj = {};
      if (rng.chance(0.3)) op.add = true;
      if (rng.chance(0.6))
        op.label = { [rng.pick(['en', ...LANGS])]: rng.chance(0.3) ? null : word(rng) };
      if (rng.chance(0.5)) op.place = { after: rng.chance(0.3) ? null : anyId() };
      options[id] = op;
    }
    if (Object.keys(options).length > 0) p.options = options;
  }
  return p as ObjectPatch;
}

/** Bodies no format accepts, for L5 ("whatever the base"). */
export function oddBases(kind: ObjectKind, rng: Rng, patch: ObjectPatch): unknown[] {
  const ids = Object.keys(patch.nodes ?? {});
  const a = ids[0] ?? rng.id();
  const b = ids[1] ?? rng.id();
  return [
    null,
    0,
    'body',
    [],
    {},
    { root: 5, options: 'x', rules: 7, colors: [], name: 'n', title: null },
    { root: { id: a, children: 'x', slots: [] } },
    {
      root: {
        id: a,
        children: [{ id: a }, 5, null, { id: b, slots: { s: 3, t: [{ id: b }] } }],
        settings: 3,
        on: 4,
      },
    },
    { root: { id: b, slots: { all: [{ id: a, children: [] }] }, children: [] } },
    { options: [1, null, { id: 'o1' }, { id: 'o1', label: 5 }, { label: {} }], name: {} },
    { rules: { [rng.id()]: 5 }, grants: 'x', colors: { primary: 1 } },
    { steps: 5, start: [] },
    { steps: [1, null, { id: a }, { id: a, type: 'wait' }, [], { next: b }] },
    { ...genBody(kind, rng), extra: { deep: [1, 2, 3] } },
  ];
}

// ---------- the units of a patch, what they depend on, and the rows they reach ----------

/** The unit names a patch touches (3.4), read off the patch. */
export function unitNames(patch: ObjectPatch | null): string[] {
  if (!patch) return [];
  const out = new Set<string>([...Object.keys(patch.set ?? {}), ...(patch.unset ?? [])]);
  for (const [id, np] of Object.entries(patch.nodes ?? {})) {
    if (np === null || np.add) out.add(`node:${id}`);
    if (np === null) continue;
    if (np.place && !np.add) out.add(`node:${id}/place`);
    if (np.type !== undefined) out.add(`node:${id}/type`);
    if (np.settings && 'all' in np.settings) out.add(`node:${id}/settings`);
    else if (np.settings) {
      for (const k of [...Object.keys(np.settings.set ?? {}), ...(np.settings.unset ?? [])]) {
        out.add(`node:${id}/settings/${k}`);
      }
    }
    for (const ev of [...Object.keys(np.on?.set ?? {}), ...(np.on?.unset ?? [])])
      out.add(`node:${id}/on/${ev}`);
    if (np.visibleWhen !== undefined) out.add(`node:${id}/visibleWhen`);
    if (np.roles !== undefined) out.add(`node:${id}/roles`);
  }
  for (const [id, op] of Object.entries(patch.options ?? {})) {
    if (op === null || op.add) out.add(`option:${id}`);
    if (op === null || op.add) continue;
    if (op.place) out.add(`option:${id}/place`);
    for (const lang of Object.keys(op.label ?? {})) out.add(`option:${id}/label/${lang}`);
  }
  return [...out].sort();
}

/**
 * L3: what a patch touches and what its units stand on. A removed node takes what it holds; a
 * placed node stands on its parent, its sibling and that sibling's place, and takes the gap
 * after that sibling.
 */
export function footprint(base: Obj, patch: ObjectPatch): Set<string> {
  const out = new Set<string>();
  for (const p of [...Object.keys(patch.set ?? {}), ...(patch.unset ?? [])]) out.add(`path:${p}`);
  // A new step goes after the steps that are there: two patches that add steps share the end.
  const stepIds = new Set(Array.isArray(base.steps) ? base.steps.map((x) => own(x, 'id')) : []);
  for (const p of Object.keys(patch.set ?? {})) {
    const m = /^\/steps\/([^/]+)$/.exec(p);
    if (m && !stepIds.has(m[1])) out.add('steps:end');
  }
  const tree = indexTree(base.root);
  for (const [id, np] of Object.entries(patch.nodes ?? {})) {
    if (np === null || np.add || np.place) out.add(`node:${id}`);
    if (np === null) {
      const at = tree.get(id);
      for (const d of at ? subtree(at.node) : []) out.add(`node:${d}`);
      continue;
    }
    if (np.place) {
      const { parent, slot, after } = np.place;
      if (!np.add) out.add(`node:${id}/place`);
      out.add(`node:${parent}`);
      out.add(`gap:${parent}|${slot ?? ''}|${after ?? ''}`);
      if (after !== null) {
        out.add(`node:${after}`);
        out.add(`node:${after}/place`);
      }
    }
    if (np.type !== undefined) out.add(`node:${id}/type`);
    if (np.settings && 'all' in np.settings) out.add(`node:${id}/settings`);
    else if (np.settings) {
      for (const k of [...Object.keys(np.settings.set ?? {}), ...(np.settings.unset ?? [])]) {
        out.add(`node:${id}/settings/${k}`);
      }
    }
    for (const ev of [...Object.keys(np.on?.set ?? {}), ...(np.on?.unset ?? [])])
      out.add(`node:${id}/on/${ev}`);
    if (np.visibleWhen !== undefined) out.add(`node:${id}/visibleWhen`);
    if (np.roles !== undefined) out.add(`node:${id}/roles`);
  }
  for (const [id, op] of Object.entries(patch.options ?? {})) {
    if (op === null || op.add || op.place) out.add(`option:${id}`);
    if (op?.place) {
      if (!op.add) out.add(`option:${id}/place`);
      out.add(`ogap:${op.place.after ?? ''}`);
      if (op.place.after !== null) {
        out.add(`option:${op.place.after}`);
        out.add(`option:${op.place.after}/place`);
      }
    }
    for (const lang of op && !op.add ? Object.keys(op.label ?? {}) : [])
      out.add(`option:${id}/label/${lang}`);
  }
  return out;
}

/** L3: whether two footprints share nothing (a path and a path under it are shared). */
export function independent(a: Set<string>, b: Set<string>): boolean {
  for (const t of a) if (b.has(t)) return false;
  const one = (x: Set<string>, y: Set<string>) => {
    for (const t of x) {
      const whole = t === 'path:/root' ? 'node:' : t === 'path:/options' ? 'option:' : undefined;
      for (const u of y) {
        if (whole && u.startsWith(whole)) return false;
        if (t.startsWith('path:') && u.startsWith(`${t}/`)) return false;
        if (t.endsWith('/settings') && u.startsWith(`${t}/`)) return false;
      }
    }
    return true;
  };
  return one(a, b) && one(b, a);
}

/** The rows of the unit table a patch reaches. */
export function rowsOf(kind: ObjectKind, base: Obj, patch: ObjectPatch | null): string[] {
  if (!patch) return [];
  const out = new Set<string>();
  const text = new Set(['name', 'pluralName', 'label', 'title']);
  for (const [path, isSet] of [
    ...Object.keys(patch.set ?? {}).map((p) => [p, true] as const),
    ...(patch.unset ?? []).map((p) => [p, false] as const),
  ]) {
    const segs = path.split('/').slice(1);
    const member = segs[0] as string;
    if (kind === 'role' && member === 'rules') {
      if (segs.length === 2)
        out.add(
          isSet
            ? own(base.rules, segs[1] as string)
              ? '/rules/T:whole'
              : '/rules/T:add'
            : '/rules/T:remove',
        );
      else out.add(segs.length === 3 ? '/rules/T/action' : '/rules/T/fields/F');
    } else if (kind === 'role' && member === 'grants') out.add('/grants/key');
    else if (kind === 'workflow' && member === 'steps' && segs.length === 2) {
      const was = (Array.isArray(base.steps) ? base.steps : []).some(
        (x) => own(x, 'id') === segs[1],
      );
      out.add(isSet ? (was ? 'step:change' : 'step:add') : 'step:remove');
    } else if (kind === 'page' && path === '/root') {
      const same = own(patch.set?.['/root'], 'id') === own(base.root, 'id');
      out.add(same ? '/root:whole' : '/root:replaced');
    } else if (text.has(member) && segs.length === 2)
      out.add(`/${member}/${segs[1] === 'en' ? 'en' : 'other'}`);
    else out.add(path);
  }
  const tree = indexTree(base.root);
  for (const [id, np] of Object.entries(patch.nodes ?? {})) {
    if (np === null) {
      out.add('node:remove');
      continue;
    }
    if (np.add) out.add('node:add');
    if (np.place) {
      out.add(np.place.slot === undefined ? 'node:children' : 'node:slot');
      const was = tree.get(id);
      if (was && !np.add) {
        out.add(
          was.parent === np.place.parent && was.slot === np.place.slot
            ? 'node:reorder'
            : 'node:reparent',
        );
      }
    }
    if (np.type !== undefined) out.add('node:type');
    if (np.settings) out.add('all' in np.settings ? 'node:settings:v' : 'node:settings:key');
    if (np.on) out.add('node:on');
    if (np.visibleWhen !== undefined) out.add('node:visibleWhen');
    if (np.roles !== undefined) out.add('node:roles');
  }
  for (const op of Object.values(patch.options ?? {})) {
    if (op === null) out.add('option:remove');
    else if (op.add) out.add('option:add');
    else {
      if (op.label) out.add('option:label');
      if (op.place) out.add('option:place');
    }
  }
  return [...out];
}

/**
 * Every row of the unit table, by kind, as `rowsOf` names them; with the members written whole
 * where the units cannot say a change (`/root:whole`, `/options`).
 */
export const TABLE_ROWS: Record<ObjectKind, string[]> = {
  record_type: ['/name/en', '/name/other', '/pluralName/en', '/pluralName/other', '/labelFieldId'],
  field: [
    '/name/en',
    '/name/other',
    '/order',
    '/required',
    '/indexed',
    '/targetTypeId',
    '/options',
    'option:add',
    'option:remove',
    'option:label',
    'option:place',
  ],
  nav_item: ['/label/en', '/label/other', '/order', '/icon', '/parentId', '/pageId', '/roles'],
  page: [
    '/title/en',
    '/title/other',
    '/params',
    '/vars',
    '/roles',
    '/feature',
    '/root:replaced',
    '/root:whole',
    'node:add',
    'node:remove',
    'node:reorder',
    'node:reparent',
    'node:children',
    'node:slot',
    'node:type',
    'node:settings:key',
    'node:settings:v',
    'node:on',
    'node:visibleWhen',
    'node:roles',
  ],
  role: [
    '/name/en',
    '/name/other',
    '/grants/key',
    '/rules/T:add',
    '/rules/T:remove',
    '/rules/T/action',
    '/rules/T/fields/F',
    '/homePageId',
    '/order',
    '/audience',
  ],
  theme: ['/appName', '/shortName', '/colors/primary', '/colors/accent', '/logoFileId', '/icons'],
  // Part 8, 4.3: every top-level member is one unit, a step is one by its id; steps that stand
  // in another order are written whole (`/steps`).
  workflow: [...WORKFLOW_MEMBERS, '/steps', 'step:add', 'step:remove', 'step:change'],
  // Part 9 (§2.11): the name by language, every other member one unit.
  view: ['/name/en', '/name/other', ...VIEW_MEMBERS],
  // T09F (§2.12): the same; `kind` has one value, so no edit of a body the format accepts makes a
  // patch of it.
  data_source: ['/name/en', '/name/other', ...SOURCE_MEMBERS.filter((m) => m !== '/kind')],
};

// ---------- L1: what only a whole member can say ----------

const emptyObj = (v: unknown) => isObj(v) && Object.keys(v).length === 0;
const emptyList = (v: unknown) => Array.isArray(v) && v.length === 0;

/** Whether a node's shape (`on`, `children`, slots) can be said by units from the base's shape. */
function nodeShapeSayable(was: Obj | undefined, now: Obj): boolean {
  if (!was) {
    return (
      !emptyObj(now.on) &&
      !emptyList(now.children) &&
      !emptyObj(now.slots) &&
      !Object.values(isObj(now.slots) ? now.slots : {}).some(emptyList)
    );
  }
  // An `on` left empty goes; an empty one cannot be made or removed.
  if (canon(was.on) !== canon(now.on) && (emptyObj(was.on) || emptyObj(now.on))) return false;
  // `children` left empty goes; an empty one cannot be made or removed.
  if (emptyList(now.children) && !emptyList(was.children)) return false;
  if (emptyList(was.children) && now.children === undefined) return false;
  // A slot list is made by putting a node in it and stays when it is left empty.
  const wasSlots = isObj(was.slots) ? was.slots : undefined;
  const nowSlots = isObj(now.slots) ? now.slots : undefined;
  if (
    (wasSlots === undefined) !== (nowSlots === undefined) &&
    (emptyObj(nowSlots) || emptyObj(wasSlots))
  ) {
    return false;
  }
  if (wasSlots && !nowSlots) return false;
  for (const name of Object.keys(wasSlots ?? {}))
    if (!Object.hasOwn(nowSlots ?? {}, name)) return false;
  for (const [name, list] of Object.entries(nowSlots ?? {})) {
    if (!Object.hasOwn(wasSlots ?? {}, name) && emptyList(list)) return false;
  }
  return true;
}

/**
 * Whether every difference between two bodies can be said by the units of the table, so that
 * `diffBody` needs no member whole (`/root` of the same id, `/options`, `/colors`, an existing
 * `/rules/<typeId>`). Read off the format's shapes, not off `merge.ts`.
 */
export function sayable(kind: ObjectKind, base: Obj, edited: Obj): boolean {
  switch (kind) {
    case 'page': {
      const [a, b] = [base.root as Obj, edited.root as Obj];
      if (a.id !== b.id) return true;
      const before = indexTree(a);
      return [...indexTree(b).values()].every(({ node }) =>
        nodeShapeSayable(before.get(node.id as string)?.node, node),
      );
    }
    case 'field': {
      const [a, b] = [base.options, edited.options];
      if (a !== undefined && b === undefined) return false;
      return !(a === undefined && emptyList(b));
    }
    case 'theme': {
      const [a, b] = [base.colors, edited.colors];
      return canon(a) === canon(b) || !(emptyObj(a) || emptyObj(b));
    }
    case 'role':
      return Object.entries(isObj(edited.rules) ? edited.rules : {}).every(([typeId, rule]) => {
        const was = own(base.rules, typeId);
        if (!isObj(was) || !isObj(rule)) return true;
        return (
          canon(was.fields) === canon(rule.fields) ||
          !(emptyObj(was.fields) || emptyObj(rule.fields))
        );
      });
    case 'workflow': {
      // The units say a step changed where it stands, a step removed, and new steps after the
      // others in id order; not another order of the steps both bodies have.
      const [a, b] = [base.steps, edited.steps];
      if (!Array.isArray(a) || !Array.isArray(b)) return canon(a) === canon(b);
      const was = new Set(a.map((x) => own(x, 'id')));
      const kept = b.filter((x) => was.has(own(x, 'id'))).map((x) => own(x, 'id'));
      const now = new Set(kept);
      const order = a.map((x) => own(x, 'id')).filter((id) => now.has(id));
      const added = b.slice(kept.length).map((x) => own(x, 'id') as string);
      return (
        canon(kept) === canon(order) &&
        b.slice(0, kept.length).every((x) => was.has(own(x, 'id'))) &&
        added.every((id, i) => i === 0 || (added[i - 1] as string) < id)
      );
    }
    default:
      return true;
  }
}

/** The members a patch sets or removes whole although the units could say the change. */
export function wholeMembers(kind: ObjectKind, base: Obj, patch: ObjectPatch | null): string[] {
  if (!patch) return [];
  const paths = [...Object.keys(patch.set ?? {}), ...(patch.unset ?? [])];
  return paths.filter((p) => {
    if (kind === 'page' && p === '/root')
      return own(patch.set?.['/root'], 'id') === own(base.root, 'id');
    if (kind === 'field' && p === '/options') return true;
    if (kind === 'theme' && p === '/colors') return true;
    if (kind === 'workflow' && p === '/steps') return true;
    if (kind === 'role' && /^\/rules\/[^/]+$/.test(p)) {
      const typeId = p.split('/')[2] as string;
      return isObj(own(base.rules, typeId)) && isObj(own(patch.set, p));
    }
    return false;
  });
}

// ---------- L4: the tenant's value of a unit ----------

function optionsIn(body: Obj): { ids: string[]; byId: Map<string, Obj> } {
  const list = Array.isArray(body.options) ? (body.options as Obj[]) : [];
  return {
    ids: list.map((o) => o.id as string),
    byId: new Map(list.map((o) => [o.id as string, o])),
  };
}

/**
 * Where the merged body must have a node the tenant placed: under its parent in the tenant's
 * body when that is there, right after the nearest earlier sibling of the tenant's body that is
 * in the same list (first when none is); otherwise under the nearest ancestor that is there.
 */
function placeHolds(
  id: string,
  mine: Map<string, At>,
  merged: Map<string, At>,
  mergedRoot: string,
): boolean {
  const at = merged.get(id);
  const was = mine.get(id);
  if (!at || !was) return false;
  let parent = was.parent;
  let slot = was.slot;
  let direct = true;
  while (parent !== null && !merged.has(parent)) {
    slot = (mine.get(parent) as At).slot;
    parent = (mine.get(parent) as At).parent;
    direct = false;
  }
  if (parent === null) return at.parent === mergedRoot;
  if (at.parent !== parent || at.slot !== slot) return false;
  if (!direct) return true;
  const siblings = idsIn((mine.get(was.parent as string) as At).node, was.slot);
  let expected: string | null = null;
  for (let j = siblings.indexOf(id) - 1; j >= 0; j--) {
    const z = merged.get(siblings[j] as string);
    if (z && z.parent === parent && z.slot === slot) {
      expected = siblings[j] as string;
      break;
    }
  }
  const list = idsIn((merged.get(parent) as At).node, slot);
  const i = list.indexOf(id);
  return (i > 0 ? list[i - 1] : null) === expected;
}

/** L4: whether the merged body has the tenant's value of a unit; null when it does, else why not. */
export function tenantValueHolds(unit: MergeUnit, mine: Obj, merged: Obj): string | null {
  const name = unit.unit;
  const eq = (a: unknown, b: unknown) => canon(a) === canon(b);
  if (name.startsWith('/')) {
    return eq(atPointer(mine, name), atPointer(merged, name)) ? null : `${name}: value`;
  }
  if (name.startsWith('option:')) {
    const [id = '', part, lang] = name.slice('option:'.length).split('/');
    const a = optionsIn(mine);
    const b = optionsIn(merged);
    const placed = () => {
      let expected: string | null = null;
      for (let j = a.ids.indexOf(id) - 1; j >= 0; j--) {
        if (b.byId.has(a.ids[j] as string)) {
          expected = a.ids[j] as string;
          break;
        }
      }
      const i = b.ids.indexOf(id);
      return i >= 0 && (i > 0 ? b.ids[i - 1] : null) === expected;
    };
    if (part === undefined) {
      if (!a.byId.has(id)) return b.byId.has(id) ? `${name}: still there` : null;
      return b.byId.has(id) && eq(a.byId.get(id), b.byId.get(id)) && placed()
        ? null
        : `${name}: option`;
    }
    if (part === 'place') return placed() ? null : `${name}: place`;
    return eq(own(a.byId.get(id)?.label, lang ?? ''), own(b.byId.get(id)?.label, lang ?? ''))
      ? null
      : `${name}: label`;
  }
  const [id = '', part, ...rest] = name.slice('node:'.length).split('/');
  const key = rest.join('/');
  const a = indexTree(mine.root);
  const b = indexTree(merged.root);
  const mergedRoot = (merged.root as Obj).id as string;
  const node = b.get(id)?.node;
  const was = a.get(id)?.node;
  if (part === undefined) {
    if (!was) return node ? `${name}: still there` : null;
    if (!node || !eq(ownMembers(was), ownMembers(node))) return `${name}: node`;
    return placeHolds(id, a, b, mergedRoot) ? null : `${name}: place`;
  }
  if (!node || !was) return `${name}: missing`;
  switch (part) {
    case 'place':
      return placeHolds(id, a, b, mergedRoot) ? null : `${name}: place`;
    case 'settings':
      if (key === '') {
        return eq([was.v, was.settings], [node.v, node.settings]) ? null : `${name}: settings`;
      }
      return eq(own(was.settings, key), own(node.settings, key)) ? null : `${name}: setting`;
    case 'on':
      return eq(own(was.on, key), own(node.on, key)) ? null : `${name}: event`;
    default:
      return eq(was[part as string], node[part as string]) ? null : `${name}: ${part}`;
  }
}
