STATUS: DONE

# TLFCS13: the command: import, only when new, and clean

Verify: exit 0
1434 s, one full verify shared by TLFCS07 to TLFCS16 (board order 159) on git tree 577158519ce55ea74f7d519ea7aa32663a6814be, which holds the code of all ten; this step's files are unchanged since.

## Built

- `tools/finder/places-import.mjs`: `placesImport({ argv, env, log, error, seams })` gives the exit code; `USAGE`; runs itself when started.
- `tools/finder/clean.mjs`: `cleanReleases` (under the lock of TLFCS12, on its connection, so at `read committed`), `releasesToClean` (reads only, for `--clean --dry-run`).
- `tools/finder/test/command.test.ts` (48 cases), `tools/finder/test/clean.test.ts` (13 cases); `package.json`, the one line `finder:import`.

Changed after the draft:

- The case "takes the newest release ..." was red (`expected undefined to be 'ready'`): it counted on an earlier content of TLFCS10's fixture. **The fixture is not wrong**: the brief of TLFCS10 asks for a stored answer, and its own test covers the order. The case now has a small list of its own (a later number of an earlier day; `.10` before `.9`, as the bucket sorts) and also takes the newest of the stored answer.
- The tests reach no other database, no bucket and no network, whatever check of the command fails: the command opens its connection through a seam that refuses every address but the test's own. Tried with both guards off: 2 cases red, "a test asked for another database".

Reused: `parseArgs`, `commandEnv`, `loadDbEnv`, `connect`, `isMain`, `withFinderLock`, `runImport`, `latestRelease`, `openRelease`, `openFinderStore`, and the test support of TLFCS12 and TLFCS10. No new package. Nothing generic was built, so nothing was searched for (rule 14).

## Done when

`pnpm test tools/finder/test/command.test.ts tools/finder/test/clean.test.ts`: exit 0, `Tests 61 passed (61)`. `pnpm test tools/finder`: exit 0, `Test Files 15 passed (15)`, `Tests 321 passed (321)`. `pnpm exec biome check` on the five files: no fixes.

- **`--if-new`, a case for each state**: unknown, `importing`, `ready`, `active`, `old`, and cleaned (`ready`, `old`, `importing`), each comparing row and files. For `ready`, `active` and `old` somebody else holds the lock meanwhile, and it does not mind.
- **Clean beside import, both orders**: "a clean-up beside an import ends with 1 and removes nothing", "an import beside a clean-up ends with 1 and writes nothing".
- **Crash between mark and removal**: "after 0 ... 6 files is finished by the next", seven cases.
- **What `--clean` keeps and removes**: "keeps the release in use, the one before it and newer ones, and removes the others"; a marked release answers `CATALOGUE_NOT_READY` when activated.
- **The variables of the workflow**: "are those of the workflow and no others: import, nothing new, clean"; without each of five variables exit 1 and one line that names it, the tenant one among them.
- **Usage errors exit 2**: 18 cases. **`--dry-run` writes nothing**: two cases, with a store that must not be used and the lock taken by another. **The report's sums**: "has the sums of runImport, printed and in the file". **`latest`**: see above.
- **In process**: all cases but one; that one starts the line of `package.json` as a real process.
- **Three phases and full verify**: not run by this step in this tree; they run once for all steps afterwards. In the draft's tree the three phases ended with exit 0.

In the draft the tests also turned red when files were removed before the mark (11 cases).

## Deviations

- Refused with exit 1, beyond the brief: `FINDER_S3_BUCKET` with a local set (`--target`, or no database address given), because by the rows of a local database `--clean` could remove the files in use; and a database that is not local without `FINDER_S3_BUCKET`.
- Usage errors, beyond the brief: `--source` with `latest`, a country that is not open, a missing source folder, a report path that cannot be a file.
- No report file when no import began: nothing new, refused, lock taken, `--dry-run`. The workflow of TLFCS16 allows for that. A failed import writes one.
- After `--countries` each open country still missing also gets an `ATTENTION:` line; exit 0 as the brief says.
- Files missing or changed at the last check: exit 1. Report not writable at the end: exit 1, though the release is ready.
- `--dry-run` needs a working folder, `.tmp/finder-import/dry-run-*`, and removes it; a killed dry run leaves it there.
- `releasesToClean` repeats the rule of `finder_catalogue_clean` in a SELECT, because the function cannot be asked without marking.

## Not proven

- A real bucket, a hosted database, the real list of releases. The killed clean-up is a store that stops and a closed connection, not a real signal; inside one lot of 1,000 files of the bucket it is not tested.
- No tsconfig covers `tools/`, so the typecheck phase does not see these files.

## For the reviewer

- When the lock is lost while the files of one release are being removed, the store cannot be stopped within that release. An import of that same release begun in that moment could lose new files. The clean-up then ends with 1, and the import looks at every file before `ready`; a removal that lands after that look is not caught.
- Every `--clean` names releases marked earlier again, with 0 files.

## Skipped

- No real run (never here): it is item 39.TLFC-1 of `docs/HUMAN_TODO.md`, written by TLFCS16; nothing to add there.
- Decision lines: `.tmp/decisions/TLFCS13.md`.

## Not yet done

- The independent review of this step.
