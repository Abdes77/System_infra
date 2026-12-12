// TPERFS01 (QPERF.1): every member of a field body that may change (configuration.md §2.3; `typeId`,
// `type` and `column` never change) is a unit of a patch (§6.2, storage 2): `diffBody` of a body
// with and without it gives a patch of the stored shape (`isObjectPatch`), `applyPatch` gives the
// changed body back, also when the member is taken away, and `rebasePatch` keeps the tenant's
// change when the template changes another member.
import { describe, expect, it } from 'vitest';
import {
  applyPatch,
  diffBody,
  type FieldBody,
  isObjectPatch,
  type ObjectPatch,
  rebasePatch,
} from '../src/index.ts';

const id = (n: number): string => `0190f12c-7e5f-7000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const OTHER = id(2);

const text: FieldBody = { typeId: TYPE, type: 'text', name: { en: 'Number' }, order: 10 };
const link: FieldBody = {
  typeId: TYPE,
  type: 'reference',
  name: { en: 'Company' },
  order: 20,
  targetTypeId: OTHER,
};
const choice: FieldBody = {
  typeId: TYPE,
  type: 'choice',
  name: { en: 'Stage' },
  order: 30,
  options: [{ id: 'open', label: { en: 'Open' } }],
};
const unit: FieldBody = { typeId: TYPE, type: 'orgUnit', name: { en: 'Branch' }, order: 40 };

/** [member, the body without it, the body with it]. */
const CASES: [string, FieldBody, FieldBody][] = [
  ['name', text, { ...text, name: { en: 'Number', fr: 'Numéro' } }],
  ['order', text, { ...text, order: 15 }],
  ['required', text, { ...text, required: true }],
  ['required (false)', text, { ...text, required: false }],
  ['indexed', text, { ...text, indexed: true }],
  [
    'options',
    choice,
    { ...choice, options: [...(choice.options ?? []), { id: 'won', label: { en: 'Won' } }] },
  ],
  ['targetTypeId', { ...link, targetTypeId: undefined } as never, link],
  ['unique', text, { ...text, unique: true }],
  ['unique (false)', text, { ...text, unique: false }],
  ['onDelete', link, { ...link, onDelete: 'cascade' }],
  ['autoNumber', text, { ...text, autoNumber: { prefix: 'INV-', digits: 6 } }],
  ['autoNumber (empty)', text, { ...text, autoNumber: {} }],
  ['orgUnitDefault', unit, { ...unit, orgUnitDefault: 'creator' }],
];
const clean = (b: FieldBody): FieldBody =>
  Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)) as FieldBody;

/** Changes of a member that is there to another value. */
const CHANGES: [string, FieldBody, FieldBody][] = [
  ['unique', { ...text, unique: true }, { ...text, unique: false }],
  ['onDelete', { ...link, onDelete: 'clear' }, { ...link, onDelete: 'block' }],
  [
    'autoNumber',
    { ...text, autoNumber: { prefix: 'A' } },
    { ...text, autoNumber: { prefix: 'B', digits: 4 } },
  ],
  ['required', { ...text, required: true }, { ...text, required: false }],
];

const patchOf = (before: FieldBody, after: FieldBody): ObjectPatch => {
  const patch = diffBody('field', before, after);
  expect(patch).not.toBeNull();
  expect(isObjectPatch('field', patch)).toBe(true);
  // The stored entry is JSON: what is read back is what was written.
  return JSON.parse(JSON.stringify(patch)) as ObjectPatch;
};

describe.each([...CASES.map(([m, a, b]) => [m, clean(a), b] as const), ...CHANGES])(
  'a field patch of %s',
  (_member, without, withIt) => {
    it('is of the stored shape and gives the changed body back', () => {
      const patch = patchOf(without, withIt);
      expect(applyPatch('field', without, patch)).toEqual({ body: withIt, skipped: [] });
    });

    it('takes the member away again', () => {
      const patch = patchOf(withIt, without);
      expect(applyPatch('field', withIt, patch)).toEqual({ body: without, skipped: [] });
    });

    it('keeps the tenant change when the template changes another member', () => {
      // The template renames the field; the tenant's change of the member is kept.
      const template = (b: FieldBody): FieldBody => ({
        ...b,
        name: { en: 'Renamed', de: 'Umbenannt' },
      });
      const fromName = _member === 'name';
      const other = (b: FieldBody): FieldBody => (fromName ? { ...b, indexed: true } : template(b));
      for (const [from, mine] of [
        [without, withIt],
        [withIt, without],
      ] as const) {
        const patch = patchOf(from, mine);
        const to = other(from);
        const rebased = rebasePatch('field', from, to, patch);
        expect(rebased.units.every((u) => u.status === 'tenant' && u.take === 'tenant')).toBe(true);
        if (rebased.patch !== null) expect(isObjectPatch('field', rebased.patch)).toBe(true);
        expect(applyPatch('field', to, rebased.patch).body).toEqual(other(mine));
      }
    });
  },
);
