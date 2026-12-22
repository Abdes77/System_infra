# Spec of track TLFM: the money: the share, holds and booking

Part 39 (lead finding, one order with advertising; `docs/REQUIREMENTS.md` sections 15 and 16). Read `CLAUDE.md`,
this spec and, of `docs/design/part-39.md`, only: 4.2, 4.3, 8 (rows 3920, 3921), 9.3, 9.6, 9.7 (staff rows of TLFM), 11; and `autobuild/specs/part-39/HANDOVER.md`. Where this spec and section 9 of the design disagree,
section 9 wins. Branch `claude/final-build-tlfm`. Needs: TLFS, TADS, TADY. Step ids `TLFMS01` and on.

Rules quoted from other documents, so that you need not open them:

- A step is built by one agent and reviewed by another that did not see the work. No test, check or limit is weakened.
- Per step: its own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The last step and the
  closing run the full `pnpm verify` and `pnpm test:e2e`, with the current `main` merged in.
- A step has at most about 770 lines of code and tests; a longer one is split, not cut.
- Tests use stand-ins only: no real mailbox, website, model, or account. Nobody is asked anything: take the default, write one
  line in `docs/DECISIONS.md` under "Final build, track TLFM".
- `pnpm check` refuses the words company, contact and deal in code and strings of `packages/*/src`: write `legal_person`,
  `approach`, `business`.
- Every track with a table, procedure or job adds its cases to K1, K2 and the job isolation suite (KLF11: 0 leaks) and proves them with
  `pnpm verify`. The staff permissions `advertising.read`, `.manage`, `.money` come from TADH, TADY and TADS: if one is not in `main`
  yet, add the same line with an idempotent grant. If `defineRules` of part 46 is in `main`, each new tenant procedure gets its row there.

## Where the track starts

- TADY: `packages/server/src/advertising/funds/` with the ledger `tenant.ads_funds`, `bookEntry(tx, entry)`, `lockFunding(tx)`, `ledgerOf(db)`, the port `FundsPort`.
  Its `receivedMinor` lists the kinds it counts. TADS: `limits/guard-input.ts` (the only builder of the guard's input), `limits/split.ts`,
  `limits/budget.ts`, the lock order `ads_settings`, `ads_months`, `ads_funding`, then accounts, changes, objects.
- What `HANDOVER.md` asked of both may be there or not. Step 1 finds out and does what is missing: the kind `shared` (an additive migration that widens the
  check) **and `receivedMinor` less `shared` in the port's `view`**, `BudgetSharePort`, `advertisingStopped`, `adsFundsNeeded`, a need without a platform. Its first test
  books a `shared` row and reads the guard's money before and after.
- The letters and calls are built later: their part of this track's work comes through `FinderChannelAdapter.fate`, with a stand-in here.
- `@erp/finder`: `shareOf`, `shareStep`, `guardView`. `@erp/ads/simulate` is the hostile platform of TADK's measures.

## Requirements

**Q39.501 Tables.** Migrations 3920 (tenant) and 3921 (platform) as in the design, with the checks in the database: `reserved + charged ≤ granted`,
`booked ≤ charged`, nothing negative.

**Q39.502 What advertising sees.** `view(tx, month)` returns `claimedMinor` = the larger of wanted and granted of this month, and `openMinor` = granted − booked of every month
not closed, plus this month's share once more when money for the next month was received. State `pending`: 40 % of the budget in force counts as claimed, for at most 24 hours,
and only for an order that starts both together.

**Q39.503 Deciding the share.** `finder.share`, at order events and daily: collects `ShareFacts` and calls `shareOf`. The rule number and the facts go to the journal. A
raise, also one by staff, is written as `wanted` at 12:00 UTC on the first of a month; a lowering, and the share of an order that starts both, at once.

**Q39.504 Granting.** In one transaction with the locks: `ads_settings`, `ads_months`, `ads_funding` (`for update`), `finder_shares`. A new `wanted` first calls
`budgetShareChanged(tx)`, which lowers the account limits and so makes room. Then it is granted up to the smaller of budget − sum of account limits, and received − open −
`adsFundsNeeded(tx)` (`none` is 0; `unknown` grants nothing). The rest stays wanted and is tried again daily. A test shows that a raise on the first of a month makes the watchdog
pause nothing on the simulated platform; how often it did is a reading of KLF1.

**Q39.505 The port** (design 9.6). `hold`: price from `finder_prices` for plan and currency; row lock; refused with `share_used`, `price_not_set`, `not_running`. One hold
per prospect: again gives the same. `running(tx)` asks the state of lead finding and `advertisingStopped(tx)`; `hold` asks it too. `charge`, `release(lost)`; a lost letter is never charged.

**Q39.506 Booking.** Once a day, and at a stop, `charged − booked` becomes one `shared` row, negative, key `finder:<day>:<n>`, and `booked` rises in the same
transaction. When a dispute left too little in the ledger, the ledger writes the gap as `absorbed`; booking never fails for lack of money.

**Q39.507 End of a month.** After the last day in UTC and when no hold is open: booked, `granted = charged`, `closed`. An open hold older than a day is settled first by what
`fate(tx, prospectId)` of its channel says.

**Q39.508 Stop.** At `advertising.stopped`: no new holds; open ones settle; booked; `granted = charged` in all months, within a day. TADY plans the refund 30 days after a stop,
or 7 with `refundNow`, so the share's rest is free long before.

**Q39.509 Money falls.** At `advertising.funds.lowered`: `granted` becomes the larger of charged + reserved and what is free.

**Q39.510 Price and rule by staff.** `prices.*`, `rule.*` (keys `share_rule`, `cost_share_bp`, `share_by_results`, `calls_per_day`), `share.set { tenantId, shareBp | null }` with `advertising.money`, journal and staff audit. A price is at
least 1 minor unit. A new price holds for new approaches only. No price: share 0 with `price_not_set`.

**Q39.511 What AI costs us.** `mayCost(purpose, micros)`: for `plan` at most 1 US dollar a tenant and month, share or no share; for `work` it reserves in `finder_days.cost_micros`; the month's sum stays under `cost_share_bp` (default 4,000) of the granted share, in US
dollars at the frozen rate of the month; `settle` puts the real amount. Used up: reading and writing end for the month, with a staff task.

**Q39.513 What is needed from the tenant.** A provider for `registerNeeds` hands on what `finder.status` lists (`mailbox`).

**Q39.512 Tenant number one.** Staff put money in with TADY's `funds.adjust`; a test runs an order that has never seen an invoice.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KLF1 | 0 in 100,000 (model), 0 in 1,000 (database, killed jobs, 20 at once) | `node tools/kpi/finder-money.mjs` |
| KAD1, KAD2 again with a share present | 0 | `node tools/kpi/ads-kernel.mjs --share`, `node tools/kpi/ads-server.mjs --only KAD2 --share`; step 12 adds the option |
| KAD16 again | 0 minor units between ledger and payment stand-in | `node tools/kpi/ads-funds.mjs --only KAD16` |

Seeds are fixed and printed; a failing case is kept by name; readings go to `docs/KPI_LOG.md`.

## What changes for people using the app

Nothing until a price and `finder.core` are set. Then advertising has the budget less the share.

## Frozen clauses changed

None, unless the check on kinds needs widening (additive; recorded).

## Out of scope

The invoice, fee, tax, refund (TADY). Moving the share by results (TLFN).

## Decisions taken by default

1. The fee stays a percentage of the whole budget: one agreement, one figure on the invoice.
2. The price is per business approached, follow-up included, not per answer: an answer cannot be promised, and the tenant can check an approach.
3. A letter whose fate is unknown is not charged.
4. No change of any advertising limit by this track except through part 41's own functions.

## Screens for later

Staff: price list, share rule, a tenant's share.

## Step outline

"Sonnet medium" for a step that follows this spec inside one package with its tests named; "Opus high" across packages, on the
database, on concurrency, or after one failure. Reviews: Opus high. Fable: S12 once, before the merge: code that moves and limits money (COORDINATION section 13, point 2).

| Step | Title | Kind | Produces, and what proves it | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFMS01 | What of the hand-over is there; do the rest | build | port, kind, functions; part 41's own tests unchanged and green | Opus high | Opus high | Q39.502 |
| TLFMS02 | Expected histories by hand, both sides together | test | `test/finder/money/histories.cases.ts` (at least 40) | Opus high | Opus high | Q39.502 to Q39.509 |
| TLFMS03 | Migrations 3920, 3921 | build | tables with their checks | Opus high | Opus high | Q39.501 |
| TLFMS04 | What advertising sees | build | `money/share-port.ts`; missing row, pending | Opus high | Opus high | Q39.502 |
| TLFMS05 | Granting | build | `money/grant.ts`; lock order test | Opus high | Opus high | Q39.504 |
| TLFMS06 | Deciding | build | `money/decide.ts`, the job | Opus high | Opus high | Q39.503 |
| TLFMS07 | Hold, charge, release | build | `money/hold.ts`; 20 at once | Opus high | Opus high | Q39.505 |
| TLFMS08 | Booking and end of month | build | `money/book.ts`, `money/close.ts` | Opus high | Opus high | Q39.506, Q39.507 |
| TLFMS09 | Stop and money that falls | build | `money/stop.ts`; with refund now | Opus high | Opus high | Q39.508, Q39.509 |
| TLFMS10 | Staff: price, rule, share | build | procedures, permissions, audit | Sonnet medium | Opus high | Q39.510 |
| TLFMS11 | The brake on AI cost; tenant number one | build | `money/cost.ts` | Opus high | Opus high | Q39.511, Q39.512 |
| TLFMS12 | KLF1 with kills, and KAD1, KAD2, KAD16 again; independent review of all money code | harden | `tools/kpi/finder-money.mjs`; findings as named tests | Opus high | **Fable high** | all |
| TLFMS13 | Acceptance and documents | accept | full verify; documents | Opus high | Opus high | all |
