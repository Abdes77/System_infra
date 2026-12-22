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
  check) **and `receivedMinor` less `shared` in the port's `view`**, `BudgetSharePort` with `settle`, `paidThrough`, `advertisingStopped`, `adsNeeds`, a need without a platform, and the use of the share in TADA and TADP. Its first test
  books a `shared` row and reads the guard's money before and after.
- The letters and calls are built later: their part of this track's work comes through `FinderChannelAdapter.fate`, with a stand-in here.
- TADA (Q41.1421, Q41.1424) splits, sets limits and launches in the first run after `advertising.started`; TADP (Q41.1320) splits once a month among the platforms. Both must work with the budget less `claimed`.
- `@erp/finder`: `shareOf`, `shareStep`, `guardView`. `@erp/ads/simulate` is the hostile platform of TADK's measures.

## Requirements

**Q39.501 Tables.** Migrations 3920 (tenant) and 3921 (platform) as in the design, with the checks in the database: `reserved + charged ≤ granted`,
`booked ≤ charged`, nothing negative.

**Q39.502 What advertising sees.** `view(tx, months)`: `claimedMinor` = the highest over the given months of max(wanted, granted); `openMinor` = over all months not closed max(planned, wanted, granted) − booked,
plus this month's share for a month that `paidThrough(tx)` covers and that has no row yet. **No row and an order that starts with `finder.core` on**: 40 % of the budget, for at most 24 hours, because TADA splits
and launches in its first run. Otherwise no row means 0.

**Q39.503 Deciding the share.** `finder.share`, at order events and daily, **under the feature key `advertising.funds`**: collects `ShareFacts` and calls `shareOf`. The rule number and the facts go to the journal. When a month's
money is there its row is written at once: `planned` = the new share, `wanted` = the smaller of old and new, `usd_rate` frozen. At 12:00 UTC on the first `wanted` = `planned`. A raise inside a month waits for the next one; a lowering, and the
share of an order that starts both, at once.

**Q39.504 Granting** (design 4.3). In one transaction with the locks: `ads_settings`, `ads_months`, `ads_funding` (`for update`), `finder_shares`. A higher `wanted` first calls `budgetShareChanged(tx)`. Then the smallest of `wanted` and the two
sums of the design, from `adsNeeds(tx)` (what each account has spent and can still spend this month, not only its limit). `unknown` grants nothing. The same sum runs when budget, ceiling or money fall and lowers `granted`, never under
`charged + reserved`. Tried again daily. Two tests on the simulated platform: a raise at a turn of the month, with accounts in Auckland and Los Angeles, makes the watchdog pause nothing while TADP runs (without it, the number of
pauses is a reading); and daily moving of end days between payment and the first never eats the kept share.

**Q39.505 The port** (design 9.6). `hold`: price from `finder_prices` for plan and currency; row lock; refused with `share_used`, `price_not_set`, `not_running`. A hold that is `reserved`: the same again. `released`:
reserved anew, in the present month at the present price. `charged` or `lost`: refused. `running(tx)` asks the state of lead finding and `advertisingStopped(tx)`; `hold` asks it too. `charge`, `release(lost)`; a lost letter is
never charged.

**Q39.506 Booking.** Once a day, and at a stop, `charged − booked` becomes one `shared` row, negative, key `finder:<day>:<n>`, and `booked` rises in the same
transaction. When a dispute left too little in the ledger, the ledger writes the gap as `absorbed`; booking never fails for lack of money.

**Q39.507 End of a month.** After the last day in UTC and when no hold is open: booked, `granted = charged`, `closed`. An open hold older than a day is settled first by what
`fate(tx, prospectId)` of its channel says.

**Q39.508 Stop, refund, deletion.** At `advertising.stopped`: no new holds; open ones settle; booked; `granted = charged` in all months, within a day. `settle(tx)` of the share port does the same for TADY, which calls it before it plans a
refund and before it deletes a tenant (whose jobs no longer run). None of this needs `finder.core`: a test switches the key off, stops, and finds every approach booked before the refund.

**Q39.509 Money falls.** At `advertising.funds.lowered`: `granted` becomes the larger of charged + reserved and what is free.

**Q39.510 Price and rule by staff.** `prices.*`, `rule.*` (keys `share_rule`, `cost_share_bp`, `share_by_results`, `calls_per_day`), `share.set { tenantId, shareBp | null }` with `advertising.money`, journal and staff audit. A price is at
least 1 minor unit. A new price holds for new approaches only. No price: share 0 with `price_not_set`.

**Q39.511 What AI costs us.** One locked row per tenant, month and purpose. `mayCost('plan', …)`: at most 1 US dollar a month, share or no share. `mayCost('work', …)`: at most `cost_share_bp` (default 4,000) of the granted share at the month's
`usd_rate`. It returns a reservation; `settle(id, real)` works once, on that reservation's own month and purpose. A reservation nobody settles stays counted. Used up: reading and writing end for the month, with a staff task.

**Q39.513 What is needed from the tenant.** A provider for `registerNeeds` hands on what `finder.status` lists (`mailbox`).

**Q39.512 Tenant number one.** Staff put money in with TADY's `funds.adjust`; a test runs an order that has never seen an invoice.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KLF1 | 0 in 100,000 (model), 0 in 1,000 (database, killed jobs, 20 at once) | `node tools/kpi/finder-money.mjs` |
| KAD1, KAD2 again with a share present | 0 | `node tools/kpi/ads-kernel.mjs --share`, `node tools/kpi/ads-server.mjs --only KAD2 --share`; step 14 adds the option |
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
database, on concurrency, or after one failure. Reviews: Opus high. Fable: S14 once, before the merge: code that moves and limits money (COORDINATION section 13, point 2).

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
| TLFMS09 | The turn of the month | build | `money/turn.ts`; two accounts in two months, end days moved daily | Opus high | Opus high | Q39.502 to Q39.504 |
| TLFMS10 | Stop, refund, deletion | build | `money/stop.ts`, `settle`; with the key off | Opus high | Opus high | Q39.508 |
| TLFMS11 | Budget, ceiling or money falls | build | `money/fall.ts` | Opus high | Opus high | Q39.504, Q39.509 |
| TLFMS12 | Staff: price, rule, share | build | procedures, permissions, audit | Sonnet medium | Opus high | Q39.510 |
| TLFMS13 | The brake on AI cost; tenant number one | build | `money/cost.ts` | Opus high | Opus high | Q39.511, Q39.512 |
| TLFMS14 | KLF1 with kills, and KAD1, KAD2, KAD16 again; independent review of all money code | harden | `tools/kpi/finder-money.mjs`; findings as named tests | Opus high | **Fable high** | all |
| TLFMS15 | Acceptance and documents | accept | full verify; documents | Opus high | Opus high | all |
