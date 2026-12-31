# Spec of track TWRK11: loans, and units kept by a job

Part 54 (`docs/design/part-54.md`, sections 4, 5.3, 6.12, 16 (screen 17)). A unit can be lent during a job; it stays reserved until its return and its reading are written (build report 13.08).

Step ids are `TWRK11S01` and so on; requirement ids `Q54.<n>`. Migrations 5455 to 5459. Feature keys `work.loans`. Branch `claude/final-build-twrk11`.
Needs: TWRK1 and TSAL1 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TSAL1 (asked, A52-54-1): `holdUnit(c, { unitId, purpose, from, to, source })` answers `{ held: true }` or `{ held: false, reason: 'unit_taken' }`; `releaseUnit(c, { source, at })`; both in the caller's change and with the unit's lock taken by TSAL1.
- TWRK1: orders, `defineOrderCheck`, `lockOrders`, readings through `addUnitReading`, lines of kind `fee`, the eraser core.
- `defineNotificationKind`, `commitNotify` for what is overdue.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC, a calendar day in the legal entity's zone; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`.
- Order inside a procedure of ours: feature on; read the record with the **person's own** store (else `not_found`); `store.allows(type, action, id)`; lock; look again; write through the system store of `packages/server/src/work/system.ts` (the only file that may import `@erp/records/system`); audit row and event in the same change; read the answer with the person's own store.
- **Locks, always in this order:** person (time only), orders by id, their lines, stock balances, identifiers, units, the rest. Nothing of part 15 or 50 is called while a unit is locked.
- What follows from an order goes through `work_follow` (design 4.4): `wantFollow` in the change, the work in the follower, which reads the order as it is. Wanting takes no lock on an order; what is called from an invoice's or a unit's change wants and does nothing else. No job of ours carries the work itself in its payload.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with the restore kind of design 4, in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. A typed table also has its entry in `packages/records/src/model/typed-tables/work.ts`. Migrations are additive and use this track's numbers only.
- A table that holds a person's data has its lines in the erasers of design 4.5 in the same step, with a marked value in KWRK15.
- Every procedure and block names its feature key; new keys start off. Every procedure has a K1 and a K2 case and a row with its class in `packages/server/src/assistant/rules/work.ts` (if part 46 is in main; else the row waits in the branch notes and the closing step says so).
- Neighbours are called only through `packages/server/src/work/ports.ts`, which has a stand-in for each. The first thing a step does with a neighbour is to check the names in design section 5 against the code in `main`; a difference is written into `docs/DECISIONS.md` and changes that file only.
- Neutral words in code, data and keys (check `neutral-words`). An industry's word only in its pack. Keys of the module's objects begin with `work_`. Built-in text from the catalog; labels are language maps.
- **A screen is built with its feature**: the parts of `autobuild/designs/vanyre/`, every state (loading, empty, error, locked, no right, not connected), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen with one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names or prices. A job may be killed at any point and may run twice.
- A missing variable switches the feature off and says so; it never stops an app.
- Lists that several tracks add to get one line, in the order of the key.
- A step's protect list names only paths that `git ls-files` shows when the step starts. Paths in this page marked "new" exist only after their step.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with migrations, K4, with the current `main` merged in.

## Requirements

- **Q54.1101 Unit kept by a job.** Setting `holdOwnUnits` (off): an own unit is held with `purpose: 'job'` in the change that moves the order to `in_progress`, and released in the change that moves it to `done`, `closed` or `cancelled`. **The release asks neither the feature `work.loans` nor the setting**: it always calls `releaseUnit` for this order, which does nothing when nothing is held. `unit_taken` refuses the start with the reason.
- **Q54.1102 Lending.** `work.loans.out({ orderId, unitId, borrower, dueAt, reading, ratePerDay?, commandId })`: a unit whose holder is `own`, `holdUnit` with `purpose: 'loan'` and `to: null`, row in `rt_unit_loan`, reading with `key` `<loan>:out`. Order, then unit. At most 5 open per order.
- **Q54.1103 Coming back.** `work.loans.back({ id, at, reading, commandId })`: both required; writes the reading, ends the hold and adds a line of kind `fee` with days begun × rate, all in one change. No rate: no line. A closed order takes no line: `order_closed` and the way to reopen it. `.cancel` only before anything was billed, with a reason.
- **Q54.1104 In the way.** An open loan stands in the way of `closed` and `cancelled` (`loan_open`), not of `done`; so a billed order stays `done` until the unit is back. Overdue: one notice to the responsible on the day after, one each week.
- **Q54.1105 Forgetting.** The core empties borrower and note; as an erasure it refuses while a loan is out (`loan_open`), in a replay never (design 4.5, 4.6).
- **Q54.1106 Screen.** Loan (screen 17).

## Questions answered

- **Q54.1107 Is a loan a rental?** No. No periods, no agreement of part 55. Papers for the borrower are a print template.
- **Q54.1108 The follower `billing` wants to close an order with an open loan?** It leaves it `done`; coming back wants the follower again.
- **Q54.1109 The feature is off while a unit is out?** The hold stays; the unit cannot be sold by mistake. The return is written when the feature is on again, or staff end the hold from the runbook.

## KPIs of this track

All with `node tools/kpi/work.mjs --only <KPI> --gate`.

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWRK1 (loan) | 500 rounds of 8 callers lending, returning and reserving the same unit: at most one holder at any time, one fee per loan | `--only KWRK1` |
| KWRK9 | lending and returning stopped after each write: all or nothing | `--only KWRK9` |
| KWRK15 (loans) | 0 borrowers of returned loans after erasing, also after a restore | `--only KWRK15` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `work.loans` is on.

## Independent review

**Fable, high** (a fee is money, a hold blocks a sale): a loan ended without a return, two lenders at once, locks against TSAL1, a unit that is not own.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/work/loans.ts`, migrations 5455 to 5459, type `unit_loan` (new).

## Out of scope

Rental (part 55), costs of the unit (TWRK5), deposits (TFIN6).

## Decisions taken by default

- A loan needs the return and the reading to end; nobody can free the unit otherwise.
- A day begun counts as a day.

## Early starts

S02 and S03 against the stand-in of TSAL1 once TWRK1 is in `main`.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWRK11S01 | Unit kept by a job | port to TSAL1, setting | on a unit reserved for a buyer a **job** starts and a **loan** is refused (part 52, A54-52-1); released on done and cancel, also with `work.loans` off by then; reopened and taken by then | opus, high | opus, high | Q54.1101 |
| TWRK11S02 | Out | 5455, `.out` | lent twice at once; not own; sixth loan; same command twice | opus, high | fable, high | Q54.1102 |
| TWRK11S03 | Back | `.back`, `.cancel`, fee line, notices, eraser line | no reading; lower reading; a day begun; change of the clock; closed order; overdue once | opus, high | fable, high | Q54.1103 to Q54.1105 |
| TWRK11S04 | Screen: loan | screen 17 of design section 16 | component tests of every state; `e2e/work-loan.spec.ts` (new); lend and take back on a phone | opus, high | opus, high | Q54.1106 |
| TWRK11S05 | Measuring | KWRK1, KWRK9, KWRK15 in `tools/kpi/work.mjs`; K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TWRK11S06 | Acceptance and documents | ARCHITECTURE, HOWTO where a pattern is new, pictures of the screens for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/work/` | sonnet, medium | opus, high | all |
| TWRK11S07 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Carried into the steps

From the reading of the design on 24 December 2026; the step named does it and tests it.

- S02: a loan keeps its order from being removed (`onDelete: block`).

## Acceptance of the track

1. A lent unit cannot be lent, sold or reserved until return and reading are written; the fee is on the order (13.08).
2. An own unit in work is kept, a customer's unit is not touched.
3. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migration 5455 runs; no variable is needed; nothing changes until `work.loans` is on.
