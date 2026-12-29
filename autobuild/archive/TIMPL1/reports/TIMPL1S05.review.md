# Review of TIMPL1S05: Leaving and restoring

No changes needed. No code and no test was changed, so the builder's full `pnpm verify` stands and was not run again.

## Checked by reading

- **The table of the brief.** Every title is there with the asked input and result. `deleting:` compares B's two rows and the profile as whole rows of text, looks for the planted words in every table of `platform`, asks the signature again, then lets B withdraw. B's offer has a text of its own, so the last withdrawal is tested where the texts differ (L9).
- **The restores are real.** A record written just before each real run is gone after it, `swappedAt` is set, and the run ends `done`. In `case 25:` the fake source takes the newest capture at or before the asked moment (`src/restore/fake.ts`), which is the one made while the offer was published, not the older one of `beforeAll`.
- **The two lines of S03** (`delete.ts`, `restore/outside.ts`) are present and unchanged by the step.
- **The deviation is right.** `RESTORE_OUTSIDE` is used in no source file but its own, so the engine does not act on it. The assertion that it says `keep` is what makes the restore titles fail without the line; the row comparisons alone would pass. The report and `docs/DECISIONS.md` say so.
- **Time limits.** The file sets 120 s for its hooks and its three restore cases, as the whole-restore files of `test/restore` do. I read the brief's "No timeout, retry or sleep" as a ban on raising limits to get a pass. In the builder's full run the slowest case took 8.1 s.
- **Isolation and clean-up.** Its own restore tag, its own names; profiles removed by id. After my run no profile of this file and no capture or run copy of its tag was left.
- **Scope.** One test file, two decision lines, the builder's report. No stub, screen or copied file, so no row in `THIRD_PARTY.md` is due. `packages/intake` is unchanged.

## Not repeated

- The two runs with a line taken out. They mean editing source files, and the gate compares the files' times with the full run. By reading, both claims hold: the foreign key of the offers to `platform.tenants` has no cascade, so the deletion must fail, and `toBe('keep')` fails on a missing entry.

## Checks run

The step's gate, printed as the brief says, every command exit 0:

- `report`, `verify`, `kept` and the decision line: ok.
- `static`: typecheck, lint and check ok.
- `cases` on `leaving.test.ts`: 6 cases passed.
- `pnpm test packages/server-admin/test/export-delete packages/server-admin/test/restore`: 15 files, 144 tests passed.
- `git status --porcelain autobuild/steps autobuild/plan.json` prints nothing.

Frozen files changed: none.
