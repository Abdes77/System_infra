// `checkScreen`: a screen a model or a person wrote, judged for the person who asks. It answers a
// clean `ScreenDoc` or a list of issues, and it is pure: it reads the resolved configuration, the
// policy and the features of that person, never the database. `trimScreen`: a screen cut to what
// another person may see, by the same functions; it asks that person's record store about the
// records the screen names. `probeScreen`, at the end of the file: the queries of a checked screen
// tried once, small, on the person's own record store, because a screen may be allowed and not work.
//
// An issue never tells whether a hidden thing exists. A record type, field, view or block the
// person may not see and one that never existed take the same way through this file, so they give
// the same code at the same path and the same number of issues. A path holds member names of the
// catalogue and positions only: of a language, a slot or an unknown member, which are the writer's
// text, it says nothing.
import {
  SCREEN_BLOCKS,
  SCREEN_LIMITS,
  type ScreenBlockType,
  type ScreenDoc,
  type ScreenDraft,
  type ScreenDraftNode,
  screenDraftSchema,
  screenSchema,
} from '@erp/api-contract/screen';
import {
  type BlockNode,
  conditionFields,
  ID_PATTERN,
  LANGUAGE_PATTERN,
  type ResolvedRecordType,
  viewFieldRefs,
} from '@erp/config';
import { ForbiddenError, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  ExprError,
  filterIssue,
  GET_MANY_IDS_MAX,
  type GroupBy,
  type ListQuery,
  type Measure,
  NotFoundError,
  QueryLimitError,
  type RecordTypeDef,
  type Sort,
  type TotalsQuery,
} from '@erp/records';
import { type Expr, parseExpr } from '@erp/records/expr';
import { FIELD_TYPES, type FieldTypeKey, SYSTEM_FIELDS } from '@erp/records/model';
import type { z } from 'zod';
import { blockTypesOn, type CatalogueEntry, settingsSchema } from '../ai/builder-help.ts';
import type { TenantContext } from '../middleware/context.ts';
import { type FilterLiteral, filterLiterals, SCREEN_REFS, type ScreenRef } from './screen-refs.ts';
import { lackedSettings, lacksColumns, readsVersion } from './screen-versions.ts';

/** What the screens read of the context of a request. */
export type ScreenContext = Pick<
  TenantContext,
  'config' | 'policy' | 'schema' | 'features' | 'store'
>;
type Access = Omit<ScreenContext, 'store'>;

export type ScreenIssueCode =
  /** The four of `screenDraftSchema`. */
  | 'shape'
  | 'too_many_blocks'
  | 'too_deep'
  | 'too_large'
  /** A block a screen may not hold, one whose feature is off, one that does not exist. */
  | 'block'
  /** Children or slots the block does not have. */
  | 'slots'
  | 'settings'
  | 'filter'
  /** A field the person sees, of a type that cannot be used in this place. */
  | 'field_type'
  /** A record type, field, view or record that does not exist or that the person may not see. */
  | 'not_available'
  /** Only of `probeScreen`: the record store refused a query of the block. */
  | 'query_refused'
  /** Only of `probeScreen`: a query of the block took too long. */
  | 'too_slow';

/** `path` like `root.children.0.settings.columns.1.field`; the document itself is `''`. */
export interface ScreenIssue {
  path: string;
  code: ScreenIssueCode;
}

/** More issues than this say nothing new. */
const ISSUES_MAX = 20;
/** The variables a filter of a screen may name: a screen has no page, so no page variables. */
const FILTER_VARS: ReadonlySet<unknown> = new Set(['user.id', 'now', 'today']);

type Path = readonly (string | number)[];
type Members = Record<string, unknown>;
const isObject = (x: unknown): x is Members =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

// ---------- the blocks a screen may hold ----------

/** A block type as the check needs it: its catalogue entry and what its settings refer to. */
export interface ScreenBlock {
  entry: CatalogueEntry;
  refs: Readonly<Record<string, ScreenRef>>;
}
export type ScreenBlocks = ReadonlyMap<string, ScreenBlock>;

/** The blocks of `SCREEN_BLOCKS` whose feature is on. */
export function screenBlocks(features: readonly string[]): ScreenBlocks {
  const allowed: ReadonlySet<string> = new Set(SCREEN_BLOCKS);
  return new Map(
    blockTypesOn(features)
      .filter((entry) => allowed.has(entry.type))
      .map((entry) => [entry.type, { entry, refs: SCREEN_REFS[entry.type as ScreenBlockType] }]),
  );
}

// ---------- what this person may see ----------

/** A record type the person may read, as they see it and as the record store knows it. */
interface ReadableType {
  seen: ResolvedRecordType;
  def: RecordTypeDef;
}

/**
 * The type `id` when the person may read it; the configuration also holds types only created. Its
 * fields are those the configuration shows and the policy does not hide: the configuration knows
 * the roles of a person, not their units and groups, for which the policy may refuse one of these
 * roles and then hide what only that role showed (F-TAS10-1). The record store follows the policy.
 */
function readableType(ctx: Access, id: string): ReadableType | undefined {
  const seen = ctx.config.recordTypes.find((t) => t.id === id);
  const def = ctx.schema.types.find((t) => t.id === id);
  const policy = ctx.policy.types[id];
  if (!seen || !def || policy?.read.allow !== true) return undefined;
  const hidden: ReadonlySet<string> = new Set(policy.hidden);
  const fields = seen.fields.filter((f) => !hidden.has(f.id));
  return { seen: { ...seen, fields }, def };
}

/** The record type of a unit; else what is wrong with the `typeId` in it. */
function unitType(ctx: Access, unit: Members): ReadableType | 'settings' | 'not_available' {
  const id = unit.typeId;
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) return 'settings';
  return readableType(ctx, id) ?? 'not_available';
}

/** The type of the field `ref` as the person sees it; undefined for a hidden or unknown field. */
function visibleFieldType(type: ResolvedRecordType, ref: string): FieldTypeKey | undefined {
  if (Object.hasOwn(SYSTEM_FIELDS, ref)) {
    return SYSTEM_FIELDS[ref as keyof typeof SYSTEM_FIELDS].type;
  }
  // A field only the draft has (a preview): the record store does not know it.
  return type.fields.find((f) => f.id === ref && !f.unpublished)?.type;
}

const isSum = (fn: unknown): boolean => fn === 'sum' || fn === 'avg';

/** What is wrong with a setting that names a field; `holder` is the object the setting is in. */
function fieldIssue(
  type: ResolvedRecordType,
  ref: Extract<ScreenRef, { is: 'field' }>,
  name: string,
  holder: Members,
): ScreenIssueCode | null {
  const fieldType = visibleFieldType(type, name);
  if (fieldType === undefined) return 'not_available';
  const can = FIELD_TYPES[fieldType];
  const fits = {
    column: () => !isSum(holder.total) || can.totalable,
    // A board has no `fn`: the only type its table takes, money, can be added up.
    measure: () => !isSum(holder.fn) || can.totalable,
    sort: () => can.sortable || name === 'id',
    group: () => (holder.period === undefined ? can.groupable : can.periods),
    place: () => true,
  }[ref.use]();
  return fits && (ref.types?.includes(fieldType) ?? true) ? null : 'field_type';
}

/** The names of the variables of a filter. */
function varsOf(filter: Expr): unknown[] {
  const out: unknown[] = [];
  const stack: unknown[] = [filter.root];
  while (stack.length > 0) {
    const x = stack.pop();
    if (Array.isArray(x)) stack.push(...x);
    else if (isObject(x)) {
      if ('var' in x) out.push(x.var);
      else stack.push(...Object.values(x));
    }
  }
  return out;
}

/** What is wrong with a filter on `type`: one answer, however many fields are at fault. */
function filterFault(ctx: Access, type: ReadableType, filter: unknown): ScreenIssueCode | null {
  let expr: Expr;
  try {
    expr = parseExpr(filter);
  } catch {
    return 'filter';
  }
  if (varsOf(expr).some((name) => !FILTER_VARS.has(name))) return 'filter';
  // First every field that cannot be seen: whatever else is wrong with the filter, a hidden and an
  // unknown field then give the same answer.
  if (conditionFields(expr).some((id) => visibleFieldType(type.seen, id) === undefined)) {
    return 'not_available';
  }
  const hidden = type.def.fields
    .map((f) => f.id)
    .filter((id) => visibleFieldType(type.seen, id) === undefined);
  const reason = filterIssue(ctx.schema, type.def, expr, new Set(hidden));
  if (reason === null) return null;
  return reason === 'unknown_field' ? 'not_available' : 'filter';
}

/** What is wrong with a setting that refers to something of the record type of its unit. */
function referenceIssue(ctx: Access, type: ReadableType, leaf: Leaf): ScreenIssueCode | null {
  const { ref, value, holder } = leaf;
  switch (ref.is) {
    case 'field':
      return typeof value === 'string' ? fieldIssue(type.seen, ref, value, holder) : 'settings';
    case 'filter':
      return filterFault(ctx, type, value);
    case 'view': {
      // The configuration gives no view that names a field it hides; one that names a field only
      // the policy hides (F-TAS10-1) is no view of this person either.
      const view = ctx.config.views?.find((v) => v.id === value && v.typeId === type.seen.id);
      const seen = view
        ? viewFieldRefs(view).every(({ field }) => visibleFieldType(type.seen, field) !== undefined)
        : false;
      return seen ? null : 'not_available';
    }
    case 'record':
      // Whether it can be read is asked by whoever has the store.
      return typeof value === 'string' && ID_PATTERN.test(value) ? null : 'settings';
    default:
      return null;
  }
}

// ---------- the settings of a block, by the table of what they refer to ----------

/**
 * The paths of a table as a tree. The members of an object are looked up one by one: compared as
 * text, a member named `measure.fn` would pass for the member `fn` of `measure`.
 */
interface RefTree {
  ref?: ScreenRef;
  items?: RefTree;
  members: Map<string, RefTree>;
}

/** The trees made so far: a table never changes. */
const refTrees = new WeakMap<Readonly<Record<string, ScreenRef>>, RefTree>();

function refTree(refs: Readonly<Record<string, ScreenRef>>): RefTree {
  const known = refTrees.get(refs);
  if (known) return known;
  const root: RefTree = { members: new Map() };
  for (const [path, ref] of Object.entries(refs)) {
    let at = root;
    for (const step of path.replaceAll('[]', '.[]').split('.')) {
      let next = step === '[]' ? at.items : at.members.get(step);
      if (!next) {
        next = { members: new Map() };
        if (step === '[]') at.items = next;
        else at.members.set(step, next);
      }
      at = next;
    }
    at.ref = ref;
  }
  refTrees.set(refs, root);
  return root;
}

/** The path as far as the table explains it: what follows is the writer's text (a language). */
function explained(tree: RefTree, path: readonly PropertyKey[]): Path {
  const out: (string | number)[] = [];
  let at: RefTree | undefined = tree;
  for (const step of path) {
    at = typeof step === 'number' ? at.items : at.members.get(String(step));
    if (!at) break;
    out.push(typeof step === 'number' ? step : String(step));
  }
  return out;
}

/** A setting the table explains. */
interface Leaf {
  ref: ScreenRef;
  path: Path;
  value: unknown;
  /** The object it is a member of, or its list is. */
  holder: Members;
  /** The object that holds the `typeId` it belongs to, and the path of that object. */
  unit: { at: Members; path: Path };
}

/** Every setting in document order; `refuse` is called for each object the table is at odds with. */
function leavesOf(tree: RefTree, settings: Members, refuse: (path: Path) => void): Leaf[] {
  const out: Leaf[] = [];
  const walk = (at: RefTree, value: unknown, path: Path, holder: Members, unit: Leaf['unit']) => {
    if (at.ref) {
      out.push({ ref: at.ref, path, value, holder, unit });
    } else if (at.items && Array.isArray(value)) {
      for (const [i, x] of value.entries()) walk(at.items, x, [...path, i], holder, unit);
    } else if (!at.items && isObject(value)) {
      const own = at.members.get('typeId')?.ref?.is === 'type' ? { at: value, path } : unit;
      const field = at.members.get('field')?.ref;
      if (field?.is === 'field' && field.use === 'measure') {
        if (isSum(value.fn) && !Object.hasOwn(value, 'field')) refuse([...path, 'field']);
      }
      for (const [key, x] of Object.entries(value)) {
        const member = at.members.get(key);
        if (member) walk(member, x, [...path, key], value, own);
        else refuse(path);
      }
    } else refuse(path);
  };
  walk(tree, settings, [], settings, { at: settings, path: [] });
  return out;
}

// ---------- the check ----------

/** The issues of the shape: their messages are codes and their paths neutral. */
const shapeIssues = (error: z.ZodError): ScreenIssue[] =>
  error.issues
    .slice(0, ISSUES_MAX)
    .map((i) => ({ path: i.path.map(String).join('.'), code: i.message as ScreenIssueCode }));

/** The settings as they are judged: the writer may leave out what the server makes. */
function judgedSettings(refs: ScreenBlock['refs'], settings: Members): Members {
  const made = refs.variable?.is === 'made' && !Object.hasOwn(settings, 'variable');
  return made ? { ...settings, variable: 't' } : settings;
}

/** The ids of the tabs of a `tabs` block, in their order; undefined where there is none. */
function tabIds(node: ScreenDraftNode): unknown[] {
  if (node.type !== 'tabs' || !Array.isArray(node.settings.tabs)) return [];
  return node.settings.tabs.map((tab) => (isObject(tab) ? tab.id : undefined));
}

/** The nodes below a node with their paths. A slot is named as `withMadeIds` names it. */
function nodesBelow(node: ScreenDraftNode, path: Path): [ScreenDraftNode, Path][] {
  const tabs = tabIds(node);
  return [
    ...(node.children ?? []).map((n, i): [ScreenDraftNode, Path] => [n, [...path, 'children', i]]),
    ...Object.entries(node.slots ?? {}).flatMap(([name, nodes], position) => {
      const tab = tabs.indexOf(name);
      const slot = tab < 0 ? position : `tab${tab + 1}`;
      return nodes.map((n, i): [ScreenDraftNode, Path] => [n, [...path, 'slots', slot, i]]);
    }),
  ];
}

type Refuse = (path: Path, code: ScreenIssueCode) => void;

/** What is wrong with a node of a block the screen may hold, without the nodes below it. */
function judgeBlock(
  ctx: Access,
  block: ScreenBlock,
  node: ScreenDraftNode,
  refuse: Refuse,
  issueOf: typeof referenceIssue = referenceIssue,
): void {
  const { entry, refs } = block;
  if (node.v !== undefined && !readsVersion(entry, node.v)) refuse(['v'], 'settings');
  if (node.children && entry.slots !== 'children') refuse(['children'], 'slots');
  if (node.slots) {
    const tabs = tabIds(node);
    const known = Object.keys(node.slots).every((name) => tabs.includes(name));
    if (node.type !== 'tabs' || !known) refuse(['slots'], 'slots');
  }

  const settings = judgedSettings(refs, node.settings);
  const tree = refTree(refs);
  const refuseAt = (below: Path, code: ScreenIssueCode = 'settings') =>
    refuse(['settings', ...below], code);
  for (const issue of settingsSchema(entry).safeParse(settings).error?.issues ?? []) {
    refuseAt(explained(tree, issue.path));
  }
  for (const member of lackedSettings(node.type, settings)) refuseAt([member]);
  const leaves = leavesOf(tree, settings, refuseAt);
  if (lacksColumns(node.type, settings)) refuseAt(['columns']);
  /** By unit: a field shown twice and a tab id used twice. */
  const used = new Map<Members, Set<unknown>>();
  for (const { ref, path: at, value, unit } of leaves) {
    if (ref.is === 'refused') refuseAt(at);
    if (ref.is === 'text' && isObject(value)) {
      if (!Object.keys(value).every((key) => LANGUAGE_PATTERN.test(key))) refuseAt(at);
    }
    // A list, a board's card and a detail show a field once. An optional member of its own (a
    // calendar's title or colour) may name the field another one names.
    const once = ref.is === 'field' && ref.use === 'column' && isInList(at, unit.path);
    if (once || (ref.is === 'made' && ref.as === 'tab')) {
      const seen = used.get(unit.at) ?? new Set();
      used.set(unit.at, seen);
      if (seen.has(value)) refuseAt(at);
      seen.add(value);
    }
  }

  const types = new Map<Members, ReadableType | null>();
  const typeOf = ({ at, path: below }: Leaf['unit']): ReadableType | null => {
    let type = types.get(at);
    if (type === undefined) {
      const found = unitType(ctx, at);
      if (typeof found === 'string') refuseAt([...below, 'typeId'], found);
      type = typeof found === 'string' ? null : found;
      types.set(at, type);
    }
    return type;
  };
  for (const leaf of leaves) {
    if (!OF_A_TYPE.has(leaf.ref.is)) continue;
    const type = typeOf(leaf.unit);
    const code = type && issueOf(ctx, type, leaf);
    if (code) refuseAt(leaf.path, code);
  }
}

/** `checkScreen` with the blocks given: what a screen may hold and what the settings refer to. */
export function checkScreenWith(
  ctx: Access,
  input: unknown,
  blocks: ScreenBlocks,
): { screen: ScreenDoc } | { issues: ScreenIssue[] } {
  const shape = screenDraftSchema.safeParse(plainJson(input));
  if (!shape.success) return { issues: shapeIssues(shape.error) };

  /** By path: the first thing said of a place is the one that counts. */
  const issues = new Map<string, ScreenIssueCode>();
  const refuse: Refuse = (path, code) => {
    const at = path.join('.');
    if (!issues.has(at)) issues.set(at, code);
  };

  const checkNode = (node: ScreenDraftNode, path: Path): void => {
    if (issues.size >= ISSUES_MAX) return;
    const block = blocks.get(node.type);
    if (!block) refuse(path, 'block');
    else judgeBlock(ctx, block, node, (below, code) => refuse([...path, ...below], code));
    for (const [below, at] of nodesBelow(node, path)) checkNode(below, at);
  };
  checkNode(shape.data.root, ['root']);
  if (issues.size > 0) {
    return { issues: [...issues].slice(0, ISSUES_MAX).map(([path, code]) => ({ path, code })) };
  }

  // The ids made are longer than those a writer chose or left out: the size is judged again.
  const result = screenSchema.safeParse(withMadeIds(shape.data, blocks));
  return result.success ? { screen: result.data } : { issues: shapeIssues(result.error) };
}

/** What refers to something of a record type, or is the type itself. */
const OF_A_TYPE: ReadonlySet<ScreenRef['is']> = new Set([
  'type',
  'field',
  'filter',
  'view',
  'record',
]);

/** Whether a setting is, or is in, an entry of a list below the object of its unit. */
const isInList = (path: Path, unit: Path): boolean =>
  path.slice(unit.length).some((step) => typeof step === 'number');

/**
 * A copy of `input` as plain JSON, so that everything after it reads one unchanging document that
 * is not the caller's. The input itself is read here once and never given back: a getter or a
 * proxy could answer the check with one field and the finished screen with another. What is too
 * large becomes its JSON as one text, what is no JSON an object that fails with the same error:
 * the schema refuses both, with the code it has for the input.
 */
export function plainJson(input: unknown): unknown {
  try {
    const json = JSON.stringify(input);
    return json === undefined || json.length > SCREEN_LIMITS.bytes ? json : JSON.parse(json);
  } catch (error) {
    return {
      toJSON: () => {
        throw error;
      },
    };
  }
}

/**
 * The screen with every id made here, so that nothing a writer put into an id stays: a new id for
 * each node, `tab1`, `tab2`, ... for the tabs with their slots renamed, and the variable of a
 * `tabs` block from the node's new id. A missing `v` becomes the catalogue's. A slot without a tab
 * is left out. `screen` is one whose settings the check accepts; it is not changed.
 */
export function withMadeIds(screen: ScreenDraft, blocks: ScreenBlocks): ScreenDoc {
  const make = (node: ScreenDraftNode): BlockNode => {
    const id = newId();
    const tabs = tabIds(node);
    const { children, slots, type } = node;
    const settings =
      type === 'tabs'
        ? {
            ...node.settings,
            tabs: (node.settings.tabs as Members[]).map((tab, i) => ({
              ...tab,
              id: `tab${i + 1}`,
            })),
            variable: `t${id.replaceAll('-', '')}`,
          }
        : node.settings;
    return {
      id,
      type,
      v: node.v ?? blocks.get(type)?.entry.version ?? 1,
      settings,
      ...(children && { children: children.map(make) }),
      ...(slots && {
        slots: Object.fromEntries(
          Object.entries(slots)
            .filter(([name]) => tabs.includes(name))
            .map(([name, nodes]) => [`tab${tabs.indexOf(name) + 1}`, nodes.map(make)]),
        ),
      }),
    };
  };
  return { format: 1, title: screen.title, root: make(screen.root) };
}

/**
 * Judges anything as a screen for the person of `ctx`: a clean screen this person may draw, with
 * ids made here, or at most 20 issues in document order. The input is not changed.
 */
export function checkScreen(
  ctx: Access,
  input: unknown,
): { screen: ScreenDoc } | { issues: ScreenIssue[] } {
  return checkScreenWith(ctx, input, screenBlocks(ctx.features));
}

// ---------- the cut ----------

/** For whom a screen is cut, and how. */
interface Cut {
  ctx: Access;
  blocks: ScreenBlocks;
  dropText: boolean;
  /** What `cutHidden` said of each node. */
  hidden: ReadonlyMap<ScreenDraftNode, number | null>;
  /** How much `cutHidden` took out of each unit it left. */
  taken: Map<Members, number>;
  /** Whether the person reads this record. */
  reads: (typeId: string, id: unknown) => boolean;
}

/** The settings that refer to something of a record type, by the unit they belong to. */
function unitsOf(leaves: readonly Leaf[]): Map<Members, Leaf[]> {
  const units = new Map<Members, Leaf[]>();
  for (const leaf of leaves) {
    if (!OF_A_TYPE.has(leaf.ref.is)) continue;
    const unit = units.get(leaf.unit.at);
    if (unit) unit.push(leaf);
    else units.set(leaf.unit.at, [leaf]);
  }
  return units;
}

/** The list at `path`, which leads through what `leavesOf` has walked. */
const listAt = (settings: Members, path: Path): unknown[] =>
  path.reduce<unknown>((at, step) => (at as Members)[step], settings) as unknown[];

/**
 * Takes the settings `gone` of one unit out, each with the entry of the list it is in, and gives
 * their number. An entry whose own list is empty by that (a section without fields) goes too and
 * counts one, whatever it held.
 */
function takeEntries(settings: Members, gone: readonly Leaf[]): number {
  let removed = 0;
  const taken = new Map<unknown[], number>();
  // From the last to the first: the positions of those still to go stay right.
  for (const { path, holder, unit } of gone.toReversed()) {
    const isEntry = (step: string | number, i: number) =>
      i >= unit.path.length && typeof step === 'number';
    const at = path.findLastIndex(isEntry);
    removed++;
    if (at < 0) {
      delete holder[path.at(-1) as string];
      continue;
    }
    const list = listAt(settings, path.slice(0, at));
    list.splice(path[at] as number, 1);
    taken.set(list, (taken.get(list) ?? 0) + 1);
    const outer = path.slice(0, at).findLastIndex(isEntry);
    if (list.length === 0 && outer >= 0) {
      listAt(settings, path.slice(0, outer)).splice(path[outer] as number, 1);
      removed += 1 - (taken.get(list) as number);
    }
  }
  return removed;
}

/**
 * Takes out of `settings` what `judge` says of each unit: the whole unit for null, else the
 * settings it lists. Gives the number of what went, or null when no unit is left. `taken` holds
 * how much went of each unit: one that goes later counts one, and what it had lost no more.
 */
function takeOut(
  settings: Members,
  leaves: readonly Leaf[],
  taken: Map<Members, number>,
  judge: (unit: Members, leaves: readonly Leaf[]) => Leaf[] | null,
): number | null {
  const units = unitsOf(leaves);
  let removed = 0;
  let left = units.size;
  for (const [unit, own] of [...units].toReversed()) {
    const gone = judge(unit, own);
    const before = taken.get(unit) ?? 0;
    if (gone) {
      const count = takeEntries(settings, gone);
      taken.set(unit, before + count);
      removed += count;
    } else {
      removed += 1 - before;
      left--;
      const { path } = (own[0] as Leaf).unit;
      if (path.length > 0) listAt(settings, path.slice(0, -1)).splice(path.at(-1) as number, 1);
    }
  }
  return units.size > 0 && left === 0 ? null : removed;
}

/** What of a unit the person may not see: columns go alone, anything else takes the unit. */
function hiddenIn(
  ctx: Access,
  unit: Members,
  leaves: readonly Leaf[],
  issueOf: typeof referenceIssue,
): Leaf[] | null {
  const type = unitType(ctx, unit);
  if (type === 'not_available') return null;
  // Not the form of an id: `judgeBlock` refuses the block.
  if (type === 'settings') return [];
  const gone = leaves.filter((leaf) => issueOf(ctx, type, leaf) === 'not_available');
  return gone.every(({ ref }) => ref.is === 'field' && ref.use === 'column') ? gone : null;
}

/**
 * Whether a literal of an accepted filter on `type` may stay: a record only when the person reads
 * it, and with `dropText` nothing that can be the sender's text. The type of the field decides,
 * and what nobody thought of goes. That the literal has the form of a boolean, a date or a time
 * was seen when the filter was accepted.
 */
function literalStays(cut: Cut, type: ReadableType, { value, field }: FilterLiteral): boolean {
  // Compared with no field it may still be the id of a record, and nobody can say of which type.
  if (!field) return !cut.dropText && !isId(value);
  const own = type.seen.fields.find((f) => f.id === field.ref);
  switch (field.type) {
    case 'reference':
    case 'multiReference': {
      const target = field.ref === 'id' ? type.seen.id : own?.targetTypeId;
      return target !== undefined && cut.reads(target, value);
    }
    case 'boolean':
    case 'date':
    case 'dateTime':
      return true;
    case 'choice':
    case 'multiChoice':
      return !cut.dropText || (own?.options?.some((o) => o.id === value) ?? false);
    default:
      return !cut.dropText;
  }
}

const isId = (value: unknown): value is string =>
  typeof value === 'string' && ID_PATTERN.test(value);

/** Whether everything the unit names by value may stay: its record and the literals of its filter. */
function valuesStay(cut: Cut, unit: Members, leaves: readonly Leaf[]): boolean {
  const type = unitType(cut.ctx, unit);
  if (typeof type === 'string') return false;
  return leaves.every(({ ref, value }) => {
    if (ref.is === 'record') return cut.reads(type.seen.id, value);
    if (ref.is !== 'filter') return true;
    const literals = filterLiterals(parseExpr(value), (id) => visibleFieldType(type.seen, id));
    return literals.every((literal) => literalStays(cut, type, literal));
  });
}

/** Whether the block's settings must have the setting at `path`. */
function isRequired(entry: CatalogueEntry, path: Path): boolean {
  interface Schema {
    properties?: Record<string, Schema>;
    items?: Schema;
    required?: string[];
  }
  let at: Schema | undefined = entry.settings;
  for (const step of path.slice(0, -1)) {
    at = typeof step === 'number' ? at?.items : at?.properties?.[step];
  }
  return at?.required?.includes(String(path.at(-1))) ?? false;
}

/** Every setting of an accepted block; what the table does not explain `judgeBlock` refuses. */
const settingsOf = (block: ScreenBlock, node: ScreenDraftNode): Leaf[] =>
  leavesOf(refTree(block.refs), node.settings, () => {});

/**
 * Takes out of the settings of `node` and of those below it what the person may not see. For each
 * node the number of what went, or null: the block goes. A node that cannot stay whatever becomes
 * of the others, because the one above it takes it along, is left out.
 */
function cutHidden(
  ctx: Access,
  blocks: ScreenBlocks,
  root: ScreenDraftNode,
  taken: Map<Members, number>,
): Map<ScreenDraftNode, number | null> {
  const out = new Map<ScreenDraftNode, number | null>();
  // A filter is asked about twice, by `hiddenIn` and by `judgeBlock`, and is the costly part.
  const filters = new Map<unknown, ScreenIssueCode | null>();
  const issueOf: typeof referenceIssue = (_, type, leaf) => {
    if (leaf.ref.is !== 'filter') return referenceIssue(ctx, type, leaf);
    let code = filters.get(leaf.value);
    if (code === undefined) {
      code = referenceIssue(ctx, type, leaf);
      // Only an object is one and the same place of the document.
      if (isObject(leaf.value)) filters.set(leaf.value, code);
    }
    return code;
  };
  const visit = (node: ScreenDraftNode): void => {
    const block = blocks.get(node.type);
    let removed: number | null = null;
    if (block) {
      const leaves = settingsOf(block, node);
      removed = takeOut(node.settings, leaves, taken, (unit, own) =>
        hiddenIn(ctx, unit, own, issueOf),
      );
      if (removed !== null) {
        const refuse = () => {
          removed = null;
        };
        judgeBlock(ctx, block, node, refuse, issueOf);
      }
    }
    out.set(node, removed);
    if (removed !== null) for (const nodes of Object.values(node.slots ?? {})) nodes.forEach(visit);
    if (removed !== null || holdsChildren(block)) node.children?.forEach(visit);
  };
  visit(root);
  return out;
}

const holdsChildren = (block: ScreenBlock | undefined): boolean =>
  block?.entry.slots === 'children';

/**
 * Takes out of the settings of a node what it names by value and may not, and with `dropText` the
 * sender's text; the number of what went, less what `cutHidden` counted of a unit that goes now,
 * or null: the block goes.
 */
function cutValues(cut: Cut, block: ScreenBlock, node: ScreenDraftNode): number | null {
  const { settings } = node;
  const removed = takeOut(settings, settingsOf(block, node), cut.taken, (unit, own) =>
    valuesStay(cut, unit, own) ? [] : null,
  );
  if (removed === null || !cut.dropText) return removed;
  if (node.type === 'text' && Object.keys(settings.text as Members).length > 0) return null;
  for (const { ref, path, holder } of settingsOf(block, node)) {
    if (ref.is !== 'text') continue;
    const key = path.at(-1) as string;
    if (isRequired(block.entry, path)) holder[key] = {};
    else delete holder[key];
  }
  return removed;
}

/** What is left of nodes, and the number of what went. */
interface Left {
  nodes: ScreenDraftNode[];
  removed: number;
}

function cutNodes(cut: Cut, nodes: readonly ScreenDraftNode[]): Left {
  const all = nodes.map((node) => cutNode(cut, node));
  return {
    nodes: all.flatMap((left) => left.nodes),
    removed: all.reduce((sum, left) => sum + left.removed, 0),
  };
}

/** Cuts a node, which is changed, and those below it: `nodes` holds one node or none. */
function cutNode(cut: Cut, node: ScreenDraftNode): Left {
  const block = cut.blocks.get(node.type);
  const hidden = cut.hidden.get(node) ?? null;
  const values = block && hidden !== null ? cutValues(cut, block, node) : null;
  if (hidden === null || values === null) {
    // Its children are judged on their own: a heading that goes does not take the screen along.
    const { nodes, removed } = cutNodes(cut, (holdsChildren(block) && node.children) || []);
    if (nodes.length === 0) return { nodes, removed: 1 };
    const container = { type: 'text', settings: { text: {} }, children: nodes };
    return { nodes: [container], removed: removed + 1 };
  }

  let removed = hidden + values;
  if (node.children) {
    const below = cutNodes(cut, node.children);
    node.children = below.nodes;
    removed += below.removed;
  }
  if (node.slots) {
    const emptied = new Set<unknown>();
    const slots: [string, ScreenDraftNode[]][] = [];
    for (const [name, nodes] of Object.entries(node.slots)) {
      const below = cutNodes(cut, nodes);
      removed += below.removed;
      if (nodes.length > 0 && below.nodes.length === 0) emptied.add(name);
      else slots.push([name, below.nodes]);
    }
    const tabs = (node.settings.tabs as Members[]).filter((tab) => !emptied.has(tab.id));
    if (tabs.length === 0) return { nodes: [], removed };
    (node.settings as Members).tabs = tabs;
    node.slots = Object.fromEntries(slots);
  }
  return { nodes: [node], removed };
}

/** Of the ids named by type those the person reads: one question per type, in parts if need be. */
async function readableOf(
  store: ScreenContext['store'],
  named: ReadonlyMap<string, ReadonlySet<string>>,
): Promise<Map<string, Set<string>>> {
  const readable = new Map<string, Set<string>>();
  for (const [typeId, wanted] of named) {
    const ids = [...wanted];
    const found = new Set<string>();
    for (let i = 0; i < ids.length; i += GET_MANY_IDS_MAX) {
      const rows = await store.getMany(typeId, ids.slice(i, i + GET_MANY_IDS_MAX));
      for (const row of rows) found.add(row.id);
    }
    readable.set(typeId, found);
  }
  return readable;
}

/**
 * The screen cut to what the person of `ctx` may see, and the number of what went; `screen: null`
 * when nothing of it is left. With `dropText` (a link anyone who has it opens) everything the
 * sender wrote goes too: titles, captions, texts and the typed values of filters, which can repeat
 * what only the sender may see. The result has new ids and passes `checkScreen` for the same
 * person. Nothing says whether what went was hidden, deleted or never there. The input is not
 * changed.
 */
export async function trimScreen(
  ctx: ScreenContext,
  screen: ScreenDoc,
  options: { dropText?: boolean } = {},
): Promise<{ screen: ScreenDoc | null; removed: number }> {
  const { dropText = false } = options;
  const shape = screenDraftSchema.safeParse(plainJson(screen));
  if (!shape.success) return { screen: null, removed: 1 };
  const blocks = screenBlocks(ctx.features);
  // The copy `plainJson` made: everything below changes it.
  const { title, root } = shape.data;
  const taken = new Map<Members, number>();
  const hidden = cutHidden(ctx, blocks, root, taken);
  const cutBy = (reads: (typeId: string, id: string) => boolean): Cut => ({
    ctx,
    blocks,
    dropText,
    hidden,
    taken,
    reads: (typeId, id) => isId(id) && readableType(ctx, typeId) !== undefined && reads(typeId, id),
  });

  // First as if every record could be read, which tells the records that what is left names.
  const named = new Map<string, Set<string>>();
  const asking = cutBy((typeId, id) => {
    named.set(typeId, (named.get(typeId) ?? new Set()).add(id));
    return true;
  });
  for (const [node, removed] of hidden) {
    const block = blocks.get(node.type);
    if (!block || removed === null) continue;
    for (const [unit, own] of unitsOf(settingsOf(block, node))) valuesStay(asking, unit, own);
  }
  const readable = await readableOf(ctx.store, named);
  const left = cutNode(
    cutBy((typeId, id) => readable.get(typeId)?.has(id) ?? false),
    root,
  );
  const [node] = left.nodes;
  if (!node) return { screen: null, removed: left.removed };

  const result = checkScreenWith(ctx, { title: dropText ? '' : title, root: node }, blocks);
  // Refused only when the ids made are too long for the limit, or `text` is not offered.
  return 'screen' in result
    ? { screen: result.screen, removed: left.removed }
    : { screen: null, removed: 1 };
}

// ---------- the probe ----------

/** The most calls one probe makes, how many of them at once, and the time for all of them. */
const PROBE_CALLS_MAX = 12;
const PROBE_AT_ONCE = 4;
const PROBE_MS = 3000;

/** A call of the record store as a block makes it, asking for as little as it can. */
type ProbeCall =
  | { list: ListQuery }
  | { totals: TotalsQuery }
  | { record: { typeId: string; id: string } };

/** What several blocks have: the record type and the filter, which goes to the store as it is. */
interface Asked {
  typeId: string;
  filter?: Expr;
}
interface AskedMeasure {
  fn: Measure['fn'];
  field?: string;
}

const askedOf = ({ typeId, filter }: Asked): Asked => ({ typeId, ...(filter && { filter }) });
const measureOf = ({ fn, field }: AskedMeasure): Measure =>
  fn === 'count' || field === undefined ? { fn: 'count' } : { fn, field };

/**
 * The calls a block of a checked screen makes when it is drawn, in the order of its own code
 * (`packages/blocks/src/blocks/<type>`, which the server may not import).
 */
function callsOf({ type, settings }: Pick<BlockNode, 'type' | 'settings'>): ProbeCall[] {
  switch (type as ScreenBlockType) {
    case 'figure': {
      const s = settings as unknown as Asked & { measure: AskedMeasure };
      return [{ totals: { ...askedOf(s), measures: [measureOf(s.measure)] } }];
    }
    case 'chart': {
      const s = settings as unknown as Asked & { measure: AskedMeasure; groupBy: GroupBy };
      return [{ totals: { ...askedOf(s), groupBy: s.groupBy, measures: [measureOf(s.measure)] } }];
    }
    case 'list': {
      const s = settings as unknown as Asked & {
        columns: { field: string; total?: Measure['fn'] }[];
        sort?: Sort[];
      };
      const measures = s.columns.flatMap(({ field, total }) =>
        total ? [measureOf({ fn: total, field })] : [],
      );
      return [
        { list: { ...askedOf(s), ...(s.sort && { sort: s.sort }), limit: 1 } },
        ...(measures.length > 0 ? [{ totals: { ...askedOf(s), measures } }] : []),
      ];
    }
    case 'board': {
      const s = settings as unknown as Asked & { columnFieldId: string; sumFieldId?: string };
      const calls: ProbeCall[] = [{ list: { ...askedOf(s), limit: 1 } }];
      if (s.sumFieldId !== undefined) {
        const measures: Measure[] = [{ fn: 'sum', field: s.sumFieldId }];
        calls.push({ totals: { ...askedOf(s), groupBy: { field: s.columnFieldId }, measures } });
      }
      return calls;
    }
    case 'calendar': {
      const { sources } = settings as unknown as {
        sources: (Asked & { startFieldId: string })[];
      };
      return sources.map((s) => ({
        list: { ...askedOf(s), sort: [{ field: s.startFieldId, dir: 'asc' }], limit: 1 },
      }));
    }
    case 'detail': {
      const s = settings as unknown as Asked & { recordId: { value: string } };
      return [{ record: { typeId: s.typeId, id: s.recordId.value } }];
    }
    default:
      return [];
  }
}

/** A call to try, with the place of its block in the document and the path of that block. */
interface Probe {
  block: number;
  path: string;
  call: ProbeCall;
}

/** What is tried of a screen: the first call of every block, then the others while there is room. */
function probesOf(screen: ScreenDoc): Probe[] {
  const blocks: Probe[][] = [];
  const visit = (node: ScreenDraftNode, path: Path): void => {
    const block = blocks.length;
    blocks.push(callsOf(node).map((call) => ({ block, path: path.join('.'), call })));
    for (const [below, at] of nodesBelow(node, path)) visit(below, at);
  };
  visit(screen.root, ['root']);
  const first = blocks.flatMap((calls) => calls.slice(0, 1));
  const others = blocks.flatMap((calls) => calls.slice(1));
  return [...first, ...others].slice(0, PROBE_CALLS_MAX);
}

/**
 * PostgreSQL's class 22, data exception: a value of the filter the check lets pass and the
 * database cannot take, like a text with a zero character or a date in the year 0.
 */
const isDataException = (error: unknown): boolean =>
  error instanceof Error &&
  'code' in error &&
  typeof error.code === 'string' &&
  /^22[0-9A-Z]{3}$/.test(error.code);

/**
 * Makes one call and forgets what it answers; null when the block can be drawn. What the store
 * refuses is a fault of the screen, and so is a value the database cannot take (its error would
 * carry that value on); any other error is not and is thrown on.
 */
async function tryCall(
  store: ScreenContext['store'],
  call: ProbeCall,
): Promise<ScreenIssueCode | null> {
  try {
    if ('list' in call) await store.list(call.list);
    else if ('totals' in call) await store.totals(call.totals);
    else {
      const { typeId, id } = call.record;
      if ((await store.getMany(typeId, [id])).length === 0) return 'not_available';
    }
    return null;
  } catch (error) {
    if (error instanceof QueryLimitError) {
      return error.code === 'QUERY_TOO_SLOW' ? 'too_slow' : 'query_refused';
    }
    const refused =
      error instanceof ValidationError ||
      error instanceof ExprError ||
      error instanceof ForbiddenError ||
      error instanceof NotFoundError ||
      isDataException(error);
    // `getMany` gives nothing for a type the person may not read and refuses one that does not
    // exist: both are a record that is not available.
    if (error instanceof NotFoundError && 'record' in call) return 'not_available';
    if (refused) return 'query_refused';
    throw error;
  }
}

/**
 * Tries the queries of a screen `checkScreen` accepted, through the record store of the person of
 * `ctx`: at most one issue for each block, in document order. At most 12 calls are made, four at a
 * time, in 3 seconds together: a call still open then is `too_slow`, and what was not tried is no
 * issue. Nothing of an answer or of an error's text is returned. An error that is no refusal of
 * the store (`TenantBusyError`, a lost database) is thrown on. `deadline` replaces the timer in
 * tests.
 */
export async function probeScreen(
  ctx: ScreenContext,
  screen: ScreenDoc,
  options: { deadline?: () => Promise<void> } = {},
): Promise<{ issues: ScreenIssue[] }> {
  const probes = probesOf(screen);
  const codes: (ScreenIssueCode | null)[] = [];
  const open = new Set<number>();
  let next = 0;
  let over = false;
  const worker = async () => {
    while (!over && next < probes.length) {
      const i = next++;
      open.add(i);
      codes[i] = await tryCall(ctx.store, (probes[i] as Probe).call);
      open.delete(i);
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline =
    options.deadline?.() ??
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, PROBE_MS);
    });
  try {
    // `all` and `race` listen to every worker to its end, so a late rejection is not unhandled.
    const workers = Array.from({ length: Math.min(PROBE_AT_ONCE, probes.length) }, () => worker());
    await Promise.race([Promise.all(workers), deadline]);
  } finally {
    over = true;
    clearTimeout(timer);
  }

  const issues = new Map<number, ScreenIssue>();
  for (const [i, { block, path }] of probes.entries()) {
    const code = open.has(i) ? 'too_slow' : codes[i];
    if (!code || issues.has(block)) continue;
    issues.set(block, {
      path: code === 'not_available' ? `${path}.settings.recordId` : path,
      code,
    });
  }
  return { issues: [...issues].sort(([a], [b]) => a - b).map(([, issue]) => issue) };
}
