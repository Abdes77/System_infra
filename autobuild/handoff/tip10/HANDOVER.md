# Hand-over of track TIP10

Begun by chain F on `claude/final-build-tip10`; now chain C, branch `claude/final-build-tip10-c`. `autobuild/state.json` says how far the
steps are and `node autobuild/ab.mjs start` gives the next action; this file holds only what they do not say.

- 25 December 2026, 03:45 UTC: the corrected ten-step plan is applied (`autobuild/PLAN_REVIEW.md`, five rounds) and TIP1's KPI
  runner is in the tree unchanged (commit 61163375c of `claude/final-build-tip1`).
- 25 December 2026, 20:00 UTC: S01 to S05 and S09 done and reviewed, briefs corrected (round 8 of `PLAN_REVIEW.md`); `main` (cf5644d00) merged between S03 and S04 (conflict only in
  `docs/DECISIONS.md`, both sides kept). Then `main` (44bf6a0d1, with TAS3) merged after S09. Next: S10. What S03 cannot read is listed in `autobuild/reports/TIP10S03.review.md`.
- **29 December 2026: chain C carries the track on** on the copy `claude/final-build-tip10-c` (session `session_01Mqro95h5DyKhWk1rccZrkk`, check-in at
  minute 56). Nothing waits for 31 December or for chain F any more, and chain F's branch is not written to.
  - S10 is reviewed and closed (7 of 10). Then `main` (4117a9995) was merged: four conflicts, both sides kept, and the two text corrections of the earlier
    merge's reader made. Next: S07, S06, S08, the closing (`autobuild/CHAIN_C.md`, difference 6: no pull request, one message to the chain session).
  - **30 December 2026, 05:10 UTC.** S07 is built and reviewed (commit a0ec9b4e9, `reports/TIP10S07.review.md`), S06 is built and reviewed too, in a worktree: its two
    patches are `autobuild/wip/tip10/s06.patch` and `s06-review.patch` (apply after S07 is closed: the first for the gate of the build, the second for the gate of
    the review; then delete the folder). Neither step is gated: five whole local runs were red in tests of `main` only (finding TIP10-V1), all repaired in bundle 12
    (pull request 304). Take `main` when it holds 304, then ONE whole run on the content of S07, S06 and S08 together, then the gates one after the other.
    `ab.mjs next` deletes the review report of a step when it issues the review: keep a copy and put it back.
  - **30 December 2026, 05:30 UTC.** `main` e7da8fba1 is joined and the keeper's 15 finished test-only repairs of bundle 12 are cherry-picked (the files are the
    same as there; DECISIONS lines left to the bundle, except the contract record). S06, its review and the documents of S08 stand on that head in a side worktree
    (typecheck, lint, check green); one whole local run covers all three steps, S08's documents are in review. After a green run: the gates in order.
    When bundle 12 lands and conflicts in `tools/test/count-baseline.json`: take main's, then write our tests in anew.
  - **30 December 2026, 07:00 UTC.** The whole run is green (exit 0, 153,013 tests). The gate of S07's build refused twice, and rightly by its rule: the keeper's test
    repairs had been cherry-picked and lie under protected paths. `main` b7b7de539, which holds them, was then merged, but the step had been issued anew with
    the old files put back. The ten files were compared (byte for byte `main`'s) and the step was issued afresh with `ab.mjs takeover --lean` by the same session, so
    that the guard holds the tree with `main` in it. No guard file was edited. Lesson: never cherry-pick under a protected path while a step is open; merge `main`.
  - **30 December 2026, 07:45 UTC.** S07 and S06 are closed (9 of 10). S08 is issued and built: documents and report are in the tree, its gate waits for `main` with the
    cut of the first load (bundle 13, pull request 312): K6 reads 350.03 kB, `main` b7b7de539 alone 350.01, limit 350; the reader adds 0. After 312: merge `main`
    (the step may stay open, a merge is allowed), `K6_STEP=TIP10S08 pnpm kpi:k6 --gate` and KIP10 anew, fill `K6-FILL` and `VERIFY-FILL` in `reports/TIP10S08.md`, gate (it
    runs the whole browser suite, 40 minutes), then `wip/tip10/s08-review.patch` with its report for the gate of the review.
  - **30 December 2026, 09:00 UTC.** `main` 5656e4d24 (bundle 13) is joined and one whole run on that content is green (exit 0, 162,719 tests, 4,928 s); K6 340.62 kB,
    KIP10 met. `main` moved TUI08's run files (`autobuild/plan.json` and three more, the same paths as ours) to `archive/TUI08/`; git follows that as a rename and puts ours
    over them, in a merge and in the gate's own reading. Both were put back and S08 was issued afresh (`takeover --lean`, as for S07). In every merge of `main`
    until the closing: `autobuild/archive` must equal `main`'s, and our four files must still be there.
  - A builder starts its full `pnpm verify` detached in a worktree of its commit and ends; the session waits for it and writes `Verify: exit <n>`.
  - `main` has another track's `autobuild/plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md`; here ours are kept. After ours went to the archive, take
    main's back (`git checkout origin/main -- <the four>`), so that the reading of deleted files prints nothing.
  - At the closing: `tools/test/count-baseline.json` gets the track's tests from the last full run, and the case of `F-07-headers.test.ts` that the track renamed (`apps/portal/vercel.json still has microphone=() ...`) is replaced there.
- To change the plan between two steps: `ab.mjs pause <reason>` before the gate that closes a step, the gate, edit, `ab.mjs replan`,
  `ab.mjs resume`, `ab.mjs next`.
- **TAS3** is in `main` and joined: the client sends camera and microphone `(self)`; `docs/THREAT_MODEL.md` says it.
- `hardening.md`, `s02-hardening.md`, `camera-security.md`, `reader-packages.md`: the readings the plan rests on.
- A slow `pnpm verify`: rebuild `erp_test` between two steps with no test running (drop, `pnpm db:setup`, `pnpm db:migrate`).
- This folder is deleted when the track closes.
