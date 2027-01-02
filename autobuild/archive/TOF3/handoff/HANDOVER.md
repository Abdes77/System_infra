# TOF3: hand-over

**In `main` since 2 January 2027 as `e6064ba9b2` (pull request 384, run 53262022159 green in every job). What follows is how it stood before.**

Chain E builds the whole track on `claude/final-build-tof3-e` (taken over from chain F's plan, `abf9c8081d`).
In the branch: S01 to S10, all reviewed, and the newest `main` as named below.
Plan: `autobuild/plan.json`, briefs `autobuild/steps/TOF3S*.md`, state `autobuild/state.json`.

| Step | State | Waits for |
| --- | --- | --- |
| S01 | **done**, reviewed (`autobuild/reports/TOF3S01.md`) | |
| S02 | **done**, reviewed | |
| S03a, the database (`4242`) | **done**, reviewed | goes out only together with S03b |
| S03b, the server and KOF5 | **done**, reviewed; the count of the places of a day was added after the first review and had a second look, which repaired one fault | |
| S04a, the database (`4240`) | **done**, reviewed | goes out only after `4202` |
| S04b, the signup | **done**, reviewed with a second look | |
| S04c, staff's save with a price | **done**, reviewed | |
| S05 | **done**, reviewed (`autobuild/reports/TOF3S05.review.md`) | |
| S06, another price for one company (`4245`) | **done**, reviewed with a second look (`autobuild/reports/TOF3S06.review.md`) | the whole of TOF1 and TOF2 |
| S07, the mail and the change at Stripe (`4246`) | **done**, reviewed with a second look (`autobuild/reports/TOF3S07.review.md`) | S06 |
| S08, its pages (`4249`) | **done**, reviewed (`autobuild/reports/TOF3S08.review.md`) | S07 |
| S09, what the database answers after a cancelled plan (`4247`, `6190`) | **done**, reviewed (`autobuild/reports/TOF3S09.review.md`), joined as `4f455e4cd7` | |
| S10, taking the offer and the mails | **done**, reviewed (`autobuild/reports/TOF3S10.review.md`), joined as `714945b2c4`; only together with S09 | S09 |
| S11, its pages, migration `6191`, the browser test | **done**, reviewed (`autobuild/reports/TOF3S11.review.md`), joined as `97dc2ff80b` | S08, S10 |
| S12 | documents, proofs, K4 to K6 and the required review of the whole diff are done (`autobuild/reports/TOF3S12.md`, `TOF3S12.review.md`); the closing run on GitHub and the archive are left | S11 |

- **The whole run over S01 to S05 is green:** GitHub run 53176813684, every job, at `cd6b2c4bf8`. Owed next: one over S06 and its neighbours, with S09b of TOF1 (joined after that run, with migration `4248`).
- **What S03b builds beyond its brief:** every later payment page takes the place again before it is made; a page for staff of the places held comes with S02 or S05. The chain session has the rest by message.
- **Local databases:** `4201`, `4240` and `4242` were changed in place: drop `erp_test`, `erp_multi_*`, `erp_moved_*`, `erp_tpl_*` and run `pnpm db:setup` after a pull.
- **Release:** S09a, S09ab and S09b of TOF1 go into `main` together, and with them what of TOF3 stands on them. `4240`, `4242`, `4243` and `4244` go out only together with the server of S03b.
- **The join of 1 January 2027, 17:00 UTC, was tested here:** types, lint and `pnpm check` exit 0; billing, signup, offers, contracts, isolation, `packages/db`, staff pages and staff server: 18,064 passed. Five were red in the long runs for time (`offer-state.test.ts` four times over 5 s, `ended-debt.test.ts` waiting for a test lock); alone both files pass, twice. The repair of `offer-state.test.ts` comes with TOF1S09b.
- **Numbers:** `4245` S06, `4246` S07, `4247` and `6190` to `6199` S09, `4248` the join with TOF1S09b (goes out with `4242`), `4249` S08, `4250` to `4259` free, `6191` S11, `6192` (platform and tenant) TOF3JIT; `6193` to `6199` free.
- **Main:** `95b113c9f6` (bundle 28, T12I's first part, keepers 71 to 75) is joined, and TOF1's closing documents (`c9d1d37d39`). `6009` runs before `6190`; `4245`, `4246`, `4249`, `5998` and `6190` were changed in place, so make the local databases anew.
- **Release:** S09 and S10 go into `main` only together. No plan names an offer that follows until the servers and pages of S11 are out.
- **The join of S06 to S10** was read by itself (`autobuild/reports/TOF3join.review.md`), and the text of the contract (`TOF3contract.review.md`, with four small wordings for the next change of that file).
- **The whole run over S06 to S10:** GitHub run 53243831312 at `289b6a5557`: every job green but one test in `tests (6)`, a case of `offer-after-plan.test.ts` that took 5.003 s of its 5. It is nine cases since `a6f7758181`. The cause is mended by `6192` (`autobuild/reports/TOF3JIT.md`): the databases no longer compile the servers' statements. **Owed:** a run with every job green over S06 to S12 at the end; its number goes into the reports of S06, S07, S08, S09 and S12 (`Whole run:`).
