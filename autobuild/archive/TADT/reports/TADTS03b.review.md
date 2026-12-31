TADTS03b · review: one important and nine smaller problems found, all repaired

## `accountOf`

1. **Important: a request that acts on another account was answered as ours.** TikTok's paths for sharing pictures and audiences (`/creative/asset/share/`, `/dmp/custom_audience/share/` and its `cancel/`; docs 1773192725768193, 1740245803888706, 1740245829978113, read today) name the other account as `shared_advertiser_ids` or `shared_advertiser_id`. `accountOf` knew only the exact names and answered our account, so the server's comparison would have passed. No operation of this package sends these fields, but later files of extra operations use the same function. Now every field ending in `advertiser_id` or `advertiser_ids`, at any depth, counts as an account. Four tests.
2. **Minor: JSON after a space in a query value** was taken for plain text, so an account inside such a filter was not compared. It throws now. One test.
3. **Minor: half a character in the query** threw a `URIError`, not the `TypeError` the function promises. Tests for it and for a name without a value (that one threw already).
4. The comment spoke of transfers only. Other `/bc/` paths that name an account (`/bc/advertiser/disable/`, `/bc/pixel/link/update/`) are answered with the Business Center too; the comment says so now.

## Conformance test (frozen after this review)

Each of these mistakes of a later builder passed before. Each check has a faulty toy that it refuses.

5. **Medium:** a change that reads `code` 0 without any data as success. Refused for every `change` except `sendResults`.
6. **Medium:** a reading that takes code 20001 (partly done) or 40002 for success; only 50000 was tried. For figures that would under-state spending.
7. **Medium:** `sendResults` was not tried with 20001 or 40002. Now 40002 is an error of the operation, after 20001 no result may be without an error, and there is one entry per result, in order.
8. **Medium:** `createAdGroup` and `createAd` with a fixed `operation_status`, when all fixtures have the same status. Both are now built with `active` and with `paused`.
9. **Minor:** a `WIRE_NOTES` entry that says `confirmed: true` while one of the member's fixtures says false.
10. **Minor:** a lead hook that gives `[object Object]`, `7.3e+18` or, as route, `0` as an id. Ids must be digits. The toy hook gave `0` as a route itself and was corrected.

## Changed files

`packages/ads-wire-tiktok/src/account-of.ts`, `test/account-of.test.ts`, `test/conformance.test.ts`, `test/toy/toy.ts`; two lines in `docs/DECISIONS.md`; the line in `autobuild/FABLE_OWED.md` that the brief asks for. No test or check was loosened. No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) changed. No file was copied from elsewhere.

## Checked without a finding

- `accountOf`: address and path spellings, repeated and escaped keys, ids as numbers, lists, bytes, byte order mark, form content type, deep nesting (refused), the two null paths, messages that quote nothing.
- Credential placeholder: the test compares `secrets` with what URL and headers use, wants the exact `Access-Token` value, and refuses any near spelling in the URL (also decoded), the body and other headers. Its pattern is the one of `packages/egress/src/request.ts`.
- The new checks against the "Interfaces" of the briefs TADTS04 to TADTS14, by reading: I found no conflict.
- Each "Done when" item has its tests; the step stayed within its paths.

## Commands

- `pnpm --filter @erp/ads-wire-tiktok typecheck` and `pnpm exec biome check packages/ads-wire-tiktok`: clean. A one-off `tsc` over the tests: clean.
- `pnpm test packages/ads-wire-tiktok`: 18 files, 654 tests passed (638 before).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run, as the brief says. The builder's full run is older than these changes.

## For the chain session

- What the step report says of transfers holds for every `/bc/*` path: `accountOf` answers the Business Center, and nothing in the transport compares the account named beside it with the tenant. Whoever calls `sendManager` must (TADM).
