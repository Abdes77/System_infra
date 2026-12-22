# TADFS05 · Reading accounts, Pages, objects, figures

## Outcome

The wire reads accounts, Pages, campaigns, ad sets, ads, and what was spent per day. The watchdog and the invoice
rest on the figures: a missing one is an error, never a silent 0. Later steps copy this step's shape: one file per
subject, each operation a `WireOperation` constant.

## Read

- autobuild/steps/TADF-common.md (all of it)
- `node autobuild/steps/tadf-checks.mjs show 707 712 713 715 listAccounts getAccount listObjects getObject readFigures`
- packages/ads-wire-meta/src/wire.ts (the types of these operations); the exported signatures of src/{request,errors,money,time,json,tables}.ts
- test/fixtures/ of listAccounts, getAccount, listIdentities, listObjects, getObject, findByMarker, readFigures

## Owns

- src/{accounts,objects,figures}.ts and their tests
- src/registry.ts (own entries), test/conformance/open.json (own names leave `code`), test/fixtures/ (own operations: adding, correcting by the common file's section 4)
- test/conformance.test.ts, test/conformance/{run,context}.ts: only to repair a mistake in the runner; the report says which

## Do not change

- `src/wire.ts`, `autobuild/steps/tadf-checks.mjs`, every other package

## Rules

Rule 14: no search (the fixed line of the common file).

- `src/accounts.ts` exports `readAccount(json)` (TADFS12 uses it for `findAccounts`).
- Budgets, ends, absent objects and figures: points 5, 7 and 8 of the common file's section 2.
- An ad's link is that of `object_story_spec` (its link, or the video's button); `creative.link_url` is never asked for.
  `issues_info[].level` stands in the reason, because an ad's `WITH_ISSUES` can come from its campaign.
- Purchases are the action `omni_purchase`, leads the action `lead`, never a sum of several. No filter holds `DELETED`.

## Tags

- `accounts-usable:` each status of the spec, an unknown one, and `user_tasks` with and without the rights
- `accounts-cap:` absent and `"0"` give null; a set cap is read in the currency's unit; status 3 and 8 are not payable
- `objects-status:` each status; an unknown one is `active`
- `objects-review:` each `effective_status`, and the reasons
- `objects-budget:` `"0"`, absent and unreadable give null, for daily and lifetime; `sharedBudgetId` is null
- `objects-end:` an ad set's `end_time` and a campaign's `stop_time` as days of the account's zone; absent gives null
- `objects-keyword:` `keyword` throws `TypeError`
- `objects-absent:` 803 gives null, 100/33 is an error
- `marker-exact:` only objects that hold the marker in name or link are kept, archived ones too
- `marker-empty-page:` a page without a hit still returns its cursor
- `figures-windows:` the attribution windows and `time_increment=1` in every request, at every level, with and without cursor
- `figures-filter:` no status filter at level `account`; below it archived included and `DELETED` never
- `figures-missing:` a row without day, id or `spend` makes the answer `unknown`; another absent number is 0; other purchase and lead actions beside `omni_purchase` and `lead` change nothing
- `figures-keyword:` `keyword` throws
- `figures-too-much:` 100/1487534 is `invalid` with that code
- `figures-money:` `"12.345"` USD is 1,235 minor units; JPY; more digits than a number holds is an error
- `figures-page-size:` 250 rows of the largest realistic size (60 action types with all windows, in counts and values) stay under `maxResponseBytes` and are read

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s05`, `node autobuild/steps/tadf-checks.mjs open s05` and `node autobuild/steps/tadf-checks.mjs fixtures all` pass: listAccounts, getAccount, listIdentities, listObjects, getObject, findByMarker, readFigures are built and all their fixtures pass
- the report has the line `Verify: exit 0` and the lines `Rule 14:`, `Copied files:`, `Fixture corrections:`, `Shared ground changed:`

## Out of scope

- `findAccounts` (TADFS12); every change.

## For the reviewer

- Figures: can any answer make spending read as less than it was, or as 0, without an error?
- Objects: does a campaign that runs ever read as paused, ended or removed?
