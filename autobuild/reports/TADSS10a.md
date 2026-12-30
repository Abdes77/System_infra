STATUS: DONE

Verify: exit 0 in 1349 s (1574 test files, 60321 tests)

Built in a lane on top of TADSS11a; the full run is that of the reviewed code in the main checkout, the third one. The first (1,292 s, 3 timeouts of 5 s in `packages/db/test/ads-due.test.ts` and `packages/server/test/advertising/changes/journal.test.ts`) met a server without free connections: TADS-F5 in `autobuild/FINDINGS.md`; `ads-due.test.ts` now closes its connections after each test. The second (1,446 s, 1 failed) met a chance failure in a test that is not of this track, `packages/server/test/formulas-with-features.test.ts`: TADS-F6.

Size: 268 + 552 lines (code + tests), 3 changed lines of attack cases, 5 lines of docs/DECISIONS.md.

## Done when

All commands ran in the lane's own namespace and database.

- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/owned.test.ts`: 1 file, 60 tests, exit 0.
- `pnpm test packages/server/test/advertising`: 17 files, 484 tests, exit 0.
- `node autobuild/steps/phases.mjs`: typecheck, lint and check each exit 0. `free`, `scope`, `contract`, `attacks --complete` and
  `attacks --step TADSS10a` (6 asked for): exit 0.
- An asset `running` passes, one `none` does not: "an asset still being processed", "an asset that was forgotten vouches no more".
- `noteConversion` twice is one row, removed and back; refused for another tenant's account, one that does not exist, a closed one, `data` of 2,049
  bytes (2,048 pass), `data` that is no plain object, an empty id and one of 201 characters, the status `active`.
- Each source of a yes (13: six kinds of object, a removed one, the identity, an asset ready and running, a report id, the routes `page`
  and `form`), and for each one: no at another account of the tenant, at tenant B, at B with A's account id, at A with B's, and as
  one of ten of which nine are known.
- With `22~44` and `33~77` stored: `22~77` no; with `55~66` of the other tenant: `22~66` no. Campaign 12 with the budget of 15: no. A
  swapped budget: no without this run's read, yes with it in `recorded`. `2` for `22~44`: refused, with ten more forms of `namedAs`.
- A route of the tenant with another account, one of another tenant with this account's id, of another kind or platform, given back: no.
- One read transaction, each table asked once, `ads_route_find` only for what nothing else explains, and none after the first unknown id.
- `noteAsset` twice keeps one row with the last values; another tenant's account is refused and nothing is written for either tenant.
- Attack cases A2-1 to A2-6 are run; A2-4 is corrected as the brief says, nothing else in the file changed.
- Do the tests bite: fifteen faults were planted one at a time (rows of every account for each table, a route without its tenant or
  account, `recorded` believed for any account, parts of two rows as one id, a digit not looked at, a closed account, and so on). All were found.

Rule 14: nothing generic is built here, so nothing was searched for outside; used: `canonicalJson` of `@erp/workflow/canonical`, `node:crypto`, `platformApi().ads_route_find`, `isAccountId` and `lockAccount` of `accounts/rows.ts`, `adsNow`, and the helpers of `test/advertising/support.ts`. No package, no copied file.

Provides: in `packages/server/src/advertising/core/owned.ts`:
- `sourcesOf(db, { accountId, ids, recorded, namedAs? }): Promise<{ ok: true; names: string[] } | { ok: false; id: string }>`; `id` is the first one
  without a source, or one whose `namedAs` does not stand in it. An empty list is ok without asking the database.
- `makeOwned(names): (db, accountId, ids) => Promise<boolean>`; `isComposed(id, namedAs?): boolean`; the type `IdNames = (id) => readonly string[]`.
- `assetKey(kind, description): string` (`<kind>:<64 hex>`); the type `AssetKind`; `noteAsset(tx, { accountId, kind, key, platformId, label, state, now }):
  Promise<void>`: `platformId` null for `none`, and it must be given for `ready` (the database refuses else); `not_found` for a foreign account.
- `noteConversion(tx, { accountId, externalId, label, state, data, now }): Promise<string>` answers our id of the row; `ValidationError` with `not_found`,
  `account_closed`, `too_large`, `too_long`, `invalid_value`. The caller holds the tenant's lock (`lockSettings`).

For the next steps:
- TADSS10b: `makeOwned` knows only the names, not the tenant and account they were found for: the interface gives it nothing else. Make it anew for each
  request, from the `sourcesOf` of the same `db` and account, and never keep it. A test there should show that.
- TADSS10b: `recorded` is believed as it stands. Hand in only what answers to requests of this change gave, never an id of an action or a payload.
- TADSS10b: `makeOwned` refuses more than 200 ids also when it is asked for parts: about 100 composed ids of two parts are the most one request can name.
- TADSS14: a name of an object goes into `data.name`; `noteConversion` writes the label there too.

Deviations: a few small ones, each but the last with its line in docs/DECISIONS.md:
- A route is asked for under exactly the text of the id, not through `routeText` of TADSS11a, whose comment says that who looks a route up asks with it.
  `routeText` joins the parts of an identity and drops the case, so it is not "a text equal to the id". Such an identity is known by the account's row.
- `noteAsset` does not lock the account (its caller may hold a change already, and accounts come before changes); `noteConversion` does.
- A label over 500 characters is cut. `noteConversion` sets `ours` true.
- `sourcesOf` takes no `now`; for `ads_route_find`, which only checks that the time is the real one, it asks `adsNow()`, as `routes.ts` does.

Skipped: only the full `pnpm verify` and `tads-checks.mjs save`, as this lane was told; there is no live check in this step. No fault was found in TADSS11a or TADSS05c.
