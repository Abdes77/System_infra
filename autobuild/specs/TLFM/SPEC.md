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
- What `HANDOVER.md` asked of both may be there or not. TADY writes the kind `shared` itself (migration 4107); this track writes no migration for it. Step 1 finds out and does what is missing: `receivedMinor` less `shared` in the port's `view`, `BudgetSharePort` with `settle`, `paidDays`, `advertisingStopped`, `adsNeeds`, a need without a platform, and the use of the share in TADA and TADP. Its first test
  books a `shared` row and reads the guard's money before and after.
- The letters and calls are built later: their part of this track's work comes through `FinderChannelAdapter.fate`, with a stand-in here.
- TADA (Q41.1421, Q41.1424) splits, sets limits and launches in the first run after `advertising.started`; TADP (Q41.1320) splits once a month among the platforms. Both must work with the budget less `claimed`.
- `@erp/finder`: `shareOf`, `shareStep`, `guardView`. `@erp/ads/simulate` is the hostile platform of TADK's measures.

## Requirements

**Q39.501 Tables.** Migrations 3920 (tenant) and 3921 (platform) as in the design, with the checks in the database: `reserved + charged ≤ granted`,
`booked ≤ charged`, nothing negative.

**Q39.502 What advertising sees.** The port's text and rules are those of `HANDOVER.md`, word for word. `view` reads only; only `settle` writes, and its caller holds `ads_funding` for update; neither locks anything but `finder_shares` and finder tables after it, and neither calls anything that
locks. `startBudgetShare()` in `createApp`, `createAdminApp` and `registerServerJobs` registers it; a test starts the staff app and finds the port. This track also gives `look(db, months)`, the same two sums without a lock, for the staff overview of advertising (TADO) and for nothing that decides; a test compares it with `view` when nothing else runs. `view(tx, months)`: `months` come from TADS's `shareMonths` (at least the present and the next UTC month). `claimedMinor` = the highest over them of max(wanted, granted), a month
without a row with the newest `wanted`, a closed one with 0; `openMinor` = over all months not closed max(planned, wanted, granted) − booked,
plus the newest `wanted` for a month that `paidDays(tx, month)` covers and that has no row yet. A month with 0 paid days: only reserved + charged − booked, and nothing is granted for it; when its money comes, on whatever day, `planned` and `wanted` are made anew with
its `paidDays` and granted (`claimed` held the room all the time). Lead finding off (`isOff(tx)`): `openMinor` = reserved + charged − booked, `claimedMinor` = reserved + charged. **`finder.core` on, before `pending_until` (or no settings row yet and an order started within 24 hours), and nothing decided since**, also when a row of an earlier stop in this month exists (the first decision empties `pending_until`):
`claimedMinor` = reserved + charged of that row (`openMinor` the same less booked), and on top of both 10 % of the budget (`ai_share_bp`), or the confirmed share, for at most 24 hours, because TADA splits
and launches in its first run. Otherwise no row means 0.

**Q39.503 Deciding the share.** `finder.share`, at order events and daily, **under the feature key `advertising.core`**: collects `ShareFacts` and calls `shareOf`. `matching` is what TLFS's `atLeastPlaces(searches, 200)` answers, never the catalogue's `count`, which is an upper limit (`packages/server/src/finder/catalogue/reader.ts`; chain E, 24 December 2026): below 200 distinct businesses there is no share. It is asked once for a plan version and a release and stands in the journal. `monthBudgetMinor` = `adsNeeds(tx).budgetMinor` × `days` ÷ `of` of TADY's `paidDays(tx, month)`, rounded down. An open connected account (`adsNeeds(tx).connected`) or 0 paid days: share 0: this track passes `monthBudgetMinor` 0 (`ShareFacts` has no field for the reason) and writes `not_prepaid` to the journal for staff; nobody is asked to pay more. `channels`: adapters whose `ready` is null, or whose reason is a failed look-up, the brake or an approval voided by a release and is younger than 7 days (`not_ready`); an act of a person counts at once. A channel that becomes ready for the first time within 7 days of the order's start: the share begins at once, if every advertising account is in its slow start (`ads_accounts`, the first 7 days; TADP Q41.1302 to Q41.1306) and the share is at most half; else on the first. `staffBp`, `measuredBp`: `finder_settings`. While `sells_to_by`
is `ai`: at most `ai_share_bp`, and the task `confirm_sells_to`. The rule number and the facts go to the journal. When a month's
money is there its row is written at once: `planned` = the new share, `wanted` = the smaller of old and new, `usd_rate` frozen. At 12:00 UTC on the first `wanted` = `planned`. A raise inside a month waits for the next one; a lowering, and the
share of an order that starts both, at once.

**Q39.504 Granting** (design 4.3). In one transaction with the locks: `ads_settings`, `ads_months`, `ads_funding` (`for update`), `finder_shares`. A higher `wanted` is committed first; then `budgetShareChanged(db)` makes room in a transaction of its own; then the grant. **As long as `granted < wanted` the daily run calls `budgetShareChanged(db)` again before it grants**: else a crash after the first of the three would
leave the limits as they were and nothing would ever be granted. A test kills after each of the three. `granted` = the largest amount not above `wanted` that keeps the two
bounds of the design, from `adsNeeds(tx)` (what each account has spent and can still spend this month, not only its limit). `unknown` grants nothing. The same bounds are asked when budget, ceiling or money fall and lowers `granted`, never under
`charged + reserved`. Tried again daily. Two tests on the simulated platform: a raise at a turn of the month, with accounts in Auckland and Los Angeles, makes the watchdog pause nothing while TADP runs (TADP may not be in `main` yet: then the number of
pauses is a reading here, and TLFZ runs the test); and daily moving of end days between payment and the first never eats the kept share.

**Q39.505 The port** (design 9.6). `hold`: price from `finder_prices` for plan and currency; row lock; refused with `share_used`, `price_not_set`, `not_running`. A hold that is `reserved`: the same again. `released`:
reserved anew, in the present month at the present price. `charged` or `lost`: refused. `running(tx)` answers a reason **whenever `isOff(tx)` is true** (state or key) and whenever `advertisingStopped(tx)` says so. `hold` asks it too, and refuses besides when this month has 0 paid days (`not_paid`: TADY winds down after a dispute without TADS stopping anything; a reminder needs no hold and still goes), so that no hold is taken once `view` has set the share free. `termsAccepted`: TADS's `acceptedTerms(tx)` is at least `TERMS_NAME_FINDER`. `charge`, `release(lost)`; a lost letter is
never charged.

**Q39.506 Booking.** Once a day, and at a stop, `charged − booked` becomes one `shared` row, negative, key `finder:<day>:<n>`, and `booked` rises in the same
transaction. The amount and `n` are read after the locks, and `booked` rises only by what `bookEntry` really wrote: a key that exists writes nothing and is no error there. When a dispute left too little in the ledger, the ledger writes the gap as `absorbed`; booking never fails for lack of money.

**Q39.507 Turn of a month** (design 4.3). At 12:00 UTC on the first, when no account is in the old month: `planned` is decided anew (a budget raised with the renewal is in force only now); one transaction books, closes the old row (`granted = charged`) and makes sure of the new one, `wanted` at least the share in force. A row not yet
written because no renewal came is written there; nothing is granted until its money is there. A hold still open: `granted = charged + reserved`, and the row closes with it. An open hold older than a day is settled first by what
`fate(tx, approachId)` of its channel says (no lock; sending for ten minutes: lost; the tenant closed and not sent: released), so that nothing waits for a job that no longer runs. A hold whose `fate` is still `open` after two days raises a staff alarm: part 41 looks only some days after a stop.

**Q39.508 Stop, refund, deletion.** At `advertising.stopped`: no new holds; open ones settle; booked; `granted = charged` in all months, within a day. `settle(tx)` of the share port does the same for TADY (it can be repeated: `charged = booked` is then all it finds), which calls it before it plans a
refund and before it deletes a tenant (whose jobs no longer run); the deletion is refused with `advertising_not_settled` while it says `open`. `tenant.stop` for lead finding alone and `finder.core` going off are worked off the same way, and advertising has the money the same day. None of this needs `finder.core`: a stop and a lowering set `planned`, `wanted` and `granted` of all open rows, the next month's too; after a stop the row stays open until its month ends, for a new start.
A test switches the key off, stops, and finds every approach booked before the refund.

**Q39.509 Money falls.** At `advertising.funds.lowered`: `granted` becomes the larger of charged + reserved and what is free.

**Q39.510 Price and rule by staff.** `prices.*`, `rule.*` (keys `share_rule`, `ai_share_bp`, `cost_share_bp`, `share_by_results`, `calls_per_day`), `share.set { tenantId, shareBp | null }` with `advertising.money`, staff audit, and for prices and rules `finder_changes` with undo. A price is at
least 1 minor unit. A new price holds for new approaches only. No price: share 0 with `price_not_set`.

**Q39.511 What AI costs us.** One locked row per tenant, month and purpose. `mayCost('plan', …)` and `mayCost('suggest', …)`: at most 1 US dollar a month each, share or no share. `mayCost('answer', …)`: counted, never refused. `mayCost('work', …)`: at most `cost_share_bp` (default 4,000) of the granted share at the month's
`usd_rate`. It returns a reservation; `settle(id, real)` works once, on that reservation's own month and purpose. A reservation nobody settles stays counted. Used up: reading and writing end for the month, with a staff task.

**Q39.513 What is needed from the tenant.** A provider for `registerNeeds` hands on what `finder.status` lists (`mailbox`).

**Q39.512 Tenant number one.** Staff put money in with TADY's `funds.adjust`; a test runs an order that has never seen an invoice, over two
turns of the month, with the second month's money put in late.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KLF1 | 0 in 100,000 (model), 0 in 1,000 (database, killed jobs, 20 at once), by the UTC month of the invoice; recorded beside it: the most that falls into the old month of an account at UTC−10 | `node tools/kpi/finder-money.mjs` |
| KAD1, KAD2 again with a share present | 0 | `node tools/kpi/ads-kernel.mjs --share`, `node tools/kpi/ads-server.mjs --only KAD2 --share`; step 15 adds the option |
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
2. The price is per business approached, follow-up included, not per answer: an answer cannot be promised, and the tenant can check an approach (`finder.letters.list`). An approach that comes back stays charged.
3. A letter whose fate is unknown is not charged.
4. No change of any advertising limit by this track except through part 41's own functions.

## Screens for later

Staff: price list, share rule, a tenant's share.

## Step outline

"Sonnet medium" for a step that follows this spec inside one package with its tests named; "Opus high" across packages, on the
database, on concurrency, or after one failure. Reviews: Opus high. Fable: S15 once, before the merge: code that moves and limits money (COORDINATION section 13, point 2).

| Step | Title | Kind | Produces, and what proves it | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFMS01 | What of the hand-over is there: TADY | build | `view`, `paidDays`, `settle`, renewal; part 41's own tests unchanged and green | Opus high | Opus high | Q39.502, Q39.508 |
| TLFMS02 | What of the hand-over is there: TADS, TADA, TADP | build | share port, `adsNeeds`, `advertisingStopped`; planner and split only where TADA and TADP are in `main` (their specs carry the rest) | Opus high | Opus high | Q39.502 |
| TLFMS03 | Expected histories by hand, both sides together | test | `test/finder/money/histories.cases.ts` (at least 40; among them: accounts at UTC−10 and UTC+13 over a month end; a start on the 20th; a refund by staff at noon; the key switched off; a renewal that is not paid; stop and start in one month; a lowering to 0 with an account in Auckland; a renewal paid on the 10th; `tenant.start` in the middle of a month; stop with 300 charged and a new start in the same month: advertising and lead finding together never pass the budget; a mailbox connected on day 3) | Opus high | Opus high | Q39.502 to Q39.509 |
| TLFMS04 | Migrations 3920, 3921 | build | tables with their checks | Opus high | Opus high | Q39.501 |
| TLFMS05 | What advertising sees | build | `money/share-port.ts` with `view` and `look`; missing row, pending | Opus high | Opus high | Q39.502 |
| TLFMS06 | Granting | build | `money/grant.ts`; lock order test | Opus high | Opus high | Q39.504 |
| TLFMS07 | Deciding | build | `money/decide.ts`, the job | Opus high | Opus high | Q39.503 |
| TLFMS08 | Hold, charge, release | build | `money/hold.ts`; 20 at once | Opus high | Opus high | Q39.505 |
| TLFMS09 | Booking and end of month | build | `money/book.ts`, `money/close.ts` | Opus high | Opus high | Q39.506, Q39.507 |
| TLFMS10 | The turn of the month | build | `money/turn.ts`; two accounts in two months, end days moved daily | Opus high | Opus high | Q39.502 to Q39.504 |
| TLFMS11 | Stop, refund, deletion | build | `money/stop.ts`, `settle`; with the key off | Opus high | Opus high | Q39.508 |
| TLFMS12 | Budget, ceiling or money falls | build | `money/fall.ts` | Opus high | Opus high | Q39.504, Q39.509 |
| TLFMS13 | Staff: price, rule, share | build | procedures, permissions, audit | Sonnet medium | Opus high | Q39.510 |
| TLFMS14 | The brake on AI cost; tenant number one | build | `money/cost.ts` | Opus high | Opus high | Q39.511, Q39.512 |
| TLFMS15 | KLF1 with kills, and KAD1, KAD2, KAD16 again; independent review of all money code | harden | `tools/kpi/finder-money.mjs`; findings as named tests | Opus high | **Fable high** | all |
| TLFMS16 | Acceptance and documents | accept | full verify; documents | Opus high | Opus high | all |
