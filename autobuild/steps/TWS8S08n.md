# TWS8S08n · Acceptance and the documents

## Outcome

The track is measured on its final code and written down so that TWS2, TWS3, TWS10 and TWS17 can build on it without asking.

## Needs

S01a to S07; main and TWS1's finished head merged in by the track session before this step starts.

## Read

- autobuild/SPEC.md; the reports of all steps; autobuild/handoff/TWS8/DIFFERENCES.md; docs/README.md; autobuild/CHAIN.md, the closing of a track; `git show 213ab6694f:autobuild/steps/TWS1S13b.md` as the model of the documents

## Existing code first

Extend what is there: "Websites (track TWS1)" in docs/ARCHITECTURE.md if TWS1 has written it, the door's part in docs/HOWTO.md. No new document.

## Owns

- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/RUNBOOK.md, docs/DECISIONS.md (end), docs/KPI_LOG.md and autobuild/kpi.json (through the commands), docs/SETTINGS.md (through `pnpm settings:docs`), autobuild/SPEC.md (names only)

## Do not change

packages, apps, tools, e2e, autobuild/UI_DEFERRED.md: a fault goes into the report, and the track session decides on a repair step.

## Interfaces

1. **Readings** on the final code: KWS8, K1, K2, K4 (migrations 4510 and what followed), and the size of the site's script. K1 and K2 on a pruned database with the number of tenants before and after.
2. **docs/HOWTO.md**: "Take something from a stranger and make a lead of it" (`storeEntry` in one change with `claimCommand`; hold and `releaseEntry`, `recordSiteOutcome` first; `closeEntry` and its codes; the order of the locks; what belongs in no audit row), "Bind the websites to a record type". **docs/ARCHITECTURE.md**: the form's road from the page to the lead, the states of an entry, who is told, what is removed when. **docs/RUNBOOK.md**: switching `sites.forms` on (what must be on before, `SITES_SIGNING_KEY`), an entry that waits (each `error_code`, what to do), a flood. **docs/BUILD_REPORT.md**: what people notice.
3. **The screens that are owed** stand in the report under `Screens owed:`, as DIFFERENCES.md, "The screen", names them (page, blocks, settings, the panel at the lead, what is registered and what is not), for the track that places them. No row goes into autobuild/UI_DEFERRED.md (RULES.md, rule 17).
4. The report has `Frozen:`, `E2E gate:`, `Deploy:` (migrations 4510 …, the order: migrate, then the apps; `sites.forms` stays off), `Deleted files:`, `For the chain session:` (what TWS2, TWS3, TWS10, TWS17, T12I and TBLK5 must know). A target that is missed only by its time is written as "missed on time", never as a pass.

## Done when

- Every reading is in docs/KPI_LOG.md with its command; `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, `node tools/checks/report.mjs --extras` and `node tools/checks/owner-docs.mjs` exit 0.
- Each name, path and command in the new text was looked up in the code, not taken from a brief.

## For the reviewer

You did not see the work and try to break it. Read the new text against the code and follow each recipe as if you were the next track. Take every requirement of the SPEC, Q45.802 to Q45.811, and name the test that proves it; what has none is a finding. Are the readings of the final commit? Run the step's tests, follow each new function to ALL its callers, and list what you ran and what you only read. You never run a whole verify (order 1007). If you change anything outside autobuild/ and docs/, say so in the first lines of your review report.

## Proving it

- **A refused command.** When a permission check refuses a command, stop: do not make the same change with another tool, in smaller parts or by a script. Report what was refused in your report under 'Refused:' and end; the track session decides. Edit source files with the edit tool from the start.
- `pg_ctlcluster 16 main start` before any database command. Your own experiments use the database `erp_test`, never `erp_dev`. Fixtures are made-up people and companies under `.example.test`; nothing is sent to a real address, nothing goes online, nothing is bought, nobody is asked anything. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation and permission files.
- **Side by side** (4 CPUs, at most two heavy things at once): typecheck or lint beside a small group of server tests. A timed run, a browser run and the package tests run alone.
- **This step has a whole verify, and you do not run it** (about 65 to 85 minutes). Between build and gate the track session runs `autobuild/handoff/TWS8/verify-run.sh S08`, which builds erp_test anew, runs `pnpm verify` and writes `autobuild/handoff/TWS8/verify-S08.txt` with the hash of the code before and after. The gate asks `verify-check.sh S08`: exit 0 on exactly the code that lies there. So: everything above is green first, nothing in packages, apps, tools, templates, e2e or docs/contracts changes after you ended, and you write no result of a verify into the report. autobuild/ and the rest of docs/ may still change. A red run comes back to you with the test and its output. **For the reviewer:** a change of code makes the result void; say so in the first line of the review, the track session then runs it again.
- Red now and then and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts, the row-version test of server-admin, prune-test-tenants.test.ts at 120 s, packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts "50 tables of 500 columns", inbox/ai/kpi.test.ts KINB9 (name the line: 215 is time, 166 a missing answer). Run such a file alone on a pruned database and write both results. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS8S08n: `. The report (autobuild/reports/TWS8S08n.md) begins with `STATUS: DONE` or `STATUS: BLOCKED` and has `Used:` (which existing code or installed package each thing rests on), `Deviations:`, `Refused:` ("none" when nothing was), `Other tracks' files:` (each line you added in a file of TWS1, TWS7 or TWS18) and `For the chain session:`.
- **The repository is public.** A way past a limit that is still open never goes into a file, a test name or a commit message, the report included: write `One point for the track session, told in the final message` and tell it there.
- Do not commit or push; the gate does that. Stop every server you started. Take every mutation out again.
- You write the documents while the track session runs the verify: only docs/ (without docs/contracts) and autobuild/ change in this step, so its result stays good.

## Out of scope

The merge, the lane and the deployment: the track session's. No code.

## Changed on 2 January 2027 (order 1574)

- A green GitHub run on exactly the code that closes this step stands in place of the whole verify: the closing gate asks `autobuild/handoff/TWS8/run-check.sh`. What this brief says above of verify-run.sh and verify-check.sh no longer holds. The track session pushes, starts and names the run; nobody else does.
