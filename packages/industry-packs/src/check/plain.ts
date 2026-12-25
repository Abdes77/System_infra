// The first stage of the check: a plain copy of whatever was given, made under a budget. Everything
// after it reads only the copy, so an object that answers differently each time, throws or never
// ends can do no harm there.
import { PACK_LIMITS, type PackIssueCode } from '../lists.ts';
import { once, pathOf } from '../sections/issues.ts';
import type { PackIssue } from '../types.ts';

export type Copied =
  | { readonly copy: unknown; readonly issues: null }
  | { readonly issues: readonly PackIssue[] };

/** The bytes of a text in UTF-8; half of a surrogate pair counts as the sign that replaces it. */
function utf8Bytes(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code < 0xdc00 && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

interface Opened {
  readonly list: boolean;
  readonly keys: readonly PropertyKey[];
  readonly length: unknown;
}

/** The own keys of an object or list; null when it cannot be read or is no plain one. */
function opened(value: object): Opened | null {
  try {
    const list = Array.isArray(value);
    if (!list) {
      const prototype = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== null) return null;
    }
    const length = list ? Object.getOwnPropertyDescriptor(value, 'length')?.value : undefined;
    return { list, keys: Reflect.ownKeys(value), length };
  } catch {
    return null;
  }
}

/** One member through its descriptor, so that no getter runs; null when the object throws. */
function described(value: object, key: PropertyKey): { plain: boolean; value?: unknown } | null {
  try {
    const found = Object.getOwnPropertyDescriptor(value, key);
    if (found === undefined || !Object.hasOwn(found, 'value') || !found.enumerable) {
      return { plain: false };
    }
    return { plain: true, value: found.value };
  } catch {
    return null;
  }
}

const isEntry = (key: string, length: unknown): boolean =>
  typeof length === 'number' && /^(?:0|[1-9][0-9]{0,9})$/.test(key) && Number(key) < length;

/**
 * The copy, or what is wrong. More nodes or bytes than `PACK_LIMITS` is `too_large` at `''` and
 * nothing else; otherwise the first `PACK_LIMITS.firstIssues` in the order of the walk. Into
 * `work.steps` it counts each value, own key and character it looks at; only tests pass `work`.
 */
export function plainCopy(input: unknown, work: { steps: number } = { steps: 0 }): Copied {
  const found = once(PACK_LIMITS.firstIssues);
  const place: (string | number)[] = [];
  /** The objects the walk stands in; their number is the level. */
  const open = new Set<object>();
  let nodes = 0;
  /** Never more than the bytes of the JSON. */
  let bytes = 0;

  const isOver = () => nodes > PACK_LIMITS.nodes || bytes > PACK_LIMITS.bytes;
  const say = (code: PackIssueCode, ...member: (string | number)[]) => {
    if (!found.full) found.add({ path: pathOf([...place, ...member]), code });
  };
  const countText = (text: string) => {
    // A unit of `length` is at least one byte, so a text that is too long is not read.
    if (bytes + text.length > PACK_LIMITS.bytes) {
      bytes = Number.POSITIVE_INFINITY;
      return;
    }
    work.steps += text.length;
    bytes += utf8Bytes(text);
  };

  const membersOf = (value: object, { list, keys, length }: Opened): unknown => {
    const entries: unknown[] = [];
    const members: Record<string, unknown> = {};
    let count = 0;
    let strange = false;
    for (const key of keys) {
      if (isOver()) return null;
      work.steps += 1;
      if (list && key === 'length') continue;
      if (typeof key !== 'string' || (list && !isEntry(key, length))) {
        if (!strange) say('not_plain_data');
        strange = true;
        continue;
      }
      if (list) count += 1;
      else countText(key);
      if (isOver()) return null;
      if (key === '__proto__') {
        say('unknown_member', key);
        continue;
      }
      const member = described(value, key);
      if (member === null) {
        say('not_plain_data');
        return null;
      }
      const step = list ? Number(key) : key;
      if (!member.plain) {
        nodes += 1;
        say('not_plain_data', step);
        continue;
      }
      place.push(step);
      const copy = copyOf(member.value);
      place.pop();
      if (list) entries[step as number] = copy;
      else members[key] = copy;
    }
    // Found from the keys: a list can say that it has four thousand million entries.
    if (list && count !== length) say('not_plain_data');
    return list ? entries : members;
  };

  const copyOf = (value: unknown): unknown => {
    nodes += 1;
    work.steps += 1;
    if (typeof value === 'string') {
      countText(value);
      return value;
    }
    bytes += 1;
    if (value === null || typeof value === 'boolean' || Number.isFinite(value)) return value;
    const inside =
      typeof value !== 'object' || open.size >= PACK_LIMITS.nesting || open.has(value)
        ? null
        : opened(value);
    if (inside === null) {
      say('not_plain_data');
      return null;
    }
    open.add(value as object);
    const copy = membersOf(value as object, inside);
    open.delete(value as object);
    return copy;
  };

  const copy = copyOf(input);
  const tooLarge: Copied = { issues: [{ path: '', code: 'too_large' }] };
  if (isOver()) return tooLarge;
  if (found.issues.length > 0) return { issues: found.issues };
  return utf8Bytes(JSON.stringify(copy)) > PACK_LIMITS.bytes ? tooLarge : { copy, issues: null };
}
