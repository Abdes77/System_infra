# TVSP2S06c · Review

One small problem found and fixed, in a test. `packages/server/src/middleware/rpc.ts` is right as the step left it.

## Fixed

1. **Low: a retry could hide another failure.** `packages/server/test/feed/expire-job.test.ts`, "expires this run's databases with the real feed.expire()", ran again as soon as one logged line was 55P03. With two tenant databases (`pnpm test:split`), a different failure on the second one was dropped when the second try passed. The brief wants any other SQLSTATE to fail the case. It now runs again only when 55P03 is all that was logged.
   - Shown with a temporary copy of the case, 55P03 on `main` and 42501 on `b` in the first try only: it passed with the old rule and fails with the new one, naming both lines. No permanent case was added: the changed code is the test itself.
   - `docs/DECISIONS.md` has one `- TVSP2S06c: (review)` line.

Changed product files: none
Changed sensitive files: none
Changed frozen contract files: none, by the step or by this review.

## Checked

- **`rpc.ts`.** Only the import and the filling of `METAS` changed, and `METAS` is now exported.
  - `eachProcedure` is the walk `contractToJson` itself uses, so no procedure can be missing. The new test compares every path, their order and every meta with `toStrictEqual`.
  - `contractToJson` drops keys that are `undefined` and sorts keys; the copy does neither. All readers of a meta, here and in `origin/main`'s version, read named keys and compare with `undefined` or a value. Scope, session, stage, feature, grant, quota and lazy access therefore see the same.
  - One difference at start: a schema that cannot be written as JSON Schema no longer stops the server there. `pnpm check:contract` still builds them all.
- **Feed lock.** Only 55P03 is tried again, with no new try after 2.5 s. In `feed-roles` a refused try is undone to its savepoint, so the before and after states come from the same try, and all assertions are the old ones. With a second session holding every part for 1.7 s, over and over, the three files passed 3 of 3 runs.
- **`billing-policies`.** A temporary copy in which the save also moves a plan to another policy fails, naming the plan.
- **`isolation-probe`.** The planted cases still compare the snapshot after each probe, now in the copy; the clean cases still read the shared databases. Beside a loop of `pg_dump` it passed 3 of 3. In samples about every 0.1 s, only its own copy ever named a scratch role. No role and no copy was left.
- **`react-email`.** Dropping it is right: the mail is started before the answer leaves, so a late load would show in the answer time for known addresses. `packages/server/src/emails/` is unchanged. I did not repeat the timings, nor those of `rpc.ts`.
- **Report.** The Fable line and the notes for the chain session are there. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Runs after the fix

- `pnpm verify` from a clean database: ok in 768.7 s, 57,616 passed, 48 skipped, 0 failed.
- `guards`, `loosening` (flags 0 -> 0), `scripts`, `layout-frozen`, `report-lines`: ok.
- `step-files` with the seven named files: 9 files, 90 tests, ok. With `--split`: 6 files, 52 tests, ok.
- `pnpm check:deploy-build`: ok. `sensitive-k.mjs --always`: K1 and K2 at target, coverage not below the measured one.
- The run under load was left to the gate, as the brief says.
- `node autobuild/checks/clean-db.mjs` ran last, before this report.
