// The registry of packs (Q48.107): a list of packs, checked once when the registry is created,
// copied, frozen and found by key. A set with a fault is refused with all its issues at once.
// Three stages: each pack alone (`checkPack`); the packs that passed against each other (a key, a
// prefix or a field id used twice, each at the later pack); a frozen copy of each. The copy is made
// right after the first stage, so that only the copy is compared and kept.
import { checkPack } from './check/index.ts';
import { PACKS } from './packs.ts';
import { pathOf } from './sections/issues.ts';
import type { IndustryPack, PackIssue } from './types.ts';

/** An issue of one pack of the list; `pack` is its key, else `#<index>`. */
export type PackRegistryIssue = PackIssue & { readonly pack: string };

const SHOWN_ISSUES = 5;
const SHOWN_PATH = 60;

function shown(issue: PackRegistryIssue): string {
  const path =
    issue.path.length > SHOWN_PATH ? `${issue.path.slice(0, SHOWN_PATH)}\u2026` : issue.path;
  return `${issue.pack} ${path === '' ? "''" : path} ${issue.code}`;
}

/** Thrown by `createPackRegistry` with every issue of every pack. */
export class PackRegistryError extends Error {
  readonly issues: readonly PackRegistryIssue[];

  constructor(issues: readonly PackRegistryIssue[]) {
    super(
      `industry packs refused: ${issues.length} issue(s): ` +
        issues.slice(0, SHOWN_ISSUES).map(shown).join('; '),
    );
    this.name = 'PackRegistryError';
    this.issues = Object.freeze(issues.map((issue) => Object.freeze({ ...issue })));
  }
}

export interface PackRegistry {
  /** The keys, in the order of the given list. */
  keys(): readonly string[];
  /** The pack with this key, or `null`. */
  get(key: string): IndustryPack | null;
  /** The packs, in the order of the given list. */
  all(): readonly IndustryPack[];
}

const PACK_KEY = /^[a-z][a-z0-9_]{0,29}$/;

/** What an issue calls the pack. No getter is run, and a proxy that throws is only unnamed. */
function nameOf(input: unknown, index: number): string {
  try {
    if (typeof input === 'object' && input !== null) {
      const key: unknown = Object.getOwnPropertyDescriptor(input, 'key')?.value;
      if (typeof key === 'string' && PACK_KEY.test(key)) return key;
    }
  } catch {
    // Unreadable: named by its place.
  }
  return `#${index}`;
}

/** Freezes a plain copy to the bottom. */
function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const member of Object.values(value)) deepFreeze(member);
    Object.freeze(value);
  }
  return value;
}

type Judged =
  | { readonly pack: IndustryPack; readonly issues: null }
  | { readonly issues: readonly PackIssue[] };

/** One pack alone: checked, copied, and the copy checked once more. */
function judged(input: unknown): Judged {
  const issues = checkPack(input);
  if (issues.length > 0) return { issues };
  let copy: unknown;
  try {
    copy = structuredClone(input);
  } catch {
    return { issues: [{ path: '', code: 'not_plain_data' }] };
  }
  const again = checkPack(copy);
  if (again.length > 0) return { issues: again };
  return { issues: null, pack: deepFreeze(copy as IndustryPack) };
}

/**
 * A registry of `packs`, checked once; throws one `PackRegistryError` with the issues of every
 * pack, in the order of the list. `packs` must be an array (`TypeError` otherwise). The array and
 * the packs are neither changed nor kept: every answer is made of frozen copies, the same objects
 * at every call.
 */
export function createPackRegistry(packs: readonly unknown[]): PackRegistry {
  if (!Array.isArray(packs)) throw new TypeError('createPackRegistry needs an array of packs');
  const found: PackRegistryIssue[] = [];
  const passed: IndustryPack[] = [];
  const keys = new Set<string>();
  const prefixes = new Set<string>();
  const fieldIds = new Set<string>();

  // By index and not by an iterator, so that a hole is judged like `undefined`.
  for (let index = 0; index < packs.length; index += 1) {
    const input: unknown = packs[index];
    const one = judged(input);
    if (one.issues !== null) {
      const pack = nameOf(input, index);
      for (const issue of one.issues) found.push({ ...issue, pack });
      continue;
    }
    const { pack } = one;
    const twice = (seen: Set<string>, value: string, path: string) => {
      if (seen.has(value)) found.push({ pack: pack.key, path, code: 'duplicate' });
      else seen.add(value);
    };
    twice(keys, pack.key, 'key');
    twice(prefixes, pack.prefix, 'prefix');
    pack.fields.forEach((field, i) => {
      twice(fieldIds, field.id, pathOf(['fields', i, 'id']));
    });
    passed.push(pack);
  }
  if (found.length > 0) throw new PackRegistryError(found);

  const all: readonly IndustryPack[] = Object.freeze(passed);
  const names: readonly string[] = Object.freeze(all.map((pack) => pack.key));
  const byKey = new Map(all.map((pack) => [pack.key, pack]));
  return Object.freeze({
    keys: () => names,
    get: (key: string) => byKey.get(key) ?? null,
    all: () => all,
  });
}

let shipped: PackRegistry | null = null;

/** The registry of `PACKS`, made at the first call, then kept. */
export function shippedPacks(): PackRegistry {
  shipped ??= createPackRegistry(PACKS);
  return shipped;
}
