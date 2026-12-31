No changes needed.

I read the brief, the whole diff, the engine of TLFCS06 (`packages/server-admin/src/finder`), migrations 3900 and 3901, the gate, the app and its audit.

Checked by running:

- **Tests of the step**, with `gate` and `overrides`: 17 files, 713 tests, all passed.
- `biome check` on the 11 files: clean. `node tools/verify.mjs --only typecheck`: ok (all from the cache).

Checked by reading:

- **Permission of the row.** `changes.undo` reads the row's kind and compares it with the permissions of the session's role inside the transaction, before anything is written or any state of the change is answered. Without the permission the answer is a bare `FORBIDDEN`, also for a change that is undone already or changed since. The kind comes from the stored row, never from the input, so an id of another kind gives no way round. An undo keeps the kind of the change it undid, so undoing the undo asks for the same permission.
- **What a reader learns.** `NOT_FOUND`, `FORBIDDEN` and `not_undoable` (unknown kind) say nothing that `changes.list` does not already show to `advertising.read`, which is the gate of both. `canUndo` depends on the kind, on `undone` and on the caller's own permissions only. The filter and the cursor are checked by form and passed as parameters; a cursor of no change gives an empty page.
- **Values in the list.** Support sees `before` and `after` of every kind, later prices and shares included. Design 9.7 gives the list to "read", so this is as designed.
- **Audit.** Both writes record their row on the transaction of the change; the app's second write after a success has the same id and adds nothing. A refusal rolls everything back and leaves no row. Both lists, and only they, are in `READ_ONLY_PROCEDURES`.
- **Errors.** Only the three known codes of the database function are translated; anything else is reported and answered as a plain 500.
- **Input.** The patterns for release and kind match the checks of the tables; the reason is counted as `char_length` counts it.
- **Shared tests.** `gate.test.ts`, `no-record-data.test.ts`, `coverage.test.ts` and `contract.test.ts` only have longer exact lists and added assertions. Nothing was loosened.
- **Done when.** Each item has a named case that asserts it. The failure case sees the change, the new release and the audit row inside the transaction before it fails. The five deviations in the builder's report hold.
- **Scope.** No frozen contract file changed, no copied file, no new package, no screen.

Not run by me: the full verify (one shared run, board order 159), `--only lint`, `--only check`, the wider isolation and security suites and `pnpm kpi:k2 --gate`, because no file changed. The builder's four wrong versions of the handlers were not repeated.

For later steps (nothing changed here):

- The builder's report has no line `Verify: exit 0`, which "Done when" asks for: it points to the shared run. The orchestrator adds it.
- TLFCS17: the table of staff procedures and permissions in `docs/ARCHITECTURE.md` (near `changeSets.*`) has no `finder.*` rows. The file is not in this step's list. Say there that `changes.undo` also asks for the permission of the change's kind.
- TLFG, TLFM: a new kind needs only its line in `FINDER_CHANGE_KINDS`, with the permission of the change itself, and a named case per role: the staff matrix sees only `advertising.read`.
