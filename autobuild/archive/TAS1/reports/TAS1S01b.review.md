# TAS1S01b · Review

No changes needed.

## What was checked

- **Limits against later writes.** The outcome sections of the briefs TAS1S02b to TAS1S08 were read in full, and TAS1S09a to TAS1S15 searched for the columns concerned. No write named there is refused by a check: `typed` (200 ranges, 10,400 bytes), `place` (three uuids), `parts` (components, pages, proposal ids; the text of an answer goes into the message), `permit` (`asked`, `none`, `given`), `access_digest` and `turn_key` (sha-256 in lower-case hex; `accessDigest` read), `yes_*` (both in one write), `expires_at` (both times from the database's clock), `depends_on` (at most 19), kind `action` (procedure and input only).
- **Order of the checks.** The check on the JSON type comes before the counting and measuring ones by name, for every column; the `strict` path never meets a value that is no object.
- **Locks, statement by statement.** 4611: `ACCESS EXCLUSIVE`, constant or no defaults, `drop not null`, checks `not valid`: nothing reads or rewrites the rows. 4612: unchanged, outside a transaction. 4613: only `validate constraint`, in a transaction of its own (`applyFile` opens one for each file). The twelve names equal those added in 4611.
- **Typed text.** The export leaves out `TRANSIENT_TABLES`; `keepStep` counts `keep` tables only; the restore stages neither. `erp_admin` has no grant on the table, and of the seven definer functions it may call none returns rows of it. `scrubError` writes the stack of an error, not PostgreSQL's `detail`, which holds the refused row.
- **Tests.** For both tables the list of broken checks is compared with the catalog; the archive case has a control marker; the restore case requires at least one live turn. The change to `swap.test.ts`, outside "Owns", adds the table to a real restore and loosens nothing.
- **Frozen paths.** No contract test, no file of `packages/server/src` or `packages/server/test/ai`, and not 4612 was changed.
- **Local databases.** All six that hold these migrations have the checksums of the present files; the test database has no open check.

## What was run

- The five test files of the step in `packages/db`, `packages/server` and `export-delete`: 128 passed. The slow upgrade test: 3 passed. `swap.test.ts` and `packages/server/test/ai`: 803 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run again: the full `pnpm verify` (the builder's log ends with exit 0 in 2042 s), `pnpm kpi:k1`, `pnpm kpi:k4`.

## Notes, nothing changed

- Minor: `docs/HOWTO.md`, "Add a proposal kind", still shows `add constraint ... not valid` and `validate constraint` in one file, the pattern this step repaired, and an example list without `action`. The step may add one line to that file only, elsewhere; TAS1S15 writes in HOWTO and can correct it.
- The report's K4 figure (0 failed of 5105) is the row labelled `S083` in `docs/KPI_LOG.md`, the default label of `tools/kpi/k4.mjs`; the row `TAS1S01b` is another run (0 failed of 5115).
- `autobuild/state.json` was already modified when the review began; it was not touched.
