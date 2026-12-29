Eight problems found in the new text, all repaired. None is in code; no line of another track was touched.

## Found and changed

Medium (a reader would have done the wrong thing):

1. `docs/RUNBOOK.md`: the command by hand had no `--if-new`. Run again on a `ready` release, it puts that release back to `importing` and reads it all anew. The command has `--if-new` now, and the text says what happens without it.
2. `docs/RUNBOOK.md`: "a removed release can only be imported anew" did not say that `--if-new`, and so the workflow, skips such a release. It says so now, also that Overture keeps a release online for 60 days only (`docs/research/finder-places.md`).
3. `docs/RUNBOOK.md`: "call the staff procedures on the admin app's API" could not be followed from the page alone. It gives the path, the form of the input and one call for the browser's console.
4. `docs/BUILD_REPORT.md` claimed that paging "through a whole country" was timed. The review of TLFCS17 timed the first 40 pages, once. It says that now.

Low:

5. `docs/RUNBOOK.md`, report lines: `<country> has no place in this release` appears in a dry run only; an import stops with an error, and running it again does not help. For missing countries, "run again" now says without `--countries` or with the missing ones.
6. `docs/RUNBOOK.md`, smaller gaps: `failed with 42P01` (migration missing), `already_undone`, the permission of undo, and what to do when the release in use lacks a file and no earlier one has its files.
7. `docs/HOWTO.md` sent the reader to a list of procedures in `coverage.test.ts`, which has none (it walks the contract). The lists are in `gate.test.ts`, `test/overrides/no-record-data.test.ts` and, for reading procedures, `READ_ONLY_PROCEDURES`; they are named now.
8. `docs/ARCHITECTURE.md`: a postal prefix of at most 3 characters was missing from the cases where `count` is exact. "32 MiB in memory" is the size of the unpacked text; what the parsed objects take was not measured, and the text says so.

## Checked

- The command as somebody with only the runbook: usage and exit code 2 for wrong options; the refusals of a bucket without a database address, of a bucket with a local database, and of a hosted database without a bucket; both database addresses are needed. No bucket, hosted database or internet was used. `--clean --dry-run` against the local database got as far as `failed with 42P01`, because that database lacks migration 3900. So a working import, activation, undo and clean were followed by reading the code and by the tests named below, not by hand. The call for the browser's console was compared with `testing.ts`, `gate.ts` and `app.ts`, not run in a browser.
- More than ten statements against the code: limits of page, cursor, salt and memory; the order of the walk; `sharedKey`; the states and rights of migrations 3900 and 3901; undo; crashes; clean; the three tries for a file; Norway's register; the workflow.
- Figures of KLF13, KLF13b, K1, K2, K4 and the fill rates against `autobuild/kpi.json`; the browser suite against `docs/acceptance/suites.json`; the verify and the earlier readings against TLFCS17's report. The limits named in `TLFCS17.review.md` are in the text.
- The two additions outside the brief (rows of the staff procedures, second threat row) agree with the contract and the workflow.
- `packages/server-admin/test/finder` and `tools/finder/test/command.test.ts`: 91 tests passed. After the tests vitest printed `close timed out after 10000ms`; I did not look into it.
- After the last change: `--only lint`, `--only check` and `findings.mjs --report` ok; `git diff --numstat` from the step's base has 0 removed lines in every file of `docs`. No full verify, as the brief says.
- A search of the added lines for model identifiers, e-mail addresses and common key forms found nothing. No frozen contract file changed and nothing was copied from elsewhere.

## Left as it is

`docs/ARCHITECTURE.md`, below the table of staff procedures, still says that `owner` holds "all eleven permissions". That was out of date before this track and is another track's text.
