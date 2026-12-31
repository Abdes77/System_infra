# Review: sign-up judges the plan as checkout does, migration 5986 (commit 64b849cfc)

No frozen contract file was changed.

## Found and repaired
1. **Serious: the rate limit was the tell.** It counted only when a code was asked about a plan that is not public. Now `signup.start` counts every call before anything is looked up: 60 a minute per user, 20 of them with an offer code, whatever plan is named. Above either limit there is one answer, `signup/too_many_tries`, with a text on the form and at the code step (en, ar-XB). A signup without a code counts for the 60 only: an offer by address is looked up for the caller's own proven address alone, so nobody is marked as claiming one.
2. **Medium: `signup.start` without a code had no limit at all** (`app.<domain>` has no tenant limit). The 60 a minute above is that limit.
3. **Medium: `signup_plan_by_offer` answered for ended, expired and used-up offers.** Now only while the offer is valid (state, time, uses, plan, address), by the chain's condition. This turns round one expectation in two tests; reason in `docs/DECISIONS.md`. Effect: somebody who started with a code and whose offer ends before the payment page or the trial's code is refused. Who paid is never judged. 5986 was edited in place; `erp_test`, `erp_dev` and `erp_e2e` did not have it.
4. **Test gap:** no database case had a wrong code beside a good one of the same plan. `plan_by_offer` answering any code stayed green. Case added, now red.
5. **Untrue texts corrected:** HUMAN_TODO 1.TUI08-6 promised an alert for every double payment. With another workspace address there are two workspaces, two subscriptions and no alert (run and seen). 1.TUI08-7 said "once more". DECISIONS called the store of the limit shared; it is the memory of each server process.

## The questions
- **Second function:** needed. `signup.verify` and `signup.status` know no code, and the signup row the server reads does not carry its offer. Without it the page would have to send the code again (contract change) or the row carry the offer (frozen test). Callers: `assertSignupSale` from `signup.verify` and from `createCheckout`, always with a row whose user was compared with the session. A stranger's id gets the 404 of an unknown id and the function is not called; taking the user check out turns the new case red.
- **Time**, 240 tries each with a wrong code, median: hidden 14.5 ms, retired 14.6, unknown 14.0, public 39.1 (public really starts a signup). Above the limit 8.1 to 10.5 ms for all four. Order of answers over 25 tries: hidden, retired and unknown the same; public 20 starts, then the same limit answer.
- **Price:** a new page always has the price of now; asking again expires the old one. A page already open stays payable at the price it shows, also after a new price or a retirement. Now written down.
- **Alert:** made by the staff tick every 5 minutes, not by visitors; one open per state, closes by itself.
- **Old server, new database:** the change is additive (read). **New server before 5986** (simulated): public plans work, also with a code; any other plan key gives a 500 and leaves nothing. In the RUNBOOK.

## Run
- 34 faults planted (16 SQL, 18 TypeScript): 33 red, the other one is finding 4 and is red now.
- All isolation files with signup, billing, fleet and platform database tests on `erp_rev_pl`: 4393 of 4394; the one failure was a 5 s limit in `reports.test.ts`, which passed alone (5 of 5).
- `signup-offer` component tests 81 of 81; typecheck and `pnpm check` pass; biome on the changed files.
- KPI billing from a temporary copy: KB2 pointed at `erp_rev_pl`, no reading written. KB1 30.4 s, KB2 491 of 491, KB3 176 notices without a fault: targets met.
- Browser with a faked API, 1440 and 390 px, en and ar-XB: the refusals of the form and the limit at the code step; no axe finding, no overflow.

## Not run
- `pnpm kpi:k1 --gate` (names `erp_test` in its code), `pnpm verify` and the e2e suites (shared databases).

## Open, not changed
- `billing.checkout` of an existing workspace still uses a price up to five minutes old; the signup no longer does.
- The limits are per server process and per user; several processes or many accounts raise them.
