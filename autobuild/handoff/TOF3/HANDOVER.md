# TOF3: hand-over

Chain E builds the whole track on `claude/final-build-tof3-e` (taken over from chain F's plan, `abf9c8081d`).
In the branch: TOF1S06aa (`fcc87d3c56`), TOF1's first half with main (`2e3bafa953`), TOF2 (`f0c9d979a7`).
Plan: `autobuild/plan.json`, briefs `autobuild/steps/TOF3S*.md`, state `autobuild/state.json`.

| Step | State | Waits for |
| --- | --- | --- |
| S01 | **done**, reviewed (`autobuild/reports/TOF3S01.md`) | |
| S02 | waits | TOF1S08 (the page of offers with versions) |
| S03a, the database (`4242`) | **done**, reviewed | goes out only together with S03b |
| S03b, the server and KOF5 | waits | TOF1S09a (the part with `signup.ts`) |
| S04a, the database (`4240`) | built; its gate and its review run | |
| S04b, the server and staff's save | next | the reviewed TOF1S06b (`procedures/trials.ts`) |
| S05 to S08 | wait | S02, S04b; the whole of TOF1 and TOF2 |
| S09 to S11 | wait | the second part of TUI26 (S04b) and TOF1's `5998`; the numbers 6190 to 6199 are given |
| S12 | waits | all |

- **Owed:** one whole run over S01, S03a and S04a on GitHub, through the one draft pull request of this branch (order 1031). `running.test.ts` once more when `5998` is in the branch.
- **When TOF1S06b comes in:** name `price_id` in `packages/db/test/platform/offer-fixed.test.ts`, and see whether its trigger (`4202`) makes `trial_offers_price_guard` shorter.
- **TOF1 S07** (`1d9d4475fa`) conflicts with main in permission, inbox and import code: its own session joins them first.
- **What S03b builds beyond its brief:** every later payment page takes the place again before it is made; a page for staff of the places held comes with S02 or S05. The chain session has the rest by message.
- **Local databases:** `4201`, `4240` and `4242` were changed in place: drop `erp_test`, `erp_multi_*`, `erp_moved_*`, `erp_tpl_*` and run `pnpm db:setup` after a pull.
