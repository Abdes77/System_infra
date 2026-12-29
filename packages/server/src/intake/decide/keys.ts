// What a value is compared by when a row of a source without a link looks for its record
// (docs/design/part-40-changes.md D3). The same functions make the keys of both sides. Two values
// have one key only when they are the same address, number or text written differently; nothing
// here finds values that are nearly equal.
import { hash } from 'node:crypto';
import type { FieldTypeKey } from '@erp/records/model';
import { normalizeEmailKey, normalizePhoneKey } from '../../inbox/leads-resolve.ts';
import type { MatchType, Stored } from './types.ts';

/** The match types whose stored value is a text, and what makes a key of it. */
const TEXT_KEYS: Readonly<Record<Exclude<MatchType, 'number'>, (value: string) => string | null>> =
  {
    email: normalizeEmailKey,
    phone: telephoneKey,
    url: webAddressKey,
    text: textKey,
  };

/** Whether a match rule may name a field of this type. */
export function isMatchType(fieldType: FieldTypeKey): fieldType is MatchType {
  return fieldType === 'number' || Object.hasOwn(TEXT_KEYS, fieldType);
}

/**
 * The key two values of a field type share when they are the same one, or `null`: no key, so the
 * value finds nothing and is found by nothing. A type that cannot be a match field has none, and
 * neither has a value that is not of its type; this never throws.
 *
 * A telephone number without a country code has no key: the country is not known here, and a guess
 * could join two people. A web address with a query has none either: `profile.php?id=1` and
 * `profile.php?id=2` are two people, so the query cannot be left out, and keeping it would make
 * tracking parameters part of the key. For the same reason a number with an extension and a web
 * address with a page after its `#` have none.
 */
export function matchKey(fieldType: FieldTypeKey, value: Stored): string | null {
  if (!isMatchType(fieldType)) return null;
  if (fieldType === 'number') {
    return typeof value === 'number' && Number.isFinite(value) ? String(value) : null;
  }
  return typeof value === 'string' ? TEXT_KEYS[fieldType](value) : null;
}

/**
 * The form a key is stored and looked up in. It is bound to the project, so that equal keys of two
 * projects cannot be told to be equal.
 */
export function keyHash(projectId: string, key: string): string {
  return hash('sha256', `${projectId}\n${key}`, 'hex');
}

/**
 * What shows an extension: a `#`, or a digit somewhere after a letter or after one of the marks
 * that stand before an extension (`ext. 12`, `x12`, `;ext=12`, `,12`, `~12`). Looked for from the
 * start only, so that a long text in the place of a number takes no time.
 */
const EXTENSION = /^[^\p{L}#*;,~]*(?:#|[\p{L}*;,~]\P{Nd}*\p{Nd})/u;

/**
 * The normalizer of the inbox leaves an extension out, and then everybody behind one switchboard
 * would have the same number. NFKC, for the wide forms of the marks.
 */
function telephoneKey(value: string): string | null {
  return EXTENSION.test(value.normalize('NFKC')) ? null : normalizePhoneKey(value);
}

/**
 * The page of a site that keeps its addresses after the `#`: `#/people/17`, `#!people/17`,
 * `#people/17`, `#person=17`. A single word (`#team`) is a place on a page.
 */
const PAGE_IN_FRAGMENT = /^#(?:[/!].|[^/?]+[/=])/;

/**
 * Host and path. The path stays because two businesses whose web address is a page of the same
 * social network are two, and it keeps its case because a server may tell the two apart.
 */
function webAddressKey(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.search !== '' || PAGE_IN_FRAGMENT.test(url.hash)) return null;
  // `http://www.` is what a form shows before anybody types, `http://...` what stands for nothing:
  // they are nobody's address.
  if (!/[a-z\d]/.test(url.hostname.replace(/^www\.?/, ''))) return null;
  return url.host.replace(/^www\./, '') + url.pathname.replace(/\/$/, '');
}

/** Characters nobody sees: controls, joiners, spaces without width, fillers. */
const HIDDEN = /[\p{C}\p{Default_Ignorable_Code_Point}]/gu;

/**
 * Accents, hyphens and hidden characters stay: without them two names could become one. A text
 * without a letter or a digit (`---`) is no name but a sign that there is none.
 */
function textKey(value: string): string | null {
  const text = value.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
  const seen = text.replace(HIDDEN, '');
  // Counted in characters, not in the units JavaScript stores them in.
  return [...seen].length < 3 || !/[\p{L}\p{N}]/u.test(seen) ? null : text;
}
