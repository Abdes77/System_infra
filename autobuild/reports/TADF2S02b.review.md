# TADF2S02b: review

No fault in the product code: `P/pages.ts`, the dependency and the lockfile are right. Three gaps in the tests, all repaired in `PT`.

## Found and changed

1. **Medium, `PT/fields.test.ts`, net 2 (sources read as text).** Two ways to write `fields` into an address were not seen:
   `['fields=' + text].join('&')`, which is how `request.ts` itself puts an address together, and a pair,
   `Object.fromEntries([['fields', text]])`. Both, added to `campaign.ts` for a trial, passed all 215 tests. The two patterns are
   wider now, each form has its line in the list "would be seen as", and each trial, repeated alone, turns the test red.
2. **Low, `PT/fields.test.ts`, net 3 (hostile texts).** Empty lists were skipped, so `longHeadlines`, `paths`, `logos`, `productIds` and
   `negativeKeywords`, empty in every fixture, never got a hostile text. An empty list now gets one as its first entry.
   The wire holds: no failure came up.
3. **Low, `PT/pages.test.ts`.** It reads files through `fixtures.ts`, but had no `// @vitest-environment node` (TADF2-common, 2). Added.

## Checked, no change needed

- `PAGE_OPERATIONS` is the wire's constant and `listLeads`, exactly four; `pageRefusal` as in the brief, an empty text counts as no Page.
- `.dependency-cruiser.cjs`, `package.json`, `pnpm-lock.yaml`: only the lines of this dependency.
- `fixtures.ts`: 36 operations, names of `fields.json`, default context, bytes; a fixture of an unknown operation or kind throws.
- Trials in the wire, each put back: `encodeURIComponent` taken out of `request.ts` turns 27 tests red (net 3); one field more in
  `listIdentities` turns 2 red (net 1); `{ fields: t }` in a file off the list turns 1 red (net 2).
- No secrets, no stubs, nothing copied (no row in `THIRD_PARTY.md` needed), no frozen contract file changed.

## Run after the changes

- `pnpm test PT`: 7 files, 2510 tests passed. `tadf2-checks.mjs tests` over the two files, `free`, `untouched`, `types`,
  `scope TADF2S02b`: ok. `pnpm install --frozen-lockfile`: passes.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- The full `pnpm verify` was not run again: only test files in `PT` changed (TADF2-common, 3). The builder's run is older than these changes.
