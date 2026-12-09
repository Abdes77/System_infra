# T12A merge of main: independent review (Fable)

Reviewed at merge commit `1407c36` on `claude/final-build-t12a` (`origin/main` merged into the
track "staff roles as data"), as the independent review that `docs/REQUIREMENTS.md` section 12
asks for a change to permissions. I did not see the merge being made. Read: `git diff 1407c36^1
1407c36` and `git diff 1407c36^2 1407c36` for the files the merge resolved (the list of
`git diff-tree --cc 1407c36`), the code around them, and the last line of `docs/DECISIONS.md` as a
list of claims to check. Nothing is committed; the changes below are in the working tree.

## Result

No defect in tenant isolation, sign-in or the permission gate. The merge is sound: main's four
names are in the vocabulary, the gate, the rules and the matrix follow them without a change, and
migration 1201 does what it says. One repair of product code (the sidebar), and tests for three
things the merge claimed and no test showed.

| # | Found | Serious | Done |
| --- | --- | --- | --- |
| 1 | The sidebar offered Operations to every role. On `main` that was right (both roles held `jobs.read`); with roles as rows a custom role or an edited `support` can lack it, and the entry led to a page that only says "not allowed". Not a hole: the gate refuses the calls either way. | minor, behaviour | repaired, with a test |
| 2 | "1201 never widens a custom role" had no test; the cases of 1201 only read `owner` and `support`. | minor, tests | 1 case added |
| 3 | "`support`'s row and `STAFF_ROLES.support` agree after 1201" was shown only by the committed rows of the test database, not for the two real starting points (rows as 1200 inserted them; rows as main's seed wrote them). | minor, tests | 2 cases added |
| 4 | Main's names under the track's rules were tested on neither side: a custom role holding them at the gate (the matrix's custom role holds only `usage.read`, so for `jobs.*` and `credits.*` it shows refusals only), and the delegation rule for them. | minor, tests | 1 file added |
| 5 | Migration 1201 sets `updated_at` and leaves `updated_by` of an edited `support` row as it was, so the pair then names a staff user for a change the migration made. | note | not changed, see below |

## Repair

**1. Operations only with `jobs.read`** (`apps/admin/src/views/shell.tsx`). The entry is now
conditional like Service credits (`credits.read`) and Staff (`staff.manage`). The page keeps its
own check for a direct address. Tenants, Templates and Upgrades stay unconditional: both sides
had them so before the merge, and the track's reviews accepted that with custom roles, so they
are not part of what the merge resolved.

- Test: `apps/admin/src/views/shell.test.tsx` (new, 7 cases): the links of the sidebar for a role
  with none of the three names, with each one alone, with the manage names only, with all three,
  and their catalog labels. Shown to have teeth: against the shell of `1407c36` four of the seven
  fail; the repaired file was put back afterwards.
- `e2e/admin/staff-roles.spec.ts`: the staff member of the custom role (`tenants.read` only) has
  no "Operations" and no "Service credits" link, next to the existing "no Staff link".
- One line at the end of `docs/DECISIONS.md`; one paragraph at the end of the track's section of
  `docs/ARCHITECTURE.md` (it also names migration 1201, which the section did not).

## Tests added without a change of code

- `packages/db/test/platform/staff-roles.test.ts`, three cases in the block of migration 1201:
  - the rows exactly as migration 1200 inserts them (the lists are read from that file) become
    `STAFF_PERMISSIONS` for `owner` and `STAFF_ROLES.support` for `support`, no name twice,
    version 2;
  - the rows as main's seed wrote them (every name but `staff.manage`; the eight of `support`),
    after 1200, are left by 1201 exactly as they are (permissions, version, `updated_at`);
  - four custom roles (keys that begin with `support-` and `owner-`, one that holds half of the
    names, one that holds nothing) are identical after one and after two runs, in a run where the
    file did write to `owner` and `support`.
- `packages/server-admin/test/staff-roles/main-permissions.test.ts` (new, 7 cases): a custom role
  with `credits.read` and `jobs.read` passes exactly the read procedures of `jobs.*` and
  `credits.*` and is refused (403) the others; a role with the two manage names the other way
  round; a staff manager without the manage names cannot create a role with them, nor change,
  remove or assign a role that holds them (`exceeds_own_rights`, nothing written); the same
  manager can give the read names, and the gate then reads them from the row; a manager who
  holds all four can give all four.

## What was checked, and how

**Every name of `STAFF_PERMISSIONS` reaches `owner`.** In code: `STAFF_ROLES.owner` is the whole
list, and `tableRolePermissions`, `editorRights` and `grantedBy` return the whole list for the key
`owner` whatever its row holds. In rows: 1200 gives `staff.manage`, 1201 the four names. Local
databases after the migration: `owner` 16 names, `support` 8 (`erp_dev`, `erp_test`, `erp_e2e`).

**`support` in code and in the database.** `STAFF_ROLES.support` holds main's eight names; the row
holds the same after 1201 from both starting points (cases above). The split test databases were
still at 1200 with 12 and 6 names: `pnpm test:split` applied main's migrations and 1201 to them
for the first time, and every test passed, which is the upgrade of a real database of the track.

**Migration 1201.** Two `update` statements, no DDL, names only added, each guarded by `not
(permissions @> ...)`, keyed on `owner` and `support` only. A second run changes nothing. An
edited `support` keeps its edit and gains the two names, which is what design 2.2 and "Add a
staff permission" of `docs/HOWTO.md` prescribe. Against a staff save that is in flight: tried in
a throwaway database (dropped afterwards) with a save holding the row while the file ran; the
migration waited, then added the names to the saved list (`{usage.read}` became `{usage.read,
jobs.read, credits.read}`, version 5 to 7) and left the custom row alone. The other order ends in
`CONFLICT` for the save, because 1201 raises the version. It needs no lock of staff changes: it
takes no `staff.manage` away.

**The gate, the rules, the matrix.** The gate looks every path up in the contract's meta, so
`jobs.*` (4) and `credits.*` (9) are gated by construction; `READ_ONLY_PROCEDURES` lists their
five reads, so the eight writes are audited. No handler of main reads a role key or a permission
list of its own (`grep` of `packages/server-admin/src`). `staffCovers` and `unknownPermissions`
work on `STAFF_PERMISSIONS`. The matrix walks the contract: run with the verbose reporter it shows
all 13 procedures for each of its three roles. `inputOf` in `app.ts` takes main's version; it
reads the same two body forms as the track's, and the track's multipart audit test passes.

**The shell and the router.** Routes of both sides are present once each. Entries: see the repair.

**Catalog.** `admin.permissions` holds 16 entries in `en` and `ar-XB`, none extra, each with label
and description (`apps/admin/test/staff-catalog.test.ts` walks `STAFF_PERMISSIONS`).

**Suite limits (`tools/accept/suites.json`).** The limits add up to 16,200 s, the cap of
`tools/accept/test/accept.test.ts`, which is unchanged. `staff-roles` has 30 s and ran here in
12.0 s before my test file and 10.6 and 11.1 s with it (257 tests); `kpi:k7` has 210 s and its
recorded run is 2 s. Both limits can be met. The floors 124 (`test:e2e`) and 17 (`test:a11y`)
equal the recorded runs. `pnpm test:split` now takes 207 s with main's tests (limit 600 s).

**Frozen contract files.** The merge resolved none: `docs/contracts/records.md` and
`docs/contracts/tenancy.md` differ from the track's side only as `main` has them. I changed none.
No file was copied from elsewhere; `THIRD_PARTY.md` gained only main's row.

## Not changed

- **`updated_by` in 1201 (row 5).** Setting it to null would be more exact, but the file is
  applied in three local databases and an applied migration is never edited (`docs/HOWTO.md`,
  "Add a migration"). No code reads the column, `owner` is never edited so its value is always
  null, and no database outside this machine has an edited `support` row. Recorded in
  `docs/DECISIONS.md`.
- **An edited `support` gains `credits.read` and `jobs.read`.** A person who narrowed the role
  gets two read names back. That is the design (2.2), not the merge; I only name it.
- **Tenants, Templates and Upgrades in the sidebar** are shown to every role, as before on both
  sides.

## Commands and results

| Command | Result |
| --- | --- |
| `pnpm test packages/db/test/platform/staff-roles.test.ts` | 9 passed |
| `pnpm test packages/server-admin/test/staff-roles/main-permissions.test.ts` | 7 passed |
| `pnpm test apps/admin/src/views/shell.test.tsx` | 7 passed (4 fail against the shell of `1407c36`) |
| `pnpm test packages/server-admin/test/staff-roles packages/server-admin/test/staff-integration tools/staff/test` | 10 files, 257 passed, 10.6 s and 11.1 s |
| `pnpm test:e2e e2e/admin/staff-roles.spec.ts e2e/admin/operations.spec.ts e2e/admin/credits.spec.ts` | 6 passed (21.9 s), servers stopped |
| `pnpm test:split` | exit 0: 368 files passed, 6 skipped; 10,768 tests passed |
| `pnpm verify` | exit 0, `verify: ok`: 367 files passed, 7 skipped; 10,750 tests passed, 13 skipped |

Not run: the whole of `pnpm test:e2e` and `pnpm test:a11y`. The repair changes what a role
without `jobs.read` sees; the browser suites sign in as `owner` and `support`, which hold it, and
the three admin specs that touch the sidebar were run.

## Files changed

- `apps/admin/src/views/shell.tsx`
- `apps/admin/src/views/shell.test.tsx` (new)
- `e2e/admin/staff-roles.spec.ts`
- `packages/db/test/platform/staff-roles.test.ts`
- `packages/server-admin/test/staff-roles/main-permissions.test.ts` (new)
- `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` (one addition each)
