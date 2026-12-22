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
    phone: normalizePhoneKey,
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
 * tracking parameters part of the key.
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
  if (url.search !== '') return null;
  return url.host.replace(/^www\./, '') + url.pathname.replace(/\/$/, '');
}

/** Accents and hyphens stay: without them two names could become one. */
function textKey(value: string): string | null {
  const text = value.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
  // Counted in characters, not in the units JavaScript stores them in.
  return [...text].length < 3 ? null : text;
}
