# TADGS03a · Fixture tools: review

Four gaps found and closed, each with a test in `tools.test.ts`. None of them hid a wrong request in the repository today:
there are no fixtures yet.

## Found and changed

1. **Medium: a wrong query field passed `unknownNames`.** `ad_group_ad.ad.responsive_search_ad.path_1` was turned into `path1`
   and so taken as known; Google's field is `path1`. The same held for every name with a digit (`headline_part_1`,
   `product_type_l_1`). Now only a letter may follow `_` in `camel` (`test/fields.ts`). The one exception,
   `google_analytics_4_settings`, is written out. Its spelling is from the reviewer's knowledge of Google's proto files: the
   definition document only has `googleAnalytics4Settings`. No request of this package uses it.
2. **Low: a query with a missing space was read.** `campaign.id > 0AND …` and `'2026-12-20'ORDER BY` gave the same parts as the right
   query, so a query put together wrongly passed `expectRequest`. `readQuery` now refuses a value with a word directly behind it.
   Whether Google itself refuses it was not looked up; the rule is on the safe side.
3. **Low: two wrong frames passed `expectRequest`.** A header whose value is `undefined`, and a member `WireRequest` does not have
   (`redirect`). Both fail now.
4. **Medium: real personal data could pass the rules for fixtures.** A phone number without `+`, an escaped e-mail address or a
   member such as `access_token` was not seen inside JSON written as text (`$text`, `$base64`, or a plain text, the likely form of
   a `leadHook` notification), nor was a phone number written as a JSON number. `textsOf` in `test/fixtures.ts` now reads these too.

One line for 1 and 2 was added to `docs/DECISIONS.md`. No frozen contract file changed; nothing was copied.

## Checked

- Own attempts, by a temporary test that is removed again: 14 queries, 8 mutate bodies, one proposal, and 7 requests against
  `expectRequest`. Ingest and the other proposal cases were read in `tools.test.ts`, not tried with bodies of my own; they go
  through the same function as mutate. A 5 MB image body is read without an error.
- `v26-fields.json`: ten fields looked up in the definition document agree (form, enum values, list or single). Running
  `extract-fields.mjs` on the documents in `.tmp/tadg/` and then biome gives the same file. No type with a resource name lacks a place in `GoogleAdsRow`.
- `Metrics` is the one of `Common`, `MutateOperation` has the twelve operations, `GoogleAdsRow` is not there.
- The deviations of the builder's report are reasonable and recorded.

## Left as it is

- `unknownNames` takes an operation without content (`{}`), an `update` without `updateMask`, `LIMIT 0` and a date range that does not
  exist (`DURING LAST_31_DAYS`): no name in them is one the extract could refuse. `expectRequest` sees them when the fixture is right.
- `expectRequest` takes an extra field of another resource (`ad_group.id` in a query `FROM campaign`), as the brief allows extra
  fields. Google may refuse it.

## Commands

- `pnpm test packages/ads-wire-google`: 9 files, 727 tests passed, 1.58 s for all of them.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The test files, which the package's `tsconfig.json` leaves out, typechecked with a temporary config: no error.
- The full `pnpm verify` was not run after these changes, as the brief says; the next builder's run covers them.
