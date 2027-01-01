# TOF1, second half: hand-over to chain E (1 January 2027, 08:45 UTC)

By the coordinator's order 1420 chain E finishes this track. Branch `claude/final-build-tof1-f-b`; nobody of chain F builds on it any more. The run is paused, no step is issued, no server of ours runs.

## Where it stands

| Step | State |
| --- | --- |
| S06a | Done as **TOF1S06aa**: `fcc87d3c56` (review). Platform migration 4201 (six files) |
| S06b | Done with the commit titled `TOF1S06b: review`. Platform migration 4202 |
| S07a, S07b, S08a, S08b | Chain E, `claude/final-build-tof1-s07-e` |
| S09a | Chain E, `claude/final-build-tof1-s09-e`: built and reviewed; `S09.md` beside this file says where it stands. Platform migration 5998 |
| S09ab, S09b, S09c, S10 | Not begun. Nothing half-built exists |

`main` was not merged here. The first half's reviewed head `2e3bafa953` (`claude/final-build-tof1-f`, `main` a41261b5da with TUI26's first part in it) is merged by chain E into its own branch. A trial merge of it with this branch conflicts only in `autobuild/{PLAN_REVIEW.md,plan.json,state.json}` and the briefs of the first half (keep this branch's run files; the first half's stand in `autobuild/archive/TOF1A`), `docs/DECISIONS.md` (both sides) and `tools/contract-frozen.json` (`pnpm contract:record`). No sign-in file conflicts.

## Next steps, in this order

1. Join this branch, `-tof1-s07-e` and the first half. `-s07-e` began at `00164761ed`, before the review of S06aa changed 4201 in place: **every local database that has the older 4201 is made again** (`erp_test`, `erp_multi_*`, `erp_moved_*`, and `erp_dev` where it was migrated). The reading `second/s09a/changes.md`, section 4, names the files where those branches meet.
2. In `autobuild/plan.json`: the branch and the commit trailer of the session that goes on, then the script in `second/s09a/changes.md`, section 5; it cuts S09a in two and weakens no check. Copy the briefs `second/s09a/TOF1S09a.md` and `TOF1S09ab.md` to `autobuild/steps/`, and change the few sentences of S08a, S09b and S10 that section 5 names. If S07a to S08b are done by then, their place in the order no longer matters.
3. `node autobuild/ab.mjs takeover --lean`; mark S07a to S08b `done` in `autobuild/state.json` (no command does it for steps built elsewhere); `replan`, `resume`. `replan` refuses while a step is issued.
4. S06aa, S06b and S07a still owe the whole run on GitHub that the plan asks for after S07a (`autobuild/reports/TOF1B-whole-runs.md`, form in `second/NOTES.md`). S10 looks for commits titled exactly `<step>: review`.
5. **S09a** (platform 5998, reserved on the board; 5997 is taken twice): `billing_state` starts from the body in 5990, `meter_note` from 0670; one function for the member, the menu and the jobs; `signup.start` and `signup.verify` for an offer without an end; both points of the first half about `signup.terms` (`second/NOTES.md`). Needs TUI26's first part and the first half, not S07 or S08.
6. **S09ab**, after S07 and S08: open pages learn that the kinds changed, amounts and kinds on an offer without an end, and both refusals `not_yet` in `packages/server-admin/src/procedures/trials.ts` go.
7. **S09b** (platform 4203) and **S09c** wait for TOF2's S09 in `main`. **S10** is the acceptance, with the one Fable review of this half (permissions and money).

**S09a, S09ab and S09b go into `main` together** (decided by chain E on 1 January 2027): between S09a and S09ab staff must not be able to publish an offer without an end, and the signup page names a next offer that only S09b lets a company take. Before that release: `docs/HUMAN_TODO.md` item 7.TOF1-2.

## What others wait for

- **TOF3:** its S03 needs S09a's reviewed commit (5998, `signup.start` and `verify`); S09ab holds up only its last browser walk. Its migration 4240 adds `price_id` to `trial_offers`: the test "every column of the table is fixed or free" in `packages/db/test/platform/offer-fixed.test.ts` then asks for a decision about that column.
- **S08a** needs S06b: signatures and refusals are in the closing block of `autobuild/reports/TOF1S06b.md`.

## Decisions held here

- **An offer with a card never allows more people than the seats it sells** (orders 1398 and 1410, TOF1-F1; default until the owner answers): `second/s09a/seats.md`. At the signup in S09a, at save, publish and reoffer in S09ab. The part of S09a is built, that of S09ab is not. Offers without a card are not touched.
- A published version never changes: the trigger of 4202 holds it in the database, one test per column. The only exception is the exact repair of limits of 5984.
- The date to shut is cleared by a trigger on `tenant_billing` when an offer is taken, as 5985 does; reviewed and kept.
- The order of locks is the header of `4201_offers.sql`; the drawings from the code are in the reviews of S06aa and S06b. S09b is held to it.
- Two additions of the S09a brief are ours and were not confirmed by anybody: the meter's triggers may also watch `trial_offer_id`, only if a new test is red; and new words for what is left out of an offer without an end.
- `provision_tenant` and `billing_clock_save` can still lock each other out in a rare case; PostgreSQL ends one of the two and it is asked for again. It is older than this track and on the keeper's list.

## Deploy lines so far

- S06aa and S06b: `pnpm db:migrate` (platform 4201, 4202; additive) before the new servers. No new variable, no start-up check.
- Between 4202 and the new server staff make no draft and change no offer's content: such a save fails and writes nothing. After the release they load the offers page anew.
- While a release runs, an old server does not take the lock of a family before provisioning; what `signup.status` and the payment events repeat covers a call that failed then.
- For S10: a sentence of `docs/ARCHITECTURE.md` about offers is out of date; `autobuild/reports/TOF1S06b.review.md` names it.

## Seen on the way

Part 2 of the six test parts failed once in two of four gates, each time on other tests of `packages/server-admin` (`templates.test.ts`, `record-type-moves/store.test.ts`; 5-second limits), and passed on the repeat. No change here touches them.
