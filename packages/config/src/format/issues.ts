// A list of issues in the form of configuration.md §4: each pair of path and code once, sorted by
// path, then code (compared by code unit, as `<` does). Browser-safe.
import type { ConfigIssue, ConfigIssueCode } from '../contract.ts';

export class IssueList {
  private readonly seen = new Map<string, ConfigIssue>();

  add(path: string, code: ConfigIssueCode): void {
    const key = `${path}\u0000${code}`;
    if (!this.seen.has(key)) this.seen.set(key, { path, code });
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

/** Strings compared by code unit. */
export const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
