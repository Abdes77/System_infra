# Spec of track TFIG8: totals over several legal entities

Part 57, figures and advice (`docs/design/part-57.md`; read D13, 4.1 (`eliminate`), 4.2, 4.6 "Group", 4.7, 5). One income statement over several legal entities of one workspace, in one currency, with the sales between them taken out. For management, not statutory group accounts.
Inventory row: group totals; also results by unit of business and internal transfers of 18.11.
Needs: TFIG6 (package, sales by legal entity, module), T14F (the field `legalEntity`), T18R (income statement). Wanted, not needed: T17L (supplier bills in the ledger). Migrations: none planned; numbers 5750 to 5759 are this track's. Step ids `TFIG8S01` and on. Branch `claude/final-build-tfig8`. Feature key `figures.group`, off.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. Step gates run the
step's own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
the catalogs, in every language file there. Words are neutral: unit, sale, seller, buyer, job; no word of one trade outside a test's example pack. Nothing here may stop a hosted
app from starting when a variable is missing. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

**Held.** No track of parts 49 to 57 starts before TIP2 and TIP8 of part 48 are in `main` or in the lane as code. Of itself the track needs of part 48 only the module's layer for its page, which comes with TFIG6; it waits for the ledger.

## Where the track starts

- T18R: `ledger.reports.incomeStatement({ legalEntityId, from, to, compareFrom?, compareTo?, costCenterId?, projectId? })` gives `{ currency, engine, sections, subtotals }`. The report lines (`REPORT_LINES`, `packages/ledger/src/accounts.ts`: `pl.revenue`, `pl.goods`, ...) are common to all charts of accounts. Results by cost centre are already there.
- T18L: posted lines are records of `ledger_line` with `entry`, `partner`, `account`, `legal_entity`, `entry_date`, `debit`, `credit`; sums through the caller's store.
- The rule for a sales invoice puts the customer as `partner` on the receivable and on the revenue lines (`packages/ledger/src/rules/invoice.ts`). The rule for a supplier bill (T17L) puts the supplier only on the payable line. So the internal part of a bill is found through its entry, not through its cost lines. A bill's line is booked as cost, or, for goods for stock, to the role `grni` (a liability) with `purchase_variance`; the stock entries that follow (`stock`) name no supplier. Payments and their exchange differences are entries of other kinds; a closing invoice or credit note may carry `fx_gain` or `fx_loss` too.
- Entry kinds (`ledger_entry.kind`): `invoice`, `credit_note`, `purchase_invoice`, `purchase_credit`, `payment`, `stock`, `reversal` and others; a reversal names its entry in `reverses`.
- `rateSourceFor(tenantId, deps).rateOn({ from, to, day })` gives a rate or null (`packages/server/src/money/rates.ts`).
- Customers and suppliers are records with a VAT number and a registration number; nothing marks one as the company itself.

## Reuse

T18R's statement for each company, so that no second way to read the ledger appears; `rateSourceFor`; `convertAmount`. New: the links to own parties, the matching. No npm package is needed.

## Requirements

- **Q57.73 Own companies.** Setting `figures.own_parties`: at most 100 links `{ legalEntityId, typeId, recordId }`. `.suggest` lists records whose VAT number or registration number equals that of a legal entity (spaces and case aside); `.set` (grant `customize`) stores what a person confirmed. One record belongs to one entity. A name is never a reason.
- **Q57.74 The statement.** `figures.group.incomeStatement({ legalEntityIds, from, to, currency })`, 2 to 20 entities: per report line each company, what was taken out, and the total; subtotals; the two lines "internal sales" and "internal purchases"; `unmatched`; `leftOut`; `basis: 'management'`. An entity whose ledger the caller may not read in full is `NOT_FOUND`; nothing is given for the others either, so that a total never hides a gap. Without a ledger the call says `LEDGER_OFF`.
- **Q57.75 Months and currency.** The period is whole months. Each month of each company is converted at the rate of its last day, the running month at today's. A missing rate: the company is in `leftOut` with currency and month, and the total says it is incomplete. The rates used are in the answer.
- **Q57.76 Internal entries.** Only posted entries of the kinds `invoice`, `credit_note`, `purchase_invoice`, `purchase_credit`, and `reversal` of one of these, that have a line whose partner is linked to another of the chosen entities. Seller's side: their income lines with that partner. Buyer's side: the net of all lines of the entry except payables, VAT and the roles `fx_gain` and `fx_loss`; so cost, `grni` and variance. Payments, stock entries and entries typed by hand are never read; an entry typed by hand between own companies is therefore not taken out, and the help text says so. Test: a payment between two own companies with an exchange difference changes nothing.
- **Q57.77 Taking out.** `eliminate({ income, purchases })` per pair of companies over the **whole period asked**, each side converted month by month before: `matched = min(income, purchases)`. Two lines of their own: internal sales less `matched` in income, internal purchases less `matched` in cost. The companies' own lines stay as they are. Design's numbers: a bill with one line booked as cost (50,400) and one for stock (16,800, on `grni`): matched 67,200, income 5,380,800, cost 4,468,800, result 912,000. A sale invoiced in January and booked by the buyer in February matches in a report over the quarter.
- **Q57.78 The result never changes.** In 1,000 generated groups, income less cost of the total equals the sum of the companies' results to the minor unit.
- **Q57.79 Unmatched is shown.** The part without a counterpart (a bill not booked yet, booked outside the period, a rate difference) stays in the total and is listed with its entries by `figures.group.internalEntries`. Two companies in two currencies differ by the rate; that difference appears here and is named as possible reason.
- **Q57.81 Said everywhere.** The sentence "management total, not statutory group accounts; profit on goods and units still held inside the group is not removed" is a fixed sentence of the `FigureTable` (Q57.33), so it stands on screen, in the PDF, the sheet and the scheduled file. How much is still held is not known (a unit's cost even reaches the stock account by an entry of its own, design 53, D27), so no amount is named. No procedure or text uses the word consolidated.
- **Q57.82 Screen: group.** The page "Group" of design 4.7 from `report.figures`: companies side by side, the two internal lines, the total, the sentence, and below what does not match, folding out to its entries. A company left out for a missing rate is named above the table.
- **Q57.83 Screen: own companies.** In the settings: suggested links with the number that is equal, confirm or remove, search for another record; saved as one change.
At most 5,000 internal entries per call, else `TOO_MANY_RECORDS` with the advice to choose a shorter period.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFG8 result kept | 1,000 of 1,000 generated groups | `pnpm test packages/figures/test/eliminate.test.ts` |
| Two companies, two currencies, one year, 200,000 lines | p95 at most 2,000 ms | `pnpm test packages/server/test/figures/group.test.ts`, printed |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with this track's cases of design 5.2 | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6, request path and shell bundle | within noise of `autobuild/kpi.json` at the start; the shell grows by 0 bytes | `pnpm kpi:k6` |

## What changes for people using the app

Nothing until the key is on; then the page "Group", where the module `figures` is.

## Independent review

Step S10, on Fable at high effort, before the merge: access across legal entities (section 13, point 1). Design 5.1 case 6 and the row "group" of 5.2; whether a suggestion of an own party shows a record the admin may not read.

## Frozen clauses changed

None. The clause of TFIG6 covers it.

## Out of scope

Statutory group accounts; removing unrealised profit; shares, minorities and acquisitions; a group balance sheet; postings of any kind; entities in different workspaces; how much of internal goods is still held.

## Decisions taken by default

- Rate of the month's last day (design D13). An accountant confirms the wording of Q57.81 (`docs/HUMAN_TODO.md`).
- What is booked to stock is taken out of cost with the rest: the sum of the companies' results is what the total shows, no more is claimed.
- A business unit is a cost centre or a branch; its statement is T18R's own, not repeated here.

## Screens

Built here, after the API, from the table of design 4.7 (states empty, loading, no right, error, locked; phone). Look: `autobuild/designs/vanyre/`. Existing blocks and tokens first; words from the catalogs and the pack; `start` and `end`; data only through the hooks of `@erp/blocks`; a hidden field or a refused figure leaves no trace. One short browser path in one spec file, the states as component tests, and `pnpm test:a11y`; the suite's limit is not raised.

| Screen | Built of | Procedures | Requirement | Step |
| --- | --- | --- | --- | --- |
| Group | `report.params`, `report.figures` twice (statement; what does not match) (board 26); `templates/modules/figures/objects/group.json` | `figures.read` | Q57.82 | S08 |
| Own companies | settings frame and form (boards 21, 25); on the settings page of TFIG6S13 | `figures.group.ownParties.*` | Q57.83 | S09 |

Browser path: `e2e/figures-group.spec.ts`: an admin confirms a link, finance opens Group and the entries that do not match.

## Used of part 48

Only the layer of the module `figures` for the page "Group" (TFIG6); own companies are a route of Settings. A company without units uses all of it.

## Step outline

Models by section 13 of `autobuild/COORDINATION.md`: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on the database or on
concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIG8S01 | Taking out, pure | build | `eliminate`, generated groups. `pnpm test packages/figures` | sonnet, medium | opus, high | Q57.77, Q57.78 |
| TFIG8S02 | Own companies | build | Setting, suggestions, three procedures. `own-parties.test.ts` | opus, high | opus, high | Q57.73 |
| TFIG8S03 | Adding the statements | build | `ports/ledger.ts`, months, rates, `leftOut`. `group.test.ts` | opus, high | opus, high | Q57.74, Q57.75 |
| TFIG8S04 | Internal entries | build | Finding them on both sides, with bills for cost, for stock and for both, with a payment in another currency, with and without T17L; `internalEntries`. `group-internal.test.ts` | opus, high | opus, high | Q57.76, Q57.79 |
| TFIG8S05 | The whole statement | build | Matching in the answer, the design's example with real postings. `group.test.ts` | opus, high | opus, high | Q57.77 to Q57.79 |
| TFIG8S06 | The figure and its sentence | build | Registered with `defineFigure`; the sentence in answer, sheet and PDF; `LEDGER_OFF`. `group-texts.test.ts`, `print.test.ts` | sonnet, medium | opus, high | Q57.74, Q57.81 |
| TFIG8S07 | Matrix, isolation, speed | test | Cases of design 5; 200,000 lines. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q57.74 |
| TFIG8S08 | Screen: group | build | Page and menu item in the module's layer, key added to `features`, component tests. `pnpm test packages/blocks packages/config`, `pnpm check`, `pnpm test:e2e e2e/figures-group.spec.ts`, `pnpm test:a11y` | sonnet, medium | opus, high | Q57.82 |
| TFIG8S09 | Screen: own companies | build | Settings form. `pnpm test apps/client` | sonnet, medium | opus, high | Q57.83 |
| TFIG8S10 | Independent review | review | Findings repaired. `node tools/checks/findings.mjs --closed TFIG8S10` | opus, high | **fable, high** | all |
| TFIG8S11 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; K6 compared; `docs/ARCHITECTURE.md` (section 10 names each procedure), `docs/HOWTO.md`, `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md`, `docs/DECISIONS.md` | sonnet, medium | sonnet, medium | all |

Order: S01 and S02 are independent; S03; S04 after S02 and S03; S05 after S01 and S04; S06; S07; S08 after S06; S09 after S02; S10; S11.
