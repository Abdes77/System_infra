# Track TPO1: rules for the track session

What the briefs do not say, because it is yours to decide and not a builder's. It adds to `autobuild/ORCHESTRATOR.md` and `autobuild/CHAIN_C.md`.

## When a check runs out of time

The timeouts of `kpi:k1` and `kpi:k2` (1,800 s), `pnpm verify` (7,200 s; a full run took 3,339 to 3,773 s here) and the browser suite (3,600 s) in `autobuild/plan.json` only stop a hang. No limit is raised, no test left out.

1. **A check ended by its timeout, with no failed case in its log**: rebuild the local test database and run the gate once more, with nothing else on the machine (`autobuild/CHAIN_C.md`, difference 5). Never `block` for time alone.
2. **A second timeout**: run that command yourself to its end. It has to exit 0 and to have covered everything: for K1 every table, procedure and job, for K2 every cell. Then close the step with a line in `docs/DECISIONS.md`
   that gives the seconds.
3. **A failed case is never closed this way**, however late it came.
4. **A reading over a suite's own limit** (`tools/accept/suites.json`: K1 240 s, K2 100 s, `test:e2e` 2,400 s, `verify` 1,000 s) is reported as over it, in `docs/KPI_LOG.md` and to the chain session, also when the check passed. It is not "the suite passes".

## Other points

- **After each merge of `main`** set `BEFORE` in `autobuild/steps/tpo1-e2e.mjs` to the number of browser tests `main` lists (`E2E_RESET_DONE=1 npx playwright test --list`), or tests could vanish unseen.
- **Should the browser suite come near its 2,400 s** (2,180 s with 216 tests on `main` 1a94b9df1 on 25 December; with at most 50, 30 and 40 s for S15, S16 and S17 about 2,300 s, so 100 s are left, less than the 200 s by which two containers differ), these are faster without dropping an assertion, and belong to other tracks, so ask them: `e2e/org-units.spec.ts` and
  `e2e/a11y/org-units.spec.ts` on the workspace `basic` (150.7 s, TUI02); `e2e/email-settings.spec.ts` and its scan with `email.domains` seeded in `gallery` (up to 120 s); `e2e/a11y/scan.ts` waiting for animations to end in place of 500 ms a scan.
- One builder at a time: `ab.mjs` holds one step, and each full `pnpm verify` needs the machine to itself.
- **TPO1S19b changes nothing.** When it ends `STATUS: BLOCKED`, the wrong change goes back to an agent on Opus at high that repairs it with a test, and a reviewer on Opus at high who saw neither reads that diff before TPO1S20 starts. No second reading on Fable (orders 871, 874, 877).
- Fable review: TPO1S18 alone, once, over the whole branch, before the merge (orders 871, 874, 877; TPO1S01 and TPO1S03 were read on Fable before that). S01b, S06b, S07, S10, S11 and S14 are reviewed on Opus at high; what they were to look at on Fable stands in the questions Q1 to Q10 of TPO1S18. Above 70 % of the week's use TPO1S18 is reviewed on Opus at high too, with a line in `autobuild/FABLE_OWED.md`.
- **TPO1-F3** (the notice to more than 200 administrators) comes from `main`: chain F's "repairs 21". Merge `main` before TPO1S08c when it is there. If it is not, TPO1S08c leaves out its cases marked (F3) and names them under `Open points:`; TPO1S18 adds them, so `main` with that repair is merged before TPO1S18 at the latest.
- When a brief names a gap and stops (a missing seam, a wrong price, a finding of a measure), open the step that owns the file again; do not let the measuring step patch it.
- **The test database grows** with every full run (28 MB fresh, 498 MB after a day) and slows it. Between two steps, with no test running: `dropdb erp_test`, `pnpm db:setup`; the next test run fills it.
- **Changing the plan between two steps**: `ab.mjs pause` before the last gate of a step, the gate, the change, `validate`, `replan`, `resume`.
- A review that changed code and ran no full verify is covered by the full run of the next step's builder; its report has to name the review's change when that run is red there.
- `BEFORE` in `autobuild/steps/tpo1-e2e.mjs` is 216, the count for `main` 1a94b9df1.
