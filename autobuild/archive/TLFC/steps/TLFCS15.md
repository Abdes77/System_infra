# TLFCS15 · Staff procedures: catalogue and changes

## Outcome

Staff can see the releases with their counts per country and days, put one into use with a reason, see every change that holds for the whole platform, and undo one.

## Read

- docs/design/part-39.md section 9.7, "Staff"; autobuild/SPEC.md Q39.209
- packages/server-admin/src/finder/** (TLFCS06); packages/server-admin/src/procedures/{design,credits,index,base}.ts; packages/server-admin/src/audit.ts (`READ_ONLY_PROCEDURES`, `record`)
- packages/api-contract-admin/src/contract.ts lines 1195 to 1260 and its last 35; packages/api-contract/src/errors.ts lines 30 to 50
- packages/server-admin/test/fleet/permissions.test.ts; packages/server-admin/test/coverage.test.ts lines 110 to 130; packages/api-contract-admin/test/contract.test.ts lines 24 to 60

## Contract

Design 9.7, `admin.finder.*`, "the four staff packages …, journal and staff audit row for each change. No new permission: it is managed as one thing with advertising":

| Procedures | Permission | Track |
| --- | --- | --- |
| `catalogue.list`, `.activate` | read; manage | TLFC |
| `changes.list`, `.undo` (platform-wide: prices, rules, switches, catalogue) | read; as the change itself | TLFC |

In the contract the group is `finder` (`packages/api-contract-admin/src/finder.ts`, one line in `contract.ts`), paths `finder.catalogue.list` and so on:

- `catalogue.list` (`advertising.read`): `{}` → `{ releases: { release, source, state, places, countries: { country, places, withSite, withPhone, packedBytes }[], importedAt, activatedAt, filesRemoved }[] }`, newest first, at most 60.
- `catalogue.activate` (`advertising.manage`): `{ release, reason }` → `{ release, previous }`. `activateCatalogue` and the audit row in one transaction, target `finder:catalogue`. Unknown: `NOT_FOUND`; importing or files removed: `VALIDATION` with `[{ path: 'release', code: 'not_ready' }]`; someone else was
  faster: `CONFLICT` with `reason: 'changed_since'`; already in use: the same answer again, without a new row in `finder_changes`.
- `changes.list` (`advertising.read`): `{ kind?, cursor? }` → `{ changes: { id, kind, subject, before, after, reason, by, at, undoOf, undone, canUndo }[], next }`, 50 a page, newest first. `canUndo`: the kind is known, it is not undone, and this person holds the kind's permission.
- `changes.undo`: `{ id, reason }` → `{ id }` of the new row. A contract names one permission: the gate asks `advertising.read`, and the handler then asks the permission of the change's kind (`undoFinderChange` with `context.permissions`): `FORBIDDEN` without it, and nothing changed.
  So a role that holds only a kind's permission and not `advertising.read` cannot undo: slightly narrower than the design (settled, docs/DECISIONS.md).
  `not_found` → `NOT_FOUND`; the others → `CONFLICT` with the reason. The audit row (target `finder:change:<id>`) commits with the undo.
- `reason` in both: 3 to 500 characters after trimming, else `VALIDATION`. A malformed id is `VALIDATION` before the database is asked.
- Both `list` procedures join `READ_ONLY_PROCEDURES`. No tenant procedure is added, so no isolation input and no row for the assistant (`defineRules`); if `defineRules` of part 46 came with a merge of `main`, check that it does not ask for staff procedures.

## Owns

- packages/api-contract-admin/src/finder.ts, packages/server-admin/src/procedures/finder.ts, packages/server-admin/test/finder/procedures.test.ts
- Added lines only: packages/api-contract-admin/src/{contract,index}.ts, packages/api-contract-admin/test/contract.test.ts (group list), packages/server-admin/src/procedures/index.ts, packages/server-admin/src/audit.ts, packages/server-admin/test/coverage.test.ts (`advertising.manage` in the list of what support lacks)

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

- Consumes TLFCS06. TLFG, TLFS, TLFM, TLFP and TLFZ add their groups under `finder`.

## Commands

First `pg_ctlcluster 16 main start` (already running is fine), then
`pnpm test packages/server-admin/test/finder packages/server-admin/test/staff-roles packages/server-admin/test/coverage.test.ts packages/server/test/isolation/staff.test.ts packages/api-contract-admin`,
`pnpm exec biome check --write <your files>`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Last, when every file is final, one full verify to its end, in the background, with the container to itself and nothing
edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tlfc; cat > .tmp/tlfc/verify.sh <<'SH'
L=.tmp/tlfc/verify-$1.log; s=$(date +%s); pnpm verify > $L 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tlfc/verify.sh TLFCS15 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS15.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS15.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report
gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. The gate refuses a log that is older than a
changed file outside `autobuild/` and `docs/`: edit after the run means run again. A red test outside this step: write it
to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that
test.

## Done when

- permission cases for all four: owner; support (reads both lists, is refused `activate`, and is refused `undo` of a catalogue change with nothing written); a role with only `usage.read`; a role with `advertising.read` and `.manage`; no session
- activate, then undo, then undo of the undo: `finder_catalogue_active()` answers the right release after each, with three change rows and three audit rows
- a failure after the change leaves no change row, no audit row and the old release; every refusal above has a case and leaves no audit row
- the permission of a kind is proven by the named cases of `procedures.test.ts`, one per role above: the staff matrix (`staff-roles/matrix.test.ts`) and `coverage.test.ts` see only the gate's `advertising.read`, and `pnpm kpi:k2` does not run staff procedures at all
- no answer holds a tenant's name or id
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0`

## For the reviewer

You did not see the work. Permissions are the point. Try to undo a change without the permission of its kind, also by an id of another kind, and look whether `canUndo` or an error tells more than `advertising.read` may know.
If you changed a file, run the step's tests, the three `--only` phases, `pnpm test packages/server/test/isolation packages/db/test/security` and
`pnpm kpi:k2 --gate` again; the full verify is run again by TLFCS17 (this replaces "keep pnpm verify passing" of your prompt). This step is also part of the
combined review on Fable that the track session starts before TLFCS17 (`autobuild/steps/TLFC-fable-review.md`); it does not replace yours.

## Out of scope

- Screens (none; a line for autobuild/UI_DEFERRED.md goes into the report: staff page of the catalogue and the changes, with these four procedures), prices, switches and rules.
