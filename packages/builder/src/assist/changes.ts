// The list of changes of a proposal, worked out from its operations, never from what the AI says
// about them. Every name and type here is data: it is shown as plain words.
import type { ConfigDoc, ConfigObject, DraftOp } from '@erp/config';
import type { LocalizedText } from '@erp/i18n';
import type { DraftState } from '../source.ts';
import {
  blocksOf,
  type Entry,
  entryOf,
  isObject,
  liveObjects,
  type Members,
  nameOf,
  type Placed,
  same,
  textOf,
} from './objects.ts';

/** The kinds the catalog names (`builder:assist.kind.*`); every other one is `other`. */
const KINDS = [
  'page',
  'nav_item',
  'theme',
  'record_type',
  'field',
  'workflow',
  'view',
  'data_source',
] as const;
export type ChangeKind = (typeof KINDS)[number] | 'other';

/** `part` is a key under `builder:assist.part.`; `block` is the type of a block of a page. */
export type ChangedPart = { part: string } | { block: string };
export interface ChangedParts {
  added: ChangedPart[];
  changed: ChangedPart[];
  removed: ChangedPart[];
}

export interface ProposedChange {
  /**
   * A key under `builder:assist.op.`: what happens to the object. A `restore` of a template object
   * that stands changed in the draft is an `update`: it takes those changes away. An operation this
   * build does not know is what it does to the proposal's document, else an `update`.
   */
  op: DraftOp['op'];
  id: string;
  kind: ChangeKind;
  /** The name, title, label or app name; null: show `key`. */
  name: LocalizedText | null;
  /** The name it has in the draft now, when it has another one after the change; else absent. */
  oldName?: LocalizedText;
  key: string;
  /** Only for an update of an object that could be read before and after. */
  parts: ChangedParts | null;
}

const PARTS: ReadonlyMap<string, string> = new Map([
  ...['name', 'pluralName', 'title', 'label', 'appName'].map((m) => [m, 'name'] as const),
  ...[
    'roles',
    'filter',
    'columns',
    'sort',
    'groupBy',
    'measures',
    'computed',
    'defaultValue',
    'showWhen',
    'rules',
    'tags',
    'options',
    'required',
    'order',
  ].map((m) => [m, m] as const),
  ['thenBy', 'groupBy'],
]);

/** A block without what is in it: what "changed" is judged by. */
const ownMembers = ({ id: _i, children: _c, slots: _s, ...own }: Members): Members => own;

/**
 * Whether a block that stands on both sides was moved: into another block or slot, or past one of
 * the blocks that stayed beside it.
 */
function anyMoved(before: Map<string, Placed>, after: Map<string, Placed>): boolean {
  const stayed = (of: Map<string, Placed>, other: Map<string, Placed>) => {
    const lists = new Map<string, string[]>();
    for (const { id, place } of of.values()) {
      if (other.get(id)?.place !== place) continue;
      const list = lists.get(place);
      if (list) list.push(id);
      else lists.set(place, [id]);
    }
    return lists;
  };
  if ([...before.values()].some((b) => (after.get(b.id)?.place ?? b.place) !== b.place)) {
    return true;
  }
  const was = stayed(before, after);
  return [...stayed(after, before)].some(([place, ids]) => !same(ids, was.get(place)));
}

/** The members of the body that differ, and for a page its blocks by id. */
export function changedParts(before: ConfigObject, after: ConfigObject): ChangedParts {
  const parts: ChangedParts = { added: [], changed: [], removed: [] };
  const was: Members = isObject(before.body) ? before.body : {};
  const now: Members = isObject(after.body) ? after.body : {};
  const isPage = after.kind === 'page';
  const add = (list: ChangedPart[], part: string) => {
    if (!list.some((p) => 'part' in p && p.part === part)) list.push({ part });
  };
  for (const member of new Set([...Object.keys(was), ...Object.keys(now)])) {
    if (isPage && member === 'root') continue;
    const part = PARTS.get(member) ?? 'other';
    if (!Object.hasOwn(was, member)) add(parts.added, part);
    else if (!Object.hasOwn(now, member)) add(parts.removed, part);
    else if (!same(was[member], now[member])) add(parts.changed, part);
  }
  if (!isPage) return parts;
  const old = blocksOf(was);
  const next = blocksOf(now);
  for (const [key, { node }] of next) {
    const earlier = old.get(key);
    if (!earlier) parts.added.push({ block: textOf(node.type) });
    else if (!same(earlier.node.type, node.type)) {
      // Another block under the id of the old one: "changed" would not say what went.
      parts.added.push({ block: textOf(node.type) });
      parts.removed.push({ block: textOf(earlier.node.type) });
    } else if (!same(ownMembers(earlier.node), ownMembers(node))) {
      parts.changed.push({ block: textOf(node.type) });
    }
  }
  for (const [key, { node }] of old) {
    if (!next.has(key)) parts.removed.push({ block: textOf(node.type) });
  }
  if (anyMoved(old, next)) add(parts.changed, 'order');
  return parts;
}

/** One entry per operation, in their order; an operation reads what those before it left. */
export function changesOf(
  ops: readonly DraftOp[],
  base: DraftState,
  doc: ConfigDoc,
): ProposedChange[] {
  const current = liveObjects(base.layers, base.doc);
  /** The draft as it stands: an earlier operation of the proposal changed no name in it yet. */
  const now = new Map(current);
  const proposed = liveObjects(base.layers, doc);
  /** What a `restore` gives back: the objects of the templates. */
  const below = liveObjects(base.layers, { schemaVersion: base.doc.schemaVersion, objects: [] });
  /** What a removed object was, so that a later operation on it can still name it. */
  const gone = new Map<string, Entry>();
  return ops.map((given) => {
    const raw: Members = isObject(given) ? given : {};
    const added = isObject(raw.object) ? raw.object : undefined;
    const id = textOf(added ? added.id : raw.id);
    const before = current.get(id);
    let op: DraftOp['op'];
    let after: Entry | undefined;
    if (raw.op === 'add') {
      op = 'add';
      after = entryOf(added) ?? proposed.get(id);
    } else if (raw.op === 'remove') {
      op = 'remove';
    } else if (raw.op === 'restore') {
      op = before ? 'update' : 'restore';
      after = below.get(id) ?? proposed.get(id) ?? gone.get(id);
    } else if (raw.op === 'update') {
      op = 'update';
      if (before && isObject(raw.body)) after = { ...before, body: raw.body };
    } else {
      const then = proposed.get(id);
      op = before && !then ? 'remove' : !before && then ? 'add' : 'update';
      if (!before || !then || !same(before.body, then.body)) after = then;
    }
    const shown = after ?? before ?? gone.get(id) ?? proposed.get(id);
    const name = shown ? nameOf(shown.body) : null;
    const standing = op === 'update' && before && after ? now.get(id) : undefined;
    const oldName = standing ? nameOf(standing.body) : null;
    const parts =
      op === 'update' && before && after
        ? changedParts(before as unknown as ConfigObject, after as unknown as ConfigObject)
        : null;
    if (op === 'remove') {
      if (before) gone.set(id, before);
      current.delete(id);
    } else if (after) current.set(id, after);
    return {
      op,
      id,
      kind: KINDS.find((k) => k === shown?.kind) ?? 'other',
      name,
      ...(oldName && !same(oldName, name) ? { oldName } : {}),
      key: shown?.key ?? (added ? textOf(added.key) : ''),
      parts,
    };
  });
}
