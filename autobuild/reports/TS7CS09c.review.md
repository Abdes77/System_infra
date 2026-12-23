# TS7CS09c · Review

One problem found and repaired; five points noted and left.

Verify: exit 0 in 2067 s

## Problem

1. **Low to medium, repaired: a copy that refuses the password failed the read when the refusal is not of severity `FATAL`** (`packages/db/src/tenant-db.ts`, `rerunCause`).
   The brief asks for `FATAL` with `42501` only, and names `28P01` by its code. The code asked for `FATAL` with both. PostgreSQL itself writes `FATAL`, but a proxy in front of a server may write another severity (whether the owner's host does is not known). Then the read threw `password authentication failed` (a 500) for as long as the kept state said usable. Now `28P01` before the transaction began counts by its code alone, by the existing `isAuthFailure`, which already judges the database itself that way.
   Test: "a copy that refuses the password with severity ERROR, as a proxy may" (`packages/db/test/reporting-fallback.test.ts`, a local server that answers like that). It failed before the repair and passes now. Line added to `docs/DECISIONS.md`.

## The questions of the brief

- **A read from the old side's copy with an `asOf` later than its data?** None found once the address of the database itself has changed: every statement of a check on the database itself must come from the address the log position came from, and the time of the check is taken before that position is read. Three limits stay, all accepted by the brief:
  - a state kept as usable serves the old copy for up to 10 s more, with an honest `asOf`;
  - a server exchanged behind the same address shows after at most 60 s plus those 10 s, and until then `asOf` can be later than the data;
  - when both sides hide the cluster identifier, a process whose first check of the copy comes after the switch accepts it. Clearing the variable and the redeploy cover that.
- **Can clearing stop a switch?** No. Every failure of the list, a deletion or a change is caught, named in the log, the state file and the report, and the redeploy goes on. Failures of the older calls (setting a value, the region, the redeploy) still stop the stage, as before.
- **Can it touch a variable of another name, database or environment?** No. Names are compared whole, only ids of the run are used, entries without production are passed by, and a shared entry keeps its other environments.
- **The merge with TS7CS09a's refetch.** A copy's statement goes straight to its pool, never through `tenantStatement` or `poolAfterFailure`, so its refusal forgets no credential. A refusal counts as `denied` only before the transaction began, so the caller's function has not run then.

## Noted, not changed

- `loadReportingUrls` also reads `REPORTING_TENANT_DATABASE_URL_MAIN` as the copy of `main`, and it wins over the plain name. The switch clears the plain name only, as the brief says. Nobody is told to use that form; for TS7CS14 one sentence is enough.
- With the driver `manual` the report says "is cleared" although the operator does it. The driver's own lines name what to unset.
- A `SWITCH_` value for the copy of a database that is not switched is ignored without a line (also in the builder's report).
- `repointer` of the rehearsal writes `CLIENT_REPORTING_...`, which nothing reads. The rehearsal sets no reporting copy, so nothing is hidden today.
- The Vercel calls that list and remove variables ran against the stand-in only, never against Vercel.

## Checked, nothing to change

- Tests: none weakened; the changed assertions follow the changed behaviour. The slow file uses real clusters and real physical replicas.
- `checkTargets`, the plan, the state file, the report, `--resume` and `afterEnv` against the brief; no value in any line.
- No stub, no copied file, no secret in a log. No frozen contract file changed.

## Commands run

- `node autobuild/steps/ts7c-checks.mjs tests <the 13 files of the brief>`: `ts7c tests: ok, 306 test(s) of 13 file(s) passed, none skipped`
- `node autobuild/steps/ts7c-checks.mjs static`: `ts7c static: ok`
- `pnpm verify`, one full run: 72,397 tests passed, 50 skipped (this review adds no skip)
