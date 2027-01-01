# Review of TS6BS07: platform 3010, the ordered targets and `pnpm db:migrate --all`

One low problem and one stale comment found and fixed. No frozen contract file was changed, by the step or by this review.
The gate's first failure (`migrate.test.ts`) is a race between two older tests, not caused by this step; it is not repaired and can come back.

Verify: exit 0 in 1766 s

That was the second full run of the same code; the first exited 1 (see "Commands run").

## Found and changed

1. **Low (a host in the output), fixed.** When a sealed credential named the same database as another id, `--all` and `--database`
   printed its host, port and database name (`assertOneIdPerUrl`). The brief allows ids, role names and codes only, and CI will print this line.
   - `packages/db/src/migrate.ts`: the check over the targets now says `the database ids <a> and <b> both name one database by their URLs`.
     The comparison moved into `idsOfOneUrl`, which `assertOneIdPerUrl` uses too; that function's rule and sentence are unchanged.
   - `packages/db/test/migrate/all.slow.test.ts`: the case now expects that exact sentence.
   - Unchanged: two ids of the environment's own URLs, or a pooled URL there, are still refused with the host, as in a plain run.
2. **Low, fixed.** `.env.example`: the comment of `DATABASE_SECRET_KEYS` now names `pnpm db:migrate --all` and `--database <id>`.

## The gate's first failure: `migrate.test.ts`, "runs the owner run of the dated parts …"

**Cause.** `migrate.test.ts` and `extra.test.ts` both run `migrate()` on the shared database `erp_test`. Each has its own bookkeeping schema,
so the migration lock does not keep them apart, but the run of the dated parts takes one lock per database (`RUN_LOCK`, `dated-parts.ts`).
When the two meet, the later one logs `migrate: parts erp_test: waited (N ms for another run)`. The test filters out only `kept` lines.

**Evidence that it is older than this step.** I ran the code of the base commit 5b09fd8c5, without this step, from a copy outside the repository:
- the five older files of the gate's command, with three busy processes beside them: 2 of 14 runs failed, with the same test and assertion.
  The extra lines were `waited (2 ms for another run)` and `waited (6 ms for another run)`;
- two `migrate()` calls side by side on `erp_test`, 30 times: 30 `waited` lines;
- `migrate.test.ts` and `extra.test.ts` without added load: no failure in the 12 runs whose result I saw.

The gate's log holds only "expected [ …(2) ]", not the extra line itself, so that it was `waited` there too is inferred.
The step's new tests migrate only databases of their own, and PostgreSQL keeps advisory locks per database, so they cannot hold this lock
in `erp_test`. They can add load, which makes a meeting more likely.

**Not repaired:** the brief freezes both files. A repair for whoever may edit them: give `extra.test.ts` a scratch database of its own; the
expectation in `migrate.test.ts` can then stay as it is. Until then any run of both files can fail this way, `pnpm verify` included.

## Checked, nothing to change

- The plain run: same order of checks, one connection per URL, same log lines; the new code is reached only with the new options.
- Order, states, kinds and both problems of `migrationTargets`; the environment wins; everything is read on one migrator connection.
- `--all`: the platform first and a stop when it fails; a failing database leaves its lane running; a versions row only after success and only for a registered id.
- Failure texts: fixed sentences without PostgreSQL's message, a URL or a `cause`. The rights on `platform.database_versions`.
- The deviations in the builder's report are sound. `--extra platform=<file>` with `--database` is ignored without a word; left, as only the rehearsal uses `--extra`.

## Commands run (after the last change, `NEON_API_KEY` unset)

- `node autobuild/steps/ts6b-checks.mjs tests …` (the whole command of the brief): `ok, 62 test(s) of 7 file(s) passed, none skipped`.
- `pnpm db:migrate` twice and `pnpm db:migrate --target multi --all`: exit 0 each; versions rows for `main` and `b` (82 files).
- `K4_STEP=TS6BS07 pnpm kpi:k4 --gate`: exit 0, `0 failed of 5108 requests`. It wrote `autobuild/kpi.json` and a row of `docs/KPI_LOG.md`.
- `pnpm verify`, run 1 (`.tmp/ts6bs07-review-verify-1.log`): exit 1 after 1,710 s. One file of 1,524 failed: `tools/kpi/test/kpi.test.ts`,
  `runSuite`, `Hook timed out in 10000ms`, the failure of the builder's first run.
- `pnpm verify`, run 2 (`.tmp/ts6bs07-review-verify.log`): `1524 passed | 26 skipped`, `57858 passed | 48 skipped`, `verify: ok in 1765.8 s`.

**The `kpi.test.ts` timeout** has now failed 2 of the 4 full runs of this step. The file already took 7.0 to 10.2 s in the six kept runs of TS6BS01, 02
and 06, close to its hook's limit of 10 s. The hook starts a nested Vitest, whose setup runs `db:migrate`. That command takes the same time with and without this
step (12 runs each in turn, 299 to 379 ms before, 311 to 350 ms now), so I found no sign that the step causes it. It is outside the step and
was not changed; expect it to fail full runs again on this machine.
