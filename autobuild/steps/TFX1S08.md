# TFX1S08 · Documents: the track's section in the build report, decisions, owed reviews, waiting rules

## Outcome

The documents say what track TFX1 repaired, what it measured, where it departed from its spec and
which reviews are owed, in added lines only, so the pull request and the next builders can rely on
them. This step runs last even when a repair step blocked: write from the reports that exist, and
say plainly which step blocked or did not run.

**1. `docs/BUILD_REPORT.md`:** the section `## Final build, track TFX1` at the very end, in the
shape of the section `## Final build, track TSEC1`:

- one paragraph: which tests were flaky and where they were seen (`autobuild/SPEC.md`, "The
  tests"), that each is repaired by its cause, reproduced on the old code first, without a longer
  timeout, a sleep, a retry or a skip; that `units.test.ts` keeps its 30 s limit and all its cases;
  and whether anything visible in the app changed (only if a product bug was repaired: name it);
- the step table `| Step | Title | Status |`, TFX1S01a, TFX1S01b, TFX1S01c and TFX1S02 to TFX1S08
  (in the order of `autobuild/plan.json`), titles from `autobuild/plan.json`, with one sentence that
  TFX1S01 blocked on :88 alone and was replaced by TFX1S01a and TFX1S01b
  (`autobuild/reports/TFX1S01.md`), and one that TFX1S01c applied the fix TFX1S01a's third review
  had parked (`autobuild/failed/TFX1S01a.review3.patch`), status from the reports (`done`, or `blocked` or `not run` with one
  sentence why; this step is `done`);
- a table `| Test | Cause | Repair | 20 runs in a row under load |`, one row per test:
  `e2e/blocks-board.spec.ts` (:68 and :88; when TFX1S01b says `Reproduced 88: no`, the :88 row says
  "not reproduced, not verified" with its run counts), `e2e/builder-page.spec.ts` (both draft-store
  repairs, TFX1S01a's and TFX1S01c's), `e2e/crm.spec.ts` (:81; when TFX1S01b says
  `Reproduced crm81: no`, "not reproduced, not verified" with its run counts), `ping.test.ts`,
  `units.test.ts` (with its duration before and after), `isolation-probe.test.ts`, `leak.test.ts`,
  `cron.test.ts`, and the suite row of `kpi:jobs` (`report.mjs`); the last column from the summary
  lines in `.tmp/tfx1-accept-*.log` (`cat .tmp/tfx1-accept-*.log`), or "not run" when a file is missing;
- a table `| Command | Result |` from the `Readings` of `autobuild/reports/TFX1S07.md` and the
  acceptance logs (verify, the browser suite with its count, the proofs, K1, K2, the report check),
  each with exit code and date;
- a paragraph that starts `Not verified` (from TFX1S07's report; it names :88 and crm :81 when they
  were not reproduced);
- a paragraph that starts `Left to the chain session`: every item under "For the chain session"
  in the reports of TFX1S01, TFX1S01a, TFX1S01b, TFX1S01c and TFX1S02 to TFX1S07; that the `autobuild/FINDINGS.md` lines of these tests can
  be marked repaired (by the chain session, not here); "run `node tools/checks/report.mjs` in every
  docs step"; and what TFX1S07 found about TK4 and `e2e/blocks-actions.spec.ts:61`.

In your tables the first cell is never a bare suite, KPI or requirement id (`verify`, `test:e2e`,
`kpi:jobs`, `K1`, `R1`): write the command or the words in full. The report check takes the first
row that starts with such an id.

**2. `docs/DECISIONS.md`:** at the very end, one line per departure from the spec, each starting
`- TFX1S08:`: the real paths are `tools/checks/report.mjs` (the spec says `tools/accept/report.mjs`)
and `packages/db/test/isolation-probe.test.ts`; `report.mjs` exited 1, not 0, and QFX1.3 was settled
by adding the missing `kpi:jobs` row (the checker was right and is unchanged); the plan has eight
steps where the spec's outline has three (the three server tests got steps, ping and units were
split, acceptance and documents are separate), and TFX1S01 ran at high effort (replaced by replan with TFX1S01a and TFX1S01b; TFX1S01b's own
line records the corrected reproduction requirement for :88); a later replan added TFX1S01c (the fix
TFX1S01a's third review parked only because a step check read `git status`) and gave TFX1S01b
`e2e/crm.spec.ts:81`, which is not in the spec's list of tests.

**3. `autobuild/FABLE_OWED.md`:** this is the build's one list of owed Fable reviews; add rows at
the end of its table, in its shape (`| Track | Step | What Fable was to do | Commits / where |`):
`| TFX1 | TFX1S03 | … |` and `| TFX1 | TFX1S05 | … |` (the independent reviews of the units repair and
of the isolation-probe and leak repairs, done on Opus at high), plus a row for any other TFX1 step (TFX1S01a, TFX1S01b, TFX1S01c, TFX1S02 and TFX1S04 included)
whose diff changed product code in tenant isolation, sign-in or permissions (`packages/db/src`,
`packages/permissions/src`, sign-in code); the builder store and board code of TFX1S01a, TFX1S01b
and TFX1S01c are none of these; the last cell names the commits
(`git log --oneline --grep '^TFX1S03'`). This file is named here on purpose: it is the one file
under `autobuild/` besides your report that this step writes.

**4. `e2e/README.md`:** only if `autobuild/reports/TFX1S01a.md`, `TFX1S01b.md` or `TFX1S01c.md`
has the line `Generalises: yes`:
one added rule line per such cause in the list at the top, in the voice of the lines already there,
ending with `(track TFX1)`.

**5. `docs/ARCHITECTURE.md`:** one added line at the end of the section that describes the code
concerned, only if TFX1S01a, TFX1S01b, TFX1S01c or TFX1S02 to TFX1S05 changed product code (`packages/*/src`), saying what changed
and why, ending with `(track TFX1)`; otherwise nothing.

Rule 14 of `autobuild/RULES.md` does not come into play: no code is written.

## Read

- `autobuild/SPEC.md`; `autobuild/plan.json` (titles)
- `autobuild/reports/TFX1S01.md` (blocked first attempt), `TFX1S01a.md`, `TFX1S01b.md`, `TFX1S01c.md`, `TFX1S02.md`
  to `TFX1S07.md` and the `.review.md` files that exist
- `.tmp/tfx1-accept-*.log`
- `docs/BUILD_REPORT.md` from the line `## Final build, track TSEC1` to its end (the shape)
- `autobuild/FABLE_OWED.md`; `e2e/README.md` lines 1 to 20; the last 5 lines of `docs/DECISIONS.md`

## Owns

- `docs/BUILD_REPORT.md` (the new section at the end only), `docs/DECISIONS.md` (lines at the end),
  `autobuild/FABLE_OWED.md` (rows at the end), `e2e/README.md` (added lines),
  `docs/ARCHITECTURE.md` (one added line, if any)

## Do not change

- Everything under `packages/`, `apps/`, `templates/`, `tools/`; the test files under `e2e/`;
  `docs/acceptance/**`; `docs/HUMAN_TODO.md`; `autobuild/FINDINGS.md` (the chain session marks
  it); any line other tracks wrote in a shared document.

## Interfaces

- Consumes: the reports of TFX1S01, TFX1S01a, TFX1S01b, TFX1S01c and TFX1S02 to TFX1S07 and the acceptance logs.
- Provides: the section the track's pull request is written from.

## Done when

- `pnpm verify` exits 0.
- The last `## ` heading of `docs/BUILD_REPORT.md` is `## Final build, track TFX1`, and the section
  names `TFX1S07`, the eight test files, `kpi:jobs`, "20 runs in a row", `Not verified` and
  `Left to the chain session` (the plan's check).
- The `- TFX1S08:` lines of `docs/DECISIONS.md` name `tools/checks/report.mjs`,
  `packages/db/test/isolation-probe.test.ts`, the exit code and `kpi:jobs`.
- `autobuild/FABLE_OWED.md` has the rows `| TFX1 | TFX1S03 |` and `| TFX1 | TFX1S05 |`.
- `e2e/README.md` has an added line containing `TFX1` if TFX1S01a's, TFX1S01b's or TFX1S01c's report says `Generalises: yes`.
- `git diff --numstat HEAD` shows 0 removed lines in every file you changed;
  `node autobuild/steps/tfx1-proof.mjs owned TFX1S08` exits 0.
- `node tools/checks/report.mjs`, `node tools/checks/report.mjs --extras` and
  `node tools/checks/findings.mjs --report` exit 0.

## Out of scope

- Any repair or new measurement; `autobuild/FINDINGS.md`; the pull request (the track session's).
