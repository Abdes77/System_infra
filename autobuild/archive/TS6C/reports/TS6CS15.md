STATUS: DONE

# TS6CS15: documents of track TS6C

Documents only, added lines. No code, test or tool changed. Attempt 2 rewrote this report only (the gate refused attempt 1 for its form).

## Done when

- `node autobuild/steps/ts6c-checks.mjs docs`: `ts6c-checks docs : ok` (run again in attempt 2).
- `node tools/checks/report.mjs`: `report: ok` (run again in attempt 2). In attempt 1 it first failed on the suite rows of `docs/BUILD_REPORT.md` (the acceptance run of TS6CS14b added readings); nine rows were added.
- `node tools/verify.mjs --only check`: `verify: ok in 69.7 s`, exit 0 (run in attempt 1, after the last change to any document).

Shared documents: six changed and two read, listed below

- `docs/ARCHITECTURE.md`: three rows in the table of narrow functions; one sentence after the pools paragraph of "Which database, and the hosting check"; new section "Worker, copies and capacity over the registry (track TS6C)" after that one; one added sentence at the end of 20.7 and of 20.8.
- `docs/RUNBOOK.md`: one line in "Rotate DATABASE_SECRET_KEYS"; new sections "A dedicated database is asleep", "Switch sleeping on or off", "Open a closed shared database to new tenants again", "The nightly copy over the registry".
- `docs/HOWTO.md`: "Register a database and its credentials": the roles `dispatch` and `backup`, and that the "Until TS6C" sentence no longer holds.
- `docs/HUMAN_TODO.md`: "Several databases: copies and sleep (track TS6C)", TS6C-1 and TS6C-2.
- `docs/BUILD_REPORT.md`: "Final build, track TS6C"; nine rows at the top of the Suites table (older rows unchanged).
- `docs/DECISIONS.md`: one line.
- `docs/KPI_LOG.md` and `.env.example`: read, not changed; what they say of this track agrees with the code.

For the chain session: the deploy line, screens, Fable owed, a line for TS7B and one finding, listed below

- Deploy: variables a process needs to start: none; start-up checks: none; migrations: platform 3020 to 3023 (no later ones of this track).
- Screens for `autobuild/UI_DEFERRED.md`: none.
- Fable owed: none (the independent reviews in TS6CS13.review.md, TS6CmergeMain.review.md and TS6CmergeMain2.review.md name Claude Fable 5.2).
- For track TS7B: jobs and the nightly copy reach a database only the registry knows. This is proven by the `registry-added:` cases in `packages/jobs/test/registry-databases.test.ts` (jobs of the client and staff worker) and by `registry-copies:` in `tools/backup/test/registry.test.ts`; both are there, so TS7B can take TS6C's reason out of `tools/regions/set.mjs`. That file is not in this branch.
- For `autobuild/FINDINGS.md`, from TS6CS14b and not added there yet: `- 2026-12-24 (track TS6C, finding TS6C-14b-1): packages/server/test/sso/entry.test.ts, "OpenID Connect: the code is mailed only once the answer has been sent", red in 1 of 3 full runs, passes alone.`

Rule 14: nothing generic in this step

Decided: the one `TS6CS15` line at the end of `docs/DECISIONS.md`: the two features that keep a database awake are named by feature key and job; a schedule wakes a database only where a tenant has its feature; the registry copies have a RUNBOOK section of their own.

Deviations:

- The brief names `schedules.calendars`; in the code it is the job `schedule.calendars.sync` of the feature `schedule.calendars`, and the documents say that.
- The brief's sentence on the 5 s of a pushed-out pool stands after the paragraph, not inside its line (added lines only).
- Read in the code and not tried, and marked so where the documents say it: a standby keeping a database awake; the sealed credentials after a switch to the standby. The runbook sections were not followed by hand against a local worker (left to the reviewer).

Skipped: none
