// @vitest-environment node
import { expect, it } from 'vitest';
import { EXAMPLE_SITES } from '../../src/examples/index.ts';
import { checkSite, type SiteDoc } from '../../src/index.ts';

/** The places of the sections with the part `form`, read from the document itself. */
const formsOf = (doc: SiteDoc): string[] =>
  doc.pages.flatMap((page, i) =>
    page.sections.flatMap(({ part }, j) => (part === 'form' ? [`pages.${i}.sections.${j}`] : [])),
  );

it.each(EXAMPLE_SITES)('$key is accepted, with no problem and no note', ({ doc, imageIds }) => {
  const result = checkSite(doc, {
    // A form needs its key; every other example is made of what each site has.
    features: formsOf(doc).length > 0 ? ['sites.forms'] : [],
    entitlements: [],
    imageIds: new Set(imageIds),
  });
  // No note either: neither `translation_missing` nor a page nothing leads to.
  expect(result).toEqual({ ok: true, doc, notes: [] });
});

it('an example with a form is refused without the key of forms, and for that alone', () => {
  const withForm = EXAMPLE_SITES.filter(({ doc }) => formsOf(doc).length > 0);
  expect(withForm.length).toBeGreaterThan(0);
  for (const { doc, imageIds } of withForm) {
    for (const features of [[], ['sites.other']]) {
      const options = { features, entitlements: [], imageIds: new Set(imageIds) };
      const problems = formsOf(doc).map((at) => ({ path: `${at}.part`, code: 'feature_missing' }));
      expect(checkSite(doc, options)).toEqual({ ok: false, problems });
    }
  }
});
