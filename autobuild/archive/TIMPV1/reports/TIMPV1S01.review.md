# Review of TIMPV1S01

Two mistakes in the facts, corrected by two `- TIMPV1S01 (review):` lines at the end of `docs/DECISIONS.md`. The step's report itself is not edited (a reviewer writes only this file under `autobuild/`), so **S02, S05 and S06 read the two points below over that report**. The test file needed no change.

## Problems found

1. **SHOULD, for S02 (`cellOf`): the advised way to write a number without an exponent loses small numbers.** "What exists already" advises `Intl.NumberFormat` with `maximumFractionDigits: 100`. Tried on Node 22: `1e-101` and `5e-324` become `0`, a silent change of a customer's value. With `{ useGrouping: false, maximumSignificantDigits: 21 }` 100,000 random doubles, the smallest and the largest read back equal without an exponent, and 100,000 more had the same digits as `String(n)`. Changed: a decision line.
2. **SHOULD, for S05 and S06: paging of `/leadFields`.** The report names only `additional_data.pagination` for it and says the documentation matches the package. The package (`v1/models/get-fields-response-all-of-additional-data`) has `start`, `limit`, `more_items_in_collection` directly in `additional_data`, without `next_start`, as for leads. Read only in the nested form, custom fields after the first page could be missed. Changed: a decision line that the rule "both forms" covers `/leadFields`.
3. **NOTE: `converted` exists on `/leads/archived` too.** The report names it only for `/leads`. Left out, converted leads stay out on both, which is what S05 and S06 want. Nothing changed.

## Checked

- `registry.test.ts`: `KEYS` in the four places, all old titles kept, no assertion dropped. An unlisted connector with `oauth` still fails; a key in `KEYS_WITH_OAUTH` that is not registered or has no `oauth` fails; the new test proves the rule today with its own definition.
- The code facts of "Design section 2" against the files and lines named for `call.ts`, `registry.ts`, `flow.ts`, `refresh.ts`, `check.ts`, `request.ts`, HOWTO, DECISIONS and `no-crm-code`: they hold.
- The Pipedrive table's package column against `pipedrive` 43.0.2, unpacked outside the repository: base paths, `x-api-token`, query names, limits, `updated_since`, `sort` fields and scopes of most lists. `/personFields`, `/organizationFields`, `/productFields` and `/users/me` were not opened.
- Nothing copied from the package; no product code and no frozen contract file changed.

## Not checked

- The documentation column (rate limits, request costs, the version 1 forms of custom fields) and the `cut-off` try: taken from the step's report, not repeated.

## Commands

- `pnpm test packages/server/test/connectors/registry.test.ts`: 9 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each; lint and check ran again after the decision lines.
- No full `pnpm verify`: the brief asks for none, and the review changed only `docs/DECISIONS.md`.
