# Spec of track TFIG3: figures of jobs, hours and parts

Part 57, figures and advice (`docs/design/part-57.md`; read D1, D11, D12, 4.2, 4.6, 4.7, 5.2 and the table "other parts not built yet"). How much of the staff's time was on jobs and billed, what work is open, what jobs earned, and how far the sale of parts is from its target.
Inventory row: job and parts figures (18.10).
Needs: TFIG6 (package, measures, plans), TWRK3 (calendar, attendance, time on jobs), TWRK2 (billed minutes and amounts; it brings TWRK1). Wanted, not needed: TWRK4 (parts on a job); until then the parts figures answer `SOURCE_UNSET`. Migrations: none planned; numbers 5740 to 5749 are this track's. Step ids `TFIG3S01` and on. Branch `claude/final-build-tfig3`. Feature key `figures.work`, off.
Group totals, which the first cut had here, are TFIG8.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. Step gates run the
step's own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
the catalogs, in every language file there. Words are neutral: unit, sale, seller, buyer, job; no word of one trade outside a test's example pack. Nothing here may stop a hosted
app from starting when a variable is missing. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

**Held.** No track of parts 49 to 57 starts before TIP2 and TIP8 of part 48 are in `main` or in the lane as code. Of itself the track needs of part 48 only the module's layer for its page, which comes with TFIG6; its neighbours in part 54 need more.

## Where the track starts

- From TFIG6: `defineMeasure`, plans, `shareBps`, `distribute`. Also from there: the setting `figures.people`, `defineFigure`, the block `report.figures`.
- Part 54 owns attendance, time entries, leave and work orders. This track reads them only through functions of those modules; it opens none of their tables. None of the functions existed when this was written: the needed shapes are in Q57.63.
- A person's hours are personal data. The rules of the module that owns them apply inside its functions.

## Reuse

The functions of TWRK2, TWRK3 and TWRK4, `store.totals` for work orders that are records. New: one port, three shares, the procedures. No npm package is needed.

## Requirements

- **Q57.63 The port.** `packages/server/src/figures/ports/work.ts` with a stand-in: `attendanceTotals`, `capacityTotals`, `workTimeTotals`, `billedTimeTotals` (`ctx, { from, to, by: 'user' | 'orgUnit' | 'day', orgUnitId? }` to minutes), `attendanceEntries`, `workTimeEntries` (`ctx, { from, to, userId, cursor? }` to ids, start, minutes, work order id), `partsSalesTotals` (`ctx, { from, to, by: 'orgUnit' | 'month' }` to money), `openWork(ctx, { orgUnitId? })`. The caller's rights are applied inside. The port passes the `FigureCtx` of Q57.33, never the request and never a system reader; for other persons it passes `f.people`, and without that it asks for nobody but the caller. The functions of part 54 must therefore take the policy and store they are given and not ask the store for the named action again, because in a file that store has none.
- **Q57.64 Hours.** `figures.work.summary`: capacity (planned less leave), attendance, minutes on jobs, billed minutes; utilisation = on jobs / attendance, efficiency = billed / on jobs, productivity = billed / attendance. 160, 128 and 112 hours give 80 %, 87.5 % and 70 %. A share over 0 is null. Sums are in minutes; hours are only shown.
- **Q57.65 Down to the entries.** Every share of one's own time comes with the two queries behind it; for others only with the action and the setting of Q57.66, else the share comes with totals per branch and no queries. `attendanceEntries` and `workTimeEntries` return entries whose minutes add up exactly to its numerator and denominator. Test over a day with a break, work past midnight, and a clock change (the night of 31 October 2027 has 25 hours).
- **Q57.66 Per person.** `figures.work.people`: own row for everybody; all rows only with the action `people_figures` on the work order type and the setting `figures.people` on, read through `f.people` (Q57.33), so an action for one branch gives that branch, on screen and in a file. A person's leave is shown as less capacity, never with its reason.
- **Q57.67 Work and money.** Open work orders by state and age, "done, not billed" with number and amount, revenue of the period, discounts given, by branch. Cost and margin only when visible. Discount is list price less billed price of the billed lines.
- **Q57.68 Jobs without a unit** count the same (a cleaning firm's job). Jobs for the company itself count as worked, never as billed.
- **Q57.69 Parts against target.** Measures `billed_minutes` and `parts_revenue` for plans. `figures.work.parts({ planId })`: sold so far, target, what is left, spread over the months left with `distribute`: 600,000 less 420,000.01 over three months is 60,000.00, 59,999.99, 60,000.00. A target already reached gives 0, not a negative month.
- **Q57.70 Still running.** An entry not stopped counts up to now and gives the note `entries_running` with a number; a missing clock-out older than 24 hours counts 0 and gives `entries_open`.
- **Q57.71 Screen: hours and jobs.** The page of design 4.7 from `report.figures`: three shares by branch, people with the right, open and unbilled work, parts against target. A worker sees the own row and own entries. Running entries are marked.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFG5 worked numbers of hours and parts | all | `pnpm test packages/figures` |
| Shares trace to entries | 300 of 300 generated days: entries add up to the minute | `pnpm test packages/server/test/figures/work.test.ts` |
| `figures.work.summary` for 300 people and a month | p95 at most 500 ms | the same test, printed |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with this track's cases of design 5.2 | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6, request path and shell bundle | within noise of `autobuild/kpi.json` at the start; the shell grows by 0 bytes | `pnpm kpi:k6` |

## What changes for people using the app

Nothing until the key is on; then the page "Hours and jobs", where the modules `figures` and `work` are.

## Independent review

Step S08, on Fable at high effort, before the merge: hours of people (section 13, point 1). Row "hours" of design 5.2; who may open the entries behind a share; whether a branch of one person reveals that person; whether leave shows through capacity.

## Frozen clauses changed

None. The clause of TFIG6 covers it.

## Out of scope

Clocking, planning and leave themselves (TWRK3); pay; group totals (TFIG8); figures of machines and bays.

## Decisions taken by default

- A branch row that rests on fewer than three people is given only with `people_figures`; otherwise it is joined to the branch above it.
- Utilisation is measured against attendance, not against planned capacity; both numbers are in the answer.
- Billed minutes count on the day the work was done, revenue on the day of the invoice.

## Screens

Built here, after the API, from the table of design 4.7 (states empty, loading, no right, error, locked; phone). Look: `autobuild/designs/vanyre/`. Existing blocks and tokens first; words from the catalogs and the pack; `start` and `end`; data only through the hooks of `@erp/blocks`; a hidden field or a refused figure leaves no trace. One short browser path in one spec file, the states as component tests, and `pnpm test:a11y`; the suite's limit is not raised.

| Screen | Built of | Procedures | Requirement | Step |
| --- | --- | --- | --- | --- |
| Hours and jobs | `report.params`, `report.figures` (board 26); `templates/modules/figures/objects/work.json` | `figures.read` | Q57.71 | S07 |

Browser path: `e2e/figures-work.spec.ts`: a manager opens the page and a branch's open work; a worker sees only the own row.

## For the planner of the track

Not settled by the design; look at the code first and write the answer into the plan.

- Part 54 has no design yet. If its functions take only the request's `ctx`, agree the shape with its designer before S06; a wrapper here that skips their rights is not allowed.

## Used of part 48

Nothing here reads a unit. The page "Hours and jobs" and its menu item lie in the layer of the module `figures` (TFIG6) and are there only with the module `work` (`when`); texts say `$t(words:work_order.…)`. A company without units uses all of it.

## Step outline

Models by section 13 of `autobuild/COORDINATION.md`: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on the database or on
concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIG3S01 | The port | build | Interface and stand-in with two invented companies. `ports.test.ts` | sonnet, medium | opus, high | Q57.63 |
| TFIG3S02 | Hours and shares | build | `figures.work.summary`, first half. `work.test.ts` | opus, high | opus, high | Q57.64, Q57.70 |
| TFIG3S03 | Per person | build | Action, setting, small branches. `work-people.test.ts` | opus, high | opus, high | Q57.66 |
| TFIG3S04 | Down to the entries | build | Queries behind each share; midnight and clock change. `work.test.ts` | opus, high | opus, high | Q57.65 |
| TFIG3S05 | Work, money, parts | build | Second half of the summary, two measures, `figures.work.parts`. `work-parts.test.ts` | opus, high | opus, high | Q57.67 to Q57.69 |
| TFIG3S06 | The real modules, matrix | test | Port joined to TWRK3 and TWRK2, and to TWRK4 when present; matrix, isolation inputs. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q57.63, Q57.66 |
| TFIG3S07 | Screen: hours and jobs | build | Page and menu item in the module's layer with their `when`, key added to `features`, component tests; `composeStack` with and without `work`. `pnpm test packages/blocks packages/config`, `pnpm check`, `pnpm test:e2e e2e/figures-work.spec.ts`, `pnpm test:a11y` | sonnet, medium | opus, high | Q57.71 |
| TFIG3S08 | Independent review | review | Findings repaired. `node tools/checks/findings.mjs --closed TFIG3S08` | opus, high | **fable, high** | all |
| TFIG3S09 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; K6 compared; `docs/ARCHITECTURE.md` (section 10 names each procedure), `docs/HOWTO.md`, `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md`, `docs/DECISIONS.md` | sonnet, medium | sonnet, medium | all |

Order: S01; S02; S03, S04 and S05 after S02; S06; S07 after S05; S08; S09.
