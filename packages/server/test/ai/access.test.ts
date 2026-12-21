// The access digest of a stored conversation (T13DS03a, design part 13 §2.23): a pure helper, no
// database. It moves exactly when the held roles or the effective policy move.
import { createHash } from 'node:crypto';
import type { AccessPolicy, TypePolicy } from '@erp/records';
import { canonicalJson } from '@erp/workflow';
import { describe, expect, it } from 'vitest';
import { accessDigest } from '../../src/ai/access.ts';

const allow = { allow: true } as const;
const deny = { allow: false } as const;
const typePolicy = (over: Partial<TypePolicy> = {}): TypePolicy =>
  ({
    read: allow,
    create: allow,
    update: deny,
    delete: deny,
    hidden: [],
    readonly: [],
    ...over,
  }) as TypePolicy;
const policy = (types: Record<string, TypePolicy>): AccessPolicy => ({ types });

describe('accessDigest', () => {
  it('is SHA-256 hex of the canonical JSON of { v: 1, roles (sorted), policy }', () => {
    const p = policy({ deal: typePolicy() });
    const expected = createHash('sha256')
      .update(canonicalJson({ v: 1, roles: ['a', 'b'], policy: p }), 'utf8')
      .digest('hex');
    expect(accessDigest(['b', 'a'], p)).toBe(expected);
    expect(accessDigest(['b', 'a'], p)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('does not depend on the order of the roles or of the keys', () => {
    const one = policy({ deal: typePolicy(), company: typePolicy({ hidden: ['f1'] }) });
    const two: AccessPolicy = {
      types: {
        company: {
          hidden: ['f1'],
          readonly: [],
          delete: deny,
          update: deny,
          create: allow,
          read: allow,
        },
        deal: typePolicy(),
      } as Record<string, TypePolicy>,
    };
    expect(accessDigest(['r2', 'r1'], one)).toBe(accessDigest(['r1', 'r2', 'r1'], two));
  });

  it('moves with a role, a hidden field, a narrowed read rule or a new type', () => {
    const base = policy({ deal: typePolicy() });
    const digest = accessDigest(['r1'], base);
    expect(accessDigest(['r1', 'r2'], base)).not.toBe(digest);
    expect(accessDigest([], base)).not.toBe(digest);
    expect(accessDigest(['r1'], policy({ deal: typePolicy({ hidden: ['amount'] }) }))).not.toBe(
      digest,
    );
    const narrowed = typePolicy({
      read: { allow: true, when: { op: 'eq', field: 'owner', value: 'u1' } } as never,
    });
    expect(accessDigest(['r1'], policy({ deal: narrowed }))).not.toBe(digest);
    // A role variable expanded to another org unit is another condition, so another digest.
    const otherUnit = typePolicy({
      read: { allow: true, when: { op: 'eq', field: 'owner', value: 'u2' } } as never,
    });
    expect(accessDigest(['r1'], policy({ deal: otherUnit }))).not.toBe(
      accessDigest(['r1'], policy({ deal: narrowed })),
    );
    expect(accessDigest(['r1'], policy({ deal: typePolicy(), company: typePolicy() }))).not.toBe(
      digest,
    );
  });
});
