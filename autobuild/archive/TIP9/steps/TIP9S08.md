# TIP9S08 · Acceptance and documents

## Outcome

The track is measured as a whole and written down, so that the nine parts that wait for `@erp/units` can use it from the documents alone. Its KPIs are read from one run: 0 states, days and identifiers judged wrongly over 100,000 generated cases, and the shared suite passing on the stand-in.

## Read

- autobuild/SPEC.md (requirements and KPIs); the reports of the steps before in autobuild/reports/ (TIP9S01 to TIP9S07b; `Deviations:` and status only) and their `.review.md`
- packages/units/src/index.ts, src/api.ts, src/testing/index.ts, and the rule files as needed to state each rule
- docs/ARCHITECTURE.md: the table in `## 1. Components`, the code block and bullets of `## 2. Dependency rules`, and one section on a pure package as the model (search for `packages/stock`); the headings of docs/HOWTO.md and its last section
- docs/DECISIONS.md: the section `## Track TIP9: the pure rules of a unit` only, up to the next `## `

## Owns

- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/DECISIONS.md: **added lines only**; what others wrote is not touched

## Do not change

- packages/**, tools/**, apps/**, e2e/**, every other document. A fault you find is reported `STATUS: BLOCKED` with its test, not repaired here

## Interfaces

- **docs/ARCHITECTURE.md**: a row in the table of packages (`packages/units`: the pure rules of a unit; browser and server); `units         -> (none)` in the block of section 2 and one bullet of the import rules: it may be imported by `server`, and by `apps/client` and `apps/admin` through the loops of .dependency-cruiser.cjs; other packages add their line when they need it;
  a new last section `## The pure rules of a unit (track TIP9)`: what the package is for, one bullet per file with its exports and its rule in a sentence, `UnitsApi` with its handles, that design part 48 section 18 wins over 10.2, how a refusal is carried, the stand-in and the suite with who runs it (TIP2 the cases `unit`, TIP3 `money`, TIP7 `checks`), the two KPI readings with the command.
- **docs/HOWTO.md**: a new last section `## Use the rules of a unit, and test without the unit record`: import from `@erp/units`; a port typed `UnitsApi<…>` with your handles; `createPretendedUnits` with its options; running `unitsSuite` with a harness; adding a kind of cost (one line in `UNIT_COST_KINDS` and a word); what never to do (copy a rule, pick the last holding by yourself, add up an absent member as zero, use the stand-in outside tests).
- **docs/DECISIONS.md**, at the end of the track's section (before the next `## `, when one follows): every default of the briefs that no step has written yet; the spec's two (days held count the day of buying and not the day of selling; a lower reading does not change the stored last reading); one line that no migration, table, procedure, screen, feature key, frozen clause, browser test or acceptance suite was added; and `### What the neighbours take from TIP9`, these lines:
  - **For TIP2:** settles whether `unitHoldings` of several units is oldest first across all of them (so the stand-in) or per unit: no case holds it; writes `days_held` with the holdings, although Q48.305 names it for TIP3; `unitCostEntries` and `unitSales` answer in the order the rows were written; the required fields of a class are keys, as in the pack. Open: after a mistyped high reading every later one is `lower` and `usage_amount` keeps the mistake, and no procedure of 4.4 lets a person correct it, though the spec says a person can: TIP2 needs one. throws `UnitRefusal` of `@erp/units`, binds the handles, runs the suite's cases `unit`. Days from a caller go through `isDay` before the rule functions, which do not judge them; holdings and sale periods are handed over oldest first, those of one day in the order they were written, so a query needs a second sort key beside the day. `unit_holdings` needs keys for what opens no row (`arrival_key`, `end_key`), so that a second call is `repeated`. The functions of 10.2 ask `canMove` as `module`, `units.move` asks as `person`. `received_on` is written only when it was empty; a move to `received` is a coming in, with its event, only from `expected`, `delivered` or `archived`; `receiveUnit` asks `undoSale` before `arrivalOf`, and holds `unit.received` back only when it undoes a sale of a unit already here (`received_on` was set), which keeps its day; a unit already here that is taken in keeps its day. `delivered` empties `received_on`; archiving empties it as well, whoever holds the unit, and ends our holding, a scrapped unit's too. `orderUnit` closes a holding of ours that is still open and opens a new one, also for the same holder. `changeUnitHolder` to `null` in the state `sold` or `delivered` only ends our holding (and empties `received_on`, as always). After every change of holdings `acquired_on`, `disposed_on`, `days_held` and the cost totals follow `lastOwnHolding`. A harness opens the registrations of each case and puts the old ones back.
  - **For TIP3:** an entry and its taking back get their rate in one transaction: with a rate on one of them only, the total is wrong and nothing says so, because neither stands. `unit_sale_periods` needs an `end_key`; `setUnitPurchaseCost` writes two rows with one key, so the taking back gets `<key>:back`; `reverseOf` copies the rate columns of its row; a sale period follows our holding (`other`, and a new one), also when `receiveUnit` answers `intake`; "stock as if never sold" is in stock again, with the new `received_on` when it had left; both orders of selling and closing end alike, for which the time a period was closed is needed beside its day (`sold_waiting`, S02): `closeSalePeriod` after the move writes price, `internal` and `onDate` as `to` and `soldOn` and leaves that time as it is; a sale that was closed and then does not happen (a move to another state than `sold`) is marked undone; a price in another currency is converted before the readers are asked; **moving from `for_sale` to `in_preparation` keeps the period open** (design line 266), against the wording of Q48.305, "moving to and from `for_sale` by hand opens and closes a period".
  - **For TIP7:** runs the suite's cases `checks`. Under an open hold `back` never ends in `for_sale` but in the state before the unit was for sale, so KIP12 stays 0. A move that is refused because of a hold leaves a sale that was closed before it as it is: only a move that happens marks it undone. Values proposed by a supplier (`unit_lookups`) are left out one by one when their field is hidden: `withoutHidden` does not know them.
  - **For chain C:** its four designs know part 48 before `undoesSale`, `setSalePrice.was` and `from`. TFIN5's `saleNet` must answer `from` (its point 2 `posted_invoice`, point 3 `rules`), TBUY4's reader too. TBUY4 (delivered, credited in full): `receiveUnit` with the consigned owner and `undoesSale`, then `changeUnitHolder` to `own`, then the cost on the holding that answers. TBUY1's `undoIntake`: an order called off gives a customer's unit back to that customer, not to nobody. TRNT1 and all who send readings skip classes without a measure. TRNT5 sends `line` as text, uses `holdingsOn` and `totalsOf(…).total`, and stops on `incomplete`. TBUY5 and TFIN3 treat `already_reversed` as done; TBUY5 asks a person on `holding_unknown`. TFIN3, TFIN5, TFIG2, TRNT5: `lastOwnHolding`, never the last row of `unitHoldings`; TFIG7: `onItsWay`.
  - **For chain D (parts 50 and 54):** the refusal class is `UnitRefusal`, not `RecordStoreError`; work orders find their holding with `holdingsOn`; ask `usage_measure` before `addUnitReading`.
  - **For chain A:** no spec builds the `ordinary` reader of `registerSaleNet` (design 10.6 names T15K, whose spec does not have it); until one does, every ordinary sale stays `tax_open`. TIP1: ISO 10087 has no check digit, so its pack's rule never warns (S03).
- **The report** also has: `KPI:` lines with both readings; `Deploy: nothing`; `For the chain session:` pointing to that subsection; `Not verified:`.

## Rules

- You merge nothing and commit nothing: `main` is merged into the branch by the track session (builder rule 10), before this step when `main` moved and again at closing.
- The gate runs `pnpm test:e2e` after you; you do not. Numbers are copied from your run, not from other reports. If the acceptance run fails on time only, with every test passing, say so in the report with the measured time (autobuild/CHAIN_C.md, difference 5); no limit is raised.
- Builder rules 14 and 15 of autobuild/RULES.md: nothing is built here; check that the copied file of S03 has its row in THIRD_PARTY.md and its notice, and that nothing comes from n8n.
- For the reviewer: read the report's `Verify:` line and the gate's results; do not repeat the full `pnpm verify` or the browser suites.
- Neutral words in what you add, as in the code (list: autobuild/specs/TIP1/SPEC.md line 180).

## Done when

The full `pnpm verify` takes 48 to 50 minutes in this container, not the four of the rules. Run it once, last, when everything else passes, with `run_in_background` and `timeout: 7200000` from the start (a shorter limit has cost two steps a second run), its log in a file of the scratchpad; meanwhile change nothing and run no other test.

- `pg_ctlcluster 16 main start`, then `node tools/db/ensure.mjs && pnpm vitest run packages/units --reporter=json --outputFile=.tmp/tip9-kpi.json` passes with no test failed or skipped; the tests named `TIP9-K1` for states (20,000), identifiers (30,000) and holdings (50,000) make the 100,000, each proven by its case `counted …`; costs (20,000) come on top; `TIP9-K2 shared suite on the stand-in` has at least 60 cases
- one full `pnpm verify`, in the background to its end, exits 0; the report has the line `Verify: exit 0`
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` exit 0
- the three documents have the named sections, `git diff` shows no removed line in them, and every export of `src/index.ts` and `src/testing/index.ts` is named in the section of docs/ARCHITECTURE.md
- each requirement Q48.901 to Q48.908 has a line in the report with the test that proves it

## Out of scope

- Merging `main`, the pull request, messages to other chains, `autobuild/kpi.json` and docs/KPI_LOG.md (the KPIs of this track are tests), documents of tracks TIP2 and TIP3.
