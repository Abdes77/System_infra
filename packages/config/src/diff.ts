// The change list of a template upgrade (docs/contracts/configuration.md §10.1 to §10.6, R17).
// Pure and browser-safe: what staff see before an upgrade, the tenant document after it and the
// open draft rebased onto it.
import {
  type ChangeItem,
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigIssue,
  type ConfigIssueCode,
  type ConfigLayer,
  type ConfigObject,
  type ConfigStack,
  type KeptReason,
  type LiveObject,
  OBJECT_KINDS,
  type Pin,
  type UpgradeCurrent,
  type UpgradePlan,
} from './contract.ts';
import { parseConfigDoc } from './format/document.ts';
import { byCodeUnit, IssueList } from './format/issues.ts';
import { referencedIds } from './format/refs.ts';
import { changeIssues, stackIssues } from './format/stack.ts';
import { rebaseDraft, same } from './ops.ts';

function refuse(code: ConfigIssueCode): never {
  throw new ConfigFormatError([{ path: 'target', code }]);
}

const pinOf = (layer: Pin): Pin => ({ templateId: layer.templateId, version: layer.version });

const byId = (doc: ConfigDoc): Map<string, ConfigObject> =>
  new Map(doc.objects.map((o) => [o.id, o]));

/** §4: the issues of several functions in one list, each pair once, sorted. */
function oneList(...lists: ConfigIssue[][]): ConfigIssue[] {
  const all = new IssueList();
  for (const list of lists) for (const issue of list) all.add(issue.path, issue.code);
  return all.toArray();
}

/**
 * §10.3: the ids the tenant still relies on among those the target drops and the tenant has no
 * entry for (`candidates`). The smallest set closed under the two rules of §10.3.
 */
function neededIds(
  candidates: ReadonlyMap<string, LiveObject>,
  published: ConfigDoc,
  held: (id: string) => boolean,
): Set<string> {
  const needed = new Set<string>();
  const queue: string[] = [];
  const need = (id: string): void => {
    if (candidates.has(id) && !needed.has(id)) {
      needed.add(id);
      queue.push(id);
    }
  };
  // the fields of a record type the target drops, by that type
  const fieldsOf = new Map<string, string[]>();
  for (const c of candidates.values()) {
    if (c.kind !== 'field') continue;
    const list = fieldsOf.get(c.body.typeId) ?? [];
    list.push(c.id);
    fieldsOf.set(c.body.typeId, list);
  }
  for (const entry of published.objects) {
    if (entry.removed !== true) for (const id of referencedIds(entry)) need(id);
  }
  for (const [typeId, fields] of fieldsOf) {
    if (held(typeId)) for (const id of fields) need(id);
  }
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    const c = candidates.get(id) as LiveObject;
    for (const ref of referencedIds(c)) need(ref);
    for (const field of fieldsOf.get(id) ?? []) need(field);
  }
  return needed;
}

const kindRank = (kind: string): number => OBJECT_KINDS.indexOf(kind as ChangeItem['kind']);

/** §10.2: by kind in the order of `OBJECT_KINDS`, then key, then id. */
const itemOrder = (a: ChangeItem, b: ChangeItem): number =>
  kindRank(a.kind) - kindRank(b.kind) || byCodeUnit(a.key, b.key) || byCodeUnit(a.id, b.id);

/**
 * configuration.md §10.1: the plan of upgrading the tenant's pin of `target.templateId` to
 * `target`. Throws `ConfigFormatError` for a template that is not pinned, a version that is not
 * newer, or a document that does not parse.
 */
export function planUpgrade(current: UpgradeCurrent, target: ConfigLayer): UpgradePlan {
  const at = current.layers.findIndex((layer) => layer.templateId === target.templateId);
  const pinned = current.layers[at];
  if (!pinned) refuse('not_pinned');
  if (!(target.version > pinned.version)) refuse('not_newer');
  const from = pinOf(pinned);
  const to = pinOf(target);
  const layers = current.layers.map((layer, i) => (i === at ? target : layer));

  const before = byId(parseConfigDoc(pinned.doc));
  const after = byId(parseConfigDoc(target.doc));
  const published = parseConfigDoc(current.doc);
  const entries = byId(published);
  const hasDraft = current.draft !== undefined && current.draft !== null;
  const draftEntries = hasDraft ? byId(parseConfigDoc(current.draft)) : null;

  // §3.4: a template document holds only own objects, so every entry is live.
  const live = (o: ConfigObject | undefined): LiveObject | undefined =>
    o && o.removed !== true ? o : undefined;
  const candidates = new Map<string, LiveObject>();
  for (const [id, entry] of before) {
    const c = live(entry);
    if (c && !after.has(id) && !entries.has(id)) candidates.set(id, c);
  }
  const held = (id: string): boolean => live(entries.get(id)) !== undefined && !after.has(id);
  const needed = neededIds(candidates, published, held);

  const items: ChangeItem[] = [];
  const ids = new Set([...before.keys(), ...after.keys()]);
  for (const id of ids) {
    const c = live(before.get(id));
    const t = live(after.get(id));
    if (same(c, t)) continue;
    const e = entries.get(id);
    let change: ChangeItem['change'];
    let reason: KeptReason | undefined;
    if (t) {
      if (e === undefined) change = c ? 'changed' : 'added';
      else [change, reason] = ['kept', e.removed === true ? 'hidden' : 'overridden'];
    } else if (e === undefined) {
      if (needed.has(id)) [change, reason] = ['kept', 'extended'];
      else change = 'removed';
    } else if (e.removed === true) {
      continue; // row 8: the tombstone stays and nothing changes
    } else {
      [change, reason] = ['kept', 'overridden'];
    }
    const object = (t ?? c) as LiveObject;
    const item: ChangeItem = { id, kind: object.kind, key: object.key, change };
    if (reason !== undefined) item.reason = reason;
    if (c) item.fromRev = c.rev;
    if (t) item.toRev = t.rev;
    if (draftEntries) {
      const d = draftEntries.get(id);
      if (d !== undefined && (e === undefined || !same(d, e))) item.draft = 'kept';
      else if (e !== undefined && d === undefined) item.draft = 'restored';
    }
    items.push(item);
  }
  items.sort(itemOrder);

  // §10.3, §10.4: the published document plus the adopted entries, in ascending order of id.
  const adopted: ConfigObject[] = [...needed].map((id) => {
    const c = candidates.get(id) as LiveObject;
    return {
      id,
      kind: c.kind,
      key: c.key,
      rev: 1,
      base: { layer: target.templateId, rev: c.rev },
      body: c.body,
    } as ConfigObject;
  });
  const doc: ConfigDoc = structuredClone({
    schemaVersion: CONFIG_SCHEMA_VERSION,
    objects: [...published.objects, ...adopted].sort((a, b) => byCodeUnit(a.id, b.id)),
  });
  const upgraded: ConfigStack = { layers, doc };
  const issues = oneList(
    stackIssues(upgraded),
    changeIssues({ layers: current.layers, doc: current.doc }, upgraded),
  );

  // §10.5: an open draft is rebased onto the upgraded document; its issues refuse nothing.
  const draft = hasDraft ? rebaseDraft(current.doc, doc, current.draft) : null;
  const draftIssues = draft ? oneList(stackIssues({ layers, doc: draft })) : [];

  return { from, to, pins: layers.map(pinOf), items, doc, issues, draft, draftIssues };
}
