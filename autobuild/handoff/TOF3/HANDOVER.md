# TOF3: hand-over

Chain E builds the whole track on `claude/final-build-tof3-e` (taken over from chain F's plan, `abf9c8081d`).
In the branch: TOF1's joined head (`aa184cb60e`, with main `954aa3f539`), TOF2 (`f0c9d979a7`).
Plan: `autobuild/plan.json`, briefs `autobuild/steps/TOF3S*.md`, state `autobuild/state.json`.

| Step | State | Waits for |
| --- | --- | --- |
| S01 | **done**, reviewed (`autobuild/reports/TOF3S01.md`) | |
| S02 | waits | TOF1S08 (the page of offers with versions) |
| S03a, the database (`4242`) | **done**, reviewed | goes out only together with S03b |
| S03b, the server and KOF5 | being built on `cfbb567d4c` (`4243`, `4244`: as many unpaid places as one person and one address may hold; `billing/places.ts`), local branch `tof3-s03b-local` | the commit "TOF1S09a: review" before it is joined |
| S04a, the database (`4240`) | **done**, reviewed | goes out only after `4202` |
| S04b, the signup | **done**, reviewed with a second look | |
| S04c, staff's save with a price | built with TOF2's `433c27913c`, in review; local branch `tof3-s04c-local` until then | |
| S05 to S08 | wait | S02, S04b; the whole of TOF1 and TOF2 |
| S09 to S11 | wait | the second part of TUI26 (S04b) and TOF1's `5998`; the numbers 6190 to 6199 are given |
| S12 | waits | all |

- **Owed:** one whole run over S01, S03a and S04a on GitHub, through the one draft pull request of this branch (order 1031). `running.test.ts` once more when `5998` is in the branch.
- **What S03b builds beyond its brief:** every later payment page takes the place again before it is made; a page for staff of the places held comes with S02 or S05. The chain session has the rest by message.
- **Local databases:** `4201`, `4240` and `4242` were changed in place: drop `erp_test`, `erp_multi_*`, `erp_moved_*`, `erp_tpl_*` and run `pnpm db:setup` after a pull.
