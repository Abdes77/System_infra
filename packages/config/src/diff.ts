// The plan of a change of a tenant's pins (docs/contracts/configuration.md §10.1 to §10.6, §10.8,
// R17): of any targets at once (`planLayers`), and of one template upgraded (`planUpgrade`). Pure
// and browser-safe: what staff see before the change, the tenant document after it and the open
// draft rebased onto it. A patch override whose template object changes is merged unit by unit
// (`rebasePatch`, design part 4, 3.4); staff's choices decide otherwise per unit. Both are made of
// one comparison of two whole stacks (`compareStacks`): the rows of §10.2 stand there only.
import {
  type ChangeItem,
  CONFIG_SCHEMA_VERSION,
  type ComposedLayer,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigIssue,
  type ConfigIssueCode,
  type ConfigLayer,
  type ConfigObject,
  type ConfigStack,
  type KeptReason,
  type LayerRef,
  type LayersPlan,
  type LayerTarget,
  type LiveObject,
  type MergeUnit,
  type MissingModule,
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
import { changeIssues, effectiveConfig, patchedObject, stackIssues } from './format/stack.ts';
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
import { widenedRoles } from './widened-roles.ts';

function refuse(path: string, code: ConfigIssueCode): never {
  throw new ConfigFormatError([{ path, code }]);
}

const pinOf = (layer: Pin): Pin => ({ templateId: layer.templateId, version: layer.version });

const byId = (doc: ConfigDoc): Map<string, ConfigObject> =>
  new Map(doc.objects.map((o) => [o.id, o]));

/** §4: the issues of several functions in one list, each pair once (the first one), sorted. */
function oneList(...lists: ConfigIssue[][]): ConfigIssue[] {
  const all = new IssueList();
  for (const list of lists) for (const i of list) all.add(i.path, i.code, i.message);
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

/** What two whole stacks say of a change of pins: every member of a plan but its pins. */
type StackPlan = Pick<UpgradePlan, 'items' | 'doc' | 'issues' | 'draft' | 'draftIssues'>;

/**
 * configuration.md §10.2 to §10.5 and §10.8: the tenant's document `current.doc` on `current.layers`
 * against the same document on `next`. `c` is the object live below the document before, `t` the
 * one after, whatever layer each is in. Throws `ConfigFormatError` for a document that does not
 * parse, and `{ path: 'choices', code: 'invalid_shape' }` for `choices` that are no object of
 * objects, that name an object that is no `merged` item of this plan, or a unit choice
 * `rebasePatch` refuses. Without choices nothing a tenant changed is lost.
 */
function compareStacks(
  current: UpgradeCurrent,
  next: readonly ConfigLayer[],
  choices: UpgradeChoices | undefined,
): StackPlan {
  if (choices !== undefined && !isPlain(choices)) throw refuseChoices();
  const [was, now] = [liveBelow(current.layers), liveBelow(next)];
  const published = parseConfigDoc(current.doc);
  const entries = byId(published);
  const hasDraft = current.draft !== undefined && current.draft !== null;
  const storedDraft = hasDraft ? parseConfigDoc(current.draft) : null;
  const draftEntries = storedDraft ? byId(storedDraft) : null;

  // 3.4: each patch entry whose object below changes is merged (row 4) or made an orphan (row 6).
  const rewrites = new Map<string, Rewrite>();
  for (const entry of published.objects as (ConfigObject | PatchEntry)[]) {
    if (!isPatchEntry(entry)) continue;
    const mine = choices && Object.hasOwn(choices, entry.id) ? choices[entry.id] : undefined;
    const rewrite = rewritePatch(entry, was, now, withoutTagsChoice(entry, mine));
    if (rewrite) rewrites.set(entry.id, rewrite);
  }
  keepTags(rewrites, published, was, now, choices);
  // Nothing of the choices is ignored: each names a unit its item lists. An object that only went
  // from one layer to another, unchanged, has a new `base` in its patch and no item to choose on.
  for (const [id, mine] of Object.entries(choices ?? {})) {
    const rewrite = rewrites.get(id);
    if (rewrite?.as !== 'merged' || !isPlain(mine)) throw refuseChoices();
    if (same(was.get(id)?.object, now.get(id)?.object)) throw refuseChoices();
    const listed = new Set(rewrite.units.map((u) => u.unit));
    if (Object.keys(mine).some((unit) => !listed.has(unit))) throw refuseChoices();
  }
  const rewritten = rewrittenDoc(published, rewrites).objects;
  const ownEntries = byId({ schemaVersion: CONFIG_SCHEMA_VERSION, objects: rewritten });

  const candidates = new Map<string, LiveObject>();
  for (const [id, { object }] of was) {
    if (!now.has(id) && !entries.has(id)) candidates.set(id, object);
  }
  // §10.3: what the tenant's entries name after the change; a patch entry names what the object
  // it makes on the new layers names.
  const named: ConfigDoc = {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    objects: rewritten.map((entry) => {
      const stored = entry as ConfigObject | PatchEntry;
      if (!isPatchEntry(stored)) return entry;
      return patchedObject(stored, now.get(stored.id)?.object) ?? entry;
    }),
  };
  const held = (id: string): boolean => {
    const own = ownEntries.get(id);
    return own !== undefined && own.removed !== true && !now.has(id);
  };
  const needed = neededIds(candidates, named, held);

  const items: ChangeItem[] = [];
  for (const id of new Set([...was.keys(), ...now.keys()])) {
    const c = was.get(id)?.object;
    const t = now.get(id)?.object;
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
  // ascending order of id. An adopted entry names the layer it came from.
  const adopted: ConfigObject[] = [...needed].map((id) => {
    const { object: c, layer } = was.get(id) as { object: LiveObject; layer: string };
    return {
      id,
      kind: c.kind,
      key: c.key,
      rev: 1,
      base: { layer, rev: c.rev },
      body: c.body,
    } as ConfigObject;
  });
  const doc: ConfigDoc = structuredClone({
    schemaVersion: CONFIG_SCHEMA_VERSION,
    objects: [...rewritten, ...adopted].sort((a, b) => byCodeUnit(a.id, b.id)),
  });
  const changed: ConfigStack = { layers: next, doc };
  const issues = oneList(
    stackIssues(changed),
    changeIssues({ layers: current.layers, doc: current.doc }, changed),
  );

  // §10.5: an open draft is rebased onto the new document, and the patches it touched onto the new
  // pins, as the store does it; its issues refuse nothing.
  const draft = storedDraft
    ? structuredClone(
        rebaseDraftPatches(
          published,
          storedDraft,
          rebaseDraft(current.doc, doc, current.draft),
          current.layers,
          next,
          doc,
        ),
      )
    : null;
  const draftIssues = draft ? oneList(stackIssues({ layers: next, doc: draft })) : [];
  return { items, doc, issues, draft, draftIssues };
}

/**
 * configuration.md §10.1: the plan of upgrading the tenant's pin of `target.templateId` to
 * `target`, the case of one layer. Throws `ConfigFormatError` for a template that is not pinned, a
 * version that is not newer, and what `compareStacks` refuses.
 *
 * It puts `target` among the other layers **as they are handed to it**. With several pins a new
 * version can change the text of the others too (a role's rule or a pack's field for a type it
 * brings, a word, an option, §3.7), and that is not in this plan: whoever has several pins composes
 * both whole stacks and calls `planLayers`.
 */
export function planUpgrade(
  current: UpgradeCurrent,
  target: ConfigLayer,
  choices?: UpgradeChoices,
): UpgradePlan {
  const at = current.layers.findIndex((layer) => layer.templateId === target.templateId);
  const pinned = current.layers[at];
  if (!pinned) refuse('target', 'not_pinned');
  if (!(target.version > pinned.version)) refuse('target', 'not_newer');
  const next = current.layers.map((layer, i) => (i === at ? target : layer));
  const plan = compareStacks(current, next, choices);
  // Its issues have been a path and a code alone from the start, and stay so.
  const plain = (issues: ConfigIssue[]): ConfigIssue[] =>
    issues.map(({ path, code }) => ({ path, code }));
  return {
    from: pinOf(pinned),
    to: pinOf(target),
    pins: next.map(pinOf),
    ...plan,
    issues: plain(plan.issues),
    draftIssues: plain(plan.draftIssues),
  };
}

/** The `requires` of a module's manifest; nothing for a base and a pack. */
const requiresOf = ({ kind, manifest }: ComposedLayer): [string, number][] =>
  kind === 'module' && manifest !== null && 'requires' in manifest
    ? Object.entries(manifest.requires).sort(([a], [b]) => byCodeUnit(a, b))
    : [];

/** §10.4: what the modules of these layers need and do not find, missing or older. */
function missingModules(layers: readonly ComposedLayer[]): MissingModule[] {
  const versions = new Map(
    layers.filter((l) => l.kind === 'module').map((l) => [l.key, l.version] as const),
  );
  return layers.flatMap((layer) =>
    requiresOf(layer)
      .filter(([needs, version]) => (versions.get(needs) ?? 0) < version)
      .map(([needs, version]) => ({ module: layer.key, needs, version })),
  );
}

/** §10.4: one issue for each module that lacks something, which names all it lacks. */
function requiresIssues(missing: readonly MissingModule[]): ConfigIssue[] {
  return [...new Set(missing.map((m) => m.module))].map((module) => {
    const lacks = missing
      .filter((m) => m.module === module)
      .map((m) => `${m.needs} from version ${m.version}`);
    return {
      path: `pins.${module}`,
      code: 'requires',
      message: `The module ${module} needs ${lacks.join(' and ')}.`,
    };
  });
}

/**
 * §10.4: a record type the tenant keeps although no layer has it any more, on a table only a layer
 * may bring (`invalid_storage`), said in words that name the type.
 */
function keptTypeIssues({ doc, issues }: StackPlan, next: readonly ConfigLayer[]): ConfigIssue[] {
  const refused = new Set(
    issues.filter((issue) => issue.code === 'invalid_storage').map((issue) => issue.path),
  );
  if (refused.size === 0) return [];
  const below = liveBelow(next);
  return doc.objects
    .filter((o) => o.kind === 'record_type' && o.base !== undefined && !below.has(o.id))
    .filter((o) => refused.has(`objects.${o.id}`))
    .map((o) => ({
      path: `objects.${o.id}`,
      code: 'invalid_storage',
      message: `The record type ${o.key} is still in use here, no layer brings it any more, and its table may only be used by a type of a layer.`,
    }));
}

const refOf = ({ templateId, version, kind, key, manifest }: ComposedLayer): LayerRef => ({
  templateId,
  version,
  kind,
  key,
  rank: kind === 'module' && manifest !== null && 'rank' in manifest ? manifest.rank : null,
});

/**
 * configuration.md §10.1: the plan of any change of a tenant's pins, all targets in one version.
 * `next` are the layers of the pins `pinsAfter` gave for `targets`, and both stacks are composed for
 * this tenant (`layersOf`, §3.7): it never sees a layer as it was published. The rows are those of
 * an upgrade, over the whole stacks; beside them it says which layers are new, what modules lack and
 * which roles give more. Throws `ConfigFormatError` for an empty list of targets, a first target
 * whose layer is not in `next`, and what `compareStacks` refuses.
 */
export function planLayers(
  current: UpgradeCurrent,
  next: readonly ComposedLayer[],
  targets: readonly LayerTarget[],
  choices?: UpgradeChoices,
): LayersPlan {
  const [first] = targets;
  if (!first) refuse('targets', 'invalid_shape');
  const templateId = first.do === 'activate' ? first.templateId : first.layer.templateId;
  const pinned = (layers: readonly Pin[]) => layers.find((l) => l.templateId === templateId);
  const from = pinned(current.layers);
  const to = pinned(next);
  if (!to) refuse('targets[0]', 'not_pinned');

  const plan = compareStacks(current, next, choices);
  const requires = missingModules(next);
  const before = new Set(current.layers.map((layer) => layer.templateId));
  return {
    ...plan,
    from: from ? pinOf(from) : null,
    to: pinOf(to),
    pins: next.map(pinOf),
    issues: oneList(requiresIssues(requires), keptTypeIssues(plan, next), plan.issues),
    targets: structuredClone([...targets]),
    added: next.filter((layer) => !before.has(layer.templateId)).map(refOf),
    requires,
    widened: widenedRoles(
      effectiveConfig({ layers: current.layers, doc: current.doc }),
      effectiveConfig({ layers: next, doc: plan.doc }),
    ),
  };
}
