# TOF1S10 · The required review of the second half

1 January 2027, by a reviewer who did not see the work, on `350806a219` against `31f11c59c1`, which holds `main` and track TOF2.

## Verdict: changes needed

Two MUST, both small. The order of locks, the state of a company, the seats, the kinds of record and the versions hold, as far as they were looked at. "Proved" means run here; "traced" means read through the code.

## What was read, and how large

- The diff without `autobuild/`: 287 files, 19,674 lines added and 1,149 removed, tests and documents included.
- Read line by line: the migrations 4201 (six files), 4202, 4203, 5998; all changed source of `packages/server`, `packages/server-admin`, `packages/config`, `packages/permissions`, `packages/records`, `packages/db`, `packages/jobs`, both API contracts, `tools/seed`, `tools/checks/quota-count.mjs`; of the client `next-offer.tsx`, `left-out.ts`, `billing-page.tsx`, `shell.tsx`, `offer-terms.tsx`; both frozen contracts.
- Beside the diff: 4502 (`provision_tenant`), 4220 (`tenant_held_price`), 6004 (`billing_advance`), 5990 and 0670 (bodies of before), `events.ts`, `checkout.ts`, `open-checkout.ts` and `prices.ts` in the parts that attach a payment and choose a price.
- The specification, design part 42 (3.4 to 8), the lines of `docs/DECISIONS.md`, the reviews of the steps.
- In part only: `apps/admin/src/routes/trials`, the tests, the KPI tools, the browser suite.

## Findings

| | Finding | Proposed repair | What was done |
|---|---|---|---|
| MUST 1 | One point on amounts that hold went to the track session by message (proved) | By message | |
| MUST 2 | **The signup promises a next offer the company cannot take.** `signup.terms` says `next_offer` ("When this offer ends you can go on with …") from `offer_get` (`5998_offer_state.sql`, member `next`; `procedures/signup.ts:361`, `whatFollows`). Neither asks for the feature `billing.offers` in the plan of the shown offer, nor whether that offer leaves it out. `billing.takeOffer` does (`procedures/billing.ts`, `mayGoOn`). Proved: a plan without the feature, an offer that names a next one: `offer_get` names it, `billing.takeOffer` answers 404, `billing.status` names none. `docs/HUMAN_TODO.md` 7.TOF1-2 has staff save what follows (step 2) before the feature is switched on (step 3), so it happens on the intended way too. `signup/no-end.test.ts:319` expects the wrong answer: its plan lacks the feature | Name `next` only when the plan of the shown offer has `billing.offers` and the offer does not leave it out; give the plan of that test the feature, and add the case without it. Turn steps 2 and 3 of 7.TOF1-2 round. Better still: staff are told at the save when the plan lacks the feature | |
| SHOULD 1 | **The export of an offer without an end can be taken away afterwards.** Design 4.5 says "Export: always". It is asked when an offer is saved, offered again or made active (`trials.ts`, `planIssues`), but `plans.setFeature` (`server-admin/src/procedures/plans.ts:287`) takes `records.csv` from a plan that has such an offer, and companies on it, without a word. Traced | Refuse it, or ask once more, while an active offer without an end stands on the plan or a company is on one; or say in design and runbook that it is staff's responsibility | |
| SHOULD 2 | **Going on gives up the price held since the signup, and nothing says so.** `tenant_held_price` (4220) holds only for the present plan. After going on to another plan, the first plan is sold at the price of now. The page shows that price, so nothing is charged that was not shown; but the question before it says only "You can buy a paid plan at any time". Design 4.3: "at the price that was shown". Traced | One sentence in the question when a held price differs from the one of now, or a decision that it stays so, in `docs/DECISIONS.md` | |
| SHOULD 3 | **The start values must come after the release, not before it.** `7.TOF1-1` now makes a draft. The staff list of a server of before answers an error while a draft exists (review of TOF1S06b, "For the release"). `TOF1S10.md` can be read as if 7.TOF1-1 belonged before the release; only 7.TOF1-3 does | Say in `Deploy:` and in 7.TOF1-1: only once every old server is gone | |
| SHOULD 4 | **A way back is not described.** A server of before applies an offer only in the state `trialing`. After a return to it, companies on an offer without an end have the limits and kinds of their plan, and the staff list fails while a draft exists. Traced | One paragraph in `docs/RUNBOOK.md`, "Releasing offers without an end": what to end or look at first | |
| SHOULD 5 | `docs/ARCHITECTURE.md:10130` still says that a change of an offer's limits holds for the trials that run on it within 30 seconds. Since versions it does not. The review of TOF1S06b asked this step to put it right | Correct the sentence | |
| NOTE 1 | `billing_advance` (6004) reads the state in its snapshot and locks the rows after it. An offer taken in the last moments before a trial closes, and committed just between the two, could still be closed. Milliseconds wide; a payment or `trials.extend` has the same gap, so it is older than this work. Traced, not provoked | Ask the state again under the lock, when 6004 is next replaced | |
| NOTE 2 | `trial_open_workspaces` counts a company for an offer without an end that it has left for another one, or for a paid plan. The second is decided; the first is said nowhere | One line in `docs/DECISIONS.md` | |
| NOTE 3 | The rules of `tenant_take_offer` (4201) and `tenant_next_offer` (4203) stand twice. They agree line by line today | TOF3 changes both in one migration | |
| NOTE 4 | `members.remove` now works in a read-only workspace also for the person who pays, when they are neither the owner nor the last administrator. Then nobody there can pay or go on until staff name somebody. As in an open workspace | A word in the question on `/billing`, or leave it | |
| NOTE 5 to 7 | Three small points on limits went by message | By message | |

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
