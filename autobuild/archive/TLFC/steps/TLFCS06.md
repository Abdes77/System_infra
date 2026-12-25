# TLFCS06 · Migration 3901: the platform's own record of changes, and undo

## Outcome

Every change that holds for all tenants of lead finding (a price, a rule, a switch, the catalogue in use) leaves a row with before, after, reason
and person, written in the same transaction, and can be undone from it. Switching the catalogue is the first kind; TLFG and TLFM add theirs by one line.

## Read

- docs/design/part-39.md section 9.8 "Undo"; autobuild/SPEC.md Q39.209
- packages/db/migrations/platform/3900_finder_catalogues.sql and packages/db/test/finder-catalogue.ts (TLFCS05); packages/db/migrations/platform/1205_fleet_staff_permissions.sql
- docs/HOWTO.md "Add a staff permission"; packages/api-contract-admin/src/roles.ts; packages/api-contract-admin/test/contract.test.ts lines 150 to 180
- packages/db/test/platform/staff-roles.test.ts (it replays 1200, 1201 and 1205 and compares with the code: your grant joins those lists)
- packages/server-admin/src/procedures/design.ts (a platform change in one transaction), packages/server-admin/src/credits/index.ts (the shape of an engine folder)

## Contract

Design 9.8, word for word: "**Undo.** Undone from the tenant's journal: a share, a plan version, a mode, callers. From the platform's record (`finder_changes`, with before, after, reason and
person): a price, a rule, a switch, the catalogue in use. An approval is withdrawn, not undone. **Not undone, and said so there:** a letter that was sent, a call that was made. Undoing a stop is not offered."

`packages/db/migrations/platform/3901_finder_changes.sql`, design section 8: `platform.finder_changes`, key `(id)`: "`kind text`, `subject text`, `before jsonb`, `after jsonb`, `reason text`, `by uuid`, `undo_of uuid`; insert
only", and `created_at`. `kind` `^[a-z][a-z_]{1,39}$`, `subject` 1 to 200 and `reason` 1 to 500 characters, `undo_of` unique and referencing the table, an index for newest first. `erp_admin`: `select, insert` only;
`erp_client` and `public`: nothing. The same file ends with the grant of the staff permissions, written as 1205 does and safe to run twice: `advertising.read` to `owner` and `support`, `advertising.manage` to `owner`.

`packages/server-admin/src/finder/changes.ts`:

```ts
export interface FinderChange { kind: string; subject: string; before: unknown; after: unknown; reason: string; by: string }
/** In the transaction of the change itself; answers the id. */
export function noteFinderChange(tx: SqlRunner, change: FinderChange): Promise<string>;
export interface FinderChangeKind {
  /** The staff permission the change itself needs; undoing needs the same. */
  permission: StaffPermission;
  /** Puts `before` back when the present value still is `after`; reads the present value under a lock. */
  undo(tx: SqlRunner, change: { subject: string; before: unknown; after: unknown }, by: string): Promise<'undone' | 'changed_since' | 'not_undoable'>;
}
export type UndoResult = { ok: true; id: string } | { ok: false; because: 'not_found' | 'forbidden' | 'not_undoable' | 'already_undone' | 'changed_since' };
export function undoFinderChange(id: string, ctx: { by: string; reason: string; permissions: readonly string[]; recorded?: (tx: SqlRunner) => Promise<void> }): Promise<UndoResult>;
export function listFinderChanges(q: { kind?: string; cursor: string | null; limit: number }): Promise<{ changes: FinderChangeRow[]; next: string | null }>;
```

- The kinds are a constant record `FINDER_CHANGE_KINDS` in `finder/kinds.ts`, one line a kind, no registration at run time: a kind missing in one process would make its changes impossible to undo there.
- `undoFinderChange` works in one admin transaction, in this order: read the row (`not_found`), the permission of its kind (`forbidden`; a kind nobody knows: `not_undoable`), **insert the new row** with before and after exchanged and
  `undo_of` (a unique violation: `already_undone`), then the kind's `undo` (any answer but `undone` rolls everything back, the new row included), then `recorded(tx)` (the staff audit row). The insert comes first so that of two at once
  the second waits at the index and hears `already_undone`; after the kind's `undo` it would hear `changed_since`. An undo is a change itself and can be undone.
- `finder/catalogue.ts`: `activateCatalogue(tx, { release, reason, by })` → `{ previous }`: reads the active release, calls `platform_api.finder_catalogue_activate(release, active)`, notes kind `catalogue`, subject `places`, before
  and after `{ release }` or null. Its kind's `undo` calls the function with `p_expected` = after; `CATALOGUE_CHANGED` → `changed_since`; `CATALOGUE_NOT_READY` (the files were removed) → `not_undoable`.
- Permissions: `advertising.read` ("Read advertising", "See manager accounts, advertising funds and fees.") and `advertising.manage` ("Manage advertising", "Change how advertising and lead finding run.")
  at the end of `STAFF_PERMISSIONS`, `advertising.read` in `STAFF_ROLES.support`, labels in the `admin` namespace, `ar-XB` by `pnpm i18n:test-language`. Tracks TADH, TADY and TADS
  add the same names: if a merge of `main` already brought one, keep theirs. `advertising.money` is not added: no procedure of this track names it (settled, docs/DECISIONS.md).

## Owns

- packages/db/migrations/platform/3901_finder_changes.sql, packages/db/test/platform/finder-changes.test.ts, packages/server-admin/src/finder/**, packages/server-admin/test/finder/changes.test.ts
- packages/db/test/finder-catalogue.ts (TLFCS05): `holdFinderCatalogue` now also saves the rows of `finder_changes` and puts them back, as the migrator (the table is insert-only for `erp_admin`)
- Added lines only: packages/db/src/schema/platform.ts, packages/api-contract-admin/src/roles.ts, packages/api-contract-admin/test/contract.test.ts (the support list), packages/db/test/platform/staff-roles.test.ts, packages/i18n/locales/{en,ar-XB}.json

## Rules of this track

- What wins: design section 9 (quoted here), then `autobuild/SPEC.md`, then this brief. If the code differs from what this
  brief says about it, do the closest correct thing and write it under `Deviations:`.
- Tests use stand-ins only. Never run: the import against a real bucket or a hosted database, a hosted migration, a call to
  Norway's register. Such a command goes to docs/HUMAN_TODO.md. No key is printed or committed.
- `pnpm check` refuses the words company, companies, contact and deal in code and strings of `packages/*/src` (JSON files
  are not read): write `business`, `legal_person`, `approach`.
- The database `erp_test` is shared by every test file. A test that commits a row in `platform.finder_catalogues` or
  `platform.finder_changes` there holds the lock of `packages/db/test/finder-catalogue.ts` (made in TLFCS05) for that one case,
  at most 1 second; better is a transaction that is rolled back. Tests of the import use a database of their own.
- Test limits are vitest's own: 5 s a case, 10 s a hook. Everything runs two to three times slower in a full verify, so plan for
  at most 2 s; only the creation of a database may set its hook's timeout (180 s, as `tools/perf/test/resplit.test.ts` does).
- Decisions: lines `- <step id>: ...` at the end of the section `## Final build, track TLFC` of docs/DECISIONS.md. The section is
  there and holds what was settled while planning: read it, do not repeat it. No other line of that file changes.
- No screen, no browser test, no new package beyond what this brief names, no limit raised, no test loosened. Use code of
  the repository before writing your own (builder rules 14 and 15); the report says what was reused.

## Interfaces

- Consumes `finder_catalogue_activate` and `holdFinderCatalogue` (TLFCS05). TLFCS15 calls the four functions; TLFG and TLFM add lines to `kinds.ts`.

## Commands

First `pg_ctlcluster 16 main start` (already running is fine), then
`pnpm db:migrate --target test && pnpm test packages/server-admin/test/finder packages/db/test/platform packages/db/test/security packages/server-admin/test/staff-roles packages/api-contract-admin packages/i18n apps/admin/test/staff-catalog.test.ts`, `pnpm check:migrations`,
`pnpm exec biome check --write <your files>`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Last, when every file is final, one full verify to its end, in the background, with the container to itself and nothing
edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tlfc; cat > .tmp/tlfc/verify.sh <<'SH'
L=.tmp/tlfc/verify-$1.log; s=$(date +%s); pnpm verify > $L 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tlfc/verify.sh TLFCS06 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS06.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS06.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report
gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. The gate refuses a log that is older than a
changed file outside `autobuild/` and `docs/`: edit after the run means run again. A red test outside this step: write it
to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that
test.

## Done when

- noted and undone in one transaction each: a failure after the note leaves neither the change nor its row
- each answer of `UndoResult` has a case (files removed: `not_undoable`; a second undo later: `already_undone`); an undo is undone; the first activation of all is undone to none
- 20 undos of one change at once: one row with `undo_of`, 19 `already_undone`; an undo while another activation runs is `undone` or `changed_since`, never a swap nobody asked for
- as `erp_admin`, update and delete on `finder_changes` are refused; as `erp_client`, everything
- `apps/admin/test/staff-catalog.test.ts` finds label and description of both names in `en` and `ar-XB`; the grant run twice changes nothing the second time and keeps a role edited by staff; the seeded rows equal `STAFF_ROLES`
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0`

## For the reviewer

You did not see the work. This step adds permissions and a way to turn back a change that holds for every tenant. Try: undoing with only `advertising.read`, a kind nobody knows, a change whose value came back in the meantime, two undos at once, a reason of 501 characters.
If you changed a file, run the step's tests, the three `--only` phases, `pnpm test packages/server/test/isolation packages/db/test/security` and
`pnpm kpi:k2 --gate` again; the full verify is run again by TLFCS17 (this replaces "keep pnpm verify passing" of your prompt). This step is also part of the
combined review on Fable that the track session starts before TLFCS17 (`autobuild/steps/TLFC-fable-review.md`); it does not replace yours.

## Out of scope

- The procedures (TLFCS15), prices, rules and switches (TLFM, TLFG), the journal of a tenant (TLFS).
