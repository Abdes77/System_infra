STATUS: DONE, adapted: the readings are taken and written; the target of the track is missed

# TVSP2S08 · Acceptance

30 December 2026. The brief asks for three whole local verifies, split and legacy. Adapted by the chain (orders 995 and 1031, about 147,000 tests): GitHub's run takes the place of the whole local verify. Ran here: merge of main (13d894911, 18e051dd6, 79c123d8e), the repairs below, K1, K2, their self-test, the six tests under load.

## Readings

- **KVSP1, whole local runs of 29 and 30 December:** 5,691 s before and 5,912 s after the small repairs. Missed, over the 1,000 s limit. Neither was green; the reasons are in `TVSP2-local-time.md`, "Failures of the two runs". A third was not taken.
- GitHub: pull request 196, run 52597663229, eight shards 6,176 s together, slowest 1,020 s, `static` 326 s, all green; main's run before it, 52593042882, 8,366 s and 1,285 s. Main at 261b64f3a, run 52600950213: the tests alone 5,307 s, 571 to 863 s a shard; as whole jobs, the figure to compare with the others, 5,967 s and at most 969 s.
- GitHub on this branch: see "Not proven".
- test:split and test:legacy: **not measured.** They take hours here, and GitHub's shards cover neither. Nothing says that they pass today. Last readings: split 1,787 s of 960 s, no failure (24 December, 84,079 tests); legacy 204 s of 250 s (TVSP2S07).
- KVSP2: 3,338 files, 146,898 tests, 89 skipped; no name of main's baseline is missing (a run that only collects). The results of the second whole run against the baseline of its tree: none missing, one file and 7 tests failed.
- kpi:k1: 284.8 s of 240 s, missed | log .tmp/tvsp2/s08-k1.log; chain A's session looks after it. 0 leaks, 4,643 cases, tables 157 of 157, procedures 354 of 354, jobs 79 of 79.
- kpi:k1:selftest: 582.4 s of 300 s, missed | log .tmp/tvsp2/s08-k1-self.log. Green without a fault, red for each planted leak.
- kpi:k2: 92.5 s of 100 s, met. 24,545 of 24,545.
- KVSP3, one after the other:

under-load: packages/records/test/scope-index-review/implies.test.ts "over 4,000 generated rules: every admitted record holds a candidate id": 20/20 passed, max 2083 ms, median 1519 ms
under-load: packages/server/test/request-path/request-path.test.ts "with unsafeDbEnv('superuser') the server entry refuses to start": 20/20 passed, max 10100 ms, median 6565 ms
under-load: tools/tenant-restore/test/cli.test.ts "capture needs the fake source; sweep removes nothing young": 20/20 passed, max 2887 ms, median 2384 ms
under-load: packages/server/test/request-path/request-path.test.ts "a locked tenant answers 402 on every procedure except those marked lockExempt (part 1)": 20/20 passed, max 2800 ms, median 2084 ms
under-load: packages/server/test/feed/memory.test.ts "1000 polls with nothing new cost 0 tenant statements": 20/20 passed, max 8174 ms, median 3415 ms
under-load: packages/server/test/ai-eval/builder.test.ts "plays every step of the script, so no case passes on a part of what it shows: builder.page-company-list": 20/20 passed, max 792 ms, median 525 ms

A reviewer's small test runs stood beside some of these from about 02:13 to 02:35 UTC: tests 3 to 5, and the start of 6. All met their limits, so none was taken again. K1, K2 and the self-test were over before.

## Short numbers looked for in a whole answer

`procedures/number-pattern-access.test.ts` looked for `2019` and once met the id `…b72019f6…`. It now looks in the answer without whole UUIDs and without the digits after a second (`withoutChance`, `packages/server/test/without-ids.ts`, 19 cases of its own). A date stays, also one answered as a time. Planted in the product, one at a time, and taken out again: the number in another value of `records.get`, the date as a time there, the date in the CSV, and hiding that forgets `autoNumber`: red each time. A random id and a fraction holding `2019`: green.

How the others were searched: every `includes` and `match` of a text that holds a UUID was watched while about 390 test files ran (isolation, permissions, security, procedures, portal, sharing, CSV, assistant, totals).

- **Repaired the same way** (four or five digits), each red with a planted value: `isolation/inbox` (43861, 94517), `isolation/record-storage` (61237), `inbox/ai/lead-scope` (4417), `portal/writes` (88002), `procedures/records` (60000).
- **Left, five digits:** `records/test/guard/guard.test.ts` (50000, a few ids).
- **Left, six digits,** about one id in a million: `isolation/audit-log`, `isolation/staff`, `procedures/records` (987654), `records-merge`, `workflows`, `workflows/ai-step`, `csv/csv`, `assistant/hidden-rules`, `ai/ai`, `api-keys/attacks`, `portal/records`, `offline/replay`, `finance/registrations`, `background/totals-check`, `server-admin/record-storage`.
- **No chance in it:** `intake/sources/notion-harden` (its ids are fixed).

## Other changes

- `shard-durations.mjs` took a run without one of its eight shards (87.5 % of the files, limit 80 %), against what it promised. The limit is 95 %; `shards.test.ts` leaves out each shard of the real list in turn, and both cases fail with the old limit. Found by the independent review.
- New test files of main: 50 looked at; the ones that need one came with an undo block. None was added.
- Main's version of `door/rules.test.ts` and of the clock in `revenue/deletion.test.ts`; our removal of events left on signups before 1993 stays.

Searched for existing code: nothing here is generic.

Changed product files: none
Changed sensitive files: packages/server/test/isolation/inbox.test.ts, packages/server/test/isolation/record-storage.test.ts, packages/server/test/procedures/number-pattern-access.test.ts, packages/server/test/procedures/records.test.ts, packages/server/test/portal/writes.test.ts, packages/server/test/inbox/ai/lead-scope.test.ts, packages/server/test/without-ids.ts (independently reviewed, pass with notes)

## Checks

- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 on the last tree.
- Changed test files, `tools/test`, the door and the cron tests: 29 files, 555 passed. After the merge of 18e051dd6: 46 files, 2,079 passed, 3 skipped (live tests without a key).
- `kpi-section.mjs TVSP2S08 KVSP1:3 KVSP2 KVSP3:6`: ok.
- `s08-report.mjs` and `whole-verify.mjs` no longer apply: they ask for three whole green local runs, split and legacy, and the second calls a file main deleted.

## Not proven

- **GitHub's run of this branch.** At the push of 7eb354d26 no pull request was open for the branch, and the workflow runs on pull requests only.
- split and legacy, a green whole local run.

For the chain session: see the section "Final build, track TVSP2" of `docs/BUILD_REPORT.md`.
