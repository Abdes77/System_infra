// @vitest-environment node
import { expect, it } from 'vitest';
import { EXAMPLE_SITES } from '../../src/examples/index.ts';
import { checkSite, type SiteDoc } from '../../src/index.ts';

/** The parts of the examples that need a key of their own. */
const KEYS: Readonly<Record<string, string>> = { booking: 'sites.booking', form: 'sites.forms' };
/** The places of the sections with such a part, and its key, read from the document itself. */
const keyedOf = (doc: SiteDoc): { at: string; key: string }[] =>
  doc.pages.flatMap((page, i) =>
    page.sections.flatMap(({ part }, j) => {
      const key = KEYS[part];
      return key === undefined ? [] : [{ at: `pages.${i}.sections.${j}`, key }];
    }),
  );

it.each(EXAMPLE_SITES)('$key is accepted, with no problem and no note', ({ doc, imageIds }) => {
  const result = checkSite(doc, {
    // A form and a booking need their keys; the rest is made of what each site has.
    features: keyedOf(doc).map(({ key }) => key),
    entitlements: [],
    imageIds: new Set(imageIds),
  });
  // No note either: neither `translation_missing` nor a page nothing leads to.
  expect(result).toEqual({ ok: true, doc, notes: [] });
});

it('an example with such a part is refused without its key, and for that alone', () => {
  const needed = new Set(EXAMPLE_SITES.flatMap(({ doc }) => keyedOf(doc).map(({ key }) => key)));
  expect([...needed].sort()).toEqual(Object.values(KEYS));
  for (const { doc, imageIds } of EXAMPLE_SITES) {
    for (const features of [[], ['sites.other'], ...Object.values(KEYS).map((key) => [key])]) {
      const options = { features, entitlements: [], imageIds: new Set(imageIds) };
      const problems = keyedOf(doc)
        .filter(({ key }) => !features.includes(key))
        .map(({ at }) => ({ path: `${at}.part`, code: 'feature_missing' }));
      const result = checkSite(doc, options);
      if (problems.length === 0) expect(result).toMatchObject({ ok: true });
      else expect(result).toEqual({ ok: false, problems });
    }
  }
});
