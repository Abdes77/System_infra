// `setupOps` gives what the editors of the builder give (Q40.512, Q40.513). The expected operations
// are in `type-ops.expected.json`; packages/builder/test/schema-editor/intake-type-ops.test.ts makes
// them with the builder's own functions. Neither test writes the file: a rule that changes on one
// side fails there, and is to be changed on both.
import type { ConfigDoc, DraftOp, LiveObject } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { freeKey, slug } from '../../src/intake-setup/names.ts';
import { setupOps } from '../../src/intake-setup/ops.ts';
import type { SetupItem, Wishes } from '../../src/intake-setup/types.ts';
import { applyBatches, type Layer, liveOf, unsound } from './support.ts';
import file from './type-ops.expected.json' with { type: 'json' };

interface Case {
  name: string;
  layer: Layer;
  doc: ConfigDoc;
  wishes: Wishes;
  items: SetupItem[];
}
const { names, keys, cases, several } = file as unknown as {
  names: { label: string; slug: string }[];
  keys: { base: string; id: string; taken: string[]; key: string }[];
  cases: (Case & { ops: DraftOp[] })[];
  several: (Case & { objects: LiveObject[] })[];
};

/** The operations of a case, and the live configuration after them. */
function publish({ layer, doc, wishes, items }: Case) {
  const out = setupOps(items, wishes, liveOf(layer, doc));
  expect(out.problems).toEqual([]);
  const after = applyBatches(layer, doc, out.batches);
  expect(unsound(layer, doc, after)).toEqual([]);
  return { ops: out.batches.flat(), objects: liveOf(layer, after) };
}

describe('expected: equal to the builder', () => {
  it('expected: the keys of labels, and of keys that are taken', () => {
    for (const { label, slug: expected } of names) expect(slug(label), label).toBe(expected);
    for (const { base, id, taken, key } of keys)
      expect(freeKey(base, id, new Set(taken))).toBe(key);
  });

  it.each(cases)('expected: $name', (c) => {
    expect(publish(c).ops).toEqual(c.ops);
  });

  it.each(several)('expected: $name', (c) => {
    expect(publish(c).objects).toEqual(c.objects);
  });
});
