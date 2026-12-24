STATUS: DONE

# TLFCS15: staff procedures, catalogue and changes

Verify: exit 0
1434 s, one full verify shared by TLFCS07 to TLFCS16 (board order 159) on git tree 577158519ce55ea74f7d519ea7aa32663a6814be, which holds the code of all ten; this step's files are unchanged since.

## Built

- `packages/api-contract-admin/src/finder.ts`: the group `finder` with `catalogue.list`, `catalogue.activate`, `changes.list`, `changes.undo`; one line each in `contract.ts` and `index.ts`.
- `packages/server-admin/src/procedures/finder.ts`: the four handlers, wired in `procedures/index.ts`; both lists in `READ_ONLY_PROCEDURES` (`audit.ts`).
- `packages/server-admin/test/finder/procedures.test.ts`: 19 cases. The lists in `contract.test.ts` and `coverage.test.ts` name the new group and permission.

## Done when

The brief's `pnpm test` line, with `gate/gate.test.ts` and `overrides/no-record-data.test.ts` added: exit 0, `Test Files 13 passed (13)`, `Tests 673 passed (673)`. The cases named here are in `procedures.test.ts`.

- **Permission cases for all four.**
  - owner, and a role with `advertising.read` and `.manage`: "%s: reads, switches and undoes".
  - support: "support: reads both lists, cannot switch, cannot undo a catalogue change; nothing written" compares both tables before and after and finds no audit row.
  - only `usage.read`, and no session: "no session: 401 on all four; a role with only usage.read: 403 on all four; nothing written".
  - beyond the brief: `advertising.manage` alone switches, but neither reads nor undoes.
- **Activate, undo, undo of the undo.** "every tenant reads the right release after each; three changes, three audit rows" asks `finder_catalogue_active()` as the client role after each of the three.
- **A failure after the change.** "a failure after the change leaves no change row, no audit row and the old release": for the switch and for the undo, the audit row is written in the transaction, seen there, and then the transaction fails.
- **Every refusal has a case and leaves no audit row.** Switch: unknown, malformed, importing, files removed, poor reason, somebody else faster (two open transactions). Undo: unknown, malformed id, poor reason, `changed_since`, `already_undone`, `not_undoable`, no permission. Lists: malformed kind and cursor.
- **The permission of a kind.** The cases above, and "each kind asks for its own permission: that of another kind does not help": a second kind that needs `plans.write` exists for that one case; each of two roles can undo only its own kind, and `canUndo` says the same.
- **No answer holds a tenant's name or id.** The inputs and outputs in the contract have no field with "tenant" in it, and the list cases compare whole answers. `no-record-data.test.ts` calls all four.
- **The three phases and the full verify.** Not run by me: they run once for all steps (board order 159). What I ran for my files: `tsc --noEmit` in `packages/api-contract-admin`, `packages/server-admin` and `apps/admin`, `biome check`, and the checks `no-crm-code`, `contract`, `feature-keys`, `imports`, `auth-imports`: exit 0 each.

**Do the tests notice a mistake?** Four wrong versions of the handlers, in a tree of their own, each made at least one case fail: the audit row outside the transaction of the switch; the same for the undo; an undo that does not look at the person's permissions; `canUndo` without the permission.

**Lock time.** The slowest case that holds the shared lock took 180 ms (18 of the 19 cases timed; the case with two kinds was added afterwards and not timed).

Points from earlier reviews:

- The handler checks the reason itself, 3 to 500 characters as this brief says, before the database is asked.
- The list goes by `state`: `activatedAt` is null for `importing` and `ready`, tested with a release that was in use once and is imported anew.
- `afterAll(removeSupportStaff)`: no function of that name is in this tree, and `procedures.test.ts` makes no staff member; its sessions are given to `adminTestApp`, so nothing is left in `staff."user"`. Its audit rows stay in `erp_test`, as those of other suites do.

## Deviations:

1. Two test files outside "Owns" got added lines, because they list every staff procedure and would be red: `packages/server-admin/test/gate/gate.test.ts` (four names) and `packages/server-admin/test/overrides/no-record-data.test.ts` (four inputs, and assertions that both writes are refused and both lists answer).
2. "Already in use: the same answer again": the repeated call answers `previous` = the release itself, because `activateCatalogue` (TLFCS06) answers what was in use when the call came. No new change row; the call is audited like every successful one.
3. The counts per country and `places` can be null in the contract, for a figure nobody noted.
4. The decision lines are in `.tmp/decisions/TLFCS15.md`, not yet in `docs/DECISIONS.md`.
5. The brief asks for a line for `autobuild/UI_DEFERRED.md`; board order 79 forbids it, so the screen is named below only.

## Screens owed:

Staff page of the place catalogue and the platform's changes: the releases with state, days and counts per country, "put into use" with a reason; the changes by kind, with before, after, reason and person, and an undo with a reason where `canUndo` is true. Procedures: `finder.catalogue.list`, `finder.catalogue.activate`, `finder.changes.list`, `finder.changes.undo`.

## Reused

`activateCatalogue`, `undoFinderChange`, `listFinderChanges`, `finderChangeKind` (TLFCS06), `context.audit.record`, `holdFinderCatalogue`, `adminTestApp`. No outside code was searched for: this is specific to the platform (rule 14). No package was added. `defineRules` of part 46 is not in this tree; check again after a merge of `main`.

## Skipped:

None: nothing here needs an account, a key or a live check.
