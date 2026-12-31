// A template upgrade and the tags a tenant's own rules hide by (chain F, review J, J-1). A role may
// hide or lock every field with a tag at once (permissions.md §1.4). When a new template version
// takes such a tag off a field, nothing of the tenant changed and the field would open without a
// word. The tag is therefore kept as the tenant's own value of the field's unit `/tags`, a conflict
// like any other of an upgrade (configuration.md §10.2, §10.8): the plan lists it, and it stays until
// a person gives it up with the choice `template`. Pure and browser-safe.
import type { ConfigDoc, ConfigObject, LiveObject, MergeUnit, PatchEntry } from './contract.ts';
import { byCodeUnit, isPatchEntry, isPlain } from './format/issues.ts';
import { patchedObject } from './format/stack.ts';

/** The unit of a field body that holds its tags (`merge.ts`, the unit table of design part 4). */
export const TAGS_UNIT = '/tags';

type Below = ReadonlyMap<string, { object: LiveObject; layer: string }>;
type Stored = ConfigObject | PatchEntry;

const RULE_PATH = /^\/rules\/[^/]+$/;
const RULE_TAGS_PATH = /^\/rules\/[^/]+\/tags$/;

const namesOf = (map: unknown): string[] => (isPlain(map) ? Object.keys(map) : []);

/** The tags a role's rules name: its `tagRules` and the `tags` of its type rules. */
function namedByBody(body: unknown): Set<string> {
  if (!isPlain(body)) return new Set();
  const rules = isPlain(body.rules) ? Object.values(body.rules) : [];
  return new Set([
    ...namesOf(body.tagRules),
    ...rules.flatMap((rule) => (isPlain(rule) ? namesOf(rule.tags) : [])),
  ]);
}

/** The tags the tenant itself states in a role entry: all of a body, of a patch what it sets. */
function statedBy(entry: Stored): Set<string> {
  if (!isPatchEntry(entry)) return namedByBody((entry as { body?: unknown }).body);
  const out = new Set<string>();
  for (const [path, value] of Object.entries(entry.patch.set ?? {})) {
    const map =
      path === '/tagRules' || RULE_TAGS_PATH.test(path)
        ? value
        : RULE_PATH.test(path) && isPlain(value)
          ? value.tags
          : undefined;
    for (const tag of namesOf(map)) out.add(tag);
  }
  return out;
}

/**
 * The tags the tenant's rules hide or lock fields by: those a role entry of `published` states and
 * the same role still names after the upgrade (`upgraded` on the new layers `now`). A tag that only
 * the template's own role names is the template's business, and a rule staff gave up no longer counts.
 */
export function tagsTenantRulesName(
  published: ConfigDoc,
  upgraded: ConfigDoc,
  now: Below,
): Set<string> {
  const after = new Map<string, Stored>(upgraded.objects.map((o) => [o.id, o as Stored]));
  const out = new Set<string>();
  for (const entry of published.objects as Stored[]) {
    if (entry.kind !== 'role' || (entry as ConfigObject).removed === true) continue;
    const stated = statedBy(entry);
    if (stated.size === 0) continue;
    const kept = after.get(entry.id);
    // Without an entry the tenant has the template's role, which then says the same.
    const live =
      kept === undefined
        ? now.get(entry.id)?.object
        : isPatchEntry(kept)
          ? patchedObject(kept, now.get(entry.id)?.object)
          : (kept as LiveObject);
    const named = namedByBody(live?.body);
    for (const tag of stated) if (named.has(tag)) out.add(tag);
  }
  return out;
}

const tagsOf = (object: LiveObject | null | undefined): readonly string[] =>
  object?.kind === 'field' ? (object.body.tags ?? []) : [];

/** A field whose tags the upgrade takes away although a rule of the tenant names them. */
export interface KeptTags {
  /** The field's tags after the upgrade: the template's, then the ones kept. */
  tags: string[];
  /** The tags in the template before and after: what the unit of the plan shows. */
  base: readonly string[];
  template: readonly string[];
  /** The field in the layers after the upgrade. */
  below: { object: LiveObject; layer: string };
}

/**
 * The fields that lose a tag of `named` between what the tenant has now (`published` on `was`) and
 * what it would have (`upgraded` on `now`), by id. A field the tenant holds with a body, or took
 * away, is its own and loses nothing.
 */
export function lostTags(
  published: ReadonlyMap<string, ConfigObject>,
  upgraded: ReadonlyMap<string, ConfigObject>,
  was: Below,
  now: Below,
  named: ReadonlySet<string>,
): Map<string, KeptTags> {
  const out = new Map<string, KeptTags>();
  if (named.size === 0) return out;
  const live = (entry: Stored | undefined, below: LiveObject): LiveObject | null =>
    entry === undefined ? below : isPatchEntry(entry) ? patchedObject(entry, below) : null;
  for (const [id, { object: before }] of was) {
    const below = now.get(id);
    const after = below?.object;
    if (before.kind !== 'field' || !below || after?.kind !== 'field') continue;
    const had = tagsOf(live(published.get(id) as Stored | undefined, before));
    const next = live(upgraded.get(id) as Stored | undefined, after);
    if (next === null) continue;
    const has = tagsOf(next);
    const lost = had.filter((tag) => named.has(tag) && !has.includes(tag));
    if (lost.length === 0) continue;
    out.set(id, { tags: [...has, ...lost], base: tagsOf(before), template: tagsOf(after), below });
  }
  return out;
}

/** The unit of the plan for kept tags; `given`: staff chose the template's value. */
export function tagsUnit(kept: KeptTags, given: boolean): MergeUnit {
  return {
    unit: TAGS_UNIT,
    status: 'both',
    take: given ? 'template' : 'tenant',
    ...(kept.base.length === 0 ? {} : { base: [...kept.base] }),
    ...(kept.template.length === 0 ? {} : { template: [...kept.template] }),
    tenant: [...kept.tags],
  };
}

/** The tenant's entry of a field with `tags` as its own value; `entry` is what it has without. */
export function withTags(
  entry: Stored | null | undefined,
  below: { object: LiveObject; layer: string },
  tags: readonly string[],
  rev: number,
): ConfigObject {
  const { object, layer } = below;
  const patch = entry && isPatchEntry(entry) ? entry.patch : {};
  return {
    id: object.id,
    kind: object.kind,
    key: entry?.key ?? object.key,
    rev,
    base: { layer, rev: object.rev },
    patch: { ...patch, set: { ...patch.set, [TAGS_UNIT]: [...tags] } },
  } as unknown as ConfigObject;
}

/** The value of `/tags` a stored entry sets; undefined when it sets none. */
const setTags = (entry: Stored | undefined): string[] | undefined =>
  entry !== undefined && isPatchEntry(entry)
    ? (entry.patch.set?.[TAGS_UNIT] as string[] | undefined)
    : undefined;

/**
 * The open draft after an upgrade that kept tags: an entry the draft holds without a word on the
 * field's tags, or dropped, takes the tags the upgrade put into the published document. Else the
 * next publish would take the protection away and nobody would have decided it. A draft that sets
 * or unsets the tags itself is a person's change and stays.
 */
export function draftWithKeptTags(
  published: ConfigDoc,
  upgraded: ConfigDoc,
  draft: ConfigDoc,
  now: Below,
): ConfigDoc {
  const before = new Map<string, ConfigObject>(published.objects.map((o) => [o.id, o]));
  const mine = new Map<string, ConfigObject>(draft.objects.map((o) => [o.id, o]));
  let changed = false;
  for (const entry of upgraded.objects) {
    const tags = entry.kind === 'field' ? setTags(entry) : undefined;
    if (tags === undefined || setTags(before.get(entry.id)) !== undefined) continue;
    const below = now.get(entry.id);
    const held = mine.get(entry.id) as Stored | undefined;
    if (below === undefined || (held !== undefined && !isPatchEntry(held))) continue;
    if (held && (setTags(held) || held.patch.unset?.includes(TAGS_UNIT))) continue;
    mine.set(entry.id, withTags(held, below, tags, held?.rev ?? entry.rev));
    changed = true;
  }
  if (!changed) return draft;
  return { ...draft, objects: [...mine.values()].sort((a, b) => byCodeUnit(a.id, b.id)) };
}
