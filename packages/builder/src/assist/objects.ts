// What the other files of this folder read of a configuration and of a page. A proposal comes from
// a model and from a server that may be newer than this build, so nothing here may throw for a
// kind, an operation, a member or a shape it does not know.
import { type ConfigDoc, type ConfigLayer, effectiveConfig } from '@erp/config';
import type { LocalizedText } from '@erp/i18n';
import { canonicalJson } from '@erp/workflow/canonical';

export type Members = Record<string, unknown>;

/** A live object as it is read here: every member may be of a kind this build does not know. */
export interface Entry {
  id: string;
  kind: string;
  key: string;
  body: Members;
}

export const isObject = (value: unknown): value is Members =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

export const same = (a: unknown, b: unknown): boolean =>
  canonicalJson(a ?? null) === canonicalJson(b ?? null);

export function entryOf(raw: unknown): Entry | null {
  if (!isObject(raw) || typeof raw.id !== 'string' || !isObject(raw.body)) return null;
  return { id: raw.id, kind: textOf(raw.kind), key: textOf(raw.key), body: raw.body };
}

/**
 * A name as it is shown. The marks that turn the direction of the text after them are left out:
 * they would reach past the name and reorder the words around it. One of nothing visible is none.
 */
function shownName(text: string): string {
  const name = text.replace(/[\u202A-\u202E\u2066-\u2069]/g, '');
  return /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Cc}]/u.test(name) ? name : '';
}

/** The name, title, label or app name of a body; null: it has none that can be seen. */
export function nameOf(body: Members): LocalizedText | null {
  for (const member of ['name', 'title', 'label', 'appName']) {
    const value = body[member];
    const texts = Object.entries(isObject(value) ? value : { en: value })
      .map(([lang, text]) => [lang, shownName(textOf(text))] as const)
      .filter(([, text]) => text !== '');
    if (texts.length > 0) return Object.fromEntries(texts);
  }
  return null;
}

/**
 * The live objects of a document over its layers, by id: the effective ones. A document this
 * build cannot read (an object of a newer kind) is laid over its layers entry by entry, so that
 * what can be read is still compared.
 */
export function liveObjects(layers: readonly ConfigLayer[], doc: ConfigDoc): Map<string, Entry> {
  const live = new Map<string, Entry>();
  let objects: readonly unknown[];
  try {
    objects = effectiveConfig({ layers, doc }).objects;
  } catch {
    objects = [...layers.map((l) => l.doc), doc].flatMap((d) =>
      isObject(d) && Array.isArray(d.objects) ? d.objects : [],
    );
  }
  for (const raw of objects) {
    const entry = entryOf(raw);
    if (isObject(raw) && raw.removed === true) live.delete(textOf(raw.id));
    else if (entry) live.set(entry.id, entry);
  }
  return live;
}

/** A block of a page where it sits. */
export interface Placed {
  id: string;
  node: Members;
  /** The blocks it is in, the outermost first. */
  above: readonly Members[];
  /** The block and the slot it is listed in; empty for the root. */
  place: string;
}

/**
 * Every block of a page body by its id, the root first: children and slots. A second block with an
 * id that was seen already (the format refuses it) stands under a key of its own, so none is lost.
 */
export function blocksOf(body: unknown): Map<string, Placed> {
  const blocks = new Map<string, Placed>();
  const visit = (node: unknown, above: readonly Members[], place: string): void => {
    if (!isObject(node)) return;
    const id = typeof node.id === 'string' ? node.id : canonicalJson(node.id ?? null);
    let key = id;
    while (blocks.has(key)) key += '+';
    blocks.set(key, { id, node, above, place });
    const inside = [...above, node];
    const lists: [string, unknown][] = [['', node.children]];
    if (isObject(node.slots)) lists.push(...Object.entries(node.slots));
    for (const [slot, list] of lists) {
      if (Array.isArray(list))
        for (const child of list) visit(child, inside, canonicalJson([id, slot]));
    }
  };
  if (isObject(body)) visit(body.root, [], '');
  return blocks;
}
