# TBLK2S14 · Everything together, with TBLK1 from main

## Outcome

All views work through the real client of the app on a real server, beside their twins, on the code that will be merged: with TBLK1 as `main` has it.

## Before this step is begun (the track session, not the builder)

Not before TBLK1 is in `main`. Between two steps, with a clean tree. **Never a plain `git merge`**: `main` moved TBLK1's run files to its archive, git reads that as a renamed folder, and this track's `plan.json`, `SPEC.md`, `state.json`, `PLAN_REVIEW.md` land there or vanish, without a conflict; so do its briefs and `tblk2.sh` once `main` has no `autobuild/steps/` left (tried in a copy; `-Xno-renames` does not help). Instead:

```bash
mkdir -p .tmp/tblk2 && cp autobuild/steps/tblk2.sh .tmp/tblk2/keep.sh   # the merge may take the script away
git fetch origin main:refs/remotes/origin/main
git merge --no-commit --no-ff origin/main                               # it may stop on conflicts: go on
bash .tmp/tblk2/keep.sh keep-own
```

`keep-own` does this, and then proves it:

```bash
git rm -rqf autobuild/archive/TBLK1
git checkout origin/main -- autobuild/archive/TBLK1
git checkout HEAD -- 'autobuild/steps/TBLK2S*' autobuild/steps/tblk2.sh autobuild/{plan.json,SPEC.md,state.json,PLAN_REVIEW.md}   # and every other file of TBLK2 HEAD has
```

It ends with exit 0 only when the archive equals `main`'s, holds no file of TBLK2, and every file of this track under `autobuild/` is as in `HEAD`. `tblk2.sh publish` does the same when it has to merge main. Then, still before the commit:

- TBLK1's files at their old places (`autobuild/steps/TBLK1S*`, `tblk1.sh`, `autobuild/archive/TBLK1/reports/TBLK1*`, its handoff and spec) go with that merge, because `main` moved them; nobody deletes them before it.
- packages/ui, tools/checks/blocks-first*, docs: `main`'s side where TBLK1S08 to S10 changed them; docs/DECISIONS.md keeps both sides; `pnpm install`, `pnpm modules:catalogue`, `pnpm contract:record` (docs/HOWTO.md, "How to change a frozen contract", item 3).
- `node tools/checks/blocks-first.mjs`, `module-catalogue.mjs`, `assistant-actions.mjs`, `frozen.mjs --reviewed` pass; `bash autobuild/steps/tblk2.sh joined` exits 0. The merge is committed.

If TBLK1 is not in `main` when S13 is closed, this step waits; nothing of TBLK2 is left to do meanwhile.

## Read

- autobuild/SPEC.md whole; docs/design/part-60.md section 10 (who relies on TBLK2) and 11 (what TBLK2 owes); the reports of S01 to S13; autobuild/archive/TBLK1/reports (S08 to S10: what changed after this branch was cut)
- apps/client/src/{api,module-call}.ts; packages/server/src/testing.ts; packages/server/test/module-views/twins.test.ts

## Owns

- packages/server/test/module-views/together.test.ts and packages/runtime/test/modules/together.test.tsx (new); any file of this track where the whole does not fit; no product code of another track

### Added after the merge of TBLK1

- TBLK1 and `main` 2efc83bb8f are merged in since TBLK2S06 (e68674a5cb). TBLK1's run files lie in `autobuild/archive/TBLK1/`; main's text of a file it changed counts, not the line numbers here.
- The merge named in the first section is done (between S06 and S07). If `main` has moved in what this track touches (another repair of `inbox.leads.list` was on its way), the track session merges it again before this step. If `inbox/leads.ts` exports the statement of `mergedAmong` by then, use it.

## Do not change

- an expectation of a test that is there; docs/contracts/**; packages/*/test/contract/**; autobuild/steps/tblk2.sh; autobuild/archive/**

## Interfaces

- **Through the real client**: `moduleCall` of apps/client over the real router and PostgreSQL (no stand-in between them): each view of the client's catalogue, first and second page, a filter, a sort, a refusal. The staff views through the staff router with the staff catalogue.
- **The KPI "same as the twin"**: twins.test.ts reaches 1,000 rounds in all over people, filters and pages. It stays one file, in tests of a few rounds each; its last test asserts itself that the rounds counted are at least 1,000 and the differences 0, and prints the line `TWINS: <rounds> rounds, <differences> differences`. The gate runs the file and reads that line; the word in your report proves nothing.
- **A trial for the next track**: write a small view of your own for a table and for a function, as docs/design/part-60.md 4.2 tells an author, count the files and lines it takes, take it away again. What was hard goes into the report for S16.

## Done when

- together.test.ts and together.test.tsx as above; `pnpm test packages/server/test/module-views/twins.test.ts --reporter=default` (without it Vitest hides what a passed test prints when an agent starts it) exits 0 with the line `TWINS: <1000 or more> rounds, 0 differences`; with one difference put in by hand, or fewer rounds, it is red
- `node tools/checks/frozen.mjs --reviewed` passes: `packages/blocks/test/contract/define.test.ts` with its review
- `Shell:` with shellKb of this tree beside that of the merged main (`bash autobuild/steps/tblk2.sh main-shell`): at most 2 kB more, never over 350
- the report has at the first column: `Trial:` (files, lines, minutes), `Twins:` (rounds, differences), `Shell:`, `Joined:` (main's commit), `For the chain session:` (what other tracks must know)
- `grep -rn "views\." docs/design/part-60.md` against what is built: every difference is named

## Commands

While you build, run only this step's tests, one part at a time or two side by side with `VITEST_MAX_WORKERS=1` each (four CPUs; a test near its 5 s fails under more):

- `pnpm test packages/server/test/module-views`
- `pnpm test packages/server-admin packages/api-contract-admin`
- `pnpm test packages/runtime packages/blocks apps/client apps/admin`
- `pnpm test packages/api-contract packages/module-registry packages/records/test/store tools/modules tools/checks tools/perf`
- `pnpm bundle:report` alone

Never together: two commands of the browser stack, two that write `apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`). `pg_ctlcluster 16 main start` first if PostgreSQL is down. A command that may take over nine minutes: `bash autobuild/steps/tblk2.sh run <name> '<command>'`, started once; end your turn rather than ask again and again.

Last, when every code file is final, run every command named under "Done when" once more, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn. **You do not run `pnpm verify`.** The one whole run of this group of steps comes after this step's gate, on GitHub or in a worktree here, and the step does not end before it is green. A red one costs hours, so look beyond your own package first: `grep -rl` who imports or lists what you changed, and run those tests too. Never raise a limit, and never skip, loosen or repeat less of a test or a check.
A line the gate looks for in the report starts at the first column, without markup.
## For the reviewer

You did not see the work. Repeat the trial with a view of your own. Read the merge: is anything of TBLK1's last three steps lost or doubled? Do S01 to S13 hold on the merged code?
**You never run the full verify and never wait for one.** Is there a log `.tmp/tblk2/verify-TBLK2S14.log` that has ended (`grep -aE '^VERIFY-END| FAIL '` in it) and is red, repair the cause, also when it lies in an earlier step of the group, prove it with the test that failed and say so. Is there none, the run comes on the code as you leave it.
If you changed a file: this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass.

## Out of scope

- Pages, blocks, documents (S16), measuring (S15).
