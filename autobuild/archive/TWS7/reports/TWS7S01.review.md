# Review of TWS7S01

Two problems found, both fixed.

Verify: exit 0 in 1257 s

One full `pnpm verify` after the fixes, because one of them is outside `packages/site`: typecheck, lint, check and test ok; 1,582 test files passed and 26 skipped, 62,558 tests passed and 48 skipped.

## Problems

1. **Medium: a line of Markdown could cost quadratic time.** `HEADING`, `BULLET` and `NUMBERED` in `packages/blocks/src/blocks/text/markdown.ts` ended in `\s+(.*)$`. A line of many spaces that also holds a U+2028 was tried again from each space. The characters a document may carry include U+2028, and the limit of 200 `[` does not touch this. Measured: 3.9 s for a line of 100,000 spaces; 11 ms for one language of 5,000 characters, so by arithmetic about 0.9 s for a document of 400,000 bytes, each time it is parsed. The patterns were there before this step, but this step opens the parser to hostile documents.
   - Changed: `\s+(\S.*)$`, which is linear. Old and new patterns gave the same result on 1.9 million generated lines (every line of up to six characters from an alphabet of eleven, trimmed as the parser does).
   - Test: "a line of many spaces" in `packages/blocks/test/text/markdown.test.ts`.
2. **Medium: the import test could be blinded.** `withoutComments` in `packages/site/test/imports.test.ts` took `//` and `/*` inside a regular expression for a comment. After `/https?:\/\//` the rest of the line was not checked; after `/[/*]/` the rest of the file was not, so `fetch`, a clock or a forbidden sink there passed. No file of `src` was affected today.
   - Changed: regular expressions are recognised and kept.
   - Tests: six cases that must be refused and one that must pass. Three of the six fail when the recognition is switched off; the other three guard division, tags and quotes.

## Exemption in no-crm-code:

It lets in nothing but `contact`, `company` and `companies`, in any case, as identifier or in a string, in files under `packages/site/src/`. Besides the two fixtures I ran the check on a scratch tree: `Deal`, `DEAL` and `deal` are refused under `packages/site/src`, and all four words are refused under `packages/site-x/src` and `apps/site/src`. The rule for `packages/einvoice/src` is unchanged. The header comment, both fixtures and the line in `docs/DECISIONS.md` are there.

## Known limit, not changed

The import test reads text, not types. It does not see `const f = fetch;`, `const { env } = process;`, or a style passed as an object (`createElement('p', { style: x })`, `{...{ style: x }}`). `SiteBase` has a member `style`, so the word alone cannot be refused. TWS7S04 should also prove on the rendered HTML that no `style` or `on…` attribute comes out.

## Checked

- `src/doc.ts`, `src/part.ts` and `SiteBase` against the brief: names, signatures, limits and patterns agree. The deviations in the step report are sound and recorded.
- Strictness at every level, `__proto__` and `constructor`, the refused characters, the edges of each limit; the type test runs in `typecheck`.
- `fieldsOf`: refined fields, unions, lists, own members only, throws on a bare string wherever it stands.
- `.dependency-cruiser.cjs`: `packages/site` is server-only for the apps and reaches only the four entries; `packages/server` may import it.
- `literal-text` and `logical-css`: wider scope. For `packages/site/src` the CSS rules replace the narrower rule for `left:` and `right:` on style lines, as for `packages/print/src`.
- `follow` is passed down every recursion; without it nothing changes.
- The examples: every text in every language, invented companies, `example.com` addresses.
- Ran: `pnpm test packages/site packages/blocks packages/i18n` (47 files, 764 tests passed), `pnpm --filter @erp/site typecheck`, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: all exit 0, the four new fixtures failing as expected.
- No copied file, so no row in `THIRD_PARTY.md` is needed. No new package in the lockfile. No frozen contract file changed.

## Files changed by this review

- `packages/blocks/src/blocks/text/markdown.ts`
- `packages/blocks/test/text/markdown.test.ts`
- `packages/site/test/imports.test.ts`
