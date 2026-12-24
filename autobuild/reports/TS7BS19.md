STATUS: DONE

TS7BS19, documents of track TS7B. All five files of the precondition exist. Only documents changed: docs/ARCHITECTURE.md, RUNBOOK.md, HOWTO.md, HUMAN_TODO.md, THREAT_MODEL.md, BUILD_REPORT.md and three lines at the end of DECISIONS.md. `.env.example` needed no comment. (`autobuild/state.json` was already changed before this step.)

## Done when

1. Names. The commands, options, variables, files and log lines of the new lines were compared with the code (tools/regions/set.mjs, tools/deploy/region-env.mjs, ci.yml, targets.json, tools/standby, tools/db/databases.mjs, packages/db/src/region*.ts, packages/server/src/regions, routes/health.ts, adapters/hosting.ts, the migrations 3110 to 3114). `pnpm db:create` and `pnpm db:versions --gate` appear only as "comes with track TS6B". RUNBOOK, HUMAN_TODO, ARCHITECTURE and BUILD_REPORT (also HOWTO and THREAT_MODEL) say that North America is closed until TS6B and TS6C have landed. No line holds a password, key or secret value. No new line links to autobuild/specs/TS7B-JOIN.md.
2. `git diff --numstat $(git merge-base HEAD origin/main) -- <the six documents>`:
   ARCHITECTURE 56/1, BUILD_REPORT 49/0, HOWTO 87/0, HUMAN_TODO 11/0, RUNBOOK 79/0, THREAT_MODEL 39/0 (added/removed). The one removed line is TS7BS06's `signup` row.
3. `node tools/checks/runbook.mjs`: "runbook ok: docs/RUNBOOK.md has 8 sections". `node tools/verify.mjs --only check`: "check ok: ... selftest", exit 0. `node tools/checks/report.mjs`: "report: ok".
   Before the change report.mjs failed: no rows for `standby`, `rehearse:standby` (TS7A), `regions-guard`, `regions-signup`, and `kpi:k1:selftest` expected `fail`. On `origin/main` it fails too (`kpi:k1`, `kpi:k1:selftest`). The four rows are in the new section; for the self-test a row with the recorded reading was added above the old `pass` row.

Also run: `pnpm test` over the 34 test files that name one of these documents: 28 passed, 6 skipped (live), 597 tests passed, 11 skipped. The full `pnpm verify` was not run (documents only; TS7BS18 measured it at 1,864 s, the brief says the reviewer needs none).

Reuse (rule 14): no search, documents only.

## For the trunk

- UI: the radio group of regions on the signup page is still deferred; autobuild/UI_DEFERRED.md has its line (TS7B, TS7BS06 part).
- TS7E takes away `withCrossRegion` (and the control plane's provisioning into another region).
- There is no North American customer portal.
- Other tracks, seen on the way, not changed: docs/ARCHITECTURE.md says `retryAfterOfBusy` in one line of an older track, the function is `retryAfterOf` since TS7A; `platform.database_credentials` is copied to the standby and names the old primaries after a switch (track TS7C).
- docs/BUILD_REPORT.md now has two rows `kpi:k1:selftest` in one table; the suite's recorded reading in docs/acceptance/suites.json is still the `fail` of 23 December, and its 300 s timeout is below the 413 s TS7BS18 measured.

Deviations:
- The documents name `TS7B-F4` beside `TS7B-F2` and `TS7B-F3` as a condition of opening North America: `OPENING_WAITS_FOR` holds it (DECISIONS).
- The added row for `kpi:k1:selftest` (DECISIONS).
- docs/HOWTO.md "Add an open webhook route" needed no addition; the two-region test notes stand under "Loop over tenants or databases in client code".
- RUNBOOK "Open the North American region" also names the email provider's keys, the files bucket's variable names and the sealed `migrator` credential, beyond the brief's list.

Skipped: none (no live check in this step).

For docs: none
For HUMAN_TODO: none
For THREAT_MODEL: none
