# Review of TOF1S06b · Staff's offer procedures make versions, and a version never changes

No fault found in the code. One gap in the tests closed, and two lines for the release that the report does not have. No frozen contract file was changed by this step or by this review.

## Found and changed

| # | How serious | Problem | Change |
|---|---|---|---|
| 1 | Low | The trigger of 4202 repeats the list of keys of 5984, but the tests tried only three of them. A key missing from one list would have made the repair fail on a real row, unseen. I compared the two expressions: they are the same today. | One case in `packages/db/test/platform/offer-fixed.test.ts`: it reads the keys from 5984 itself, and a zero of every one is repaired with 4202 in place. |

## For the release (beside `Deploy:` in the report)

Both are read from the code, not tried.

- **Make no draft until every old server is gone, and remember it at a way back.** The list of an old server does not know the status `draft` and answers an error while there is one (the review of TOF1S06aa saw this with such a row).
- **Load the page of offers again after the release.** A page opened before it also lists the older versions, each as an active offer. Saving on one does no harm: it is `stale` and nothing is written. Ending one ends the whole offer, which is right for the server and may surprise whoever wanted to tidy up what looks like a double line.

## The order of locks, drawn from the code

Numbers as in the header of `packages/db/migrations/platform/4201_offers.sql`. "Holds > waits for". It continues the drawing of TOF1S06aa's review; its other rows are unchanged.

| Who | In turn |
|---|---|
| `trials.offers.save`, a new offer | 8 `for share` > 9 plan (scope `plan`) or 9 code (`campaign`) > the new row. Its family is its own, so 10 and 11 are not asked for |
| `trials.offers.save`, a draft, a publishing, a version | 8 `for share` > 9 > 10 > 11 in the order of the ids, `for no key update` |
| `trials.offers.reoffer`, `trials.offers.end` | 10 > 11, in the same order |
| The triggers of 4201 under these | 10 and 11 of the same family, held already |
| The trigger of 4202 | nothing |
| `plans.save`, `plans.setLimit` | 8 `for update`; the second then 13 |
| Signing up (`signup_mark_trial`) | 1 > 10 > 11 > 12 > 11 |
| Provisioning | 1 > 2 > 10 > 11 > 8 `for key share` > 13 |
| The start values | 9, one plan after another > 8 `for key share` |
| `pnpm db:repair-5984` | rows of 8 that hold a text > rows of 11 that hold a text |

- **No new circle.** Two rows go against the numbers. Provisioning and the start values ask for 8 after 10 or 9, but `for key share`, which the `for share` of a save does not hold up; who holds 8 `for update` never asks for 9, 10 or 11.
- The repair takes no 10. It meets a family in one row only: texts were stored by servers that made no versions, and every version made since holds an object. It tries again after a deadlock in any case.
- `billing_clock_save` asks for 11 `for key share` while it holds 13; save, reoffer and end hold 11 `for no key update`, so it does not wait for them.
- The circle left open in TOF1S06aa (`provision_tenant` with `billing_clock_save`) is as it was.

## The questions of the brief

- **Does any statement change what a version gives?** No. I searched every update of `trial_offers` in the repository: the functions write `uses`, the procedures write a published row's `offered`, `status`, `max_uses` and `valid_until`, 0646 runs long before 4202, and 5984 is the one exception. `id` and `created_at` are neither fixed nor free, as in the brief; nothing writes them.
- **An older page that saves during the release:** `stale`, nothing written. See above for ending.
- **Can the numbers and the versions of a family come apart?** I found no way. A new version reads the numbers under 10 and 11, a later write goes to all rows by the trigger, and `family` cannot change.
- **A weakened test among the adapted ones?** None. Each still proves its point or the new rule. In `limits-text.test.ts` the rows are drafts, and what 0646 does with them is asserted as before. In `billing-plan-by-offer.test.ts` two offers of their own replace two changes in place, each with a check that the offer itself opens the plan.

## Known, and left as it is

- An old offer that lacks a limit against abuse becomes a new version at its next save, also when only a number was changed: a save never leaves such a limit out, and a published row cannot get it. The test says so.
- A changed offer for one address counts as the newest of that address, because the version has a later date. It matters only where one address has two offers on one plan.
- `docs/ARCHITECTURE.md` ("The guards of a trial offer") still says that a change of limits reaches the trials that run on the offer. That is no longer so. **TOF1S10** writes that section and should correct the sentence, and `docs/RUNBOOK.md` with it.
- The commit also holds four files under `autobuild/handoff/TOF1/second/`. They are plans for later steps, and I did not review them.

## Checked without finding anything

The trigger against the brief's list, column by column; drafts, publishing, opening an ended offer again; the comparison by meaning; the order of the refusals; both `not_yet` lines; the rights and the audit rows; the contract with its optional fields; the page with one offered version; no copied file, no secret, nothing in the protected paths.

## Runs, on the final code

| Run | Result |
|---|---|
| The brief's own set | exit 0, 140 files, 3,189 tests |
| `offer-fixed.test.ts`, `packages/api-contract-admin`, `gate.test.ts`, `no-record-data.test.ts` | 6 files, 202 tests passed |
| `node tools/checks/frozen.mjs`; `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |
| The three lines the plan asks of the builder's report | there |

**Not run:** the whole `pnpm verify` and the six parts of `tof1-gate.mjs`, as the brief says; they are the gate's. I did not run a load of all writers again: the order above is read from the code, and the 20 rounds of `versions.test.ts` passed.
