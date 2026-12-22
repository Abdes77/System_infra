# TADLS13 · review

No changes needed.

No file was changed, so the builder's full run still stands; I did not run the full `pnpm verify` (contract, section 1). The step changed no frozen contract file and copied no file from elsewhere.

## Checked

Pages opened: (22 December 2026, `?view=li-lms-2026-11`)
https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts,
https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-access-control-by-role,
https://learn.microsoft.com/en-us/linkedin/marketing/error-responses,
https://learn.microsoft.com/en-us/linkedin/shared/references/v2/ads/supported-currencies,
https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/error-handling

- **Fixtures against the pages:** methods, addresses, field names, enum words and success statuses agree. What the pages do not show is marked `confirmed: false`: the 201 of a single create, `count=500`, the older form of the URN in a page role, and fewer rows than asked for. The sums in the builder's report still match the files.
- **`createAccount`:** the 31 currencies are those of the page; `reference` only with `identityId`; no `test` member; what is left out is listed in `WIRE_NOTES`. An answer without a usable `x-restli-id` is class `unknown`.
- **`findAccounts`:** uses the request and the reading of `src/accounts.ts`, not a copy. The cursor is passed on from a page with no match.
- **`requestIdentity`:** key and body are as on the page, for the signed-in member only; both ids are checked before they enter the key; only 204 is `ok`.
- **`identityState`:** the best row counts, both URN forms are read, brand pages and other roles are left out. A full answer without the page is `truncated`, also with 100 rows and with a `next` link.
- **`closeAccount`:** the account is that of the input, and `accountOf` reads it back; only 204 is `ok`.
- **`listIdentities`** after the move of its reading into `readRoles`: same order of checks, same paging over the raw rows.
- **Deviations of the builder:** a row without a state is `unknown` instead of the brief's `none`. That is the careful side, and it is in `docs/DECISIONS.md`. The other changes in earlier files are small and named in the report.

Commands:

- `node autobuild/steps/tadl-checks.mjs` with `fixtures` and `notes` for the five operations, `scope`, `contract`: each ok
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts manager.test.ts account-of.test.ts`: `KAD14 28 of 28`, `1508 tests passed`, `tadl tests ok`
- `pnpm exec vitest run packages/ads-wire-linkedin`: 25 files, 1508 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0

## Open, for the live check

- `identityState` does not compare the member in a row with `ctx.accountId`. The finder is described as giving one member's roles, but one sample for it shows four members. If LinkedIn really did that, another member's right would be read as `granted`. I left it: the brief does not ask for the comparison, and the builder recorded the choice in `docs/DECISIONS.md`.
