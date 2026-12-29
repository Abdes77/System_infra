// The change list of a template upgrade (docs/contracts/configuration.md §10.1 to §10.6, R17).
// Pure and browser-safe: what staff see before an upgrade, the tenant document after it and the
// open draft rebased onto it. A patch override whose template object changes is merged unit by
// unit (`rebasePatch`, design part 4, 3.4); staff's choices decide otherwise per unit.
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
  type MergeUnit,
  OBJECT_KINDS,
  type PatchEntry,
  type Pin,
  type UpgradeChoices,
  type UpgradeCurrent,
  type UpgradePlan,
} from './contract.ts';
import { parseConfigDoc } from './format/document.ts';
import { byCodeUnit, IssueList, isPatchEntry, isPlain } from './format/issues.ts';
import { referencedIds } from './format/refs.ts';
import { changeIssues, patchedObject, stackIssues } from './format/stack.ts';
import {
  draftWithKeptTags,
  lostTags,
  TAGS_UNIT,
  tagsTenantRulesName,
  tagsUnit,
  withTags,
} from './kept-tags.ts';
import { type MergeChoices, rebasePatch } from './merge.ts';
import { liveBelow, rebaseDraft, same } from './ops.ts';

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

type Below = Map<string, { object: LiveObject; layer: string }>;

const refuseChoices = (): ConfigFormatError =>
  new ConfigFormatError([{ path: 'choices', code: 'invalid_shape' }]);

/** What the upgrade does to one entry of the tenant's published document (§10.2, §10.8, 3.4). */
type Rewrite =
  /** Row 4: rebased onto the new version; `entry` null when the patch became null. */
  | { as: 'merged'; units: MergeUnit[]; entry: PatchEntry | ConfigObject | null }
  /** Row 6: the object is gone below; the entry holds the body the patch made. */
  | { as: 'orphan'; entry: LiveObject };

/**
 * Design part 4, 3.4: one patch entry whose object below changes from the old pins to the new.
 * Null when nothing changes for it: the object below is the same, or the patch did not apply at
 * the old pins (`stale_patch`, §3.2), which says nothing to rebase, so it is kept as it is.
 */
function rewritePatch(
  entry: PatchEntry,
  was: Below,
  now: Below,
  choices: MergeChoices | undefined,
): Rewrite | null {
  const { id, kind, key, rev } = entry;
  const c = was.get(id);
  const t = now.get(id);
  if (c && t && c.layer === t.layer && same(c.object, t.object)) return null;
  const made = patchedObject(entry, c?.object);
  if (!c || !made) return null;
  if (!t || t.object.kind !== kind) return { as: 'orphan', entry: made };
  const { patch, units } = rebasePatch(kind, c.object.body, t.object.body, entry.patch, choices);
  return {
    as: 'merged',
    units,
    entry:
      patch === null
        ? null
        : { id, kind, key, rev: rev + 1, base: { layer: t.layer, rev: t.object.rev }, patch },
  };
}

/** The choices of one object without the one on the kept tags of §10.8, when its patch has none. */
function withoutTagsChoice(
  entry: PatchEntry,
  choices: MergeChoices | undefined,
): MergeChoices | undefined {
  if (entry.kind !== 'field' || !isPlain(choices) || !Object.hasOwn(choices, TAGS_UNIT)) {
    return choices;
  }
  const { set, unset } = entry.patch;
  if (Object.hasOwn(set ?? {}, TAGS_UNIT) || unset?.includes(TAGS_UNIT)) return choices;
  const { [TAGS_UNIT]: _tags, ...rest } = choices;
  return rest;
}

/**
 * configuration.md §10.8: adds to `rewrites` the fields that would lose a tag a rule of the tenant
 * hides or locks by. Without a choice the tag stays, as the tenant's own value of the unit `/tags`;
 * the choice `template` gives it up. A field whose patch says its tags itself is left to §10.2.
 */
function keepTags(
  rewrites: Map<string, Rewrite>,
  published: ConfigDoc,
  was: Below,
  now: Below,
  choices: UpgradeChoices | undefined,
): void {
  const entries = byId(published);
  const upgraded = rewrittenDoc(published, rewrites);
  const named = tagsTenantRulesName(published, upgraded, now);
  for (const [id, kept] of lostTags(entries, byId(upgraded), was, now, named)) {
    const known = rewrites.get(id);
    if (known !== undefined && known.as !== 'merged') continue;
    if (known?.units.some((u) => u.unit === TAGS_UNIT)) continue;
    const choice = choices && Object.hasOwn(choices, id) ? choices[id]?.[TAGS_UNIT] : undefined;
    if (choice !== undefined && choice !== 'template') throw refuseChoices();
    const entry = known?.entry ?? null;
    const rev = entry?.rev ?? (entries.get(id)?.rev ?? 0) + 1;
    rewrites.set(id, {
      as: 'merged',
      units: [...(known?.units ?? []), tagsUnit(kept, choice === 'template')].sort((a, b) =>
        byCodeUnit(a.unit, b.unit),
      ),
      entry: choice === 'template' ? entry : withTags(entry, kept.below, kept.tags, rev),
    });
  }
}

/** The tenant's published document with its entries rewritten; new entries come last. */
function rewrittenDoc(published: ConfigDoc, rewrites: ReadonlyMap<string, Rewrite>): ConfigDoc {
  const objects: ConfigObject[] = [];
  const own = new Set<string>();
  for (const entry of published.objects) {
    own.add(entry.id);
    const rewrite = rewrites.get(entry.id);
    const out = rewrite ? rewrite.entry : entry;
    if (out) objects.push(out as ConfigObject);
  }
  for (const [id, rewrite] of rewrites) {
    if (!own.has(id) && rewrite.entry) objects.push(rewrite.entry as ConfigObject);
  }
  return { schemaVersion: CONFIG_SCHEMA_VERSION, objects };
}

/**
 * §10.5 with new pins (design part 4, 3.4 "A draft"): the draft after the upgrade, as the store
 * holds it. `rebased` is `rebaseDraft(oldBase, newBase, draft)`; each patch entry the draft
 * touched (it differs from the entry of `oldBase`) is then rewritten by `rebasePatch`, without
 * choices, from the object below at `from` to the object below at `to`: `base` names the object
 * at `to`, `rev` stays the draft's, a patch that becomes null leaves no entry. When `to` no
 * longer has the object (or has another kind there), the entry becomes the whole body it made at
 * `from`, an orphan (§3.3). A patch entry that did not apply at `from` (`stale_patch`) is kept as
 * it is. `upgraded` is the tenant's document after the upgrade: tags it keeps for a rule of the
 * tenant (§10.8) stay in the draft too, unless the draft says the tags itself. The object store calls it when it moves an open draft onto new pins, so the plan and
 * the store agree.
 */
export function rebaseDraftPatches(
  oldBase: ConfigDoc,
  draft: ConfigDoc,
  rebased: ConfigDoc,
  from: readonly ConfigLayer[],
  to: readonly ConfigLayer[],
  upgraded: ConfigDoc,
): ConfigDoc {
  const before = byId(oldBase);
  const out = byId(rebased);
  const [c, t] = [liveBelow(from), liveBelow(to)];
  for (const stored of draft.objects as (ConfigObject | PatchEntry)[]) {
    if (!isPatchEntry(stored) || same(stored, before.get(stored.id) ?? null)) continue;
    const { id, kind, key, rev } = stored;
    const was = c.get(id);
    const made = patchedObject(stored, was?.object);
    // A patch that did not apply at the old pins says nothing to rebase: kept as it is.
    if (!was || !made) continue;
    const now = t.get(id);
    if (!now || now.object.kind !== kind) {
      out.set(id, made);
      continue;
    }
    if (now.layer === was.layer && same(now.object, was.object)) continue;
    const { patch } = rebasePatch(kind, was.object.body, now.object.body, stored.patch);
    if (patch === null) out.delete(id);
    else {
      const entry: PatchEntry = {
        id,
        kind,
        key,
        rev,
        base: { layer: now.layer, rev: now.object.rev },
        patch,
      };
      out.set(id, entry as unknown as ConfigObject);
    }
  }
  const moved: ConfigDoc = {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    objects: [...out.values()].sort((a, b) => byCodeUnit(a.id, b.id)),
  };
  return draftWithKeptTags(oldBase, upgraded, moved, t);
}

/**
 * configuration.md §10.1: the plan of upgrading the tenant's pin of `target.templateId` to
 * `target`. Throws `ConfigFormatError` for a template that is not pinned, a version that is not
 * newer, or a document that does not parse; and `{ path: 'choices', code: 'invalid_shape' }` for
 * `choices` that are no object of objects, that name an object that is no `merged` item of this
 * plan, or a unit choice `rebasePatch` refuses. Without choices nothing a tenant changed is lost.
 */
export function planUpgrade(
  current: UpgradeCurrent,
  target: ConfigLayer,
  choices?: UpgradeChoices,
): UpgradePlan {
  const at = current.layers.findIndex((layer) => layer.templateId === target.templateId);
  const pinned = current.layers[at];
  if (!pinned) refuse('not_pinned');
  if (!(target.version > pinned.version)) refuse('not_newer');
  if (choices !== undefined && !isPlain(choices)) throw refuseChoices();
  const from = pinOf(pinned);
  const to = pinOf(target);
  const layers = current.layers.map((layer, i) => (i === at ? target : layer));

  const before = byId(parseConfigDoc(pinned.doc));
  const after = byId(parseConfigDoc(target.doc));
  const published = parseConfigDoc(current.doc);
  const entries = byId(published);
  const hasDraft = current.draft !== undefined && current.draft !== null;
  const storedDraft = hasDraft ? parseConfigDoc(current.draft) : null;
  const draftEntries = storedDraft ? byId(storedDraft) : null;

  // 3.4: each patch entry whose object below changes is merged (row 4) or made an orphan (row 6).
  const [was, now] = [liveBelow(current.layers), liveBelow(layers)];
  const rewrites = new Map<string, Rewrite>();
  for (const entry of published.objects as (ConfigObject | PatchEntry)[]) {
    if (!isPatchEntry(entry)) continue;
    const mine = choices && Object.hasOwn(choices, entry.id) ? choices[entry.id] : undefined;
    const rewrite = rewritePatch(entry, was, now, withoutTagsChoice(entry, mine));
    if (rewrite) rewrites.set(entry.id, rewrite);
  }
  keepTags(rewrites, published, was, now, choices);
  // Nothing of the choices is ignored: each names a unit its item lists.
  for (const [id, mine] of Object.entries(choices ?? {})) {
    const rewrite = rewrites.get(id);
    if (rewrite?.as !== 'merged' || !isPlain(mine)) throw refuseChoices();
    const listed = new Set(rewrite.units.map((u) => u.unit));
    if (Object.keys(mine).some((unit) => !listed.has(unit))) throw refuseChoices();
  }
  const rewritten = rewrittenDoc(published, rewrites).objects;
  const ownEntries = byId({ schemaVersion: CONFIG_SCHEMA_VERSION, objects: rewritten });

  // §3.4: a template document holds only own objects, so every entry is live.
  const live = (o: ConfigObject | undefined): LiveObject | undefined =>
    o && o.removed !== true ? o : undefined;
  const candidates = new Map<string, LiveObject>();
  for (const [id, entry] of before) {
    const c = live(entry);
    if (c && !after.has(id) && !entries.has(id)) candidates.set(id, c);
  }
  // §10.3: what the tenant's entries name after the upgrade; a patch entry names what the object
  // it makes on the new layers names.
  const named: ConfigDoc = {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    objects: rewritten.map((entry) => {
      const stored = entry as ConfigObject | PatchEntry;
      if (!isPatchEntry(stored)) return entry;
      return patchedObject(stored, now.get(stored.id)?.object) ?? entry;
    }),
  };
  const held = (id: string): boolean => live(ownEntries.get(id)) !== undefined && !after.has(id);
  const needed = neededIds(candidates, named, held);

  const items: ChangeItem[] = [];
  const ids = new Set([...before.keys(), ...after.keys()]);
  for (const id of ids) {
    const c = live(before.get(id));
    const t = live(after.get(id));
    if (same(c, t)) continue;
    const e = entries.get(id);
    const rewrite = rewrites.get(id);
    let change: ChangeItem['change'];
    let reason: KeptReason | undefined;
    if (rewrite?.as === 'merged') {
      change = 'merged';
    } else if (t) {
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
    if (rewrite?.as === 'merged') item.units = rewrite.units;
    items.push(item);
  }
  items.sort(itemOrder);

  // §10.3, §10.4: the published document with its patches rebased, plus the adopted entries, in
  // ascending order of id.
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
    objects: [...rewritten, ...adopted].sort((a, b) => byCodeUnit(a.id, b.id)),
  });
  const upgraded: ConfigStack = { layers, doc };
  const issues = oneList(
    stackIssues(upgraded),
    changeIssues({ layers: current.layers, doc: current.doc }, upgraded),
  );

  // §10.5: an open draft is rebased onto the upgraded document, and the patches it touched onto
  // the new pins, as the store does it; its issues refuse nothing.
  const draft = storedDraft
    ? structuredClone(
        rebaseDraftPatches(
          published,
          storedDraft,
          rebaseDraft(current.doc, doc, current.draft),
          current.layers,
          layers,
          doc,
        ),
      )
    : null;
  const draftIssues = draft ? oneList(stackIssues({ layers, doc: draft })) : [];

  return { from, to, pins: layers.map(pinOf), items, doc, issues, draft, draftIssues };
}
