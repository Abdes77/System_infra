// `checkScreen`: a screen a model or a person wrote, judged for the person who asks. It answers a
// clean `ScreenDoc` or a list of issues, and it is pure: it reads the resolved configuration, the
// policy and the features of that person, never the database.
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
} from '@erp/config';
import { newId } from '@erp/db/id';
import { filterIssue, type RecordTypeDef } from '@erp/records';
import { type Expr, parseExpr } from '@erp/records/expr';
import { FIELD_TYPES, type FieldTypeKey, SYSTEM_FIELDS } from '@erp/records/model';
import type { z } from 'zod';
import { blockTypesOn, type CatalogueEntry, settingsSchema } from '../ai/builder-help.ts';
import type { TenantContext } from '../middleware/context.ts';
import { SCREEN_REFS, type ScreenRef } from './screen-refs.ts';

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
  /** A record type, field or view that does not exist or that the person may not see. */
  | 'not_available';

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

/** The type `id` when the person may read it; the configuration also holds types only created. */
function readableType(ctx: Access, id: string): ReadableType | undefined {
  const seen = ctx.config.recordTypes.find((t) => t.id === id);
  const def = ctx.schema.types.find((t) => t.id === id);
  if (!seen || !def || ctx.policy.types[id]?.read.allow !== true) return undefined;
  return { seen, def };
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
      const known = ctx.config.views?.some((v) => v.id === value && v.typeId === type.seen.id);
      return known ? null : 'not_available';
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

function refTree(refs: Readonly<Record<string, ScreenRef>>): RefTree {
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
  const refuse = (path: Path, code: ScreenIssueCode) => {
    const at = path.join('.');
    if (!issues.has(at)) issues.set(at, code);
  };

  const checkSettings = ({ entry, refs }: ScreenBlock, node: ScreenDraftNode, path: Path) => {
    const settings = judgedSettings(refs, node.settings);
    const tree = refTree(refs);
    const refuseAt = (below: Path, code: ScreenIssueCode = 'settings') =>
      refuse([...path, 'settings', ...below], code);

    for (const issue of settingsSchema(entry).safeParse(settings).error?.issues ?? []) {
      refuseAt(explained(tree, issue.path));
    }
    const leaves = leavesOf(tree, settings, refuseAt);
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
        const id = at.typeId;
        const isId = typeof id === 'string' && ID_PATTERN.test(id);
        type = (isId && readableType(ctx, id)) || null;
        if (!type) refuseAt([...below, 'typeId'], isId ? 'not_available' : 'settings');
        types.set(at, type);
      }
      return type;
    };
    for (const leaf of leaves) {
      if (!OF_A_TYPE.has(leaf.ref.is)) continue;
      const type = typeOf(leaf.unit);
      const code = type && referenceIssue(ctx, type, leaf);
      if (code) refuseAt(leaf.path, code);
    }
  };

  const checkNode = (node: ScreenDraftNode, path: Path): void => {
    if (issues.size >= ISSUES_MAX) return;
    const block = blocks.get(node.type);
    if (!block) refuse(path, 'block');
    else {
      if (node.v !== undefined && node.v !== block.entry.version)
        refuse([...path, 'v'], 'settings');
      if (node.children && block.entry.slots !== 'children') refuse([...path, 'children'], 'slots');
      if (node.slots) {
        const tabs = tabIds(node);
        const known = Object.keys(node.slots).every((name) => tabs.includes(name));
        if (node.type !== 'tabs' || !known) refuse([...path, 'slots'], 'slots');
      }
      checkSettings(block, node, path);
    }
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
 * is not the caller's. What is no JSON or too large is given back as it is: the schema judges it.
 */
function plainJson(input: unknown): unknown {
  try {
    const json = JSON.stringify(input);
    return json !== undefined && json.length <= SCREEN_LIMITS.bytes ? JSON.parse(json) : input;
  } catch {
    return input;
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
