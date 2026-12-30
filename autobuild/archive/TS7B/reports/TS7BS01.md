STATUS: DONE

Attempt 2. Attempt 1 left the finished work in the tree but no report, which is why its gate failed on
the `Verify:` line. Attempt 2 read all of that work against the brief, found nothing to correct,
changed no code, test or document, ran the short commands again and wrote this report.

## Done when

1. `pnpm verify` exits 0, one full run to its end.

Verify: exit 0 in 1688 s

   This run was made in attempt 1 (23 December 2026, 00:03:04 to 00:31:12 UTC, log
   `.tmp/ts7b-verify.log`), not repeated in attempt 2. It covers the tree as it is now: the newest
   file of this step was last written at 23:53:19 on 22 December, before the run began; since then only
   `autobuild/state.json`, `autobuild/kpi.json`, logs and this report changed. End of the log:

   ```
    Test Files  1526 passed | 26 skipped (1552)
         Tests  59245 passed | 48 skipped (59293)
   verify: pnpm test ok in 1686.7 s
   verify: ok in 1686.9 s
   exit 0 in 1688 s
   ```

   No test file of this step skips a case.

The commands below were run in attempt 2 (output in `.tmp/ts7b-a2.log`).

2. `pnpm db:migrate` twice in a row; `pnpm check:migrations`:
   `migrate: ok, 0 file(s) applied`, exit 0, both times (3110 and 3112 were applied to the local
   databases in attempt 1); `migrations ok: 148 migration files`, exit 0. Read: the two files name only
   objects of 0001 to 0644 and their own; nothing of TS6A or a higher-numbered part.
3. `pnpm test packages/db/test/regions/functions.test.ts`: `Tests 20 passed (20)`, exit 0. Covers the
   seed, every result and error, `ca` in the sweep of `na` and not of `eu`, paging over 3 pages, closed
   tenants, a `na` notice claimed once by `na` and never by `eu`, the grants (`42501`), the wait for a
   running `provision_tenant`, and equality with `billing_notices_claim` when one region serves everyone.
4. `pnpm test packages/server/test/isolation/regions.test.ts`: `Tests 2 passed (2)`, exit 0.
5. `pnpm test packages/db/test/security`: `Tests 88 passed (88)`, exit 0.
   `pnpm test:contract packages/db/test/contract`: `Tests 1520 passed (1520)`, exit 0; no file under
   `packages/*/test/contract` changed.
   `pnpm kpi:k1 --gate`: `K1: 0 leaks (2522 cases, 0 failed; tenant tables covered 96 of 96; tenant
   procedures covered 225 of 225; tenant jobs covered 49 of 49)`, exit 0.
6. `docs/contracts/tenancy.md` §3 has the four rows; the `- CONTRACT 2026-12-22` line in
   `docs/DECISIONS.md` holds sha256 `8399e423...`, equal to `sha256sum` of the file and to
   `tools/contract-frozen.json`. `docs/DECISIONS.md` says why the index has its own file and why the
   fourth function exists. The review it names, `autobuild/reports/TS7BS01.review.md`, is the
   reviewer's to write and does not exist yet.

Flaky: none.

Deviations:
- The full verify was run in attempt 1 and not again in attempt 2 (see item 1).
- `billing_notices_claim_region` does not claim again a notice whose tenant row is gone, while
  `billing_notices_claim` does: such a notice belongs to no region (`docs/DECISIONS.md`).
- `SURFACE` pins the new functions under CF-2, CF-7 and CF-8, the rows its type knows; `CF-TS7B-1` of
  `docs/THREAT_MODEL.md` describes them together.

Skipped: none.

Rule 14: nothing generic in this step, so nothing was searched. Rule 16: no screen left out.

For docs: ARCHITECTURE: `platform.regions` (`eu` open; `na` closed; `ca` closed, served by `na`), `platform.signups.region`, `platform.serving_region(text)` (no grant), and `platform_api.regions_open`, `signup_set_region`, `sweep_region_tenants`, `billing_notices_claim_region` (no caller yet). HOWTO: a test that opens a region uses `regionScratch()` of `packages/db/test/regions/scratch.ts`, never the shared test database. RUNBOOK: the recovery of `platform.tenants_region_status_idx` is already written.
For HUMAN_TODO: none
For THREAT_MODEL: none beyond row `CF-TS7B-1`, already added
