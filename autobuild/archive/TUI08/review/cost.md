I read files only and ran no tests. Paths are under /home/user/System_infra. Estimates are marked as such.

**1. MUST: the step gate accepts a red `pnpm verify`.**
- Where: `autobuild/plan.json` lines 137, 226, 319, 415, 513, 611, 712, 809, 909, 1016, 1115, 1220, 1322, 1428, 1534, 1649. Also lines 15-20 of briefs S01 to S16.
- Evidence: the check passes on `Verify: exit 1, time limits under load only` and on `Verify: exit 1, known reds of the baseline`. In both cases tests failed.
- `CHAIN_C.md:54-61` and `COORDINATION.md:241-246` require the line `Verify: exit 0`. `CHAIN_C.md:41-44` allows a time-only close "with every test passing" and says "a step with a failing test is never closed this way". The precedent T09F (`docs/DECISIONS.md:7047`) is one re-run, then BLOCKED.
- The second form even admits a failed duration assertion (`files.test.ts`).
- Correction: the check accepts only `^Verify: exit 0`. Get the baseline reds repaired first (finding 2).

**2. MUST: the acceptance retries until green, and BLOCKED is a likely outcome.**
- Where: `autobuild/steps/TUI08S17.md:46` ("three full runs at most") and `:51`.
- Evidence: `COORDINATION.md:304-305` says "a finding for the keeper, never a retry until green". `facts/baseline.md:10-14` has two files passing only 2 of 3 even alone, and the full run had 4 failures. If the two are independent, a run passes both about 44 % of the time before load is counted.
- Three runs take up to 156 minutes. The problem is known today but only bites at step 17 of 18. `PLANNING.md` section 12 forbids a brief that makes "blocked" the expected outcome.
- Correction: before S01, hand the four baseline files to the keeper, or add a first step that repairs them by "Allowed repairs" in `docs/HOWTO.md` ("Keep pnpm verify under its limit"). In S17, cut "three full runs" to the precedent's single noted re-run.

**3. MUST: side-by-side building is planned, but neither the tooling nor the commands support it.**
- Where: `autobuild/SPEC.md:222-228` and line 5 of every brief.
- Evidence: `ORCHESTRATOR.md` ("What you never do") says "Run two build agents at once". `PLANNING.md:113` says steps run one after another.
- SPEC relies on `flock`, but `flock` occurs 0 times in `plan.json` and `ab.mjs`. The literal verify command at line 13 of each brief has none either. A gate in one worktree would therefore run database tests or `test:e2e` during another worktree's verify. `tools/e2e/reset.mjs` frees the ports and drops `erp_e2e`.
- SPEC:228 also says app tests "run beside anything". The baseline went red on time limits with agents only reading beside it, and verify already uses 3 test workers plus a lane on 4 CPUs.
- Correction: state that steps run one at a time and drop the pairs. Otherwise put `flock` into every database, verify and browser command of `plan.json` and the gate notes, and allow nothing beside a verify.

**4. MUST: four steps run on a dearer model than the table gives.**
- Where: `plan.json:675` (S07), `:1179` (S12), `:1284` (S13), `:1386` (S14), all opus/high.
- Evidence: each works in one app, from a written spec, with its test file and cases named. That is Sonnet at medium (`COORDINATION.md:377`), and line 406 sends such a plan back.
- Their decisions are already fixed in the briefs: `nextStepOf` with four outcomes (S14:54), the exact payload and refusals (S13:52-56), the display condition and call (S12:55), the fields and rules (S07:54-59). The `why` texts cite importance, not an open decision. Opus reviews each one anyway.
- S03 (`:287`) and S04 (`:383`) are also one package each. S04 can stand as the exemplar (`PLANNING.md` section 5, point 3).
- Correction: S07, S12, S13 and S14 to sonnet/medium, with opus/high after one failure. For S03, either the same or name the decision left open (for example `texts` "and so on", S03:57).

**5. MUST: the 58 s customer browser budget rests on a set-up that cannot work as written.**
- Where: `autobuild/steps/TUI08S16.md:52-53`, `SPEC.md:186-198`.
- Evidence: S16 wants one workspace with a paid subscription, and its features set by `setFeatureOverride` "before the first page load, so nothing waits 30 s".
- The existing way to get a paid workspace (`e2e/nonpayment.spec.ts`, `seats.spec.ts`) is signup and "Pay", which ends on the loaded workspace page. The server caches the tenant runtime for 30 s (`packages/server/src/middleware/runtime.ts:14`; `e2e/db.ts`, comment on `setFeatureOverride`).
- The fallback `page.route` (SPEC:201) does not help, because the server itself gates `preview` and `change` on `billing.self_service`.
- The table has a sign-in row for staff but none for the customer. The last K5 reading for signup to workspace was 6.11 s.
- Correction: S16 signs up onto a fixture plan that already contains `billing.self_service` and `settings.module`, with its price from the stand-in's `POST /mock/prices`. Add a "customer workspace" row to the table.

**6. MUST: `test:e2e` has no baseline in this container, and the first full run is in S17.**
- Where: `facts/baseline.md` (verify only), `SPEC.md:184`, `TUI08S17.md:45`.
- Evidence: 2,103.1 s is from 22 December. Verify took 3,119 s here, against 1,300 to 1,560 s in `DECISIONS.md:7047`. If the browser suite slows by only 15 %, it passes 2,400 s without one new test.
- Correction: run `pnpm accept:run --only test:e2e --strict` alone once before S01 and record it in `baseline.md`. Run it again after S10.

**7. MUST: the KPI limits are raised in disguise.**
- Where: `plan.json:1764-1773`.
- Evidence: S17 runs `pnpm kpi:k1`, `k2` and `k6 --gate` directly, with 900, 600 and 900 s. `tools/accept/suites.json` limits them to 240, 100 and 220 s. K1 last took 235.4 s, and S01 adds a tenant procedure to it.
- An overrun would show as a pass. The precedent T14KS07a (`DECISIONS.md:6466`) uses `--gate` only after `accept:run` stopped on time, and records the suite as not met.
- Correction: `pnpm accept:run --only kpi:k1,kpi:k2,kpi:k6 --strict`, with the T14KS07a fallback written out. S17 also reports verify against its 1,000 s limit as missed when it is over.

**8. SHOULD: S17 is two jobs, and it changes the tree after its proof.**
- Where: `TUI08S17.md:34, 45, 47`.
- Evidence: the pictures come sixth, after the verify, and add `tools/pictures/tui08.mjs`. The "true exit 0" is therefore not of the final tree.
- Ten screens by about four states by two widths, plus `ar-XB`, is about 90 images for an Opus agent to "look at each one". The verify, the likeliest failure, comes after about 55 minutes of suites.
- Correction: move the script and pictures to a Sonnet/medium step before S17. In S17, run the verify first.

**9. SHOULD: the briefs do not say what the reviewer runs.**
- Where: the gate note of S01 to S16.
- Evidence: reviewer rule 4 in `RULES.md` has the reviewer run the verify command before finishing. That could mean up to 16 more runs of 20 to 52 minutes. If a reviewer repairs code and does not run it, the `Verify:` line describes an older tree and no check notices.
- Correction: add the T09F rule. A reviewer who changed code runs the full verify and writes the line in the review report, and a check looks for it. One who changed nothing does not repeat it.

**10. SHOULD: the first staff browser run comes after five steps have copied the pattern.**
- Where: `TUI08S04.md:68`, `TUI08S10.md:40`.
- Evidence: drawer, focus, table at 390 px and page head all come from S04's `page-parts.tsx`, tested only in happy-dom. S05, S06, S08 and S09 may not edit that file. A layout or accessibility fault there surfaces at S10 on six pages.
- Correction: S04 writes `scanEverywhere` and the policies part of `plans-billing.spec.ts` (9 s plus the 6 s sign-in, already budgeted). S10 extends it.

**11. SHOULD: S10 and S16 give no test timeout and no way to measure per screen.**
- Where: `TUI08S10.md:52, 60`, `TUI08S16.md:52, 61`.
- Evidence: Playwright's default is 30 s per test (`checks.md:51`), but S10 is one test of up to 62 s. The brief says only "no limit raised", so the builder has to guess. The list reporter prints one time per test, so the table of seconds per screen has no source.
- Correction: name the value (`test.setTimeout(120_000)`, as existing specs do) and have the test print the seconds of each `test.step`.

**12. SHOULD: the budget holds only with one scanned state per page, and the briefs do not say so.**
- Where: `SPEC.md:186-200`.
- Evidence (estimate): `connections.spec.ts` makes 8 readings in 10.7 to 10.9 s with its flow, so one `scanEverywhere` costs about 4 to 5 s. Plans (10 s) fits two scans only if the edit is nearly free. Module settings (12 s) and signup (16 s, two scans plus making the offer and opening the workspace) have no margin. "Scans" gives no number.
- Correction: write the exact count and state per row, and skip states `plans.spec.ts` already scans at desktop width.

**13. SHOULD: S16 hides a second step.**
- Where: `TUI08S16.md:42`, `SPEC.md:170`.
- Evidence: besides the browser tests, it moves entries into three server procedure files, creates page files under `apps/client/src/screens/`, and takes routes out of `router.tsx`, if TUI01 is in main. That is a different risk class, on pages already reviewed.
- Correction: make it a conditional step of its own before S16, or leave it to TUI01's closing, which SPEC:170 already allows.

**14. SHOULD: S10's "twice in a row without a reset" cannot be done.**
- Where: `TUI08S10.md:59`.
- Evidence: every `pnpm test:e2e` drops and rebuilds `erp_e2e` (`playwright.config.ts:10-12`, `tools/e2e/reset.mjs`). The second run proves nothing about name clashes and costs a full browser run.
- Correction: "passes once, alone; every made name uses `unique()`".

**15. SHOULD: the reading lists of the last steps are too long.**
- Where: `TUI08S17.md:28` ("the reports of TUI08S01 to S16"), `TUI08S18.md:21` ("the reports of all steps"), `TUI08S16.md:36-37` (six reports plus `git log origin/main`).
- Evidence: `COORDINATION.md:418-423` gives an agent only what its step needs and leaves long reading to Sonnet. S17 needs only a few lines of each report but pays for all of them on every turn, on Opus.
- Correction: give each build report a fixed closing block (`Verify:`, `Browser time added:`, states with test names, deviations), and have S16 to S18 `grep` that block.
