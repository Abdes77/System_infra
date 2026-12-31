# TBLK2S12 · Repairs of the review

## Outcome

Every finding of S11 is repaired at its cause, so that the next view cannot have the same fault.

## Read

- autobuild/reports/TBLK2S11.md, every line, and its tests; docs/design/part-60.md section 5
- the code each finding names, and every other maker or view that does the same thing

## Owns

- packages/server/src/module-views, packages/server/src/procedures/views, packages/server-admin/src/module-views, packages/server-admin/src/procedures/views, packages/runtime/src/data/modules.ts, packages/module-registry/src/modules, packages/api-contract/src/{meta,contract/views}.ts, packages/api-contract-admin/src/meta.ts, apps/*/src/module-call.ts, and the tests beside them; what a finding names beyond these, with its reason in the report

### Added after the merge of TBLK1

- TBLK1 and `main` 2efc83bb8f are merged in since TBLK2S06 (e68674a5cb). TBLK1's run files lie in `autobuild/archive/TBLK1/`; main's text of a file it changed counts, not the line numbers here.

## Do not change

- the tests S11 wrote (the three `review-60.test` files; the gate protects them): they pass as they are. Is an expectation of one wrong, change nothing in it and build nothing around it: report `STATUS: BLOCKED` with the finding's id and why, so that somebody who did not build this decides; docs/contracts/**; packages/*/test/contract/** (a finding that needs one: the way of docs/HOWTO.md, and its path in the report); autobuild/reports/TBLK2S11.md; TBLK1* files, tblk1.sh, tblk2.sh

## Interfaces

- A finding that comes from what a maker allows is repaired in the maker (an error at start, a type), not in the one view.
- For each repaired `must` a row in `viewCases` (S09), so that every later view is asked too, where the case is general.
- Was the count of findings 0, this step changes nothing: the report says `Findings: 0, nothing to repair`, and the gate still runs all of it.

## Done when

- `bash autobuild/steps/tblk2.sh findings fixed` exits 0
- the report has one line per finding: `F1:` cause, repair, where else it was looked for
- `pnpm test packages/server/test/module-views packages/server-admin/test/module-views packages/runtime/test/modules` passes; `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0
- twins.test.ts passes unchanged: no view gives more or less than before, but where a finding says so

## Commands

While you build, run only this step's tests, one part at a time or two side by side with `VITEST_MAX_WORKERS=1` each (four CPUs; a test near its 5 s fails under more):

- `bash autobuild/steps/tblk2.sh findings fixed`
- `pnpm test packages/server/test/module-views packages/server-admin/test/module-views`
- `pnpm test packages/runtime/test/modules packages/module-registry packages/api-contract packages/api-contract-admin apps/client/test/module-call.test.ts`
- `pnpm kpi:k1 --gate`, then `pnpm kpi:k2 --gate`, each alone

Never together: two commands of the browser stack, two that write `apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`). `pg_ctlcluster 16 main start` first if PostgreSQL is down. A command that may take over nine minutes: `bash autobuild/steps/tblk2.sh run <name> '<command>'`, started once; end your turn rather than ask again and again.

Last, when every code file is final, run every command named under "Done when" once more, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn. **You do not run `pnpm verify`.** This step's code is in the one whole run of TBLK2S13 (order 1214): it comes after the review of TBLK2S13, on GitHub or in a worktree here. A red one costs hours, so look beyond your own package first: `grep -rl` who imports or lists what you changed, and run those tests too. Never raise a limit, and never skip, loosen or repeat less of a test or a check.
A line the gate looks for in the report starts at the first column, without markup.
## For the reviewer

You did not see the work. You also did not write S11. For each finding: is the cause gone, or only the one way to it? Try the same fault through another maker, another view, the staff side. A `must` that is not wholly repaired is a failed review.
**You never run the full verify and never wait for one**; this step has none of its own.
If you changed a file: this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass.

## Out of scope

- New views, new members of the shapes beyond what a repair needs.
