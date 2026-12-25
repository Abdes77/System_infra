# TIMPL1S07: Acceptance and documents

## Outcome

The track is measured, its documents say what was built and what was not checked, and the message to the chain session is ready.

Track TIMPL1 builds the shelf of learned import profiles: a workspace offers how the columns of a file
map to fields, staff publish it as a profile that names no workspace, and any workspace may then read
it. The platform tables are shared between workspaces, so **nothing of one workspace's data may reach
another through them**. Nothing calls the functions until a later track (TIMPL). `docs/design/part-40-changes.md`
is "the design"; decisions L3 to L9 are its section 6.

## Read

- `autobuild/SPEC.md`; the reports of TIMPL1S01 to S06; the commits of this track with `git log --first-parent --no-merges --stat 305157db..HEAD` (a plain diff from there also shows what merges of `main` brought). The orchestrator merged `main` at 21abb65dc before this step; TIMPK is in it.
- Never read these whole; search the anchor, read around it: `docs/BUILD_REPORT.md` (`^## Final build, track TADF`: the form); `docs/ARCHITECTURE.md` (`^### Platform tables`, `^### Narrow functions`, `^## 2. `, `^## 13. `); `docs/RUNBOOK.md` (`^## Tenant limits`: the form); `docs/THREAT_MODEL.md` (`TIMPL1`); `docs/KPI_LOG.md` (its last lines).
- `autobuild/CHAIN_C.md`, differences 5, 8 and 9.

## Measure (one after the other, never two at once)

1. `pnpm test packages/server/test/intake/learned/format.test.ts packages/server-admin/test/intake-profiles/publish-check.test.ts`: report line `KIMP54:` with the counts.
2. `K4_STEP=TIMPL1S07 pnpm kpi:k4 --gate` (up to 10 minutes, in the background): the migration goes on under load. Report line `K4:` with the reading; it must name `4030_intake_profiles.sql`, `4031_intake_profiles_fix.sql` and `4032_intake_profile_offers_profile_idx.sql` as held and applied. Before it, one at a time: `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate`, because the merge of `main` came after the readings of S06.
3. `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed`. On a shallow clone the first fails with "no merge commit holds": run `git fetch -q --unshallow origin` first.
4. `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing: report line `Deleted files: none`.
5. After the documents, last, in the background: `mkdir -p .tmp/timpl1 && nohup sh -c 'pnpm accept:run --only verify,check:selftest --strict; echo "exit $?"' > .tmp/timpl1/accept-1.log 2>&1 &` (wait as below).
   Its limit for `verify` is 1,000 s, which this machine often exceeds:
   - `verify` passes: it is the full run. `cp .tmp/verify/vitest.json .tmp/timpl1/TIMPL1S07-verify.json`, nothing more to run.
   - `verify` ran out of time (`timedOut: true` in `docs/acceptance/suites.json`): keep the log, rebuild the test database of **this container only** (`node --input-type=module -e "import { psql } from './tools/db/lib.mjs'; psql('drop database if exists erp_test with (force)')" && pnpm db:setup && pnpm db:migrate --target test`)
     and run the same command once more into `accept-2.log`. Out of time again: run the plain full verify below to its end. If it exits 0, write the report line `Verify over the limit: <s> s, no test failed before the limit` (or name each test the two logs show as failed) and a decision line that names "difference 5".
   - a test failed: `STATUS: BLOCKED`, with its name. Never raise the limit, never edit `suites.json` by hand.
   If the result of a suite in `docs/acceptance/suites.json` changed, change that one cell in the suites table of `docs/BUILD_REPORT.md` too.

## Documents (add sections and lines; change nothing another track wrote)

| File | What |
| --- | --- |
| `docs/ARCHITECTURE.md` | two rows in the table of "Platform tables"; the four functions in "Narrow functions"; in section 2, `server` may import `intake`; at the end `## The shelf of learned import profiles (track TIMPL1)`: the format (`learnedBodySchema`, `readLearnedBody`, `headerIssue`, `unfamiliarHeaders`), the tables, who may do what (`intake.profiles`, `staff.intakeProfiles.*`), withdrawing and the lock, the limits (50 open offers, 1,000 in all, 200 remembered withdrawals), the code `invisible`, leaving and restoring, what TIMPL has to call and when |
| `docs/RUNBOOK.md` | at the end `## Review an offered profile (track TIMPL1)`: find offers, read one, what `confirmHeaders` means and when not to confirm (a name of a person, a customer, a product), `staff.intakeProfiles.publish`, joining a profile and `replace`, `staff.intakeProfiles.reject` with its four reasons, `staff.intakeProfiles.retire`, what happens when a workspace withdraws. The name of a profile is the name of the system, **never a customer** |
| `docs/BUILD_REPORT.md` | at the end `## Final build, track TIMPL1` in the form of TADF: steps with **the models that really ran** (from the `state.json` and the commits, not from the plan), commands with results, the table of KIMP54, K1, K2, K4, the line `Deploy: three additive platform migrations (4030, 4031, 4032), no variable` (4032 builds its index outside a transaction), `Not verified` (no offer from a real plan, no screen), what stays open, and one line that starts with `Screens owed:`: Staff: offered and published profiles: review with unfamiliar words marked; publish, reject, rename, retire (`staff.intakeProfiles.offers`, `.offer`, `.publish`, `.reject`, `.list`, `.get`, `.rename`, `.retire`). Add **no** row to `autobuild/UI_DEFERRED.md` (board order 79 of 23 December 2026): the chain session places the screen |
| `docs/KPI_LOG.md` | one row `TIMPL1S07` for KIMP54 by hand; the K4 row is written by its command |
| `docs/DECISIONS.md` | the default decisions of the spec if a step left one out; the models (the owner's rule of 22 December 2026 replaced the spec's table: S01 and S05 sonnet at medium, every review opus at high). One line of the orchestrator's: "a step that failed once ran its second attempt on Opus at high, not on sonnet (owner's rule of 22 December 2026, over `autobuild/ORCHESTRATOR.md`), and 'the strongest model' there means Opus at high in this run: no Fable"; offers are not in the tenant export |

Write only what the code does: open it for every sentence. Plain words, no praise.

## Report lines

`KIMP54:`, `K4:`, `Deploy: three additive platform migrations (4030, 4031, 4032), no variable`, `Deleted files: none`, `Screens owed:` (as in the build report), and `For the chain session:` with the "ready" message on that line: the steps, the readings, the `Deploy:` text, the deleted-files reading, what is not verified, the screen owed, the Fable review owed for S06, that TIMPK is in `main`, and that
this session has no hourly check-in (the permission system refused a new one).

## Do not change

- `packages/intake` (another track's work): no change and no stand-in of it. If something is
  missing or wrong there, report `STATUS: BLOCKED` with the exact name.
- Frozen contract files (`packages/*/test/contract/**`, `docs/contracts/**`). No frozen clause changes in
  this track; if one seems needed, stop and report `STATUS: BLOCKED`.
- The plan, the briefs, `autobuild/steps/` and every build tool.
- Any code, test, check or configuration: all of it is protected in this step. A fault you find is `STATUS: BLOCKED` with its place.

## Working on this machine

- `pg_ctlcluster 16 main start` first (safe to repeat). **The full run is step 5 of "Measure"; the plain command below is only
  for the case that the acceptance run ran out of time twice.** `Verify: exit 0` is written in both cases.
- Your gate, printed: `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPL1S07').checks)console.log(c.cmd||c)"`.
  First run `node autobuild/steps/timpl1-checks.mjs static` (typecheck, lint and check side by side) and your own test files. Never two test runs at once: they share one database.
- Only when the acceptance run ran out of time twice, the plain full run in the background (17 to 30 minutes):
  `mkdir -p .tmp/timpl1 && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpl1/TIMPL1S07.log 2>&1 &`, and wait with
  `timeout 240 sh -c 'until tail -n 1 .tmp/timpl1/TIMPL1S07.log | grep -q "^exit "; do sleep 5; done'`, repeated. Right after it ends, before any other verify command (it empties
  the folder): `cp .tmp/verify/vitest.json .tmp/timpl1/TIMPL1S07-verify.json`. The gate reads that copy **and** the log. Report line: `Verify: exit 0`, alone on its line; also `Verify time: <s> s`.
  **Any change of code after the run began needs a new full run**, a comment or a format too: the gate compares the files' times with it. The report and `docs/` may still change.
- A failing test outside your work: run its file alone. If it passes, run the full verify again and note it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never skip, retry, loosen or raise a limit.
- A report line this brief names is **one line that starts at column 0** with the given words and goes on after the colon: no list sign, no bold, no line break; for example `Attack cases changed: none`.
- Decisions: lines at the end of `docs/DECISIONS.md` under `## Final build, track TIMPL1` (make the heading if it is not there), each `- TIMPL1S07: ...`. Change no line of another track.
- No commit, no push. Under `autobuild/` write only your report and the file this brief names.

## For the reviewer

- You changed no code: do **not** run the full verify; the builder's run stands. Run the step's own checks (the gate, printed as above) and say so.
- You changed code, or a test: run the full verify as above when you are done, keep its log and JSON under the same names (they replace the builder's), and write `Verify after the review: <result>, <s> s` in your report. The gate fails without it.
- Confirm that `git status --porcelain autobuild/steps autobuild/plan.json` prints nothing. List changed frozen files (none expected).

## Done when

- `node autobuild/steps/timpl1-checks.mjs docs` and `node autobuild/steps/timpl1-checks.mjs accepted TIMPL1S07` pass.
- KIMP54 and K4 are at target and logged; the two `--reviewed` checks pass.
- No file was deleted and `packages/intake` is as the track found it.
- Typecheck, lint and check pass; the report has every line above and `Verify: exit 0`.
