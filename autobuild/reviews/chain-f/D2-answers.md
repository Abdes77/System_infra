# Answers to the adversarial reading of designs 49, 53, 55 and 57

The reading: `autobuild/reviews/chain-f/D2-designs-49-53-55-57.md` (both parts). Each finding was held against the designs, the specs and, where it names code, the code (`packages/server/src/middleware/stage.ts`, `import-schedules/fire.ts`, `workflows/runs.ts`, `notifications/recipient.ts`). Date: 25 December 2026. A repair stands in the design, in the requirement with a test that fails when the promise is broken, in the step row and, where needs or counts change, in the track file.

## First part

| Finding | Verdict | Places of the repair |
| --- | --- | --- |
| M1 jobs do not know the non-payment stages | true: the stage is refused per request only, a job must ask | one rule: design 49, 4.6; TBUY6 Q49.99 and S02 (`account` in `defineJob`, `accountOpen`, check `job-account`); `autobuild/designs/parts-49-53-55-57-common.md`; per job: design 53, 4.13 and the specs of TFIN2, 3, 6, 7, 9, 10, 11, 12, 14; design 55, 5.1 and TRNT2, TRNT3, TRNT5; design 57 (`report_schedules.fire`) and TFIG1; TBUY1, TBUY3, TBUY4 |
| M2 a price under the loan passes | true | design 49 D9; TBUY1 Q49.8, Q49.10 (95,000.00 passes, 94,999.99 not) |
| M3 a foreign price at an old rate | true | design 49, 4.1; TBUY1 Q49.10 (15,000.00 EUR at 11.20 and 11.80) |
| M4 TBUY3's test cannot pass with its needs | true, with the reading's own correction: the locks are T15D's, the missing needs are TFIN6 and T17L | `autobuild/tracks/part-49.json`; TBUY3 spec (needs, Q49.50, S11); design 49, section 11 point 3. No circle: 447 tracks checked, TFIN6 and T17L do not reach TBUY3. TFIN6 does not need TBUY1, so TBUY3 does not wait longer and the tests stay in it |
| M5 a season for nothing by not answering | true; repaired a second time after chain C's reading (below, point 1): nothing ends and nothing is drafted | design 55, 5.6 (`storage.renewals`); TRNT5 Q55.108, S05, KRS13 |
| M6 skip, link, waive with less right than close | true | design 55, 5.1; TRNT2 Q55.19 and S08a, S09a; TRNT3 Q55.76; TRNT5 Q55.120 |
| S49-1 cash limit per line | true | design 49 (cash); TBUY3 Q49.47, S08 |
| S49-2 the limit per case, not per seller | true; a seller typed without a record cannot be added up, stated | design 49 (`above_limit`); TBUY1 Q49.8, Q49.10 |
| S49-3, S53-4, S55-3 stages, per part | true, with M1 | as M1 |
| S53-1 `samePerson` is a tick | true | design 53, 4.7; TFIN6 Q53.107, S07a |
| S53-2 a search that lags makes a second voucher | true | design 53, 4.10; TFIN7 Q53.165, S02 (stand-in), S04 |
| S53-3 "three indexed reads" | true: six extensions | design 53, "Scale and reliability" |
| S55-1 an own set that is missing | withdrawn by the reading; TRNT4 Q55.96 and TRNT7 Q55.131 say it | none |
| S55-2 restore kinds of later tables | true | design 55, section 3; TRNT3 (requirement "Restore kinds", S09) |
| S57-1 rounding before or after converting | true | design 57 (two currencies); TFIG7 Q57 line on `currency` |

## Second part

| Finding | Verdict | Places of the repair |
| --- | --- | --- |
| M7 a yes on a bank line has no right | true | design 53, 4.11 (actions `load`, `match`, `undo`, `set_aside`; `ledger_account` with the right of a journal entry by hand, `bank.directAccounts`, a second person from `bank.secondPersonFrom`); TFIN11 Q53.185, S06 with the K2 rows |
| M8 the lender's figure of the day | true | design 49 D18; TBUY3 Q49.48, S07 (`loan_changed`, `confirmLoan` by a second person, the claim shown before) |
| P2-49a a new split moves cost off a sold unit | true | TBUY5 Q49.84 (`purchase_cost`, `outcome_closed`, the outcome worked out again) |
| P2-49b KBUY2 passes with M2 and M3 in the code | true | TBUY1 KPI line; design 49 KPI row |
| P2-53a a receipt `pending` for ever | true | design 53, 4.7; TFIN6 Q53.109, S04b |
| P2-53b margin facts typed by one person | true | design 53 (procedures of the margin); TFIN5 requirement of `margin.facts` (`unconfirmed`, `.confirm`, `tax_deducted`) |
| P2-53c a stop holds back a deletion | true | design 53, 4.13; TFIN2 Q53.25 |
| P2-53d two restore kinds for `financing_sealed` | true; `keep` in both places: its purpose is to be gone, `keep` is never rewound, `transient` is only the restore's own rows (`docs/HOWTO.md`) | design 53, section 3; TFIN2 Q53.25 |
| P2-53e the stage rule job by job | true | design 53, 4.13; TFIN9 Q53.126; TFIN14 Q53.232; TFIN10 Q53.141 (the pay page works in every stage, its settling records) |
| P2-55a `correctReturn` lowers a bill without `bill` | true | design 55 (rights of the rental); TRNT3 Q55.70, S08b |
| Part 57, the reason for an account that is not open | true, answered otherwise: no delivery row is written, the schedule's page says why | TFIG1 Q57.7 |
| T1 "when it is merged" has no owner | true | TFIN13 (rule and check `pending-pairs`, S02); owners: TBUY3S09c (mirror with T17L), TBUY4S06a (`consignmentPurchase`), TFIN11S06 (bank file of a payout), TRNT2S05, TFIN5S05, TFIN6S05 (combined invoice) |
| T2 timing inside `pnpm test` | true | KPI tables of TFIN1, TFIN5, TFIN9, TFIN13: the test counts statements, the time is measured by `tools/kpi/finance.mjs` in the acceptance suite |
| T3 the stand-in of TFIN7 finds at once | true | TFIN7 S02, Q53.165 |
| TFIN1 Q53.3 names no mechanism | true | TFIN1 Q53.3 (`consumerCredit.checkedOn`, with a test) |
| Ten steps too large | true, all ten cut with letters, so no other step changes its number | TFIN6S04a/b, S07a/b; TFIN5S06a/b/c; TFIN12S03a/b/c; TBUY3S09a/b/c; TBUY1S08a/b; TBUY4S06a/b; TRNT2S08a/b/c, S09a/b/c; TRNT3S08a/b |

## Counts after the cut

| Part | Before | After | Tracks changed |
| --- | ---: | ---: | --- |
| 49 | 79 | 83 | TBUY1 21, TBUY3 18, TBUY4 15 |
| 53 | 158 | 164 | TFIN5 15, TFIN6 14, TFIN12 10 |
| 55 | 96 | 101 | TRNT2 20, TRNT3 17 |
| parts 48 to 57 | 1,408 | 1,423 | 4.3 weeks of one account |

Written in: the three track files, design 49 (section 11 point 7), design 55 (section 1 and the last section), `docs/plan/OWNER_PLAN_2026-12-23.md`, `docs/DECISIONS.md`. `docs/README.md` holds no count of these parts.

## Left open, stated

- A seller typed without a record cannot be added up for `above_limit` (S49-2).
- `financing.sweep` deletes in every stage; whether a shut account's other data is deleted at once is the platform's rule, not this part's.
- Parts 52 and 56 are edited elsewhere; nothing of this reading was written into them.

## Chain C's reading of these changes (nine points)

The reading: nine points on commit `954cec91f`, each held against the texts. Points in parts 52 and 56 are repaired by the agent of those parts and are only named here.

| Point | Verdict | Places of the repair |
| --- | --- | --- |
| 1 C55-3 and the design said opposite things | true. The published default stands: nothing is drafted at the old terms, nothing ends; the agreement is listed "no answer, goods still here" each day, checkout and handing out show the question, a person bills the time (old or new terms) or ends it | design 55, 5.6 and KPI table (KRS13: agreements with goods here, no billed period and no open entry = 0); TRNT5 Q55.108 (`agreements.billUnanswered`), S05, KRS13 |
| 2 a foreign price fails after any rise of the rate | true | design 49, 4.1; TBUY1 Q49.10: against the calculation in the seller's currency, only `amountLimit` at the rate of the day (11.21 passes, 11.80 needs the approval, 15,000.01 EUR refused at every rate) |
| 3 the command id for money on account | true for part 52 (TSAL10 Q52.1006, A53-52-3); part 53 and TFIN6 Q53.104 already use all ever received | parts 52: not ours |
| 4 `marginAllowed` called without the buyer | true, in parts 52 and 56 | not ours |
| 5 `soldLineLeft` answers `null` for three things | true | design 53, 4.6; TFIN5 Q53.99: `{ hidden: true }`, and then no figure anywhere |
| 6 part 52 describes the old margin rule | true | not ours |
| 7 the limit per seller has a way round | true | design 49 (`above_limit`): all open and agreed cases of the seller, `ordered` and `taken_in` included, `market_deal` too; `openAgreedCase` adds up the same way; `sellerCommitted` for part 56's gate; TBUY1 Q49.8, Q49.10. TSHO15's side: not ours |
| 8 second-person rules ignore `allowSelfApproval` | true | design 49 D18, TBUY3 Q49.48; design 53 4.6, 4.7, 4.11, TFIN5 (`margin.facts.confirm`), TFIN6 Q53.107, TFIN11 Q53.185: one holder alone only with the setting on, audited `self_approved`; the bank's settings page says so |
| 9 TBUY4 lacks a need | true | `autobuild/tracks/part-49.json`, TBUY4 spec, design 49 section 11: TBUY4 needs TSAL1. No circle (447 tracks) |
| D `packSection` moved to TIP8 | true | TIP4 taken out of the needs of TBUY5, TFIN2, TRNT3, TRNT5 (track files, specs, designs 49, 53, 55); TFIG5 keeps it |
| B right, but to know | written as questions | `docs/OPEN_QUESTIONS.md`: C49-7 (lawyer, cash over several days), C53-7 (accountant, tax of an advance in the later month), C57-5 (a sale undone leaves its month); ninety-one open |
