No changes needed.

I read the brief, the whole diff, migration 3900, the TLFC section of `docs/DECISIONS.md` and what TLFCS15 expects from this step.

Checked by running:

- **Tests of the step.** The brief's `pnpm test ...` line: 28 files, 786 tests, all passed. `pnpm db:migrate --target test`: 0 files applied. `pnpm check:migrations`: ok, 148 files.
- **Phases.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- **Switches and undos at once.** A scratch test (not kept) let 12 loops switch and undo at random for 1.5 s, over the 4 connections of the admin pool: 124 switches, 68 undone, 154 `changed_since`, 73 `already_undone`, 111 `CATALOGUE_CHANGED`. No deadlock and no other error. The rows with `undo_of` were exactly the 68 undone, and the rows of the record add up to the release in use at the end, so no switch happened without its row.

Checked by reading (what the brief asks the reviewer to try has a case in `packages/server-admin/test/finder/changes.test.ts`, each run above):

- **Only `advertising.read`:** `forbidden`, and both tables are unchanged; also with every permission but `advertising.manage`.
- **A kind nobody knows:** `not_undoable`, `constructor` too (`Object.hasOwn`).
- **A value that came back in the meantime:** `undone`, once. This follows the contract ("when the present value still is `after`") and is in `docs/DECISIONS.md`.
- **Two undos at once:** the insert waits at the unique index. `on conflict (undo_of) do nothing` gives the same answers as a caught unique violation. The waiting cases prove the wait: `pollUntil` throws when nobody waits.
- **A reason of 501 characters:** refused by the table (23514), nothing written.
- **Order of locks.** An undo takes its index entry, then the catalogue; a switch takes the catalogue, then writes a row without `undo_of`, which waits for nobody. They cannot wait for each other.
- **Rights.** `erp_admin` holds select and insert only, `erp_client` and `public` nothing. The grant names only `owner` and `support`, only adds names, and changes nothing the second time.
- **Tests.** The changed numbers in `staff-roles.test.ts` follow from the added grant; nothing was loosened. `savedRows` saves the catalogue alone unless told otherwise, and `holdFinderCatalogue` saves both tables.
- **Scope.** The nine deviations in the builder's report are sound. No frozen contract file changed, no copied file, no new package.

Not run by me: the full verify, the isolation suite and `pnpm kpi:k2 --gate`, because no file changed. The builder's log ends with `VERIFY-END exit 0 in 1853 s`.

For later steps (nothing changed here):

- TLFCS15: a reason that is empty or too long is thrown as 23514, not answered, so the procedure must check it first, as its brief says. The table counts characters, JavaScript's `length` counts code units; a limit of 500 by `length` is the stricter one and safe.
- TLFCS15: `undone` of a change stays true after its undo was itself undone; the last undo is then the row that can be undone.
- TLFCS15: an undo gets its `created_at` before it waits for the catalogue. When it waits behind a switch and still succeeds, the list can show the two in the wrong order, by milliseconds. Only the display is affected; the brief requires the insert to come first.
