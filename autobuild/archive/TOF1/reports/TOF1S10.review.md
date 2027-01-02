# TOF1S10 · The required review of the second half

1 January 2027, by a reviewer who did not see the work, on `350806a219` against `31f11c59c1`, which holds `main` and track TOF2.

## Verdict: accepted at the second look, and again at the third

No MUST is open. SHOULD 6 should be repaired before the merge. What follows is the first look, which ended with "changes needed": two MUST, both small. The order of locks, the state of a company, the seats, the kinds of record and the versions hold, as far as they were looked at. "Proved" means run here; "traced" means read through the code.

## What was read, and how large

- The diff without `autobuild/`: 287 files, 19,674 lines added and 1,149 removed, tests and documents included.
- Read line by line: the migrations 4201 (six files), 4202, 4203, 5998; all changed source of `packages/server`, `packages/server-admin`, `packages/config`, `packages/permissions`, `packages/records`, `packages/db`, `packages/jobs`, both API contracts, `tools/seed`, `tools/checks/quota-count.mjs`; of the client `next-offer.tsx`, `left-out.ts`, `billing-page.tsx`, `shell.tsx`, `offer-terms.tsx`; both frozen contracts.
- Beside the diff: 4502 (`provision_tenant`), 4220 (`tenant_held_price`), 6004 (`billing_advance`), 5990 and 0670 (bodies of before), `events.ts`, `checkout.ts`, `open-checkout.ts` and `prices.ts` in the parts that attach a payment and choose a price.
- The specification, design part 42 (3.4 to 8), the lines of `docs/DECISIONS.md`, the reviews of the steps.
- In part only: `apps/admin/src/routes/trials`, the tests, the KPI tools, the browser suite.

## Findings

| | Finding | Proposed repair | What was done |
|---|---|---|---|
| MUST 1 | One point on amounts that hold went to the track session by message (proved) | By message | Repaired, with two cases in `exact-count.test.ts`; right (second look), see SHOULD 6 |
| MUST 2 | **The signup promises a next offer the company cannot take.** `signup.terms` says `next_offer` ("When this offer ends you can go on with …") from `offer_get` (`5998_offer_state.sql`, member `next`; `procedures/signup.ts:361`, `whatFollows`). Neither asks for the feature `billing.offers` in the plan of the shown offer, nor whether that offer leaves it out. `billing.takeOffer` does (`procedures/billing.ts`, `mayGoOn`). Proved: a plan without the feature, an offer that names a next one: `offer_get` names it, `billing.takeOffer` answers 404, `billing.status` names none. `docs/HUMAN_TODO.md` 7.TOF1-2 has staff save what follows (step 2) before the feature is switched on (step 3), so it happens on the intended way too. `signup/no-end.test.ts:319` expects the wrong answer: its plan lacks the feature | Name `next` only when the plan of the shown offer has `billing.offers` and the offer does not leave it out; give the plan of that test the feature, and add the case without it. Turn steps 2 and 3 of 7.TOF1-2 round. Better still: staff are told at the save when the plan lacks the feature | Repaired in 5998, with tests; the steps of 7.TOF1-2 are turned round and the staff page says it. Right |
| SHOULD 1 | **The export of an offer without an end can be taken away afterwards.** Design 4.5 says "Export: always". It is asked when an offer is saved, offered again or made active (`trials.ts`, `planIssues`), but `plans.setFeature` (`server-admin/src/procedures/plans.ts:287`) takes `records.csv` from a plan that has such an offer, and companies on it, without a word. Traced | Refuse it, or ask once more, while an active offer without an end stands on the plan or a company is on one; or say in design and runbook that it is staff's responsibility | `plans.setFeature` refuses (`offer_needs_export`), with text and test. Right, see SHOULD 7 and NOTE 8 |
| SHOULD 2 | **Going on gives up the price held since the signup, and nothing says so.** `tenant_held_price` (4220) holds only for the present plan. After going on to another plan, the first plan is sold at the price of now. The page shows that price, so nothing is charged that was not shown; but the question before it says only "You can buy a paid plan at any time". Design 4.3: "at the price that was shown". Traced | One sentence in the question when a held price differs from the one of now, or a decision that it stays so, in `docs/DECISIONS.md` | Decided: it stays, without a sentence (`docs/DECISIONS.md`) |
| SHOULD 3 | **The start values must come after the release, not before it.** `7.TOF1-1` now makes a draft. The staff list of a server of before answers an error while a draft exists (review of TOF1S06b, "For the release"). `TOF1S10.md` can be read as if 7.TOF1-1 belonged before the release; only 7.TOF1-3 does | Say in `Deploy:` and in 7.TOF1-1: only once every old server is gone | Said in 7.TOF1-1 |
| SHOULD 4 | **A way back is not described.** A server of before applies an offer only in the state `trialing`. After a return to it, companies on an offer without an end have the limits and kinds of their plan, and the staff list fails while a draft exists. Traced | One paragraph in `docs/RUNBOOK.md`, "Releasing offers without an end": what to end or look at first | "Going back to servers of before this release" in `docs/RUNBOOK.md`, see NOTE 9 |
| SHOULD 5 | `docs/ARCHITECTURE.md:10130` still says that a change of an offer's limits holds for the trials that run on it within 30 seconds. Since versions it does not. The review of TOF1S06b asked this step to put it right | Correct the sentence | Corrected |
| NOTE 1 | `billing_advance` (6004) reads the state in its snapshot and locks the rows after it. An offer taken in the last moments before a trial closes, and committed just between the two, could still be closed. Milliseconds wide; a payment or `trials.extend` has the same gap, so it is older than this work. Traced, not provoked | Ask the state again under the lock, when 6004 is next replaced | TOF1-F5 in `autobuild/FINDINGS.md` |
| NOTE 2 | `trial_open_workspaces` counts a company for an offer without an end that it has left for another one, or for a paid plan. The second is decided; the first is said nowhere | One line in `docs/DECISIONS.md` | In `docs/DECISIONS.md` |
| NOTE 3 | The rules of `tenant_take_offer` (4201) and `tenant_next_offer` (4203) stand twice. They agree line by line today | TOF3 changes both in one migration | Left to TOF3 |
| NOTE 4 | `members.remove` now works in a read-only workspace also for the person who pays, when they are neither the owner nor the last administrator. Then nobody there can pay or go on until staff name somebody. As in an open workspace | A word in the question on `/billing`, or leave it | Left, in `docs/DECISIONS.md` |
| NOTE 5 to 7 | Three small points on limits went by message | By message | One repaired, with a test; two are TOF1-F4 |

## The questions of the brief

1. **Order of locks.** The code agrees with the header of 4201 and the drawings; see below.
2. **Every way a record is made.** By the narrowed policy: yes, every one. By the exact number: yes, but for the point of MUST 1. No configuration is answered for other kinds than it was made for: the kinds are in the key, and a policy that differs changes the key too.
3. **An order of events nobody named.** No way was found to get, keep or lose a paid plan. Going on beside an open payment page: the page's metadata names the plan that was sold, so the later payment gives that plan. A payment first: refused. Cancelled later: no offer comes back. An event told twice or late changes no offer. A declined first payment starts no clock. See MUST 2, SHOULD 2 and NOTE 1 for what remains.
4. **`billing_state`.** Compared with 5990: only the last block differs, as the header says. Everybody else gets the answer of before. The readers (request path, jobs, menu, provisioning, kinds) go by `offerInForce` or by the limits that are answered. Use before a first subscription is not charged: `meter_note` has the same rule, and use beyond an allowance passes only with a subscription that can be billed (`billedBeyondOf`).
5. **`lockExempt`.** Only the three named procedures are new. None is in the public API, the portal or the assistant; the feature they name is `core`, so a read-only policy keeps no feature more.
6. **Versions.** No statement changes what a version gives, but for the one repair of 5984 that 4202 lets through. No way was found for the numbers of a family to come apart.
7. **Failures.** The count, the kinds without an earlier answer and the number of seats fail the request. The next offer, when it cannot be read, is not shown. One remark went by message.
8. **The release.** New database, old server: works by what the report of TOF1S06b tried; a save of staff that changes an offer answers an error and writes nothing. Old database, new server: does not work, and the order of the release says so. See SHOULD 3 and 4.
9. **TOF3.** Hard to change later: the list of fixed columns in 4202 (a new column of content has to be added to it, or it is free to change); NOTE 3; the offer that wins over staff's override (TOF1-F3), which every reader of `applyTrial` shares; the names `trial_*` in the answer of `billing_state`.

## The order of locks, as found in the code

Numbers of the header of `4201_offers.sql`.

| Who | In turn |
|---|---|
| Taking an offer | the payment service, with nothing held; 3 > 4 > 5 > 7 > 8 `key share` > 10 > 11 > 12 address > 13 |
| Inviting, joining | 3 > reads on the same connection > the row |
| `signup_mark_trial` | 1 > 10 > 11 > 12 > 11 (the other versions) |
| Provisioning | 1 > 2 > 10 > 11 `for update` (card) > 8 `key share` > 13 > 11, 12 |
| `trials.offers.save` | 8 `share` > 9 plan > 9 code > 10 > 11 |
| `trials.offers.reoffer` | 8 `share` > 10 > 11 |
| `trials.offers.end` | 10 > 11 |
| `trials.extend` | 5 > 7 > 13 |
| `overrides.setPlan` | 5 > 8 `share` > 13 |
| The start values | 9 plans > 9 codes, the plan's own row new or kept before |

No new circle. The one left open in the header (`provision_tenant` with a card beside `billing_clock_save`) is as it was. The drawing in the review of TOF1S09b is older than the code for `reoffer`, as the brief says.

## Planted faults

| Fault | Result |
|---|---|
| The seats after taking an offer are read on another connection | Calls of `take-offer.test.ts` wait for each other until their time limit; stopped by hand after about ten minutes, so there is no final count |
| The bought seats do not bound an offer with a card | 2 of 32 fail (`seats-in-force.test.ts`) |
| The kinds are not in the key of a kept configuration | 1 of 10 fails (`offer-kinds.test.ts`) |
| The direct import asks without the counter | 1 of 20 fails (`exact-count.test.ts`), and the check `quota-count` fails |
| `billing.takeOffer` does not ask for the feature | 2 of 23 fail (`take-offer.test.ts`) |

All are taken out again, as are the two probes.

## Found right

- The number of people is read under the lock, on the connection that holds it, after the offer was written; a refusal undoes everything.
- What was sold is known by the payment page itself, so a changed plan cannot misplace a later payment.
- Notices of a second offer with days have keys by their day, so they are sent again.
- Staff's save: what is compared, asked and refused, and in which order; an ended offer is made active only by its offered version.
- The repairs named in the steps' reviews that were looked up are in the code: the retired plan, `for no key update`, the funnel of a second run, the repeated create held to its command, the storage lock beside the amounts of an offer.

## Frozen files changed

- `docs/contracts/permissions.md`: §2.18 is new. Recorded (TOF1S07a and the merge lines), and right: `limitWrites` and `withinKinds` do what it says.
- `docs/contracts/tenancy.md`: the rows `trial_offer_resolve`, `signup_set_offer`, `signup_mark_trial`, `billing_state`, `meter_open`. Recorded, and right against 4201 and 5998.
- No file under any `test/contract` changed.

`node tools/checks/frozen.mjs` passes. With `--reviewed` it fails here on six older merge lines of other tracks; this copy of the repository is shallow, so their merge commits cannot be found. It has to be run where the history is whole.

## Not checked

- No whole `pnpm verify`, no browser suite, no KPI, no whole package, as the task says. Of the tests only those named above were run.
- Deadlocks under load; two servers of different releases side by side; the migrations on a database with data.
- The staff pages and most client tests beyond a look; the texts in other languages than English.
- NOTE 1 was not provoked.

## Second look

1 January 2027, at the repairs in `762188f404`.

**Final verdict: accepted. No MUST is open.** SHOULD 6 is new with a repair and should be done before the merge; it is one argument.

| | Finding | Proposed repair | What was done |
|---|---|---|---|
| SHOULD 6 | **Right after a payment a direct import can still be refused by the limit of before.** The question at the start goes by the limits of the request; `needImportRoom` reads them through a reader of its own, which keeps them for 30 seconds, and a payment does not clear it. Proved: a limit raised from 500 to 900, `limits.status` says 900, and a file of 20 rows at 497 records makes 3 and reports 17 as `quota_exceeded`. Before the repair of MUST 1 the file was taken whole | Give `needImportRoom` the limits of the request (`ctx.limits`) in `importCsv`; a case that raises the limit between two files | Repaired: both questions of the file go by the limits of the request; a case raises the limit in between |
| SHOULD 7 | The half of `needsExport` that looks for a company on an ended offer has no test: with it planted away all 15 tests of `plans.test.ts` pass | One case: the offer is ended, a company is on it, the export stays | A case: the offer has ended, a company is on it, the export stays; after its first subscription it can go |
| NOTE 8 | `needsExport` also counts a company that has bought the same plan since, because its row keeps the offer. Then the export can never be taken from that plan by this way, although nobody is on the offer. It errs to the safe side. Traced | Leave out companies that ever had a subscription, by the rule of `billing_state` | Repaired: it asks `billing_state` whether the offer is in force |
| NOTE 9 | The query in "Going back to servers of before this release" lists such companies too | The same condition, or a word | The query leaves them out |
| NOTE 10 | One count for each new row costs time: a file of 900 rows at 4,000 records took 11.3 s with a limit of 5,000 and 6.4 s with 5,001, one reading each. The largest file under the largest small limit may take some 10 to 25 s more | Accept, or stop asking once the answer was "full" and report the rest at once | Once it was full, the new rows after that one are not asked for again |

**The repairs, one by one**

- **The direct import.** No other way writes many records after one question: single creates, the portal, the assistant, workflows, the inbox and the schedule make one record a question, and the job of an import asks at each record, which the loads and the planned imports go through. The rows the system adds to a document stay outside, as decided. With a limit above 5,000 or one that only counts, nothing is asked a second time and the start goes by the last measure, as designed. In an upsert only a new record asks; a dry run asks nothing.
- **The next offer.** It is named exactly where `billing.takeOffer` would not refuse for the feature. Tried in a transaction that was rolled back: named with the feature; not without it, nor where the offer leaves it out. A feature that staff give one company by an override cannot be known at a signup, because there is no company yet. That does not matter: such a company can do more than it was told, never less, and `/billing` and the mails go by what it has.
- **The export and the locks.** `needsExport` runs after the plan's row is held `for update`. A save, an offer given again and one made active hold that row `for share`, and a company that takes an offer `for key share`, until they commit; so whoever comes second sees the first. It takes no other lock. One gap without weight: a signup that is confirmed but not yet provisioned on an offer that was ended meanwhile is not seen.
- **The kept answer** of the kinds ends after five minutes. Right.
- **The documents** say what the code does, but for NOTE 9.

**Planted faults**

| Fault | Result |
|---|---|
| The direct import does not ask for each row | 1 of 22 fails |
| The feature is not asked for the next offer | Planted in the database in a transaction that was rolled back: all three offers name it, where the tests expect one. The tests themselves were not run with it, because a changed migration stops their start |
| `plans.setFeature` does not ask | 1 of 15 fails |
| It does not look at companies | **all 15 pass** (SHOULD 7) |
| The kept answer has no greatest age | 1 of 8 fails |

Without a fault: `no-end.test.ts` 11 and `offer-versions.test.ts` 52 pass. All faults and the probe are taken out again. Not run: everything else.

## Third look

The join with main `468f041ce8` (`92c259a35c`) and the repairs `94d5fe75a9`, read and compared on 1 January 2027; no test was run for it. Written down here by the lead from the reviewer's answer. **No MUST, no SHOULD, four NOTEs: accepted.**

- **The join.** Outside `autobuild/` and `docs/` only `tools/contract-frozen.json` and a comment in `packages/server-admin/test/credits/tools.d.ts` were settled by hand. Nothing of either side is lost. Since the state read before, TOF2 changed nothing in the server's billing, the signup, the middleware, the limits, the staff pages of plans and offers or the client's billing and signup pages. Its one change of prices is the seller of a new price line (`packages/server-admin/src/prices/make.ts`); no code of offers names a seller. Main's new migrations (4565 to 4568, 6007) touch no function of offers.
- **`docs/contracts/tenancy.md`.** Row by row: every line that either side added is there, none twice. This track's five rows and main's do not overlap. Both parents and the result have the hashes of the record and of the manifest.
- **`94d5fe75a9`.** SHOULD 6 and 7 and NOTE 8 to 10 are right; the new tests would fail without the repairs.

| # | Finding | What became of it |
|---|---|---|
| NOTE 1 | The contract line of `d8e7cd29…` in `docs/DECISIONS.md` should name this review | done |
| NOTE 2 | `docs/RUNBOOK.md`, "Make a plan": a company on an offer without an end holds its price as one in its trial does | done |
| NOTE 3 | `packages/server/src/sites/tell-job.ts:85` reads the plan's features, not those the offer leaves out; it only decides whether a notice also goes to the inbox | told to the chain session, for the track of websites |
| NOTE 4 | `frozen.mjs --reviewed` has to run where the history is whole | GitHub's run |
