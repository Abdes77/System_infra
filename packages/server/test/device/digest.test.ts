// `typeDigest` and `offDeviceFields` (T13AS02, docs/design/part-13.md §2.5, §2.6): the digest
// covers the visible fields (id and type), the hidden field ids and the read rule, whatever their
// order; the off-device fields are those whose `tags` is a non-empty array.

import { createHash } from 'node:crypto';
import { buildAccessPolicy, ROLE_VARS_MAX_IDS, type RoleDef } from '@erp/permissions';
import type { FieldDef, RecordTypeDef, TypePolicy } from '@erp/records';
import { canonicalJson } from '@erp/workflow';
import { describe, expect, it } from 'vitest';
import { offDeviceFields, typeDigest } from '../../src/device/digest.ts';

const F1 = '0190f500-0000-7000-8000-000000000001';
const F2 = '0190f500-0000-7000-8000-000000000002';
const F3 = '0190f500-0000-7000-8000-000000000003';
const F4 = '0190f500-0000-7000-8000-000000000004';

const fields: FieldDef[] = [
  { id: F2, key: 'name', type: 'text', required: true },
  { id: F1, key: 'amount', type: 'money', column: 'amount' },
  { id: F3, key: 'stage', type: 'choice', options: [{ id: 'open' }, { id: 'won' }] },
];
const type = (over: Partial<RecordTypeDef> = {}): RecordTypeDef => ({
  id: '0190f500-0000-7000-8000-0000000000a1',
  key: 'deal',
  storage: 'json',
  fields,
  ...over,
});
const allow = { allow: true };
const policy = (over: Partial<TypePolicy> = {}): TypePolicy => ({
  read: allow,
  create: allow,
  update: allow,
  delete: allow,
  hidden: [],
  readonly: [],
  ...over,
});
const ownRecords: TypePolicy['read'] = {
  allow: true,
  when: { v: 1, root: { op: 'eq', left: { field: F2 }, right: { var: 'user.id' } } },
};

describe('typeDigest', () => {
  it('is 16 lowercase hex characters', () => {
    expect(typeDigest(type(), policy())).toMatch(/^[0-9a-f]{16}$/);
  });

  it('gives the same digest for the same type and policy', () => {
    expect(typeDigest(type(), policy({ read: ownRecords, hidden: [F1] }))).toBe(
      typeDigest(type(), policy({ read: ownRecords, hidden: [F1] })),
    );
  });

  it('is SHA-256 over the canonical JSON of the visible fields, the hidden ids and the read rule', () => {
    const text = canonicalJson({
      fields: [
        { id: F2, type: 'text' },
        { id: F3, type: 'choice' },
      ],
      hidden: [F1],
      read: ownRecords,
    });
    const expected = createHash('sha256').update(text).digest('hex').slice(0, 16);
    expect(typeDigest(type(), policy({ read: ownRecords, hidden: [F1] }))).toBe(expected);
  });

  it('changes when a field is hidden', () => {
    expect(typeDigest(type(), policy({ hidden: [F3] }))).not.toBe(typeDigest(type(), policy()));
  });

  it("changes when a field's type changes", () => {
    const changed = fields.map((f) => (f.id === F2 ? { ...f, type: 'longText' as const } : f));
    expect(typeDigest(type({ fields: changed }), policy())).not.toBe(typeDigest(type(), policy()));
  });

  it('changes when a field is added', () => {
    const added = [...fields, { id: F4, key: 'note', type: 'text' as const }];
    expect(typeDigest(type({ fields: added }), policy())).not.toBe(typeDigest(type(), policy()));
  });

  it('changes when read.when changes', () => {
    const other: TypePolicy['read'] = {
      allow: true,
      when: { v: 1, root: { op: 'ne', left: { field: F2 }, right: { var: 'user.id' } } },
    };
    const base = typeDigest(type(), policy({ read: ownRecords }));
    expect(typeDigest(type(), policy({ read: other }))).not.toBe(base);
    expect(typeDigest(type(), policy({ read: allow }))).not.toBe(base);
  });

  it('changes when reading is refused', () => {
    expect(typeDigest(type(), policy({ read: { allow: false } }))).not.toBe(
      typeDigest(type(), policy()),
    );
  });

  it('does not depend on the order of the fields or of hidden', () => {
    const reversed = [...fields].reverse();
    expect(typeDigest(type({ fields: reversed }), policy({ hidden: [F3, F1] }))).toBe(
      typeDigest(type(), policy({ hidden: [F1, F3] })),
    );
  });

  it('does not depend on what the device never sees: keys, storage, options, other rules', () => {
    const relabelled = fields.map((f) => ({ ...f, key: `${f.key}_x`, required: !f.required }));
    expect(
      typeDigest(
        type({ fields: relabelled, key: 'other', storage: 'table', table: 'deals' }),
        policy({ create: { allow: false }, update: { allow: false }, readonly: [F2] }),
      ),
    ).toBe(typeDigest(type(), policy()));
  });

  it('does not read tags, so T12D adding them leaves digests as they are', () => {
    const tagged = fields.map((f) => ({ ...f, tags: ['pii'] }) as FieldDef);
    expect(typeDigest(type({ fields: tagged }), policy())).toBe(typeDigest(type(), policy()));
  });
});

describe('offDeviceFields', () => {
  it("gives [] for today's fields", () => {
    expect(offDeviceFields(type())).toEqual([]);
    expect(offDeviceFields(type({ fields: [] }))).toEqual([]);
  });

  it('gives the ids of the fields with a non-empty tags array, sorted', () => {
    const tagged = [
      { id: F4, key: 'ssn', type: 'text', tags: ['pii'] },
      { id: F2, key: 'name', type: 'text', tags: [] },
      { id: F3, key: 'salary', type: 'money', tags: ['pii', 'finance'] },
      { id: F1, key: 'stage', type: 'choice' },
      { id: '0190f500-0000-7000-8000-000000000000', key: 'odd', type: 'text', tags: 'pii' },
      { id: '0190f500-0000-7000-8000-000000000009', key: 'nil', type: 'text', tags: null },
    ] as unknown as FieldDef[];
    expect(offDeviceFields(type({ fields: tagged }))).toEqual([F3, F4]);
  });
});

describe('typeDigest with link rules (T12CS04, design part 12, 2.10)', () => {
  const FALSE = { v: 1 as const, root: { op: 'or' as const, args: [] } };
  const viaRead = (...fields: string[]): TypePolicy['read'] => ({
    allow: true,
    when: FALSE,
    via: fields.map((field) => ({ field })),
  });

  it('hashes the read rule with its branches: only the branches differ, the digest differs', () => {
    const digests = [
      typeDigest(type(), policy({ read: viaRead(F1) })),
      typeDigest(type(), policy({ read: viaRead(F3) })),
      typeDigest(type(), policy({ read: viaRead(F1, F3) })),
      typeDigest(type(), policy({ read: viaRead(F3, F1) })),
      typeDigest(type(), policy({ read: { allow: true, when: FALSE } })),
      typeDigest(
        type(),
        policy({ read: { allow: true, when: FALSE, via: [{ field: F1, when: ownRecords.when }] } }),
      ),
    ];
    expect(new Set(digests).size).toBe(digests.length);
    expect(typeDigest(type(), policy({ read: viaRead(F1) }))).toBe(digests[0]);
  });
});

describe('typeDigest with role variables (T12CS12, design part 12, 2.7, 5.4)', () => {
  // The digest is taken over the store's policy, built with the user's own attributes: a change of
  // units changes the read rule, so a device drops what it kept under the old one; a condition the
  // cap refuses gives the refused rule, never the one of another member.
  const UNIT = (n: number) =>
    `0190f500-0000-7000-8000-0000000001${n.toString(16).padStart(2, '0')}`;
  const T = type().id;
  const scoped = {
    id: '0190f500-0000-7000-8000-0000000000b1',
    grants: {},
    rules: {
      [T]: {
        read: {
          allow: true as const,
          when: {
            v: 1,
            root: { op: 'in', left: { field: F2 }, right: [{ var: 'user.orgUnits' }] },
          },
        },
      },
    },
  } as unknown as RoleDef;
  const digestOf = (orgUnits: string[]) => {
    const p = buildAccessPolicy([scoped], { id: UNIT(0xff), orgUnits }).types[T] as TypePolicy;
    return typeDigest(type(), p);
  };

  it('differs for two members of different units and follows a change of units', () => {
    const inA = digestOf([UNIT(1)]);
    expect(digestOf([UNIT(1)])).toBe(inA);
    expect(digestOf([UNIT(2)])).not.toBe(inA);
    expect(digestOf([UNIT(1), UNIT(2)])).not.toBe(inA);
    expect(digestOf([])).not.toBe(inA);
  });

  it('a member over the cap gets the digest of a refused read, whatever their ids', () => {
    const many = (start: number) =>
      Array.from(
        { length: ROLE_VARS_MAX_IDS + 1 },
        (_, n) => `0190f500-0000-7000-8000-${(start + n).toString(16).padStart(12, '0')}`,
      );
    const refused = typeDigest(type(), policy({ read: { allow: false } }));
    expect(digestOf(many(0x100000))).toBe(refused);
    expect(digestOf(many(0x200000))).toBe(refused);
  });
});
