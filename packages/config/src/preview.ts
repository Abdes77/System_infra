// The tenant document of a preview for a user who may not publish (configuration.md §8.3, design
// part 4, 2.9): the published document with the draft's pages, navigation items and theme laid
// over it. Roles, record types, fields and workflows stay the published ones, so nothing
// unpublished can widen what the user may read or write. Pure and browser-safe; no argument is changed.
import type { ConfigDoc, ConfigObject, ObjectKind } from './contract.ts';
import { byCodeUnit } from './format/issues.ts';

/**
 * The kinds a preview takes from the draft; every other kind of `OBJECT_KINDS` is published. A
 * workflow (part 8) is never taken from the draft: a preview runs no unpublished automation.
 */
export const PREVIEW_DRAFT_KINDS: readonly ObjectKind[] = ['page', 'nav_item', 'theme'];

const fromDraft = (entry: ConfigObject | undefined): boolean =>
  entry !== undefined && PREVIEW_DRAFT_KINDS.includes(entry.kind);

const byId = (doc: ConfigDoc): Map<string, ConfigObject> => {
  const out = new Map<string, ConfigObject>();
  for (const entry of doc.objects) if (!out.has(entry.id)) out.set(entry.id, entry);
  return out;
};

/**
 * For every id whose entry in either document has the kind `page`, `nav_item` or `theme`: the
 * draft's entry when it has one of those kinds, else none; so an id that changes kind between
 * the two documents never carries a role, record type or field of the draft, and never keeps a
 * published one that the draft gave another kind. For every other id: the published entry, or
 * none. Entries in ascending order of `id`; `schemaVersion` of the published document.
 */
export function previewDoc(published: ConfigDoc, draft: ConfigDoc): ConfigDoc {
  const pub = byId(published);
  const drf = byId(draft);
  const ids = [...new Set([...pub.keys(), ...drf.keys()])].sort(byCodeUnit);
  const objects: ConfigObject[] = [];
  for (const id of ids) {
    const p = pub.get(id);
    const d = drf.get(id);
    const chosen = fromDraft(p) || fromDraft(d) ? (fromDraft(d) ? d : undefined) : p;
    if (chosen !== undefined) objects.push(structuredClone(chosen));
  }
  return { schemaVersion: published.schemaVersion, objects };
}
