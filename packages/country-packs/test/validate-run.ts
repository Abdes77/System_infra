// Registers the fixed cases of `validate-cases.ts` against the package entry, one test per case,
// plus the tests that `validatePack` never throws and never changes its input. `validate.test.ts`
// (happy-dom) and `validate.node.test.ts` (node) both call it, so the two environments run the same
// tests; each test first asserts its environment.
import { describe, expect, it } from 'vitest';
import { PACK_ISSUE_CODES, type PackIssue, validatePack } from '../src/index.ts';
import { VALIDATE_CASES } from './validate-cases.ts';

function sorted(issues: readonly PackIssue[]): PackIssue[] {
  return [...issues].sort((a, b) =>
    a.path === b.path ? (a.code < b.code ? -1 : a.code > b.code ? 1 : 0) : a.path < b.path ? -1 : 1,
  );
}

/** A JSON snapshot, or null when the value cannot be written as JSON (cycle, bigint, getter). */
function snapshot(value: unknown): string | null {
  try {
    return JSON.stringify(value) ?? null;
  } catch {
    return null;
  }
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

const JUNK: unknown[] = [
  null,
  undefined,
  0,
  Number.NaN,
  'x',
  true,
  [],
  {},
  { format: 1 },
  () => null,
  new Date(0),
  new Map(),
  Symbol('pack'),
  BigInt(1),
  Object.create(null),
  [[[]]],
  { tax: { codes: [null, 1, 'x', [], {}] }, chart: { accounts: [{}], roles: [], taxAccounts: [] } },
];

/** `typeof window` is `'object'` under happy-dom and `'undefined'` under node. */
export function registerValidateTests(windowType: 'object' | 'undefined'): void {
  describe('validatePack', () => {
    it.each(VALIDATE_CASES)('$name', (c) => {
      expect(typeof window).toBe(windowType);
      expect(sorted(validatePack(c.data))).toEqual(sorted(c.issues));
    });

    it('never throws and never changes its input, frozen inputs included', () => {
      expect(typeof window).toBe(windowType);
      expect(PACK_ISSUE_CODES).toHaveLength(34);
      expect(Object.isFrozen(PACK_ISSUE_CODES)).toBe(true);
      for (const junk of JUNK) {
        const issues = validatePack(junk);
        expect(Array.isArray(issues)).toBe(true);
        expect(issues.length).toBeGreaterThan(0);
        for (const i of issues) expect(PACK_ISSUE_CODES).toContain(i.code);
      }
      for (const c of VALIDATE_CASES) {
        const before = snapshot(c.data);
        const issues = validatePack(c.data);
        expect(snapshot(c.data)).toBe(before);
        if (before === null || c.issues.some((i) => i.code === 'not_plain_data')) continue;
        const frozen = deepFreeze(JSON.parse(before) as unknown);
        expect(sorted(validatePack(frozen))).toEqual(sorted(issues));
      }
    });

    it('walks what the plain-data check read, not a proxy that answers reads differently', () => {
      expect(typeof window).toBe(windowType);
      const valid = VALIDATE_CASES.find((c) => c.issues.length === 0);
      expect(valid).toBeDefined();
      const data = JSON.parse(JSON.stringify(valid?.data)) as Record<string, unknown>;
      // Descriptors show the valid pack; a plain read throws or answers a function.
      const throwing = new Proxy(data, {
        get() {
          throw new Error('read');
        },
      });
      const lying = new Proxy(data, {
        get() {
          return () => null;
        },
      });
      expect(validatePack(throwing)).toEqual([]);
      expect(validatePack(lying)).toEqual([]);
      expect(validatePack({ tax: throwing }).length).toBeGreaterThan(0);
    });
  });
}
