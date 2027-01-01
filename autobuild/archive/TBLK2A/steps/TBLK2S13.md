# TBLK2S13 · Break it

## Outcome

An agent that did not see the work has tried to make a view skip a row, give one twice, stop, or fall over, and what broke is repaired.

## Read

- autobuild/SPEC.md Q60.21 to Q60.25; packages/server/src/module-views, packages/server-admin/src/module-views, packages/runtime/src/data/modules.ts; packages/server/test/module-views (what is tried already)
- packages/config (the languages of the product), docs/contracts/records.md 6.4

## Owns

- packages/server/test/module-views/break.test.ts, packages/runtime/test/modules/break.test.tsx (new); repairs in the files S12 names

### Added after the merge of TBLK1

- TBLK1 and `main` 2efc83bb8f are merged in since TBLK2S06 (e68674a5cb). TBLK1's run files lie in `autobuild/archive/TBLK1/`; main's text of a file it changed counts, not the line numbers here.

## Do not change

- an expectation of a test that is there; the three `review-60.test` files of S11 (the gate protects them; is an expectation in one wrong: `STATUS: BLOCKED` with the finding's id); docs/contracts/**; packages/*/test/contract/**; TBLK1* files, tblk1.sh, tblk2.sh; code that is in `main` (a fault there: `PRIVATE FINDING` in your last message, nothing in a file)

## What to try

- a role, a feature, a branch changed between two pages; the person removed while reading; the workspace locked
- rows added before and after the cursor and removed, the cursor's own row among them, in every maker: none twice, none of the untouched ones missing
- 1,000 rows with one sort value; all null; a time in the same millisecond; negative, zero and largest numbers; empty text beside no text; texts with marks, emoji, a zero byte, 10,000 characters
- the names sorted by every language the product has, `listView` and `sqlView` side by side: the same order
- params of 128 kB and more; 20 and 21 conditions; depth 3 and 4; an `in` of 1,000 values; a limit of 0, 101, 1.5
- 50 questions at once for one customer; an answer that comes after the next question; a lost connection in `loadMore`; the catalogue that does not load, then loads
- the server started twice in one process; a view that is retired while pages name it

## Done when

- each line above has a test, seeded where it is random, and each fault found is repaired at its cause with its test; a table in the report says what was tried and what broke
- the report has `Broke:` with the number of faults found
- `pnpm test packages/server/test/module-views packages/server-admin/test/module-views packages/runtime/test/modules` passes three times in a row; no test over 2 s, no waiting by time
- `bash autobuild/steps/tblk2.sh findings fixed` still exits 0

## Commands

While you build, run only this step's tests, one part at a time or two side by side with `VITEST_MAX_WORKERS=1` each (four CPUs; a test near its 5 s fails under more):

- `pnpm test packages/server/test/module-views packages/server-admin/test/module-views`
- `pnpm test packages/runtime/test/modules`
- `pnpm test packages/server/test/isolation/part-60-views.test.ts packages/permissions/test/matrix/part-60-views.test.ts`

Never together: two commands of the browser stack, two that write `apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`). `pg_ctlcluster 16 main start` first if PostgreSQL is down. A command that may take over nine minutes: `bash autobuild/steps/tblk2.sh run <name> '<command>'`, started once; end your turn rather than ask again and again.

Last, when every code file is final, run every command named under "Done when" once more, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn. **You do not run `pnpm verify`.** The one whole run of this group of steps comes after this step's gate, on GitHub or in a worktree here, and the step does not end before it is green. A red one costs hours, so look beyond your own package first: `grep -rl` who imports or lists what you changed, and run those tests too. Never raise a limit, and never skip, loosen or repeat less of a test or a check.
A line the gate looks for in the report starts at the first column, without markup.
## For the reviewer

You did not see the work. Pick three lines and try them your own way. Did a repair change what a twin comparison asks? Is a random test honest about its seed?
**You never run the full verify and never wait for one.** Is there a log `.tmp/tblk2/verify-TBLK2S13.log` that has ended (`grep -aE '^VERIFY-END| FAIL '` in it) and is red, repair the cause, also when it lies in an earlier step of the group, prove it with the test that failed and say so. Is there none, the run comes on the code as you leave it.
If you changed a file: this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass.

## Out of scope

- Speed (S10), rights (S11).
