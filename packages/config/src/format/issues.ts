// A list of issues in the form of configuration.md §4: each pair of path and code once, sorted by
// path, then code (compared by code unit, as `<` does). Browser-safe.
import type { ConfigIssue, ConfigIssueCode, PatchEntry } from '../contract.ts';

export class IssueList {
  private readonly seen = new Map<string, ConfigIssue>();

  /** One issue per path and code: a later `add` of the pair changes nothing, its message included. */
  add(path: string, code: ConfigIssueCode, message?: string): void {
    const key = `${path}\u0000${code}`;
    if (!this.seen.has(key)) {
      this.seen.set(key, message === undefined ? { path, code } : { path, code, message });
    }
  }

  get size(): number {
    return this.seen.size;
  }

  toArray(): ConfigIssue[] {
    return [...this.seen.values()].sort((a, b) =>
      a.path < b.path ? -1 : a.path > b.path ? 1 : a.code < b.code ? -1 : a.code > b.code ? 1 : 0,
    );
  }
}

export const isPlain = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/** Whether a value is JSON: finite numbers, strings, booleans, null, arrays, plain objects. */
export function isJson(value: unknown): boolean {
  const stack: unknown[] = [value];
  const seen = new Set<unknown>();
  while (stack.length > 0) {
    const v = stack.pop();
    if (v === null || typeof v === 'string' || typeof v === 'boolean') continue;
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) return false;
      continue;
    }
    if (typeof v !== 'object' || seen.has(v)) return false;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const child of v) stack.push(child);
    } else {
      const proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) return false;
      for (const child of Object.values(v)) stack.push(child);
    }
  }
  return true;
}

/**
 * Whether an entry of a document is a patch entry (configuration.md §1.2): it has `patch`, no
 * `body` and is no tombstone. Only a tenant document as stored holds one.
 */
export const isPatchEntry = (entry: unknown): entry is PatchEntry =>
  isPlain(entry) &&
  Object.hasOwn(entry, 'patch') &&
  !Object.hasOwn(entry, 'body') &&
  entry.removed === undefined;

/** Strings compared by code unit. */
export const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
