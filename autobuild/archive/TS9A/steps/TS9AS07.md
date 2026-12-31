# TS9AS07 · Integrate: the copy in the local stack, every part run together

## Outcome

The parts of TS9AS01 to TS9AS06 work together, and the local stack exports CSV through the
reporting stand-in, if that costs the browser suite nothing (`autobuild/SPEC.md` Q32.6; the owner's
rule of 15-17 December 2026: no new browser test, no new screen, the browser suite is at its limit).
This step's review is the independent whole-track review of `docs/REQUIREMENTS.md` section 12
(tenant isolation), opus at high, by an agent that did not see the work; its Fable second look is owed.

1. **The stack.** `tools/dev/stack.mjs` sets `REPORTING_TENANT_DATABASE_URL` in its `env` object,
   after `...dbEnv(target)` and `...envFile(target)`, for targets `dev` and `e2e` only: the
   `CLIENT_TENANT_DATABASE_URL` that object already holds, with `application_name=erp_reporting`
   added at run time (no new URL literal). `dbEnv` of `tools/dev/lib.mjs` stays as it is:
   `tools/db/local-env.test.ts` asserts that it equals `localDbEnv(target)`. The existing browser test
   `e2e/extras/csv.spec.ts` then exports through the copy.
2. **Only if it does not slow the browser suite.** Time `pnpm test:e2e e2e/extras/csv.spec.ts`
   three times without and three times with the change (servers stopped between runs). Keep the
   change only when the median with it is at most 5 % or 2 s slower, whichever is larger; then the
   full `pnpm test:e2e` must pass inside its suite timeout. Otherwise leave `stack.mjs` as it is; the
   API-level proof is `packages/server/test/csv/csv-reporting.test.ts` (TS9AS03) and `TS9A case 6`
   (TS9AS05). Either way append at the end of `docs/DECISIONS.md`:
   `TS9AS07: the local stack <exports CSV through the reporting stand-in | does not use the stand-in> (csv.spec.ts median <a> s without, <b> s with)`.
   Never add, change, skip or loosen a browser test; never touch `e2e/`, `playwright.config.ts` or
   `minPassed`.
3. **Run together.** `pnpm verify`, `pnpm test packages/db/test/reporting packages/server/test/csv`,
   `pnpm test:contract packages/server/test/isolation/reporting-copy.test.ts`, `pnpm test:replica`,
   `pnpm perf:csv`, `pnpm db:reporting status`, `pnpm check:selftest`. Run `pnpm test:split` once
   while sampling `select count(*) from pg_stat_activity` every second (a `psql` loop as `postgres`,
   stopped afterwards) and append `TS9AS07: peak connections during pnpm test:split: <n> of max_connections <m>`.
   Never raise `max_connections`.
4. **Repairs.** Fix a seam you find with a test for each behavioural fix. `tenant-db.ts`,
   `reporting.ts`, `env.ts` and `csv.ts` change only for a defect you can show with a failing test;
   name each such change in the report for the reviewer.
5. **Review the combined diff** of the track (`git diff origin/main...HEAD` plus the working tree)
   against the CLAUDE.md data rules: every read of record data on the copy goes through the record
   store with the caller's schema, policy and actor; no read path returns copy data that skipped it;
   no `*_DATABASE_URL` name outside `packages/db`; no committed DSN; no second prologue, pool map,
   probe or harness where main had one (a duplicate is a MUST finding: fix it). Report what you
   checked.
6. **Plan changes.** List under `Plan changes needed:` the briefs of TS9AS08 and TS9AS09 that no
   longer match the code (a command, a file name, a line format), with the correction, or "none".

## Review

Opus at high, independent, with an explicit isolation remit: the pool choice and role rule, the one
prologue, the identity check of the copy's URL, both reruns, the read-only refusal, the export under
the caller's policy, connection budget; plus everything item 5 lists.

## Read

- `autobuild/SPEC.md` (whole, short); `autobuild/reports/TS9AS01.md` to `TS9AS06.md` and their
  `.review.md` (Deviations sections)
- `tools/dev/stack.mjs` lines 25-60, `tools/dev/lib.mjs` lines 75-105, `tools/db/local-env.test.ts`
  lines 20-35, `playwright.config.ts`, `e2e/extras/csv.spec.ts` (read only)

## Owns

- `tools/dev/stack.mjs` (the one variable, only under item 2)
- Repairs under item 4 in the files the track changed (`packages/db/src/{tenant-db,reporting,env,testing}.ts`,
  `packages/server/src/procedures/csv.ts`, `tools/db/{reporting,replica}.mjs`, `tools/perf/csv.ts`) and
  their tests
- `docs/DECISIONS.md` (lines at its end)

## Do not change

`tools/dev/lib.mjs` (`dbEnv`), `tools/db/local-env.test.ts`, `e2e/`, `playwright.config.ts`,
`tools/accept/suites.json`, frozen files, `tools/kpi`, `vitest.config.ts`. Never weaken a test or a
check; never raise a limit. Stop every server you start (`pnpm dev:stack`, the browser suite's
servers, the standby) before you finish.

## Done when

- `pnpm verify` exits 0 within 1000 s (if near the limit, first
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`).
- `pnpm test:e2e` exits 0 (run it in the background and wait; about 33 minutes), and nothing is left
  listening on the stack's ports or on 5434 afterwards.
- The two DECISIONS lines of items 2 and 3 are there, with the six timings in the report.
- `pnpm test:replica`, `pnpm perf:csv` and the commands of item 3 pass (or test:replica exits 3
  with the refusal recorded by TS9AS04); still one `.begin(` in `tenant-db.ts` (the plan's check).
- The report has the review of item 5 and `Plan changes needed:`.

## Out of scope

New features, new browser tests, new screens; the acceptance run (TS9AS08); documents (TS9AS09).
