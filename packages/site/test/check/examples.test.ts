// @vitest-environment node
import { expect, it } from 'vitest';
import { EXAMPLE_SITES } from '../../src/examples/index.ts';
import { checkSite } from '../../src/index.ts';

// They have no sections yet, so nothing but the two legal texts is missing.
it.each(EXAMPLE_SITES)('$key: only the legal texts are missing', ({ doc, imageIds }) => {
  const result = checkSite(doc, {
    features: [],
    entitlements: [],
    imageIds: new Set(imageIds),
  });
  expect(result).toEqual({
    ok: false,
    problems: [
      { path: 'pages', code: 'legal_page_missing' },
      { path: 'pages', code: 'privacy_missing' },
    ],
  });
});
