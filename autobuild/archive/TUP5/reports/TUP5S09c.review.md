No changes needed.

What I checked:

- The code: `tools/rehearse/restore.mjs` treats `UNEXPORTED_PERSONAL_TABLES` as it treats `RECORDINGS_TABLE`. The list is imported, taken out of acme's compared counts only, and checked to be absent from both the archive's entries and the manifest's counts. It is the list `tablesLeftOut` of `packages/server-admin/src/lifecycle/export.ts` uses. No other assertion changed: globex and "no row of acme is left" are still counted on every table, `personal_users` included, and the count check still compares every other table (146).
- The other half of the planted fault. The builder planted the table in the manifest; I planted an entry `tenant/personal_users/1.jsonl` in the archive that is read. Exit 1, `rehearse:restore FAIL no index table, voice recording or personal table left out is in the archive or manifest (...)`. The fault is taken out again and `git diff` of `tools/` is empty.
- The documents: one line added at the end of `docs/DECISIONS.md`, the older line unchanged. TUP5-F7 is marked repaired by a new line instead of in its own line, as the brief asked. The builder's reason is that `surface` refuses a changed line; I did not reproduce that refusal. The older line still reads OPEN, with the REPAIRED line directly after it.
- Scope: the step changed `tools/rehearse/restore.mjs`, `autobuild/FINDINGS.md`, `docs/DECISIONS.md` and its report (and the orchestrator's `autobuild/state.json`). None of the paths closed to the builder and no frozen contract file changed. Nothing was copied from elsewhere.

Commands I ran, on the step's tree:

- `pnpm rehearse:restore`: `rehearse:restore done`, no failed check.
- `pnpm rehearse:tenant-restore`: exit 0, `rehearse:tenant-restore ok 20000 records, 60 files, dry 6.0 s, real 10.8 s, swap 984 ms, total 45.2 s`.
- `node autobuild/steps/tup5-checks.mjs surface`: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

`pnpm verify` was not run whole: the brief's gate note leaves it to TUP5S09a.

The planted run stopped at its failure and left the database `erp_rehearsal_copy` and `.tmp/rehearse-restore`; I removed both. No process I started is running.
