# TOF3: hand-over

Chain E builds the whole track on `claude/final-build-tof3-e` (taken over from chain F's plan, `abf9c8081d`).
In the branch: TOF1's joined head (`8033539902`, S09a and S09ab among it, with main `13f5841fd8`), TOF2 with S10 (`220ef94c2b`, its review still open).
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
| S07, the mail and the change at Stripe (`4246`) | built, **its independent review runs** (`autobuild/reports/TOF3S07.md`) | S06 |
| S08, its pages | being built beside that review | S07 |
| S09, what the database answers after a cancelled plan (`4247`, `6190`) | **done**, reviewed (`autobuild/reports/TOF3S09.review.md`), joined as `4f455e4cd7` | |
| S10, taking the offer and the mails | being built on a second machine, on `claude/final-build-tof1-s09-e`, with its own review; joined here | S09 |
| S11 | waits | S08, S10 |
| S12 | waits | all |

- **The whole run over S01 to S05 is green:** GitHub run 53176813684, every job, at `cd6b2c4bf8`. Owed next: one over S06 and its neighbours, with S09b of TOF1 (joined after that run, with migration `4248`).
- **What S03b builds beyond its brief:** every later payment page takes the place again before it is made; a page for staff of the places held comes with S02 or S05. The chain session has the rest by message.
- **Local databases:** `4201`, `4240` and `4242` were changed in place: drop `erp_test`, `erp_multi_*`, `erp_moved_*`, `erp_tpl_*` and run `pnpm db:setup` after a pull.
- **Release:** S09a, S09ab and S09b of TOF1 go into `main` together, and with them what of TOF3 stands on them. `4240`, `4242`, `4243` and `4244` go out only together with the server of S03b.
- **The join of 1 January 2027, 17:00 UTC, was tested here:** types, lint and `pnpm check` exit 0; billing, signup, offers, contracts, isolation, `packages/db`, staff pages and staff server: 18,064 passed. Five were red in the long runs for time (`offer-state.test.ts` four times over 5 s, `ended-debt.test.ts` waiting for a test lock); alone both files pass, twice. The repair of `offer-state.test.ts` comes with TOF1S09b.
- **Numbers:** `4245` S06, `4246` S07, `4247` and `6190` to `6199` S09, `4248` the join with TOF1S09b (goes out with `4242`), `4249` to `4259` free.
- **Main:** `b752dd3993` (TOF1's second half, TWS1's repairs with `6009` to `6011`) is joined, and `2558d6a973` (two test files of keeper 73). Databases: `6009` before `6190`; `4245`, `5998` were changed in place, so make the local databases anew.
- **Owed:** one whole GitHub run over S06, S07, S09 and the joins; its number goes into the reports of S06, S07 and S09 (`Whole run:`).
