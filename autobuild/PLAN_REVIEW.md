# Plan review, track TADY

Three critics (Opus at high; the completeness critic would have run on Fable, see `autobuild/CHAIN.md`, "Fable reviews wait for the owner")
read the plan on 22 December 2026: architecture (A1 to A15), step design (S1 to S14), model, effort and cost (C1 to C14).
"Contract" is `autobuild/steps/TADY-contract.md`. Step ids are the new ones: 21 steps became 25.

**The one warning of `ab.mjs validate`** ("the last step should be kind accept"): the spec puts the documents (TADYS17) after the acceptance (TADYS16), as T14U did, because they
describe its readings. TADYS17 changes documents only; its gate checks them and runs `node tools/verify.mjs --only check`.

`models` is haiku, sonnet, opus: with Fable in the list the retry ladder of `ab.mjs` would move a step to it. No step and no review runs on Fable; eighteen reviews get a line in `autobuild/FABLE_OWED.md`.

## Architecture and money

| Finding | What was done |
| --- | --- |
| A1 MUST void during a running attempt | Contract 6 "Voiding against a running attempt": row void first, storing the invoice id refused for a void row, then Stripe decides. `markVoid` and `settleVoid`. Races at each point in TADYS06b and TADYS09a |
| A2 MUST renewal above the agreed budget | Contract 9: void, agreement and new charge in one transaction; the claim refuses a charge above the agreed budget or without `renew`. Tests in TADYS08, TADYS09a |
| A3 MUST abandoned first charge, dispute | `windDown` (contract 11) is the one end of collection; a renewal needs a budget in force. Tests in TADYS10, TADYS12 |
| A4 MUST charge of 0 | `applyPaid` used by `insertCharge` and by sync (contract 6). `charges: zero` in TADYS06a |
| A5 MUST retry after a failed refund | `refunds.create` for what a credit note already covers; only the card part is booked back; `canceled` is failed (contract 11). Confirmed on Stripe's credit note pages |
| A6 MUST refund refused by Stripe | Definite 4xx becomes `failed`, booked back, alarm; 429 and 5xx stay `sending`. `refund: refused by Stripe` in TADYS11a |
| A7 MUST dispute during a pending refund | Disputes are compared with what is booked, at every sync, keys numbered (contract 12). Added: the amount comes from `dispute.amount`, because `balance_transactions` are in our account's currency |
| A8 MUST last settled day | `need` less what is booked for those days (contract 8), with the critic's numbers in TADYS10 |
| A9 MUST 7-day rule | `spendOpen` also looks at the booked days, 35 days at most (contract 13); used by phase 4, staff and deletion |
| A10 MUST saved errors of keys | Keys carry the try or the invoice; the stand-in saves errors on its new routes. Confirmed on Stripe's page on idempotent requests |
| A11 MUST lease and plan of tries | Column `lease_until` in TADYS01 |
| A12 SHOULD budget of a renewal paid early | `next_budget_minor`, `next_from`; holds from the first of the month; deviation from Q41.515 and Q41.516 recorded (contract 0 item 16) |
| A13 SHOULD phases starve | `synced_at`, 15 minutes, at most 10, oldest first; `funds job: slices` |
| A14 SHOULD port in the staff process | `startFundsPort();` in `createAdminApp` too (TADYS09b); allowed by the chain session, commit ebf73424 |
| A15 SHOULD requirements without a Done-when | `funds port: view`, `summary`, `budget in force` (TADYS09b); key off (TADYS07b, TADYS12); `tell: renewed` (TADYS08); the fee of 0 (TADYS06b) |
| Found while applying | Lost events about disputes and dashboard refunds on **paid** charges were never found: paid charges are read again daily for 150 days (contract 0 item 19). An invoice under Stripe's minimum could count as paid through the balance: the formula in contract 7 |

## Step design

| Finding | What was done |
| --- | --- |
| S1 MUST `pins.mjs` | TADYS02 owns one entry there; the other files of `tools/checks` are protected one by one |
| S2 MUST pinned lists of the staff API | Four files in TADYS04, two in TADYS13a, all in their gates |
| S3 MUST pinned feature keys | `packages/api-contract/test/contract.test.ts` in TADYS01, in its gate, with `tools/seed/platform.test.ts` |
| S4 MUST shallow clone | The clone is complete now and `frozen.mjs --reviewed` exits 0 (run on 22 December); TADYS16 checks it first and says what to run |
| S5 MUST shared files | Chain session: allowed, commit ebf73424. Contract 0 item 11, TADYS09b, TADYS13b, ready message |
| S6 MUST KAD15 may measure nothing | No reading below 1,000 tenants, 10 periods, a landed kill per point, each kind of event; histories with raises, stops, refunds; KAD16 at least 50 of each kind |
| S7 MUST, C12 SHOULD S14a too big | TADYS14a instrument, TADYS14b integrate, TADYS14c KAD16 and attacks |
| S8 SHOULD sizes of S06, S09, S11 | All three split into a and b: my estimates were about 1,150, 1,100 and 1,200 lines |
| S9 SHOULD, C1, C2 MUST, C9 SHOULD proof of verify | `autobuild/steps/verify-proof.mjs`: full size, green, exit file, nothing changed since the start of the run, a new container |
| S10 SHOULD live test unchecked | The script demands each named file and that every live case was skipped |
| S11, C13 SHOULD missed K4, K6 | One rerun, then recorded as missed; KAD13, KAD15, KAD16, K1, K2 stay hard |
| S12 SHOULD stub in the port | `stop` works in TADYS09b by `windDown`; TADYS09a sets the stopped state the same way |
| S13 SHOULD, C5 MUST long measures | Background recipe with log and exit file; KAD15 25 minutes, KAD16 15; clean-up on SIGTERM; samples cut into cases of 3 tenants |
| S14 SHOULD warning unanswered | Answered above |

## Model, effort, cost

| Finding | What was done |
| --- | --- |
| C3 MUST repeated measures | KAD15 in the gates of TADYS14b and TADYS15, KAD16 of TADYS14c and TADYS15; TADYS16 reads them and proves that no source changed; reviewers do not run them |
| C4 MUST acceptance twice | TADYS16 is sonnet at medium without a review and holds no code; the live file is in TADYS12 |
| C6 MUST foreign flaky tests | The sentence is in every gate note. The known case (`import-start.test.ts`) is repaired on this branch since commit f087b06e2, so neither the note nor the script speaks of it |
| C7 MUST S01's findings reach nobody | Branch scan and Stripe's pages were read now: contract 15 and 16. TADYS01 keeps the data work |
| C8 MUST wrong lines in RULES.md | This track may not edit that file: the gate note of every brief says that docs.stripe.com is to be read and that verify takes about 20 minutes |
| C10 SHOULD form of the `Verify:` line | A bullet, bold or backticks pass; each brief ends with the command that checks it |
| C11 SHOULD tests near 5 s | Under 2 s a case alone; one over 1 s is also shown to pass `under-load.mjs --runs 20` (contract 14). Narrower than asked, which was 20 runs for every new case: each set loads the machine with the whole suite |
| C14 SHOULD whole Stripe pages | Settled facts are in contract 15; long pages are saved and searched |

## Second round: the money contract

One more critic (Opus at high) read the corrected contract on 22 December 2026: ten findings (B1 to B10), all applied, none refused, no schema change, no step split. The rules stand in the contract; the briefs
name the cases. Checked against docs.stripe.com the same day (credit notes, customer balance, refunds, deleting drafts; contract 15).

| Finding | What was done |
| --- | --- |
| B1 MUST replacement paid before the old charge is settled | No charge of a tenant is claimed while a void of its is unsettled (contract 6, 9); `setBudget` stops when Stripe is silent. Cases in TADYS08, TADYS09a, TADYS10 |
| B2 MUST a void charge "made open again" | Simpler than asked: it stays void for good. `syncInvoice` alone counts its money, raises the budget in force as far as agreed and makes the replacement cheaper by it, all in one transaction (contract 7). No reopening, no index conflict, no restart loop; the webhook, `setBudget` and the job share it. TADYS07a |
| B3 MUST a deleted draft blocks its charge | The stored id is cleared under the lock, the next try makes a new draft with a new key, `'again'` is its own answer (contract 6). TADYS06b, TADYS08 |
| B4 MUST lowering after an early renewal | Every `setBudget` also brings `next_budget_minor` down (contract 9). TADYS09a |
| B5 MUST customer credit lost | One credit note over the whole invoice puts the balance back (contract 7); in TADYS07b, to keep TADYS07a small. Only when the balance alone paid the invoice: marked paid out of band is for staff. Whether the balance ends where it began is also in the live check |
| B6 MUST a retry looked for among credit notes | One look-up, `findRefund`, by the way the refund was made (contract 11). TADYS11a, TADYS13a |
| B7 MUST outside refund never completed | Outside refunds, credit notes and disputes are compared by one function, with numbered keys (contract 12). TADYS12, a case in TADYS02 |
| B8 SHOULD money visible between two bookings | One sync books in one transaction; a refused refund is booked back by that sync too (contract 7, 11). TADYS12 |
| B9 SHOULD void and paid never read again | The daily reading goes by the `received` row, whatever the state (contract 10). It now ends 150 days after the charge was made, since a dispute may come 120 days after the payment. TADYS10, TADYS12 |
| B10 SHOULD a closed account inflates `need` | Accounts more than 7 days behind the latest one are left out, and no day before the newest `first` counts (contract 8), which is stricter than "the oldest paid charge" and also covers a stop and a new start. The critic's numbers are cases of TADYS10 |
| Found while applying | A later row of a dispute, or a daily reading of an old one, would have ended collection again after the tenant had started anew: only the first row of a dispute does (contract 12) |

The histories of KAD15 (TADYS14a) and KAD16 (TADYS14c) hold these sequences, KAD15 at least 50 tenants of each; two paid raises for one month are judged by their sum.

## Amendment of 22 December 2026: lead finding's share (part 39)

Part 39 shares a tenant's one budget with advertising and asked eight things of this track. No step after TADYS09a had begun. The rules stand once, in contract section 17; the briefs point there. 25 steps became 27.

| Choice | Reason |
| --- | --- |
| TADYS09c, built before TADYS09b | Migration, ledger kind, a second port and a reader of money do not fit beside the port and the start-up lines of two apps; money, so an independent review of its own |
| Migration 4107, not an edit of 4105 | 4105 is applied in the local databases, and the runner refuses a changed file; `docs/HOWTO.md` forbids it. A hardening migration would now be 4108 |
| The comment in `FundsPort` stays word for word | TADS holds the same block and compares it with design 14.8; the rule stands below the block in Q41.523 and in the test `funds port: a shared row` |
| Notes of TADYS05b, 07b, 08 and 09a | Now in the briefs of TADYS09b to TADYS14c and in contract sections 9, 11, 12 and 14 |

**The new warning of `ab.mjs validate`** ("milestone M5 has 5 steps but no integrate step"): TADYS14b integrates the whole track, reads these modules as one program and reviews their combined diff; each of the five steps has a review of its own.

### Independent critic of this amendment, 22 December 2026

Read: the hand-over, the built code of `funds/`, 4105, and the design of part 39 with the spec of TLFM on `claude/final-build-tlfr`. By hand and in agreement with the text: every figure of contract 17.3 and 17.5; no account over four months (`left` after each renewal and month: 1,000.00);
an account settled to 26 December that began on the 22nd (`need` 396.80, charge 593.60, January 1,000.00); `left` 100.00 with 300.00 open (charge 1,000.00, no carry-over); lowered from 1,000.00 to 500.00 (`need` 319.38, charge 419.38, January 519.38); made on 5 January (870.97); a renewal of 0.
A letter booked just before or after a renewal lowers `left` and `open` alike and moves no charge.

| Found | Changed |
| --- | --- |
| A process without the port takes the share for 0 in silence; refund by staff, adjustment and deletion run in the staff app | Contract 17.2: part 39 registers in every process, with a test in both apps |
| `view` was allowed to call `bookEntry`: two callers that hold `ads_funding` `for share` and go on to `for update` block each other | Contract 17.2: only `settle` books, `view` reads |
| The tenant starts again between the job's look and the refund: `settle` would close the running month, and money be paid back that the new `first` was made cheaper by | `renew` is read under the lock in both transactions (17.6, S11a) |
| `funds.refund` for a tenant with staff money only: `spendOpen` is false without a `received` row, so `settle` would close the month of a running tenant | Nothing to refund: the port is not asked, except for a deletion (17.6, S11a, S13a) |
| "Nothing registered changes nothing" was not so: the first transaction of a refund writes an audit row and an event | Left out without a port (`hasShare`, 17.2, 17.6) |
| A month paid by a void `first` still gets a renewal; the port's `open` then holds that month's share and the tenant would be charged a whole share too much | Rule 0 in 17.4, test in S10 |
| An account that starts late: the shortfall can be larger than 12 days (at most budget less claimed). The guard goes by money received, so nothing unpaid is spent; advertising pauses | Example and cure in 17.4: TADS books 0 for the day before the first day; both cases in S10 |
| `monthMedia` can be more than there is (a raise inside the month, a dashboard refund) | 17.3: a measure for a share, never money at hand |
| Not written: that `settle` can be repeated after a crash, who bears a dispute of used money, which month `funds.adjust` renews | 17.2, 17.6 (example), 17.7 |

Right as written: 4107 (a check is validated past row security; the lock lasts until the file commits, short for this table; an older release reads the kind rightly, since `VIEW` names only `spent` and `corrected`); restore (`ads_funds` and `finder_shares` are both `keep`) and purge go by table, not by kind;
the places that name kinds are all in brief 09c; no check, test title, limit, protected file or review was taken out; no step passes eight items under "Done when" (S10 and S13a are the fullest).

**Decided by the orchestrator, 22 December 2026** (1 and 2 were widened by the final hand-over, below; told to the chain session; it may still change 1 and 2):

1. *`settle` that says `open` for ever*: ends 35 days after the stop, with the alarm `share_open` (contract 17.6), as `spendOpen` does.
2. *A missing port with `shared` rows in the ledger*: `settleShare` answers `open` (contract 17.2).
3. *A job that asks every 15 minutes* writes an audit row and an event each time while it is `open`: accepted, since 1 gives it an end and part 39 promises about a day.

### After the final hand-over, 22 December 2026

| Point | What was done |
| --- | --- |
| What the port may lock | The block stays as part 39 sent it, so files of two tracks can be compared and replaced. The two new sentences stand below it in Q41.529 and in the head comment of `share-port.ts`; the gate of TADYS09c compares the block and looks for both sentences |
| The oracle of S02 | TADYS09c adds `shared` to `ledger.reference.ts`; it is no longer protected in that step, and the gate allows 10 changed lines. `ledger.cases.ts` and `ledger.properties.ts` stay protected |
| "No managed account" | 14 days instead of 7; TADS books 0 for the day before an account's first day |
| Months given to `view` | Two calls: `openMinor` with the present and the next month (`shareMonths`, the place for TADS's helper), `claimedMinor` with the present month alone. A higher share next month would else make the next charge too low |
| No port | `open` also when the tenant has `finder.core`. The key is read before the transaction, as `fundsOn` does |
| An `open` that lasts | Alarm once from 2 days after `stopped_at`, end at 35 days. "Once" is the unique source key of a `shared` row of 0: no column, no change of the existing tests of `ads_funding` |
| `monthMedia` | A step of its own, TADYS09d, after TADYS13b: part 39 still changes its definition. While the marker `WAIT:` stands in its brief or in contract 17.3 the gate refuses it. TADYS14a stands after it but does not depend on it: a definition that never comes must not leave out the measures and the hardening |
| Review of TADYS09a | Contract 9 "As built"; TADYS09b: `budgetInForce`, not `paid`; TADYS09c shares only the condition, not the walk over raises of 0 |

### Second amendment, 22 December 2026: the final text of part 39

It came while TADYS09c was being built from the first text. In the table above it replaces the rows on `monthMedia`, on the months given to `view`, on "no managed account", and "would now be 4108". There are still 27 steps; no step after TADYS09c had begun.

| Point | What was done |
| --- | --- |
| `paidDays` instead of `paidThrough` and `monthMedia` | TADYS09d, now directly after TADYS09c and before TADYS09b, so that nothing is built on the old reader. The definition stands in contract 17.3 only. Rule 0 of the renewal reads it too, so this track and part 39 cannot disagree on what is paid |
| `ads_charges.paid_at` | Migration 4108, not in 4107 as the hand-over says: 4107 is applied by then. The hardening migration would now be 4109. For a paid void charge `countVoid` writes it |
| One call of `view`, the present month | `shareMonths` and the second call go in TADYS09d |
| "No managed account" | No booked day in the last 14 days (was 35), and the newest `first` older than 14 days as before. A share of 0 and 0 stays today's rule, also with a port registered |
| `settle` and `spendOpen` | Unchanged and agreed with part 39: `spendOpen` first, the alarm `share_open` once, the first time a refund that is due meets `open`. No earlier question by the job |

**Independent critic of the second amendment, 22 December 2026**

*The addition to `paidDays` is right and needed.* Walked against `decide` (`set-budget.ts`), `countVoid`, `takeEffect` (`sync.ts`), `insertCharge` and `windDown`:

| History | Days | Money |
| --- | --- | --- |
| A unpaid, replaced by B in the same order, A paid | from A's payment | A's budget is in force, B is replaced by the rest; without the addition 0 |
| A unpaid, stopped, B made, A paid after it | from A's payment | the same: `renew` is true again, A's money pays the present order |
| A paid after the stop, B made later | 0 until B is paid or costs 0 | A is only `left` and lowers B |
| A paid, renewal paid, stopped, B made | 0 until B is paid | the old charges are neither void nor made after B |
| A for November only, replaced on 2 December, A paid | December 0 until the job's renewal of December is paid | a `raise` stands in B's place and never counts: too few days for a while, never too many |

Money of an earlier order can come after a new start only while Stripe has not been told of the void, and no charge of the new order is tried in that time. No renewal can come this way, for a stop voids the unpaid ones.
**Narrowed** all the same to a void `first`, so that no other charge ever can; and the same moment now counts, else a clock that stands still in a test, or two servers a few milliseconds apart, give 0 days for a month that is paid.

| Checked | Result |
| --- | --- |
| Rule 0 by `paidDays` | Not always the old answer, and better: a void `first` through the next month gives the same; a paid `raise` no longer counts, and the port reads the same function, so its `open` lacks that month too and the renewal keeps nothing twice |
| `paid_at` null, 4108 | Null counts as not paid: too few days, never too many. A nullable column without a default rewrites no row; row security and grants hold for the table; `keep` in the restore |
| New account booked with 0; paused account; 15 days without figures | Charge 593.60, January 1,000.00; the unsettled days are kept once and do not add up month by month (the charge never passes the wanted budget); rule 2, too low, only a pause |
| Start after a stop | `decide` clears `stopped_at` before B is paid; the newest `first` alone then holds the answer at 0. Rows added to the table of 17.3 |
| Plan compared by script | Gone are only the `WAIT:` gate, the `monthMedia` checks and `coverage.test.ts` in 09d (its cases move, with the reader they tested). No limit, model, review, requirement cover or other protected file changed |

**Decided by the orchestrator: taken in, for S10** (contract 8, brief TADYS10). The "day collection began" of contract 8 is the day the newest paid `first` was *made*. With `paid_at` it could be the day its money *came*; nothing can be spent before. Today a `first` paid late, before any day is booked, keeps money for days without advertising,
so the next charge can be higher by them (evened out by the renewal after it). Recommended for S10; it changes rule (b) of section 8 for tenants without lead finding too, so the author and critic left the choice open.

