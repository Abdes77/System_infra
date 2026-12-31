STATUS: DONE

# TS6AS13a · Documents of track TS6A

Every "Done when" item holds.

## The first run of nosecret

The first run of `node autobuild/steps/ts6a-checks.mjs nosecret` exited 1. It flagged no line outside `autobuild/`: only the report of TS6AS13 and `autobuild/state.json`, which quote the probe's own message with the old invented fixture password, and a builder may not edit either. The orchestrator then changed `autobuild/steps/ts6a-checks.mjs` so that the probe also accepts the one invented word `made-up-word` (it did not leave `autobuild/` out of the probe), and added a DECISIONS line "TS6AS13a: the probe `nosecret` ..." that records why. This builder changed neither.

## Done when

| Item | Command | Result |
| --- | --- | --- |
| typecheck, lint, check | `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each; `check` run again after the probe change (`pnpm check ok in 81.4 s`) |
| documents | `node autobuild/steps/ts6a-checks.mjs docs` | `ts6a-checks docs: ok`, exit 0 |
| report | `node tools/checks/report.mjs` | `report: ok`, exit 0 |
| no secret | `node autobuild/steps/ts6a-checks.mjs nosecret` | `ts6a-checks nosecret: ok`, exit 0 (after the orchestrator's change) |
| expire-job test | `pnpm test packages/server/test/feed/expire-job.test.ts` | exit 0, 10 of 10 passed |
| commands name real scripts | `package.json` | `db:databases`, `db:migrate`, `db:setup`, `isolation:probe` exist |

## What was done

- Applied `autobuild/failed/TS6AS13.patch` (without `autobuild/`): ARCHITECTURE sections 3, 4 and 18, the HOWTO and RUNBOOK sections, BUILD_REPORT "Final build, track TS6A", the `.env.example` comments. The two HUMAN_TODO lines (TS6A-1, TS6A-2) and the two earlier DECISIONS lines were already in the tree; checked, unchanged. THREAT_MODEL already has this track's rows.
- Checked the text against the code and corrected two sentences: a dedicated database takes only a tenant whose row names it (HOWTO); only the change feed's whole-database reads and `feed.expire()` run without a tenant (ARCHITECTURE section 4).
- BUILD_REPORT row Q30.13 names TS6AS13a; one DECISIONS line added by this builder.
- `packages/server/test/feed/expire-job.test.ts`: `made-up-word` to `marker-word` in its two places.

Deviations: those of TS6AS13 stand (a `kpi:ai` suite row that `report.mjs` requires; `TENANT_POOL_MAX` does not name the operator's machine; the documents follow the code where it differs from Q30.8 or the design). Nothing searched or copied (documents only).

Skipped: none.

UI deferred: none.
