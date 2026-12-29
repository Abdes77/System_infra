# TIMPFBS04: review

No changes needed.

## Checked by reading

- `releaseForAttach` (`packages/server/src/kept-files/attach.ts`): one `update` with every condition of the brief (kind, person, `clean`, `scanned_at < now()`, not deleted, no record, never detached), bound to `tx.tenantId`, answering the rows changed. It writes no audit row or event itself, as the brief leaves that to the caller.
- `takeBack`: the whole condition stands in the update, `created_at > scanned_at` included. The sign was held against every statement in `packages/*/src` that writes `created_at` or `scanned_at` of a file: `scanUpload`, the sweep's `scan_timed_out` and `scan_lost`, `attachStart` and `scanKept`. None gives a hand upload a `created_at` after its scan, and a print output keeps `scanned_at` null. No statement there sets `record_id` back to null, so a file a record once held is never taken back. No row changed: the change is rolled back, no audit row, no event. No person: throws, also for an empty list.
- `storageLeft` (`packages/server/src/kept-files/storage.ts`): the exported key, a cache of its own that also replaces one in `ctx`, the sum as the brief states it, a throw for two workspaces before anything is read. `add` of 0 or less follows `used + add - 1 < limit` of `quotaRefusal`.
- Security: no name or bytes in audit rows, events or errors; tenant and person in every statement on files.
- Tests: the real record store, API, print outputs, scan job and sweep are used. The one mock wraps `commitChange` and calls the real one, only to hold a transaction open. The claim/`takeBack` and release/`dropKept` pairs prove by `pg_blocking_pids` that the second call waits, in both orders. The release that began before the verdict asserts that it saw `clean` with a later `scanned_at`. The "stays as it is" cases have a control file that does go back. No test is skipped or weakened.
- Scope: the four owned files, the step's report, `autobuild/kpi.json` and one added line in `docs/DECISIONS.md`. The commit also holds the orchestrator's `autobuild/state.json`. No frozen contract file changed. No copied file, so no `THIRD_PARTY.md` row is due; no new dependency.

## Commands run in this review

- `node autobuild/steps/timpfb-checks.mjs`: `cases green all` (197 tests), `built`, `frozen`, `scope`, `tests` on both files (43 tests), `verified TIMPFBS04`, and `report TIMPFBS04` with the four labels: each ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. Typecheck took 0.4 s and lint 4.2 s, so they mostly answered from their cache.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks (2701 cases, 0 failed), the same reading as in the step's report.
- No full verify was run: nothing under `packages/` changed in this review, and the brief says not to in that case. `.tmp/verify-TIMPFBS04.log` starts with `start 1797926792` and ends in `exit 0`.
- The builder's nine single-fault controls were not repeated.
