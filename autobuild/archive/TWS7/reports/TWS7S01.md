STATUS: DONE

Verify: exit 0 in 1177 s

One full `pnpm verify`, first run, in the background: typecheck, lint, check and test ok; 1,582 test files passed and 26 skipped, 62,548 tests passed and 48 skipped. None of the skips is in this step's files.

## Done when

1. **`pnpm test packages/site packages/blocks packages/i18n` passes**: `Test Files 47 passed (47)`, `Tests 754 passed (754)`; `packages/site` alone: 6 files, 291 tests.
   - every limit at and just over its edge, unknown members, `__proto__` and `constructor` at every level, each refused character in each string, wrong types at every place: `test/doc.test.ts`, `test/limits.test.ts`, and for the builders `test/fields.test.ts`.
   - The 400,000 bytes are only a constant (`SITE_LIMITS.docBytes`) here; the check of TWS7S03 measures them, as the brief says. No test at that edge exists yet.
   - `follow` in the Markdown parser, with and without: `packages/blocks/test/text/markdown.test.ts`.
2. **`fieldsOf`** finds the 17 fields of a nested test schema with path, kind, value and `max`, and throws on a bare `z.string()`, also in an empty list, an optional or an option not taken: `test/fields.test.ts`, in the run above.
3. **The three examples parse** (`test/examples.test.ts`). The type test is in `test/doc.test.ts` ("has the type SiteDoc, both ways"), on the inferred type before it is annotated as `z.ZodType<SiteDoc>`; `pnpm --filter @erp/site typecheck` exits 0.
4. **`test/imports.test.ts`** holds the import rules and the forbidden words for `src` and the browser places, with cases that prove it refuses. It passes on `src`. No browser code exists yet, so those places are proven by the cases only.
5. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`** exit 0. `check` failed once before: `logical-css` read the words "right-to-left" in a test of mine as a class name; I reworded the test. The four new fixtures fail as expected (`selftest: … fails as expected`), and each alone exits 1: `no-crm-code/site-deal`, `no-crm-code/site-words-elsewhere`, `literal-text/site-jsx-text`, `logical-css/site-css`.

## Files edited outside `packages/site`

- `.dependency-cruiser.cjs`: `packages/site` in `folders`, `serverOnly` and `allowed`; `T('site')` for `packages/server`
- `tools/checks/layout.mjs`: `'site'`
- `tools/checks/literal-text.mjs`, `tools/checks/logical-css.mjs`: `packages/site/src` added to the scope (stricter)
- `tools/checks/no-crm-code.mjs`: the exemption, and its header comment
- `tools/checks/fixtures/`: `literal-text/site-jsx-text`, `logical-css/site-css`, `no-crm-code/site-deal`, `no-crm-code/site-words-elsewhere` (new)
- `packages/blocks/package.json`, `packages/i18n/package.json`: one export each
- `packages/blocks/src/blocks/text/markdown.ts`: `follow`; `packages/blocks/test/text/markdown.test.ts` (new)
- `pnpm-lock.yaml`: only the block `packages/site`, no new package
- `docs/DECISIONS.md`: section `## Final build, track TWS7`

`autobuild/state.json` was already changed when I began; I did not touch it.

## For the reviewer

The exemption in `no-crm-code` is the function `allowed(word)`: the path starts with `packages/site/src/` and the word, ignoring case, is one of `contact`, `company`, `companies`. In the fixture `site-deal` the three words stand beside `deal`, and its `expect.txt` pins that the only finding is `deal`.

## For later steps

- Issues carry a code as their message: `bad_text`, `bad_color`, `bad_language`, `bad_value`, `text_too_long`, `too_many`. Unknown members, missing members and wrong types keep zod's own codes and messages.
- The registry is exported as `siteFields`; kinds: `text`, `markdown`, `plain`, `address`, `time`, `email`, `phone`, `key`, `image`.
- `fieldsOf` leaves out members that are missing or null. A picture without `alt` gives only its `image` field.
- Lists in a parsed document are frozen (`.readonly()`), which the two-way type needs.
- `imageIds` of the examples is empty until sections name pictures.

Deviations:
- A `Text` is judged by our own code, not by `z.record`, which drops an own member `__proto__` in silence.
- The name of a site may not be empty; the brief gives only the longest length.
- `fieldsOf` also throws on objects that are not strict and on schema types outside the brief's list.
- Exported beyond the brief: `siteColorsSchema`, `siteFields`, `isCleanText`, the patterns, and types of fields. `inferredSiteDocSchema` is exported by `src/doc.ts` for the type test only, not by the package.
- `test/imports.test.ts` also lets `src` import `locales/*.json` of the package by a relative path, since the track's texts live there.
- The clash of `definePart`'s default `texts` with a wrong schema shows when `texts` is first called, not when the part is loaded.
- `docs/ARCHITECTURE.md` is not changed: TWS7S13b writes it.

Existing code (rule 14): the e-mail pattern is zod's (`z.regexes.email`), the colour check is `isDesignColor` of `@erp/config`. The rest is specific to this product; nothing was searched for on npm and nothing copied.

Skipped: none. The step has no live check and needs no `docs/HUMAN_TODO.md` entry.
