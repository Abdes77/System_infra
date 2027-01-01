// @vitest-environment node
import { expect, it } from 'vitest';
import { EXAMPLE_SITES } from '../../src/examples/index.ts';
import { checkSite } from '../../src/index.ts';

it.each(EXAMPLE_SITES)('$key is accepted, with no problem and no note', ({ doc, imageIds }) => {
  const result = checkSite(doc, {
    features: [],
    entitlements: [],
    imageIds: new Set(imageIds),
  });
  // No note either: neither `translation_missing` nor a page nothing leads to.
  expect(result).toEqual({ ok: true, doc, notes: [] });
});
