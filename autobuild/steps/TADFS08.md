# TADFS08 · Status, budget, end day, bid, cap

## Outcome

The wire changes what costs money. A wrong unit here spends a hundred times too much or removes the last limit, so
units, rounding and the 0 of the cap are proven with odd amounts and currencies.

## Read

- autobuild/steps/TADF-common.md (all of it)
- `node autobuild/steps/tadf-checks.mjs show 710 721 722 723 724 decisions setBudget setAccountCap setBid "Open points"`
- packages/ads-wire-meta/src/wire.ts (the types of these operations); the exported signatures of src/{request,errors,money,time,json,tables}.ts
- test/fixtures/ of setStatus, setBudget, setEndDay, setBid, setAccountCap

## Owns

- src/change.ts and test/change.test.ts
- src/registry.ts (own entries), test/conformance/open.json (own names leave `code`), test/fixtures/ (own operations: adding, correcting by the common file's section 4)

## Do not change

- the runner (`test/conformance.test.ts`, `test/conformance/{run,context}.ts`), `src/wire.ts`, `autobuild/steps/tadf-checks.mjs`, every other package

## Rules

Rule 14: no search (the fixed line of the common file).

- `spend_cap` is **read in cents and written in whole units**; budgets are written in Meta's unit.
- No page names a smallest cap: it is 0.01, or 1 in a currency without decimals. A cap below it is raised to it, never sent
  as 0. Meta refuses a cap under what is already spent; the sum keeps to that while `spentMinor` is fresh.
- `bid_amount` goes out unchanged, for one click or one result, never times 1,000 (common file 2.17).

## Tags

- `status-archived:` `removed` is `ARCHIVED`, never `DELETED`; `keyword` throws
- `budget-units:` USD, JPY, HUF, TWD, JOD; never more than was asked
- `budget-zero:` an amount that becomes 0, a negative, broken or unsafe number throws; kind `ad_group` throws
- `end-day-one:` none or two ids throw; the end of the day in the account's zone
- `end-day-bad:` an empty, impossible or past day throws; no body holds an empty, 0 or past `end_time`
- `bid-change:` a new amount on an ad group, 300 is `300`; only taking the cap away on a campaign; every other pair throws
- `cap-units:` spent 1000 plus more 1350 USD minor units is `"23.50"`, not `2350`; JPY without decimals; the sum rounds down
- `cap-never-zero:` 0 and 0, and every small sum in five currencies: no body holds a cap equal to 0
- `cap-no-action:` no request of the package holds `spend_cap_action`
- `cap-broken:` negative, broken and unsafe numbers throw
- `change-no-success:` a 200 whose `success` is false or missing is `unknown`, `unknown`, for all five

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s08`, `node autobuild/steps/tadf-checks.mjs open s08` and `node autobuild/steps/tadf-checks.mjs fixtures all` pass: setStatus, setBudget, setEndDay, setBid, setAccountCap are built and all their fixtures pass
- the report has the line `Verify: exit 0` and the lines `Rule 14:`, `Copied files:`, `Fixture corrections:`, `Shared ground changed:`

## Out of scope

- Whether a budget is allowed (TADK, TADS); reading the account back (TADF2).

## For the reviewer

- Unit, rounding and the 0 of the cap: work out twenty amounts in the five currencies by hand from Meta's page.
- Search the whole package for any other path that sends `spend_cap`, a budget or a bid.
