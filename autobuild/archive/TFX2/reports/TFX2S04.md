STATUS: DONE

Acceptance of track TFX2, short commands only. Each ran once, on its first run, on 2026-12-10 (after `pg_ctlcluster 16 main start`). The long commands are the gate's.

## Readings

- `node autobuild/steps/tfx2-proof.mjs accept-markers`: exit 0, "no acceptance check has failed before".
- `pnpm verify`: exit 0 (2026-12-10 10:29 UTC), 579 files passed, 13 skipped (592); 22128 tests passed, 22 skipped; `verify: ok`; 534 s.
- `tfx2-proof.mjs owned TFX2S04`: exit 0, "every changed file of TFX2S04 is within its paths (1 files)".
- `tfx2-proof.mjs flaky`: exit 0, "no TFX2 proof, browser-suite check or acceptance verify passed only on its rerun".
- `tfx2-proof.mjs loosen --track`: exit 0, no added line waits a fixed time, waits longer, sets a limit, retries or skips.
- `tfx2-proof.mjs kept --track`: exit 0, every case, title and expect call of the 13 named files is still there, no weak matcher added; 6 other changed test files keep their cases.
- `tfx2-proof.mjs sensitive`: exit 0 (output under Independent reviews).
- `node tools/checks/report.mjs`: `report: ok`. `node tools/checks/report.mjs --extras`: `report: ok`.
- `node tools/checks/frozen.mjs --reviewed`: exit 0, "52 frozen files match the manifest and are reviewed".
- `node tools/checks/e2e-gate.mjs --reviewed`: exit 0, "0 recorded exceptions are reviewed".
- No migration added: base `e1d16d0c` (the plan commit); no added file under `packages/db/migrations` in `git log` and none in `git status`.
- `tfx2-proof.mjs report TFX2S04`: run last, see the end of this report's check (the report was written first so it can read it).

## Per test

- no-record-data: `packages/server-admin/test/overrides/no-record-data.test.ts`, case "every staff procedure but the export answers without the sentinel" (line 86). Reproduced: natural (old code failed at run 64 under load, 5005 ms timeout). Cause: `templates.versions` and `upgrades.candidates` read the published configuration of every active tenant of the shared database (about 500 during the load), about two thirds of the case's time. Repair: the test narrows their tenant list to its own tenants with a `vi.mock` of `authDb` (real query, real reads) and asserts `owned.narrowed` is 2. Product bug: no.
- queue-stats: `packages/db/test/queue-tables.test.ts`, describe `stats` (`after.due.count` at line 418). Reproduced: natural (old code failed at run 93 under load, expected 16923 >= 16925). Cause: `queue.stats()` counts the whole shared `jobs.due` and open `jobs.failures`; other files' cleanups deleted rows between `before` and `after`. Repair: the case holds row locks under a short SHARE table lock (`hold`/`gate`); `claimDue` in `packages/db/src/queue.ts` now locks `for no key update skip locked` so the test's lock disturbs no other claim (new case in `queue.test.ts`). Product bug: no. Sensitive path changed (see below). Also key `queue-stats-other` (same file, describe `failures`, "deleteOlderThan(90) removes only old rows of the test"): forced with an aid; cause: test workers' start-up cleanup deleted the planted 100-day-old failure; repair: a worker given `tenantIds` runs no `jobs.failures` cleanup (`packages/jobs/src/worker.ts`, new `worker-cleanup.test.ts`); product bug: no.
- jobs-overview: `packages/server-admin/test/jobs.test.ts`, describe `jobs.overview`. Reproduced: no. Cause: none found. Repair: none, file unchanged. Product bug: no. 100 runs under load and an aid did not fail.
- search: `packages/server/test/search/search.test.ts`, top-level `beforeAll` (line 119). Reproduced: forced (passed 100 runs under load; failed "Hook timed out in 10000ms" with a 4,000-message inbox aid). Cause: five `signInAs` per workspace each read and parsed the whole shared fake inbox twice. Repair: `signInAs` opens only inbox files written since its send began (`readFakeInboxSince` in `packages/server/src/adapters/email.ts`). Product bug: no.
- f14: `packages/server/test/security/F-14-logo-only.test.ts`, both cases. Reproduced: natural (old code failed at run 58 under load, 5 s case timeout). Cause: the same whole-inbox reads, 1.5 to 4 s per workspace. Repair: the same `signInAs` change. Product bug: no. A second failure (f14-other, "Unexpected end of JSON input", natural) was a product bug in the fake email provider: it wrote messages in place so readers saw half-written files; `packages/server/src/adapters/email-provider.ts` now writes a temporary file and renames it (new test "the fake provider puts a message in the inbox whole"). Product bug (f14-other): yes.
- support-audit: `packages/server/test/support/support-signin.test.ts`, "a change made in a support session" > "is audited with the user and the staff member" (line 259). Reproduced: forced (passed 100 runs under load; failed with a larger-inbox aid). Cause: the same whole-inbox reads in one workspace in the 5 s body. Repair: the same `signInAs` change. Product bug: no.
- corpus-browser: `packages/formula/test/corpus-browser.test.ts` (and `corpus.test.ts`, both through `runExample`), example "steps: function calls reading a list stay below 10000 steps". Reproduced: natural (old code failed at run 165 under load). Cause: 10,000-step examples with no `ctx.deadlineMs` ran under the 50 ms wall-clock deadline, so the first evaluation gave `limit_time` and the JSON copy did not. Repair: optional `EvalContext.clock` (default `performance.now()`, unchanged in production); only the corpus runs pass a frozen clock (new `clock.test.ts`). Product bug: no.

## Independent reviews

Output of `node autobuild/steps/tfx2-proof.mjs sensitive`:

```
sensitive: TFX2S01 changed packages/db/src/queue.ts
sensitive: TFX2S02 changed packages/server/src/adapters/email-provider.ts, packages/server/src/adapters/email.ts
```

- TFX2S01: `autobuild/reports/TFX2S01.review.md` served as the independent review of section 12 for `packages/db/src/queue.ts` (the `claimDue` lock clause).
- TFX2S02: `autobuild/reports/TFX2S02.review.md` ("No changes needed"; it states it is the section 12 review) for `email-provider.ts` and `email.ts`.
- TFX2S03 changed no sensitive path; `autobuild/reports/TFX2S03.review.md` exists as its ordinary review.

## Not verified

- GitHub's checks of the pull request (GitHub runs them on the pull request only).
- Not reproduced, not verified: jobs-overview (`packages/server-admin/test/jobs.test.ts`). Its 100-run command: `node autobuild/steps/tfx2-proof.mjs proof jobs-overview-old --runs 100 --load --skipped 4 -- pnpm test packages/server-admin/test/jobs.test.ts` (100 passed, also with an aid). search and support-audit passed 100 natural runs under load and failed only with an aid (forced), so the natural failure was not seen: `node autobuild/steps/tfx2-proof.mjs proof search-old --runs 100 --load -- pnpm test packages/server/test/search/search.test.ts` and `... proof support-audit-old --runs 100 --load -- pnpm test packages/server/test/support/support-signin.test.ts`.
- Rerun passes: `flaky` printed none; no rerun pass is recorded for a TFX2 proof, the browser suite or this step's `pnpm verify`. Other rerun passes: TFX2S03 reported that `pnpm verify` failed twice at `packages/db/test/reserved-subdomains.test.ts` (5 s timeout, 42,068 tenants left in `erp_test` by load rounds) and passed after the local test database was recreated; TFX2S01 to TFX2S03 K1/K2 runs passed on first run as reported.
- 20 runs cannot rule out a flake rarer than about 1 in 20.
- The long commands, which the gate runs after this report: `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, the seven `proof accept-* --load` runs and the full browser suite (`e2e-accept`). No reading of them exists yet.

## For the chain session

- TFX2S02: about fifty test files build CRM workspaces through `crmWorkspace`; the `signInAs` repair covers them all. Files with two or more workspaces in one hook (same cause, now repaired through the helper, not proven one by one): `ai/ai.test.ts` (4), `csv/csv.test.ts` (2), `device/mode.test.ts` (2), `device/open.test.ts` (3), `device/settings.test.ts` (3), `domains/deactivation.test.ts` (2), `domains/domains.test.ts` (3), `procedures/connections.test.ts` (2), `procedures/email-senders.test.ts` (3), `procedures/email.test.ts` (5), and more listed in `autobuild/reports/TFX2S02.md`.
- TFX2S01: while the stats case holds its SHARE lock (tens of ms) it briefly delays pointer inserts across the suite; a wait, not an error (review remark). The TFX2S01 aid also showed the paging case "pages newest first" failing, caused by the aid alone.
- TFX2S03: `packages/formula/test/generated.test.ts` also meets `limit_time` on the wall clock (`DEADLINE_MS` 50 ms with `FORMULA_KPI=1`, counts `limit_time` as a difference); not changed. `docs/FORMULAS.md` should gain the `EvalContext.clock` line given in the TFX2S03 report (TFX2S05).
- The local `erp_test` accumulates tenants from load rounds (the prune closes, never deletes), which slowed `reserved-subdomains.test.ts`; recreate the database before a long run if verify shows that timeout.
- Both sensitive-path steps (TFX2S01, TFX2S02) need their row in `autobuild/FABLE_OWED.md` if the chain session requires one (`sensitive --owed`).
- Other flaky tests seen: none in this step's single `pnpm verify`.

Deviations: none. Nothing was repaired.

Skipped: the long commands (the gate's), no `docs/HUMAN_TODO.md` entry needed.
