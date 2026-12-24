// Names of a set-up: the clean text of an old system's label, how two names are compared, and the
// keys made from them. Pure, and no text makes a function here throw.
//
// `slug` only makes keys: it drops every letter that is not Latin. Names are compared by `nameKey`,
// which keeps the letters of every script. An item is always compared by its `itemLabel`, the text
// that is stored, so a label that was cut is found again by the next run.
import {
  KEY_PATTERN,
  LANGUAGE_PATTERN,
  type LocalizedText,
  TENANT_KEY_PREFIX,
  TEXT_MAX,
} from '@erp/config';
import type { Wishes } from './types.ts';

/** The longest key `KEY_PATTERN` accepts. */
const KEY_MAX = 40;

/**
 * A key proposed for a label: lower case letters, digits and underscores. Equal to `slug` of the
 * builder (`packages/builder/src/schema-editor/model.ts`), which is browser code.
 */
export function slug(label: string, max = 30): string {
  const s = label
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return /^[a-z]/.test(s) ? s.slice(0, max).replace(/_+$/, '') : s ? `k_${s}`.slice(0, max) : '';
}

/** `base`, else `base` with the end of an id. Equal to `freeKey` of the builder; it may be taken. */
export function freeKey(base: string, id: string, taken: ReadonlySet<string>): string {
  const clipped = base.slice(0, 34);
  if (!taken.has(clipped)) return clipped;
  return `${clipped.slice(0, 29)}_${id.replaceAll('-', '').slice(-5)}`;
}

/** Control characters, lone surrogates, bidirectional controls, U+FEFF and white space. */
const BLANK = /[\p{Cc}\p{Cs}\p{Bidi_Control}\uFEFF\s]+/gu;

/**
 * The text of a label as it is stored: one line, no character that hides or turns text, at most
 * `max` UTF-16 units (so at most `max` code points too), no pair split. The joiners U+200C and
 * U+200D stay: names and emoji need them. A formula stays text.
 */
export function cleanLabel(raw: string, max: number = TEXT_MAX): string {
  const text = raw.replace(BLANK, ' ').normalize('NFC').trim();
  if (text.length <= max) return text;
  // With the flag `u` only a surrogate without its other half matches.
  return text
    .slice(0, max)
    .replace(/\p{Cs}$/u, '')
    .trimEnd();
}

/** What an item is called: its label, else its key, else its number. */
export function itemLabel(label: string, key: string, n: number): string {
  return cleanLabel(label) || cleanLabel(key) || `#${n}`;
}

/** A label under `en`, which every text needs, and under the workspace's language. */
export function labelText(label: string, language: string): LocalizedText {
  return LANGUAGE_PATTERN.test(language) ? { en: label, [language]: label } : { en: label };
}

/**
 * How two names are compared: accents of Latin letters and case do not count, nor which signs stand
 * between the words. Marks of other scripts count: "ハス" and "バス" are two words. A variation
 * selector only chooses the look of the character before it and does not count. A name without a
 * letter or number is compared as it is: "☎️" and "✉️" are two. No length limit.
 */
export function nameKey(text: string): string {
  const clean = cleanLabel(text, Number.POSITIVE_INFINITY).replace(/\p{Variation_Selector}+/gu, '');
  const key = clean
    .normalize('NFKD')
    .replace(/(?<=\p{Script=Latin})\p{M}+/gu, '')
    .toLowerCase()
    // After the lower case: it can leave a letter and its mark apart ("Ϊ́").
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, '_')
    .replace(/^_|_$/g, '');
  // A mark can be left without a letter: "#️⃣" and "*️⃣" have the same one.
  return /[\p{L}\p{N}]/u.test(key) ? key : `=${clean}`;
}

/**
 * Whether a key is the key of this label. Only for a label of which a key loses nothing: not one
 * with a letter `slug` drops, nor one whose end it cuts. It does not know what the object with the
 * key is called: `x_sms` can be the key of "Телефон (SMS)", and `x_field` that of any name without
 * a Latin letter; `keyIsName` tells.
 */
export function keyMatches(label: string, key: string): boolean {
  const name = nameKey(label);
  return keyKeeps(name) && name === keyName(key);
}

/** Whether a key keeps all letters of a name, given as `nameKey`. */
export function keyKeeps(name: string): boolean {
  return /^[a-z0-9_]+$/.test(name);
}

/** The name a key stands for, as `keyMatches` compares it. */
export function keyName(key: string): string {
  return nameKey(key.startsWith(TENANT_KEY_PREFIX) ? key.slice(TENANT_KEY_PREFIX.length) : key);
}

/**
 * Whether the key of an existing object may stand for its name. `names` are the `nameKey`s of its
 * labels. The key of a workspace's own object was made from a label: when `slug` drops letters of
 * one, the key can be a mere rest ("Телефон (SMS)" has `x_sms`, "Телефон" `x_field`). The key of a
 * template object was chosen by its author and stands for it whatever its translations are.
 */
export function keyIsName(key: string, names: Iterable<string>): boolean {
  if (!key.startsWith(TENANT_KEY_PREFIX)) return true;
  for (const name of names) if (!keyKeeps(name)) return false;
  return true;
}

/** How two options are compared: signs count, "C" and "C++" are two. */
export function labelKey(text: string): string {
  return cleanLabel(text).toLowerCase().normalize('NFC');
}

/**
 * The key of a new type or field: `x_` and the slug of its label, not in `taken` and always a valid
 * key. The five digits `freeKey` adds can collide among thousands of equal labels.
 */
export function objectKey(
  label: string,
  id: string,
  taken: ReadonlySet<string>,
  fallback: 'type' | 'field',
): string {
  const base = `${TENANT_KEY_PREFIX}${slug(label) || fallback}`;
  const free = (key: string): boolean => KEY_PATTERN.test(key) && !taken.has(key);
  const ending = (end: string): string => `${base.slice(0, KEY_MAX - 1 - end.length)}_${end}`;
  const short = freeKey(base, id, taken);
  if (free(short)) return short;
  let key = ending(id.replaceAll('-', '').slice(-12));
  // From the number of taken keys on: from 2 on, thousands of equal labels would be tried in turn.
  for (let n = taken.size; !free(key); n++) key = ending(String(n));
  return key;
}

/** The keys of the set-up items, by the place of the wish in its list. The look's is `look`. */
export interface WishKeys {
  types: string[];
  fields: string[];
  options: string[];
}

export function wishKeys(w: Wishes): WishKeys {
  const used = new Set<string>();
  const last = new Map<string, number>();
  const once = (base: string): string => {
    let key = base;
    let n = last.get(base) ?? 1;
    while (used.has(key)) key = `${base}~${++n}`;
    last.set(base, n);
    used.add(key);
    return key;
  };
  return {
    types: w.types.map((t) => once(`type:${t.key}`)),
    fields: w.fields.map((f) =>
      once(
        'typeId' in f.owner
          ? `field:${f.owner.typeId}:${f.key}`
          : `field:new:${f.owner.newType}:${f.key}`,
      ),
    ),
    options: w.options.map((o) => once(`options:${o.key}`)),
  };
}
